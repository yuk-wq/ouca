// products 系のテスト（src/server/admin/products.test.ts ほか）で共有するヘルパー。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。本物の確認は U-4（#73）。
import type { Gas } from '../fakes/gas';
import { bookWith, cellOf, columnOfHeader, eightBeans } from './publish-book';
import { ctxOf, seedRandom } from './sheet-book';
import type { ModuleContext } from '../../src/loader/contract';
import type { ProductFields, RowTarget } from '../../src/shared/admin-api';
import type { MenuSheets } from '../../src/shared/menu/types';
import type { ProductRow } from '../../src/shared/types';
import { ID_FORMAT } from '../../src/server/sheets/schema';
import * as mod from '../../src/server/module';

export const V = '1.0.0';
export const PRODUCT_TAB = '豆';
export const ID_PATTERN = (prefix: string) =>
  new RegExp(`^${prefix}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

/** 豆 n 番目（1 始まり）のシートの行の番号 */
export const rowOfBean = (n: number) => n + 1;
export const NAMES = [
  'エチオピア',
  'ブラジル',
  'コロンビア',
  'ケニア',
  'グアテマラ',
  'ルワンダ',
  'ペルー',
  'タンザニア',
];

export type Call = ReturnType<typeof mod.admin>;
export const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

/** テストダブルのスプレッドシート。豆は 8 行（2〜9 行目）で、誤りがない。更新番号はすべて 0 */
export function setup(edit: (sheets: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  edit(sheets);
  const gas = bookWith(sheets);
  gas.resetRecords();
  return gas;
}

export const col = (gas: Gas, header: string) => columnOfHeader(gas, PRODUCT_TAB, header);
export const rawCell = (gas: Gas, n: number, header: string) =>
  gas.tab(PRODUCT_TAB)!.value(rowOfBean(n), col(gas, header));
export const shown = (gas: Gas, n: number, header: string) =>
  cellOf(gas, PRODUCT_TAB, rowOfBean(n), col(gas, header));
/** 先頭の ' を除いた、文字の欄の表示 */
export const text = (gas: Gas, n: number, header: string) =>
  shown(gas, n, header).replace(/^'/, '');
export const idsInSheet = (gas: Gas, last = 9) =>
  Array.from({ length: last - 1 }, (_, i) => cellOf(gas, PRODUCT_TAB, i + 2, col(gas, 'ID')));
export const valuesInSheet = (gas: Gas, n: number): Record<string, unknown> =>
  JSON.parse(text(gas, n, '項目の値')) as Record<string, unknown>;

export const productsOf = (): ProductRow[] => {
  const res = call('listProducts', {});
  if (!res.ok) throw new Error(`listProducts: ${res.code}`);
  return (res.data as { products: ProductRow[] }).products;
};
export const fieldsOf = (id: string, over: Partial<ProductFields> = {}): ProductFields => {
  const { id: _id, revision: _revision, ...fields } = productsOf().find((p) => p.id === id)!;
  return { ...fields, ...over };
};
export const save = (n: number, over: Partial<ProductFields> = {}, revision = 0) =>
  call('saveProduct', {
    id: `b${String(n).padStart(8, '0')}`,
    revision,
    fields: fieldsOf(`b${String(n).padStart(8, '0')}`, over),
  });
export const flags = (n: number, f: Record<string, boolean>, revision = 0) =>
  call('setProductFlags', { id: `b${String(n).padStart(8, '0')}`, revision, flags: f });
export const targetsOf = (): RowTarget[] =>
  productsOf().map((p) => ({ id: p.id, revision: p.revision }));
export const writes = (gas: Gas) => gas.events.filter((e) => /^sheet:[^:]+:set/.test(e));

/** getRange の呼び出しを記録する ctx（並び替えの書き込み呼び出しの確認用） */
export function recordingCtx() {
  type Rec = {
    method: string;
    row: number;
    col: number;
    numRows: number;
    numCols: number;
    args: unknown[];
  };
  const calls: Rec[] = [];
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
