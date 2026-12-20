// 公開の前の変更点と、下書きを表すハッシュの入力（T4-12。#163。docs/to-be/spec/admin-api.md §2、§5.5）。判断と変換だけの純粋関数。
import type { PriceChange, PublishChanges, ProductRef } from '../../shared/admin-api';
import type { Catalog, PublishedServerSettings } from '../../shared/types';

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
export function draftHashInput(catalog: Catalog, serverSettings: PublishedServerSettings): string {
  const { version: _version, publishedAt: _publishedAt, ...rest } = catalog;
  return JSON.stringify(sortKeys({ catalog: rest, serverSettings }));
}

/** 一覧に出る属性（両方にない豆、豆の売り切れと価格、カテゴリの価格、受け取り方法の料金と送料無料になる豆代、候補の料金、受付中）を除いた Catalog。 */
function withoutListed(c: Catalog, ids: ReadonlySet<string>): Catalog {
  return {
    ...c,
    settings: { ...c.settings, accepting: true },
    products: c.products
      .filter((p) => ids.has(p.id))
      .map((p) => ({ ...p, soldOut: false, price100g: 0 })),
    categories: c.categories.map((x) => ({ ...x, price100g: 0 })),
    deliveries: c.deliveries.map((d) => ({ ...d, fee: 0, freeShippingFrom: null })),
    orderChoices: c.orderChoices.map((o) => ({
      ...o,
      values: o.values.map((v) => ({ ...v, fee: 0 })),
    })),
  };
}

/** 一覧に出ない変更（文言、説明、項目、並びなど）があるか。一覧に出る変更があっても判定する。 */
function unlistedDiffers(published: Catalog, draft: Catalog): boolean {
  const ids = new Set(published.products.map((p) => p.id));
  const both = new Set(draft.products.filter((p) => ids.has(p.id)).map((p) => p.id));
  const key = (c: Catalog) => draftHashInput(withoutListed(c, both), { notifyEmail: '' });
  return key(published) !== key(draft);
}

const ref = (p: { id: string; name: string }): ProductRef => ({ id: p.id, name: p.name });

/** 公開中の Catalog（なければ null）から、下書きの Catalog への変更点。 */
export function publishChanges(published: Catalog | null, draft: Catalog): PublishChanges {
  const accepting =
    published === null
      ? { before: null, after: draft.settings.accepting }
      : published.settings.accepting !== draft.settings.accepting
        ? { before: published.settings.accepting, after: draft.settings.accepting }
        : null;
  if (published === null) {
    return {
      firstPublish: true,
      nowVisible: draft.products.map(ref),
      nowHidden: [],
      nowSoldOut: [],
      noLongerSoldOut: [],
      priceChanges: [],
      accepting,
      otherChanged: false,
    };
  }
  const before = new Map(published.products.map((p) => [p.id, p]));
  const after = new Map(draft.products.map((p) => [p.id, p]));
  const both = draft.products.filter((p) => before.has(p.id));

  const categoryChanges: PriceChange[] = [];
  const categoryPrice = new Map<string, { before: number; after: number }>();
  for (const c of draft.categories) {
    const old = published.categories.find((x) => x.name === c.name);
    if (old && old.price100g !== c.price100g) {
      categoryChanges.push({
        kind: 'category',
        name: c.name,
        before: old.price100g,
        after: c.price100g,
      });
      categoryPrice.set(c.name, { before: old.price100g, after: c.price100g });
    }
  }
  const productChanges: PriceChange[] = [];
  for (const p of both) {
    const old = before.get(p.id)!;
    if (old.price100g === p.price100g) continue;
    const c = old.category === p.category ? categoryPrice.get(p.category) : undefined;
    // カテゴリの価格を使っていて、そのカテゴリの変更が出ている豆は、category の変更で足りる
    if (c && c.before === old.price100g && c.after === p.price100g) continue;
    productChanges.push({
      kind: 'product',
      name: p.name,
      before: old.price100g,
      after: p.price100g,
    });
  }
  const deliveryChanges: PriceChange[] = [];
  const freeChanges: PriceChange[] = [];
  for (const d of draft.deliveries) {
    const old = published.deliveries.find((x) => x.name === d.name);
    if (!old) continue;
    if (old.fee !== d.fee) {
      deliveryChanges.push({ kind: 'delivery', name: d.name, before: old.fee, after: d.fee });
    }
    if (old.freeShippingFrom !== d.freeShippingFrom) {
      freeChanges.push({
        kind: 'freeShippingFrom',
        name: d.name,
        before: old.freeShippingFrom,
        after: d.freeShippingFrom,
      });
    }
  }
  const choiceChanges: PriceChange[] = [];
  for (const o of draft.orderChoices) {
    const oldChoice = published.orderChoices.find((x) => x.name === o.name);
    for (const v of o.values) {
      const old = oldChoice?.values.find((x) => x.value === v.value);
      if (old && old.fee !== v.fee) {
        choiceChanges.push({
          kind: 'orderChoiceFee',
          name: o.name,
          value: v.value,
          before: old.fee,
          after: v.fee,
        });
      }
    }
  }
  const priceChanges = [
    ...productChanges,
    ...categoryChanges,
    ...deliveryChanges,
    ...freeChanges,
    ...choiceChanges,
  ];
  const nowVisible = draft.products.filter((p) => !before.has(p.id)).map(ref);
  const nowHidden = published.products.filter((p) => !after.has(p.id)).map(ref);
  const nowSoldOut = both.filter((p) => p.soldOut && !before.get(p.id)!.soldOut).map(ref);
  const noLongerSoldOut = both.filter((p) => !p.soldOut && before.get(p.id)!.soldOut).map(ref);
  return {
    firstPublish: false,
    nowVisible,
    nowHidden,
    nowSoldOut,
    noLongerSoldOut,
    priceChanges,
    accepting,
    otherChanged: unlistedDiffers(published, draft),
  };
}
