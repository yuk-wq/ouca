// 画面とサーバーが同じ結果を出す（Issue #16）。量の選択肢（画面）と注文時の検証（サーバー）を、同じ上限で比べる。
import { describe, expect, it } from 'vitest';
import { A, B, C, D, makeCatalog, makeOrder } from '../../test/helpers/order-fixtures';
import { gramsOptions, type Limits } from './limits';
import { validateOrder } from './order-validation';

const IDS = [A, B, C, D];

// 小さな上限の範囲で、選択の組み合わせ（各豆: 未選択、または量）を列挙する
function* selections(amounts: number[]): Generator<Record<string, number>> {
  const choices = [0, ...amounts];
  const total = choices.length ** IDS.length;
  for (let n = 0; n < total; n++) {
    const sel: Record<string, number> = {};
    let rest = n;
    for (const id of IDS) {
      const g = choices[rest % choices.length] ?? 0;
      rest = Math.floor(rest / choices.length);
      if (g > 0) sel[id] = g;
    }
    yield sel;
  }
}

const limitSets: Limits[] = [
  { maxTypes: 2, maxTotalGrams: 300, minGrams: 100, maxGramsPerItem: 200, stepGrams: 50 },
  { maxTypes: 3, maxTotalGrams: 250, minGrams: 50, maxGramsPerItem: 150, stepGrams: 50 },
  { maxTypes: 3, maxTotalGrams: 450, minGrams: 120, maxGramsPerItem: 270, stepGrams: 50 },
  { maxTypes: 1, maxTotalGrams: 200, minGrams: 100, maxGramsPerItem: 200, stepGrams: 100 },
];

function orderOf(sel: Record<string, number>) {
  return makeOrder({
    lines: Object.entries(sel).map(([productId, grams]) => ({ productId, grams })),
  });
}

describe.each(limitSets)('画面の選択肢とサーバーの検証の一致（上限 %j）', (limits) => {
  const catalog = makeCatalog();
  catalog.settings.limits = limits;
  const amounts: number[] = [];
  for (let g = limits.minGrams; g <= limits.maxGramsPerItem; g += limits.stepGrams) amounts.push(g);

  it('シナリオ: 画面とサーバーが同じ結果を出す: 選べる量を足した注文は検証を通り、選べない量を足した注文は LIMIT になる', () => {
    let checkedOk = 0;
    let checkedNg = 0;
    for (const sel of selections(amounts)) {
      // いまの選択がすでに上限を満たしているときだけを出発点にする（画面はそういう選択しか作れない）
      if (validateOrder(orderOf(sel), catalog).ok === false && Object.keys(sel).length > 0)
        continue;
      for (const id of IDS) {
        const opts = gramsOptions(limits, sel, id, false);
        for (const o of opts) {
          const next = { ...sel, [id]: o.grams };
          const r = validateOrder(orderOf(next), catalog);
          if (o.available) {
            expect(r.ok, `${JSON.stringify(next)} は通るはず`).toBe(true);
            checkedOk++;
          } else {
            expect(r.ok, `${JSON.stringify(next)} は通らないはず`).toBe(false);
            if (!r.ok) expect(r.code).toBe('LIMIT');
            checkedNg++;
          }
        }
      }
    }
    expect(checkedOk).toBeGreaterThan(0);
    expect(checkedNg).toBeGreaterThan(0);
  });

  it('選べない理由が種類数の上限なら、検証の文言も種類数の上限、合計の上限なら合計の上限', () => {
    for (const sel of selections(amounts)) {
      if (Object.keys(sel).length > 0 && !validateOrder(orderOf(sel), catalog).ok) continue;
      for (const id of IDS) {
        for (const o of gramsOptions(limits, sel, id, false)) {
          if (o.available) continue;
          const r = validateOrder(orderOf({ ...sel, [id]: o.grams }), catalog);
          if (r.ok) continue;
          expect(r.message).toContain(o.reason === 'maxTypes' ? '種類までです' : '合計は');
        }
      }
    }
  });
});

describe('売り切れの豆は、画面で選べず、サーバーで SOLD_OUT になる', () => {
  it('同じ豆を売り切れにすると、選択肢は選べず、注文は SOLD_OUT', () => {
    const catalog = makeCatalog();
    catalog.products[0]!.soldOut = true;
    const opts = gramsOptions(catalog.settings.limits, {}, A, true);
    expect(opts.every((o) => !o.available && o.reason === 'soldOut')).toBe(true);
    expect(
      validateOrder(makeOrder({ lines: [{ productId: A, grams: 100 }] }), catalog),
    ).toMatchObject({
      code: 'SOLD_OUT',
      productIds: [A],
    });
  });
});
