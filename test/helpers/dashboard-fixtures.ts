// ダッシュボードの集計のテストの入力（T3-4。#19）。ダミーデータだけを使う。
import type {
  CustomerRow,
  ItemValue,
  OrderLineRow,
  OrderRow,
  ProductRow,
} from '../../src/shared/types';

/** 日本時間の日付（YYYY-MM-DD）の午前10時。 */
export const at = (date: string, time = '10:00:00'): string => `${date}T${time}+09:00`;

export function order(orderNo: string, name: string, over: Partial<OrderRow> = {}): OrderRow {
  return {
    status: '新規',
    orderNo,
    receivedAt: at('2026-12-14'),
    name,
    delivery: '手渡し',
    subtotal: 0,
    shipping: 0,
    total: 0,
    grams: 0,
    summary: '',
    favoriteNames: [],
    favoriteIds: [],
    note: '',
    requestId: `req-${orderNo}`,
    deviceId: '',
    ...over,
  };
}

/** 注文明細。名前と受付日時は注文と同じにするため、注文を渡す。 */
export function line(
  o: OrderRow,
  productId: string,
  grams: number,
  over: Partial<OrderLineRow> = {},
): OrderLineRow {
  return {
    orderNo: o.orderNo,
    receivedAt: o.receivedAt,
    name: o.name,
    productId,
    productName: `名前-${productId}`,
    grams,
    price100g: 500,
    lineTotal: (500 * grams) / 100,
    values: {},
    category: '',
    choices: {},
    choicesFee: 0,
    ...over,
  };
}

export function customer(orderName: string, over: Partial<CustomerRow> = {}): CustomerRow {
  return {
    orderName,
    mergedName: orderName,
    confirmed: false,
    reason: '',
    firstOrderedAt: at('2026-11-01'),
    orderCount: 0,
    ...over,
  };
}

export function product(id: string, name: string, over: Partial<ProductRow> = {}): ProductRow {
  return {
    id,
    visible: true,
    discontinued: false,
    soldOut: false,
    isNew: false,
    category: '',
    name,
    icon: '',
    emoji: '',
    tags: '',
    description: '',
    price100g: null,
    values: {} as Record<string, ItemValue>,
    revision: 1,
    ...over,
  };
}
