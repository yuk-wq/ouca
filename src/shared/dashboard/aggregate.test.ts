import { describe, expect, it } from 'vitest';
import { at, customer, line, order, product } from '../../../test/helpers/dashboard-fixtures';
import { aggregateDashboard, parseFavoriteIds, type DashboardInput } from './aggregate';
import { buildCustomerRows } from './customers';

// 今日は 2026-12-18（金）。その週の月曜は 2026-12-14。
const TODAY = '2026-12-18';
const run = (over: Partial<DashboardInput>) =>
  aggregateDashboard({
    orders: [],
    lines: [],
    customers: [],
    products: [],
    period: '',
    today: TODAY,
    ...over,
  });

const personOf = (r: ReturnType<typeof run>, name: string) => {
  const p = r.byPerson.find((x) => x.name === name);
  if (!p) throw new Error(`人がいない: ${name}`);
  return p;
};
const beanOf = (r: ReturnType<typeof run>, name: string) => {
  const p = r.byProduct.find((x) => x.productName === name);
  if (!p) throw new Error(`豆がない: ${name}`);
  return p;
};

const BEANS = [
  product('bA', 'A豆'),
  product('bB', 'B豆'),
  product('bC', 'C豆'),
  product('bD', 'D豆'),
];

describe('お気に入りの豆の ID の列を読む', () => {
  it('シナリオ: お気に入りの豆の ID の列は、改行で区切って読む', () => {
    expect(parseFavoriteIds('b01\nb02')).toEqual(['b01', 'b02']);
    const o = order('261201-01', '岡本', { favoriteIds: parseFavoriteIds('b01\nb02') });
    const r = run({ orders: [o], products: [product('b01', '豆1'), product('b02', '豆2')] });
    expect(beanOf(r, '豆1').hearts).toBe(1);
    expect(beanOf(r, '豆2').hearts).toBe(1);
  });

  it('シナリオ: お気に入りの豆の ID の列が空欄の注文は、ハートなしとして数える', () => {
    expect(parseFavoriteIds('')).toEqual([]);
    const o = order('261201-01', '岡本', { favoriteIds: parseFavoriteIds('') });
    const r = run({ orders: [o], products: [product('b01', '豆1')] });
    expect(r.byPerson[0]?.favorites).toEqual([]);
    expect(r.byProduct.every((b) => b.hearts === 0)).toBe(true);
  });

  it('前後の空白と空の要素を除く', () => {
    expect(parseFavoriteIds(' b01 \n\n b02\n')).toEqual(['b01', 'b02']);
    expect(parseFavoriteIds('\n\n')).toEqual([]);
  });
});

describe('人ごと', () => {
  it('シナリオ: 人ごとの注文回数、最終注文日、合計 g を出す', () => {
    const o1 = order('261121-01', '岡本', { receivedAt: at('2026-11-21'), grams: 200 });
    const o2 = order('261205-01', '岡本', { receivedAt: at('2026-12-05'), grams: 300 });
    const p = personOf(run({ orders: [o1, o2] }), '岡本');
    expect(p.orderCount).toBe(2);
    expect(p.lastOrderedOn).toBe('2026-12-05');
    expect(p.grams).toBe(500);
  });

  it('シナリオ: よく買う豆は、量の多い順に3つ出る', () => {
    const o = order('261201-01', '岡本', { grams: 1100 });
    const lines = [line(o, 'bD', 100), line(o, 'bA', 500), line(o, 'bC', 200), line(o, 'bB', 300)];
    const r = run({ orders: [o], lines, products: BEANS });
    expect(personOf(r, '岡本').topProducts).toEqual(['A豆', 'B豆', 'C豆']);
  });

  it('よく買う豆は、同じ量なら豆の ID の順', () => {
    const o = order('261201-01', '岡本');
    const lines = [line(o, 'bB', 100), line(o, 'bA', 100)];
    const r = run({ orders: [o], lines, products: BEANS });
    expect(personOf(r, '岡本').topProducts).toEqual(['A豆', 'B豆']);
  });

  it('シナリオ: 人ごとのお気に入りは、最新の注文で届いたハートになる', () => {
    const o1 = order('261201-01', '岡本', { receivedAt: at('2026-12-01'), favoriteIds: ['bA'] });
    const o2 = order('261210-01', '岡本', { receivedAt: at('2026-12-10'), favoriteIds: ['bB'] });
    const r = run({ orders: [o1, o2], products: BEANS });
    expect(personOf(r, '岡本').favorites).toEqual(['B豆']);
  });

  it('お気に入りは列の順で、豆タブにない ID はその ID のまま出る', () => {
    const o = order('261201-01', '岡本', { favoriteIds: ['bB', 'x9', 'bA'] });
    const r = run({ orders: [o], products: BEANS });
    expect(personOf(r, '岡本').favorites).toEqual(['B豆', 'x9', 'A豆']);
  });

  it('1人1回だけの注文でも、人ごとの行が出る', () => {
    const o = order('261201-01', '岡本', { receivedAt: at('2026-12-01'), grams: 200 });
    const r = run({ orders: [o], lines: [line(o, 'bA', 200)], products: BEANS });
    expect(r.byPerson).toEqual([
      {
        name: '岡本',
        orderCount: 1,
        lastOrderedOn: '2026-12-01',
        grams: 200,
        topProducts: ['A豆'],
        favorites: [],
        scaleAverages: {},
      },
    ]);
    expect(r.byProduct[0]).toMatchObject({ buyers: 1, repeatBuyers: 0 });
  });

  it('並びは合計 g の多い順で、同じなら名前の順', () => {
    const r = run({
      orders: [
        order('261201-01', 'ろ', { grams: 100 }),
        order('261201-02', 'い', { grams: 100 }),
        order('261201-03', 'は', { grams: 300 }),
      ],
    });
    expect(r.byPerson.map((p) => p.name)).toEqual(['は', 'い', 'ろ']);
  });

  it('シナリオ: 段階の項目の平均は、量で重み付けする', () => {
    const o = order('261201-01', '岡本');
    const lines = [
      line(o, 'bA', 100, { values: { 焙煎度: 3 } }),
      line(o, 'bB', 300, { values: { 焙煎度: 5 } }),
    ];
    const r = run({ orders: [o], lines, products: BEANS });
    expect(personOf(r, '岡本').scaleAverages).toEqual({ 焙煎度: 4.5 });
  });

  it('段階の平均は、小数第1位に四捨五入する', () => {
    const o = order('261201-01', '岡本');
    const lines = [
      line(o, 'bA', 100, { values: { 焙煎度: 3 } }),
      line(o, 'bB', 100, { values: { 焙煎度: 4 } }),
      line(o, 'bC', 100, { values: { 焙煎度: 4 } }),
    ];
    expect(personOf(run({ orders: [o], lines }), '岡本').scaleAverages).toEqual({ 焙煎度: 3.7 });
  });

  it('段階の平均は、値が数の明細だけで割り、数の値がない項目は鍵を持たない', () => {
    const o = order('261201-01', '岡本');
    const lines = [
      line(o, 'bA', 100, { values: { 焙煎度: 2, 有機: true, 酸味: null } }),
      line(o, 'bB', 900, { values: {} }),
    ];
    const p = personOf(run({ orders: [o], lines }), '岡本');
    expect(p.scaleAverages).toEqual({ 焙煎度: 2 });
    expect(Object.keys(p.scaleAverages)).not.toContain('有機');
    expect(Object.keys(p.scaleAverages)).not.toContain('酸味');
  });

  it('シナリオ: 項目が増えても、集計に項目ぶんの列が加わる', () => {
    const o = order('261201-01', '岡本');
    const lines = [line(o, 'bA', 100, { values: { 焙煎度: 3, 産地: 2 } })];
    const p = personOf(run({ orders: [o], lines }), '岡本');
    expect(p.scaleAverages).toEqual({ 焙煎度: 3, 産地: 2 });
  });

  it('シナリオ: 選択式と有無の項目は、人ごとの集計に含めない', () => {
    const o = order('261201-01', '岡本');
    const lines = [
      line(o, 'bA', 300, { values: { 味わい: ['フルーティー', 'チョコ'], 有機: true, 焙煎度: 3 } }),
    ];
    const p = personOf(run({ orders: [o], lines }), '岡本');
    expect(p.scaleAverages).toEqual({ 焙煎度: 3 });
    expect(JSON.stringify(p)).not.toContain('フルーティー');
  });

  it('受け入れ基準: 後でメニューを直しても、段階の平均は変わらない', () => {
    const o = order('261201-01', '岡本');
    const lines = [
      line(o, 'bA', 100, { values: { 焙煎度: 3 } }),
      line(o, 'bB', 300, { values: { 焙煎度: 5 } }),
    ];
    const before = run({ orders: [o], lines, products: BEANS });
    const changed = BEANS.map((b) => product(b.id, b.name, { values: { 焙煎度: 1 } }));
    const after = run({ orders: [o], lines, products: changed });
    expect(after.byPerson[0]?.scaleAverages).toEqual(before.byPerson[0]?.scaleAverages);
    expect(after.byPerson[0]?.scaleAverages).toEqual({ 焙煎度: 4.5 });
  });
});

describe('名寄せと人の束ね', () => {
  it('シナリオ: 確認に ☑ が付いた行だけ、集計に使う名前で束ねる', () => {
    const orders = [
      order('261201-01', '岡本', { grams: 100 }),
      order('261202-01', '岡本太郎', { grams: 200 }),
      order('261203-01', 'おかもと', { grams: 50 }),
    ];
    const customers = [
      customer('岡本太郎', { mergedName: '岡本', confirmed: true }),
      customer('おかもと', { mergedName: 'おかもと', confirmed: false }),
    ];
    const r = run({ orders, customers });
    expect(r.byPerson.map((p) => [p.name, p.orderCount])).toEqual([
      ['岡本', 2],
      ['おかもと', 1],
    ]);
  });

  it.each(['', '　', ' '])(
    '確認済みの行の集計に使う名前が空欄（%j）なら、注文の名前の人として集計する',
    (blank) => {
      const r = run({
        orders: [order('261201-01', '岡本太郎', { grams: 100 })],
        customers: [customer('岡本太郎', { mergedName: blank, confirmed: true })],
      });
      expect(r.byPerson.map((p) => p.name)).toEqual(['岡本太郎']);
    },
  );

  it('集計に使う名前の前後の空白は除いて束ねる', () => {
    const r = run({
      orders: [order('261201-01', '岡本'), order('261202-01', '岡本太郎')],
      customers: [customer('岡本太郎', { mergedName: '　岡本 ', confirmed: true })],
    });
    expect(r.byPerson.map((p) => [p.name, p.orderCount])).toEqual([['岡本', 2]]);
  });

  it('確認に ☑ がない行は、集計に使う名前が別でも、注文の名前のまま1人として扱う', () => {
    const r = run({
      orders: [order('261201-01', '岡本太郎')],
      customers: [customer('岡本太郎', { mergedName: '岡本', confirmed: false })],
    });
    expect(r.byPerson.map((p) => p.name)).toEqual(['岡本太郎']);
  });

  it('シナリオ: 端末ID だけでは、確認なしに束ねない（別の人として扱う）', () => {
    const orders = [
      order('261201-01', 'あいう', { deviceId: 'dev-1', grams: 100 }),
      order('261202-01', 'zzz', { deviceId: 'dev-1', grams: 100 }),
    ];
    const customers = buildCustomerRows([], orders);
    const r = run({ orders, customers });
    expect(r.byPerson.map((p) => p.name).sort()).toEqual(['zzz', 'あいう']);
  });

  it('束ねた人は、ハートも2回以上買ったかも、まとめて数える', () => {
    const o1 = order('261201-01', '岡本', { receivedAt: at('2026-12-01'), favoriteIds: ['bA'] });
    const o2 = order('261210-01', '岡本太郎', {
      receivedAt: at('2026-12-10'),
      favoriteIds: ['bA'],
    });
    const customers = [customer('岡本太郎', { mergedName: '岡本', confirmed: true })];
    const lines = [line(o1, 'bA', 100), line(o2, 'bA', 100)];
    const r = run({ orders: [o1, o2], lines, customers, products: BEANS });
    expect(beanOf(r, 'A豆')).toMatchObject({ buyers: 1, repeatBuyers: 1, hearts: 1 });
  });
});

describe('豆ごと', () => {
  it('シナリオ: 豆ごとに、注文 g、人数、2回以上買った人数が出る', () => {
    const p1 = order('261201-01', 'P', { receivedAt: at('2026-12-01') });
    const p2 = order('261205-01', 'P', { receivedAt: at('2026-12-05') });
    const q1 = order('261206-01', 'Q', { receivedAt: at('2026-12-06') });
    const lines = [line(p1, 'bA', 100), line(p2, 'bA', 200), line(q1, 'bA', 300)];
    const r = run({ orders: [p1, p2, q1], lines, products: BEANS });
    expect(beanOf(r, 'A豆')).toMatchObject({ grams: 600, buyers: 2, repeatBuyers: 1 });
  });

  it('同じ注文の中の同じ豆の2行は、1回として数える', () => {
    const p1 = order('261201-01', 'P');
    const lines = [line(p1, 'bA', 100), line(p1, 'bA', 100)];
    const r = run({ orders: [p1], lines, products: BEANS });
    expect(beanOf(r, 'A豆')).toMatchObject({ grams: 200, buyers: 1, repeatBuyers: 0 });
  });

  it('シナリオ: 豆ごとの表は、豆の ID で束ね、豆名は豆タブの今の名前を出す', () => {
    const o1 = order('261101-01', 'P', { receivedAt: at('2026-11-01') });
    const o2 = order('261201-01', 'Q', { receivedAt: at('2026-12-01') });
    const lines = [
      line(o1, 'b01', 100, { productName: 'ケニア' }),
      line(o2, 'b01', 200, { productName: 'ケニア' }),
    ];
    const r = run({ orders: [o1, o2], lines, products: [product('b01', 'ケニア AA')] });
    expect(r.byProduct).toHaveLength(1);
    expect(r.byProduct[0]).toMatchObject({ productName: 'ケニア AA', grams: 300 });
  });

  it('豆タブにない ID は、一番新しい注文明細の豆名を出し、それもなければ ID を出す', () => {
    const o1 = order('261101-01', 'P', { receivedAt: at('2026-11-01') });
    const o2 = order('261201-01', 'P', {
      receivedAt: at('2026-12-01'),
      favoriteIds: ['h9'],
    });
    const lines = [
      line(o1, 'x1', 100, { productName: '古い名前' }),
      line(o2, 'x1', 100, { productName: '新しい名前' }),
    ];
    const r = run({ orders: [o1, o2], lines });
    expect(r.byProduct.map((b) => b.productName).sort()).toEqual(['h9', '新しい名前'].sort());
  });

  it('シナリオ: ハートの数は、各人の最新の注文で届いたハートを数える', () => {
    const p1 = order('261201-01', 'P', { receivedAt: at('2026-12-01'), favoriteIds: ['bA'] });
    const p2 = order('261210-01', 'P', { receivedAt: at('2026-12-10'), favoriteIds: ['bA'] });
    const r = run({ orders: [p1, p2], products: BEANS });
    expect(beanOf(r, 'A豆').hearts).toBe(1);
  });

  it('ハートの数は、人ごとに数え、最新の注文に付いていない豆は数えない', () => {
    const p1 = order('261201-01', 'P', { receivedAt: at('2026-12-01'), favoriteIds: ['bA'] });
    const p2 = order('261210-01', 'P', { receivedAt: at('2026-12-10'), favoriteIds: ['bB'] });
    const q1 = order('261211-01', 'Q', { receivedAt: at('2026-12-11'), favoriteIds: ['bA', 'bB'] });
    const r = run({ orders: [p1, p2, q1], products: BEANS });
    expect(beanOf(r, 'A豆').hearts).toBe(1);
    expect(beanOf(r, 'B豆').hearts).toBe(2);
  });

  it('最新の注文の日時が同じなら、受付番号の大きい方を最新とする', () => {
    const when = at('2026-12-10');
    const p1 = order('261210-01', 'P', { receivedAt: when, favoriteIds: ['bA'] });
    const p2 = order('261210-02', 'P', { receivedAt: when, favoriteIds: ['bB'] });
    for (const input of [
      [p1, p2],
      [p2, p1],
    ]) {
      const r = run({ orders: input, products: BEANS });
      expect(personOf(r, 'P').favorites).toEqual(['B豆']);
      expect(beanOf(r, 'B豆').hearts).toBe(1);
    }
  });

  it('期間の外の注文のハートは数えない', () => {
    const old = order('261001-01', 'P', { receivedAt: at('2026-10-01'), favoriteIds: ['bA'] });
    const r = run({ orders: [old], products: BEANS, period: '直近4週' });
    expect(r.byProduct).toEqual([]);
  });

  it('並びは注文 g の多い順で、同じなら豆の ID の順', () => {
    const o = order('261201-01', 'P');
    const lines = [line(o, 'bC', 100), line(o, 'bB', 100), line(o, 'bA', 300)];
    const r = run({ orders: [o], lines, products: BEANS });
    expect(r.byProduct.map((b) => b.productName)).toEqual(['A豆', 'B豆', 'C豆']);
  });
});

describe('週ごと', () => {
  it('シナリオ: 週ごとの注文件数、合計金額、合計 g を出す', () => {
    const orders = [
      order('261207-01', 'P', { receivedAt: at('2026-12-07'), total: 1500, grams: 200 }),
      order('261209-01', 'Q', { receivedAt: at('2026-12-09'), total: 2000, grams: 300 }),
      order('261214-01', 'R', { receivedAt: at('2026-12-14'), total: 800, grams: 100 }),
    ];
    const r = run({ orders });
    expect(r.byWeek).toEqual([
      { weekStartedOn: '2026-12-07', orderCount: 2, total: 3500, grams: 500 },
      { weekStartedOn: '2026-12-14', orderCount: 1, total: 800, grams: 100 },
    ]);
  });

  it('週は月曜始まりで、日曜は前の週に入り、月曜 0 時は次の週に入る', () => {
    const orders = [
      order('261122-01', 'P', { receivedAt: at('2026-11-22', '23:59:59') }),
      order('261123-01', 'P', { receivedAt: at('2026-11-23', '00:00:00') }),
    ];
    expect(run({ orders, today: '2026-11-23' }).byWeek.map((w) => w.weekStartedOn)).toEqual([
      '2026-11-16',
      '2026-11-23',
    ]);
  });

  it('注文のない週は、0 の行として出し、古い週から順に並べる', () => {
    const orders = [
      order('261207-01', 'P', { receivedAt: at('2026-12-08'), total: 100, grams: 10 }),
      order('261123-01', 'P', { receivedAt: at('2026-11-24'), total: 200, grams: 20 }),
    ];
    expect(run({ orders, today: '2026-12-08' }).byWeek).toEqual([
      { weekStartedOn: '2026-11-23', orderCount: 1, total: 200, grams: 20 },
      { weekStartedOn: '2026-11-30', orderCount: 0, total: 0, grams: 0 },
      { weekStartedOn: '2026-12-07', orderCount: 1, total: 100, grams: 10 },
    ]);
  });

  const weeksOf = (r: ReturnType<typeof run>) => r.byWeek.map((w) => w.weekStartedOn);

  it('直近N週は、期間の始まりの週から今日を含む週まで、注文のない週も 0 件で出し、行の数はちょうど N になる', () => {
    const o = order('261201-01', 'P', { receivedAt: at('2026-12-01'), total: 100, grams: 10 });
    const r = run({ orders: [o], period: '直近4週' });
    expect(weeksOf(r)).toEqual(['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14']);
    expect(r.byWeek[3]).toEqual({ weekStartedOn: '2026-12-14', orderCount: 0, total: 0, grams: 0 });
  });

  it('今日が月曜で今週にまだ注文がなくても、直近4週は4行で最後は今週の 0 件', () => {
    const o = order('261201-01', 'P', { receivedAt: at('2026-12-01') });
    const r = run({ orders: [o], period: '直近4週', today: '2026-12-14' });
    expect(weeksOf(r)).toEqual(['2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14']);
    expect(r.byWeek[3]?.orderCount).toBe(0);
  });

  it('期間の初めの週に注文がなくても、直近4週は4行', () => {
    const o = order('261215-01', 'P', { receivedAt: at('2026-12-15') });
    expect(run({ orders: [o], period: '直近4週' }).byWeek).toHaveLength(4);
  });

  it('期間が空と全期間のときは、最初の注文の週から今日を含む週まで出す', () => {
    const o = order('261124-01', 'P', { receivedAt: at('2026-11-24') });
    for (const period of ['', '全期間'] as const) {
      expect(weeksOf(run({ orders: [o], period }))).toEqual([
        '2026-11-23',
        '2026-11-30',
        '2026-12-07',
        '2026-12-14',
      ]);
    }
  });

  it('期間の中に注文が0件なら、週ごとは空の配列のまま', () => {
    const old = order('261001-01', 'P', { receivedAt: at('2026-10-01') });
    expect(run({ orders: [old], period: '直近4週' }).byWeek).toEqual([]);
  });
});

describe('期間とキャンセル', () => {
  it('シナリオ: キャンセルの注文は集計から除く', () => {
    const ok = order('261201-01', 'P', { receivedAt: at('2026-12-01'), grams: 100, total: 500 });
    const ng = order('261202-01', 'P', {
      receivedAt: at('2026-12-02'),
      grams: 900,
      total: 9000,
      status: 'キャンセル',
      favoriteIds: ['bB'],
    });
    const lines = [line(ok, 'bA', 100), line(ng, 'bB', 900)];
    const r = run({ orders: [ok, ng], lines, products: BEANS, today: '2026-12-01' });
    expect(personOf(r, 'P')).toMatchObject({
      orderCount: 1,
      grams: 100,
      lastOrderedOn: '2026-12-01',
    });
    expect(r.byProduct.map((b) => b.productName)).toEqual(['A豆']);
    expect(r.byWeek).toEqual([
      { weekStartedOn: '2026-11-30', orderCount: 1, total: 500, grams: 100 },
    ]);
  });

  it('キャンセルのみの注文は、集計がすべて空になる', () => {
    const ng = order('261202-01', 'P', { status: 'キャンセル', favoriteIds: ['bA'] });
    const r = run({ orders: [ng], lines: [line(ng, 'bA', 100)], products: BEANS });
    expect(r).toEqual({ byProduct: [], byWeek: [], byPerson: [] });
  });

  it('注文に見つからない受付番号の明細は無視する', () => {
    const o = order('261201-01', 'P');
    const stray = order('999999-01', 'P');
    const r = run({ orders: [o], lines: [line(stray, 'bA', 500)], products: BEANS });
    expect(r.byProduct).toEqual([]);
    expect(personOf(r, 'P').topProducts).toEqual([]);
  });

  it('シナリオ: 期間を指定すると、その期間の注文だけを集計する', () => {
    const inside = order('261201-01', 'P', { receivedAt: at('2026-12-01'), grams: 100 });
    const outside = order('261001-01', 'Q', { receivedAt: at('2026-10-01'), grams: 900 });
    const r = run({ orders: [inside, outside], period: '直近4週' });
    expect(r.byPerson.map((p) => p.name)).toEqual(['P']);
    expect(r.byWeek.map((w) => w.grams)).toEqual([0, 100, 0, 0]);
  });

  it('期間の端は、始まりの月曜 0 時ちょうどを含み、その前の日曜は含まない', () => {
    // 今日 2026-12-18 の直近4週は 2026-11-23（月）以降
    const edge = order('261123-01', 'P', { receivedAt: at('2026-11-23', '00:00:00') });
    const before = order('261122-01', 'Q', { receivedAt: at('2026-11-22', '23:59:59') });
    const r = run({ orders: [edge, before], period: '直近4週' });
    expect(r.byPerson.map((p) => p.name)).toEqual(['P']);
  });

  it('直近12週は、今日を含む週の月曜から11週さかのぼった月曜以降', () => {
    const edge = order('260928-01', 'P', { receivedAt: at('2026-09-28') });
    const before = order('260927-01', 'Q', { receivedAt: at('2026-09-27') });
    const r = run({ orders: [edge, before], period: '直近12週' });
    expect(r.byPerson.map((p) => p.name)).toEqual(['P']);
  });

  it('期間が空と全期間のときは、期間で絞らない', () => {
    const old = order('250101-01', 'P', { receivedAt: at('2025-01-01') });
    expect(run({ orders: [old], period: '' }).byPerson).toHaveLength(1);
    expect(run({ orders: [old], period: '全期間' }).byPerson).toHaveLength(1);
  });

  it('日付は受付日時の先頭10文字で決め、日本時間の日付がそのまま使われる', () => {
    const o = order('261214-01', 'P', { receivedAt: '2026-12-14T00:30:00+09:00' });
    const r = run({ orders: [o] });
    expect(r.byWeek[0]?.weekStartedOn).toBe('2026-12-14');
    expect(r.byPerson[0]?.lastOrderedOn).toBe('2026-12-14');
  });

  it('シナリオ: 注文が0件のとき、集計は空になる', () => {
    expect(run({})).toEqual({ byProduct: [], byWeek: [], byPerson: [] });
  });

  it('提案の欄を作らない（人ごとの行は決まった欄だけを持つ）', () => {
    const o = order('261201-01', 'P');
    const keys = Object.keys(run({ orders: [o] }).byPerson[0] ?? {}).sort();
    expect(keys).toEqual(
      [
        'name',
        'orderCount',
        'lastOrderedOn',
        'grams',
        'topProducts',
        'favorites',
        'scaleAverages',
      ].sort(),
    );
  });
});
