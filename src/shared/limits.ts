// 量の選択肢と選べない理由、注文の明細の上限の判定（T3-1、#16）。
// 画面の量の選択肢と、注文時の検証で同じ判定のコードを使う。

import type { CatalogSettings } from './types';

export type Limits = CatalogSettings['limits'];

/** 選べない理由の種類。複数に当たるときは、この順で最初の1つ。文言は画面の文言（T7-4）で決める。 */
export type UnavailableReason = 'soldOut' | 'maxTypes' | 'maxTotalGrams';

export type GramsOption =
  | { grams: number; available: true }
  | { grams: number; available: false; reason: UnavailableReason };

/** 量が、最小以上で、最小から選択単位で数えた整数か。 */
export function isValidGramsStep(limits: Limits, grams: number): boolean {
  return (
    Number.isInteger(grams) &&
    grams >= limits.minGrams &&
    limits.stepGrams > 0 &&
    (grams - limits.minGrams) % limits.stepGrams === 0
  );
}

/** 追加する豆が、ほかの豆と合わせて上限に当たるかの種類。当たらなければ null。 */
function limitReason(
  limits: Limits,
  otherTypes: number,
  otherGrams: number,
  grams: number,
): 'maxTypes' | 'maxTotalGrams' | null {
  if (otherTypes + 1 > limits.maxTypes) return 'maxTypes';
  if (otherGrams + grams > limits.maxTotalGrams) return 'maxTotalGrams';
  return null;
}

/**
 * 対象の豆の量の選択肢。最小から1種類の上限まで、選択単位で並べる。
 * selection は豆の ID から今選んでいる量（選んでいない豆は含めないか 0）。
 * 対象の豆の今の量は、合計と種類数から除いて判定する。
 */
export function gramsOptions(
  limits: Limits,
  selection: Record<string, number>,
  productId: string,
  soldOut: boolean,
): GramsOption[] {
  let otherTypes = 0;
  let otherGrams = 0;
  for (const [id, g] of Object.entries(selection)) {
    if (id === productId || !(g > 0)) continue;
    otherTypes++;
    otherGrams += g;
  }
  const options: GramsOption[] = [];
  if (!(limits.stepGrams > 0)) return options;
  for (let g = limits.minGrams; g <= limits.maxGramsPerItem; g += limits.stepGrams) {
    if (soldOut) {
      options.push({ grams: g, available: false, reason: 'soldOut' });
      continue;
    }
    const reason = limitReason(limits, otherTypes, otherGrams, g);
    options.push(reason ? { grams: g, available: false, reason } : { grams: g, available: true });
  }
  return options;
}

/**
 * あと何種類、何 g まで選べるか。selection は豆の ID から今選んでいる量。
 * もう1種類も足せないとき（種類数が上限か、残りの量が1種類の最小に満たない）は、どちらも 0。
 */
export function remainingAllowance(
  limits: Limits,
  selection: Record<string, number>,
): { types: number; grams: number } {
  const chosen = Object.values(selection).filter((g) => g > 0);
  const types = limits.maxTypes - chosen.length;
  const grams = limits.maxTotalGrams - chosen.reduce((sum, g) => sum + g, 0);
  if (types <= 0 || grams < limits.minGrams) return { types: 0, grams: 0 };
  return { types, grams };
}

export type OrderLimitReason = 'maxTypes' | 'maxGramsPerItem' | 'maxTotalGrams';

/** 注文の明細の上限の判定。種類数、1種類の量、合計の順で最初に当たったものを返す。当たらなければ null。 */
export function checkOrderLimits(
  limits: Limits,
  lines: { grams: number }[],
): OrderLimitReason | null {
  if (lines.length > limits.maxTypes) return 'maxTypes';
  if (lines.some((l) => l.grams > limits.maxGramsPerItem)) return 'maxGramsPerItem';
  if (lines.reduce((sum, l) => sum + l.grams, 0) > limits.maxTotalGrams) return 'maxTotalGrams';
  return null;
}
