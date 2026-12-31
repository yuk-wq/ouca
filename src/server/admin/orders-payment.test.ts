// #279 注文の状態（新規、完了、キャンセル）と入金の確認。モジュールの admin(ctx, request) を、テストダブルの GAS の上で動かす。ダミーデータだけを使う。
// 違い得る点は test/helpers/orders-shop.ts の先頭。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  DB_HEADERS,
  call,
  dbColumn,
  listAll,
  ok,
  order,
  shop,
  writeOrders,
} from '../../../test/helpers/orders-shop';
import { MODULE_OPS } from '../../shared/admin-api';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const cell = (gas: Gas, row: number, header: string) =>
  gas.tab('DB')!.display(row, dbColumn(gas, header));
/** DB の1〜4行目の表示の文字。指定した列は除く */
const dbExcept = (gas: Gas, header: string): string[][] => {
  const except = dbColumn(gas, header);
  return [1, 2, 3, 4].map((r) =>
    gas
      .tab('DB')!
      .displayRow(r, DB_HEADERS.length)
      .filter((_, i) => i + 1 !== except),
  );
};
const three = () => {
  const gas = shop();
  writeOrders(gas, [
    order('261229-02', '2026-12-29T11:00:00+09:00'),
    order('261229-01', '2026-12-29T10:00:00+09:00'),
    order('261229-03', '2026-12-29T12:00:00+09:00'),
  ]);
  return gas;
};
const paymentOf = (orderNo: string) =>
  listAll().orders.find((o) => o.orderNo === orderNo)!.paymentConfirmed;

describe('シナリオ: 注文の状態を「完了」や「キャンセル」に変え、「新規」に戻せる', () => {
  it('その行の状態だけが「完了」になり、続いて「キャンセル」や「新規」にも変えられる', () => {
    const gas = three();
    const before = dbExcept(gas, '状態');
    for (const status of ['完了', 'キャンセル', '新規']) {
      expect(call('setOrderStatus', { orderNo: '261229-01', status })).toEqual({
        ok: true,
        data: { orderNo: '261229-01', status },
      });
      expect([2, 3, 4].map((r) => cell(gas, r, '状態'))).toEqual(['新規', status, '新規']);
    }
    expect(dbExcept(gas, '状態')).toEqual(before);
  });

  it.each(['確認済み', '渡し済み'])(
    '旧い状態「%s」への変更は BAD_REQUEST で、何も書かない',
    (s) => {
      const gas = three();
      expect(call('setOrderStatus', { orderNo: '261229-01', status: s })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
      expect(call('listOrders', { from: null, to: null, status: s })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
      expect(gas.sheetWrites).toEqual([]);
    },
  );
});

describe('シナリオ: 旧い状態の注文は「新規」として読む', () => {
  it('一覧とホームの件数の両方で「新規」に数え、絞り込み「新規」に返る。シートの文字は書き換えない', () => {
    const gas = shop();
    writeOrders(gas, [
      order('261229-01', '2026-12-29T10:00:00+09:00', { 状態: '確認済み' }),
      order('261229-02', '2026-12-29T11:00:00+09:00', { 状態: '渡し済み' }),
      order('261229-03', '2026-12-29T12:00:00+09:00', { 状態: '完了' }),
    ]);
    const listed = listAll('新規').orders;
    expect(listed.map((o) => [o.orderNo, o.status])).toEqual([
      ['261229-02', '新規'],
      ['261229-01', '新規'],
    ]);
    expect(ok<{ newOrderCount: number }>('getHome').newOrderCount).toBe(2);
    expect([2, 3].map((r) => cell(gas, r, '状態'))).toEqual(['確認済み', '渡し済み']);
  });
});

describe('シナリオ: 入金の確認を状態と別に記録し、取り消せる', () => {
  it('操作の一覧 MODULE_OPS と adminOps に setOrderPayment がある', () => {
    expect(MODULE_OPS as readonly string[]).toContain('setOrderPayment');
    expect(mod.adminOps).toContain('setOrderPayment');
  });

  it('その受付番号の行の「入金確認」の列だけがオンになり、オフにすると同じ列だけがオフになる', () => {
    const gas = three();
    const before = dbExcept(gas, '入金確認');
    for (const paymentConfirmed of [true, false]) {
      expect(call('setOrderPayment', { orderNo: '261229-01', paymentConfirmed })).toEqual({
        ok: true,
        data: { orderNo: '261229-01', paymentConfirmed },
      });
      const shown = paymentConfirmed ? 'TRUE' : 'FALSE';
      expect([2, 3, 4].map((r) => cell(gas, r, '入金確認'))).toEqual(['FALSE', shown, 'FALSE']);
      expect(dbExcept(gas, '入金確認')).toEqual(before);
      expect(paymentOf('261229-01')).toBe(paymentConfirmed);
    }
  });

  it('同じ受付番号の行が重なっていれば、すべて書く', () => {
    const gas = shop();
    writeOrders(gas, [
      order('261229-01', '2026-12-29T10:00:00+09:00'),
      order('261229-01', '2026-12-29T10:00:00+09:00'),
    ]);
    ok('setOrderPayment', { orderNo: '261229-01', paymentConfirmed: true });
    expect([2, 3].map((r) => cell(gas, r, '入金確認'))).toEqual(['TRUE', 'TRUE']);
  });

  it('ロックの中で書き、flush してからロックを外す', () => {
    const gas = three();
    ok('setOrderPayment', { orderNo: '261229-02', paymentConfirmed: true });
    expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
    const ev = gas.events;
    const writes = ev.map((e, i) => (e.startsWith('sheet:DB:set') ? i : -1)).filter((i) => i >= 0);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((i) => i > ev.indexOf('lock:tryLock') && i < ev.indexOf('flush'))).toBe(
      true,
    );
    expect(ev.indexOf('flush')).toBeLessThan(ev.indexOf('lock:releaseLock'));
  });

  it.each([
    ['引数が null', null],
    ['受付番号が空', { orderNo: '', paymentConfirmed: true }],
    ['受付番号が数', { orderNo: 1, paymentConfirmed: true }],
    ['受付番号が見つからない', { orderNo: '261229-99', paymentConfirmed: true }],
    ['入金確認が文字', { orderNo: '261229-01', paymentConfirmed: 'TRUE' }],
    ['入金確認がない', { orderNo: '261229-01' }],
  ])('%s: 何も書かずに BAD_REQUEST', (_label, args) => {
    const gas = three();
    expect(call('setOrderPayment', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('ロックが取れなければ、何も書かずに BUSY', () => {
    const gas = three();
    gas.config.lockAcquired = false;
    expect(call('setOrderPayment', { orderNo: '261229-01', paymentConfirmed: true })).toMatchObject(
      { ok: false, code: 'BUSY' },
    );
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: 「入金確認」の列がない、または空欄の注文は未確認として読む', () => {
  it('列がないシートの注文は、入金確認がオフとして返る', () => {
    const gas = shop();
    writeOrders(gas, [order('261229-01', '2026-12-29T10:00:00+09:00')]);
    const column = dbColumn(gas, '入金確認');
    SpreadsheetApp.getActive()!.getSheetByName('DB')!.deleteColumn(column);
    expect(listAll().orders.map((o) => o.paymentConfirmed)).toEqual([false]);
  });

  it('空欄は未確認。TRUE の文字は大文字小文字を問わず確認済み', () => {
    const gas = shop();
    const values = ['', 'TRUE', 'true', false, 'はい'];
    writeOrders(
      gas,
      values.map((v, i) =>
        order(`261229-0${i + 1}`, `2026-12-29T1${i}:00:00+09:00`, { 入金確認: v }),
      ),
    );
    expect(listAll().orders.map((o) => o.paymentConfirmed)).toEqual(
      [false, true, true, false, false].reverse(),
    );
  });
});
