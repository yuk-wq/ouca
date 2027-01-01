// #291
// 項目の削除（deleteItem）。同時に消すもの、消せない場合、書く順、途中の失敗、更新番号。ダミーデータだけを使う。
// テストダブルの違い得る点: deleteColumn は列数を減らさない（本物は未確認。U-4（#73）で確認する）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BAND_TAB,
  BEAN_TAB,
  FILTER_TAB,
  ITEM_TAB,
  ITEM_X,
  NOT_FOUND,
  OPTION_TAB,
  SORT_TAB,
  balanceGroup,
  call,
  noChange,
  onBeforeLock,
  optionCol,
  rowNamed,
  scaleRow,
  setCell,
  setup,
  shown,
  writes,
  writtenTabs,
} from '../../../test/helpers/display-ops';
import {
  BAND,
  FILTER,
  ITEM,
  SORT,
  addRow,
  patch,
  removeRow,
} from '../../../test/helpers/menu-fixtures';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import { readMenuSheets } from '../../shared/menu/read';
import { collectRawMenuSheets } from '../publish/collect';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const BITTER = 'i7b6t5r4k';
const EXTRA = {
  bandWeak: 'r6q7w8e9r',
  bandStrong: 'r7t8y9u1i',
  filter: 'f7z8x9c1v',
  sort: 's7b8n9m1a',
} as const;

/** 項目「苦味」と、その区分け、無効の絞り込みと並べ替え、残っていた選択肢の列を足す。豆には値がある。 */
const withBitter = (s: MenuSheets) => {
  addRow(s.items, 7, scaleRow(BITTER, '苦味', ''));
  s.products.rows.forEach((r) => {
    const current = JSON.parse(r.valuesText) as Record<string, unknown>;
    r.valuesText = JSON.stringify({ ...current, [BITTER]: 2 });
  });
  addRow(s.bands, 5, {
    id: EXTRA.bandWeak,
    item: '苦味',
    name: '弱め',
    from: 1,
    to: 2,
    revision: 0,
  });
  addRow(s.bands, 6, {
    id: EXTRA.bandStrong,
    item: '苦味',
    name: '強め',
    from: 4,
    to: 5,
    revision: 0,
  });
  addRow(s.filters, 5, {
    id: EXTRA.filter,
    label: '苦味',
    target: '苦味',
    enabled: false,
    revision: 0,
  });
  addRow(s.sorts, 5, {
    id: EXTRA.sort,
    label: '苦味が強い順',
    target: '苦味',
    direction: '大きい順',
    enabled: false,
    revision: 0,
  });
  s.options.push({
    item: '苦味',
    columnNumber: 3,
    options: [{ value: '残り', row: 3 }],
    revision: 0,
    revisionNotNumber: false,
  });
};

const del = (id: string, revision = 0, ctx = ctxOf('1.0.0')) =>
  call('deleteItem', { id, revision }, ctx);

const errorsNow = () =>
  validateMenu(readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!)));

const inUse = (content: string, target: string, row: number, id: string) => ({
  ok: false,
  code: 'INVALID',
  errors: [
    {
      tab: ITEM_TAB,
      places: [{ row, rowId: id }],
      column: null,
      target,
      content,
    },
  ],
});

describe('シナリオ: 絞り込み・並べ替えで使用していない項目を削除できる', () => {
  it('項目の行、選択肢の列、区分けの行、無効の絞り込みと並べ替えの行が消え、残りの行は残る。豆の行は書かない', () => {
    const gas = setup(withBitter);
    const res = del(BITTER);
    expect(res).toEqual({
      ok: true,
      data: { id: BITTER, rewrittenTabs: ['選択肢', '区分け', '絞り込み', '並べ替え'] },
    });
    expect(rowNamed(gas, ITEM_TAB, 'name', '苦味')).toEqual([]);
    expect(rowNamed(gas, BAND_TAB, 'item', '苦味')).toEqual([]);
    expect(rowNamed(gas, FILTER_TAB, 'target', '苦味')).toEqual([]);
    expect(rowNamed(gas, SORT_TAB, 'target', '苦味')).toEqual([]);
    expect(optionCol(gas, '苦味')).toBe(0);
    expect(optionCol(gas, 'タグ')).toBe(1);
    expect(optionCol(gas, '産地')).toBe(2);
    expect(rowNamed(gas, BAND_TAB, 'item', '焙煎度')).toHaveLength(2);
    expect(rowNamed(gas, FILTER_TAB, 'target', '焙煎度')).toHaveLength(1);
    expect(rowNamed(gas, SORT_TAB, 'target', '焙煎度')).toHaveLength(1);
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
    expect(gas.sheetWrites.filter((w) => w.includes('setValue'))).toEqual([]);
    expect(errorsNow()).toEqual([]);
  });

  it('書く順は、並べ替え、絞り込み、区分け、選択肢の列、項目の行', () => {
    const gas = setup(withBitter);
    del(BITTER);
    const deletes = gas.events
      .filter((e) => /:delete(Rows|Column):/.test(e))
      .map((e) => e.split(':')[1]);
    expect(deletes).toEqual([SORT_TAB, FILTER_TAB, BAND_TAB, OPTION_TAB, ITEM_TAB]);
  });

  it('消すものが項目の行だけなら、rewrittenTabs は空', () => {
    const gas = setup();
    expect(del(ITEM.organic)).toEqual({
      ok: true,
      data: { id: ITEM.organic, rewrittenTabs: [] },
    });
    expect(rowNamed(gas, ITEM_TAB, 'name', 'オーガニック')).toEqual([]);
  });

  it('選択肢タブの列が1列だけのときは、列を足してから消す', () => {
    const gas = setup((s) => {
      patch(s.filters, 2, { enabled: false });
      s.options = s.options.filter((c) => c.item === 'タグ');
      removeRow(s.items, 5);
    });
    SpreadsheetApp.getActive()!.getSheetByName(OPTION_TAB)!.deleteColumns(2, 25);
    gas.resetRecords();
    expect(del(ITEM.tag)).toMatchObject({ ok: true });
    const options = gas.events.filter((e) => e.startsWith(`sheet:${OPTION_TAB}:`));
    expect(options.filter((e) => /insertColumnsAfter|deleteColumn/.test(e))).toEqual([
      `sheet:${OPTION_TAB}:insertColumnsAfter:1:1`,
      `sheet:${OPTION_TAB}:deleteColumn:1`,
    ]);
  });

  it('同じ名前の項目がほかにもあるときは、項目の行だけを消す（参照はもう一方に残る）', () => {
    const gas = setup((s) => {
      withBitter(s);
      addRow(s.items, 8, scaleRow('i8d7f6g5h', '苦味', ''));
    });
    expect(del(BITTER)).toEqual({ ok: true, data: { id: BITTER, rewrittenTabs: [] } });
    expect(rowNamed(gas, ITEM_TAB, 'name', '苦味')).toHaveLength(1);
    expect(rowNamed(gas, BAND_TAB, 'item', '苦味')).toHaveLength(2);
    expect(optionCol(gas, '苦味')).toBe(3);
  });

  it('項目名がシートの直接の編集で組み込みの候補と同じでも、組み込みを指す絞り込みと並べ替えは消さない', () => {
    const gas = setup((s) => {
      addRow(s.items, 7, { ...scaleRow(BITTER, 'カテゴリ', ''), kind: '有無', display: '' });
      addRow(s.filters, 5, {
        id: EXTRA.filter,
        label: 'カテゴリ',
        target: 'カテゴリ',
        enabled: true,
        revision: 0,
      });
    });
    expect(del(BITTER)).toMatchObject({ ok: true });
    expect(rowNamed(gas, FILTER_TAB, 'target', 'カテゴリ')).toHaveLength(1);
  });

  it('項目名がシートの直接の編集でグループの名前と同じでも、グループを指す絞り込みは残し、削除できる', () => {
    const gas = setup((s) => {
      addRow(s.items, 7, { ...scaleRow(BITTER, '味のバランス', ''), kind: '有無', display: '' });
      patch(s.filters, 2, { target: '味のバランス' });
    });
    expect(del(BITTER)).toMatchObject({ ok: true });
    expect(rowNamed(gas, FILTER_TAB, 'target', '味のバランス')).toHaveLength(1);
    expect(errorsNow()).toEqual([]);
  });
});

describe('項目の削除で、対象を取り違えない場合', () => {
  it('項目名が組み込みの並べ替えの対象（価格）と同じでも削除でき、組み込みの並べ替えは残る', () => {
    const gas = setup((s) => {
      addRow(s.items, 7, { ...scaleRow(BITTER, '価格', ''), kind: '有無', display: '' });
    });
    expect(del(BITTER)).toMatchObject({ ok: true });
    expect(rowNamed(gas, SORT_TAB, 'target', '価格')).toHaveLength(1);
  });

  it('同じ名前の選択肢の列が2つあるときは両方を消し、ほかの列は残る', () => {
    const column = (item: string, columnNumber: number) => ({
      item,
      columnNumber,
      options: [{ value: '残り', row: 3 }],
      revision: 0,
      revisionNotNumber: false,
    });
    const gas = setup((s) => {
      withBitter(s);
      s.options.push(column('苦味', 4), column('予備', 5));
    });
    expect(del(BITTER)).toMatchObject({ ok: true });
    expect(optionCol(gas, '苦味')).toBe(0);
    expect(optionCol(gas, '予備')).toBeGreaterThan(0);
  });

  it('段階評価でない項目のグループの欄は、所属に数えない（段階評価の最後の1件は削除できない）', () => {
    setup((s) => {
      patch(s.filters, 2, { target: '味のバランス' });
      patch(s.items, 6, { group: '味のバランス' });
    });
    expect(del(ITEM.acid)).toMatchObject({ ok: false, code: 'INVALID' });
  });

  it('段階評価でない項目は、グループの欄があっても、グループの最後の1件として扱わない', () => {
    setup((s) => {
      patch(s.filters, 2, { target: '別の味' });
      patch(s.items, 6, { group: '別の味' });
    });
    expect(del(ITEM.organic)).toMatchObject({ ok: true });
  });

  it('グループと同じ名前の項目がほかにあれば、最後の1件でも削除できる（絞り込みはその項目を指す）', () => {
    const gas = setup((s) => {
      patch(s.filters, 2, { target: '味のバランス' });
      patch(s.items, 6, { name: '味のバランス' });
    });
    expect(del(ITEM.acid)).toMatchObject({ ok: true });
    expect(rowNamed(gas, FILTER_TAB, 'target', '味のバランス')).toHaveLength(1);
  });
});

describe('シナリオ: 絞り込み・並べ替えで使用中の項目は削除できない', () => {
  it('有効な絞り込みと並べ替えで使っている「焙煎度」は INVALID。何も消さない', () => {
    const gas = setup();
    expect(del(ITEM.roast)).toMatchObject(
      inUse('絞り込み・並べ替えで使用中', '項目 焙煎度', 2, ITEM.roast),
    );
    expect(writes(gas)).toEqual([]);
    expect(gas.events.filter((e) => e.includes(':delete'))).toEqual([]);
  });

  it('message は、タブと行の番号と項目名の後に、同じ内容の文を続ける', () => {
    setup();
    expect(del(ITEM.roast)).toMatchObject({
      errors: [{ message: '項目 2行目『焙煎度』絞り込み・並べ替えで使用中' }],
    });
  });

  it('有効な絞り込みだけで使っていれば、絞り込みだけを文に出す', () => {
    setup();
    expect(del(ITEM.tag)).toMatchObject(inUse('絞り込みで使用中', '項目 タグ', 4, ITEM.tag));
  });

  it('有効な並べ替えだけで使っていれば、並べ替えだけを文に出す', () => {
    setup((s) => {
      removeRow(s.filters, 4);
    });
    expect(del(ITEM.roast)).toMatchObject(inUse('並べ替えで使用中', '項目 焙煎度', 2, ITEM.roast));
  });

  it('画面を開いた後に絞り込みが有効になったときも、ロックの中で読み直して止める', () => {
    const gas = setup(withBitter);
    onBeforeLock(() => setCell(gas, FILTER_TAB, 5, 'enabled', true));
    expect(del(BITTER)).toMatchObject({ ok: false, code: 'INVALID' });
    expect(rowNamed(gas, ITEM_TAB, 'name', '苦味')).toHaveLength(1);
    expect(rowNamed(gas, SORT_TAB, 'target', '苦味')).toHaveLength(1);
  });
});

describe('シナリオ: グループを指す絞り込みが有効なとき最後の1件は削除できない', () => {
  const groupFilter = (s: MenuSheets) => patch(s.filters, 2, { target: '味のバランス' });

  it('グループに1件だけ残った項目は INVALID。何も消さない', () => {
    const gas = setup(groupFilter);
    expect(del(ITEM.acid)).toMatchObject(
      inUse('絞り込み『味のバランス』の最後の1件', '項目 酸味', 3, ITEM.acid),
    );
    expect(writes(gas)).toEqual([]);
    expect(gas.events.filter((e) => e.includes(':delete'))).toEqual([]);
  });

  it('ほかに所属の項目があれば削除でき、絞り込みは残る', () => {
    const gas = setup(balanceGroup);
    expect(del(ITEM_X.sweet)).toMatchObject({ ok: true });
    expect(rowNamed(gas, FILTER_TAB, 'target', '味のバランス')).toHaveLength(1);
  });

  it('グループを指す絞り込みが無効なら、最後の1件を削除でき、絞り込みの行も消す', () => {
    const gas = setup((s) => {
      groupFilter(s);
      patch(s.filters, 2, { enabled: false });
    });
    expect(del(ITEM.acid)).toEqual({
      ok: true,
      data: { id: ITEM.acid, rewrittenTabs: ['絞り込み'] },
    });
    expect(rowNamed(gas, FILTER_TAB, 'target', '味のバランス')).toEqual([]);
    expect(errorsNow()).toEqual([]);
  });
});

describe('deleteItem の拒否（更新番号、行、引数、ロック）', () => {
  it('更新番号が違えば CONFLICT（鍵は行の ID）で、何も消さない', () => {
    const gas = setup((s) => {
      withBitter(s);
      patch(s.items, 7, { revision: 4 });
    });
    const res = del(BITTER, 3);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ [BITTER]: 4 });
    expect(gas.events.filter((e) => e.includes(':delete'))).toEqual([]);
  });

  it('項目の行がなければ INVALID。ロックを取らない', () => {
    const gas = setup();
    expect(del('i99999999')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ITEM_TAB, places: [], content: NOT_FOUND(ITEM_TAB) }],
    });
    noChange(gas);
  });

  it('引数の形が違えば BAD_REQUEST', () => {
    const gas = setup();
    for (const args of [null, { id: 1, revision: 0 }, { id: ITEM.organic, revision: -1 }]) {
      expect(call('deleteItem', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    }
    noChange(gas);
  });

  it('ロックが取れなければ BUSY で、何も消さない', () => {
    const gas = setup(withBitter);
    gas.config.lockAcquired = false;
    expect(del(BITTER)).toMatchObject({ ok: false, code: 'BUSY' });
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('deleteItem の途中の失敗', () => {
  /** そのタブの指定の呼び出しが例外になるスプレッドシート */
  const failingAt = (tab: string, method: 'deleteRows' | 'deleteColumn') => {
    const real = SpreadsheetApp.getActive()!;
    const spreadsheet = {
      ...real,
      getSheetByName: (name: string) => {
        const sheet = real.getSheetByName(name);
        if (name !== tab || sheet === null) return sheet;
        return {
          ...sheet,
          [method]: () => {
            throw new Error('Service error: Spreadsheets');
          },
        };
      },
    } as unknown as GoogleAppsScript.Spreadsheet.Spreadsheet;
    return { ...ctxOf('1.0.0'), spreadsheet };
  };

  it.each([
    [SORT_TAB, 'deleteRows'],
    [FILTER_TAB, 'deleteRows'],
    [BAND_TAB, 'deleteRows'],
    [OPTION_TAB, 'deleteColumn'],
    [ITEM_TAB, 'deleteRows'],
  ] as const)(
    '%s の削除で失敗しても、項目の行が残り、公開を止める誤りが出ず、同じ操作でやり直せる',
    (tab, method) => {
      const gas = setup(withBitter);
      expect(() => del(BITTER, 0, failingAt(tab, method))).toThrow();
      expect(rowNamed(gas, ITEM_TAB, 'name', '苦味')).toHaveLength(1);
      expect(errorsNow()).toEqual([]);
      expect(del(BITTER)).toMatchObject({ ok: true });
      expect(rowNamed(gas, ITEM_TAB, 'name', '苦味')).toEqual([]);
      expect(rowNamed(gas, BAND_TAB, 'item', '苦味')).toEqual([]);
      expect(errorsNow()).toEqual([]);
    },
  );

  it('消す行のあるタブのほかの行（区分け、絞り込み、並べ替え）の値は変わらない', () => {
    const gas = setup(withBitter);
    const before = [BAND.light, BAND.dark, FILTER.roast, SORT.light];
    del(BITTER);
    const ids = [BAND_TAB, FILTER_TAB, SORT_TAB].flatMap((tab) =>
      Array.from({ length: gas.tab(tab)!.lastRow() - 1 }, (_, i) => shown(gas, tab, i + 2, 'id')),
    );
    expect(ids).toEqual(expect.arrayContaining(before));
  });
});
