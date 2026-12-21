// categories-ops 系のテスト（src/server/admin/categories-ops.test.ts ほか）で共有するヘルパー。
import type { Gas } from '../fakes/gas';
import { patch } from './menu-fixtures';
import { bookWith, cellOf, columnOfHeader, eightBeans } from './publish-book';
import { ctxOf, seedRandom } from './sheet-book';
import type { ModuleContext } from '../../src/loader/contract';
import type { MenuSheets } from '../../src/shared/menu/types';
import type { CategoryRow, DeliveryRow } from '../../src/shared/types';
import { ID_FORMAT } from '../../src/server/sheets/schema';
import * as mod from '../../src/server/module';

export const V = '1.0.0';
export const CATEGORY_TAB = 'カテゴリ';
export const DELIVERY_TAB = '受け取り方法';
export const BEAN_TAB = '豆';
export const ID_PATTERN = (prefix: string) =>
  new RegExp(`^${prefix}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

export type Call = ReturnType<typeof mod.admin>;
export const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

export function setup(edit: (sheets: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  edit(sheets);
  const gas = bookWith(sheets);
  gas.resetRecords();
  return gas;
}

export const col = (gas: Gas, tab: string, header: string) => columnOfHeader(gas, tab, header);
export const shown = (gas: Gas, tab: string, row: number, header: string) =>
  cellOf(gas, tab, row, col(gas, tab, header));
export const raw = (gas: Gas, tab: string, row: number, header: string) =>
  gas.tab(tab)!.value(row, col(gas, tab, header));
export const writes = (gas: Gas) => gas.events.filter((e) => /^sheet:[^:]+:set/.test(e));
export const writtenTabs = (gas: Gas) => [...new Set(gas.writtenValues.map((w) => w.tab))].sort();

export const settingsData = () => {
  const res = call('getSettings', {});
  if (!res.ok) throw new Error(`getSettings: ${res.code}`);
  return (res as { data: { categories: CategoryRow[]; deliveries: DeliveryRow[] } }).data;
};
export const categories = () => settingsData().categories;
export const deliveries = () => settingsData().deliveries;

export type CategoryFields = Omit<CategoryRow, 'id' | 'revision'>;
export type DeliveryFields = Omit<DeliveryRow, 'id' | 'revision'>;
export const categoryFields = (id: string, over: Partial<CategoryFields> = {}): CategoryFields => {
  const { id: _id, revision: _revision, ...fields } = categories().find((c) => c.id === id)!;
  return { ...fields, ...over };
};
export const deliveryFields = (id: string, over: Partial<DeliveryFields> = {}): DeliveryFields => {
  const { id: _id, revision: _revision, ...fields } = deliveries().find((d) => d.id === id)!;
  return { ...fields, ...over };
};
export const saveCategory = (id: string, over: Partial<CategoryFields> = {}, revision = 0) =>
  call('saveCategory', { id, revision, fields: categoryFields(id, over) });
export const saveDelivery = (id: string, over: Partial<DeliveryFields> = {}, revision = 0) =>
  call('saveDelivery', { id, revision, fields: deliveryFields(id, over) });
export const newCategory = (over: Partial<CategoryFields> = {}) =>
  call('saveCategory', {
    id: null,
    revision: null,
    fields: {
      name: '新しいカテゴリ',
      price100g: 800,
      decaf: false,
      icon: '',
      description: '',
      discontinued: false,
      ...over,
    },
  });
export const newDelivery = (over: Partial<DeliveryFields> = {}) =>
  call('saveDelivery', {
    id: null,
    revision: null,
    fields: {
      name: '宅配',
      fee: 500,
      freeShippingFrom: null,
      description: '',
      enabled: true,
      ...over,
    },
  });

export const NOT_FOUND = (tab: string) =>
  `保存できませんでした。保存先の行が${tab}タブに見つかりません。画面を再読み込みして、もう一度操作してください。`;

// 豆は 2〜9 行目（8行）。カテゴリは STANDARD（2行目）、SPECIAL（3行目）、LIMITED（4行目）。受け取り方法は手渡し（2行目）、郵送（3行目）
export const usesStandard = (rows: number[]) => (s: MenuSheets) => {
  s.products.rows.forEach((_, i) => patch(s.products, i + 2, { category: 'SPECIAL' }));
  for (const r of rows) patch(s.products, r, { category: 'STANDARD' });
};
