// 絞り込み候補の組み立てと絞り込みの判定（T3-2、#17。設計書 §2.6、§2.7）。
// DOM を使わない純粋関数だけにする。
import type {
  Catalog,
  CatalogProduct,
  FilterTarget,
  Item,
  ItemValue,
  ScaleItem,
} from '../../shared/types';

/** 絞り込みの選択状態を引くキー。 */
export type FilterKey = 'category' | 'decaf' | 'favorite' | `item:${string}` | `group:${string}`;

/** 画面に出す1つの絞り込みの定義。 */
export type FilterControl =
  | { key: FilterKey; label: string; target: FilterTarget; kind: 'toggle' }
  | { key: FilterKey; label: string; target: FilterTarget; kind: 'chips'; options: string[] };

/** 絞り込みの選択状態。トグルは真偽、チップは選んだ候補の配列。 */
export type FilterSelection = Partial<Record<FilterKey, boolean | readonly string[]>>;

const hasOwn = (obj: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(obj, key);

function ownValue<T>(record: Record<string, T>, key: string): T | undefined {
  return hasOwn(record, key) ? record[key] : undefined;
}

function numericValue(values: Record<string, ItemValue>, name: string): number | null {
  const v = ownValue(values, name);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function decafCategories(catalog: Catalog): Set<string> {
  return new Set(catalog.categories.filter((c) => c.decaf).map((c) => c.name));
}

function findItem(catalog: Catalog, name: string): Item | undefined {
  return catalog.items.find((i) => i.name === name);
}

function groupScaleItems(catalog: Catalog, groupName: string): ScaleItem[] {
  return catalog.items.filter((i): i is ScaleItem => i.kind === 'scale' && i.group === groupName);
}

function matchesBand(
  product: CatalogProduct,
  itemName: string,
  band: ScaleItem['bands'][number],
): boolean {
  const v = numericValue(product.values, itemName);
  return v !== null && v >= band.from && v <= band.to;
}

function matchesChoice(product: CatalogProduct, itemName: string, option: string): boolean {
  const v = ownValue(product.values, itemName);
  return Array.isArray(v) && v.includes(option);
}

function matchesFlag(product: CatalogProduct, itemName: string): boolean {
  return ownValue(product.values, itemName) === true;
}

/** グループの項目は、値が大きい側から2段階以内、またはその豆の値のあるグループ内項目で最大なら一致する。 */
function matchesGroupMember(
  product: CatalogProduct,
  member: ScaleItem,
  members: readonly ScaleItem[],
): boolean {
  const v = numericValue(product.values, member.name);
  if (v === null) return false;
  if (v >= member.levels - 1) return true;
  let max = v;
  for (const m of members) {
    const mv = numericValue(product.values, m.name);
    if (mv !== null && mv > max) max = mv;
  }
  return v === max;
}

/** 絞り込みの対象から選択状態のキーを作る。 */
export function filterKey(target: FilterTarget): FilterKey {
  if (target.type === 'item') return `item:${target.item}`;
  if (target.type === 'group') return `group:${target.group}`;
  return target.type;
}

/**
 * Catalog の filters から画面に出す絞り込みと候補を組み立てる。
 * 当てはまる豆が1つもない候補（売り切れを含む全豆で数える）と、候補が0件の絞り込みは省く。
 * お気に入りは設定がオンのときだけ出す。
 */
export function buildFilters(catalog: Catalog): FilterControl[] {
  const decafs = decafCategories(catalog);
  const products = catalog.products;
  const controls: FilterControl[] = [];

  for (const filter of catalog.filters) {
    const { label, target } = filter;
    const key = filterKey(target);

    if (target.type === 'category') {
      const options = catalog.categories
        .map((c) => c.name)
        .filter((name) => products.some((p) => p.category === name));
      if (options.length > 0) controls.push({ key, label, target, kind: 'chips', options });
    } else if (target.type === 'decaf') {
      if (products.some((p) => decafs.has(p.category))) {
        controls.push({ key, label, target, kind: 'toggle' });
      }
    } else if (target.type === 'favorite') {
      if (catalog.settings.favoritesEnabled) {
        controls.push({ key, label, target, kind: 'toggle' });
      }
    } else if (target.type === 'item') {
      const item = findItem(catalog, target.item);
      if (!item) continue;
      if (item.kind === 'scale') {
        const options = item.bands
          .filter((band) => products.some((p) => matchesBand(p, item.name, band)))
          .map((band) => band.name);
        if (options.length > 0) controls.push({ key, label, target, kind: 'chips', options });
      } else if (item.kind === 'flag') {
        if (products.some((p) => matchesFlag(p, item.name))) {
          controls.push({ key, label, target, kind: 'toggle' });
        }
      } else {
        const options = item.options.filter((opt) =>
          products.some((p) => matchesChoice(p, item.name, opt)),
        );
        if (options.length > 0) controls.push({ key, label, target, kind: 'chips', options });
      }
    } else {
      const members = groupScaleItems(catalog, target.group);
      const options = members
        .filter((member) => products.some((p) => matchesGroupMember(p, member, members)))
        .map((member) => member.name);
      if (options.length > 0) controls.push({ key, label, target, kind: 'chips', options });
    }
  }

  return controls;
}

type Predicate = (product: CatalogProduct) => boolean;

/**
 * 選択状態で豆を絞り込み、Catalog.products の順（おすすめ順）のまま新しい配列で返す。
 * 別の絞り込みどうしはすべてに一致（AND）、同じ絞り込み内の複数候補はどれかに一致（OR）。
 */
export function filterProducts(
  catalog: Catalog,
  selection: FilterSelection,
  favorites: ReadonlySet<string> | readonly string[] = [],
): CatalogProduct[] {
  const favoriteSet = favorites instanceof Set ? favorites : new Set(favorites);
  const decafs = decafCategories(catalog);
  const predicates: Predicate[] = [];

  for (const filter of catalog.filters) {
    const { target } = filter;
    const key = filterKey(target);
    const chosen = ownValue(selection, key);
    if (chosen === undefined) continue;

    if (target.type === 'category') {
      if (Array.isArray(chosen) && chosen.length > 0) {
        const names = new Set(chosen);
        predicates.push((p) => names.has(p.category));
      }
    } else if (target.type === 'decaf') {
      if (chosen === true) predicates.push((p) => decafs.has(p.category));
    } else if (target.type === 'favorite') {
      if (chosen === true && catalog.settings.favoritesEnabled) {
        predicates.push((p) => favoriteSet.has(p.id));
      }
    } else if (target.type === 'item') {
      const item = findItem(catalog, target.item);
      if (!item) continue;
      if (item.kind === 'scale') {
        if (Array.isArray(chosen) && chosen.length > 0) {
          const bandNames = new Set(chosen);
          const bands = item.bands.filter((b) => bandNames.has(b.name));
          predicates.push((p) => bands.some((b) => matchesBand(p, item.name, b)));
        }
      } else if (item.kind === 'flag') {
        if (chosen === true) predicates.push((p) => matchesFlag(p, item.name));
      } else if (Array.isArray(chosen) && chosen.length > 0) {
        predicates.push((p) => chosen.some((opt) => matchesChoice(p, item.name, opt)));
      }
    } else if (Array.isArray(chosen) && chosen.length > 0) {
      const members = groupScaleItems(catalog, target.group);
      const selected = members.filter((m) => chosen.includes(m.name));
      predicates.push((p) => selected.some((m) => matchesGroupMember(p, m, members)));
    }
  }

  return catalog.products.filter((p) => predicates.every((pred) => pred(p)));
}
