// 「メニューを公開」（T4-2。#27）。正常公開・ID 付与・入力規則・選択肢とアイコンのテスト。
// 履歴・記録は publish-history.test.ts、検証エラーは publish-validation.test.ts、ロック・分割保存・キャッシュは publish-storage-lock.test.ts に分けている。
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
  PNG,
  ORDER_CHOICE,
  addedIconRow,
  patch,
  pngOf,
  setSetting,
  withAddedIcons,
  withGrind,
} from '../../../test/helpers/menu-fixtures';
import {
  catalogOf,
  emptyBeanId,
  expectedErrors,
  idPattern,
  publish,
  ss,
} from '../../../test/helpers/publish-ops';
import type { MenuSheets } from '../../shared/menu/types';
import type { Catalog } from '../../shared/types';
import { CELL_LIMITS, type IdTab } from '../sheets/schema';
import { readCatalogCache } from './cache';
import { commitPublish, preparePublish, type ReadyPublish } from './publish';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

// #166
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
          { id: ORDER_CHOICE.plain, value: '豆のまま', fee: 0 },
          { id: ORDER_CHOICE.medium, value: '中挽き', fee: 50 },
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
