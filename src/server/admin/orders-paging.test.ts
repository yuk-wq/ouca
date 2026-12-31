// #279 100件を超える一覧と、受付日時を読めない注文。モジュールの admin(ctx, request) を、テストダブルの GAS の上で動かす。ダミーデータだけを使う。
// 違い得る点は test/helpers/orders-shop.ts の先頭。受付日時を読めない表示の文字（「12月3日」など）になる条件は、本物のシートでは未確認（U-4（#73）で確認する）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  listAll,
  nth,
  ok,
  order,
  shop,
  writeOrders,
  type Listed,
} from '../../../test/helpers/orders-shop';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
const noOf = (i: number) => `261201-${String(i).padStart(3, '0')}`;
const nos = (listed: Listed) => listed.orders.map((o) => o.orderNo);
const list = (from: string | null, to: string | null, status: string | null = null) =>
  ok<Listed>('listOrders', { from, to, status });

describe('シナリオ: 「新規」の注文を全期間で取得できる', () => {
  it('開始日なし、終了日を今日にすると、直近8週間より前の「新規」の注文も返る', () => {
    const gas = shop();
    writeOrders(gas, [
      order('250101-01', '2025-01-01T10:00:00+09:00'),
      order('261229-01', '2026-12-29T10:00:00+09:00'),
      order('261231-01', '2026-12-31T23:59:59+09:00'),
      order('250102-01', '2025-01-02T10:00:00+09:00', { 状態: '完了' }),
    ]);
    expect(nos(listAll('新規'))).toEqual(['261231-01', '261229-01', '250101-01']);
  });
});

describe('シナリオ: 一覧が 100 件を超えたとき、条件に合う全体の件数を返す', () => {
  it('150件なら100件が返り、truncated が真で、matchedCount が 150', () => {
    const gas = shop();
    writeOrders(
      gas,
      range(0, 150).map((i) => nth(i)),
    );
    const res = listAll();
    expect(res.orders).toHaveLength(100);
    expect(res.truncated).toBe(true);
    expect(res.matchedCount).toBe(150);
    expect(res.unconfirmedPaymentCount).toBeNull();
  });

  it('matchedCount は、期間と状態の絞り込みの後の件数。「完了」のほかは未入金の件数を返さない', () => {
    const gas = shop();
    writeOrders(gas, [
      order('261229-01', '2026-12-29T10:00:00+09:00'),
      order('261229-02', '2026-12-29T11:00:00+09:00', { 状態: 'キャンセル' }),
      order('261101-01', '2026-11-01T10:00:00+09:00'),
    ]);
    for (const status of ['新規', 'キャンセル']) {
      expect(list('2026-12-01', '2026-12-31', status)).toMatchObject({
        truncated: false,
        matchedCount: 1,
        unconfirmedPaymentCount: null,
      });
    }
  });

  it('0件なら matchedCount は 0。「完了」の未入金の件数は 0', () => {
    shop();
    expect(listAll('完了')).toEqual({
      orders: [],
      truncated: false,
      matchedCount: 0,
      unconfirmedPaymentCount: 0,
    });
  });
});

describe('シナリオ: 「完了」が 100 件を超えたとき、未入金を先頭に残して 100 件で切る', () => {
  /** 0〜149 の「完了」の注文。古い 0〜49 が未入金 */
  const done = () => {
    const gas = shop();
    writeOrders(
      gas,
      range(0, 150).map((i) => nth(i, { 状態: '完了', 入金確認: i >= 50 })),
    );
  };

  it('返る100件の先頭に未入金50件がすべて新しい順で並び、未入金の全体件数も返る', () => {
    done();
    const res = listAll('完了');
    expect(nos(res)).toEqual([
      ...range(0, 50).reverse().map(noOf),
      ...range(100, 150).reverse().map(noOf),
    ]);
    expect(res.truncated).toBe(true);
    expect(res.matchedCount).toBe(150);
    expect(res.unconfirmedPaymentCount).toBe(50);
  });

  it('未入金が100件を超えれば、件数は切る前の全体を返す', () => {
    const gas = shop();
    writeOrders(
      gas,
      range(0, 101).map((i) => nth(i, { 状態: '完了' })),
    );
    expect(listAll('完了').unconfirmedPaymentCount).toBe(101);
  });

  it('状態を指定しなければ、未入金を先頭に並べず、新しい順のまま', () => {
    done();
    expect(nos(listAll())).toEqual(range(50, 150).reverse().map(noOf));
  });
});

describe('シナリオ: 受付日時を読めない注文も、全期間の一覧の先頭に出てホームの件数と一致する', () => {
  const unreadable = () => {
    const gas = shop();
    writeOrders(gas, [
      order('261229-01', '2026-12-29T10:00:00+09:00'),
      order('261203-01', '12月3日'),
      order('261204-01', ''),
      order('261229-02', '2026-12-29T11:00:00+09:00'),
      order('261205-01', 'きのう', { 状態: 'キャンセル' }),
    ]);
  };

  it('ホームの「新規」の件数と全期間の「新規」の一覧が一致し、読めない注文が受付番号の降順で先頭に返る', () => {
    unreadable();
    const res = listAll('新規');
    expect(res.orders.map((o) => [o.orderNo, o.receivedAt])).toEqual([
      ['261204-01', ''],
      ['261203-01', '12月3日'],
      ['261229-02', '2026-12-29T11:00:00+09:00'],
      ['261229-01', '2026-12-29T10:00:00+09:00'],
    ]);
    expect(res.matchedCount).toBe(4);
    expect(ok<{ newOrderCount: number }>('getHome').newOrderCount).toBe(4);
  });

  it.each([
    ['両方なし（直近8週間）', null, null],
    ['開始日と終了日あり', '2026-12-01', '2026-12-31'],
    ['開始日だけ', '2026-12-01', null],
  ])('%s の期間では、読めない注文は返らない', (_label, from, to) => {
    unreadable();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T03:00:00Z'));
    expect(nos(list(from, to, '新規'))).toEqual(['261229-02', '261229-01']);
    vi.useRealTimers();
  });

  it('100件を超えても、読めない注文は先頭に残る', () => {
    const gas = shop();
    writeOrders(gas, [...range(0, 100).map((i) => nth(i)), order('261101-01', '11月1日')]);
    expect(nos(listAll())[0]).toBe('261101-01');
  });

  it('「完了」では、未入金を先にしてから、読めない注文を先にする', () => {
    const gas = shop();
    const extra = (paid: boolean) => ({ 状態: '完了', 入金確認: paid });
    writeOrders(gas, [
      order('261229-01', '12月29日', extra(true)),
      order('261229-02', '2026-12-29T11:00:00+09:00', extra(false)),
      order('261229-03', '2026-12-29T12:00:00+09:00', extra(true)),
      order('261229-04', '12月29日', extra(false)),
    ]);
    expect(nos(listAll('完了'))).toEqual(['261229-04', '261229-02', '261229-01', '261229-03']);
  });
});

// Date.parse は「12/3」を 2001-12-03、「きのう 3」を 2001-03-01 と読むので、年月日で始まる文字だけを日時として読む
describe('シナリオ: 受付日時を読めない注文も、全期間の一覧の先頭に出てホームの件数と一致する（年月日で始まらない文字）', () => {
  const partial = () => {
    const gas = shop();
    writeOrders(gas, [
      order('261220-01', '2026-12-20T12:00:00+09:00'),
      order('261203-01', '12/3'),
      order('261219-01', ' 2026/12/19 12:00:00 '),
      order('261204-01', 'きのう 3'),
      order('261218-01', '2026-12-18T12:00:00+09:00'),
    ]);
  };
  const readable = ['261220-01', '261219-01', '261218-01'];

  it('「12/3」と「きのう 3」の注文は、全期間の「新規」の一覧の先頭に返り、「2026/12/19 …」は日時の順に並ぶ', () => {
    partial();
    expect(nos(listAll('新規'))).toEqual(['261204-01', '261203-01', ...readable]);
  });

  it('期間を指定した一覧には、「12/3」と「きのう 3」の注文は出ず、「2026/12/19 …」は出る', () => {
    partial();
    expect(nos(list('2026-12-18', '2026-12-20', '新規'))).toEqual(readable);
    expect(nos(list('2000-01-01', '2026-12-20', '新規'))).toEqual(readable);
  });
});
