// 注文と金額のテスト用の小さな Catalog と注文（ダミーデータ）。validation.md §4.4 の前提と同じ。
import type { Catalog, CatalogProduct, OrderRequest } from '../../src/shared/types';

export const A = 'b7k2m9q4x';
export const B = 'b3n8x1c5d';
export const C = 'b5h1w6t2e';
export const D = 'b8j4v3r9q';
export const S = 'b9a2z7k1p';
export const T = 'b2c6y8u4i';

export const LIMITS = {
  maxTypes: 3,
  maxTotalGrams: 450,
  minGrams: 100,
  maxGramsPerItem: 300,
  stepGrams: 50,
};

function product(id: string, soldOut: boolean, price100g = 500): CatalogProduct {
  return {
    id,
    category: 'テスト',
    name: `豆${id}`,
    icon: null,
    isNew: false,
    soldOut,
    description: '',
    price100g,
    values: {},
  };
}

export function makeCatalog(overrides: Partial<Catalog['settings']> = {}): Catalog {
  return {
    schemaVersion: 1,
    version: 'v-test',
    publishedAt: '2026-12-09T09:00:00+09:00',
    settings: {
      accepting: true,
      closedMessage: '',
      notice: '',
      guide: '',
      limits: { ...LIMITS },
      gramsPerCup: 10,
      favoritesEnabled: true,
      ...overrides,
    },
    texts: {},
    categories: [],
    deliveries: [
      { id: 'd00000001', name: '手渡し', fee: 0, freeShippingFrom: null, description: '' },
      { id: 'd00000002', name: '郵送', fee: 300, freeShippingFrom: null, description: '' },
    ],
    orderChoices: [],
    addedIcons: {},
    items: [],
    filters: [],
    sorts: [],
    products: [
      product(A, false, 500),
      product(B, false, 600),
      product(C, false, 650),
      product(D, false, 555),
      product(S, true),
      product(T, true),
    ],
  };
}

/** 注文時の選択肢（validation.md §4.4）。挽き方（豆のまま 0、中挽き 50）、袋（袋なし 0、袋あり 30）。先頭が初期値。 */
export const ORDER_CHOICES: Catalog['orderChoices'] = [
  {
    name: '挽き方',
    values: [
      { id: 'o00000001', value: '豆のまま', fee: 0 },
      { id: 'o00000002', value: '中挽き', fee: 50 },
    ],
  },
  {
    name: '袋',
    values: [
      { id: 'o00000003', value: '袋なし', fee: 0 },
      { id: 'o00000004', value: '袋あり', fee: 30 },
    ],
  },
];

/** 注文時の選択肢を持つメニュー。郵送の送料無料になる豆代は freeShippingFrom で指定する（既定は条件なし）。 */
export function makeChoicesCatalog(freeShippingFrom: number | null = null): Catalog {
  const c = makeCatalog();
  return {
    ...c,
    orderChoices: ORDER_CHOICES.map((o) => ({ ...o, values: o.values.map((v) => ({ ...v })) })),
    deliveries: c.deliveries.map((d) => (d.name === '郵送' ? { ...d, freeShippingFrom } : d)),
  };
}

export const UUID = '123e4567-e89b-42d3-a456-426614174000';

export function makeOrder(overrides: Partial<OrderRequest> = {}): OrderRequest {
  return {
    requestId: UUID,
    systemVersion: '0.0.0',
    catalogVersion: 'v-test',
    name: 'テスト太郎',
    delivery: '手渡し',
    note: '',
    lines: [{ productId: A, grams: 100 }],
    favorites: [],
    deviceId: UUID,
    ...overrides,
  };
}

export function lines(...pairs: [string, number][]): OrderRequest['lines'] {
  return pairs.map(([productId, grams]) => ({ productId, grams }));
}
