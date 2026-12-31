import { describe, expect, it } from 'vitest';
import type { Catalog } from './types';
import {
  calcTotals,
  choicesFeeOf,
  freeShippingRemaining,
  lineTotal,
  perHundredGramsWithShipping,
  shippingFor,
} from './pricing';

describe('金額の計算', () => {
  it('シナリオ: 豆代は、100g価格と量から計算する: 豆代は、100g価格と量から計算する（500円を100g、600円を200g で 1,700円）', () => {
    const t = calcTotals(
      [
        { price100g: 500, grams: 100 },
        { price100g: 600, grams: 200 },
      ],
      0,
    );
    expect(t.subtotal).toBe(1700);
    expect(t.grams).toBe(300);
  });

  it('シナリオ: 注文明細の小計は、明細ごとに円未満を四捨五入する: 明細の小計は、明細ごとに円未満を四捨五入する（555円を150gは 832.5 で 833円）', () => {
    expect(lineTotal(555, 150)).toBe(833);
    const t = calcTotals(
      [
        { price100g: 555, grams: 150 },
        { price100g: 555, grams: 150 },
      ],
      0,
    );
    expect(t.subtotal).toBe(1666);
  });

  it('端数のない明細の小計は、そのまま整数で返す', () => {
    expect(lineTotal(500, 100)).toBe(500);
    expect(lineTotal(500, 50)).toBe(250);
  });

  it('シナリオ: 送料のない受け取り方法の合計は、豆代と同じ: 送料のない受け取り方法の合計は、豆代と同じ', () => {
    const t = calcTotals([{ price100g: 500, grams: 340 }], 0);
    expect(t.total).toBe(t.subtotal);
    expect(t.shipping).toBe(0);
  });

  it('シナリオ: 送料のある受け取り方法の合計は、豆代に送料を足す: 送料のある受け取り方法の合計は、豆代に送料を足す（1,700円 + 300円 = 2,000円）', () => {
    const t = calcTotals(
      [
        { price100g: 500, grams: 100 },
        { price100g: 600, grams: 200 },
      ],
      300,
    );
    expect(t.shipping).toBe(300);
    expect(t.total).toBe(2000);
  });

  it('明細が0件のとき、豆代、合計の量は0', () => {
    expect(calcTotals([], 300)).toEqual({ subtotal: 0, shipping: 300, total: 300, grams: 0 });
  });
});

describe('送料込みの 100g あたり', () => {
  it('シナリオ: 送料込みの 100g あたりの金額を出す: (豆代 + 送料) ÷ (合計g ÷ 100)。1,500円 + 300円 を 300g で 600円', () => {
    expect(
      perHundredGramsWithShipping({ subtotal: 1500, shipping: 300, total: 1800, grams: 300 }),
    ).toBe(600);
  });

  it('シナリオ: 送料込みの 100g あたりは、端数を四捨五入して整数で出す: 端数を四捨五入して整数で出す（2,350 ÷ 3.5 = 671.4 で 671円）', () => {
    const t = calcTotals(
      [
        { price100g: 500, grams: 100 },
        { price100g: 600, grams: 150 },
        { price100g: 650, grams: 100 },
      ],
      300,
    );
    expect(t.subtotal).toBe(2050);
    expect(t.grams).toBe(350);
    expect(perHundredGramsWithShipping(t)).toBe(671);
  });

  it('切り上がる例（1,700円 + 300円 を 300g で 667円）', () => {
    expect(
      perHundredGramsWithShipping({ subtotal: 1700, shipping: 300, total: 2000, grams: 300 }),
    ).toBe(667);
  });

  it('シナリオ: 送料がかからないとき、送料込みの 100g あたりは出さない: 送料がかからないときは null', () => {
    expect(
      perHundredGramsWithShipping({ subtotal: 1500, shipping: 0, total: 1500, grams: 300 }),
    ).toBeNull();
  });

  it('シナリオ: 何も選んでいない（0g）とき、送料込みの 100g あたりは出さない: 何も選んでいない（0g）ときは null', () => {
    expect(
      perHundredGramsWithShipping({ subtotal: 0, shipping: 300, total: 300, grams: 0 }),
    ).toBeNull();
  });
});

// 注文時の選択肢の料金と、送料無料になる豆代（T3-5、#110。validation.md §4.6）。
// メニューは、挽き方（豆のまま 0、中挽き 50）と、袋（袋なし 0、袋あり 30）。先頭が初期値。
const MENU: Catalog['orderChoices'] = [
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
const POST = { fee: 300, freeShippingFrom: 3000 as number | null };

describe('シナリオ: 明細の小計に、選んだ候補の料金が足される', () => {
  it('STANDARD（100gあたり 500円）の 200g に 中挽き（料金 50円）で 1050円（豆の代金 1000円 + 料金 50円）', () => {
    expect(lineTotal(500, 200, 50)).toBe(1050);
    expect(lineTotal(500, 200, choicesFeeOf(MENU, { 挽き方: '中挽き' }))).toBe(1050);
  });

  it('選択肢の料金は、豆の代金を四捨五入した後に足す（155円の 50g は 77.5 を 78 にして、50円を足して 128円）', () => {
    expect(lineTotal(155, 50, 50)).toBe(128);
  });

  it('料金を省いたときは 0 として、今までと同じ結果になる', () => {
    expect(lineTotal(500, 100)).toBe(500);
    expect(lineTotal(555, 150)).toBe(833);
    expect(lineTotal(500, 100, 0)).toBe(lineTotal(500, 100));
  });

  it('calcTotals の豆代は、明細ごとの選択肢の料金を含む小計の和', () => {
    const t = calcTotals(
      [
        { price100g: 500, grams: 200, choicesFee: 50 },
        { price100g: 500, grams: 100 },
      ],
      0,
    );
    expect(t.subtotal).toBe(1550);
    expect(t.grams).toBe(300);
    expect(t.total).toBe(1550);
  });

  it('合計を先に丸めず、明細ごとに丸める（155円の 50g の2明細、どちらも料金 0 で豆代 156円）', () => {
    const t = calcTotals(
      [
        { price100g: 155, grams: 50, choicesFee: 0 },
        { price100g: 155, grams: 50, choicesFee: 0 },
      ],
      0,
    );
    expect(t.subtotal).toBe(156);
  });

  it('選択肢の料金はグラムを増やさない（合計の量は変わらない）', () => {
    expect(calcTotals([{ price100g: 500, grams: 150, choicesFee: 80 }], 0).grams).toBe(150);
  });
});

describe('シナリオ: 料金が空の候補は無料になる', () => {
  it('STANDARD の 200g に 豆のまま（料金は空で、メニューでは 0）で 1000円', () => {
    expect(lineTotal(500, 200, choicesFeeOf(MENU, { 挽き方: '豆のまま' }))).toBe(1000);
  });
});

describe('choicesFeeOf: 明細の選択肢の料金（validation.md §4.6 の表）', () => {
  it.each([
    ['選んでいない（初期値）', {}, 0],
    ['挽き方 中挽き', { 挽き方: '中挽き' }, 50],
    ['挽き方 中挽き と 袋 袋あり', { 挽き方: '中挽き', 袋: '袋あり' }, 80],
    ['挽き方 豆のまま（初期値と同じ）', { 挽き方: '豆のまま' }, 0],
    ['袋 袋あり だけ', { 袋: '袋あり' }, 30],
  ])('%s の料金は %i円', (_name, choices, expected) => {
    expect(choicesFeeOf(MENU, choices)).toBe(expected);
  });

  it('省いたとき（undefined）は、選んでいないのと同じ', () => {
    expect(choicesFeeOf(MENU, undefined)).toBe(0);
  });

  it('初期値の候補に料金があれば、選んでいなくても入る（挽き方の豆のまま 20円、中挽き 70円）', () => {
    const menu: Catalog['orderChoices'] = [
      {
        name: '挽き方',
        values: [
          { id: 'o00000005', value: '豆のまま', fee: 20 },
          { id: 'o00000006', value: '中挽き', fee: 70 },
        ],
      },
    ];
    expect(choicesFeeOf(menu, {})).toBe(20);
    expect(choicesFeeOf(menu, { 挽き方: '中挽き' })).toBe(70);
  });

  it('メニューに注文時の選択肢がなければ 0', () => {
    expect(choicesFeeOf([], {})).toBe(0);
  });

  it('選択肢の名前ごとに、使った候補の料金を1回ずつ足す（2つの名前の初期値の料金を合わせる）', () => {
    const menu: Catalog['orderChoices'] = [
      { name: 'A', values: [{ id: 'o00000007', value: 'a1', fee: 10 }] },
      { name: 'B', values: [{ id: 'o00000008', value: 'b1', fee: 5 }] },
    ];
    expect(choicesFeeOf(menu, {})).toBe(15);
  });
});

describe('シナリオアウトライン: 送料無料になる豆代を境に送料が変わる', () => {
  it.each([
    [2999, 300],
    [3000, 0],
  ])(
    '郵送（料金 300円、送料無料になる豆代 3000円）で 豆代 %i円のとき、送料は %i円',
    (subtotal, fee) => {
      expect(shippingFor(POST, subtotal)).toBe(fee);
    },
  );

  it('境を超えても 0（3001円）。豆代が 0 でも条件を満たさない限りは料金のまま', () => {
    expect(shippingFor(POST, 3001)).toBe(0);
    expect(shippingFor(POST, 0)).toBe(300);
  });
});

describe('シナリオ: 送料無料になる豆代が 0 なら、常に送料は 0 になる', () => {
  it('郵送で 豆代 0円と 豆代 10000円は、どちらも送料 0円', () => {
    const free = { fee: 300, freeShippingFrom: 0 };
    expect(shippingFor(free, 0)).toBe(0);
    expect(shippingFor(free, 10000)).toBe(0);
  });
});

describe('シナリオ: 送料無料になる豆代が空なら、豆代によらず送料がかかる', () => {
  it('郵送（送料無料になる豆代が空）で 豆代 10000円は、送料 300円', () => {
    const none = { fee: 300, freeShippingFrom: null };
    expect(shippingFor(none, 10000)).toBe(300);
    expect(shippingFor(none, 0)).toBe(300);
  });
});

describe('shippingFor: 料金が 0 の受け取り方法', () => {
  it('手渡し（料金 0円）は、送料無料になる豆代が何でも、送料は 0円', () => {
    expect(shippingFor({ fee: 0, freeShippingFrom: null }, 100)).toBe(0);
    expect(shippingFor({ fee: 0, freeShippingFrom: 3000 }, 100)).toBe(0);
    expect(shippingFor({ fee: 0, freeShippingFrom: 3000 }, 5000)).toBe(0);
  });
});

describe('シナリオ: 送料無料の判定には、選択肢の料金を含めた豆代を使う', () => {
  const line = { price100g: 2950, grams: 100 };

  it('豆の代金 2950円の明細で 中挽き（料金 50円）を選ぶと、豆代は 3000円で、送料は 0円', () => {
    const fee = choicesFeeOf(MENU, { 挽き方: '中挽き' });
    const { subtotal } = calcTotals([{ ...line, choicesFee: fee }], 0);
    expect(subtotal).toBe(3000);
    expect(shippingFor(POST, subtotal)).toBe(0);
  });

  it('同じ明細で、選択肢が初期値のまま（料金 0円）なら、豆代は 2950円で、送料は 300円', () => {
    const fee = choicesFeeOf(MENU, {});
    const { subtotal } = calcTotals([{ ...line, choicesFee: fee }], 0);
    expect(subtotal).toBe(2950);
    expect(shippingFor(POST, subtotal)).toBe(300);
  });

  it('送料を決めた後の合計は、豆代 + 送料', () => {
    const { subtotal } = calcTotals([{ ...line, choicesFee: 0 }], 0);
    const t = calcTotals([{ ...line, choicesFee: 0 }], shippingFor(POST, subtotal));
    expect(t).toMatchObject({ subtotal: 2950, shipping: 300, total: 3250 });
  });
});

// #34
describe('あと何円で送料無料になるか', () => {
  const d = (fee: number, freeShippingFrom: number | null) => ({ fee, freeShippingFrom });

  it('シナリオ: 合計バーに送料無料までの残りの金額が出る: 3000円まで、2500円ならあと500円、3000円以上は出さない', () => {
    expect(freeShippingRemaining(d(300, 3000), 2500)).toBe(500);
    expect(freeShippingRemaining(d(300, 3000), 3000)).toBeNull();
    expect(freeShippingRemaining(d(300, 3000), 3001)).toBeNull();
  });

  it('1円不足なら 1 を返す', () => {
    expect(freeShippingRemaining(d(300, 3000), 2999)).toBe(1);
  });

  it('シナリオ: 送料無料になる豆代が 0 なら、あと何円は出さない: 0 と null は出さない', () => {
    expect(freeShippingRemaining(d(0, 0), 0)).toBeNull();
    expect(freeShippingRemaining(d(300, 0), 0)).toBeNull();
    expect(freeShippingRemaining(d(300, null), 100)).toBeNull();
  });

  it('シナリオ: 料金が 0 の受け取り方法では、送料無料になる豆代が入っていても、あと何円は出さない: 料金 0 は出さない', () => {
    expect(freeShippingRemaining(d(0, 3000), 2500)).toBeNull();
  });
});
