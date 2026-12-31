// getCatalog（モジュールの api(ctx, { op: 'getCatalog' })）。T4-3（#28）。キャッシュは docs/to-be/spec/loader.md §3.6。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../../test/fakes/gas';
import {
  NOTIFY_EMAIL,
  bigCatalogJson,
  catalogOf,
  gasWithPublished,
  sampleCatalogJson,
} from '../../../test/helpers/catalog-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import * as mod from '../module';
import { CATALOG_CACHE, putCatalogCache, readCatalogCache } from '../publish/cache';
import { putReceptionCache } from '../publish/reception';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const getCatalog = () => mod.api(ctxOf(), { op: 'getCatalog' });
const cache = () => CacheService.getScriptCache()!;
const sheetReads = (gas: ReturnType<typeof installGas>) =>
  gas.events.filter((e) => e === 'read:_公開データ');

describe('シナリオ: getCatalog が公開済みのメニューを返す', () => {
  it('_公開データ から読んだ Catalog を、オブジェクトで返す', () => {
    const json = sampleCatalogJson();
    gasWithPublished(json);
    expect(getCatalog()).toEqual(catalogOf(json));
  });
});

describe('シナリオ: キャッシュにあればシートを読まずに返す', () => {
  it('キャッシュの内容が返り、_公開データ も、ロックも触らない', () => {
    const json = sampleCatalogJson();
    const gas = installGas();
    putCatalogCache(cache(), json, catalogOf(json).version);
    putReceptionCache({});
    gas.resetRecords();
    expect(getCatalog()).toEqual(catalogOf(json));
    expect(gas.sheetTouches).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('シナリオ: キャッシュが消えていてもシートから返る', () => {
  it('シートから読んだメニューが返り、次回のためにキャッシュに入る', () => {
    const json = sampleCatalogJson();
    const gas = gasWithPublished(json);
    expect(readCatalogCache(cache())).toBeNull();
    expect(getCatalog()).toEqual(catalogOf(json));
    expect(readCatalogCache(cache())).toBe(json);
    expect(sheetReads(gas).length).toBeGreaterThan(0);
  });

  it('スクリプトのロックを待たずに（tryLock(0)）取り、シートを読んでキャッシュに置くまでをロックの中で行い、その後に外す', () => {
    const gas = gasWithPublished();
    getCatalog();
    expect(gas.lockCalls).toEqual(['tryLock:0', 'releaseLock']);
    const lockAt = gas.events.indexOf('lock:tryLock');
    const readAt = gas.events.indexOf('read:_公開データ');
    const putAt = gas.events.findIndex((e) => e.startsWith('cache:put:OUCA_M_CATALOG_HEAD'));
    const releaseAt = gas.events.indexOf('lock:releaseLock');
    expect(lockAt).toBeLessThan(readAt);
    expect(readAt).toBeLessThan(putAt);
    expect(putAt).toBeLessThan(releaseAt);
  });

  it('ロックが取れないときは、シートから読んで返し、キャッシュに置かない。ロックを外す呼び出しもしない', () => {
    const json = sampleCatalogJson();
    const gas = gasWithPublished(json);
    gas.config.lockAcquired = false;
    expect(getCatalog()).toEqual(catalogOf(json));
    expect(gas.cachePuts).toEqual([]);
    expect(gas.lockCalls).toEqual(['tryLock:0']);
  });
});

describe('ロックが取れないとき、公開の途中で切れた内容を返さない', () => {
  it('A 列の JSON が途中で切れているときは、誤った Catalog を返さず例外にし、キャッシュに置かない', () => {
    const json = sampleCatalogJson();
    const gas = installGas();
    gas.addTab('_公開データ', [[json.slice(0, json.length - 10)]]);
    gas.resetRecords();
    gas.config.lockAcquired = false;
    expect(() => getCatalog()).toThrow();
    expect(gas.cachePuts).toEqual([]);
  });
});

describe('シナリオ: 複数のセルに分けて保存されたメニューも元に戻って返る', () => {
  it('A 列の複数のセルをつないだメニューが返る', () => {
    const json = bigCatalogJson();
    const gas = gasWithPublished(json);
    expect(gas.tab('_公開データ')!.display(2, 1)).not.toBe('');
    expect(getCatalog()).toEqual(catalogOf(json));
  });
});

describe('シナリオ: お客さんに出さない公開中の値は返さない', () => {
  it('設定タブの通知先メールも、D1 に残った通知先メールも、応答とキャッシュに入らず、設定タブを読まない', () => {
    const json = sampleCatalogJson();
    const gas = gasWithPublished(json);
    expect(gas.tab('設定')!.display(2, 2)).toBe(NOTIFY_EMAIL);
    SpreadsheetApp.getActive()!
      .getSheetByName('_公開データ')!
      .getRange('D1')
      .setValue(JSON.stringify({ notifyEmail: NOTIFY_EMAIL }));
    gas.resetRecords();
    const result = getCatalog();
    expect(JSON.stringify(result)).not.toContain(NOTIFY_EMAIL);
    expect(gas.cachePuts.some((p) => p.value.includes(NOTIFY_EMAIL))).toBe(false);
    expect(gas.events).not.toContain('read:設定');
  });
});

describe('シナリオ: キャッシュの1つの値の上限を超えるメニューも、分けて置いて元どおりに返す', () => {
  it('1回目はシートから読んで分けてキャッシュに置き、2回目は分けたキャッシュから同じ内容を返す', () => {
    const json = bigCatalogJson();
    expect(new TextEncoder().encode(json).length).toBeGreaterThan(100 * 1024);
    const gas = gasWithPublished(json);
    const first = getCatalog();
    const parts = gas.cachePuts.filter((p) => p.key !== CATALOG_CACHE.headKey);
    expect(parts.length).toBeGreaterThan(1);
    expect(first).toEqual(catalogOf(json));
    gas.resetRecords();
    expect(getCatalog()).toEqual(first);
    expect(sheetReads(gas)).toEqual([]);
  });
});

describe('シナリオ: 分けたキャッシュの一部が欠けていたら、シートから読む', () => {
  it('断片が1つ消えているとき、シートから読んだメニューが返り、キャッシュが元に戻る', () => {
    const json = bigCatalogJson();
    const gas = gasWithPublished(json);
    getCatalog();
    const version = catalogOf(json).version;
    gas.cacheRemove(CATALOG_CACHE.partKey(version, 1));
    expect(readCatalogCache(cache())).toBeNull();
    gas.resetRecords();
    expect(getCatalog()).toEqual(catalogOf(json));
    expect(sheetReads(gas).length).toBeGreaterThan(0);
    expect(readCatalogCache(cache())).toBe(json);
  });
});

describe('getCatalog の振る舞い', () => {
  it('まだ公開していない（_公開データ のメニューのセルが空）とき、null を返し、キャッシュに置かない', () => {
    for (const rows of [[], [['', '', '', '']]]) {
      const gas = installGas();
      gas.addTab('_公開データ', rows);
      gas.resetRecords();
      expect(getCatalog()).toBeNull();
      expect(gas.cachePuts).toEqual([]);
      expect(gas.lockCalls.at(-1)).toBe('releaseLock');
      vi.unstubAllGlobals();
    }
  });

  it('キャッシュのサービスを得るのが例外でも、シートから読んで返す', () => {
    const json = sampleCatalogJson();
    const gas = gasWithPublished(json);
    gas.config.cacheServiceThrows = true;
    expect(getCatalog()).toEqual(catalogOf(json));
  });

  it('キャッシュの読み出し（get）が例外でも、シートから読んで返す', () => {
    const json = sampleCatalogJson();
    const gas = gasWithPublished(json);
    gas.config.cacheGetThrows = true;
    expect(getCatalog()).toEqual(catalogOf(json));
  });

  it('キャッシュに置くのが例外でも、読んだ内容を返し、ロックを外す', () => {
    const json = sampleCatalogJson();
    const gas = gasWithPublished(json);
    gas.config.cachePutAllThrows = true;
    expect(getCatalog()).toEqual(catalogOf(json));
    expect(gas.lockCalls.at(-1)).toBe('releaseLock');
  });

  it('_公開データ のタブがないときは例外にする（ローダーが FAILED にする）', () => {
    const gas = installGas();
    expect(gas.tab('_公開データ')).toBeNull();
    expect(() => getCatalog()).toThrow();
  });

  it('placeOrder は T4-4 が作った。order のない本文は、例外にせず INVALID の結果を返す', () => {
    gasWithPublished();
    expect(mod.api(ctxOf(), { op: 'placeOrder' })).toMatchObject({ ok: false, code: 'INVALID' });
  });
});
