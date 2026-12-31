// #281
// 受付日時がいつもの形（ISO 8601）でない注文がある集計（設計書 §5.2）。
import { describe, expect, it } from 'vitest';
import { at, line, order, product } from '../../../test/helpers/dashboard-fixtures';
import { aggregateDashboard, type DashboardInput } from './aggregate';

// 今日は 2026-12-31（木）。その週の月曜は 2026-12-28。
const run = (over: Partial<DashboardInput>) =>
  aggregateDashboard({
    orders: [],
    lines: [],
    customers: [],
    products: [],
    period: '全期間',
    today: '2026-12-31',
    ...over,
  });

const BEANS = [product('bA', 'A豆'), product('bB', 'B豆')];
const usual = order('261208-01', 'P', {
  receivedAt: at('2026-12-08'),
  total: 200,
  grams: 20,
});

describe('週ごと', () => {
  it.each(['全期間', '直近12週'] as const)(
    'シナリオアウトライン: 年月日で始まる受付日時は、その週に数える（%s）',
    (period) => {
      const slash = order('261219-01', 'Q', {
        receivedAt: '2026/12/19 10:00:00',
        total: 100,
        grams: 10,
      });
      const { byWeek } = run({ orders: [usual, slash], period });
      expect(byWeek.find((w) => w.weekStartedOn === '2026-12-14')).toEqual({
        weekStartedOn: '2026-12-14',
        orderCount: 1,
        total: 100,
        grams: 10,
      });
      expect(byWeek.find((w) => w.weekStartedOn === '2026-12-07')?.total).toBe(200);
    },
  );

  it.each(['12月3日', '12/3', ''])(
    'シナリオアウトライン: 日付として読めない受付日時の注文があっても、ほかの注文の週は出る（全期間、「%s」）',
    (receivedAt) => {
      const unreadable = order('261203-01', 'Q', { receivedAt, total: 999, grams: 99 });
      expect(run({ orders: [unreadable, usual] }).byWeek).toEqual([
        { weekStartedOn: '2026-12-07', orderCount: 1, total: 200, grams: 20 },
        { weekStartedOn: '2026-12-14', orderCount: 0, total: 0, grams: 0 },
        { weekStartedOn: '2026-12-21', orderCount: 0, total: 0, grams: 0 },
        { weekStartedOn: '2026-12-28', orderCount: 0, total: 0, grams: 0 },
      ]);
    },
  );

  it.each(['2026-13-01', '2026-12-19 午前10:00'])(
    '年月日で始まっても、注文の一覧が読めない文字は週に数えない（「%s」）',
    (receivedAt) => {
      const unreadable = order('261219-01', 'Q', { receivedAt, total: 999 });
      const { byWeek } = run({ orders: [unreadable, usual] });
      expect(byWeek.reduce((n, w) => n + w.orderCount, 0)).toBe(1);
      expect(byWeek.reduce((n, w) => n + w.total, 0)).toBe(200);
    },
  );

  it('読める注文がなければ、週ごとの表は空にする', () => {
    const unreadable = order('261203-01', 'Q', { receivedAt: '12月3日' });
    expect(run({ orders: [unreadable] }).byWeek).toEqual([]);
  });
});

describe('豆ごとと人ごと', () => {
  // 「きのう」は、文字の並びでは年月日より後になる
  const unreadable = order('261220-01', 'P', {
    receivedAt: 'きのう',
    grams: 300,
    favoriteIds: ['bB'],
  });
  const readable = order('261208-01', 'P', {
    receivedAt: at('2026-12-08'),
    grams: 100,
    favoriteIds: ['bA'],
  });
  const orders = [readable, unreadable];
  const lines = [line(readable, 'bA', 100), line(unreadable, 'bB', 300)];

  it('全期間では、受付日時を読めない注文の量を数える', () => {
    const r = run({ orders, lines, products: BEANS });
    expect(r.byProduct.map((b) => [b.productName, b.grams])).toEqual([
      ['B豆', 300],
      ['A豆', 100],
    ]);
    expect(r.byPerson[0]).toMatchObject({ orderCount: 2, grams: 400 });
  });

  it('直近4週などでは、受付日時を読めない注文を数えない', () => {
    const r = run({ orders, lines, products: BEANS, period: '直近4週' });
    expect(r.byProduct.map((b) => b.productName)).toEqual(['A豆']);
    expect(r.byPerson[0]).toMatchObject({ orderCount: 1, grams: 100 });
  });

  // 並びの順に結果が左右されないことを、両方の順で確かめる
  it.each([
    ['読める注文が先', [readable, unreadable]],
    ['読めない注文が先', [unreadable, readable]],
  ])(
    '最終注文日とお気に入りは、受付日時を読める注文を、読めない注文より新しいとする（%s）',
    (_, sorted) => {
      const r = run({ orders: sorted, lines, products: BEANS });
      expect(r.byPerson[0]).toMatchObject({ lastOrderedOn: '2026-12-08', favorites: ['A豆'] });
      expect(r.byProduct.map((b) => [b.productName, b.hearts])).toEqual([
        ['B豆', 0],
        ['A豆', 1],
      ]);
    },
  );

  const older = order('261201-01', 'P', { receivedAt: '12月3日', favoriteIds: ['bA'] });
  const newer = order('261201-02', 'P', { receivedAt: '', favoriteIds: ['bB'] });

  it.each([
    ['受付番号の大きい注文が先', [newer, older]],
    ['受付番号の小さい注文が先', [older, newer]],
  ])(
    '読める注文がない人は、最終注文日を空欄にし、受付番号の大きい注文を最新とする（%s）',
    (_, sorted) => {
      const r = run({ orders: sorted, products: BEANS });
      expect(r.byPerson[0]).toMatchObject({ lastOrderedOn: '', favorites: ['B豆'] });
    },
  );

  it('「/」区切りと「-」区切りが混ざっても、日付の新しい注文を最新とする', () => {
    const january = order('260105-01', 'P', {
      receivedAt: '2026/01/05 10:00:00',
      favoriteIds: ['bA'],
    });
    const december = order('261208-01', 'P', {
      receivedAt: at('2026-12-08'),
      favoriteIds: ['bB'],
    });
    const r = run({ orders: [january, december], products: BEANS });
    expect(r.byPerson[0]).toMatchObject({ lastOrderedOn: '2026-12-08', favorites: ['B豆'] });
  });

  it('最終注文日は、「/」区切りの受付日時も YYYY-MM-DD で出す', () => {
    const o = order('261219-01', 'P', { receivedAt: '2026/12/9 10:00:00' });
    expect(run({ orders: [o] }).byPerson[0]?.lastOrderedOn).toBe('2026-12-09');
  });
});
