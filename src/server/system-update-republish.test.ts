// システムを更新の「メニューの公開のやり直し」（モジュールの republish。docs/to-be/spec/loader.md §15.5、§15.9）。GAS のテストダブルでテストする。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../test/fakes/gas';
import {
  CLOCK,
  PUBLISHED_DATA,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
  publishedMenuJson,
} from '../../test/helpers/publish-book';
import { ctxOf, def, seedRandom } from '../../test/helpers/sheet-book';
import { CATALOG_UPGRADES } from '../shared/catalog-upgrade';
import { SCHEMA_VERSION, type Catalog } from '../shared/types';
import { CATALOG_CACHE, putCatalogCache, readCatalogCache } from './publish/cache';
import { publishMenu } from './publish/publish';
import { splitIntoCells } from './sheets/schema';
import { republish } from './system-update';

const NEEDS = 'OUCA_M_NEEDS_REPUBLISH';
const FORM = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/;
const upgrade0to1 = (c: Record<string, unknown>) => ({ ...c, schemaVersion: 1, upgraded: true });

beforeEach(() => seedRandom());
afterEach(() => {
  for (const key of Object.keys(CATALOG_UPGRADES)) delete CATALOG_UPGRADES[Number(key)];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 下書きと、前回公開した内容（`_公開データ`）がある。下書きだけに公開していない変更を入れる */
function published(options: { draftChange?: boolean } = {}): Gas {
  const gas = bookWith(eightBeans(), { history: [], errorLog: [] });
  publishMenu(ctxOf(), CLOCK);
  if (options.draftChange) {
    const column = columnOfHeader(
      gas,
      '豆',
      def('豆').columns.find((c) => c.field === 'name')!.header,
    );
    SpreadsheetApp.getActive()!
      .getSheetByName('豆')!
      .getRange(2, column)
      .setValue('下書きだけの豆');
  }
  gas.resetRecords();
  return gas;
}

/** `_公開データ` の A 列（公開した内容）だけを、変えた内容で置き直す。B1〜D1 は変えない */
function rewritePublished(gas: Gas, change: (catalog: Record<string, unknown>) => unknown): void {
  const next = change(JSON.parse(publishedMenuJson(gas)) as Record<string, unknown>);
  const json = typeof next === 'string' ? next : JSON.stringify(next);
  const sheet = SpreadsheetApp.getActive()!.getSheetByName(PUBLISHED_DATA)!;
  const parts = splitIntoCells(json);
  sheet.getRange(1, 1, Math.max(sheet.getLastRow(), parts.length), 1).clearContent();
  sheet.getRange(1, 1, parts.length, 1).setValues(parts.map((p) => [p]));
  gas.resetRecords();
}
const withSchema = (version: unknown) => (catalog: Record<string, unknown>) => ({
  ...catalog,
  schemaVersion: version,
});
const cache = () => CacheService.getScriptCache()!;
const sideCells = (gas: Gas) => [2, 3, 4].map((col) => cellOf(gas, PUBLISHED_DATA, 1, col));
const historyRows = (gas: Gas) => gas.tab('_公開の履歴')!.lastRow();
const draftName = (gas: Gas) =>
  cellOf(
    gas,
    '豆',
    2,
    columnOfHeader(gas, '豆', def('豆').columns.find((c) => c.field === 'name')!.header),
  );

describe('シナリオ: メニューの公開のやり直しは、前回公開した内容を新しい形式に作り直して行う', () => {
  const NAME = 'シナリオ: メニューの公開のやり直しは、前回公開した内容を新しい形式に作り直して行う';

  it(`${NAME}（古い形式で、変換の表に必要な変換があるとき、_公開データ の前回公開した内容が新しい形式で作り直される。done）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = published();
    const before = JSON.parse(publishedMenuJson(gas)) as Catalog;
    rewritePublished(gas, withSchema(0));
    expect(republish(ctxOf())).toBe('done');
    const after = JSON.parse(publishedMenuJson(gas)) as Record<string, unknown>;
    expect(after).toEqual({ ...before, schemaVersion: SCHEMA_VERSION, upgraded: true });
  });

  it(`${NAME}（作り直しでは、メニューのバージョン、公開日時、サーバーだけが使う設定（B1、C1、D1）と、公開した内容の version、publishedAt は変わらない。_公開の履歴 に行を足さない）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = published();
    const side = sideCells(gas);
    const rows = historyRows(gas);
    const before = JSON.parse(publishedMenuJson(gas)) as Catalog;
    rewritePublished(gas, withSchema(0));
    republish(ctxOf());
    expect(sideCells(gas)).toEqual(side);
    expect(historyRows(gas)).toBe(rows);
    const after = JSON.parse(publishedMenuJson(gas)) as Catalog;
    expect([after.version, after.publishedAt]).toEqual([before.version, before.publishedAt]);
  });

  it(`${NAME}（書き直しは、公開データの A 列だけで、1回の setValues。ほかのタブには書かない）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = published();
    rewritePublished(gas, withSchema(0));
    republish(ctxOf());
    const writes = gas.writtenValues.filter((w) => w.tab !== PUBLISHED_DATA);
    expect(writes).toEqual([]);
    const own = gas.writtenValues.filter((w) => w.tab === PUBLISHED_DATA);
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ row: 1, col: 1 });
  });

  it(`${NAME}（シートの下書きに公開していない変更があっても、下書きは公開されない。前回公開した内容は、下書きの影響を受けない）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = published({ draftChange: true });
    const before = JSON.parse(publishedMenuJson(gas)) as Catalog;
    rewritePublished(gas, withSchema(0));
    republish(ctxOf());
    const after = JSON.parse(publishedMenuJson(gas)) as Catalog;
    expect(draftName(gas)).toBe('下書きだけの豆');
    expect(JSON.stringify(after)).not.toContain('下書きだけの豆');
    expect(after.products).toEqual(before.products);
  });

  it(`${NAME}（今と同じ形式のときは、_公開データ を書き換えず、前回公開した内容のままキャッシュを置き直す。done）`, () => {
    const gas = published({ draftChange: true });
    const before = gas.snapshot(['_リスト']);
    const json = publishedMenuJson(gas);
    expect(republish(ctxOf())).toBe('done');
    expect(gas.snapshot(['_リスト']).tabs).toEqual(before.tabs);
    expect(gas.writtenValues).toEqual([]);
    expect(readCatalogCache(cache())).toBe(json);
  });

  it(`${NAME}（まだ一度も公開していない（_公開データ が空）ときは、notPublished で、何も書かない）`, () => {
    const gas = bookWith(eightBeans());
    gas.resetRecords();
    expect(republish(ctxOf())).toBe('notPublished');
    expect(gas.writtenValues).toEqual([]);
    expect(gas.cachePuts).toEqual([]);
    expect(gas.propertyWrites).toEqual([]);
  });

  it(`${NAME}（ロックを使わず、flush も呼ばない。ロックと flush はローダーが持つ）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = published();
    rewritePublished(gas, withSchema(0));
    republish(ctxOf());
    expect(gas.lockCalls).toEqual([]);
    expect(gas.events).not.toContain('flush');
  });
});

describe('シナリオ: メニューの公開のやり直しで _公開データ を作り直すときは、カタログのキャッシュを置き直すか、見出しを消す', () => {
  const NAME =
    'シナリオ: メニューの公開のやり直しで _公開データ を作り直すときは、カタログのキャッシュを置き直すか、見出しを消す';
  const HEAD = CATALOG_CACHE.headKey;

  it(`${NAME}（作り直したとき、古い形式のキャッシュの見出しを先に消し、新しい形式の内容を置き、最後に見出しを置く）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = published();
    const oldJson = JSON.stringify({
      ...(JSON.parse(publishedMenuJson(gas)) as Record<string, unknown>),
      schemaVersion: 0,
    });
    putCatalogCache(cache(), oldJson, (JSON.parse(oldJson) as Catalog).version);
    rewritePublished(gas, withSchema(0));
    republish(ctxOf());
    const removed = gas.events.indexOf(`cache:remove:${HEAD}`);
    const putHead = gas.events.indexOf(`cache:put:${HEAD}`);
    const firstPart = gas.events.findIndex((e) => /^cache:put:OUCA_M_CATALOG_.+_0$/.test(e));
    expect(removed).toBeGreaterThanOrEqual(0);
    expect(firstPart).toBeGreaterThan(removed);
    expect(putHead).toBeGreaterThan(firstPart);
    const cached = JSON.parse(readCatalogCache(cache())!) as Record<string, unknown>;
    expect(cached.schemaVersion).toBe(SCHEMA_VERSION);
    expect(cached.upgraded).toBe(true);
  });

  it(`${NAME}（今と同じ形式のときも、見出しを消してから置き直す）`, () => {
    const gas = published();
    republish(ctxOf());
    const removed = gas.events.indexOf(`cache:remove:${HEAD}`);
    const putHead = gas.events.indexOf(`cache:put:${HEAD}`);
    expect(removed).toBeGreaterThanOrEqual(0);
    expect(putHead).toBeGreaterThan(removed);
  });

  it(`${NAME}（キャッシュに置くのに失敗しても、続ける。done で、OUCA_M_NEEDS_REPUBLISH は消える）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = published();
    gas.setProperty(NEEDS, '2026-01-01T00:00:00+09:00');
    rewritePublished(gas, withSchema(0));
    gas.config.cachePutAllThrows = true;
    gas.config.cachePutThrows = true;
    expect(republish(ctxOf())).toBe('done');
    expect(gas.properties()[NEEDS]).toBeUndefined();
    expect((JSON.parse(publishedMenuJson(gas)) as Catalog).schemaVersion).toBe(SCHEMA_VERSION);
  });

  it(`${NAME}（作り直せないときは、キャッシュの見出しを消す。前のコードが置いた形式の内容が、変換を通さずに読まれないため）`, () => {
    const gas = published();
    putCatalogCache(
      cache(),
      publishedMenuJson(gas),
      (JSON.parse(publishedMenuJson(gas)) as Catalog).version,
    );
    rewritePublished(gas, withSchema(0));
    expect(republish(ctxOf())).toBe('needsRepublish');
    expect(gas.events).toContain(`cache:remove:${HEAD}`);
    expect(cache().get(HEAD)).toBeNull();
    expect(readCatalogCache(cache())).toBeNull();
  });
});

describe('シナリオ: 作り直せないとき、前回の公開データのまま動き、公開を押し直すよう知らせる', () => {
  const NAME = 'シナリオ: 作り直せないとき、前回の公開データのまま動き、公開を押し直すよう知らせる';
  const cannot: [string, (gas: Gas) => void][] = [
    ['schemaVersion が 0 で、変換の表が空', (gas) => rewritePublished(gas, withSchema(0))],
    ['schemaVersion が今のコードより新しい（2）', (gas) => rewritePublished(gas, withSchema(2))],
    ['schemaVersion が整数でない（1.5）', (gas) => rewritePublished(gas, withSchema(1.5))],
    ['schemaVersion が文字（"1"）', (gas) => rewritePublished(gas, withSchema('1'))],
    ['JSON として読めない', (gas) => rewritePublished(gas, () => '{ "schemaVersion": 1, ')],
    [
      '変換の関数が例外を投げる',
      (gas) => {
        CATALOG_UPGRADES[0] = () => {
          throw new Error('boom');
        };
        rewritePublished(gas, withSchema(0));
      },
    ],
  ];

  for (const [state, arrange] of cannot) {
    it(`${NAME}（${state}。_公開データ は前回のまま変わらず、キャッシュの見出しを消し、OUCA_M_NEEDS_REPUBLISH に日時を書いて、needsRepublish を返す）`, () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T03:04:05Z'));
      const gas = published();
      arrange(gas);
      const before = {
        json: publishedMenuJson(gas),
        side: sideCells(gas),
        rows: historyRows(gas),
      };
      expect(republish(ctxOf())).toBe('needsRepublish');
      expect({
        json: publishedMenuJson(gas),
        side: sideCells(gas),
        rows: historyRows(gas),
      }).toEqual(before);
      expect(gas.writtenValues).toEqual([]);
      expect(gas.events).toContain(`cache:remove:${CATALOG_CACHE.headKey}`);
      expect(gas.properties()[NEEDS]).toMatch(FORM);
      expect(gas.properties()[NEEDS]).toBe('2026-12-20T12:04:05+09:00');
    });
  }

  it(`${NAME}（前回の公開データのまま、アプリは前回の公開内容で動く）`, async () => {
    const { getCatalog } = await import('./catalog/get-catalog');
    const gas = published();
    rewritePublished(gas, withSchema(2));
    const json = publishedMenuJson(gas);
    expect(republish(ctxOf())).toBe('needsRepublish');
    expect(getCatalog(SpreadsheetApp.getActive()!)).toEqual(JSON.parse(json));
  });

  it(`${NAME}（前回 needsRepublish で、今回 schemaVersion が今と同じなら、done で、OUCA_M_NEEDS_REPUBLISH を消す）`, () => {
    const gas = published();
    gas.setProperty(NEEDS, '2026-12-20T12:04:05+09:00');
    expect(republish(ctxOf())).toBe('done');
    expect(gas.properties()[NEEDS]).toBeUndefined();
  });

  it(`${NAME}（作り直せたとき（変換の表に変換がある）も、OUCA_M_NEEDS_REPUBLISH を消す）`, () => {
    CATALOG_UPGRADES[0] = upgrade0to1;
    const gas = published();
    gas.setProperty(NEEDS, '2026-12-20T12:04:05+09:00');
    rewritePublished(gas, withSchema(0));
    expect(republish(ctxOf())).toBe('done');
    expect(gas.properties()[NEEDS]).toBeUndefined();
  });

  it(`${NAME}（まだ公開していないときは、記録を書かない）`, () => {
    const gas = bookWith(eightBeans());
    expect(republish(ctxOf())).toBe('notPublished');
    expect(gas.properties()[NEEDS]).toBeUndefined();
  });
});
