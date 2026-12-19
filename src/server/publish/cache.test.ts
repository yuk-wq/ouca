// 公開したメニューのキャッシュ（前提 1。loader.md §3.6 の作りにならう）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../../test/fakes/gas';
import {
  CATALOG_CACHE,
  assembleCatalog,
  putCatalogCache,
  readCatalogCache,
  splitForCache,
  type CatalogCacheHead,
} from './cache';

afterEach(() => {
  vi.unstubAllGlobals();
});

const head = (over: Partial<CatalogCacheHead> = {}) =>
  JSON.stringify({ length: 5, count: 2, catalogVersion: 'v1', ...over });

describe('シナリオ: 公開するとキャッシュが新しい内容になる（分け方）', () => {
  it('30,000 字ちょうどは断片が1つ、30,001 字は2つ（30,000 字と1字）', () => {
    expect(splitForCache('a'.repeat(30000)).map((p) => p.length)).toEqual([30000]);
    expect(splitForCache('a'.repeat(30001)).map((p) => p.length)).toEqual([30000, 1]);
  });

  it('60,000 字は2つ、60,001 字は3つに分かれ、つなぐと元に戻る', () => {
    const exact = 'あ'.repeat(60000);
    expect(splitForCache(exact)).toHaveLength(2);
    const over = exact + 'い';
    const parts = splitForCache(over);
    expect(parts.map((p) => p.length)).toEqual([30000, 30000, 1]);
    expect(parts.join('')).toBe(over);
  });

  it('サロゲートペアの途中で切らない（30,000 字目が絵文字の前半なら、その手前で切る）', () => {
    const text = `${'a'.repeat(29999)}😀b`;
    const parts = splitForCache(text);
    expect(parts[0]).toBe('a'.repeat(29999));
    expect(parts[1]).toBe('😀b');
    expect(parts.join('')).toBe(text);
  });
});

describe('シナリオ: 公開するとキャッシュが新しい内容になる（組み立て直し）', () => {
  it('見出しの字数と個数に合う断片なら、つないだ文字を返す', () => {
    expect(assembleCatalog(head(), ['abc', 'de'])).toBe('abcde');
  });

  it('見出しがない、壊れている、断片が欠けている、断片の数や字数が見出しと違うときは null（シートから読み直す）', () => {
    expect(assembleCatalog(null, ['abc', 'de'])).toBeNull();
    expect(assembleCatalog('{', ['abc', 'de'])).toBeNull();
    expect(assembleCatalog('"x"', ['abc', 'de'])).toBeNull();
    expect(assembleCatalog(head(), ['abc', null])).toBeNull();
    expect(assembleCatalog(head(), ['abc'])).toBeNull();
    expect(assembleCatalog(head({ length: 6 }), ['abc', 'de'])).toBeNull();
    expect(assembleCatalog(head({ count: 3 }), ['abc', 'de'])).toBeNull();
  });
});

describe('シナリオ: 公開するとキャッシュが新しい内容になる（置き方）', () => {
  it('置いた JSON を、読む側が同じ文字として組み立て直せる。断片は 30,000 字以下、期限は 21,600 秒', () => {
    const gas = installGas();
    const json = JSON.stringify({ text: 'あ'.repeat(70000) });
    putCatalogCache(CacheService.getScriptCache()!, json, 'v-new');
    expect(readCatalogCache(CacheService.getScriptCache()!)).toBe(json);
    expect(gas.cachePuts.length).toBeGreaterThan(1);
    for (const put of gas.cachePuts) {
      expect(put.value.length).toBeLessThanOrEqual(CATALOG_CACHE.partChars);
      expect(put.seconds).toBe(21600);
    }
    expect(gas.cachePuts.every((p) => p.key.startsWith('OUCA_M'))).toBe(true);
  });

  it('見出しの鍵に、つないだ字数、断片の数、メニューのバージョンを入れる。断片の鍵は OUCA_M_CATALOG_<番号>（0 から）', () => {
    const gas = installGas();
    const json = 'x'.repeat(30001);
    putCatalogCache(CacheService.getScriptCache()!, json, 'v-new');
    expect(JSON.parse(gas.cacheValue('OUCA_M_CATALOG_HEAD')!)).toEqual({
      length: 30001,
      count: 2,
      catalogVersion: 'v-new',
    });
    expect(gas.cacheValue('OUCA_M_CATALOG_0')).toHaveLength(30000);
    expect(gas.cacheValue('OUCA_M_CATALOG_1')).toHaveLength(1);
  });

  it('30,000 字ちょうどは断片 1 つ、30,001 字は断片 2 つで置く（日本語でも 1 つの値が 100KB に収まる）', () => {
    const gas = installGas();
    putCatalogCache(CacheService.getScriptCache()!, 'あ'.repeat(30000), 'v1');
    expect(gas.cacheKeys().filter((k) => k !== 'OUCA_M_CATALOG_HEAD')).toEqual([
      'OUCA_M_CATALOG_0',
    ]);
    putCatalogCache(CacheService.getScriptCache()!, 'あ'.repeat(30001), 'v2');
    expect(
      gas
        .cacheKeys()
        .filter((k) => k !== 'OUCA_M_CATALOG_HEAD')
        .sort(),
    ).toEqual(['OUCA_M_CATALOG_0', 'OUCA_M_CATALOG_1']);
  });

  it('置く前に古い見出しを消し、断片を置いた後で、最後に新しい見出しを置く（途中の状態を読む側が組み立てない）', () => {
    const gas = installGas();
    gas.cacheSet('OUCA_M_CATALOG_HEAD', head());
    gas.cacheSet('OUCA_M_CATALOG_0', 'abc');
    gas.cacheSet('OUCA_M_CATALOG_1', 'de');
    gas.resetRecords();
    putCatalogCache(CacheService.getScriptCache()!, 'x'.repeat(40000), 'v-new');
    const cacheEvents = gas.events.filter((e) => e.startsWith('cache:'));
    expect(cacheEvents[0]).toBe('cache:remove:OUCA_M_CATALOG_HEAD');
    expect(cacheEvents.at(-1)).toBe('cache:put:OUCA_M_CATALOG_HEAD');
    expect(cacheEvents.filter((e) => e === 'cache:put:OUCA_M_CATALOG_HEAD')).toHaveLength(1);
  });

  it('断片が1つ欠けたキャッシュは、読むと null（期限より先に消えた場合）', () => {
    const gas = installGas();
    putCatalogCache(CacheService.getScriptCache()!, 'x'.repeat(40000), 'v1');
    gas.cacheRemove('OUCA_M_CATALOG_1');
    expect(readCatalogCache(CacheService.getScriptCache()!)).toBeNull();
  });

  it('何も置いていないキャッシュは、読むと null', () => {
    installGas();
    expect(readCatalogCache(CacheService.getScriptCache()!)).toBeNull();
  });
});
