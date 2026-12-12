import { describe, expect, it } from 'vitest';
import { calcTotals, lineTotal, perHundredGramsWithShipping } from './pricing';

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
