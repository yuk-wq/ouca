// #71 U-2 の A9、D1 の判定と、注文の金額の手計算のテスト。
import { describe, expect, it } from 'vitest';
import { handTotal, judgeA9, judgeD1, type A9Input } from '../src/judge-order';

describe('シナリオ: 初期設定から注文の記録までが GAS の上で通る（A9、D1）', () => {
  it('手計算は、価格 × g ÷ 100 の和に送料を足す', () => {
    const lines = [
      { price100g: 500, grams: 150 },
      { price100g: 600, grams: 100 },
    ];
    expect(handTotal(lines, { fee: 300, freeShippingFrom: null })).toEqual({
      subtotal: 1350,
      shipping: 300,
      total: 1650,
    });
    expect(handTotal(lines, { fee: 300, freeShippingFrom: 1350 }).shipping).toBe(0);
    expect(handTotal(lines, { fee: 300, freeShippingFrom: 1351 }).shipping).toBe(300);
  });

  const iso = '2026-11-21T09:30:00+09:00';
  const ok: A9Input = {
    expected: { subtotal: 1350, shipping: 300, total: 1650 },
    reply: { ok: true, orderNo: '261121-01', subtotal: 1350, shipping: 300, total: 1650 },
    name: { value: '=1+1', formula: '', display: '=1+1' },
    orderNoCell: '261121-01',
    receivedAtCell: iso,
    resend: { orderNo: '261121-01', rowsBefore: 2, rowsAfter: 2, hadCache: true },
    secondOrderNo: '261121-02',
    log: { at: iso, orderNo: '261121-02', content: '宛先の形式が正しくない' },
  };
  it('金額、文字のままの値、送り直し、失敗の記録がそろえば OK', () => {
    expect(judgeA9(ok).verdict).toBe('OK');
  });
  it.each<[string, Partial<A9Input>]>([
    ['注文が失敗', { reply: { ok: false, code: 'BUSY' } }],
    ['金額が違う', { reply: { ...ok.reply, total: 1350 } }],
    ['名前が数式', { name: { value: 2, formula: '=1+1', display: '2' } }],
    // #232
    ["名前の表示に ' が付く", { name: { value: '=1+1', formula: '', display: "'=1+1" } }],
    ['受付番号が数になる', { orderNoCell: 26112101 }],
    ['受付日時が日付の値になる', { receivedAtCell: new Date(iso) }],
    ['送り直しで番号が違う', { resend: { ...ok.resend, orderNo: '261121-02' } }],
    ['送り直しで行が増える', { resend: { ...ok.resend, rowsAfter: 3 } }],
    ['記録がない', { log: null }],
    ['記録の理由が違う', { log: { ...ok.log!, content: 'そのほかの原因で送信できなかった' } }],
    ['記録の受付番号が違う', { log: { ...ok.log!, orderNo: '261121-01' } }],
    ['記録の日時が値になる', { log: { ...ok.log!, at: new Date(iso) } }],
  ])('%s と NG', (_label, patch) => {
    expect(judgeA9({ ...ok, ...patch }).verdict).toBe('NG');
  });

  const order = (orderNo: string, requestId: string, name: string) => ({
    orderNo,
    requestId,
    name,
  });
  const orders = [
    order('261121-01', 'r1', '=1+1'),
    order('261121-02', 'r2', 'U-2 C3 aaa111-1'),
    order('261121-03', 'r3', 'U-2 C3 aaa111-2'),
  ];
  const d1 = { orders, lineOrderNos: ['261121-01', '261121-02', '261121-03'] };
  it('D1 重なりがなく、明細の番号がすべて DB にあり、C3 の行が2つなら OK', () => {
    expect(judgeD1(d1).verdict).toBe('OK');
  });
  it('D1 web-check を2回動かしたときは、最後の回の C3 の行を数える', () => {
    const again = [
      ...orders,
      order('261121-04', 'r4', 'U-2 C3 bbb222-1'),
      order('261121-05', 'r5', 'U-2 C3 bbb222-2'),
    ];
    expect(judgeD1({ ...d1, orders: again }).verdict).toBe('OK');
  });
  it.each([
    ['受付番号が重なる', [...orders, order('261121-01', 'r9', 'x')], d1.lineOrderNos],
    ['リクエストID が重なる', [...orders, order('261121-09', 'r1', 'x')], d1.lineOrderNos],
    ['受付番号が空', [...orders, order('', 'r9', 'x')], d1.lineOrderNos],
    ['明細の番号が DB にない', orders, [...d1.lineOrderNos, '261121-09']],
    ['C3 の行が3つ', [...orders, order('261121-09', 'r9', 'U-2 C3 aaa111-1')], d1.lineOrderNos],
    ['C3 の行が1つ', orders.slice(0, 2), ['261121-01']],
    ['C3 の行がない', orders.slice(0, 1), ['261121-01']],
  ])('D1 %s と NG', (_label, o, lineOrderNos) => {
    expect(judgeD1({ orders: o, lineOrderNos }).verdict).toBe('NG');
  });
});
