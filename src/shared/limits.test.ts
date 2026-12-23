import { describe, expect, it } from 'vitest';
import { gramsOptions, remainingAllowance, type GramsOption, type Limits } from './limits';

// Issue #16 の例の上限
const L: Limits = {
  maxTypes: 3,
  maxTotalGrams: 450,
  minGrams: 100,
  maxGramsPerItem: 300,
  stepGrams: 50,
};

const availableGrams = (opts: GramsOption[]) => opts.filter((o) => o.available).map((o) => o.grams);
const unavailable = (opts: GramsOption[]) =>
  opts
    .filter((o) => !o.available)
    .map((o) => [o.grams, o.available === false ? o.reason : ''] as const);

describe('量の選択肢', () => {
  it('シナリオ: 何も選んでいないとき、量は最小から上限まで刻みで選べる: 何も選んでいないとき、最小から1種類の上限まで刻みで選べる', () => {
    const opts = gramsOptions(L, {}, 'a', false);
    expect(opts.map((o) => o.grams)).toEqual([100, 150, 200, 250, 300]);
    expect(availableGrams(opts)).toEqual([100, 150, 200, 250, 300]);
  });

  it('シナリオ: 1種類の上限ちょうどは選べ、超える量は選択肢にない: 1種類の上限ちょうどは選べ、超える量（350g）は選択肢にない', () => {
    const opts = gramsOptions(L, {}, 'a', false);
    expect(availableGrams(opts)).toContain(300);
    expect(opts.map((o) => o.grams)).not.toContain(350);
  });

  it('シナリオ: 合計の上限に収まらない量は、選べず、理由が出る: 合計の上限に収まらない量は選べず、理由は合計の上限', () => {
    const opts = gramsOptions(L, { a: 300 }, 'b', false);
    expect(availableGrams(opts)).toEqual([100, 150]);
    expect(unavailable(opts)).toEqual([
      [200, 'maxTotalGrams'],
      [250, 'maxTotalGrams'],
      [300, 'maxTotalGrams'],
    ]);
  });

  it('合計の上限に収まる最大の量（残り150g）は選べ、1刻み超える量は選べない', () => {
    const opts = gramsOptions(L, { a: 300 }, 'b', false);
    expect(availableGrams(opts)).toContain(150);
    expect(unavailable(opts).map(([g]) => g)).toContain(200);
  });

  it('シナリオ: 合計がちょうど上限のとき、ほかの豆の追加はできない: 合計がちょうど上限のとき、ほかの豆はどの量も選べず、理由は合計の上限', () => {
    const opts = gramsOptions(L, { a: 300, b: 150 }, 'c', false);
    expect(availableGrams(opts)).toEqual([]);
    expect(new Set(unavailable(opts).map(([, r]) => r))).toEqual(new Set(['maxTotalGrams']));
  });

  it('シナリオ: 種類数の上限に達すると、選んでいない豆は選べない: 種類数の上限に達すると、選んでいない豆はどの量も選べず、理由は種類数の上限', () => {
    const opts = gramsOptions(L, { a: 100, b: 100, c: 100 }, 'd', false);
    expect(availableGrams(opts)).toEqual([]);
    expect(new Set(unavailable(opts).map(([, r]) => r))).toEqual(new Set(['maxTypes']));
  });

  it('種類数の上限ちょうど手前（2種類）なら、3種類目は選べる', () => {
    const opts = gramsOptions(L, { a: 100, b: 100 }, 'c', false);
    expect(availableGrams(opts)).toEqual([100, 150, 200, 250]);
  });

  it('シナリオ: 種類数と合計の両方の上限に当たるときは、理由は種類数の上限である: 種類数と合計の両方の上限に当たるときの理由は、種類数の上限', () => {
    const opts = gramsOptions(L, { a: 200, b: 150, c: 100 }, 'd', false);
    expect(availableGrams(opts)).toEqual([]);
    expect(new Set(unavailable(opts).map(([, r]) => r))).toEqual(new Set(['maxTypes']));
  });

  it('シナリオ: 選んでいる豆の量は、その豆の今の量を除いて判定して変えられる: 選んでいる豆の量は、その豆の今の量を除いて判定する（A 300g、B 100g の合計 400g）', () => {
    const sel = { a: 300, b: 100 };
    expect(availableGrams(gramsOptions(L, sel, 'a', false))).toEqual([100, 150, 200, 250, 300]);
    expect(availableGrams(gramsOptions(L, sel, 'b', false))).toEqual([100, 150]);
  });

  it('種類数の上限に達していても、選んでいる豆自身の量は変えられる', () => {
    const opts = gramsOptions(L, { a: 100, b: 100, c: 100 }, 'a', false);
    expect(availableGrams(opts)).toEqual([100, 150, 200, 250]);
  });

  it('シナリオ: 売り切れの豆は選べず、理由は上限より先に売り切れになる: 売り切れの豆はどの量も選べず、理由は上限より先に売り切れ', () => {
    const opts = gramsOptions(L, { b: 100, c: 100, d: 100 }, 'a', true);
    expect(availableGrams(opts)).toEqual([]);
    expect(new Set(unavailable(opts).map(([, r]) => r))).toEqual(new Set(['soldOut']));
  });

  it('量が0の豆は、選んでいない豆として数える', () => {
    const opts = gramsOptions(L, { a: 100, b: 100, c: 0 }, 'd', false);
    expect(availableGrams(opts)).toEqual([100, 150, 200, 250]);
  });
});

describe('量の選択肢は、上限の値を変えても同じ関数で計算できる', () => {
  const L2: Limits = {
    maxTypes: 2,
    maxTotalGrams: 700,
    minGrams: 200,
    maxGramsPerItem: 500,
    stepGrams: 100,
  };

  it('最小200g、刻み100g、1種類の上限500g', () => {
    expect(gramsOptions(L2, {}, 'a', false).map((o) => o.grams)).toEqual([200, 300, 400, 500]);
  });

  it('別の合計の上限（700g）と種類数の上限（2種類）で判定する', () => {
    expect(availableGrams(gramsOptions(L2, { a: 500 }, 'b', false))).toEqual([200]);
    expect(availableGrams(gramsOptions(L2, { a: 200, b: 200 }, 'c', false))).toEqual([]);
    expect(unavailable(gramsOptions(L2, { a: 200, b: 200 }, 'c', false))[0]).toEqual([
      200,
      'maxTypes',
    ]);
  });

  it('最小が刻みの倍数でなくても、最小から刻みで並べる（最小 120g、刻み 50g）', () => {
    const L3: Limits = {
      maxTypes: 3,
      maxTotalGrams: 450,
      minGrams: 120,
      maxGramsPerItem: 270,
      stepGrams: 50,
    };
    expect(gramsOptions(L3, {}, 'a', false).map((o) => o.grams)).toEqual([120, 170, 220, 270]);
  });
});

// #34
describe('あと何種類、何gまで選べるか', () => {
  it('何も選んでいなければ、上限そのもの', () => {
    expect(remainingAllowance(L, {})).toEqual({ types: 3, grams: 450 });
  });

  it('選んだ分を引く（量が 0 の豆は数えない）', () => {
    expect(remainingAllowance(L, { a: 200, b: 0 })).toEqual({ types: 2, grams: 250 });
  });

  it('残りの量が最小の量ちょうどなら、まだ足せる', () => {
    expect(remainingAllowance(L, { a: 300, b: 50 })).toEqual({ types: 1, grams: 100 });
  });

  it('残りの量が最小の量に満たなければ、0 と 0', () => {
    expect(remainingAllowance(L, { a: 300, b: 100 })).toEqual({ types: 0, grams: 0 });
  });

  it('種類数が上限なら、量が残っていても 0 と 0', () => {
    expect(remainingAllowance(L, { a: 100, b: 100, c: 100 })).toEqual({ types: 0, grams: 0 });
  });
});
