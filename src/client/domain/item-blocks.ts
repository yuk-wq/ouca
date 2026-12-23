// 豆カードと詳細に出す項目の並び（T5-2、#34。設計書 §2.4、app-screens.md §2.4）。
// DOM を使わない純粋関数だけにする。
import type { CatalogProduct, Item, ItemValue } from '../../shared/types';

export type ItemEntry = { item: Item; value: ItemValue };

export type ItemBlock =
  { kind: 'group'; name: string; entries: ItemEntry[] } | { kind: 'single'; entry: ItemEntry };

/** 豆の項目の値。値がなければ、種類ごとの空の値。 */
function valueOf(product: CatalogProduct, item: Item): ItemValue {
  const v = Object.prototype.hasOwnProperty.call(product.values, item.name)
    ? product.values[item.name]
    : undefined;
  if (v !== undefined) return v;
  if (item.kind === 'flag') return false;
  return item.kind === 'scale' ? null : [];
}

/**
 * カード（onCard）か詳細（onDetail）に出す項目。同じグループの段階評価は、最初の項目の位置にまとめる。
 * 候補が1つも選ばれていない選択式は除く。カードの有無の項目はバッジで出すので除く（flagBadges）。
 */
export function itemBlocks(
  items: readonly Item[],
  product: CatalogProduct,
  place: 'card' | 'detail',
): ItemBlock[] {
  const blocks: ItemBlock[] = [];
  const groups = new Map<string, ItemEntry[]>();
  for (const item of items) {
    if (!(place === 'card' ? item.onCard : item.onDetail)) continue;
    if (place === 'card' && item.kind === 'flag') continue;
    const value = valueOf(product, item);
    if (item.kind === 'single' || item.kind === 'multi') {
      if (!Array.isArray(value) || value.length === 0) continue;
    }
    const entry = { item, value };
    if (item.kind !== 'scale' || !item.group) {
      blocks.push({ kind: 'single', entry });
      continue;
    }
    const entries = groups.get(item.group);
    if (entries) {
      entries.push(entry);
    } else {
      const first = [entry];
      groups.set(item.group, first);
      blocks.push({ kind: 'group', name: item.group, entries: first });
    }
  }
  return blocks;
}

/** 豆カードにバッジで出す有無の項目の名前。 */
export function flagBadges(items: readonly Item[], product: CatalogProduct): string[] {
  return items
    .filter((i) => i.kind === 'flag' && i.onCard && valueOf(product, i) === true)
    .map((i) => i.name);
}
