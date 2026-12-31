// DB タブと注文明細タブに書く行の組み立て（docs/to-be/design.md §2.11、§3.2 の6）。純粋関数。
import { lineTotal, choicesFeeOf } from '../../shared/pricing';
import type {
  Catalog,
  IsoDateTime,
  OrderLineRow,
  OrderRequest,
  OrderRow,
} from '../../shared/types';

export type BuildRowsInput = {
  /** validateOrder が整えた後の注文 */
  order: OrderRequest;
  catalog: Catalog;
  totals: { subtotal: number; shipping: number; total: number; grams: number };
  orderNo: string;
  receivedAt: IsoDateTime;
};

/** 初期値から変えた候補を、「・」で区切って括弧に入れる。なければ空 */
export const choicesLabel = (choices: Record<string, string>): string => {
  const values = Object.values(choices);
  return values.length === 0 ? '' : `（${values.join('・')}）`;
};

/** DB タブの「明細」の文字列。「、」で区切り、初期値から変えた候補を（中挽き・袋あり）の形で付ける */
export function summaryOf(lines: readonly OrderLineRow[]): string {
  return lines.map((l) => `${l.productName} ${l.grams}g${choicesLabel(l.choices)}`).join('、');
}

export function buildOrderRows(input: BuildRowsInput): { order: OrderRow; lines: OrderLineRow[] } {
  const { order, catalog, totals, orderNo, receivedAt } = input;
  const byId = new Map(catalog.products.map((p) => [p.id, p]));
  const lines: OrderLineRow[] = order.lines.map((l) => {
    const product = byId.get(l.productId)!;
    const choices = l.choices ?? {};
    const choicesFee = choicesFeeOf(catalog.orderChoices, choices);
    return {
      orderNo,
      receivedAt,
      name: order.name,
      productId: product.id,
      productName: product.name,
      grams: l.grams,
      price100g: product.price100g,
      lineTotal: lineTotal(product.price100g, l.grams, choicesFee),
      values: product.values,
      category: product.category,
      choices,
      choicesFee,
    };
  });
  return {
    order: {
      status: '新規',
      paymentConfirmed: false,
      orderNo,
      receivedAt,
      name: order.name,
      delivery: order.delivery,
      subtotal: totals.subtotal,
      shipping: totals.shipping,
      total: totals.total,
      grams: totals.grams,
      summary: summaryOf(lines),
      favoriteNames: order.favorites.map((id) => byId.get(id)!.name),
      favoriteIds: order.favorites,
      note: order.note,
      requestId: order.requestId,
      deviceId: order.deviceId,
    },
    lines,
  };
}
