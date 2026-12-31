// 公開の前の変更点と件数、下書きを表すハッシュの入力（docs/to-be/spec/admin-api.md §2、§5.5「変更点の形」）。判断と変換だけの純粋関数。
import type {
  CategoryChange,
  ChangedTo,
  DeliveryChange,
  OptionChange,
  OrderChoiceChange,
  ProductChange,
  PublishChanges,
  StoreChanges,
  UnpublishedState,
} from '../../shared/admin-api';
import { calledOf } from '../../shared/menu/error-texts';
import type {
  Catalog,
  CatalogProduct,
  FilterTarget,
  Item,
  ItemValue,
  PublishedServerSettings,
  ScaleItem,
  SortKey,
} from '../../shared/types';
import { MENU_TABS, SETTING_ROWS, TABS } from '../sheets/schema';

/** バイトの配列（符号つきの -128〜127 でも 0〜255 でも）を、小文字の16進にする。 */
export const toHex = (bytes: readonly number[]): string =>
  bytes.map((b) => (b & 0xff).toString(16).padStart(2, '0')).join('');

/** オブジェクトのキーを入れ子の中まで昇順にする。配列の並びは変えない。 */
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (typeof v === 'object' && v !== null) {
    const record = v as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(record)
        .sort()
        .map((k) => [k, sortKeys(record[k])]),
    );
  }
  return v;
}

/** ハッシュの入力。Catalog から公開ごとに変わる version と publishedAt を除き、serverSettings と並べた JSON。 */
export function draftHashInput(
  catalog: Catalog,
  serverSettings: PublishedServerSettings | null,
): string {
  const { version: _version, publishedAt: _publishedAt, ...rest } = catalog;
  return JSON.stringify(sortKeys({ catalog: rest, serverSettings }));
}

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));

// ---------------------------------------------------------------------------
// 変更点
// ---------------------------------------------------------------------------

/** 公開中の内容。serverSettings は、読めないとき null。 */
export type PublishedContent = {
  catalog: Catalog;
  serverSettings: PublishedServerSettings | null;
};
/** 下書きから作った、公開する内容。 */
export type DraftContent = { catalog: Catalog; serverSettings: PublishedServerSettings };

type WithId = { id: string };
const byId = <T extends WithId>(rows: readonly T[]): Map<string, T> =>
  new Map(rows.map((r) => [r.id, r]));

/** 両方にあるものだけを並べたとき、並びが違うか。 */
function reordered(before: readonly string[], after: readonly string[]): boolean {
  const common = after.filter((x) => before.includes(x));
  return !same(
    before.filter((x) => common.includes(x)),
    common,
  );
}
const ids = (rows: readonly WithId[]): string[] => rows.map((r) => r.id);

// --- 店舗設定 ---

/** 下書きの項目名とグループの名前に直す関数。名前の変更で書き換えた対象を、絞り込みと並べ替えの変更に数えないため。 */
function renamesOf(before: Catalog, after: Catalog) {
  const afterItems = byId(after.items);
  const groupOf = (i: Item | undefined): string | undefined =>
    i?.kind === 'scale' ? i.group : undefined;
  const item = (name: string): string =>
    afterItems.get(before.items.find((i) => i.name === name)?.id ?? '')?.name ?? name;
  const group = (name: string): string => {
    if (after.items.some((i) => groupOf(i) === name)) return name;
    const member = before.items.find((i) => groupOf(i) === name && groupOf(afterItems.get(i.id)));
    return groupOf(afterItems.get(member?.id ?? '')) ?? name;
  };
  return {
    target: (t: FilterTarget): FilterTarget => {
      if (t.type === 'item') return { ...t, item: item(t.item) };
      return t.type === 'group' ? { ...t, group: group(t.group) } : t;
    },
    key: (k: SortKey): SortKey =>
      k.startsWith('item:') ? `item:${item(k.slice('item:'.length))}` : k,
  };
}

/** 項目の定義。候補と区分けは、別の欄で比べる。 */
const itemDefs = (c: Catalog) =>
  c.items.map((i) => ({ ...i, ...('options' in i ? { options: [] } : { bands: [] }) }));

function bandsChanged(before: Catalog, after: Catalog): boolean {
  const bandsOf = (c: Catalog, id: string): ScaleItem['bands'] => {
    const i = c.items.find((x) => x.id === id);
    return i?.kind === 'scale' ? i.bands : [];
  };
  return ids([...before.items, ...after.items]).some(
    (id) => !same(bandsOf(before, id), bandsOf(after, id)),
  );
}

function storeChanges(before: PublishedContent, after: DraftContent): StoreChanges {
  const [b, a] = [before.catalog, after.catalog];
  const to = (from: string, value: string): ChangedTo<string> | null =>
    from === value ? null : { after: value };
  const valuesOf = (c: Catalog): Record<string, unknown> => ({
    ...c.settings,
    ...c.settings.limits,
  });
  const ownRows = ['accepting', 'closedMessage', 'notice'];
  const names = renamesOf(b, a);
  const display: [StoreChanges['display'][number], boolean][] = [
    [MENU_TABS.items, !same(itemDefs(b), itemDefs(a))],
    [MENU_TABS.bands, bandsChanged(b, a)],
    [
      MENU_TABS.filters,
      !same(
        b.filters.map((f) => ({ ...f, target: names.target(f.target) })),
        a.filters,
      ),
    ],
    [
      MENU_TABS.sorts,
      !same(
        b.sorts.map((s) => ({ ...s, key: names.key(s.key) })),
        a.sorts,
      ),
    ],
    [MENU_TABS.texts, !same(b.texts, a.texts)],
  ];
  return {
    accepting:
      b.settings.accepting === a.settings.accepting
        ? null
        : { before: b.settings.accepting, after: a.settings.accepting },
    closedMessage: to(b.settings.closedMessage, a.settings.closedMessage),
    notice: to(b.settings.notice, a.settings.notice),
    notifyEmail: to(before.serverSettings?.notifyEmail ?? '', after.serverSettings.notifyEmail),
    settings: SETTING_ROWS.filter(
      (s) => !ownRows.includes(s.field) && valuesOf(b)[s.field] !== valuesOf(a)[s.field],
    ).map((s) => s.name),
    display: display.filter(([, changed]) => changed).map(([part]) => part),
  };
}

// --- カテゴリと受け取り方法 ---

type NamedRow = { id: string; name: string };

/** ID で突き合わせた行の変更。下書きの順、その後に、下書きにない行を公開中の順に並べる。 */
function rowChanges<R extends NamedRow, Change>(
  before: readonly R[],
  after: readonly R[],
  onlyAfter: (row: R) => Change,
  onlyBefore: (row: R) => Change,
  both: (old: R, now: R) => Change | null,
): Change[] {
  const olds = byId(before);
  const nows = byId(after);
  return [
    ...after.flatMap((now) => {
      const old = olds.get(now.id);
      const change = old === undefined ? onlyAfter(now) : both(old, now);
      return change === null ? [] : [change];
    }),
    ...before.filter((old) => !nows.has(old.id)).map(onlyBefore),
  ];
}

const refOf = ({ id, name }: NamedRow): NamedRow => ({ id, name });
/** 列の見出し。画面での欄の名前と同じ。 */
const headerOf = (tab: string, field: string): string =>
  TABS.find((t) => t.name === tab)!.columns.find((c) => c.field === field)!.header;
/** 値の違う欄の名前。 */
const changedFields = <R>(tab: string, old: R, now: R, fields: readonly (keyof R)[]): string[] =>
  fields.filter((f) => !same(old[f], now[f])).map((f) => headerOf(tab, f as string));

/** 名前、価格、ほかの欄のどれも変わらなければ null。 */
function changedRow<Price>(old: NamedRow, now: NamedRow, prices: Price[], fields: string[]) {
  const renamedFrom = old.name === now.name ? null : old.name;
  if (renamedFrom === null && prices.length === 0 && fields.length === 0) return null;
  return { ...refOf(now), state: 'changed' as const, renamedFrom, prices, fields };
}

const categoryChanges = (before: Catalog, after: Catalog): CategoryChange[] =>
  rowChanges<Catalog['categories'][number], CategoryChange>(
    before.categories,
    after.categories,
    (c) => ({ ...refOf(c), state: 'added' }),
    (c) => ({ ...refOf(c), state: 'deleted' }),
    (old, now) =>
      changedRow(
        old,
        now,
        old.price100g === now.price100g
          ? []
          : [{ kind: 'price100g' as const, before: old.price100g, after: now.price100g }],
        changedFields(MENU_TABS.categories, old, now, ['description', 'decaf', 'icon']),
      ),
  );

const deliveryChanges = (before: Catalog, after: Catalog): DeliveryChange[] =>
  rowChanges<Catalog['deliveries'][number], DeliveryChange>(
    before.deliveries,
    after.deliveries,
    (d) => ({ ...refOf(d), state: 'enabled' }),
    (d) => ({ ...refOf(d), state: 'disabled' }),
    (old, now) =>
      changedRow(
        old,
        now,
        [
          ...(old.fee === now.fee
            ? []
            : [{ kind: 'fee' as const, before: old.fee, after: now.fee }]),
          ...(old.freeShippingFrom === now.freeShippingFrom
            ? []
            : [
                {
                  kind: 'freeShippingFrom' as const,
                  before: old.freeShippingFrom,
                  after: now.freeShippingFrom,
                },
              ]),
        ],
        changedFields(MENU_TABS.deliveries, old, now, ['description']),
      ),
  );

// --- 注文時の選択肢 ---

type ChoiceValue = { id: string; name: string; value: string; fee: number };
const choiceValues = (c: Catalog): ChoiceValue[] =>
  c.orderChoices.flatMap((o) => o.values.map((v) => ({ ...v, name: o.name })));

function orderChoiceChanges(before: Catalog, after: Catalog) {
  const olds = choiceValues(before);
  const nows = choiceValues(after);
  const oldById = byId(olds);
  const nowById = byId(nows);
  const nowNames = after.orderChoices.map((o) => o.name);
  /** 公開中の選択肢の名前の、下書きでの名前。同じ名前が残っていればそのまま、なければ、残った候補の今の名前。 */
  const nowName = (oldName: string): string => {
    if (nowNames.includes(oldName)) return oldName;
    const kept = olds.find((v) => v.name === oldName && nowById.has(v.id));
    return nowById.get(kept?.id ?? '')?.name ?? oldName;
  };
  const oldNames = [...new Set(before.orderChoices.map((o) => nowName(o.name)))];

  const changeOf = (name: string): OrderChoiceChange => {
    const mine = nows.filter((v) => v.name === name);
    const values = mine.flatMap((now): OrderChoiceChange['values'] => {
      const { id, value } = now;
      const old = oldById.get(id);
      if (old === undefined) return [{ id, value, state: 'enabled' }];
      const renamed = old.name !== now.name || old.value !== now.value;
      if (!renamed && old.fee === now.fee) return [];
      return [
        {
          id,
          value,
          state: 'changed',
          renamedFrom: renamed ? { name: old.name, value: old.value } : null,
          fee: old.fee === now.fee ? null : { before: old.fee, after: now.fee },
        },
      ];
    });
    const gone = olds.filter((v) => nowName(v.name) === name && !nowById.has(v.id));
    return {
      name,
      values: [
        ...values,
        ...gone.map(({ id, value }) => ({ id, value, state: 'disabled' as const })),
      ],
      reordered: reordered(ids(olds), ids(mine)),
    };
  };
  return {
    changes: [...new Set([...nowNames, ...oldNames])]
      .map(changeOf)
      .filter((c) => c.values.length > 0 || c.reordered),
    namesReordered: reordered(oldNames, nowNames),
  };
}

// --- 選択式の項目の候補 ---

function optionChanges(before: Catalog, after: Catalog): OptionChange[] {
  const oldItems = byId(before.items);
  const optionsOf = (i: Item | undefined): string[] =>
    i !== undefined && 'options' in i ? i.options : [];
  return after.items.flatMap((item) => {
    if (!('options' in item)) return [];
    const olds = optionsOf(oldItems.get(item.id));
    const change: OptionChange = {
      itemId: item.id,
      item: item.name,
      added: item.options.filter((o) => !olds.includes(o)),
      removed: olds.filter((o) => !item.options.includes(o)),
      reordered: reordered(olds, item.options),
    };
    return change.added.length > 0 || change.removed.length > 0 || change.reordered ? [change] : [];
  });
}

// --- 豆 ---

/** 項目の値。キーがない値と、種類ごとの空の値は、どれも null にして、同じとみなす。 */
function valueOf(c: Catalog, p: CatalogProduct, itemId: string): ItemValue {
  const item = c.items.find((i) => i.id === itemId);
  const value = item === undefined ? null : (p.values[item.name] ?? null);
  return value === false || (Array.isArray(value) && value.length === 0) ? null : value;
}

function productChanges(
  before: Catalog,
  after: Catalog,
  categories: readonly CategoryChange[],
  draftProductIds: ReadonlySet<string>,
): ProductChange[] {
  const categoryIdOf = (c: Catalog, p: CatalogProduct): string | undefined =>
    c.categories.find((x) => x.name === p.category)?.id;
  /** カテゴリの価格を使う豆で、カテゴリの変更に、同じ価格の変更が出ているか */
  const shownInCategory = (old: CatalogProduct, now: CatalogProduct): boolean => {
    const change = categories.find((c) => c.id === categoryIdOf(after, now));
    return (
      categoryIdOf(before, old) === change?.id &&
      change?.state === 'changed' &&
      change.prices.some((x) => x.before === old.price100g && x.after === now.price100g)
    );
  };
  const both = (old: CatalogProduct, now: CatalogProduct): ProductChange | null => {
    const fields = [
      ...changedFields(MENU_TABS.products, old, now, ['name']),
      ...(categoryIdOf(before, old) === categoryIdOf(after, now)
        ? []
        : [calledOf(MENU_TABS.categories)]),
      ...(old.description === now.description ? [] : ['説明文']),
      ...after.items
        .filter((i) => !same(valueOf(before, old, i.id), valueOf(after, now, i.id)))
        .map((i) => i.name),
      ...changedFields(MENU_TABS.products, old, now, ['icon']),
    ];
    const soldOut = old.soldOut === now.soldOut ? null : now.soldOut;
    const isNew = old.isNew === now.isNew ? null : now.isNew;
    const price =
      old.price100g === now.price100g || shownInCategory(old, now)
        ? null
        : { before: old.price100g, after: now.price100g };
    if (fields.length === 0 && soldOut === null && isNew === null && price === null) return null;
    return { ...refOf(now), state: 'changed', soldOut, isNew, price, fields };
  };
  const olds = byId(before.products);
  const nows = byId(after.products);
  const gone = before.products.filter((p) => !nows.has(p.id));
  return [
    ...after.products.flatMap((now): ProductChange[] => {
      const old = olds.get(now.id);
      if (old === undefined) return [{ ...refOf(now), state: 'shown' }];
      const change = both(old, now);
      return change === null ? [] : [change];
    }),
    ...gone
      .filter((p) => draftProductIds.has(p.id))
      .map((p) => ({ ...refOf(p), state: 'hidden' as const })),
    ...gone
      .filter((p) => !draftProductIds.has(p.id))
      .map((p) => ({ ...refOf(p), state: 'deleted' as const })),
  ];
}

// --- まとめ ---

/** 変更内容の確認の画面の行の数。 */
function countRows(c: Omit<PublishChanges, 'count'>): number {
  const { settings, display, ...values } = c.store;
  return (
    Object.values(values).filter((v) => v !== null).length +
    [settings, display].filter((v) => v.length > 0).length +
    c.categories.length +
    c.deliveries.length +
    c.orderChoices.length +
    c.options.length +
    c.iconImages.length +
    c.orderChanged.length +
    c.products.length +
    (c.otherChanged ? 1 : 0)
  );
}

const NO_CHANGES: Omit<PublishChanges, 'count'> = {
  firstPublish: false,
  store: {
    accepting: null,
    closedMessage: null,
    notice: null,
    notifyEmail: null,
    settings: [],
    display: [],
  },
  categories: [],
  deliveries: [],
  orderChoices: [],
  options: [],
  iconImages: [],
  orderChanged: [],
  products: [],
  otherChanged: false,
};

const withCount = (changes: Omit<PublishChanges, 'count'>): PublishChanges => ({
  ...changes,
  count: countRows(changes),
});

/**
 * 公開中の内容（なければ null）から、下書きの内容への変更点。
 * draftProductIds は、豆タブのすべての行（表示と非表示の両方）の ID。非表示にした豆と削除した豆を見分ける。
 */
export function publishChanges(
  published: PublishedContent | null,
  draft: DraftContent,
  draftProductIds: ReadonlySet<string>,
): PublishChanges {
  const after = draft.catalog;
  if (published === null) {
    return withCount({
      ...NO_CHANGES,
      firstPublish: true,
      store: { ...NO_CHANGES.store, accepting: { before: null, after: after.settings.accepting } },
      products: after.products.map((p) => ({ ...refOf(p), state: 'shown' })),
    });
  }
  const before = published.catalog;
  if (
    draftHashInput(before, published.serverSettings) === draftHashInput(after, draft.serverSettings)
  ) {
    return withCount(NO_CHANGES);
  }

  const categories = categoryChanges(before, after);
  const orderChoices = orderChoiceChanges(before, after);
  const orders: [PublishChanges['orderChanged'][number], boolean][] = [
    [MENU_TABS.products, reordered(ids(before.products), ids(after.products))],
    [MENU_TABS.categories, reordered(ids(before.categories), ids(after.categories))],
    [MENU_TABS.deliveries, reordered(ids(before.deliveries), ids(after.deliveries))],
    [MENU_TABS.orderChoices, orderChoices.namesReordered],
  ];
  const changes: PublishChanges = withCount({
    firstPublish: false,
    store: storeChanges(published, draft),
    categories,
    deliveries: deliveryChanges(before, after),
    orderChoices: orderChoices.changes,
    options: optionChanges(before, after),
    iconImages: Object.keys(after.addedIcons).filter(
      (name) => name in before.addedIcons && before.addedIcons[name] !== after.addedIcons[name],
    ),
    orderChanged: orders.filter(([, changed]) => changed).map(([name]) => name),
    products: productChanges(before, after, categories, draftProductIds),
    otherChanged: false,
  });
  return changes.count > 0 ? changes : withCount({ ...NO_CHANGES, otherChanged: true });
}

/** 未公開の変更の有無と件数。下書きから公開する内容を作れないとき（検証の誤りがあるとき。null）は、数えずに「あり」とする。 */
export function unpublishedState(
  published: PublishedContent | null,
  draft: (DraftContent & { productIds: ReadonlySet<string> }) | null,
): UnpublishedState {
  if (draft === null) return { hasUnpublishedChanges: true, unpublishedCount: null };
  const { count } = publishChanges(published, draft, draft.productIds);
  return { hasUnpublishedChanges: count > 0, unpublishedCount: count };
}
