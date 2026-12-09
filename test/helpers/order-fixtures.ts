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
    emoji: '',
    isNew: false,
    soldOut,
    tags: '',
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
      { name: '手渡し', fee: 0, description: '' },
      { name: '郵送', fee: 300, description: '' },
    ],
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
