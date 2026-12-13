// キャッシュの鍵を集める処理、読み直した本文の照合、読む時間の1回分（偽の Cache と偽の Sheet を使う）。
import { describe, expect, it } from 'vitest';
import {
  encodeSlot,
  fileCacheEntries,
  headerCacheKey,
  parseSlotHeader,
  type Bundle,
} from '../../../src/loader/codec';
import { bundleCacheBatches, collectCacheKeys } from '../src/cache-plan';
import { measureOnce, restoredFiles, verifyFromCache, type MeasureEnv } from '../src/verify';
import { makeText } from '../src/text';
import { makeFakeCache, makeFakeSheet } from './fakes';

const bundle: Bundle = {
  app: 'ouca',
  version: '0.0.0',
  schemaVersion: 1,
  notes: '',
  files: [
    { name: 'Code', type: 'SERVER_JS', source: makeText('c', 70000) },
    { name: 'admin', type: 'HTML', source: makeText('a', 100001) },
    { name: 'index', type: 'HTML', source: makeText('i', 100) },
  ],
};
const ID = 'id-test';
const cells = encodeSlot(bundle, ID);
const header = parseSlotHeader(cells[0])!;
const sheet = () => makeFakeSheet([cells]);
const filled = () => {
  const cache = makeFakeCache();
  for (const batch of bundleCacheBatches('A', header, bundle.files)) cache.putAll(batch, 21600);
  return cache;
};

describe('collectCacheKeys と bundleCacheBatches', () => {
  it('見出しの鍵と、ファイルごとの fileCacheEntries の鍵を集める', () => {
    const keys = collectCacheKeys('A', ID, bundle.files);
    expect(keys).toContain(headerCacheKey('A', ID));
    for (const f of bundle.files) {
      for (const k of Object.keys(fileCacheEntries('A', ID, f.name, f.source)))
        expect(keys).toContain(k);
    }
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('置く項目の鍵は、集めた鍵と同じ（断片の数を見積もらない）', () => {
    const cache = filled();
    expect([...cache.store.keys()].sort()).toEqual(collectCacheKeys('A', ID, bundle.files).sort());
  });
  it('集めた鍵を消すと、置いた項目がすべてなくなる', () => {
    const cache = filled();
    cache.removeAll(collectCacheKeys('A', ID, bundle.files));
    expect(cache.store.size).toBe(0);
  });
  it('見出しは別の1回の置く処理、ファイルごとにも1回ずつ（ローダーと同じ置き方）', () => {
    const batches = bundleCacheBatches('A', header, bundle.files);
    expect(batches.length).toBe(1 + bundle.files.length);
    expect(Object.keys(batches[0]!)).toEqual([headerCacheKey('A', ID)]);
    expect(JSON.parse(batches[0]![headerCacheKey('A', ID)]!)).toEqual(header);
  });
});

describe('restoredFiles', () => {
  const read = (name: string): string | null =>
    bundle.files.find((f) => f.name === name)?.source ?? null;
  it('元の本文に戻れば true', () => {
    expect(restoredFiles(bundle.files, read).map((r) => r.restored)).toEqual([true, true, true]);
  });
  it('違う本文なら false。1字違うだけでも', () => {
    const r = restoredFiles(bundle.files, (n) =>
      n === 'admin' ? read(n)!.slice(0, -1) + 'x' : read(n),
    );
    expect(r.map((x) => x.restored)).toEqual([true, false, true]);
  });
  it('読めなければ（null）false', () => {
    expect(restoredFiles(bundle.files, () => null).every((r) => !r.restored)).toBe(true);
  });
  it('読む処理が例外なら false と、例外の種類（文は持たない）', () => {
    const r = restoredFiles(bundle.files, () => {
      throw new TypeError('secret text a@example.com');
    });
    expect(r[0]).toEqual({ name: 'Code', restored: false, errorType: 'TypeError' });
  });
});

describe('verifyFromCache', () => {
  const run = (cache: ReturnType<typeof makeFakeCache>, sh = sheet()) => ({
    sh,
    result: verifyFromCache({ sheet: sh, cache, slot: 'A', id: ID, files: bundle.files }),
  });
  it('キャッシュに全部あれば、シートに触れずに元に戻る', () => {
    const { sh, result } = run(filled());
    expect(result).toMatchObject({ restored: true, sheetTouched: false });
    expect(sh.touched).toBe(0);
  });
  it('キャッシュが空なら、シートから読んで元に戻るが、シートに触れたと記録する', () => {
    const { result } = run(makeFakeCache());
    expect(result).toMatchObject({ restored: true, sheetTouched: true });
  });
  it('断片が1つ欠ければ、シートに触れたと記録する', () => {
    const cache = filled();
    const key = [...cache.store.keys()].find((k) => /\.admin\.1$/.test(k))!;
    cache.store.delete(key);
    expect(run(cache).result.sheetTouched).toBe(true);
  });
  it('キャッシュの断片が、同じ字数の別の本文なら、元に戻らない', () => {
    const cache = filled();
    const key = [...cache.store.keys()].find((k) => /\.Code\.0$/.test(k))!;
    cache.store.set(key, 'x'.repeat(cache.store.get(key)!.length));
    expect(run(cache).result).toMatchObject({ restored: false, sheetTouched: false });
  });
  it('シートの本文が違い、キャッシュも空なら、元に戻らない', () => {
    const bad = [...cells];
    bad[2] = '|' + 'y'.repeat(cells[2]!.length - 1);
    const { result } = run(makeFakeCache(), makeFakeSheet([bad]));
    expect(result.restored).toBe(false);
  });
  it('見出しが読めなければ元に戻らない', () => {
    const { result } = run(makeFakeCache(), makeFakeSheet([[]]));
    expect(result.restored).toBe(false);
  });
});

describe('measureOnce（読む時間の1回分）', () => {
  const makeEnv = (
    cache: ReturnType<typeof makeFakeCache>,
    sh = sheet(),
    evaluate?: (s: string) => void,
  ) => {
    const events: string[] = [];
    let t = 0;
    const evaluated: string[] = [];
    const env: MeasureEnv = {
      now: () => {
        events.push('now');
        return (t += 10);
      },
      getCache: () => {
        events.push('getCache');
        return cache;
      },
      findSheet: () => {
        events.push('findSheet');
        return sh;
      },
      evaluate: (s) => {
        evaluated.push(s);
        evaluate?.(s);
      },
    };
    return { env, events, evaluated };
  };
  const params = (kind: 'cache' | 'sheet', run = 0) => ({
    slot: 'A' as const,
    id: ID,
    kind,
    run,
    startedAt: 1000,
    keys: collectCacheKeys('A', ID, bundle.files),
  });

  it('キャッシュから: シートに触れず、評価する', () => {
    const { env } = makeEnv(filled());
    const r = measureOnce(env, params('cache'));
    expect(r.readFrom).toBe('cache');
    expect(r.evaluated).toBe(true);
    expect(r.evalError).toBe('');
  });
  it('キャッシュから: 時間の中で getCache を呼び、シートを探さない', () => {
    const { env, events } = makeEnv(filled());
    measureOnce(env, params('cache'));
    const first = events.indexOf('now');
    expect(events.slice(0, first)).toEqual([]);
    const second = events.indexOf('now', first + 1);
    expect(events.slice(first, second)).toContain('getCache');
    expect(events).not.toContain('findSheet');
  });
  it('シートから: シートを探す処理は1回だけ、時間の中で呼ばれ、その時間が readMs に入る', () => {
    const cache = filled();
    let t = 0;
    const events: string[] = [];
    const env: MeasureEnv = {
      now: () => (events.push('now'), (t += 10)),
      getCache: () => (events.push('getCache'), cache),
      findSheet: () => {
        events.push('findSheet');
        t += 1000;
        return sheet();
      },
      evaluate: () => undefined,
    };
    const r = measureOnce(env, params('sheet'));
    expect(events.filter((e) => e === 'findSheet').length).toBe(1);
    const first = events.indexOf('now');
    const second = events.indexOf('now', first + 1);
    expect(events.indexOf('findSheet')).toBeGreaterThan(first);
    expect(events.indexOf('findSheet')).toBeLessThan(second);
    expect(r.readMs).toBeGreaterThanOrEqual(1000);
  });
  it('評価する本文は、同じ操作の10回と、始まりの時刻が違う2回の操作で、すべて違う', () => {
    const seen: string[] = [];
    for (const startedAt of [1000, 2000]) {
      for (const kind of ['cache', 'sheet'] as const) {
        for (let run = 0; run < 5; run++) {
          const { env, evaluated } = makeEnv(filled());
          measureOnce(env, { ...params(kind, run), startedAt });
          seen.push(evaluated[0]!);
        }
      }
    }
    expect(seen.length).toBe(20);
    expect(new Set(seen).size).toBe(20);
  });
  it('シートから: 測る前にキャッシュの項目を消すので、シートに触れる', () => {
    const cache = filled();
    const { env } = makeEnv(cache);
    const r = measureOnce(env, params('sheet'));
    expect(r.readFrom).toBe('sheet');
  });
  it('シートから: 消す処理は測る時間に入らない', () => {
    const { env, events } = makeEnv(filled());
    measureOnce(env, params('sheet'));
    expect(events[0]).toBe('getCache');
    expect(events[1]).toBe('now');
  });
  it('時間は、読む、評価する、合計の順に足し合わさる', () => {
    const { env } = makeEnv(filled());
    const r = measureOnce(env, params('cache'));
    expect(r.readMs).toBeGreaterThan(0);
    expect(r.evalMs).toBeGreaterThan(0);
    expect(r.totalMs).toBe(r.readMs + r.evalMs);
  });
  it('評価する本文の末尾に //<操作の始まりの時刻>-<cache か sheet か>-<回> を足す', () => {
    const { env, evaluated } = makeEnv(filled());
    measureOnce(env, { ...params('cache', 3), startedAt: 1700 });
    expect(evaluated[0]).toBe(bundle.files[0]!.source + '//1700-cache-3');
  });
  it('評価が例外になれば、種類だけ記録する', () => {
    const { env } = makeEnv(filled(), sheet(), () => {
      throw new SyntaxError('secret a@example.com');
    });
    const r = measureOnce(env, params('cache'));
    expect(r.evalError).toBe('SyntaxError');
    expect(r.evaluated).toBe(true);
  });
  it('見出しが読めなければ、評価しなかったと記録する', () => {
    const { env, evaluated } = makeEnv(makeFakeCache(), makeFakeSheet([[]]));
    const r = measureOnce(env, params('cache'));
    expect(r.evaluated).toBe(false);
    expect(evaluated).toEqual([]);
  });
  it('見出しは読めるのにファイルを読めなければ、読む例外の種類を記録し、評価しない', () => {
    const bad = [...cells];
    bad[1] = 'no prefix';
    const { env } = makeEnv(makeFakeCache(), makeFakeSheet([bad]));
    const r = measureOnce(env, params('sheet'));
    expect(r.evaluated).toBe(false);
    expect(r.readError).toBe('CodeUnreadable');
  });
});
