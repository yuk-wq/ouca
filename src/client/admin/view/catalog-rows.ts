// 豆フォームと商品の共通設定が使う行の読み込みと、行から作る文。
import type { ModuleOpMap } from '../../../shared/admin-api';
import { ADDED_ICON_PREFIX } from '../../../shared/added-icons';
import type { AddedIconRow, ItemRow, ProductRow } from '../../../shared/types';
import { attempt, type Attempt } from '../api/attempt';
import type { AdminApi } from '../api/types';
import { fieldOf } from '../domain/form-errors';
import { useLoad } from './parts';
import type { EditTarget } from './routes';

export type CatalogRows = ModuleOpMap['listProducts']['data'] & { icons: AddedIconRow[] };

async function readRows(api: AdminApi, withIcons: boolean): Promise<Attempt<CatalogRows>> {
  const [rows, icons] = await Promise.all([
    attempt(api.call('listProducts', {})),
    withIcons ? attempt(api.call('listAddedIcons', {})) : null,
  ]);
  if (!rows.ok) return rows;
  if (icons && !icons.ok) return icons;
  return { ok: true, data: { ...rows.data, icons: icons?.data.icons ?? [] } };
}

/** 足したアイコンの画像は大きいので、要る画面だけで読む。 */
export const useCatalogRows = (api: AdminApi, withIcons: boolean) =>
  useLoad(() => readRows(api, withIcons));

/** 誤りから開いたときに移る欄の名前。誤りでなければ null。 */
export const focusOf = (target: EditTarget | null): string | null =>
  target === null || target.column === undefined ? null : fieldOf(target);

export const findById = <R extends { id: string }>(
  rows: readonly R[],
  target: EditTarget,
): R | undefined => rows.find((r) => r.id === target.rowId);

/** 変更内容の確認は、画像を変えたアイコンを名前で渡す。 */
export const findIcon = (rows: readonly AddedIconRow[], target: EditTarget) =>
  target.rowId === undefined
    ? rows.find((r) => r.name === target.name || r.name === ADDED_ICON_PREFIX + target.name)
    : findById(rows, target);

/** 非表示の豆は、名前に「（非表示）」を付ける。 */
export const beanName = (p: ProductRow): string => `${p.name}${p.visible ? '' : '（非表示）'}`;

export const isChoice = (item: ItemRow): boolean =>
  item.kind === '選択式（単一選択）' || item.kind === '選択式（複数選択）';

export const optionsOf = (rows: CatalogRows, item: ItemRow): string[] =>
  rows.optionColumns.find((c) => c.item === item.name)?.options ?? [];

/** 段階評価と選択式の値が入っているか。有無のオフは数えない。 */
export function hasValue(product: ProductRow, itemId: string): boolean {
  const value = product.values[itemId];
  return Array.isArray(value) ? value.length > 0 : value != null && value !== false;
}

export const usesOption = (product: ProductRow, itemId: string, option: string): boolean => {
  const value = product.values[itemId];
  return Array.isArray(value) && value.includes(option);
};
