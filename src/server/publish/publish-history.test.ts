// 「メニューを公開」（T4-2。#27）。公開の履歴・タブ自動作成・送信失敗記録の上限のテスト（publish.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLOCK,
  CLOCK_LATER,
  CLOCK_PUBLISHED_AT,
  CLOCK_VERSION,
  ERROR_LOG_TAB,
  HISTORY,
  PUBLISHED_DATA,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
  historyContentJson,
  publishedMenuJson,
} from '../../../test/helpers/publish-book';
import { setSetting } from '../../../test/helpers/menu-fixtures';
import { publish, sheetsWithJsonLength, ss } from '../../../test/helpers/publish-ops';
import { CELL_LIMITS, COLOR_CODES, historyHeaders } from '../sheets/schema';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 公開のたびに、`_公開の履歴` タブに1回1行が残る', () => {
  it('公開日時、形式のバージョン、メニューのバージョン、内容（公開した Catalog の JSON）の1行が足される', () => {
    const gas = bookWith(eightBeans());
    publish();
    expect(gas.tab(HISTORY)!.displayRow(2, 4)).toEqual([
      CLOCK_PUBLISHED_AT,
      '1',
      CLOCK_VERSION,
      publishedMenuJson(gas),
    ]);
    expect(gas.tab(HISTORY)!.lastRow()).toBe(2);
  });

  it('公開のたびに1行ずつ足される', () => {
    const gas = bookWith(eightBeans());
    publish(CLOCK);
    publish(CLOCK_LATER);
    expect(gas.tab(HISTORY)!.lastRow()).toBe(3);
    expect(cellOf(gas, HISTORY, 3, 3)).toBe(cellOf(gas, PUBLISHED_DATA, 1, 2));
  });

  it('公開中のサーバー用の設定（通知先メール）は、履歴に残らない', () => {
    const sheets = eightBeans();
    setSetting(sheets, '通知先メール', 'owner@example.com');
    const gas = bookWith(sheets);
    publish();
    expect(gas.tab(HISTORY)!.displayRow(2, 26).join('')).not.toContain('owner@example.com');
    expect(cellOf(gas, PUBLISHED_DATA, 1, 4)).toContain('owner@example.com');
  });
});

describe('シナリオ: 公開の履歴は、直近50回だけ残る', () => {
  const old = (n: number) => Array.from({ length: n }, (_, i) => ['t', '1', `old-${i + 1}`, '{}']);

  it('50回分の行があるとき、古い方の1行が消え、新しい1行が足されて、50行になる', () => {
    const gas = bookWith(eightBeans(), { history: old(50) });
    publish();
    expect(gas.tab(HISTORY)!.lastRow()).toBe(51);
    expect(cellOf(gas, HISTORY, 2, 3)).toBe('old-2');
    expect(cellOf(gas, HISTORY, 50, 3)).toBe('old-50');
    expect(cellOf(gas, HISTORY, 51, 3)).toBe(CLOCK_VERSION);
  });

  it('49回分の行があるときは、消さずに50行になる', () => {
    const gas = bookWith(eightBeans(), { history: old(49) });
    publish();
    expect(gas.tab(HISTORY)!.lastRow()).toBe(51);
    expect(cellOf(gas, HISTORY, 2, 3)).toBe('old-1');
  });

  it('60回分の行があるとき（50回を超えて残っていたとき）は、新しい行を足して50行まで減る', () => {
    const gas = bookWith(eightBeans(), { history: old(60) });
    publish();
    expect(gas.tab(HISTORY)!.lastRow()).toBe(51);
    expect(cellOf(gas, HISTORY, 2, 3)).toBe('old-12');
    expect(cellOf(gas, HISTORY, 51, 3)).toBe(CLOCK_VERSION);
  });
});

describe('シナリオ: 公開の履歴の内容が5万字を超えるときは、右の列に分けて書く', () => {
  it('JSON が10万字のとき、4万5千字ずつ、見出し「内容1」「内容2」「内容3」の列に右へ分けて書かれ、つなぐと元の JSON に戻る', () => {
    const gas = bookWith(sheetsWithJsonLength(100000));
    publish();
    const row = gas.tab(HISTORY)!.displayRow(2, 6);
    expect(row.slice(3).map((c) => c.length)).toEqual([45000, 45000, 10000]);
    expect(gas.tab(HISTORY)!.displayRow(1, 6)).toEqual(historyHeaders(3));
    expect(historyContentJson(gas, 2)).toBe(publishedMenuJson(gas));
    expect(historyContentJson(gas, 2)).toHaveLength(100000);
  });

  it('JSON が5万字ちょうどのときは内容1だけ、5万1字のときは内容1と内容2に分かれる', () => {
    const exact = bookWith(sheetsWithJsonLength(CELL_LIMITS.maxChars));
    publish();
    expect(exact.tab(HISTORY)!.displayRow(1, 5)).toEqual([...historyHeaders(1), '']);
    expect(cellOf(exact, HISTORY, 2, 4)).toHaveLength(CELL_LIMITS.maxChars);
    expect(cellOf(exact, HISTORY, 2, 5)).toBe('');
    vi.unstubAllGlobals();
    const over = bookWith(sheetsWithJsonLength(CELL_LIMITS.maxChars + 1));
    publish();
    expect(over.tab(HISTORY)!.displayRow(1, 6)).toEqual([...historyHeaders(2), '']);
    expect(cellOf(over, HISTORY, 2, 4)).toHaveLength(CELL_LIMITS.chunkChars);
    expect(historyContentJson(over, 2)).toHaveLength(CELL_LIMITS.maxChars + 1);
  });

  it('見出しの列が足りないときは、公開のときに「内容2」「内容3」を足す。次の短い内容は、右の列を空のままにする', () => {
    const gas = bookWith(sheetsWithJsonLength(100000));
    publish(CLOCK);
    expect(gas.tab(HISTORY)!.displayRow(1, 6)).toEqual(historyHeaders(3));
    ss()
      .getSheetByName('豆')!
      .getRange(2, columnOfHeader(gas, '豆', '説明'))
      .setValue('');
    publish(CLOCK_LATER);
    expect(gas.tab(HISTORY)!.displayRow(1, 6)).toEqual(historyHeaders(3));
    expect(gas.tab(HISTORY)!.displayRow(3, 6).slice(4)).toEqual(['', '']);
    expect(cellOf(gas, HISTORY, 3, 4).length).toBeGreaterThan(0);
    expect(historyContentJson(gas, 3)).toBe(publishedMenuJson(gas));
  });
});

describe('シナリオ: `_公開の履歴` タブがなければ、公開のときに作られる', () => {
  it('タブがないとき、非表示、青、保護で作られ、見出しと1行が足される', () => {
    const gas = bookWith(eightBeans(), { history: null });
    expect(gas.tab(HISTORY)).toBeNull();
    publish();
    const tab = gas.tab(HISTORY)!;
    expect(tab.hidden).toBe(true);
    expect(tab.tabColor).toBe(COLOR_CODES.blue);
    expect(tab.protections.some((p) => p.scope === 'sheet')).toBe(true);
    expect(tab.displayRow(1, 4)).toEqual(historyHeaders(1));
    expect(tab.lastRow()).toBe(2);
    expect(cellOf(gas, HISTORY, 2, 3)).toBe(CLOCK_VERSION);
  });

  it('`_記録` タブがないときも、非表示、青、保護で作られる（行は足さない）', () => {
    const gas = bookWith(eightBeans(), { errorLog: null });
    publish();
    const tab = gas.tab(ERROR_LOG_TAB)!;
    expect(tab.hidden).toBe(true);
    expect(tab.tabColor).toBe(COLOR_CODES.blue);
    expect(tab.protections.some((p) => p.scope === 'sheet')).toBe(true);
    expect(tab.displayRow(1, 4)).toEqual(['日時', '種類', '受付番号', '内容']);
    expect(tab.lastRow()).toBe(1);
  });

  it('2つのタブがあるときは、タブを足さない', () => {
    const gas = bookWith(eightBeans());
    const before = gas.tabNames();
    gas.resetRecords();
    publish();
    expect(gas.tabNames()).toEqual(before);
    expect(gas.sheetWrites.filter((w) => w.startsWith('insertSheet'))).toEqual([]);
  });
});

describe('シナリオ: 通知メールの送信失敗の記録は、公開のときに200行までに減る', () => {
  const log = (n: number) =>
    Array.from({ length: n }, (_, i) => ['t', '通知メール', '', `log-${i + 1}`]);

  it('`_記録` に250行あるとき、古い50行が消え、200行になる', () => {
    const gas = bookWith(eightBeans(), { errorLog: log(250) });
    publish();
    expect(gas.tab(ERROR_LOG_TAB)!.lastRow()).toBe(201);
    expect(cellOf(gas, ERROR_LOG_TAB, 2, 4)).toBe('log-51');
    expect(cellOf(gas, ERROR_LOG_TAB, 201, 4)).toBe('log-250');
  });

  it('ちょうど200行のときは消さず、201行のときは1行だけ消す', () => {
    const exact = bookWith(eightBeans(), { errorLog: log(200) });
    publish();
    expect(exact.tab(ERROR_LOG_TAB)!.lastRow()).toBe(201);
    expect(cellOf(exact, ERROR_LOG_TAB, 2, 4)).toBe('log-1');
    vi.unstubAllGlobals();
    const over = bookWith(eightBeans(), { errorLog: log(201) });
    publish();
    expect(over.tab(ERROR_LOG_TAB)!.lastRow()).toBe(201);
    expect(cellOf(over, ERROR_LOG_TAB, 2, 4)).toBe('log-2');
  });
});
