// T4-7（#32）。公開中の内容が古い形式でも、previewPublish と getHome が今の形式に直して読む（readPublished）。
// 変換の表は、0 から 1 への変換をテストの中で置く（本物の表は今は空）。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  CLOCK,
  PUBLISHED_DATA,
  bookWith,
  eightBeans,
  publishedMenuJson,
} from '../../../test/helpers/publish-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { HomeData, PublishChanges } from '../../shared/admin-api';
import { CATALOG_UPGRADES } from '../../shared/catalog-upgrade';
import { publishMenu } from '../publish/publish';
import { splitIntoCells } from '../sheets/schema';
import * as mod from '../module';

const V = '1.0.0';
const NOW = new Date('2026-12-20T03:00:00Z');

afterEach(() => {
  for (const key of Object.keys(CATALOG_UPGRADES)) delete CATALOG_UPGRADES[Number(key)];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const call = (op: string) => mod.admin(ctxOf(V), { op, systemVersion: V, args: {} });
const dataOf = <T>(op: string): T => {
  const res = call(op);
  if (!res.ok) throw new Error(`拒否された: ${res.code} ${res.detail}`);
  return res.data as T;
};

/** 古い形式（形式 0）では、受付中が settings.open という名前だった、という想定 */
const toOld = (c: Record<string, unknown>): Record<string, unknown> => {
  const { accepting, ...rest } = c.settings as Record<string, unknown>;
  return { ...c, schemaVersion: 0, settings: { ...rest, open: accepting } };
};
const upgrade0to1 = (c: Record<string, unknown>): Record<string, unknown> => {
  const { open, ...rest } = c.settings as Record<string, unknown>;
  return { ...c, settings: { ...rest, accepting: open } };
};

/** `_公開データ` の A 列（公開した内容）だけを古い形式で置き直す。B1〜D1 は変えない */
function publishedAsOld(): Gas {
  const gas = bookWith(eightBeans(), { history: [], errorLog: [] });
  gas.addTab('DB', [['x']]);
  gas.addTab('お客さん', [['x']]);
  publishMenu(ctxOf(V), CLOCK);
  const old = toOld(JSON.parse(publishedMenuJson(gas)) as Record<string, unknown>);
  const sheet = SpreadsheetApp.getActive()!.getSheetByName(PUBLISHED_DATA)!;
  const parts = splitIntoCells(JSON.stringify(old));
  sheet.getRange(1, 1, Math.max(sheet.getLastRow(), parts.length), 1).clearContent();
  sheet.getRange(1, 1, parts.length, 1).setValues(parts.map((p) => [p]));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  return gas;
}

describe('シナリオ: 新しいコードは、古い形式の公開データも読める', () => {
  const NAME = 'シナリオ: 新しいコードは、古い形式の公開データも読める';

  it(`${NAME}（getHome は、古い形式の公開中の内容を今の形式に直して読み、公開中の受付中を返し、下書きとの差を未公開の変更にしない）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    publishedAsOld();
    // D1 に受付の値がない公開データ（この版より前の公開）は、A列の値を今の形式に直して読む
    SpreadsheetApp.getActive()!.getSheetByName(PUBLISHED_DATA)!.getRange('D1').setValue('');
    const home = dataOf<HomeData>('getHome');
    expect(home.accepting).toBe(true);
    expect(home.hasUnpublishedChanges).toBe(false);
  });

  it(`${NAME}（previewPublish は、古い形式の公開中の内容を今の形式に直して比べ、変更点に形式の違いを出さない）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    publishedAsOld();
    const changes = dataOf<{ draftHash: string; changes: PublishChanges }>(
      'previewPublish',
    ).changes;
    expect(changes).toMatchObject({ firstPublish: false, count: 0 });
  });
});
