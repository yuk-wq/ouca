// モックの JSON が src/shared/types.ts の型に合うかを確認する、テストだけで使う関数。
// JSON は読み込むと kind などが string に広がり、型の注記では確認できない。
// これは公開時の検証（T3-3）ではない。src/ には置かない。
// 型と結び付くのは次の2つだけ。
// - 欄の名前。obj<T>() に渡す欄の一覧は { [K in keyof T]-?: Check } なので、型に欄を足したのに
//   ここを直し忘れると、型チェックで落ちる。知らない欄があれば誤りにする
// - リテラルの候補（kind、display、dir など）。literalsOf<型>()([...]) で、候補の一覧と型の union が
//   双方向で一致することを型で確認する（足りなくても、余っても、型チェックで落ちる）
// 値の型（文字、数、真偽、範囲）は手で書いた確認で、型から自動では作らない。
import type {
  AddedIconRow,
  Catalog,
  FilterTarget,
  OrderStatus,
  CatalogCategory,
  CatalogDelivery,
  CatalogFilter,
  CatalogProduct,
  CatalogSettings,
  CatalogSort,
  CategoryRow,
  DeliveryRow,
  ItemRow,
  ChoiceItem,
  FlagItem,
  OrderChoiceRow,
  ProductRow,
  PublishHistoryEntry,
  ScaleItem,
} from '../../src/shared/types';

export type Check = ((v: unknown, path: string) => string[]) & { optional?: true };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export const str: Check = (v, p) => (typeof v === 'string' ? [] : [`${p}: 文字列でない`]);
export const num: Check = (v, p) =>
  typeof v === 'number' && Number.isFinite(v) ? [] : [`${p}: 数でない`];
export const int: Check = (v, p) => (Number.isInteger(v) ? [] : [`${p}: 整数でない`]);
export const bool: Check = (v, p) => (typeof v === 'boolean' ? [] : [`${p}: 真偽でない`]);

export const nullable =
  (c: Check): Check =>
  (v, p) =>
    v === null ? [] : c(v, p);

export const optional = (c: Check): Check =>
  Object.assign((v: unknown, p: string) => c(v, p), { optional: true as const });

export const arrayOf =
  (c: Check): Check =>
  (v, p) =>
    Array.isArray(v) ? v.flatMap((x, i) => c(x, `${p}[${i}]`)) : [`${p}: 配列でない`];

export const recordOf =
  (c: Check): Check =>
  (v, p) =>
    isObj(v)
      ? Object.entries(v).flatMap(([k, x]) => c(x, `${p}.${k}`))
      : [`${p}: オブジェクトでない`];

export const literal =
  (...values: (string | number | boolean)[]): Check =>
  (v, p) =>
    values.includes(v as never)
      ? []
      : [`${p}: ${values.join(' / ')} のどれかでない（${String(v)}）`];

export const pattern =
  (re: RegExp): Check =>
  (v, p) =>
    typeof v === 'string' && re.test(v) ? [] : [`${p}: ${re} に合わない（${String(v)}）`];

/** 候補の一覧が型の union と一致するときだけ通る（足りない候補、余る候補があると型チェックで落ちる）。 */
const literalsOf =
  <U extends string>() =>
  <const A extends readonly U[]>(
    values: A & ([Exclude<U, A[number]>] extends [never] ? unknown : never),
  ): A =>
    values;

export const SCALE_DISPLAYS = literalsOf<ScaleItem['display']>()(['dots', 'beans', 'bar']);
export const CHOICE_KINDS = literalsOf<ChoiceItem['kind']>()(['single', 'multi']);
export const CHOICE_DISPLAYS = literalsOf<ChoiceItem['display']>()(['chips']);
export const SORT_DIRS = literalsOf<CatalogSort['dir']>()(['asc', 'desc']);
export const FILTER_TYPES = literalsOf<FilterTarget['type']>()([
  'category',
  'decaf',
  'favorite',
  'item',
  'group',
]);
export const ORDER_STATUSES = literalsOf<OrderStatus>()([
  '新規',
  '確認済み',
  '渡し済み',
  'キャンセル',
]);

export const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(\+09:00)$/;
export const iso: Check = pattern(ISO_DATETIME);

/** 豆の ID の形式（docs/to-be/spec/data-model.md の「豆の ID」）。 */
export const PRODUCT_ID = /^b[0-9a-z]{8}$/;

export function obj<T>(fields: { [K in keyof T]-?: Check }): Check {
  const entries = Object.entries(fields) as [string, Check][];
  return (v, p) => {
    if (!isObj(v)) return [`${p}: オブジェクトでない`];
    const errors: string[] = [];
    for (const [k, c] of entries) {
      if (!(k in v)) {
        if (!c.optional) errors.push(`${p}.${k}: 欠けている`);
        continue;
      }
      errors.push(...c(v[k], `${p}.${k}`));
    }
    for (const k of Object.keys(v)) {
      if (!entries.some(([name]) => name === k)) errors.push(`${p}.${k}: 型にない欄`);
    }
    return errors;
  };
}

const itemValue: Check = (v, p) =>
  v === null ||
  typeof v === 'number' ||
  typeof v === 'boolean' ||
  (Array.isArray(v) && v.every((x) => typeof x === 'string'))
    ? []
    : [`${p}: 項目の値（数、文字の配列、真偽、null）でない`];

const common = { id: pattern(/^i[0-9a-z]{8}$/), name: str, onCard: bool, onDetail: bool };

const scaleItem = obj<ScaleItem>({
  ...common,
  kind: literal('scale'),
  levels: int,
  ends: (v, p) =>
    Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'string')
      ? []
      : [`${p}: 文字2つの配列でない`],
  display: literal(...SCALE_DISPLAYS),
  group: optional(str),
  bands: arrayOf(obj<ScaleItem['bands'][number]>({ name: str, from: int, to: int })),
});
const choiceItem = obj<ChoiceItem>({
  ...common,
  kind: literal(...CHOICE_KINDS),
  options: arrayOf(str),
  display: literal(...CHOICE_DISPLAYS),
});
const flagItem = obj<FlagItem>({ ...common, kind: literal('flag') });

export const item: Check = (v, p) => {
  if (!isObj(v)) return [`${p}: オブジェクトでない`];
  if (v.kind === 'scale') return scaleItem(v, p);
  if (v.kind === 'single' || v.kind === 'multi') return choiceItem(v, p);
  if (v.kind === 'flag') return flagItem(v, p);
  return [`${p}.kind: scale / single / multi / flag のどれかでない（${String(v.kind)}）`];
};

const filterTarget: Check = (v, p) => {
  if (!isObj(v)) return [`${p}: オブジェクトでない`];
  if (!(FILTER_TYPES as readonly unknown[]).includes(v.type)) {
    return [`${p}.type: 絞り込みの対象でない（${String(v.type)}）`];
  }
  switch (v.type) {
    case 'category':
    case 'decaf':
    case 'favorite':
      return obj<{ type: string }>({ type: str })(v, p);
    case 'item':
      return obj<{ type: string; item: string }>({ type: str, item: str })(v, p);
    case 'group':
      return obj<{ type: string; group: string }>({ type: str, group: str })(v, p);
    default:
      return [];
  }
};

export const catalog: Check = obj<Catalog>({
  schemaVersion: int,
  version: str,
  publishedAt: iso,
  settings: obj<CatalogSettings>({
    accepting: bool,
    closedMessage: str,
    notice: str,
    guide: str,
    limits: obj<CatalogSettings['limits']>({
      maxTypes: int,
      maxTotalGrams: int,
      minGrams: int,
      maxGramsPerItem: int,
      stepGrams: int,
    }),
    gramsPerCup: int,
    favoritesEnabled: bool,
  }),
  texts: recordOf(str),
  categories: arrayOf(
    obj<CatalogCategory>({
      id: pattern(/^c[0-9a-z]{8}$/),
      name: str,
      price100g: int,
      decaf: bool,
      icon: nullable(str),
      description: str,
    }),
  ),
  deliveries: arrayOf(
    obj<CatalogDelivery>({
      id: pattern(/^d[0-9a-z]{8}$/),
      name: str,
      fee: int,
      freeShippingFrom: nullable(int),
      description: str,
    }),
  ),
  orderChoices: arrayOf(
    obj<Catalog['orderChoices'][number]>({
      name: str,
      values: arrayOf(
        obj<Catalog['orderChoices'][number]['values'][number]>({
          id: pattern(/^o[0-9a-z]{8}$/),
          value: str,
          fee: int,
        }),
      ),
    }),
  ),
  addedIcons: recordOf(str),
  items: arrayOf(item),
  filters: arrayOf(obj<CatalogFilter>({ label: str, target: filterTarget })),
  sorts: arrayOf(
    obj<CatalogSort>({
      label: str,
      key: pattern(/^(recommended|price|new|item:.+)$/),
      dir: literal(...SORT_DIRS),
    }),
  ),
  products: arrayOf(
    obj<CatalogProduct>({
      id: pattern(PRODUCT_ID),
      category: str,
      name: str,
      icon: nullable(str),
      isNew: bool,
      soldOut: bool,
      description: str,
      price100g: int,
      values: recordOf(itemValue),
    }),
  ),
});

const rowCommon = { revision: int };

/** カテゴリなど6つのタブの行の ID（先頭の英字は1文字。形式は豆の ID に合わせる）。 */
export const ROW_ID = /^[a-z][0-9a-z]{8}$/;

export const categoryRow: Check = obj<CategoryRow>({
  id: (v, p) => (v === '' ? [] : pattern(ROW_ID)(v, p)),
  name: str,
  price100g: nullable(int),
  decaf: bool,
  icon: str,
  description: str,
  ...rowCommon,
});

export const itemRow: Check = obj<ItemRow>({
  id: (v, p) => (v === '' ? [] : pattern(ROW_ID)(v, p)),
  name: str,
  kind: str,
  levels: nullable(int),
  endLow: str,
  endHigh: str,
  display: str,
  group: str,
  onCard: bool,
  onDetail: bool,
  ...rowCommon,
});

export const productRow: Check = obj<ProductRow>({
  id: (v, p) => (v === '' ? [] : pattern(PRODUCT_ID)(v, p)),
  visible: bool,
  soldOut: bool,
  isNew: bool,
  category: str,
  name: str,
  icon: str,
  description: str,
  price100g: nullable(int),
  values: recordOf(itemValue),
  ...rowCommon,
});

export const publishHistoryEntry: Check = obj<PublishHistoryEntry>({
  publishedAt: iso,
  schemaVersion: int,
  catalogVersion: str,
  content: str,
});

/** 行のモックと、そこから作った Catalog の組。 */
export type RowsMock = {
  categories: CategoryRow[];
  items: ItemRow[];
  products: ProductRow[];
  catalog: Catalog;
};

export const rowsMock: Check = (v, p) => {
  if (!isObj(v)) return [`${p}: オブジェクトでない`];
  return obj<RowsMock>({
    categories: arrayOf(categoryRow),
    items: arrayOf(itemRow),
    products: arrayOf(productRow),
    catalog,
  })(v, p);
};

// ---------------------------------------------------------------------------
// 注文時の選択肢、送料無料の条件、足したアイコンのモック（T3-5。#110）
// ---------------------------------------------------------------------------

export const orderChoiceRow: Check = obj<OrderChoiceRow>({
  id: (v, p) => (v === '' ? [] : pattern(/^o[0-9a-z]{8}$/)(v, p)),
  name: str,
  value: str,
  fee: nullable(int),
  enabled: bool,
  ...rowCommon,
});

export const addedIconRow: Check = obj<AddedIconRow>({
  id: (v, p) => (v === '' ? [] : pattern(/^a[0-9a-z]{8}$/)(v, p)),
  name: str,
  image: str,
  ...rowCommon,
});

export const deliveryRow: Check = obj<DeliveryRow>({
  id: (v, p) => (v === '' ? [] : pattern(ROW_ID)(v, p)),
  name: str,
  fee: nullable(int),
  freeShippingFrom: nullable(int),
  description: str,
  enabled: bool,
  ...rowCommon,
});

/** mock/variants/order-options.json の形。行と、そこから作った Catalog の組。 */
export type OrderOptionsMock = {
  orderChoiceRows: OrderChoiceRow[];
  addedIconRows: AddedIconRow[];
  deliveryRows: DeliveryRow[];
  categories: CategoryRow[];
  products: ProductRow[];
  catalog: Catalog;
};

export const orderOptionsMock: Check = (v, p) => {
  if (!isObj(v)) return [`${p}: オブジェクトでない`];
  return obj<OrderOptionsMock>({
    orderChoiceRows: arrayOf(orderChoiceRow),
    addedIconRows: arrayOf(addedIconRow),
    deliveryRows: arrayOf(deliveryRow),
    categories: arrayOf(categoryRow),
    products: arrayOf(productRow),
    catalog,
  })(v, p);
};
