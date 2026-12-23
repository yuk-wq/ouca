// 合計バーと注文の明細の内容（T5-2、#34。app-screens.md §4、§5）。
// DOM を使わない純粋関数だけにする。金額と上限の計算は src/shared/ の関数で行う。
import { remainingAllowance } from '../../shared/limits';
import {
  calcTotals,
  choicesFeeOf,
  freeShippingRemaining,
  lineTotal,
  perHundredGramsWithShipping,
  shippingFor,
  type Totals,
} from '../../shared/pricing';
import type { Catalog, CatalogProduct } from '../../shared/types';
import { gramsById, selectedChoices, type Selection } from './selection';

export type SummaryLine = {
  product: CatalogProduct;
  grams: number;
  choices: { name: string; value: string; fee: number }[];
  total: number;
};

export type OrderSummary = {
  lines: SummaryLine[];
  totals: Totals;
  perHundredGrams: number | null;
  freeShippingRemaining: number | null;
  allowance: { types: number; grams: number };
};

/** 選んだ豆の明細と合計。豆を1つも選んでいないときと、受け取り方法が見つからないときの送料は 0。 */
export function summarizeOrder(
  catalog: Catalog,
  selection: Selection,
  deliveryName: string,
): OrderSummary {
  const lines: SummaryLine[] = [];
  const priced = [];
  for (const [id, { grams, choices }] of Object.entries(selection)) {
    const product = catalog.products.find((p) => p.id === id);
    if (!product) continue;
    const choicesFee = choicesFeeOf(catalog.orderChoices, choices);
    priced.push({ price100g: product.price100g, grams, choicesFee });
    lines.push({
      product,
      grams,
      choices: selectedChoices(catalog.orderChoices, choices),
      total: lineTotal(product.price100g, grams, choicesFee),
    });
  }
  const delivery = catalog.deliveries.find((d) => d.name === deliveryName);
  // 送料無料の判定には、選択肢の料金を含めた豆代を使う
  const shipping =
    delivery && lines.length > 0 ? shippingFor(delivery, calcTotals(priced, 0).subtotal) : 0;
  const totals = calcTotals(priced, shipping);
  return {
    lines,
    totals,
    perHundredGrams: perHundredGramsWithShipping(totals),
    freeShippingRemaining: delivery ? freeShippingRemaining(delivery, totals.subtotal) : null,
    allowance: remainingAllowance(catalog.settings.limits, gramsById(selection)),
  };
}
