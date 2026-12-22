// T4-8（#60）。T4-0 枠組み・バージョン拒否・listProducts・空ID付与・フラグ切替・豆追加・取扱終了。
// 値の形式・JSON は products-values-format.test.ts、ロック・競合・検証は products-locking-validation.test.ts、
// 並び替えは products-reorder.test.ts、空行・メモ行・書き込み呼び出し・空行判定は products-reorder-rows.test.ts に分けている。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse } from '../../../test/fakes/loader-helpers';
import { ITEM, patch } from '../../../test/helpers/menu-fixtures';
import {
  ID_PATTERN,
  NAMES,
  PRODUCT_TAB,
  V,
  call,
  col,
  fieldsOf,
  flags,
  idsInSheet,
  productsOf,
  rawCell,
  rowOfBean,
  save,
  setup,
  shown,
  text,
  writes,
} from '../../../test/helpers/products-ops';
import {
  beanId,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
} from '../../../test/helpers/publish-book';
import { setUpWithRealModule } from '../../../test/helpers/real-module';
import * as loader from '../../loader/main';
import { MODULE_OPS, type SaveRowData } from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';
import type { ProductRow } from '../../shared/types';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: このタスクの操作は、T4-0 の枠組みに載り、操作の一覧にある', () => {
  it('モジュールの adminOps に、このタスクの4つの操作があり、どれも admin-api.md の操作の一覧 MODULE_OPS にある', () => {
    for (const op of ['listProducts', 'reorderRows', 'saveProduct', 'setProductFlags']) {
      expect(mod.adminOps).toContain(op);
    }
    for (const op of mod.adminOps) expect(MODULE_OPS as readonly string[]).toContain(op);
  });

  it('adminOps に、ローダーの処理の名前を入れない', () => {
    for (const op of [
      'getSystemVersion',
      'checkSystemUpdate',
      'applySystemUpdate',
      'rollbackSystem',
    ]) {
      expect(mod.adminOps).not.toContain(op);
    }
  });

  it('ローダーの adminCall から、4つの操作が UNKNOWN_OP にならずに呼べる（所有アカウント認証、一覧の照合はローダー）', () => {
    const gas = bookWith(eightBeans());
    setUpWithRealModule(gas, V);
    for (const op of mod.adminOps) {
      const res = parse(loader.adminCall(JSON.stringify({ op, systemVersion: V, args: {} })));
      expect(res.code, op).not.toBe('UNKNOWN_OP');
    }
    const list = parse(
      loader.adminCall(JSON.stringify({ op: 'listProducts', systemVersion: V, args: {} })),
    );
    expect(list.ok).toBe(true);
    expect(list.data.products).toHaveLength(8);
  });
});

describe('シナリオ: 画面のバージョンが違うとき、モジュールの操作は拒否される', () => {
  it.each([...mod.adminOps])(
    '%s: 再読み込みを促す理由（OUTDATED）で拒否し、シートに書かない',
    (op) => {
      const gas = bookWith(eightBeans());
      setUpWithRealModule(gas, V);
      gas.resetRecords();
      const res = parse(loader.adminCall(JSON.stringify({ op, systemVersion: '0.0.1', args: {} })));
      expect(res).toMatchObject({ ok: false, code: 'OUTDATED' });
      expect(gas.sheetWrites).toEqual([]);
    },
  );
});

describe('listProducts', () => {
  it('取扱終了を含む8つの豆を、シートの行の順に、項目の値を読んだ形で返す。返り値は JSON にできる', () => {
    setup((s) => patch(s.products, 3, { discontinued: true, visible: false }));
    const res = call('listProducts', {});
    expect(res.ok).toBe(true);
    const data = (res as { data: any }).data;
    expect(data.products.map((p: ProductRow) => p.id)).toEqual(NAMES.map((_, i) => beanId(i + 1)));
    expect(data.products[1]).toMatchObject({ name: 'ブラジル', discontinued: true, revision: 0 });
    expect(data.products[0].values).toEqual({ [ITEM.roast]: 4, [ITEM.acid]: 3 });
    expect(data.items.map((i: { id: string }) => i.id)).toContain(ITEM.roast);
    expect(data.categories.map((c: { name: string }) => c.name)).toContain('STANDARD');
    expect(Array.isArray(data.optionColumns)).toBe(true);
    expect(JSON.parse(JSON.stringify(res))).toEqual(res);
  });

  it('項目の値のセルが JSON として読めない豆も一覧に出し、値は空として返す', () => {
    setup((s) => patch(s.products, 2, { valuesText: '{"i2r4t6y8u":4,' }));
    const first = productsOf()[0]!;
    expect(first.id).toBe(beanId(1));
    expect(first.values).toEqual({});
  });
});

// #166
describe('シナリオ: 桁区切りの書式が付いた100g価格を、管理画面の豆の一覧で読める', () => {
  it('1番目の豆の100g価格のセルに 1200 が入り、表示が「1,200」のとき、listProducts の100g価格は 1200 で返る', () => {
    const gas = setup();
    const cell = SpreadsheetApp.getActive()!
      .getSheetByName(PRODUCT_TAB)!
      .getRange(rowOfBean(1), col(gas, '100g価格'));
    cell.setValue(1200).setNumberFormat('#,##0');
    expect(cell.getDisplayValues()).toEqual([['1,200']]);
    expect(productsOf()[0]!.price100g).toBe(1200);
  });
});

describe('シナリオ: ID が空の行は、読むときに短いロックの中で ID が振られてから返る', () => {
  const emptyIds = (s: MenuSheets) => {
    patch(s.products, 4, { id: '' });
    patch(s.categories, 3, { id: '' });
  };

  it('豆とカテゴリの空の ID に、それぞれのタブの形の ID を振ってから返し、すでにある ID は変えない', () => {
    const gas = setup(emptyIds);
    const res = call('listProducts', {});
    const data = (res as { data: { products: ProductRow[]; categories: { id: string }[] } }).data;
    expect(data.products[2]!.id).toMatch(ID_PATTERN('b'));
    expect(data.categories[1]!.id).toMatch(ID_PATTERN('c'));
    expect(data.products.map((p) => p.id).filter((_, i) => i !== 2)).toEqual(
      NAMES.map((_, i) => beanId(i + 1)).filter((_, i) => i !== 2),
    );
    expect(cellOf(gas, PRODUCT_TAB, 4, col(gas, 'ID'))).toBe(data.products[2]!.id);
    expect(cellOf(gas, 'カテゴリ', 3, columnOfHeader(gas, 'カテゴリ', 'ID'))).toBe(
      data.categories[1]!.id,
    );
  });

  it('書くのはロックの中だけで、flush してからロックを外す', () => {
    const gas = setup(emptyIds);
    call('listProducts', {});
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(lockAt).toBeGreaterThanOrEqual(0);
    expect(writeAt.length).toBeGreaterThan(0);
    for (const i of writeAt) expect(i > lockAt && i < releaseAt).toBe(true);
    expect(ev.indexOf('flush')).toBeGreaterThan(writeAt[writeAt.length - 1]!);
    expect(ev.indexOf('flush')).toBeLessThan(releaseAt);
  });

  it('ロックが取れなければ、何も書かずに BUSY', () => {
    const gas = setup(emptyIds);
    gas.config.lockAcquired = false;
    expect(call('listProducts', {})).toMatchObject({ ok: false, code: 'BUSY' });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('空の ID がなければ、ロックを取らず、何も書かない', () => {
    const gas = setup();
    expect(call('listProducts', {}).ok).toBe(true);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: 豆の表示、売り切れ、NEW を切り替えると、下書きに保存される', () => {
  const off = (s: MenuSheets) => patch(s.products, 2, { visible: false });

  it('表示、売り切れ、NEW をオンにすると、豆の行が真偽で書き換わり、更新番号が1増える', () => {
    const gas = setup(off);
    const res = flags(1, { visible: true, soldOut: true, isNew: true });
    expect(res).toEqual({
      ok: true,
      data: { id: beanId(1), revision: 1, rewrittenTabs: [] },
    });
    expect(rawCell(gas, 1, '表示')).toBe(true);
    expect(rawCell(gas, 1, '売り切れ')).toBe(true);
    expect(rawCell(gas, 1, 'NEW')).toBe(true);
    expect(shown(gas, 1, '更新番号')).toBe('1');
  });

  it('送った欄だけを変え、送らなかった欄と、ほかの豆の行は変えない', () => {
    const gas = setup(off);
    flags(1, { soldOut: true });
    expect(rawCell(gas, 1, '売り切れ')).toBe(true);
    expect(shown(gas, 1, '表示')).toBe('FALSE');
    expect(shown(gas, 2, '更新番号')).toBe('0');
    expect(shown(gas, 2, '売り切れ')).toBe('FALSE');
  });

  it('公開データには書かない（公開するまでアプリには出ない）', () => {
    const gas = setup(off);
    flags(1, { visible: true });
    expect(gas.writtenValues.filter((w) => w.tab === '_公開データ')).toEqual([]);
    expect(gas.writtenValues.every((w) => w.tab === PRODUCT_TAB)).toBe(true);
  });
});

describe('シナリオ: 豆を足すと、ID が振られ、表示しない状態で保存される', () => {
  it('fields.visible が true でも、豆の ID が振られ、表示はオフ、更新番号は 1 で、最後の行に足される', () => {
    const gas = setup();
    const fields = fieldsOf(beanId(1), { name: '新しい豆', visible: true });
    const res = call('saveProduct', { id: null, revision: null, fields });
    expect(res.ok).toBe(true);
    const data = (res as { data: SaveRowData }).data;
    expect(data.id).toMatch(ID_PATTERN('b'));
    expect(data).toMatchObject({ revision: 1, rewrittenTabs: [] });
    const row = 10;
    expect(gas.tab(PRODUCT_TAB)!.value(row, col(gas, 'ID'))).toBe(data.id);
    expect(gas.tab(PRODUCT_TAB)!.value(row, col(gas, '表示'))).toBe(false);
    expect(cellOf(gas, PRODUCT_TAB, row, col(gas, '更新番号'))).toBe('1');
    expect(idsInSheet(gas, 10).slice(0, 8)).toEqual(NAMES.map((_, i) => beanId(i + 1)));
  });

  it('新しい豆の必須が空なら、保存せずに INVALID（作った ID の行の誤りとして知らせる）', () => {
    const gas = setup();
    const fields = fieldsOf(beanId(1), { name: '新しい豆', values: {} });
    const res = call('saveProduct', { id: null, revision: null, fields });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect((res as any).errors[0].message).toBe('豆 10行目『新しい豆』焙煎度が空です');
    expect(writes(gas)).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('新しい豆の ID が既存の行と重なったら、作り直して、重ならない ID で書く', () => {
    const gas = setup();
    const first = [0, 0, 0, 0, 0, 0, 0, 1.5 / 36];
    let calls = 0;
    const random = vi.spyOn(Math, 'random').mockImplementation(() => first[calls++] ?? 0.5);
    const fields = fieldsOf(beanId(1), { name: '新しい豆' });
    const res = call('saveProduct', { id: null, revision: null, fields });
    expect(res.ok).toBe(true);
    expect(random.mock.calls.length).toBeGreaterThan(first.length);
    const ids = idsInSheet(gas, 10);
    expect(new Set(ids).size).toBe(ids.length);
    expect((res as { data: SaveRowData }).data.id).not.toBe(beanId(1));
  });
});

describe('シナリオ: 取扱終了の豆は表示にできない', () => {
  it('取扱終了の豆を表示にして保存すると、入力の誤りとして拒否し、書かない', () => {
    const gas = setup();
    const res = save(2, { discontinued: true, visible: true });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '豆',
          places: [{ row: 3, rowId: beanId(2) }],
          column: '表示',
          message: '豆 3行目『ブラジル』は取扱終了なのに、表示になっています',
        },
      ],
    });
    expect(writes(gas)).toEqual([]);
  });

  it('取扱終了の豆の表示だけを切り替える操作も、INVALID', () => {
    const gas = setup((s) => patch(s.products, 3, { discontinued: true, visible: false }));
    expect(flags(2, { visible: true })).toMatchObject({ ok: false, code: 'INVALID' });
    expect(shown(gas, 2, '表示')).toBe('FALSE');
  });
});

describe('シナリオ: 豆を取扱終了にする操作で、豆は削除されず、取扱終了になる', () => {
  it('豆の行は残り、取扱終了になる。ID と行の位置は変わらない', () => {
    const gas = setup();
    const res = save(2, { discontinued: true, visible: false });
    expect(res).toMatchObject({ ok: true, data: { id: beanId(2), revision: 1 } });
    expect(rawCell(gas, 2, '取扱終了')).toBe(true);
    expect(idsInSheet(gas)).toEqual(NAMES.map((_, i) => beanId(i + 1)));
    expect(text(gas, 2, '名前')).toBe('ブラジル');
    expect(productsOf()[1]).toMatchObject({ id: beanId(2), discontinued: true });
  });

  it('取扱終了の豆を、取扱終了でなくして保存し直せる', () => {
    setup((s) => patch(s.products, 3, { discontinued: true, visible: false }));
    expect(save(2, { discontinued: false })).toMatchObject({ ok: true });
  });
});
