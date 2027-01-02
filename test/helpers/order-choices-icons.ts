// order-choices-icons 系のテスト（src/server/admin/order-choices-icons.test.ts ほか）で共有するヘルパー。
import { vi } from 'vitest';
import type { Gas } from '../fakes/gas';
import { PNG, patch, withAddedIcons, withGrind } from './menu-fixtures';
import { bookWith, cellOf, columnOfHeader, eightBeans } from './publish-book';
import { ctxOf, seedRandom } from './sheet-book';
import type { ModuleContext } from '../../src/loader/contract';
import { readMenuSheets } from '../../src/shared/menu/read';
import type { MenuSheets } from '../../src/shared/menu/types';
import type { AddedIconRow, OrderChoiceRow } from '../../src/shared/types';
import { collectRawMenuSheets } from '../../src/server/publish/collect';
import { ID_FORMAT } from '../../src/server/sheets/schema';
import * as mod from '../../src/server/module';

export const V = '1.0.0';
export const CHOICE_TAB = '注文時の選択肢';
export const ICON_TAB = 'アイコン';
export const BEAN_TAB = '豆';
export const CATEGORY_TAB = 'カテゴリ';
export const ID_PATTERN = (prefix: string) =>
  new RegExp(`^${prefix}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

export type Call = ReturnType<typeof mod.admin>;
export const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

export function setup(edit: (sheets: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  withGrind(sheets);
  withAddedIcons(sheets);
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
export const lastRow = (gas: Gas, tab: string) => gas.tab(tab)!.lastRow();

export const NOT_FOUND = (tab: string) =>
  `保存できませんでした。保存先の行が${tab}タブに見つかりません。画面を再読み込みして、もう一度操作してください。`;

export const choices = (): OrderChoiceRow[] => {
  const res = call('getOrderChoices', {});
  if (!res.ok) throw new Error(`getOrderChoices: ${res.code}`);
  return (res as { data: { orderChoices: OrderChoiceRow[] } }).data.orderChoices;
};
export const icons = (): AddedIconRow[] => {
  const res = call('listAddedIcons', {});
  if (!res.ok) throw new Error(`listAddedIcons: ${res.code}`);
  return (res as { data: { icons: AddedIconRow[] } }).data.icons;
};

export type ChoiceValue = {
  id: string | null;
  value: string;
  fee: number | null;
  enabled: boolean;
};
export type ChoicesArgs = {
  previousName: string | null;
  name: string;
  before: { id: string; revision: number }[];
  values: ChoiceValue[];
};
export const saveChoices = (args: unknown) => call('saveOrderChoices', args);
export const deleteChoices = (args: unknown) => call('deleteOrderChoices', args);
/** ロックを取る直前に、ほかの端末の保存やシートの直接の編集が入った状態を作る */
export function beforeLock(edit: () => void): void {
  const lock = LockService.getScriptLock();
  vi.stubGlobal('LockService', {
    getScriptLock: () => ({
      tryLock: (ms: number) => {
        edit();
        return lock.tryLock(ms);
      },
      releaseLock: () => lock.releaseLock(),
    }),
  });
}
/** 今のシートから、選択肢の名前1つ分を読んだとおりの引数（何も変えない保存） */
export const readGroup = (name = '挽き方'): ChoicesArgs => {
  const rows = choices().filter((c) => c.name === name);
  return {
    previousName: name,
    name,
    before: rows.map(({ id, revision }) => ({ id, revision })),
    values: rows.map(({ id, value, fee, enabled }) => ({ id, value, fee, enabled })),
  };
};
export const added = (value: string, fee: number | null = null, enabled = true): ChoiceValue => ({
  id: null,
  value,
  fee,
  enabled,
});
export const newGroup = (name: string, values: ChoiceValue[]): ChoicesArgs => ({
  previousName: null,
  name,
  before: [],
  values,
});

export const saveIcon = (id: string, name: string, image: unknown = PNG, revision = 0) =>
  call('saveAddedIcon', { id, revision, fields: { name, image } });
export const newIcon = (name: string, image: unknown = PNG) =>
  call('saveAddedIcon', { id: null, revision: null, fields: { name, image } });
export const deleteIcon = (id: string, revision = 0) => call('deleteAddedIcon', { id, revision });

export const sheetsNow = (): MenuSheets =>
  readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));

// 豆は 2〜9 行目（beanId(1)〜beanId(8)。5行目が「ケニア」）。カテゴリは STANDARD（2行目）、SPECIAL（3行目）、LIMITED（4行目）
// 追加_ゲイシャを、豆の2行目と、非表示の豆の5行目と、カテゴリの3行目が使う。追加_季節を、豆の6行目と、カテゴリの4行目が使う
export const usesGesha = (s: MenuSheets) => {
  patch(s.products, 2, { icon: '追加_ゲイシャ' });
  patch(s.products, 5, { icon: '追加_ゲイシャ', visible: false, revision: 7 });
  patch(s.categories, 3, { icon: '追加_ゲイシャ', revision: 2 });
  patch(s.products, 6, { icon: '追加_季節', revision: 5 });
  patch(s.categories, 4, { icon: '追加_季節' });
};
