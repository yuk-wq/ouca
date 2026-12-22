// display-ops 系のテスト（src/server/admin/display-ops.test.ts ほか）で共有するヘルパー。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。テストダブルに insertColumnsAfter を足して使っている（選択肢タブの最後の列まで見出しが埋まっているとき、列を足す）。本物の確認は U-4（#73）で行う。
import { expect, vi } from 'vitest';
import type { Gas } from '../fakes/gas';
import { ITEM, addRow, patch } from './menu-fixtures';
import { bookWith, cellOf, columnOfHeader, eightBeans } from './publish-book';
import { ctxOf, def, seedRandom } from './sheet-book';
import type { ModuleContext } from '../../src/loader/contract';
import type { RowTarget } from '../../src/shared/admin-api';
import type { MenuSheets } from '../../src/shared/menu/types';
import type {
  BandRow,
  FilterRow,
  ItemRow,
  OptionColumn,
  SortRow,
  TextRow,
} from '../../src/shared/types';
import * as mod from '../../src/server/module';
import { ID_FORMAT } from '../../src/server/sheets/schema';

export const V = '1.0.0';
export const ITEM_TAB = '項目';
export const OPTION_TAB = '選択肢';
export const BAND_TAB = '区分け';
export const FILTER_TAB = '絞り込み';
export const SORT_TAB = '並べ替え';
export const TEXT_TAB = '文言';
export const BEAN_TAB = '豆';
export const ID_PATTERN = (prefix: string) =>
  new RegExp(`^${prefix}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

export type Call = ReturnType<typeof mod.admin>;
export const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

export const ITEM_X = { sweet: 'i7a8b9c1d', body: 'i8e9f1g2h', aroma: 'i9j1k2m3n' } as const;
export const BAND_X = { weak: 'r3q4w5e6r', strong: 'r4t5y6u7i' } as const;
export const FILTER_X = { acid: 'f3z4x5c6v', balance: 'f4b5n6m7a' } as const;
export const SORT_X = { acid: 's4b5n6m7a' } as const;

export const scaleRow = (
  id: string,
  name: string,
  group: string,
): MenuSheets['items']['rows'][number] => ({
  id,
  name,
  kind: '段階評価',
  levels: 5,
  endLow: '弱',
  endHigh: '強',
  display: '豆アイコン',
  group,
  onCard: false,
  onDetail: true,
  revision: 0,
});

export const acidUsedEverywhere = (s: MenuSheets) => {
  addRow(s.bands, 5, { id: BAND_X.weak, item: '酸味', name: '弱め', from: 1, to: 2, revision: 0 });
  addRow(s.bands, 6, {
    id: BAND_X.strong,
    item: '酸味',
    name: '強め',
    from: 4,
    to: 5,
    revision: 0,
  });
  addRow(s.filters, 3, {
    id: FILTER_X.acid,
    label: '酸味',
    target: '酸味',
    enabled: true,
    revision: 0,
  });
  addRow(s.sorts, 5, {
    id: SORT_X.acid,
    label: '酸味が強い順',
    target: '酸味',
    direction: '大きい順',
    enabled: true,
    revision: 0,
  });
};

export const balanceGroup = (s: MenuSheets) => {
  addRow(s.items, 7, scaleRow(ITEM_X.sweet, '甘味', '味のバランス'));
  addRow(s.items, 8, scaleRow(ITEM_X.body, 'コク', '味のバランス'));
  addRow(s.items, 9, scaleRow(ITEM_X.aroma, '香り', '味のバランス'));
  s.products.rows.forEach((r) => {
    const current = JSON.parse(r.valuesText) as Record<string, unknown>;
    r.valuesText = JSON.stringify({
      ...current,
      [ITEM_X.sweet]: 3,
      [ITEM_X.body]: 3,
      [ITEM_X.aroma]: 3,
    });
  });
  addRow(s.filters, 3, {
    id: FILTER_X.balance,
    label: 'バランス',
    target: '味のバランス',
    enabled: true,
    revision: 0,
  });
};
export const balanceIds: string[] = [ITEM.acid, ITEM_X.sweet, ITEM_X.body, ITEM_X.aroma];

const rowOfProduct = (s: MenuSheets, row: number) =>
  s.products.rows[s.products.rowNumbers.indexOf(row)]!;
export const tasteOptions = (s: MenuSheets) => {
  s.options[0]!.options = [
    { value: 'ナッツ', row: 3 },
    { value: 'フルーティ', row: 4 },
    { value: 'ビター', row: 5 },
  ];
  const set = (row: number, values: Record<string, unknown>) => {
    const current = JSON.parse(rowOfProduct(s, row).valuesText) as Record<string, unknown>;
    patch(s.products, row, { valuesText: JSON.stringify({ ...current, ...values }) });
  };
  set(2, { [ITEM.taste]: ['ナッツ', 'ビター'] });
  set(3, { [ITEM.taste]: ['フルーティ'] });
  set(4, { [ITEM.taste]: ['ナッツ'] });
  set(5, { [ITEM.origin]: ['ブラジル'] });
};

export function setup(edit: (sheets: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  edit(sheets);
  const gas = bookWith(sheets);
  gas.resetRecords();
  return gas;
}

export const headerOf = (tab: string, field: string): string =>
  def(tab).columns.find((c) => c.field === (field === 'valuesText' ? 'values' : field))!.header;
export const raw = (gas: Gas, tab: string, row: number, field: string) =>
  gas.tab(tab)!.value(row, columnOfHeader(gas, tab, headerOf(tab, field)));
export const shown = (gas: Gas, tab: string, row: number, field: string) =>
  cellOf(gas, tab, row, columnOfHeader(gas, tab, headerOf(tab, field)));
export const writes = (gas: Gas) => gas.events.filter((e) => /^sheet:[^:]+:set/.test(e));
export const writtenTabs = (gas: Gas) => [...new Set(gas.writtenValues.map((w) => w.tab))].sort();
export const noChange = (gas: Gas) => {
  expect(gas.sheetWrites).toEqual([]);
  expect(gas.lockCalls).toEqual([]);
};

export const idsOnSheet = (gas: Gas, tab: string): { row: number; id: string }[] => {
  const t = gas.tab(tab)!;
  const out: { row: number; id: string }[] = [];
  for (let r = 2; r <= t.lastRow(); r++) {
    const id = shown(gas, tab, r, 'id');
    if (id !== '') out.push({ row: r, id });
  }
  return out;
};
export const rowNamed = (gas: Gas, tab: string, field: string, name: string): number[] => {
  const t = gas.tab(tab)!;
  const out: number[] = [];
  for (let r = 2; r <= t.lastRow(); r++) if (shown(gas, tab, r, field) === name) out.push(r);
  return out;
};

export const optionCol = (gas: Gas, item: string): number =>
  gas.tab(OPTION_TAB)!.displayRow(1, 30).indexOf(item) + 1;
export const optionValues = (gas: Gas, item: string): string[] => {
  const t = gas.tab(OPTION_TAB)!;
  const col = optionCol(gas, item);
  const out: string[] = [];
  for (let r = 3; r <= Math.max(t.lastRow(), 3); r++) {
    const v = t.display(r, col);
    if (v !== '') out.push(v);
  }
  return out;
};
export const optionRevision = (gas: Gas, item: string): string =>
  gas.tab(OPTION_TAB)!.display(2, optionCol(gas, item));
export const beanValues = (gas: Gas, row: number): Record<string, unknown> =>
  JSON.parse(shown(gas, BEAN_TAB, row, 'valuesText') || '{}') as Record<string, unknown>;

export type Display = {
  items: ItemRow[];
  optionColumns: OptionColumn[];
  bands: BandRow[];
  filters: FilterRow[];
  sorts: SortRow[];
  texts: TextRow[];
};
export const display = (): Display => {
  const res = call('getDisplaySettings', {});
  if (!res.ok) throw new Error(`getDisplaySettings: ${res.code}`);
  return (res as { data: Display }).data;
};

export type ItemFields = Omit<ItemRow, 'id' | 'revision'>;
export const itemFields = (id: string, over: Partial<ItemFields> = {}): ItemFields => {
  const { id: _id, revision: _revision, ...fields } = display().items.find((i) => i.id === id)!;
  return { ...fields, ...over };
};
export const saveItem = (id: string, over: Partial<ItemFields> = {}, revision = 0) =>
  call('saveItem', { id, revision, fields: itemFields(id, over) });
export const newItem = (over: Partial<ItemFields> = {}) =>
  call('saveItem', {
    id: null,
    revision: null,
    fields: {
      name: '産地',
      kind: '選択式（単一選択）',
      levels: null,
      endLow: '',
      endHigh: '',
      display: 'チップ',
      group: '',
      onCard: false,
      onDetail: true,
      ...over,
    },
  });
export const saveOptions = (
  item: string,
  options: { name: string; previousName: string | null }[],
  revision = 0,
) => call('saveOptions', { item, revision, options });
export const keep = (...names: string[]) => names.map((n) => ({ name: n, previousName: n }));
export const targetsOf = (rows: { id: string; revision: number }[]): RowTarget[] =>
  rows.map((r) => ({ id: r.id, revision: r.revision }));

export const onBeforeLock = (fn: () => void): void => {
  const lock = LockService.getScriptLock();
  const real = lock.tryLock.bind(lock);
  vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
    fn();
    return real(ms);
  });
  vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
};
export const setCell = (
  gas: Gas,
  tab: string,
  row: number,
  field: string,
  value: unknown,
): void => {
  SpreadsheetApp.getActive()!
    .getSheetByName(tab)!
    .getRange(row, columnOfHeader(gas, tab, headerOf(tab, field)))
    .setValue(value);
};

export const NOT_FOUND = (tab: string) =>
  `保存できませんでした。保存先の行が${tab}タブに見つかりません。画面を再読み込みして、もう一度操作してください。`;
