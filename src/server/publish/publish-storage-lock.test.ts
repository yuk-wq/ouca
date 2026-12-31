// 「メニューを公開」（T4-2。#27）。ロック範囲・1セル分割保存・キャッシュ・途中失敗・行数のテスト（publish.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLOCK,
  CLOCK_PUBLISHED_AT,
  CLOCK_VERSION,
  ERROR_LOG_TAB,
  HISTORY,
  PUBLISHED_DATA,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
  publishedMenuJson,
} from '../../../test/helpers/publish-book';
import {
  catalogOf,
  emptyBeanId,
  indexesOf,
  publish,
  sheetsWithJsonLength,
  ss,
} from '../../../test/helpers/publish-ops';
import type { Catalog } from '../../shared/types';
import { CELL_LIMITS } from '../sheets/schema';
import { putCatalogCache, readCatalogCache } from './cache';
import { commitPublish, preparePublish, settingTabReception, type ReadyPublish } from './publish';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: ロックは書き込みの間だけ持ち、検証はロックの外で行う', () => {
  it('ロックを取る前に、すべての読みが終わり、書き込みはロックを取った後、flush はロックを外す前にある（ID が揃っているとき）', () => {
    const gas = bookWith(eightBeans());
    gas.resetRecords();
    publish();
    const events = gas.events;
    const lock = events.indexOf('lock:tryLock');
    const release = events.indexOf('lock:releaseLock');
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(release).toBeGreaterThan(lock);
    // 受付の値は、停止を取り消さないように、ロックの中で読む。ほかの読みはロックの前に終わる
    const lockedReads = indexesOf(events, 'read:').filter((i) => i > lock);
    expect([...new Set(lockedReads.map((i) => events[i]))]).toEqual(['read:設定']);
    const writes = indexesOf(events, 'sheet:');
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((i) => i > lock && i < release)).toBe(true);
    expect(events.lastIndexOf('flush')).toBeGreaterThan(Math.max(...writes));
    expect(events.lastIndexOf('flush')).toBeLessThan(release);
    expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
  });

  it('トーストはロックを外した後に出る。キャッシュを置き直すのは、flush の後で、ロックを外す前', () => {
    const gas = bookWith(eightBeans());
    gas.resetRecords();
    publish();
    const events = gas.events;
    const release = events.indexOf('lock:releaseLock');
    expect(events.indexOf('toast')).toBeGreaterThan(release);
    const firstCache = indexesOf(events, 'cache:')[0] as number;
    expect(firstCache).toBeGreaterThan(events.indexOf('flush'));
    expect(firstCache).toBeLessThan(release);
  });

  it('ID を振るときも、検証のための12のタブの読みはロックの前に終わり、書き込みはロックの中だけ', () => {
    const gas = bookWith(emptyBeanId(eightBeans(), [3, 6]));
    gas.resetRecords();
    publish();
    const events = gas.events;
    const lock = events.indexOf('lock:tryLock');
    const release = events.indexOf('lock:releaseLock');
    for (const tab of [
      '豆',
      '設定',
      'カテゴリ',
      '受け取り方法',
      '注文時の選択肢',
      'アイコン',
      '項目',
      '選択肢',
      '区分け',
      '絞り込み',
      '並べ替え',
      '文言',
    ]) {
      const first = events.indexOf(`read:${tab}`);
      expect(first, tab).toBeGreaterThanOrEqual(0);
      expect(first, tab).toBeLessThan(lock);
    }
    expect(indexesOf(events, 'sheet:').every((i) => i > lock && i < release)).toBe(true);
  });

  it('書き込みの途中で例外になっても、ロックを外す前に flush を呼び、ロックを外し、例外をそのまま伝える', () => {
    const gas = bookWith(eightBeans());
    gas.config.throwOnTab = PUBLISHED_DATA;
    gas.resetRecords();
    expect(() => publish()).toThrow();
    const events = gas.events;
    const release = events.indexOf('lock:releaseLock');
    expect(release).toBeGreaterThan(events.indexOf('lock:tryLock'));
    expect(events.lastIndexOf('flush')).toBeGreaterThanOrEqual(0);
    expect(events.lastIndexOf('flush')).toBeLessThan(release);
    expect(gas.toasts).toEqual([]);
  });

  it('ロックが取れないときは、何も書かず、例外にせず、「ほかの操作の処理中のため、公開できませんでした。少し待ってから、もう一度公開してください。」を出す', () => {
    const gas = bookWith(emptyBeanId(eightBeans(), [3]), {
      published: [['前回', 'v0', 't', '{}']],
    });
    gas.config.lockAcquired = false;
    gas.resetRecords();
    expect(() => publish()).not.toThrow();
    expect(gas.alerts).toEqual([
      'ほかの操作の処理中のため、公開できませんでした。少し待ってから、もう一度公開してください。',
    ]);
    expect(gas.lockCalls).toEqual(['tryLock:10000']);
    expect(gas.writtenValues).toEqual([]);
    expect(gas.toasts).toEqual([]);
    expect(cellOf(gas, PUBLISHED_DATA, 1, 1)).toBe('前回');
    expect(cellOf(gas, '豆', 3, columnOfHeader(gas, '豆', 'ID'))).toBe('');
    expect(gas.tab(HISTORY)!.lastRow()).toBe(1);
  });

  it('commitPublish は、ロックが取れないとき BUSY を返し、何も書かない（T4-8 が BUSY にする）', () => {
    const gas = bookWith(eightBeans());
    const prepared = preparePublish(ss(), CLOCK) as ReadyPublish;
    gas.config.lockAcquired = false;
    gas.resetRecords();
    expect(commitPublish(ss(), prepared, LockService.getScriptLock(), settingTabReception)).toEqual(
      {
        ok: false,
        code: 'BUSY',
      },
    );
    expect(gas.writtenValues).toEqual([]);
  });

  it('振る先の ID のセルが、準備の後に別の画面で先に埋まったときは、何も書かずに CHANGED を返し、ロックを外す', () => {
    const gas = bookWith(emptyBeanId(eightBeans(), [3, 6]));
    const prepared = preparePublish(ss(), CLOCK) as ReadyPublish;
    const idCol = columnOfHeader(gas, '豆', 'ID');
    ss().getSheetByName('豆')!.getRange(6, idCol).setValue('b99999999');
    gas.resetRecords();
    expect(commitPublish(ss(), prepared, LockService.getScriptLock(), settingTabReception)).toEqual(
      {
        ok: false,
        code: 'CHANGED',
      },
    );
    expect(gas.writtenValues).toEqual([]);
    expect(gas.tab(PUBLISHED_DATA)!.lastRow()).toBe(0);
    expect(gas.tab(HISTORY)!.lastRow()).toBe(1);
    expect(cellOf(gas, '豆', 3, idCol)).toBe('');
    expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
  });

  it('ID を振る行の、ID 以外の値が準備のときと違うとき（行が足されたり消されたりして、別の豆の行になったとき）も、何も書かずに CHANGED を返す', () => {
    const gas = bookWith(emptyBeanId(eightBeans(), [3]));
    const prepared = preparePublish(ss(), CLOCK) as ReadyPublish;
    ss()
      .getSheetByName('豆')!
      .getRange(3, columnOfHeader(gas, '豆', '名前'))
      .setValue('別の豆');
    gas.resetRecords();
    expect(commitPublish(ss(), prepared, LockService.getScriptLock(), settingTabReception)).toEqual(
      {
        ok: false,
        code: 'CHANGED',
      },
    );
    expect(gas.writtenValues).toEqual([]);
    expect(gas.tab(PUBLISHED_DATA)!.lastRow()).toBe(0);
  });

  it('メニュー OUCA は、準備の後にシートが変わったとき、「公開の準備の後にシートが変わったため、公開できませんでした。もう一度公開してください。」を出し、書かず、例外にしない', () => {
    const gas = bookWith(emptyBeanId(eightBeans(), [3]), {
      published: [['前回', 'v0', 't', '{}']],
    });
    const lock = LockService.getScriptLock();
    const original = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      ss()
        .getSheetByName('豆')!
        .getRange(3, columnOfHeader(gas, '豆', 'ID'))
        .setValue('b99999999');
      return original(ms);
    });
    gas.resetRecords();
    expect(() => publish()).not.toThrow();
    expect(gas.alerts).toEqual([
      '公開の準備の後にシートが変わったため、公開できませんでした。もう一度公開してください。',
    ]);
    expect(gas.toasts).toEqual([]);
    expect(gas.writtenValues.map((w) => w.values[0]![0])).toEqual(['b99999999']);
    expect(cellOf(gas, PUBLISHED_DATA, 1, 1)).toBe('前回');
  });
});

describe('シナリオ: 公開データが1セルの上限を超えるときは、A2 から下のセルに分けて保存される', () => {
  it('JSON が5万1字のとき、A1 に4万5千字、A2 に残りが入り、つなぐと元の JSON に戻る。B1 から D1 は変わらない', () => {
    const gas = bookWith(sheetsWithJsonLength(CELL_LIMITS.maxChars + 1));
    publish();
    expect(cellOf(gas, PUBLISHED_DATA, 1, 1)).toHaveLength(CELL_LIMITS.chunkChars);
    expect(cellOf(gas, PUBLISHED_DATA, 2, 1)).toHaveLength(
      CELL_LIMITS.maxChars + 1 - CELL_LIMITS.chunkChars,
    );
    const joined = publishedMenuJson(gas);
    expect(joined).toHaveLength(CELL_LIMITS.maxChars + 1);
    expect((JSON.parse(joined) as Catalog).version).toBe(CLOCK_VERSION);
    expect(cellOf(gas, PUBLISHED_DATA, 1, 2)).toBe(CLOCK_VERSION);
    expect(cellOf(gas, PUBLISHED_DATA, 1, 3)).toBe(CLOCK_PUBLISHED_AT);
  });

  it('JSON が10万字のとき、A1、A2、A3 の3つのセルに分かれる', () => {
    const gas = bookWith(sheetsWithJsonLength(100000));
    publish();
    expect([1, 2, 3, 4].map((r) => cellOf(gas, PUBLISHED_DATA, r, 1).length)).toEqual([
      45000, 45000, 10000, 0,
    ]);
  });

  it('前回が3つのセルで、今回が1つのセルなら、前回の A2 と A3 は消える', () => {
    const gas = bookWith(eightBeans(), {
      published: [['古い1', 'v0', 't', '{}'], ['古い2'], ['古い3']],
    });
    publish();
    expect(cellOf(gas, PUBLISHED_DATA, 2, 1)).toBe('');
    expect(cellOf(gas, PUBLISHED_DATA, 3, 1)).toBe('');
    expect((JSON.parse(cellOf(gas, PUBLISHED_DATA, 1, 1)) as Catalog).version).toBe(CLOCK_VERSION);
  });

  it('書く範囲は書式なしテキストにしてから書く（A2 より下のセルが = や数字で始まっても、数式や数にならないように）', () => {
    const gas = bookWith(sheetsWithJsonLength(100000));
    publish();
    for (const [row, col] of [
      [1, 1],
      [2, 1],
      [3, 1],
      [1, 2],
      [1, 3],
      [1, 4],
    ] as const) {
      expect(gas.tab(PUBLISHED_DATA)!.numberFormat(row, col), `${row}行${col}列`).toBe('@');
    }
    expect(gas.tab(HISTORY)!.numberFormat(2, 1)).toBe('@');
    expect(gas.tab(HISTORY)!.numberFormat(2, 4)).toBe('@');
    expect(gas.tab(HISTORY)!.numberFormat(2, 6)).toBe('@');
  });
});

describe('シナリオ: 公開データがちょうど5万字なら1セルに入る', () => {
  it('JSON が5万字ちょうどのとき、A1 の1セルに保存され、A2 は空', () => {
    const gas = bookWith(sheetsWithJsonLength(CELL_LIMITS.maxChars));
    publish();
    expect(cellOf(gas, PUBLISHED_DATA, 1, 1)).toHaveLength(CELL_LIMITS.maxChars);
    expect(cellOf(gas, PUBLISHED_DATA, 2, 1)).toBe('');
    expect((JSON.parse(cellOf(gas, PUBLISHED_DATA, 1, 1)) as Catalog).products).toHaveLength(8);
  });
});

describe('シナリオ: 公開するとキャッシュが新しい内容になる', () => {
  it('前回の公開データがキャッシュに入っているとき、公開した後にキャッシュから読むと、新しいメニューが返る', () => {
    const gas = bookWith(eightBeans());
    gas.cacheSet(
      'OUCA_M_CATALOG_HEAD',
      JSON.stringify({ length: 3, count: 1, catalogVersion: 'old' }),
    );
    gas.cacheSet('OUCA_M_CATALOG_0', 'old');
    publish();
    const cached = readCatalogCache(CacheService.getScriptCache()!);
    expect(cached).toBe(publishedMenuJson(gas));
    expect((JSON.parse(cached!) as Catalog).version).toBe(CLOCK_VERSION);
  });

  it('大きいメニュー（10万字）は、30,000 字以下の断片に分けて置かれ、組み立て直すと元に戻る。期限は 21,600 秒', () => {
    const gas = bookWith(sheetsWithJsonLength(100000));
    publish();
    expect(gas.cachePuts.length).toBeGreaterThan(2);
    for (const put of gas.cachePuts) {
      expect(put.value.length).toBeLessThanOrEqual(30000);
      expect(put.seconds).toBe(21600);
    }
    expect(readCatalogCache(CacheService.getScriptCache()!)).toBe(publishedMenuJson(gas));
  });

  it('キャッシュを置くのに失敗しても（例外）、シートの書き込みは済んでいるので、公開は成功として扱う', () => {
    const gas = bookWith(eightBeans());
    gas.config.cachePutThrows = true;
    gas.config.cachePutAllThrows = true;
    expect(() => publish()).not.toThrow();
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(catalogOf(gas).version).toBe(CLOCK_VERSION);
    expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
  });

  it('キャッシュのサービスそのものが使えなくても、公開は成功として扱う', () => {
    const gas = bookWith(eightBeans());
    gas.config.cacheServiceThrows = true;
    expect(() => publish()).not.toThrow();
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
  });
});

describe('書き込みの途中の失敗で、古いキャッシュを残さない', () => {
  const previousJson = JSON.stringify({ version: 'v-old', products: [] });
  const previous = [['', 'v-old', '2026-01-01T00:00:00+09:00', '{"notifyEmail":""}']];
  previous[0]![0] = previousJson;

  for (const tab of [HISTORY, ERROR_LOG_TAB, PUBLISHED_DATA]) {
    it(`${tab} の書き込みで例外になったとき、古いキャッシュは組み立て直せず（読むと null）、_公開データは前回のままか新しいかのどちらかで、例外はそのまま伝わる`, () => {
      const gas = bookWith(eightBeans(), {
        published: previous,
        errorLog: Array.from({ length: 250 }, (_, i) => ['t', '通知メール', '', `log-${i + 1}`]),
      });
      putCatalogCache(CacheService.getScriptCache()!, previousJson, 'v-old');
      expect(readCatalogCache(CacheService.getScriptCache()!)).toBe(previousJson);
      gas.config.throwOnTab = tab;
      expect(() => publish()).toThrow('Service error');
      expect(readCatalogCache(CacheService.getScriptCache()!)).toBeNull();
      const a1 = cellOf(gas, PUBLISHED_DATA, 1, 1);
      expect(a1 === previousJson || a1.includes(CLOCK_VERSION)).toBe(true);
      expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
      expect(gas.toasts).toEqual([]);
    });
  }

  it('キャッシュを消す処理が例外になっても、元の例外を伝える', () => {
    const gas = bookWith(eightBeans());
    gas.config.throwOnTab = PUBLISHED_DATA;
    gas.config.cacheServiceThrows = true;
    expect(() => publish()).toThrow('Service error: Spreadsheets');
  });

  it('`_公開データ` は、振った ID、`_公開の履歴`、`_記録` の後に、最後に書く（書いた時点で公開が確定する）', () => {
    const gas = bookWith(emptyBeanId(eightBeans(), [3]), {
      errorLog: Array.from({ length: 250 }, (_, i) => ['t', '通知メール', '', `log-${i + 1}`]),
    });
    gas.resetRecords();
    publish();
    const at = (pattern: RegExp) => gas.events.findIndex((e) => pattern.test(e));
    const data = at(/^sheet:_公開データ:/);
    expect(at(/^sheet:豆:setValue:/)).toBeLessThan(data);
    expect(at(/^sheet:_公開の履歴:setValues:/)).toBeLessThan(data);
    expect(at(/^sheet:_記録:deleteRows:/)).toBeLessThan(data);
    expect(gas.events.filter((e) => e.startsWith('sheet:')).at(-1)).toMatch(/^sheet:_公開データ:/);
  });
});

describe('公開を続けても、表の行数の外に書かない', () => {
  it('`_公開の履歴` が、タブの行数ちょうどまで埋まっていても、行を足して書き、50行になる', () => {
    const rows = Array.from({ length: 999 }, (_, i) => ['t', '1', `old-${i + 1}`, '{}']);
    const gas = bookWith(eightBeans(), { history: rows });
    expect(gas.tab(HISTORY)!.lastRow()).toBe(1000);
    publish();
    expect(gas.tab(HISTORY)!.lastRow()).toBe(51);
    expect(cellOf(gas, HISTORY, 51, 3)).toBe(CLOCK_VERSION);
    expect(cellOf(gas, HISTORY, 2, 3)).toBe('old-951');
  });

  it('`_公開データ` の A 列が、タブの行数より下まで要るときも、行を足して書く', () => {
    const gas = bookWith(sheetsWithJsonLength(100000));
    ss().getSheetByName(PUBLISHED_DATA)!.deleteRows(2, 999);
    expect(ss().getSheetByName(PUBLISHED_DATA)!.getMaxRows()).toBe(1);
    publish();
    expect(publishedMenuJson(gas)).toHaveLength(100000);
    expect(cellOf(gas, PUBLISHED_DATA, 3, 1)).toHaveLength(10000);
  });
});

describe('シナリオ: 公開データが1セルの上限を超えるときは、A2 から下のセルに分けて保存される（A 列を1回で書く）', () => {
  it('前回が3つのセルで今回が1つのセルのとき、A 列は余りを空の文字で埋めた配列にして、1回の書き込みで書く', () => {
    const gas = bookWith(eightBeans(), {
      published: [['古い1', 'v0', 't', '{}'], ['古い2'], ['古い3']],
    });
    gas.resetRecords();
    publish();
    const writes = gas.writtenValues.filter((w) => w.tab === PUBLISHED_DATA && w.col === 1);
    expect(writes).toHaveLength(1);
    expect(writes[0]!.row).toBe(1);
    // #232: 先頭に ' を付けて書く（空は空のまま）
    expect(writes[0]!.values.map((r) => r[0])).toEqual([`'${publishedMenuJson(gas)}`, '', '']);
    expect(gas.sheetWrites.filter((w) => w === 'range.clearContent')).toEqual([]);
  });
});

describe('シナリオ: 公開するとキャッシュが新しい内容になる（断片の鍵）', () => {
  it('断片の鍵にメニューのバージョンが入り、前の公開の断片は読まない', () => {
    const gas = bookWith(eightBeans());
    publish();
    expect(gas.cacheKeys()).toContain(`OUCA_M_CATALOG_${CLOCK_VERSION}_0`);
    expect(JSON.parse(gas.cacheValue('OUCA_M_CATALOG_HEAD')!).catalogVersion).toBe(CLOCK_VERSION);
  });
});
