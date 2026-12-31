// #34 合計バーと明細の内容を作る処理のテスト
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateOrder } from '../../shared/order-validation';
import type { Catalog, CatalogDelivery } from '../../shared/types';
import { summarizeOrder } from './order-summary';
import type { Selection } from './selection';

const mock = (): Catalog =>
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../mock/catalog.json'), 'utf8'),
  ) as Catalog;

/** 中挽き（50円）のある挽き方と、郵送の条件を差し替えたメニュー。 */
function catalogWith(mail: Partial<CatalogDelivery> = {}): Catalog {
  const c = mock();
  return {
    ...c,
    orderChoices: [
      {
        name: '挽き方',
        values: [
          { id: 'o00000001', value: '豆のまま', fee: 0 },
          { id: 'o00000002', value: '中挽き', fee: 50 },
        ],
      },
    ],
    deliveries: c.deliveries.map((d) => (d.name === '郵送' ? { ...d, ...mail } : d)),
  };
}

// STANDARD（100g 500円）の豆
const A = 'b7k2m9q4x';
const B = 'b3n8w1c5d';
const line = (grams: number, grind = '豆のまま') => ({ grams, choices: { 挽き方: grind } });

describe('summarizeOrder', () => {
  it('シナリオ: 量を選ぶと合計バーが更新される: 500円の豆 200g を手渡しで、豆代 1000円、送料 0円、合計 1000円、200g', () => {
    const s = summarizeOrder(catalogWith(), { [A]: line(200) }, '手渡し');
    expect(s.totals).toEqual({ subtotal: 1000, shipping: 0, total: 1000, grams: 200 });
    expect(s.allowance).toEqual({ types: 2, grams: 250 });
  });

  it('シナリオ: 料金のかかる受け取り方法のとき、送料込みの100gあたりが出る: 郵送 300円で約650円', () => {
    expect(summarizeOrder(catalogWith(), { [A]: line(200) }, '郵送').perHundredGrams).toBe(650);
  });

  it('シナリオ: 送料がかからない受け取り方法のとき、送料込みの100gあたりは出ない: 手渡しは null', () => {
    expect(summarizeOrder(catalogWith(), { [A]: line(200) }, '手渡し').perHundredGrams).toBeNull();
  });

  it('シナリオ: 送料が 0 のとき、送料込みの100gあたりを出さない: 豆代が送料無料になる豆代以上', () => {
    const c = catalogWith({ freeShippingFrom: 1000 });
    const s = summarizeOrder(c, { [A]: line(200) }, '郵送');
    expect(s.totals.shipping).toBe(0);
    expect(s.perHundredGrams).toBeNull();
    expect(s.freeShippingRemaining).toBeNull();
  });

  it('シナリオ: 料金のある候補を選ぶと、合計に料金が足される: 中挽きで 50円増え、明細に候補と料金が出る', () => {
    const c = catalogWith();
    const plain = summarizeOrder(c, { [A]: line(100) }, '手渡し');
    const ground = summarizeOrder(c, { [A]: line(100, '中挽き') }, '手渡し');
    expect(ground.totals.total - plain.totals.total).toBe(50);
    expect(ground.lines[0]).toMatchObject({
      grams: 100,
      choices: [{ name: '挽き方', value: '中挽き', fee: 50 }],
      total: 550,
    });
    expect(ground.lines[0]?.product.id).toBe(A);
  });

  it('シナリオ: 送料込みの100gあたりに、選択肢の料金も入る: 豆代 550円と送料 300円で 850円', () => {
    const s = summarizeOrder(catalogWith(), { [A]: line(100, '中挽き') }, '郵送');
    expect(s.perHundredGrams).toBe(850);
  });

  it('シナリオ: 合計バーに送料無料までの残りの金額が出る: 豆代 2500円ならあと 500円', () => {
    const c = catalogWith({ freeShippingFrom: 3000 });
    const s = summarizeOrder(c, { [A]: line(300), [B]: line(200) }, '郵送');
    expect(s.totals.subtotal).toBe(2500);
    expect(s.freeShippingRemaining).toBe(500);
  });

  it('豆を選んでいなければ、送料は 0', () => {
    const s = summarizeOrder(catalogWith(), {}, '郵送');
    expect(s.lines).toEqual([]);
    expect(s.totals).toEqual({ subtotal: 0, shipping: 0, total: 0, grams: 0 });
    expect(s.perHundredGrams).toBeNull();
  });

  it('受け取り方法が見つからなければ、送料は 0', () => {
    const s = summarizeOrder(catalogWith(), { [A]: line(100) }, 'ない方法');
    expect(s.totals.shipping).toBe(0);
    expect(s.freeShippingRemaining).toBeNull();
  });

  it.each([
    ['選択肢の料金あり、送料あり', {}],
    ['送料無料（選択肢の料金を含めた豆代でちょうど届く）', { freeShippingFrom: 1550 }],
    ['1円不足で送料がかかる', { freeShippingFrom: 1551 }],
  ])('金額が validateOrder と一致する: %s', (_, mail) => {
    const c = catalogWith(mail);
    const selection: Selection = { [A]: line(150, '中挽き'), [B]: line(150) };
    const s = summarizeOrder(c, selection, '郵送');
    const result = validateOrder(
      {
        requestId: '00000000-0000-4000-8000-000000000000',
        systemVersion: '1.0.0',
        catalogVersion: c.version,
        name: '岡本',
        delivery: '郵送',
        note: '',
        lines: Object.entries(selection).map(([productId, l]) => ({ productId, ...l })),
        favorites: [],
        deviceId: '',
      },
      c,
    );
    expect(result).toMatchObject({ ok: true, ...s.totals });
  });
});
