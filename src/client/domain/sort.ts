// 並べ替えの初期値の取得と並べ替え（T3-2、#17。設計書 §2.8）。
// DOM を使わない純粋関数だけにする。
import type { Catalog, CatalogProduct, CatalogSort } from '../../shared/types';

const DEFAULT_SORT: CatalogSort = { label: 'おすすめ順', key: 'recommended', dir: 'asc' };

/** 初期の並べ替え（sorts の先頭）を返す。空ならおすすめ順を返す。 */
export function defaultSort(catalog: Pick<Catalog, 'sorts'>): CatalogSort {
  return catalog.sorts[0] ?? DEFAULT_SORT;
}

function sortValue(product: CatalogProduct, key: CatalogSort['key']): number | null {
  if (key === 'price') return product.price100g;
  if (key === 'new') return product.isNew ? 1 : 0;
  if (key.startsWith('item:')) {
    const name = key.slice('item:'.length);
    const v = Object.prototype.hasOwnProperty.call(product.values, name)
      ? product.values[name]
      : undefined;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  return null;
}

/**
 * 豆を並べ替えた新しい配列を返す。元の配列は変更しない。
 * 同値の豆は元の順（おすすめ順）を保ち、値が空の豆は向きによらず最後に置く。
 * 売り切れの豆は後ろに回さない。
 */
export function sortProducts(
  products: readonly CatalogProduct[],
  sort: Pick<CatalogSort, 'key' | 'dir'>,
): CatalogProduct[] {
  if (sort.key === 'recommended') return [...products];
  const sign = sort.dir === 'desc' ? -1 : 1;
  return [...products].sort((a, b) => {
    const va = sortValue(a, sort.key);
    const vb = sortValue(b, sort.key);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    return (va - vb) * sign;
  });
}
