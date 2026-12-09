// 金額の計算（T3-1、#16）。画面とサーバーで同じ関数を使う。

export type PricedLine = { price100g: number; grams: number };

export type Totals = {
  /** 豆代。明細の金額の和。 */
  subtotal: number;
  shipping: number;
  total: number;
  /** 合計の量（g）。 */
  grams: number;
};

/** 明細の金額。100g価格 × 量 ÷ 100 を、明細ごとに四捨五入した整数の円。 */
export function lineAmount(price100g: number, grams: number): number {
  return Math.round((price100g * grams) / 100);
}

/** 合計。豆代は明細の金額の和。 */
export function calcTotals(lines: PricedLine[], shipping: number): Totals {
  let subtotal = 0;
  let grams = 0;
  for (const l of lines) {
    subtotal += lineAmount(l.price100g, l.grams);
    grams += l.grams;
  }
  return { subtotal, shipping, total: subtotal + shipping, grams };
}

/** 送料込みの 100g あたり。送料が 0、または合計 g が 0 のときは null。 */
export function perHundredGramsWithShipping(totals: Totals): number | null {
  if (totals.shipping <= 0 || totals.grams <= 0) return null;
  return Math.round((totals.subtotal + totals.shipping) / (totals.grams / 100));
}
