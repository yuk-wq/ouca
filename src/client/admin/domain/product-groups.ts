// 豆の一覧の区分と並び（docs/to-be/admin-requirements.md §5.3）。
import type { CategoryRow, ProductRow } from '../../../shared/types';

export type ProductGroups = { shown: ProductRow[]; hidden: ProductRow[] };

/** 価格カテゴリの100g価格、カテゴリタブの行、豆タブの行の順。価格が空のカテゴリと、カテゴリが見つからない豆は末尾。 */
export function groupProducts(
  products: readonly ProductRow[],
  categories: readonly CategoryRow[],
): ProductGroups {
  const price = (c: CategoryRow): number => c.price100g ?? Number.MAX_SAFE_INTEGER;
  const byPrice = [...categories].sort((a, b) => price(a) - price(b));
  const rank = (p: ProductRow): number => {
    const i = byPrice.findIndex((c) => c.name === p.category);
    return i === -1 ? byPrice.length : i;
  };
  const sorted = [...products].sort((a, b) => rank(a) - rank(b));
  return { shown: sorted.filter((p) => p.visible), hidden: sorted.filter((p) => !p.visible) };
}
