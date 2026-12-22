// T4-8（#60）。管理画面の保存の土台と、豆の操作（listProducts、saveProduct、setProductFlags、reorderRows）。
// モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse } from '../../../test/fakes/loader-helpers';
import type { Gas } from '../../../test/fakes/gas';
import { ITEM, patch } from '../../../test/helpers/menu-fixtures';
import {
  beanId,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
} from '../../../test/helpers/publish-book';
import { ctxOf, seedRandom } from '../../../test/helpers/sheet-book';
import { setUpWithRealModule } from '../../../test/helpers/real-module';
import * as loader from '../../loader/main';
import type { ModuleContext } from '../../loader/contract';
import {
  MODULE_OPS,
  type ProductFields,
  type RowTarget,
  type SaveRowData,
} from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';
import type { ProductRow } from '../../shared/types';
import { readMenuSheets } from '../../shared/menu/read';
import type { RawMenuSheets } from '../../shared/menu/types';
import { TABS, ID_FORMAT, normalizeHeader } from '../sheets/schema';
import { isBlankRow, tabSpec } from './base';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
const PRODUCT_TAB = '豆';
const ID_PATTERN = (prefix: string) =>
  new RegExp(`^${prefix}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

/** 豆 n 番目（1 始まり）のシートの行の番号 */
const rowOfBean = (n: number) => n + 1;
const NAMES = [
  'エチオピア',
  'ブラジル',
  'コロンビア',
  'ケニア',
  'グアテマラ',
  'ルワンダ',
  'ペルー',
  'タンザニア',
];

type Call = ReturnType<typeof mod.admin>;
const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

/** テストダブルのスプレッドシート。豆は 8 行（2〜9 行目）で、誤りがない。更新番号はすべて 0 */
function setup(edit: (sheets: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  edit(sheets);
  const gas = bookWith(sheets);
  gas.resetRecords();
  return gas;
}

const col = (gas: Gas, header: string) => columnOfHeader(gas, PRODUCT_TAB, header);
const rawCell = (gas: Gas, n: number, header: string) =>
  gas.tab(PRODUCT_TAB)!.value(rowOfBean(n), col(gas, header));
const shown = (gas: Gas, n: number, header: string) =>
  cellOf(gas, PRODUCT_TAB, rowOfBean(n), col(gas, header));
/** 先頭の ' を除いた、文字の欄の表示 */
const text = (gas: Gas, n: number, header: string) => shown(gas, n, header).replace(/^'/, '');
const idsInSheet = (gas: Gas, last = 9) =>
  Array.from({ length: last - 1 }, (_, i) => cellOf(gas, PRODUCT_TAB, i + 2, col(gas, 'ID')));
const valuesInSheet = (gas: Gas, n: number): Record<string, unknown> =>
  JSON.parse(text(gas, n, '項目の値')) as Record<string, unknown>;

const productsOf = (): ProductRow[] => {
  const res = call('listProducts', {});
  if (!res.ok) throw new Error(`listProducts: ${res.code}`);
  return (res.data as { products: ProductRow[] }).products;
};
const fieldsOf = (id: string, over: Partial<ProductFields> = {}): ProductFields => {
  const { id: _id, revision: _revision, ...fields } = productsOf().find((p) => p.id === id)!;
  return { ...fields, ...over };
};
const save = (n: number, over: Partial<ProductFields> = {}, revision = 0) =>
  call('saveProduct', { id: beanId(n), revision, fields: fieldsOf(beanId(n), over) });
const flags = (n: number, f: Record<string, boolean>, revision = 0) =>
  call('setProductFlags', { id: beanId(n), revision, flags: f });
const targetsOf = (): RowTarget[] => productsOf().map((p) => ({ id: p.id, revision: p.revision }));
const writes = (gas: Gas) => gas.events.filter((e) => /^sheet:[^:]+:set/.test(e));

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

describe('シナリオ: 読んだ後に別の保存があれば、保存せずに知らせる', () => {
  it('読んだときの更新番号が3で、シートの更新番号が4なら、CONFLICT で今の更新番号を返し、書かない', () => {
    const gas = setup((s) => patch(s.products, 2, { revision: 4 }));
    const res = flags(1, { soldOut: true }, 3);
    expect(res).toMatchObject({
      ok: false,
      code: 'CONFLICT',
      currentRevisions: { [beanId(1)]: 4 },
    });
    expect(writes(gas)).toEqual([]);
    expect(shown(gas, 1, '売り切れ')).toBe('FALSE');
  });

  it('saveProduct も同じ。更新番号が同じなら保存でき、更新番号は 4 になる', () => {
    const gas = setup((s) => patch(s.products, 2, { revision: 3 }));
    expect(save(1, { name: 'エチオピア2' }, 2)).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(save(1, { name: 'エチオピア2' }, 3)).toMatchObject({ ok: true, data: { revision: 4 } });
    expect(shown(gas, 1, '更新番号')).toBe('4');
  });
});

describe('シナリオ: 保存は、ロックを取り、更新番号を読み直して比べ、書いてからロックを外す', () => {
  it('検証の読み取りはロックの外、ロックを取った後に更新番号を読み直し、書き、flush してからロックを外す', () => {
    const gas = setup();
    expect(flags(1, { soldOut: true }).ok).toBe(true);
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const firstRead = ev.indexOf('read:豆');
    const writeAt = ev.map((e, i) => (e.startsWith('sheet:豆:set') ? i : -1)).filter((i) => i >= 0);
    const flushAt = ev.indexOf('flush');
    expect(firstRead).toBeGreaterThanOrEqual(0);
    expect(firstRead).toBeLessThan(lockAt);
    expect(ev.slice(lockAt, writeAt[0]).includes('read:豆')).toBe(true);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
    expect(
      ev.slice(releaseAt + 1).filter((e) => e.startsWith('sheet:') && e.includes(':set')),
    ).toEqual([]);
  });

  it('書く途中で例外になっても、ロックを外す前に flush が呼ばれ、例外は呼び出し元へ伝わる（FAILED にするのはローダー）', () => {
    const gas = setup();
    const real = ctxOf(V);
    const failing = {
      ...real,
      spreadsheet: new Proxy(real.spreadsheet, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver);
          if (prop !== 'getSheetByName')
            return typeof value === 'function' ? value.bind(target) : value;
          return (name: string) => {
            const sheet = target.getSheetByName(name);
            if (!sheet) return sheet;
            return new Proxy(sheet, {
              get(s, p) {
                const v = Reflect.get(s, p, s);
                if (p !== 'getRange') return typeof v === 'function' ? v.bind(s) : v;
                return (...a: unknown[]) =>
                  new Proxy((v as (...x: unknown[]) => object).apply(s, a), {
                    get(r, q) {
                      const rv = Reflect.get(r, q, r);
                      if (typeof q === 'string' && q.startsWith('set')) {
                        return () => {
                          throw new Error('write failed');
                        };
                      }
                      return typeof rv === 'function' ? rv.bind(r) : rv;
                    },
                  });
              },
            });
          };
        },
      }),
    } as ModuleContext;
    expect(() =>
      call('setProductFlags', { id: beanId(1), revision: 0, flags: { soldOut: true } }, failing),
    ).toThrow('write failed');
    const ev = gas.events;
    expect(ev.indexOf('lock:tryLock')).toBeGreaterThanOrEqual(0);
    expect(ev.indexOf('flush')).toBeGreaterThan(ev.indexOf('lock:tryLock'));
    expect(ev.indexOf('flush')).toBeLessThan(ev.indexOf('lock:releaseLock'));
  });

  it('検証で止まる保存は、ロックを取らない（検証はロックの外）', () => {
    const gas = setup();
    expect(save(1, { discontinued: true, visible: true })).toMatchObject({ code: 'INVALID' });
    expect(gas.lockCalls).toEqual([]);
  });

  it('返り値は JSON にできる（どの操作も、成功と拒否の両方）', () => {
    setup();
    const results = [
      call('listProducts', {}),
      flags(1, { soldOut: true }),
      flags(1, { soldOut: true }, 0),
      save(2),
      call('reorderRows', {
        tab: '豆',
        before: targetsOf(),
        after: targetsOf()
          .map((t) => t.id)
          .reverse(),
      }),
      call('reorderRows', { tab: '豆', before: [], after: ['x'] }),
    ];
    for (const r of results) {
      const json = JSON.stringify(r);
      expect(typeof json).toBe('string');
      expect(JSON.parse(json)).toEqual(r);
    }
  });
});

describe('シナリオ: ロックが取れなければ保存せず、拒否する', () => {
  it('別の処理がロックを持っていると、BUSY で拒否し、何も書かない', () => {
    const gas = setup();
    const target = fieldsOf(beanId(1));
    const created = { ...target, name: '新しい豆' };
    gas.config.lockAcquired = false;
    for (const res of [
      call('saveProduct', { id: beanId(1), revision: 0, fields: target }),
      call('saveProduct', { id: null, revision: null, fields: created }),
      call('setProductFlags', { id: beanId(1), revision: 0, flags: { soldOut: true } }),
      call('reorderRows', {
        tab: '豆',
        before: targetsOf(),
        after: targetsOf()
          .map((t) => t.id)
          .reverse(),
      }),
    ]) {
      expect(res).toMatchObject({ ok: false, code: 'BUSY' });
    }
    expect(writes(gas)).toEqual([]);
  });
});

describe('シナリオ: 並び替えは、全行の ID の並びと各行の更新番号がすべて一致するときだけ行う', () => {
  it('並びと更新番号が今のシートと一致していれば、豆の行が並び替わり、各行の更新番号は上がらない', () => {
    const gas = setup((s) => {
      patch(s.products, 4, { revision: 5 });
      patch(s.products, 9, { discontinued: true, visible: false, revision: 2 });
    });
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    const res = call('reorderRows', { tab: '豆', before, after });
    expect(res).toEqual({ ok: true, data: { order: after } });
    expect(idsInSheet(gas)).toEqual(after);
    for (const [i, t] of before.slice().reverse().entries()) {
      const n = Number(t.id.slice(1));
      expect(shown(gas, i + 1, '更新番号'), t.id).toBe(String(t.revision));
      expect(text(gas, i + 1, '名前')).toBe(NAMES[n - 1]);
    }
    // 取扱終了の豆（元の8番目）は、先頭に移っても取扱終了のまま
    expect(shown(gas, 1, '取扱終了')).toBe('TRUE');
  });

  it('オーナーが豆タブに足した列の、数式（相対参照）、数、真偽、= で始まる文字、背景色、ノートも、豆と一緒に動く', () => {
    const gas = setup();
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const first = sheet.getLastColumn() + 1;
    ['式', '数', '真偽', '文字', '色'].forEach((h, i) => sheet.getRange(1, first + i).setValue(h));
    NAMES.forEach((name, i) => {
      const r = i + 2;
      sheet.getRange(r, first).setFormula(`=C${r}`);
      sheet.getRange(r, first + 1).setValue((i + 1) * 10);
      sheet.getRange(r, first + 2).setValue(i % 2 === 0);
      sheet.getRange(r, first + 3).setValue(`'=文字${name}`);
      sheet
        .getRange(r, first + 4)
        .setBackground(`#0${i + 1}0000`)
        .setNotes([[`ノート${name}`]]);
    });
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    gas.resetRecords();
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    const tab = gas.tab(PRODUCT_TAB)!;
    for (const [i, id] of after.entries()) {
      const n = Number(id.slice(1));
      const r = i + 2;
      expect(text(gas, i + 1, '名前')).toBe(NAMES[n - 1]);
      expect(tab.formula(r, first), id).toBe(`=C${r}`);
      expect(tab.value(r, first + 1)).toBe(n * 10);
      expect(tab.value(r, first + 2)).toBe((n - 1) % 2 === 0);
      expect(tab.value(r, first + 3)).toBe(`=文字${NAMES[n - 1]}`);
      expect(tab.formula(r, first + 3)).toBe('');
      expect(tab.background(r, first + 4)).toBe(`#0${n}0000`);
      expect(tab.note(r, first + 4)).toBe(`ノート${NAMES[n - 1]}`);
    }
  });

  it('並び替えの呼び出しの数は、豆の数によらず少ない（ロックを長く持たない）', () => {
    const gas = setup();
    const before = targetsOf();
    gas.resetRecords();
    call('reorderRows', { tab: '豆', before, after: before.map((t) => t.id).reverse() });
    expect(gas.sheetWrites.length).toBeLessThanOrEqual(5);
  });

  it('100g価格のセルの表示が「1,200」でも、並び替えの後も数のままで、表示も変わらない', () => {
    const gas = setup();
    const priceCol = col(gas, '100g価格');
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    sheet.getRange(2, priceCol).setValue(1200).setNumberFormat('#,##0');
    expect(sheet.getRange(2, priceCol).getDisplayValues()[0]![0]).toBe('1,200');
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    expect(gas.tab(PRODUCT_TAB)!.value(9, priceCol)).toBe(1200);
  });

  it('並び替えの後に別の画面が読むと、新しい並びで読める', () => {
    setup();
    const ids = targetsOf().map((t) => t.id);
    const after = [ids[7]!, ...ids.slice(0, 7)];
    call('reorderRows', { tab: '豆', before: targetsOf(), after });
    expect(productsOf().map((p) => p.id)).toEqual(after);
  });

  it('after が before の ID と同じ集合でなければ BAD_REQUEST で、何も書かない', () => {
    const gas = setup();
    const before = targetsOf();
    const ids = before.map((t) => t.id);
    for (const after of [
      ids.slice(1),
      [...ids.slice(1), 'b99999999'],
      [...ids.slice(1), ids[1]!],
    ]) {
      expect(call('reorderRows', { tab: '豆', before, after })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(writes(gas)).toEqual([]);
  });

  it('tab が並び替えの対象（豆、カテゴリ、受け取り方法、項目、区分け、絞り込み、並べ替え）のどれでもないときは、範囲の外なので BAD_REQUEST で、何も書かない', () => {
    const gas = setup();
    for (const tab of ['設定', '選択肢', '文言', '知らないタブ']) {
      expect(call('reorderRows', { tab, before: [], after: [] })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(writes(gas)).toEqual([]);
  });
});

describe('シナリオ: 並び替えで、先に別の保存があったことを見分けて拒否する', () => {
  const reversed = (ts: RowTarget[]) => ts.map((t) => t.id).reverse();

  it('読んだ後に、別の画面が豆を保存して更新番号が変わった', () => {
    const gas = setup();
    const before = targetsOf();
    flags(3, { soldOut: true });
    gas.resetRecords();
    const res = call('reorderRows', { tab: '豆', before, after: reversed(before) });
    expect(res).toMatchObject({
      ok: false,
      code: 'CONFLICT',
      currentRevisions: { [beanId(3)]: 1 },
    });
    expect(writes(gas)).toEqual([]);
    expect(idsInSheet(gas)).toEqual(before.map((t) => t.id));
  });

  it('読んだ後に、別の画面が豆を足した', () => {
    const gas = setup();
    const before = targetsOf();
    const fields = fieldsOf(beanId(1), { name: '新しい豆' });
    expect(call('saveProduct', { id: null, revision: null, fields }).ok).toBe(true);
    gas.resetRecords();
    const res = call('reorderRows', { tab: '豆', before, after: reversed(before) });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });

  it('読んだ後に、別の画面が並び替えた', () => {
    const gas = setup();
    const before = targetsOf();
    const first = reversed(before);
    expect(call('reorderRows', { tab: '豆', before, after: first }).ok).toBe(true);
    gas.resetRecords();
    const res = call('reorderRows', { tab: '豆', before, after: [...first].reverse() });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });

  it('シートを直接直して、更新番号が変わらないまま並びだけが変わった', () => {
    const gas = setup();
    const before = targetsOf();
    const swapped = [before[1]!, before[0]!, ...before.slice(2)];
    const res = call('reorderRows', { tab: '豆', before: swapped, after: reversed(swapped) });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });
});

describe('シナリオ: 保存先の豆の行が0行か2行以上なら、保存せずに知らせる', () => {
  it('0行: places が空で column が null の INVALID。書かず、ロックも取らない', () => {
    const gas = setup();
    const fields = fieldsOf(beanId(1));
    const res = call('saveProduct', { id: 'b99999999', revision: 0, fields });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '豆',
          places: [],
          column: null,
          message:
            '保存できませんでした。保存先の行が豆タブに見つかりません。画面を再読み込みして、もう一度操作してください。',
        },
      ],
    });
    expect(
      call('setProductFlags', { id: 'b99999999', revision: 0, flags: { soldOut: true } }),
    ).toMatchObject({
      code: 'INVALID',
    });
    expect(writes(gas)).toEqual([]);
  });

  it('2行以上: 重なっている行（タブと行番号）をすべて知らせる', () => {
    const gas = setup((s) => patch(s.products, 6, { id: beanId(1) }));
    const res = call('setProductFlags', { id: beanId(1), revision: 0, flags: { soldOut: true } });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '豆',
          places: [
            { row: 2, rowId: beanId(1) },
            { row: 6, rowId: beanId(1) },
          ],
          column: 'ID',
          message:
            '保存できませんでした。豆 2行目と6行目の ID が重なっています。増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(writes(gas)).toEqual([]);
  });

  it('シナリオ: 普段見えるタブでは、タブを開く案内を足さない', () => {
    const gas = setup((s) => patch(s.products, 6, { id: beanId(1) }));
    const res = call('saveProduct', { id: beanId(1), revision: 0, fields: fieldsOf(beanId(1)) });
    expect(res).toEqual({
      ok: false,
      code: 'INVALID',
      detail: 'validation failed',
      errors: [
        {
          tab: '豆',
          places: [
            { row: 2, rowId: beanId(1) },
            { row: 6, rowId: beanId(1) },
          ],
          column: 'ID',
          message:
            '保存できませんでした。豆 2行目と6行目の ID が重なっています。増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(writes(gas)).toEqual([]);
  });

  it('ロックの中の確認でも見る: 検証の後でロックを取る前に別の処理が行を複写していたら、書かない', () => {
    // テストダブルで再現できるのは、ロックを取る呼び出しの直前に行を足すこと
    const gas = setup();
    const target = fieldsOf(beanId(1));
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
      sheet.getRange(10, col(gas, 'ID')).setValue(beanId(1));
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    gas.resetRecords();
    const res = call('saveProduct', { id: beanId(1), revision: 0, fields: target });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect(shown(gas, 1, '更新番号')).toBe('0');
  });
});

describe('シナリオ: シートで直接足した行の空欄の更新番号は 0 として読み、保存で 1 になる', () => {
  it('更新番号が空欄の豆は、更新番号 0 で返り、0 つきで保存すると更新番号は 1 になる', () => {
    const gas = setup();
    SpreadsheetApp.getActive()!
      .getSheetByName(PRODUCT_TAB)!
      .getRange(rowOfBean(1), col(gas, '更新番号'))
      .setValue('');
    expect(productsOf()[0]!.revision).toBe(0);
    const res = save(1, { name: '直した名前' }, 0);
    expect(res).toMatchObject({ ok: true, data: { id: beanId(1), revision: 1 } });
    expect(shown(gas, 1, '更新番号')).toBe('1');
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
    // 乱数を、最初の ID が既存の豆 b00000001 と同じになる値にし、その後は別の値にする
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

describe('シナリオアウトライン: 管理画面から書く文字の欄は、数式や日付にならない', () => {
  it.each(['=1+1', '2026/11/28', '+81'])(
    "豆の名前に %s を入れて保存すると、先頭に ' を付けた文字として書かれる",
    (input) => {
      const gas = setup();
      const res = save(1, { name: input, tags: input, description: input });
      expect(res.ok).toBe(true);
      // テストダブルは先頭の ' を除いて残すので、シートに渡した値で確かめる
      const sent = gas.writtenValues.flatMap((w) => w.values.flat());
      expect(sent.filter((v) => v === `'${input}`)).toHaveLength(3);
      expect(sent).not.toContain(input);
      expect(gas.tab(PRODUCT_TAB)!.formula(rowOfBean(1), col(gas, '名前'))).toBe('');
    },
  );

  it("空の文字は空のまま書く（先頭に ' を付けない）", () => {
    const gas = setup((s) => patch(s.products, 2, { description: 'あった説明' }));
    save(1, { description: '' });
    expect(rawCell(gas, 1, '説明') ?? '').toBe('');
  });

  it("項目の値の JSON の文字も、先頭に ' を付けて書く", () => {
    const gas = setup();
    save(1, { values: { [ITEM.roast]: 5 } });
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent.some((v) => typeof v === 'string' && /^'\{/.test(v))).toBe(true);
  });
});

describe('シナリオ: 数の欄とチェックボックスの欄は、数と真偽で書かれる', () => {
  it('価格は数、チェックボックスは真偽、有無の項目の値は JSON の真偽でシートに書かれる', () => {
    const gas = setup();
    const res = save(1, {
      price100g: 1200,
      visible: true,
      soldOut: true,
      isNew: true,
      values: { [ITEM.organic]: true },
    });
    expect(res.ok).toBe(true);
    expect(rawCell(gas, 1, '100g価格')).toBe(1200);
    for (const header of ['表示', '取扱終了', '売り切れ', 'NEW']) {
      expect(typeof rawCell(gas, 1, header), header).toBe('boolean');
    }
    expect(valuesInSheet(gas, 1)).toEqual({
      [ITEM.roast]: 4,
      [ITEM.acid]: 3,
      [ITEM.organic]: true,
    });
  });

  it('価格が空（null）なら、セルは空になる', () => {
    const gas = setup((s) => patch(s.products, 2, { price100g: 900 }));
    save(1, { price100g: null });
    expect(shown(gas, 1, '100g価格')).toBe('');
  });
});

describe('シナリオ: 豆の保存は送った項目の値だけを書き換える', () => {
  it('焙煎度の値だけを送ると、焙煎度は書き換わり、味わいは残る', () => {
    const gas = setup((s) =>
      patch(s.products, 2, {
        valuesText: JSON.stringify({ [ITEM.roast]: 3, [ITEM.acid]: 3, [ITEM.taste]: ['ナッツ'] }),
      }),
    );
    expect(save(1, { values: { [ITEM.roast]: 5 } }).ok).toBe(true);
    expect(valuesInSheet(gas, 1)).toEqual({
      [ITEM.roast]: 5,
      [ITEM.acid]: 3,
      [ITEM.taste]: ['ナッツ'],
    });
  });
});

describe('シナリオ: null を送った項目の値は消える', () => {
  it('味わいに null を送ると、項目の値から味わいのキーが消える', () => {
    const gas = setup((s) =>
      patch(s.products, 2, {
        valuesText: JSON.stringify({ [ITEM.roast]: 3, [ITEM.acid]: 3, [ITEM.taste]: ['ナッツ'] }),
      }),
    );
    expect(save(1, { values: { [ITEM.taste]: null } }).ok).toBe(true);
    const values = valuesInSheet(gas, 1);
    expect(values).toEqual({ [ITEM.roast]: 3, [ITEM.acid]: 3 });
    expect(ITEM.taste in values).toBe(false);
  });
});

describe('シナリオ: 項目タブにない ID のキーは保存しない', () => {
  it('項目タブにない ID「i9z9z9z9z」のキーは書かれず、ほかのキーは保存される', () => {
    const gas = setup();
    expect(save(1, { values: { i9z9z9z9z: 7, [ITEM.roast]: 6 } }).ok).toBe(true);
    const values = valuesInSheet(gas, 1);
    expect('i9z9z9z9z' in values).toBe(false);
    expect(values[ITEM.roast]).toBe(6);
  });

  it('__proto__、constructor のキーを送っても、書かれず、プロトタイプも変わらない', () => {
    const gas = setup();
    const values = JSON.parse(
      `{"__proto__":{"polluted":true},"constructor":1,"${ITEM.roast}":6}`,
    ) as ProductFields['values'];
    expect(save(1, { values }).ok).toBe(true);
    expect(Object.keys(valuesInSheet(gas, 1)).sort()).toEqual([ITEM.acid, ITEM.roast].sort());
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('項目タブにない ID のキーが、シートの項目の値にすでにあっても、書き換えずに残す', () => {
    const gas = setup((s) =>
      patch(s.products, 2, {
        valuesText: JSON.stringify({ [ITEM.roast]: 4, [ITEM.acid]: 3, i9z9z9z9z: 1 }),
      }),
    );
    save(1, { values: { [ITEM.roast]: 5 } });
    expect(valuesInSheet(gas, 1)).toEqual({ [ITEM.roast]: 5, [ITEM.acid]: 3, i9z9z9z9z: 1 });
  });
});

describe('項目の値のセルが JSON として読めない豆の保存（admin-api.md §2 に書く決定）', () => {
  const broken = '{"i2r4t6y8u":4,';
  const brokenBean = (s: MenuSheets) => patch(s.products, 2, { valuesText: broken });

  it.each([
    ['閉じていない', '{"i2r4t6y8u":4,'],
    ['配列', '[4,3]'],
    ['数', '4'],
    ['null', 'null'],
  ])(
    '%s: saveProduct は書かずに INVALID。誤りの文言と場所は validation.md §2.7 と同じ',
    (_n, cell) => {
      const gas = setup((s) => patch(s.products, 2, { valuesText: cell }));
      const res = save(1, { name: 'エチオピア2' });
      expect(res).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [
          {
            tab: '豆',
            places: [{ row: 2, rowId: beanId(1) }],
            column: '項目の値',
            message: '豆 2行目『エチオピア2』項目の値が JSON の形になっていません',
          },
        ],
      });
      expect(writes(gas)).toEqual([]);
      expect(gas.lockCalls).toEqual([]);
    },
  );

  it('文言の名前は、保存前のシートの豆の名前ではなく、保存しようとした名前でもなく、validateMenu の誤りと同じ', () => {
    setup(brokenBean);
    const res = save(1);
    expect((res as any).errors[0].message).toBe(
      '豆 2行目『エチオピア』項目の値が JSON の形になっていません',
    );
  });

  it('setProductFlags も同じ規則（validation.md §3）で止め、項目の値のセルはそのまま残る', () => {
    const gas = setup(brokenBean);
    const res = flags(1, { soldOut: true });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ column: '項目の値', places: [{ row: 2, rowId: beanId(1) }] }],
    });
    expect(text(gas, 1, '項目の値')).toBe(broken);
    expect(shown(gas, 1, '売り切れ')).toBe('FALSE');
    expect(writes(gas)).toEqual([]);
  });

  it('セルが空、または空白だけなら、{} として扱い、止めない', () => {
    const gas = setup((s) => patch(s.products, 2, { valuesText: '　 ' }));
    const res = save(1, { values: { [ITEM.roast]: 4, [ITEM.acid]: 3 } });
    expect(res.ok).toBe(true);
    expect(valuesInSheet(gas, 1)).toEqual({ [ITEM.roast]: 4, [ITEM.acid]: 3 });
  });
});

describe('入力の形（admin(ctx, request) の args）', () => {
  it('更新番号と ID の形が違う保存は、書かずに BAD_REQUEST を返す', () => {
    const gas = setup();
    const fields = fieldsOf(beanId(1));
    for (const args of [
      { id: beanId(1), revision: null, fields },
      { id: null, revision: 0, fields },
      { id: beanId(1), revision: '0', fields },
      { id: beanId(1), revision: 0 },
      { id: beanId(1), revision: 0, fields: null },
    ]) {
      expect(call('saveProduct', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    }
    expect(
      call('setProductFlags', { id: beanId(1), revision: 0, flags: { soldOut: 'yes' } }),
    ).toMatchObject({
      ok: false,
      code: 'BAD_REQUEST',
    });
    expect(writes(gas)).toEqual([]);
  });
});

describe('保存前の検証は、保存する行に関わる誤りだけで止める（validation.md §3 の例の表）', () => {
  const emptyRoast = (n: number) => (s: MenuSheets) =>
    patch(s.products, n + 1, { valuesText: JSON.stringify({ [ITEM.acid]: 3 }) });

  it('豆の売り切れだけを切り替える。同じ豆に、前からある焙煎度の空欄がある: 保存しない', () => {
    const gas = setup(emptyRoast(4));
    const res = flags(4, { soldOut: true });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect((res as any).errors.map((e: any) => e.message)).toEqual([
      '豆 5行目『ケニア』焙煎度が空です',
    ]);
    expect(writes(gas)).toEqual([]);
  });

  it('豆の売り切れだけを切り替える。ほかの豆の焙煎度が空: 保存する', () => {
    const gas = setup(emptyRoast(2));
    expect(flags(4, { soldOut: true })).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(rawCell(gas, 4, '売り切れ')).toBe(true);
  });

  it('最後の表示中の豆の表示をオフにする: 保存する（タブ全体の誤りでは止めない）', () => {
    const gas = setup((s) => s.products.rows.forEach((r, i) => (r.visible = i === 0)));
    expect(flags(1, { visible: false })).toMatchObject({ ok: true });
    expect(shown(gas, 1, '表示')).toBe('FALSE');
  });

  it('焙煎度が levels + 1（8）なら保存しない。levels ちょうど（7）なら保存する', () => {
    const gas = setup();
    const over = save(1, { values: { [ITEM.roast]: 8 } });
    expect(over).toMatchObject({ ok: false, code: 'INVALID' });
    expect((over as any).errors[0].message).toBe(
      '豆 2行目『エチオピア』焙煎度が1〜7の整数ではありません',
    );
    expect(writes(gas)).toEqual([]);
    expect(save(1, { values: { [ITEM.roast]: 7 } })).toMatchObject({ ok: true });
  });
});

describe('並び替えで、今の豆タブに ID の重なった行があるとき', () => {
  it('INVALID で、重なった行の番号を知らせ、並び替えない（保存先の行が2行以上のときと同じ文言）', () => {
    const gas = setup((s) => patch(s.products, 6, { id: beanId(1) }));
    const before = targetsOf();
    const res = call('reorderRows', {
      tab: '豆',
      before,
      after: before.map((t) => t.id).reverse(),
    });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '豆',
          places: [
            { row: 2, rowId: beanId(1) },
            { row: 6, rowId: beanId(1) },
          ],
          column: 'ID',
          message:
            '保存できませんでした。豆 2行目と6行目の ID が重なっています。増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(writes(gas)).toEqual([]);
  });
});

describe('setProductFlags で変える欄が1つもないとき', () => {
  it.each([{}, { unknown: true }])('flags が %o なら BAD_REQUEST で、書かない', (flagsArg) => {
    const gas = setup();
    expect(call('setProductFlags', { id: beanId(1), revision: 0, flags: flagsArg })).toMatchObject({
      ok: false,
      code: 'BAD_REQUEST',
    });
    expect(writes(gas)).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('ロックを取る直前に、別の処理がシートを書き換えた場合', () => {
  /** tryLock の直前に before を動かす（テストダブルは同時実行を再現しないので、ロックを取る呼び出しに割り込ませる） */
  const interruptLock = (before: () => void) => {
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      before();
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
  };

  it('作られる新しい豆の ID の行を別の処理が足していたら、重ならない ID で書き、足された行は変えない', () => {
    const gas = setup();
    const fields = fieldsOf(beanId(1), { name: '新しい豆' });
    const taken = 'b0000000z';
    // 最初の ID は b0000000z、その後は別の ID になる乱数
    const first = [0, 0, 0, 0, 0, 0, 0, 35.5 / 36];
    let calls = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => first[calls++] ?? 0.5);
    interruptLock(() => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
      sheet.getRange(10, col(gas, 'ID')).setValue(taken);
      sheet.getRange(10, col(gas, '名前')).setValue('別の処理の豆');
    });
    const res = call('saveProduct', { id: null, revision: null, fields });
    expect(res.ok).toBe(true);
    const id = (res as { data: SaveRowData }).data.id;
    expect(id).not.toBe(taken);
    expect(id).toMatch(ID_PATTERN('b'));
    expect(cellOf(gas, PRODUCT_TAB, 10, col(gas, 'ID'))).toBe(taken);
    expect(cellOf(gas, PRODUCT_TAB, 10, col(gas, '名前'))).toBe('別の処理の豆');
    expect(cellOf(gas, PRODUCT_TAB, 11, col(gas, 'ID'))).toBe(id);
    expect(text(gas, 10, '名前')).toBe('新しい豆');
  });

  it('空の ID を別の処理が振っていたら、ロックの中で読み直して、その ID を変えない', () => {
    const gas = setup((s) => patch(s.products, 4, { id: '' }));
    const given = 'b0000zzzz';
    interruptLock(() => {
      SpreadsheetApp.getActive()!
        .getSheetByName(PRODUCT_TAB)!
        .getRange(4, col(gas, 'ID'))
        .setValue(given);
    });
    gas.resetRecords();
    const res = call('listProducts', {});
    expect((res as { data: { products: ProductRow[] } }).data.products[2]!.id).toBe(given);
    expect(cellOf(gas, PRODUCT_TAB, 4, col(gas, 'ID'))).toBe(given);
    // 書き込みの記録に残るのは、割り込んだ処理の書き込み1回だけ
    expect(gas.writtenValues.filter((w) => w.tab === PRODUCT_TAB && w.row === 4)).toHaveLength(1);
  });
});

/** 範囲の呼び出し（メソッドの名前、範囲、引数）を記録する ctx */
function recordingCtx() {
  type Call = {
    method: string;
    row: number;
    col: number;
    numRows: number;
    numCols: number;
    args: unknown[];
  };
  const calls: Call[] = [];
  const real = ctxOf(V);
  const ctx = {
    ...real,
    spreadsheet: new Proxy(real.spreadsheet, {
      get(target, prop) {
        const value = Reflect.get(target, prop, target);
        if (prop !== 'getSheetByName')
          return typeof value === 'function' ? value.bind(target) : value;
        return (name: string) => {
          const sheet = target.getSheetByName(name);
          if (!sheet) return sheet;
          return new Proxy(sheet, {
            get(s, p) {
              const v = Reflect.get(s, p, s);
              if (p !== 'getRange') return typeof v === 'function' ? v.bind(s) : v;
              return (...a: number[]) => {
                const range = (v as (...x: unknown[]) => object).apply(s, a);
                const [row = 1, col = 1, numRows = 1, numCols = 1] = a;
                return new Proxy(range, {
                  get(r, q) {
                    const rv = Reflect.get(r, q, r);
                    if (typeof rv !== 'function') return rv;
                    return (...args: unknown[]) => {
                      calls.push({ method: String(q), row, col, numRows, numCols, args });
                      return rv.apply(r, args);
                    };
                  },
                });
              };
            },
          });
        };
      },
    }),
  } as ModuleContext;
  return { ctx, calls };
}

describe('並び替えで、豆の行の間に空の行や、メモだけの行があるとき', () => {
  const memoCol = (gas: Gas) =>
    gas
      .tab(PRODUCT_TAB)!
      .displayRow(1, 40)
      .filter((h) => h !== '').length + 1;
  const idAt = (gas: Gas, row: number) => cellOf(gas, PRODUCT_TAB, row, col(gas, 'ID'));
  const reverseAll = () => {
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    return { before, after, res: () => call('reorderRows', { tab: '豆', before, after }) };
  };

  it('豆の行の途中に空の行が1行ある: 並び替えができ、空の行はその位置に残る', () => {
    const gas = setup((s) => {
      s.products.rowNumbers = s.products.rowNumbers.map((r) => (r >= 5 ? r + 1 : r));
    });
    const { after, res } = reverseAll();
    expect(res().ok).toBe(true);
    const ids = Array.from({ length: 9 }, (_, i) => idAt(gas, i + 2));
    expect(ids).toEqual([...after.slice(0, 3), '', ...after.slice(3)]);
  });

  it('豆の行の下にメモの列だけを書いた行がある: 並び替えができ、メモだけの行はその位置に残る', () => {
    const gas = setup();
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const memo = memoCol(gas);
    sheet.getRange(1, memo).setValue('メモ');
    sheet.getRange(10, memo).setValue('下の方のメモ');
    NAMES.forEach((name, i) => sheet.getRange(i + 2, memo).setValue(`メモ:${name}`));
    const { after, res } = reverseAll();
    expect(res().ok).toBe(true);
    expect(idsInSheet(gas)).toEqual(after);
    expect(gas.tab(PRODUCT_TAB)!.display(10, memo)).toBe('下の方のメモ');
    expect(idAt(gas, 10)).toBe('');
    expect(gas.tab(PRODUCT_TAB)!.display(2, memo)).toBe('メモ:タンザニア');
  });

  it('豆の行の間に、メモだけの行がある: その行は動かさず、豆だけが並び替わる', () => {
    const gas = setup((s) => {
      s.products.rowNumbers = s.products.rowNumbers.map((r) => (r >= 5 ? r + 1 : r));
    });
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const memo = memoCol(gas);
    sheet.getRange(1, memo).setValue('メモ');
    sheet.getRange(5, memo).setValue('途中のメモ');
    const { after, res } = reverseAll();
    expect(res().ok).toBe(true);
    expect(idAt(gas, 5)).toBe('');
    expect(gas.tab(PRODUCT_TAB)!.display(5, memo)).toBe('途中のメモ');
    expect([2, 3, 4, 6, 7, 8, 9, 10].map((r) => idAt(gas, r))).toEqual(after);
  });
});

describe('並び替えの書き込みの呼び出し', () => {
  function withFormulas(n: number) {
    const gas = setup();
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const memo = sheet.getLastColumn() + 1;
    sheet.getRange(1, memo).setValue('式');
    for (let r = 2; r < 2 + n; r++) sheet.getRange(r, memo).setFormula(`=C${r}`);
    return { gas, memo };
  }

  it('式のあるセルが続く範囲ごとに setFormulasR1C1 でまとめて書き、セルごとには書かない', () => {
    const { memo } = withFormulas(8);
    const { ctx, calls } = recordingCtx();
    const before = targetsOf();
    call('reorderRows', { tab: '豆', before, after: before.map((t) => t.id).reverse() }, ctx);
    const formulaCalls = calls.filter((c) => c.method.startsWith('setFormula'));
    expect(formulaCalls.map((c) => c.method)).toEqual(['setFormulasR1C1']);
    expect(formulaCalls[0]).toMatchObject({ row: 2, col: memo, numRows: 8, numCols: 1 });
  });

  it('式のない範囲には、式を書かない（式のあるセルが2か所に分かれていれば2回）', () => {
    const { memo } = withFormulas(8);
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    sheet.getRange(5, memo).setValue('式でない値');
    const { ctx, calls } = recordingCtx();
    const before = targetsOf();
    // 5 行目の豆（4番目）が動かない並びにする
    const ids = before.map((t) => t.id);
    const after = [ids[1]!, ids[0]!, ids[2]!, ids[3]!, ...ids.slice(4)];
    call('reorderRows', { tab: '豆', before, after }, ctx);
    const formulaCalls = calls.filter((c) => c.method === 'setFormulasR1C1');
    expect(formulaCalls.map((c) => [c.row, c.numRows])).toEqual([
      [2, 3],
      [6, 4],
    ]);
  });

  it('setNotes に空の文字を渡さない（メモのないセルは null）', () => {
    withFormulas(2);
    const { ctx, calls } = recordingCtx();
    const before = targetsOf();
    call('reorderRows', { tab: '豆', before, after: before.map((t) => t.id).reverse() }, ctx);
    const notes = calls
      .filter((c) => c.method === 'setNotes')
      .flatMap((c) => (c.args[0] as unknown[][]).flat());
    expect(notes.length).toBeGreaterThan(0);
    expect(notes).not.toContain('');
  });
});

describe('空の行の判定（並び替えが同じ位置に残す行）', () => {
  /** 豆の行の途中（5行目）に、空に見える行がある */
  const gapped = () =>
    setup((s) => {
      s.products.rowNumbers = s.products.rowNumbers.map((r) => (r >= 5 ? r + 1 : r));
    });
  const put = (row: number, col: number, value: unknown) =>
    SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!.getRange(row, col).setValue(value);
  const cases: [string, (gas: Gas) => void][] = [
    [
      '表示、売り切れ、NEW、取扱終了の列が、チェックボックスがオフ（値が false、表示が FALSE）',
      (gas) => {
        for (const h of ['表示', '売り切れ', 'NEW', '取扱終了']) put(5, col(gas, h), false);
      },
    ],
    [
      '名前の列に、空白（全角を含む）だけが入っている',
      (gas) => put(5, col(gas, '名前'), ' \u3000 '),
    ],
    ['更新番号の列にだけ、数が残っている', (gas) => put(5, col(gas, '更新番号'), 7)],
  ];

  it.each(cases)('%s: 並び替えができ、その行は同じ位置に残る', (_name, fill) => {
    const gas = gapped();
    fill(gas);
    const snapshot = gas.tab(PRODUCT_TAB)!.displayRow(5, 20);
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    const idAt = (r: number) => cellOf(gas, PRODUCT_TAB, r, col(gas, 'ID'));
    expect([2, 3, 4, 6, 7, 8, 9, 10].map(idAt)).toEqual(after);
    expect(idAt(5)).toBe('');
    expect(gas.tab(PRODUCT_TAB)!.displayRow(5, 20)).toEqual(snapshot);
  });

  it('同じ行の組を、readMenuSheets の空の行の判定と base.ts の isBlankRow に通すと、結果が一致する', () => {
    const def = TABS.find((t) => t.name === PRODUCT_TAB)!;
    const headers = [...def.columns.map((c) => c.header), 'メモ'];
    const blank = headers.map(() => '');
    const withCell = (header: string, value: string) =>
      blank.map((v, i) => (headers[i] === header ? value : v));
    const rows: string[][] = [
      blank,
      withCell('表示', 'FALSE'),
      withCell('表示', 'TRUE'),
      withCell('取扱終了', 'FALSE'),
      withCell('売り切れ', 'true'),
      withCell('NEW', ' TRUE '),
      withCell('名前', ' \u3000 '),
      withCell('名前', '豆'),
      withCell('更新番号', '5'),
      withCell('ID', 'b00000001'),
      withCell('100g価格', '0'),
      withCell('項目の値', '{}'),
      withCell('メモ', 'メモだけ'),
      withCell('メモ', ''),
    ];
    const raw = { products: [headers, ...rows] } as unknown as RawMenuSheets;
    const filled = new Set(readMenuSheets(raw).products.rowNumbers);
    const spec = tabSpec(PRODUCT_TAB);
    rows.forEach((cells, i) => {
      const record = Object.fromEntries(
        headers.map((h, c) => [normalizeHeader(h), cells[c] ?? '']),
      );
      expect(!isBlankRow(record, spec), cells.join('|')).toBe(filled.has(i + 2));
    });
    // 判定の分かれ目を、両方の結果が含む
    expect(filled.size).toBeGreaterThan(0);
    expect(filled.size).toBeLessThan(rows.length);
  });
});
