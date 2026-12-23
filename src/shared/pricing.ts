// 金額の計算（T3-1、#16。T3-5、#110 で選択肢の料金と送料無料になる豆代を足した）。画面とサーバーで同じ関数を使う。
import type { Catalog, CatalogDelivery } from './types';

export type PricedLine = {
  price100g: number;
  grams: number;
  /** 明細の選択肢の料金。省略は 0。 */
  choicesFee?: number;
};

export type Totals = {
  /** 豆代。明細の小計の和。 */
  subtotal: number;
  shipping: number;
  total: number;
  /** 合計の量（g）。 */
  grams: number;
};

/** 明細の小計。100g価格 × 量 ÷ 100 を、明細ごとに四捨五入した整数の円に、その明細の選択肢の料金を足す。 */
export function lineTotal(price100g: number, grams: number, choicesFee = 0): number {
  return Math.round((price100g * grams) / 100) + choicesFee;
}

/**
 * 明細の選択肢の料金。選択肢の名前ごとに、使った候補（choices にある候補、なければ先頭の初期値）の料金を足す。
 * メニューにない名前や候補は判定しない（判定は注文時の検証）。
 */
export function choicesFeeOf(
  orderChoices: Catalog['orderChoices'],
  choices: Record<string, string> | undefined,
): number {
  let sum = 0;
  for (const o of orderChoices) {
    const picked =
      choices !== undefined && Object.prototype.hasOwnProperty.call(choices, o.name)
        ? o.values.find((v) => v.value === choices[o.name])
        : undefined;
    sum += (picked ?? o.values[0])?.fee ?? 0;
  }
  return sum;
}

/** 送料。送料無料になる豆代が null でなく、豆代がその値以上なら 0（0 なら常に 0）。それ以外は受け取り方法の料金。 */
export function shippingFor(
  delivery: Pick<CatalogDelivery, 'fee' | 'freeShippingFrom'>,
  subtotal: number,
): number {
  const from = delivery.freeShippingFrom;
  return from !== null && subtotal >= from ? 0 : delivery.fee;
}

/** 合計。豆代は明細の小計の和。 */
export function calcTotals(lines: PricedLine[], shipping: number): Totals {
  let subtotal = 0;
  let grams = 0;
  for (const l of lines) {
    subtotal += lineTotal(l.price100g, l.grams, l.choicesFee);
    grams += l.grams;
  }
  return { subtotal, shipping, total: subtotal + shipping, grams };
}

/** 送料込みの 100g あたり。送料が 0、または合計 g が 0 のときは null。 */
export function perHundredGramsWithShipping(totals: Totals): number | null {
  if (totals.shipping <= 0 || totals.grams <= 0) return null;
  return Math.round((totals.subtotal + totals.shipping) / (totals.grams / 100));
}

/**
 * あと何円で送料無料になるか。送料無料になる豆代が 1円以上で、料金が 1円以上で、
 * 豆代が足りないときだけ返す。それ以外は null（app-screens.md §4）。
 */
export function freeShippingRemaining(
  delivery: Pick<CatalogDelivery, 'fee' | 'freeShippingFrom'>,
  subtotal: number,
): number | null {
  const from = delivery.freeShippingFrom;
  if (from === null || from < 1 || delivery.fee < 1 || subtotal >= from) return null;
  return from - subtotal;
}
