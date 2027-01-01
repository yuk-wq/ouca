// #293。公開中のメニューが読めないときの getHome、previewPublish、公開し直し（docs/to-be/spec/admin-api.md §2、§5.2、§5.5）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  CLOCK,
  CLOCK_PUBLISHED_AT,
  PUBLISHED_DATA,
  bookWith,
  eightBeans,
  publishedMenuJson,
} from '../../../test/helpers/publish-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { HomeData, PublishChanges, UnpublishedState } from '../../shared/admin-api';
import { publishMenu } from '../publish/publish';
import * as mod from '../module';

const V = '1.0.0';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const call = (op: string, args: unknown = {}) =>
  mod.admin(ctxOf(V), { op, systemVersion: V, args });
const dataOf = <T>(op: string, args?: unknown): T => {
  const res = call(op, args);
  if (!res.ok) throw new Error(`拒否された: ${res.code} ${res.detail}`);
  return res.data as T;
};
type Preview = { draftHash: string; changes: PublishChanges; needsRepublish: boolean };

/** 公開した後に、`_公開データ` の A 列だけを置き換える。B1〜D1 は変えない */
function publishedAs(replace: (json: string) => string): Gas {
  const gas = bookWith(eightBeans(), { history: [], errorLog: [] });
  gas.addTab('DB', [['x']]);
  gas.addTab('お客さん', [['x']]);
  publishMenu(ctxOf(V), CLOCK);
  const next = replace(publishedMenuJson(gas));
  const sheet = SpreadsheetApp.getActive()!.getSheetByName(PUBLISHED_DATA)!;
  sheet.getRange(1, 1, sheet.getLastRow(), 1).clearContent();
  sheet.getRange(1, 1).setValue(next);
  return gas;
}

const cases: [string, (json: string) => string][] = [
  ['JSON が途中で切れている', (json) => json.slice(0, -10)],
  ['JSON のオブジェクトでない', () => 'null'],
  [
    '今のコードより新しい形式',
    (json) => {
      const { schemaVersion, settings } = JSON.parse(json) as {
        schemaVersion: number;
        settings: unknown;
      };
      return JSON.stringify({ schemaVersion: schemaVersion + 1, settings });
    },
  ],
];

describe('シナリオ: 公開中のメニューがJSONとして読めなくてもホームと変更内容の確認が動く', () => {
  const NAME = 'シナリオ: 公開中のメニューがJSONとして読めなくてもホームと変更内容の確認が動く';

  for (const [state, replace] of cases) {
    it(`${NAME}（${state}。getHome は needsRepublish が真で、未公開の変更を1件にし、何も書かない）`, () => {
      const gas = publishedAs(replace);
      gas.resetRecords();
      expect(dataOf<HomeData>('getHome')).toMatchObject({
        needsRepublish: true,
        hasUnpublishedChanges: true,
        unpublishedCount: 1,
        accepting: true,
        publishedAt: CLOCK_PUBLISHED_AT,
      });
      expect(gas.propertyWrites).toEqual([]);
      expect(gas.sheetWrites).toEqual([]);
    });

    it(`${NAME}（${state}。previewPublish は、内訳を出せない変更が1件と needsRepublish を返す。初めての公開とは扱わない）`, () => {
      publishedAs(replace);
      const preview = dataOf<Preview>('previewPublish');
      expect(preview.needsRepublish).toBe(true);
      expect(preview.changes).toMatchObject({
        firstPublish: false,
        startsAccepting: false,
        otherChanged: true,
        products: [],
        count: 1,
      });
    });
  }

  it(`${NAME}（previewPublish の draftHash で公開し直すと、読める内容になり、needsRepublish が偽になる）`, () => {
    publishedAs(cases[0]![1]);
    const { draftHash } = dataOf<Preview>('previewPublish');
    dataOf('publish', { draftHash });
    expect(dataOf<HomeData>('getHome')).toMatchObject({
      needsRepublish: false,
      hasUnpublishedChanges: false,
      unpublishedCount: 0,
    });
  });

  it(`${NAME}（豆の一覧の件数も、ホームと同じになる）`, () => {
    publishedAs(cases[0]![1]);
    expect(dataOf<UnpublishedState>('getUnpublishedCount')).toEqual({
      hasUnpublishedChanges: true,
      unpublishedCount: 1,
    });
  });

  it(`${NAME}（公開日時のセルも読めないときは、publishedAt は null）`, () => {
    publishedAs(cases[0]![1]);
    SpreadsheetApp.getActive()!.getSheetByName(PUBLISHED_DATA)!.getRange('C1').setValue('壊れた');
    expect(dataOf<HomeData>('getHome').publishedAt).toBeNull();
  });
});
