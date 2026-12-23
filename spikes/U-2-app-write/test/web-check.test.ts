// #71 U-2 の C1〜C4 の判定と、web-check の注文の作り方のテスト。
import { describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import * as judge from '../web-check-judge.mjs';
import { judgeD1 } from '../src/judge-order';
import { validateOrder } from '../../../src/shared/order-validation';
import { orderCatalog } from '../../../test/helpers/order-book';

describe('シナリオ: 足したアイコンを含むメニューが、公開データのセルとキャッシュで元どおりに読み戻せる（C1、C2）', () => {
  const samples = Array.from({ length: 10 }, (_, i) => ({ ok: true, ms: 100 + i, chars: 2000 }));
  it('C1 10回すべて成功なら OK。中央値、最大、字数を残す', () => {
    const j = judge.judgeC1(samples);
    expect(j.verdict).toBe('OK');
    expect(j.actual).toContain('中央値 104.5ms');
    expect(j.actual).toContain('最大 109ms');
    expect(j.actual).toContain('2000字');
  });
  it('C1 1回でも失敗するか、10回に満たなければ NG', () => {
    expect(judge.judgeC1([...samples.slice(1), { ok: false, ms: 1, chars: 0 }]).verdict).toBe('NG');
    expect(judge.judgeC1(samples.slice(1)).verdict).toBe('NG');
  });

  const call = (startedAt: number, endedAt: number, version: string, ok = true) => ({
    startedAt,
    endedAt,
    version,
    ok,
  });
  it('C2 新しいメニューを最初に受け取った後に始めた呼び出しが、古いメニューを返さなければ OK', () => {
    const calls = [
      call(0, 10, 'v1'),
      call(5, 20, 'v2'),
      call(8, 30, 'v1'), // 受け取る前に始めた呼び出しは、古くてもよい
      call(21, 40, 'v2'),
    ];
    expect(judge.judgeC2('v1', calls).verdict).toBe('OK');
  });
  it.each([
    ['後に始めた呼び出しが古い', [call(0, 10, 'v2'), call(11, 20, 'v1')]],
    ['新しいメニューが返らない', [call(0, 10, 'v1'), call(11, 20, 'v1')]],
    ['後に始めた呼び出しがない', [call(0, 10, 'v2')]],
    ['失敗がある', [call(0, 10, 'v2'), call(11, 20, 'v2'), call(12, 21, '', false)]],
  ])('C2 %sと NG', (_label, calls) => {
    expect(judge.judgeC2('v1', calls).verdict).toBe('NG');
  });
});

describe('シナリオ: 初期設定から注文の記録までが GAS の上で通る（C3、C4）', () => {
  const ok = (orderNo: string) => ({ ok: true, orderNo });
  it('C3 2つとも成功し、受付番号が違えば OK', () => {
    expect(judge.judgeC3([ok('261121-01'), ok('261121-02')]).verdict).toBe('OK');
  });
  it('C3 失敗か、同じ受付番号なら NG', () => {
    expect(judge.judgeC3([ok('261121-01'), { ok: false, code: 'BUSY' }]).verdict).toBe('NG');
    expect(judge.judgeC3([ok('261121-01'), ok('261121-01')]).verdict).toBe('NG');
  });
  it('C4 送り直しで同じ受付番号なら OK、違えば NG', () => {
    expect(judge.judgeC4(ok('261121-01'), ok('261121-01')).verdict).toBe('OK');
    expect(judge.judgeC4(ok('261121-01'), ok('261121-02')).verdict).toBe('NG');
    expect(judge.judgeC4(ok('261121-01'), { ok: false, code: 'BUSY' }).verdict).toBe('NG');
    expect(judge.judgeC4({ ok: false, code: 'BUSY' }, { ok: false, code: 'BUSY' }).verdict).toBe(
      'NG',
    );
  });
  it('C3 の注文は公開中のメニューで検証を通り、名前は D1 が数える形になる', () => {
    const catalog = orderCatalog();
    const orders = [1, 2].map((n) =>
      judge.makeOrder({
        catalog,
        systemVersion: '1.3.0',
        name: judge.c3Name('ab12cd', n),
        requestId: `123e4567-e89b-42d3-a456-00000000000${n}`,
        deviceId: '123e4567-e89b-42d3-a456-000000000009',
      }),
    );
    for (const o of orders) expect(validateOrder(o, catalog).ok).toBe(true);
    const rows = orders.map((o, i) => ({
      orderNo: `261121-0${i + 1}`,
      requestId: o.requestId,
      name: o.name,
    }));
    expect(judgeD1({ orders: rows, lineOrderNos: rows.map((r) => r.orderNo) }).verdict).toBe('OK');
  });
});
