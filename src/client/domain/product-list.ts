// 豆カードの並びとカテゴリの見出し（T5-2、#34。app-screens.md §2.3）。
// DOM を使わない純粋関数だけにする。
import type { Catalog, CatalogCategory, CatalogProduct, CatalogSort } from '../../shared/types';
import { sortProducts } from './sort';

export type ProductSection = { category: CatalogCategory | null; products: CatalogProduct[] };

/**
 * 絞り込み済みの豆を並べる。おすすめ順はカテゴリごと、ほかの並べ替えは見出しのない1つにする。
 * メニューにないカテゴリの豆は、最後に見出しなしでまとめる。
 */
export function productSections(
  catalog: Pick<Catalog, 'categories'>,
  products: readonly CatalogProduct[],
  sort: Pick<CatalogSort, 'key' | 'dir'>,
): ProductSection[] {
  const sorted = sortProducts(products, sort);
  let sections: ProductSection[];
  if (sort.key === 'recommended') {
    const names = new Set(catalog.categories.map((c) => c.name));
    sections = [
      ...catalog.categories.map((category) => ({
        category,
        products: sorted.filter((p) => p.category === category.name),
      })),
      { category: null, products: sorted.filter((p) => !names.has(p.category)) },
    ];
  } else {
    sections = [{ category: null, products: sorted }];
  }
  return sections.filter((s) => s.products.length > 0);
}
