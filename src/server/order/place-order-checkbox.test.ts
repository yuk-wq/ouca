// #279 DB タブの「入金確認」のチェックボックス列があるときの、注文の記録と空の行の扱い。
// DB タブは初期設定で作る（列全体に入力規則が付き、空の行が FALSE になって getLastRow が 1000 になる）。ダミーデータだけを使う。
// 違い得る点は test/helpers/orders-shop.ts の先頭。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import { NOW_JST_1121, SERVER_VERSION, orderOf, uuidOf } from '../../../test/helpers/order-book';
import { dbColumn, listAll, ok, order, shop, writeOrders } from '../../../test/helpers/orders-shop';
import { run, succeeded } from '../../../test/helpers/place-order';
import { ctxOf } from '../../../test/helpers/sheet-book';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const db = () => SpreadsheetApp.getActive()!.getSheetByName('DB')!;
const cell = (gas: Gas, row: number, header: string) =>
  gas.tab('DB')!.display(row, dbColumn(gas, header));
const send = (n: number) => succeeded(run(orderOf({ requestId: uuidOf(n) }), NOW_JST_1121));

describe('シナリオ: 入力規則のある DB タブで注文を記録しても、2 行目以降に詰めて書かれる', () => {
  it('注文は2行目と3行目に記録され、入金確認はオフで、1001行目以降に入らない', () => {
    const gas = shop();
    // 前提: 入力規則のある空の行が、行数の終わりまで数えられる
    expect(db().getLastRow()).toBe(1000);
    const first = send(1);
    const second = send(2);
    expect([2, 3].map((r) => cell(gas, r, '受付番号'))).toEqual([first.orderNo, second.orderNo]);
    expect([2, 3].map((r) => cell(gas, r, '入金確認'))).toEqual(['FALSE', 'FALSE']);
    expect(db().getMaxRows()).toBe(1000);
  });

  it('入金確認がオンの行やメモだけの行があれば、その下に書く', () => {
    const gas = shop();
    db().getRange(5, dbColumn(gas, '入金確認')).setValue(true);
    send(1);
    expect(cell(gas, 6, '受付番号')).not.toBe('');
    db().getRange(9, db().getMaxColumns()).setValue('メモ');
    send(2);
    expect(cell(gas, 10, '受付番号')).not.toBe('');
  });
});

describe('シナリオ: 「入金確認」がオフまたはオンの空の行を、注文として数えない', () => {
  it('ホームの新規件数は2件、週ごとの件数は2件になり、空の行は一覧にも名寄せにも出ない', () => {
    const gas = shop();
    writeOrders(gas, [
      order('261229-01', '2026-12-29T10:00:00+09:00', { 名前: '佐藤' }),
      order('261229-02', '2026-12-29T11:00:00+09:00', { 名前: '鈴木' }),
    ]);
    // ほかの列が空の行は 4〜1000 行目の 997 行。一部をオンにし、空白だけの文字がある行も混ぜる
    for (const row of [4, 500, 1000]) db().getRange(row, dbColumn(gas, '入金確認')).setValue(true);
    db().getRange(7, dbColumn(gas, '名前')).setValue('　 ');
    expect(db().getLastRow()).toBe(1000);

    expect(ok<{ newOrderCount: number }>('getHome').newOrderCount).toBe(2);
    const dashboard = ok<{
      byWeek: { orderCount: number }[];
      byPerson: { name: string }[];
    }>('refreshDashboard');
    expect(dashboard.byWeek.map((w) => w.orderCount)).toEqual([2]);
    expect(dashboard.byPerson.map((p) => p.name).sort()).toEqual(['佐藤', '鈴木'].sort());
    const customers = gas.tab('お客さん')!;
    expect(customers.display(4, 1)).toBe('');
    const listed = listAll();
    expect(listed.orders.map((o) => o.orderNo)).toEqual(['261229-02', '261229-01']);
    expect(listed.matchedCount).toBe(2);
  });
});

describe('シナリオ: 入力規則のある DB タブで注文を記録しても、2 行目以降に詰めて書かれる（旧い列の並びに列を足した後）', () => {
  it('列を右端に足した後も、注文の記録、一覧、入金の確認が動く', () => {
    const gas = shop();
    db().deleteColumn(dbColumn(gas, '入金確認'));
    writeOrders(gas, [order('261101-01', '2026-11-01T10:00:00+09:00', { 状態: '渡し済み' })]);
    mod.setup(ctxOf(SERVER_VERSION));
    // 足す列は、非表示の3列のさらに右
    expect(dbColumn(gas, '入金確認')).toBeGreaterThan(dbColumn(gas, 'お気に入りの豆の ID'));
    expect(db().getLastRow()).toBe(1000);

    const sent = send(1);
    expect(cell(gas, 3, '受付番号')).toBe(sent.orderNo);
    ok('setOrderPayment', { orderNo: sent.orderNo, paymentConfirmed: true });
    expect([2, 3].map((r) => cell(gas, r, '入金確認'))).toEqual(['FALSE', 'TRUE']);
    expect(listAll().orders.map((o) => [o.orderNo, o.paymentConfirmed])).toEqual([
      [sent.orderNo, true],
      ['261101-01', false],
    ]);
  });
});
