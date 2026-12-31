// DB タブと注文明細タブに書く行の組み立て（T4-4。#29）。純粋関数。
import { describe, expect, it } from 'vitest';
import { A, B, D, UUID } from '../../../test/helpers/order-fixtures';
import { orderCatalog, orderOf } from '../../../test/helpers/order-book';
import { validateOrder } from '../../shared/order-validation';
import type { OrderLineRow } from '../../shared/types';
import { buildOrderRows, summaryOf } from './rows';

const RECEIVED = '2026-11-21T00:30:00+09:00';

/** validateOrder が整えた注文と金額から、行を作る */
function rowsFor(
  overrides: Parameters<typeof orderOf>[0],
  catalogOptions: Parameters<typeof orderCatalog>[0] = {},
) {
  const catalog = orderCatalog(catalogOptions);
  const validated = validateOrder(orderOf(overrides), catalog);
  if (!validated.ok) throw new Error(`検証が通らない: ${validated.message}`);
  return buildOrderRows({
    order: validated.order,
    catalog,
    totals: validated,
    orderNo: '261121-01',
    receivedAt: RECEIVED,
  });
}

const lineOf = (overrides: Partial<OrderLineRow>): OrderLineRow => ({
  orderNo: '261121-01',
  receivedAt: RECEIVED,
  name: '岡本',
  productId: A,
  productName: 'ケニア',
  grams: 100,
  price100g: 500,
  lineTotal: 500,
  values: {},
  category: 'STANDARD',
  choices: {},
  choicesFee: 0,
  ...overrides,
});

describe('シナリオ: 正しい注文が記録され、受付番号と金額が返る', () => {
  const built = () =>
    rowsFor({
      name: '岡本',
      delivery: '郵送',
      note: 'よろしく',
      lines: [
        { productId: A, grams: 200 },
        { productId: B, grams: 100 },
      ],
      favorites: [A],
      deviceId: UUID,
    });

  it('注文の行は、受付番号、受付日時、名前、受け取り方法、金額、量、備考、リクエストID、端末ID を持ち、状態は新規', () => {
    expect(built().order).toMatchObject({
      status: '新規',
      paymentConfirmed: false,
      orderNo: '261121-01',
      receivedAt: RECEIVED,
      name: '岡本',
      delivery: '郵送',
      subtotal: 1600,
      shipping: 300,
      total: 1900,
      grams: 300,
      note: 'よろしく',
      requestId: orderOf().requestId,
      deviceId: UUID,
    });
  });

  it('注文明細は豆ごとに1行で、豆名、100gあたり価格、小計、項目の値が注文時点のまま残る', () => {
    expect(built().lines).toHaveLength(2);
    expect(built().lines[0]).toMatchObject({
      orderNo: '261121-01',
      receivedAt: RECEIVED,
      name: '岡本',
      productId: A,
      productName: 'ケニア',
      grams: 200,
      price100g: 500,
      lineTotal: 1000,
      values: { 焙煎度: 4, タグ: ['ナッツ'] },
    });
    expect(built().lines[1]).toMatchObject({
      productId: B,
      productName: 'エチオピア',
      grams: 100,
      price100g: 600,
      lineTotal: 600,
    });
  });

  it('注文明細の小計の和が、注文の豆代と同じになる（明細ごとに四捨五入）', () => {
    const sum = built().lines.reduce((n, l) => n + l.lineTotal, 0);
    expect(sum).toBe(built().order.subtotal);
  });
});

describe('シナリオ: 豆の価格が豆ごとに決まっているときはそれを使う', () => {
  it('コロンビア（STANDARD カテゴリで、豆の価格 700円）を 100g 注文すると、100gあたり価格 700円、小計 700円', () => {
    const built = rowsFor({ lines: [{ productId: D, grams: 100 }] });
    expect(built.lines[0]).toMatchObject({ price100g: 700, lineTotal: 700 });
    expect(built.order.subtotal).toBe(700);
  });
});

describe('シナリオ: 選んだ候補と料金が注文明細に残り、金額に入る', () => {
  const built = () =>
    rowsFor(
      { lines: [{ productId: A, grams: 200, choices: { 挽き方: '中挽き' } }] },
      { choices: true },
    );

  it('注文明細に、カテゴリ、選んだ候補（初期値から変えたものだけ）、選択肢の料金が書かれる', () => {
    expect(built().lines[0]).toMatchObject({
      category: 'STANDARD',
      choices: { 挽き方: '中挽き' },
      choicesFee: 50,
      lineTotal: 1050,
    });
    expect(built().order.subtotal).toBe(1050);
  });

  it('何も選ばなかった明細は、選択肢が空で、初期値の候補の料金（0円）が選択肢の料金になる', () => {
    const none = rowsFor({ lines: [{ productId: A, grams: 100 }] }, { choices: true });
    expect(none.lines[0]).toMatchObject({ choices: {}, choicesFee: 0 });
  });

  it('注文時の選択肢のないメニューでは、選択肢は空、選択肢の料金は 0', () => {
    const none = rowsFor({ lines: [{ productId: A, grams: 100 }] });
    expect(none.lines[0]).toMatchObject({ choices: {}, choicesFee: 0 });
  });
});

describe('注文時点のカテゴリを記録する', () => {
  it('カテゴリの名前を、豆のカテゴリから注文明細に書く', () => {
    const built = rowsFor({
      lines: [
        { productId: A, grams: 100 },
        { productId: B, grams: 100 },
      ],
    });
    expect(built.lines.map((l) => l.category)).toEqual(['STANDARD', 'SPECIAL']);
  });
});

describe('シナリオ: 豆代が送料無料になる豆代以上なら送料は 0円になる', () => {
  it('郵送で豆代が 3000円（送料無料になる豆代と同じ）なら、注文の行の送料は 0、合計は 3000', () => {
    const built = rowsFor(
      {
        delivery: '郵送',
        lines: [
          { productId: D, grams: 300 },
          { productId: B, grams: 150 },
        ],
      },
      { freeShippingFrom: 3000 },
    );
    expect(built.order).toMatchObject({ subtotal: 3000, shipping: 0, total: 3000 });
  });
});

describe('シナリオ: 手渡しなら送料がかからない', () => {
  it('手渡しで 100g を注文すると、注文の行の送料は 0', () => {
    const built = rowsFor({ delivery: '手渡し' });
    expect(built.order).toMatchObject({ shipping: 0, total: 500 });
  });
});

describe('シナリオ: お気に入りは公開中の豆の ID だけが残る', () => {
  it('お気に入りの豆の名前と ID が、順を保って入る', () => {
    const built = rowsFor({ favorites: [B, A] });
    expect(built.order.favoriteNames).toEqual(['エチオピア', 'ケニア']);
    expect(built.order.favoriteIds).toEqual([B, A]);
  });
});

describe('シナリオ: お気に入りがないとき、お気に入りの豆の ID の列は空になる', () => {
  it('お気に入りが空なら、名前も ID も空の配列', () => {
    const built = rowsFor({ favorites: [] });
    expect(built.order.favoriteNames).toEqual([]);
    expect(built.order.favoriteIds).toEqual([]);
  });
});

describe('シナリオ: DB タブの明細の文字列の括弧の中は「・」で区切る', () => {
  it('挽き方 中挽き、袋 袋あり の明細は「ケニア 100g（中挽き・袋あり）」', () => {
    expect(
      summaryOf([lineOf({ choices: { 挽き方: '中挽き', 袋: '袋あり' }, choicesFee: 80 })]),
    ).toBe('ケニア 100g（中挽き・袋あり）');
  });
});

describe('シナリオ: 正しい注文が記録され、受付番号と金額が返る（明細の文字列）', () => {
  it('DB タブの明細は、豆ごとの表示を「、」で区切った文字列で、初期値のままの候補は出さない', () => {
    expect(
      summaryOf([
        lineOf({ choices: { 挽き方: '中挽き', 袋: '袋あり' } }),
        lineOf({ productName: 'エチオピア', grams: 200 }),
      ]),
    ).toBe('ケニア 100g（中挽き・袋あり）、エチオピア 200g');
  });

  it('明細が1件で選択肢がなければ、括弧を付けない', () => {
    expect(summaryOf([lineOf({})])).toBe('ケニア 100g');
  });

  it('括弧の中は、選んだ候補の値だけ（選択肢の名前は入れない）。choices のキーの並びのまま', () => {
    expect(summaryOf([lineOf({ choices: { 袋: '袋あり', 挽き方: '中挽き' } })])).toBe(
      'ケニア 100g（袋あり・中挽き）',
    );
  });
});

describe('シナリオ: 選んだ候補と料金が注文明細に残り、金額に入る（明細の文字列）', () => {
  it('DB タブの明細の文字列に「（中挽き）」が入る', () => {
    expect(
      summaryOf([lineOf({ grams: 200, choices: { 挽き方: '中挽き' }, choicesFee: 50 })]),
    ).toContain('（中挽き）');
  });
});
