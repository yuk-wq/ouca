// 「メニューを公開」（T4-2。#27）。テストダブルの GAS で、公開の中心の処理とメニュー OUCA の出し方を確かめる。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLOCK,
  CLOCK_LATER,
  CLOCK_PUBLISHED_AT,
  CLOCK_VERSION,
  ERROR_LOG_TAB,
  HISTORY,
  PUBLISHED_DATA,
  beanId,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
  historyContentJson,
  publishedMenuJson,
} from '../../../test/helpers/publish-book';
import {
  ITEM,
  PNG,
  addedIconRow,
  patch,
  pngOf,
  setSetting,
  setValues,
  toRaw,
  withAddedIcons,
  withGrind,
  withValues,
} from '../../../test/helpers/menu-fixtures';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { Gas } from '../../../test/fakes/gas';
import { buildCatalog } from '../../shared/menu/catalog';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { Catalog } from '../../shared/types';
import {
  CELL_LIMITS,
  COLOR_CODES,
  ID_FORMAT,
  ID_PREFIXES,
  historyHeaders,
  type IdTab,
} from '../sheets/schema';
import { putCatalogCache, readCatalogCache } from './cache';
import { commitPublish, preparePublish, publishMenu, type ReadyPublish } from './publish';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ss = () => SpreadsheetApp.getActive()!;
const publish = (clock = CLOCK) => publishMenu(ctxOf(), clock);
const expectedErrors = (sheets: MenuSheets) => validateMenu(readMenuSheets(toRaw(sheets)));
const catalogOf = (gas: Gas): Catalog => JSON.parse(publishedMenuJson(gas)) as Catalog;
const idPattern = (tab: IdTab) =>
  new RegExp(`^${ID_PREFIXES[tab]}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);
const lines = (alert: string | undefined) => (alert ?? '').split('\n');
const indexesOf = (events: string[], prefix: string) =>
  events.map((e, i) => (e.startsWith(prefix) ? i : -1)).filter((i) => i >= 0);

/** 公開する Catalog の JSON が、ちょうど length 字になるように、1つの豆の説明に字を足した入力。 */
function sheetsWithJsonLength(length: number, base: MenuSheets = eightBeans()): MenuSheets {
  const meta = { version: CLOCK_VERSION, publishedAt: CLOCK_PUBLISHED_AT };
  const plain = JSON.stringify(buildCatalog(base, meta).catalog).length;
  if (length < plain) throw new Error('基準の JSON より短くできない');
  patch(base.products, 2, { description: 'あ'.repeat(length - plain) });
  return base;
}

const emptyBeanId = (sheets: MenuSheets, rows: number[]) => {
  for (const row of rows) patch(sheets.products, row, { id: '' });
  return sheets;
};

describe('シナリオ: 誤りがなければ公開され、画面に出す内容が更新される', () => {
  it('表示中の豆が8行あり、誤りがない: 「8種類を公開しました」とトーストが出て、誤りのダイアログは出ない', () => {
    const gas = bookWith(eightBeans());
    publish();
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(gas.alerts).toEqual([]);
  });

  it('`_公開データ` の A1 にメニューの JSON、B1 にメニューのバージョン、C1 に公開日時、D1 にサーバー用の設定の JSON が入る', () => {
    const sheets = eightBeans();
    setSetting(sheets, '通知先メール', 'owner@example.com');
    const gas = bookWith(sheets);
    publish();
    const catalog = catalogOf(gas);
    expect(catalog.products).toHaveLength(8);
    expect(cellOf(gas, PUBLISHED_DATA, 1, 2)).toBe(CLOCK_VERSION);
    expect(catalog.version).toBe(CLOCK_VERSION);
    expect(cellOf(gas, PUBLISHED_DATA, 1, 3)).toBe(CLOCK_PUBLISHED_AT);
    expect(catalog.publishedAt).toBe(CLOCK_PUBLISHED_AT);
    expect(JSON.parse(cellOf(gas, PUBLISHED_DATA, 1, 4))).toEqual({
      notifyEmail: 'owner@example.com',
    });
  });

  it('受付中がオフのまま公開したときは、トーストに続けて「受付は停止中です。」が出る', () => {
    const sheets = eightBeans();
    setSetting(sheets, '受付中', false);
    const gas = bookWith(sheets);
    publish();
    expect(gas.toasts).toEqual(['8種類を公開しました。受付は停止中です。']);
  });

  it('commitPublish は、公開した豆の数、メニューのバージョン、公開日時を返す（T4-8 が使う）', () => {
    bookWith(eightBeans());
    const prepared = preparePublish(ss(), CLOCK);
    expect(prepared.type).toBe('ready');
    const result = commitPublish(ss(), prepared as ReadyPublish, LockService.getScriptLock());
    expect(result).toEqual({
      ok: true,
      value: { catalogVersion: CLOCK_VERSION, publishedAt: CLOCK_PUBLISHED_AT, products: 8 },
    });
  });

  it('`_公開データ` タブがないときは、何も書かずに例外にする（ローダーが「操作を完了できませんでした」にする）', () => {
    const gas = bookWith(emptyBeanId(eightBeans(), [3]));
    gas.removeTab(PUBLISHED_DATA);
    gas.resetRecords();
    expect(() => publish()).toThrow();
    expect(gas.writtenValues).toEqual([]);
    expect(gas.toasts).toEqual([]);
  });
});

describe('シナリオ: 桁区切りの書式が付いた100g価格で、メニューを公開できる', () => {
  it('1番目の豆の100g価格のセルに 1200 が入り、表示が「1,200」のとき、誤りにならずに公開され、メニューの100g価格は 1200 になる', () => {
    const gas = bookWith(eightBeans());
    const cell = ss()
      .getSheetByName('豆')!
      .getRange(2, columnOfHeader(gas, '豆', '100g価格'));
    cell.setValue(1200).setNumberFormat('#,##0');
    expect(cell.getDisplayValues()).toEqual([['1,200']]);
    publish();
    expect(gas.alerts).toEqual([]);
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(catalogOf(gas).products.find((p) => p.id === beanId(1))?.price100g).toBe(1200);
  });
});

describe('シナリオ: 公開中の受付中は、公開した値として `_公開データ` に残る', () => {
  it('受付中がオフで公開すると、公開済みメニューの受付中がオフになり、シートの受付中をオンに変えても、公開し直すまでオフのまま', () => {
    const sheets = eightBeans();
    setSetting(sheets, '受付中', false);
    const gas = bookWith(sheets);
    publish();
    expect(catalogOf(gas).settings.accepting).toBe(false);
    const valueCell = columnOfHeader(gas, '設定', '値');
    ss().getSheetByName('設定')!.getRange(2, valueCell).setValue('TRUE');
    expect(catalogOf(gas).settings.accepting).toBe(false);
    publish(CLOCK_LATER);
    expect(catalogOf(gas).settings.accepting).toBe(true);
  });
});

describe('シナリオ: 公開のたびにメニューのバージョンが変わる', () => {
  it('内容を変えずにもう一度公開すると、B1 のバージョンが前回と違う値になる', () => {
    const gas = bookWith(eightBeans());
    publish(CLOCK);
    const first = cellOf(gas, PUBLISHED_DATA, 1, 2);
    publish(CLOCK_LATER);
    const second = cellOf(gas, PUBLISHED_DATA, 1, 2);
    expect(first).toBe(CLOCK_VERSION);
    expect(second).not.toBe(first);
    expect(catalogOf(gas).version).toBe(second);
  });

  it('同じ秒に2回公開しても、乱数の4字が違えばバージョンが違う', () => {
    const gas = bookWith(eightBeans());
    publish({ ...CLOCK, suffix: 'aaaa' });
    const first = cellOf(gas, PUBLISHED_DATA, 1, 2);
    publish({ ...CLOCK, suffix: 'aaab' });
    expect(cellOf(gas, PUBLISHED_DATA, 1, 2)).not.toBe(first);
  });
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
    const row = gas.tab(HISTORY)!.displayRow(2, 26).join('');
    expect(row).not.toContain('owner@example.com');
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

describe('シナリオ: 誤りがあれば公開せず、場所つきで知らされる', () => {
  const kenyaRoastEmpty = () => {
    const sheets = eightBeans();
    setValues(sheets, 5, { [ITEM.acid]: 3 });
    return sheets;
  };
  const previous = [
    ['前回のメニュー', '前回のバージョン', '2026-01-01T00:00:00+09:00', '{"notifyEmail":""}'],
  ];
  const message = '豆 5行目『ケニア』焙煎度が空です';

  it('豆の表の5行目「ケニア」の焙煎度が空: ダイアログに見出しと「豆 5行目『ケニア』焙煎度が空です」が1行で出る', () => {
    const gas = bookWith(kenyaRoastEmpty());
    publish();
    expect(gas.alerts).toHaveLength(1);
    expect(lines(gas.alerts[0])[0]).toBe(
      '公開できませんでした。誤りが1件あります。直してから、もう一度公開してください。',
    );
    expect(lines(gas.alerts[0])).toContain(message);
    expect(gas.toasts).toEqual([]);
  });

  it('該当のセル（豆タブの「項目の値」の列の5行目）に、「OUCA: 」を付けたメモが付く', () => {
    const gas = bookWith(kenyaRoastEmpty());
    publish();
    expect(gas.tab('豆')!.note(5, columnOfHeader(gas, '豆', '項目の値'))).toBe(`OUCA: ${message}`);
  });

  it('`_公開データ` は変わらず、履歴も記録も足されず、ロックも取らず、キャッシュも置かない', () => {
    const gas = bookWith(kenyaRoastEmpty(), { published: previous });
    publish();
    expect(gas.tab(PUBLISHED_DATA)!.displayRow(1, 4)).toEqual(previous[0]);
    expect(gas.tab(PUBLISHED_DATA)!.lastRow()).toBe(1);
    expect(gas.tab(HISTORY)!.lastRow()).toBe(1);
    expect(gas.writtenValues).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.cachePuts).toEqual([]);
  });

  it('ID が空の行があっても、誤りがあるときは ID をシートに書かない', () => {
    const sheets = kenyaRoastEmpty();
    emptyBeanId(sheets, [3]);
    const gas = bookWith(sheets);
    publish();
    expect(cellOf(gas, '豆', 3, columnOfHeader(gas, '豆', 'ID'))).toBe('');
  });

  it('前回の公開で付いた「OUCA:」のメモは、誤りがなければ公開の前に消え、オーナーが付けたメモは消えない', () => {
    const gas = bookWith(eightBeans());
    const sheet = ss().getSheetByName('豆')!;
    sheet.getRange(2, 2, 1, 2).setNotes([['OUCA: 豆 2行目 前回の誤り', '来週入荷']]);
    publish();
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(gas.tab('豆')!.note(2, 2)).toBe('');
    expect(gas.tab('豆')!.note(2, 3)).toBe('来週入荷');
  });

  it('誤りを直して公開し直すと、前の誤りのメモが残らず、公開される', () => {
    const gas = bookWith(kenyaRoastEmpty());
    publish();
    const col = columnOfHeader(gas, '豆', '項目の値');
    expect(gas.tab('豆')!.note(5, col)).not.toBe('');
    ss()
      .getSheetByName('豆')!
      .getRange(5, col)
      .setValue(JSON.stringify(withValues({})));
    gas.resetRecords();
    publish();
    expect(gas.tab('豆')!.note(5, col)).toBe('');
    expect(gas.toasts).toEqual(['8種類を公開しました']);
  });

  it('オーナーが同じセルにメモを付けているときは、そのメモを書き換えず、誤りはダイアログにだけ出す', () => {
    const gas = bookWith(kenyaRoastEmpty());
    const col = columnOfHeader(gas, '豆', '項目の値');
    ss()
      .getSheetByName('豆')!
      .getRange(5, col)
      .setNotes([['来週入荷']]);
    publish();
    expect(gas.tab('豆')!.note(5, col)).toBe('来週入荷');
    expect(lines(gas.alerts[0])).toContain(message);
  });

  it('同じセルに複数の誤りがあるときは、1つのメモに文言を改行で並べ、「OUCA: 」は先頭にだけ付く', () => {
    const sheets = eightBeans();
    setValues(sheets, 5, {});
    const errors = expectedErrors(sheets).filter((e) => e.places.some((p) => p.row === 5));
    expect(errors.length).toBeGreaterThan(1);
    const gas = bookWith(sheets);
    publish();
    const note = gas.tab('豆')!.note(5, columnOfHeader(gas, '豆', '項目の値'));
    expect(note).toBe(`OUCA: ${errors.map((e) => e.message).join('\n')}`);
  });

  it('タブ全体の誤り（表示中の豆が0件）は、メモを付けずにダイアログにだけ出す', () => {
    const sheets = eightBeans();
    for (const row of sheets.products.rows) row.visible = false;
    const gas = bookWith(sheets);
    publish();
    expect(lines(gas.alerts[0])).toContain('表示中の豆が0件です');
    const snapshot = gas.snapshot() as unknown as { tabs: { notes: unknown[] }[] };
    expect(snapshot.tabs.every((t) => t.notes.length === 0)).toBe(true);
  });

  it('誤りが60件あるときも、上限を設けずに、60件すべてを1件1行で出す', () => {
    const sheets = eightBeans();
    const template = sheets.products.rows[0]!;
    sheets.products = {
      rows: Array.from({ length: 60 }, (_, i) => ({
        ...template,
        id: beanId(i + 1),
        name: `豆${i + 1}`,
        category: '',
      })),
      rowNumbers: Array.from({ length: 60 }, (_, i) => i + 2),
    };
    const errors = expectedErrors(sheets);
    expect(errors).toHaveLength(60);
    const gas = bookWith(sheets);
    publish();
    expect(lines(gas.alerts[0])[0]).toContain('誤りが60件あります');
    for (const e of errors) expect(lines(gas.alerts[0])).toContain(e.message);
  });
});

describe('シナリオ: 誤りが複数あれば一覧で知らされる', () => {
  it('5行目の焙煎度が空で、7行目の名前が空: 2件の誤りが、ダイアログに1件1行で出て、それぞれのセルにメモが付く', () => {
    const sheets = eightBeans();
    setValues(sheets, 5, { [ITEM.acid]: 3 });
    patch(sheets.products, 7, { name: '' });
    expect(expectedErrors(sheets)).toHaveLength(2);
    const gas = bookWith(sheets);
    publish();
    expect(lines(gas.alerts[0])[0]).toContain('誤りが2件あります');
    expect(lines(gas.alerts[0])).toContain('豆 5行目『ケニア』焙煎度が空です');
    expect(lines(gas.alerts[0])).toContain('豆 7行目 名前が空です');
    expect(gas.tab('豆')!.note(5, columnOfHeader(gas, '豆', '項目の値'))).toBe(
      'OUCA: 豆 5行目『ケニア』焙煎度が空です',
    );
    expect(gas.tab('豆')!.note(7, columnOfHeader(gas, '豆', '名前'))).toBe(
      'OUCA: 豆 7行目 名前が空です',
    );
  });
});

describe('シナリオアウトライン: 検証が誤りとして止める内容', () => {
  const examples: [string, (s: MenuSheets) => void][] = [
    ['豆の名前が空', (s) => patch(s.products, 5, { name: '' })],
    ['カテゴリがカテゴリタブにない名前', (s) => patch(s.products, 5, { category: '存在しない' })],
    [
      '焙煎度が 1〜7 の範囲外（段階の数 7 に対して 8）',
      (s) => setValues(s, 5, withValues({ [ITEM.roast]: 8 })),
    ],
    ['焙煎度が 1〜7 の範囲外（0）', (s) => setValues(s, 5, withValues({ [ITEM.roast]: 0 }))],
    ['豆の名前が重複している', (s) => patch(s.products, 6, { name: 'ケニア' })],
    [
      '段階評価の項目を絞り込みに使っているが区分けがない',
      (s) => {
        s.bands = { rows: [], rowNumbers: [] };
      },
    ],
    ['並べ替えの対象が、段階評価の項目でない', (s) => patch(s.sorts, 3, { target: '産地' })],
    [
      '表示中の豆が0件',
      (s) => {
        for (const r of s.products.rows) r.visible = false;
      },
    ],
    [
      '受け取り方法が0件',
      (s) => {
        for (const r of s.deliveries.rows) r.enabled = false;
      },
    ],
    [
      '使う並べ替えが0件',
      (s) => {
        for (const r of s.sorts.rows) r.enabled = false;
      },
    ],
    ['1種類の最小g が 1種類の上限g より大きい', (s) => setSetting(s, '1種類の最小g', 400)],
    ['合計の上限g が 1種類の最小g より小さい', (s) => setSetting(s, '合計の上限g', 50)],
    ['取扱終了の豆が表示になっている', (s) => patch(s.products, 5, { discontinued: true })],
    [
      '取扱終了にしていない豆が、取扱終了のカテゴリを使っている',
      (s) => patch(s.products, 5, { category: 'LIMITED' }),
    ],
    ['同じタブの ID が重なっている', (s) => patch(s.products, 6, { id: beanId(4) })],
    [
      '複数選択の項目の値に、候補にない値がある',
      (s) => setValues(s, 5, withValues({ [ITEM.taste]: ['存在しない味'] })),
    ],
  ];

  for (const [state, mutate] of examples) {
    it(`${state}: メニュー OUCA の公開が止まり、_公開データが変わらず、ダイアログに誤りが出る`, () => {
      const sheets = eightBeans();
      mutate(sheets);
      const errors = expectedErrors(sheets);
      expect(errors.length, '例の状態が、検証の誤りになっていない').toBeGreaterThan(0);
      const gas = bookWith(sheets);
      publish();
      expect(gas.tab(PUBLISHED_DATA)!.lastRow()).toBe(0);
      expect(gas.tab(HISTORY)!.lastRow()).toBe(1);
      expect(gas.toasts).toEqual([]);
      expect(gas.alerts).toHaveLength(1);
      expect(lines(gas.alerts[0])[0]).toContain(`誤りが${errors.length}件あります`);
      for (const e of errors) expect(lines(gas.alerts[0])).toContain(e.message);
    });
  }
});

describe('シナリオ: 段階の値が範囲の端ちょうどなら誤りにならない', () => {
  it('焙煎度の段階の数が 7 で、ある豆が 1、別の豆が 7: 焙煎度の誤りは出ず、公開される', () => {
    const sheets = eightBeans();
    setValues(sheets, 2, withValues({ [ITEM.roast]: 1 }));
    setValues(sheets, 5, withValues({ [ITEM.roast]: 7 }));
    expect(expectedErrors(sheets)).toEqual([]);
    const gas = bookWith(sheets);
    publish();
    expect(gas.alerts).toEqual([]);
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    const roasts = catalogOf(gas).products.map((p) => p.values['焙煎度']);
    expect(roasts[0]).toBe(1);
    expect(roasts[3]).toBe(7);
  });
});

describe('シナリオ: ID が空の行に、公開のときも ID が振られる', () => {
  const blanks = (): MenuSheets => {
    const sheets = withAddedIcons(withGrind(eightBeans()));
    patch(sheets.products, 3, { id: '' });
    patch(sheets.products, 6, { id: '' });
    patch(sheets.categories, 2, { id: '' });
    patch(sheets.deliveries, 3, { id: '' });
    patch(sheets.orderChoices, 2, { id: '' });
    patch(sheets.addedIcons, 2, { id: '' });
    patch(sheets.items, 4, { id: '' });
    patch(sheets.items, 6, { id: '' });
    patch(sheets.bands, 3, { id: '' });
    patch(sheets.filters, 2, { id: '' });
    patch(sheets.sorts, 3, { id: '' });
    return sheets;
  };
  const targets: [IdTab, number][] = [
    ['豆', 3],
    ['豆', 6],
    ['カテゴリ', 2],
    ['受け取り方法', 3],
    ['注文時の選択肢', 2],
    ['アイコン', 2],
    ['項目', 4],
    ['項目', 6],
    ['区分け', 3],
    ['絞り込み', 2],
    ['並べ替え', 3],
  ];

  it('豆、カテゴリ、受け取り方法、注文時の選択肢、アイコン、項目、区分け、絞り込み、並べ替えの空の ID に、そのタブの形式の ID が入る', () => {
    const gas = bookWith(blanks());
    publish();
    expect(gas.alerts).toEqual([]);
    for (const [tab, row] of targets) {
      expect(cellOf(gas, tab, row, columnOfHeader(gas, tab, 'ID')), `${tab} ${row}行目`).toMatch(
        idPattern(tab),
      );
    }
  });

  it('すでに ID がある行の ID は変わらず、公開し直しても、振った ID は変わらない', () => {
    const gas = bookWith(blanks());
    publish();
    const idCol = columnOfHeader(gas, '豆', 'ID');
    expect(cellOf(gas, '豆', 2, idCol)).toBe(beanId(1));
    const assigned = cellOf(gas, '豆', 3, idCol);
    publish(CLOCK_LATER);
    expect(cellOf(gas, '豆', 3, idCol)).toBe(assigned);
    expect(cellOf(gas, '豆', 2, idCol)).toBe(beanId(1));
  });

  it('公開したメニューの豆の ID は、シートに書いた ID と同じ', () => {
    const gas = bookWith(blanks());
    publish();
    const idCol = columnOfHeader(gas, '豆', 'ID');
    const ids = catalogOf(gas).products.map((p) => p.id);
    expect(ids[1]).toBe(cellOf(gas, '豆', 3, idCol));
    expect(ids[4]).toBe(cellOf(gas, '豆', 6, idCol));
  });

  it('準備（preparePublish）は、振る ID を返すだけで、シートに書かない', () => {
    const gas = bookWith(blanks());
    gas.resetRecords();
    const prepared = preparePublish(ss(), CLOCK);
    expect(prepared.type).toBe('ready');
    expect((prepared as ReadyPublish).assigned).toHaveLength(targets.length);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('シナリオ: 公開しても入力規則は付け直さない', () => {
  it('項目タブで焙煎度の段階の数を 7 から 5 に変え、豆の焙煎度がすべて 1〜5 のとき、公開しても、豆の表の入力規則と、ほかのタブは変わらない', () => {
    const sheets = eightBeans();
    patch(sheets.items, 2, { levels: 5 });
    patch(sheets.bands, 4, { from: 4, to: 5 });
    expect(expectedErrors(sheets)).toEqual([]);
    const gas = bookWith(sheets);
    const before = gas.snapshot([PUBLISHED_DATA, HISTORY, ERROR_LOG_TAB]);
    gas.resetRecords();
    publish();
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(gas.snapshot([PUBLISHED_DATA, HISTORY, ERROR_LOG_TAB])).toEqual(before);
    expect(gas.sheetWrites.filter((w) => /Validation|ConditionalFormat|protect/i.test(w))).toEqual(
      [],
    );
  });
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
    expect(indexesOf(events, 'read:').every((i) => i < lock)).toBe(true);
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
    expect(commitPublish(ss(), prepared, LockService.getScriptLock())).toEqual({
      ok: false,
      code: 'BUSY',
    });
    expect(gas.writtenValues).toEqual([]);
  });

  it('振る先の ID のセルが、準備の後に別の画面で先に埋まったときは、何も書かずに CHANGED を返し、ロックを外す', () => {
    const gas = bookWith(emptyBeanId(eightBeans(), [3, 6]));
    const prepared = preparePublish(ss(), CLOCK) as ReadyPublish;
    const idCol = columnOfHeader(gas, '豆', 'ID');
    ss().getSheetByName('豆')!.getRange(6, idCol).setValue('b99999999');
    gas.resetRecords();
    expect(commitPublish(ss(), prepared, LockService.getScriptLock())).toEqual({
      ok: false,
      code: 'CHANGED',
    });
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
    expect(commitPublish(ss(), prepared, LockService.getScriptLock())).toEqual({
      ok: false,
      code: 'CHANGED',
    });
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
    // 書いたのは、テストが差し込んだ別の画面の ID だけ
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

describe('シナリオ: 受付停止中の公開データに豆を含めるかは、T2-1 の決定に従う', () => {
  it('受付中がオフで公開すると、Catalog の products に豆が含まれ、受付中はオフになる', () => {
    const sheets = eightBeans();
    setSetting(sheets, '受付中', false);
    const gas = bookWith(sheets);
    publish();
    const catalog = catalogOf(gas);
    expect(catalog.products).toHaveLength(8);
    expect(catalog.settings.accepting).toBe(false);
  });
});

describe('シナリオ: 注文時の選択肢タブとアイコンタブを読んで、メニューに入れる', () => {
  it('注文時の選択肢の有効な候補と、豆が使う足したアイコン「追加_ゲイシャ」の画像が、公開データのメニューに入る', () => {
    const sheets = withAddedIcons(withGrind(eightBeans()));
    patch(sheets.products, 2, { icon: '追加_ゲイシャ' });
    const gas = bookWith(sheets);
    publish();
    const catalog = catalogOf(gas);
    expect(catalog.orderChoices).toEqual([
      {
        name: '挽き方',
        values: [
          { value: '豆のまま', fee: 0 },
          { value: '中挽き', fee: 50 },
        ],
      },
    ]);
    expect(catalog.addedIcons).toEqual({ 追加_ゲイシャ: PNG });
  });
});

describe('シナリオ: 豆とカテゴリが使っていない足したアイコンは、メニューに入れない', () => {
  it('アイコンタブに、豆もカテゴリも使っていないアイコンがあるとき、そのアイコンは公開データのメニューに入らない', () => {
    const season = pngOf(60);
    const sheets = withAddedIcons(eightBeans());
    patch(sheets.addedIcons, 3, { image: season });
    patch(sheets.products, 2, { icon: '追加_ゲイシャ' });
    const gas = bookWith(sheets);
    publish();
    expect(Object.keys(catalogOf(gas).addedIcons)).toEqual(['追加_ゲイシャ']);
    expect(publishedMenuJson(gas)).not.toContain('追加_季節');
    expect(publishedMenuJson(gas)).not.toContain(season);
  });
});

describe('シナリオ: 足したアイコンを含むメニューが大きくても、公開データと公開の履歴を欠けずに書く', () => {
  it('足したアイコンの合計が上限（10万字）のとき、`_公開データ` と `_公開の履歴` が、セルに入る字数ごとに分けて書かれ、読み戻すと元の JSON に戻る', () => {
    const sheets = eightBeans();
    const names = ['追加_a', '追加_b', '追加_c', '追加_d', '追加_e'];
    sheets.addedIcons = {
      rows: names.map((name, i) =>
        addedIconRow(`a${String(i).padStart(8, '0')}`, name, pngOf(20000)),
      ),
      rowNumbers: names.map((_, i) => i + 2),
    };
    names.forEach((name, i) => patch(sheets.products, i + 2, { icon: name }));
    expect(expectedErrors(sheets)).toEqual([]);
    const gas = bookWith(sheets);
    publish();
    expect(gas.alerts).toEqual([]);
    const json = publishedMenuJson(gas);
    expect(json.length).toBeGreaterThan(100000);
    expect(Object.keys((JSON.parse(json) as Catalog).addedIcons)).toEqual(names);
    expect(cellOf(gas, PUBLISHED_DATA, 1, 1)).toHaveLength(CELL_LIMITS.chunkChars);
    expect(cellOf(gas, PUBLISHED_DATA, 3, 1).length).toBeGreaterThan(0);
    expect(historyContentJson(gas, 2)).toBe(json);
    expect(readCatalogCache(CacheService.getScriptCache()!)).toBe(json);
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
    expect(writes[0]!.values.map((r) => r[0])).toEqual([publishedMenuJson(gas), '', '']);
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
