// placeOrder（T4-4。#29）。正常注文・価格・送料・受付番号・選択候補・お気に入り・端末ID・注文読み取りのテスト。
// 検証・境界値は place-order-validation.test.ts、再送・ロックは place-order-idempotency.test.ts、メール通知と失敗記録は place-order-mail.test.ts に分けている。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEVICE_ID,
  NOW_JST_1121_ISO,
  columnOf,
  dbRowOf,
  dbRows,
  lineRows,
  orderBook,
  orderCatalog,
  orderOf,
  uuidOf,
} from '../../../test/helpers/order-book';
import { A, B, C, D } from '../../../test/helpers/order-fixtures';
import { MESSAGES, run, succeeded } from '../../../test/helpers/place-order';
import { readOrderLineChoices } from '../../shared/order-line';
import type { OrderRequest } from '../../shared/types';
import { TABS } from '../sheets/schema';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 正しい注文が記録され、受付番号と金額が返る', () => {
  const order = () =>
    orderOf({
      name: '岡本',
      delivery: '郵送',
      lines: [
        { productId: A, grams: 200 },
        { productId: B, grams: 100 },
      ],
    });

  it('結果は成功で、豆代 1600円、送料 300円、合計 1900円、合計 300g と受付番号が返る', () => {
    orderBook();
    const result = run(order());
    expect(result).toEqual({
      ok: true,
      orderNo: '261121-01',
      subtotal: 1600,
      shipping: 300,
      total: 1900,
      grams: 300,
    });
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it('DB タブに1行、注文明細タブに2行が書かれ、DB タブの状態は新規、受付日時は日本時間', () => {
    const gas = orderBook();
    run(order());
    const rows = dbRows(gas);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      状態: '新規',
      受付番号: '261121-01',
      受付日時: NOW_JST_1121_ISO,
      名前: '岡本',
      受け取り方法: '郵送',
      豆代: '1600',
      送料: '300',
      合計: '1900',
      合計g: '300',
      リクエストID: uuidOf(1),
      端末ID: DEVICE_ID,
    });
    expect(lineRows(gas)).toHaveLength(2);
  });

  it('注文明細に、豆名、100gあたり価格、項目の値が注文時点のまま残る', () => {
    const gas = orderBook();
    run(order());
    const [first, second] = lineRows(gas);
    expect(first).toMatchObject({
      受付番号: '261121-01',
      受付日時: NOW_JST_1121_ISO,
      名前: '岡本',
      豆ID: A,
      豆名: 'ケニア',
      量g: '200',
      '100g価格': '500',
      小計: '1000',
    });
    expect(JSON.parse(first!['項目の値']!)).toEqual({ 焙煎度: 4, タグ: ['ナッツ'] });
    expect(second).toMatchObject({
      豆ID: B,
      豆名: 'エチオピア',
      量g: '100',
      '100g価格': '600',
      小計: '600',
    });
  });

  it('DB タブの明細は、「、」で区切った表示用の文字列で書かれる', () => {
    const gas = orderBook();
    run(order());
    expect(dbRows(gas)[0]!['明細']).toBe('ケニア 200g、エチオピア 100g');
  });

  it('受付番号の列は、日付や数に変えられないよう、書式を文字にして書く', () => {
    const gas = orderBook();
    run(order());
    expect(gas.tab('DB')!.numberFormat(2, columnOf('DB', '受付番号'))).toBe('@');
  });

  it('同じ注文が、結果をキャッシュに6時間置く（名前などの入力は置かない）', () => {
    const gas = orderBook();
    gas.resetRecords();
    const result = succeeded(run(order()));
    const puts = gas.cachePuts.filter((p) => !p.key.startsWith('OUCA_M_CATALOG'));
    expect(puts).toHaveLength(1);
    expect(puts[0]!.seconds).toBe(21600);
    expect(puts[0]!.key.length).toBeLessThanOrEqual(250);
    expect(puts[0]!.value).toContain(result.orderNo);
    expect(puts[0]!.value).not.toContain('岡本');
  });
});

describe('シナリオ: 豆の価格が豆ごとに決まっているときはそれを使う', () => {
  it('STANDARD カテゴリ（500円）の豆に、100g価格 700円が入っていれば、100g の豆代は 700円', () => {
    const gas = orderBook();
    const result = succeeded(run(orderOf({ lines: [{ productId: D, grams: 100 }] })));
    expect(result.subtotal).toBe(700);
    expect(lineRows(gas)[0]).toMatchObject({ '100g価格': '700', 小計: '700' });
  });
});

describe('シナリオ: 手渡しなら送料がかからない', () => {
  it('手渡しで 100g を注文すると、送料は 0円', () => {
    const gas = orderBook();
    const result = succeeded(run(orderOf({ delivery: '手渡し' })));
    expect(result).toMatchObject({ shipping: 0, total: 500 });
    expect(dbRows(gas)[0]).toMatchObject({ 送料: '0', 合計: '500' });
  });
});

describe('シナリオ: 受付番号は日本時間の日付とその日の連番になる', () => {
  it('日本時間で 2026年11月21日 00:30（UTC では 11月20日）で、この日の注文がまだなければ「261121-01」', () => {
    orderBook();
    expect(succeeded(run(orderOf(), new Date('2026-11-20T15:30:00Z'))).orderNo).toBe('261121-01');
  });

  it('ほかの日の注文だけがあるときも、この日は 01 から始まる', () => {
    orderBook({ dbRows: [dbRowOf({ 受付番号: '261120-07', リクエストID: uuidOf(90) })] });
    expect(succeeded(run(orderOf())).orderNo).toBe('261121-01');
  });
});

describe('シナリオ: 同じ日の2件目の注文は連番が進む', () => {
  const existing = (...nos: string[]) =>
    nos.map((no, i) => dbRowOf({ 受付番号: no, リクエストID: uuidOf(90 + i) }));

  it('2026年11月21日の注文が2件あれば「261121-03」', () => {
    orderBook({ dbRows: existing('261121-01', '261121-02') });
    expect(succeeded(run(orderOf())).orderNo).toBe('261121-03');
  });

  it('続けて2件送ると、01、02 と進む', () => {
    orderBook();
    expect(succeeded(run(orderOf({ requestId: uuidOf(1) }))).orderNo).toBe('261121-01');
    expect(succeeded(run(orderOf({ requestId: uuidOf(2) }))).orderNo).toBe('261121-02');
  });

  it('オーナーが行を消して件数と最大が違っても（01 と 03 の2件）、最大に1を足して「261121-04」。行の並びが前後していても同じ', () => {
    orderBook({ dbRows: existing('261121-03', '261121-01') });
    expect(succeeded(run(orderOf())).orderNo).toBe('261121-04');
  });

  it('99件目の次は桁を増やして「261121-100」', () => {
    orderBook({ dbRows: existing('261121-99') });
    expect(succeeded(run(orderOf())).orderNo).toBe('261121-100');
  });
});

describe('シナリオ: お気に入りは公開中の豆の ID だけが残る', () => {
  it('公開中の豆の ID 2件と、存在しない ID 1件を送ると、DB タブのお気に入りは公開中の豆の名前の2件、豆の ID の列は2件の ID を改行で区切る', () => {
    const gas = orderBook();
    run(orderOf({ favorites: [A, 'no-such-bean', C] }));
    const row = dbRows(gas)[0]!;
    expect(row['お気に入り']).toBe('ケニア、ブラジル');
    expect(row['お気に入りの豆の ID']).toBe(`${A}\n${C}`);
  });
});

describe('シナリオ: お気に入りがないとき、お気に入りの豆の ID の列は空になる', () => {
  it('favorites が空なら、お気に入りも、お気に入りの豆の ID の列も空', () => {
    const gas = orderBook();
    run(orderOf({ favorites: [] }));
    expect(dbRows(gas)[0]).toMatchObject({ お気に入り: '', 'お気に入りの豆の ID': '' });
  });
});

describe('シナリオ: 端末ID が UUID の形でなければ空にして記録する', () => {
  it('端末ID に「abc」を入れて注文を送ると、注文は成功し、記録される端末ID は空になる', () => {
    const gas = orderBook();
    expect(run(orderOf({ deviceId: 'abc' })).ok).toBe(true);
    expect(dbRows(gas)[0]!['端末ID']).toBe('');
  });
});

describe('シナリオ: 選んだ候補と料金が注文明細に残り、金額に入る', () => {
  const grind = (): OrderRequest['lines'] => [
    { productId: A, grams: 200, choices: { 挽き方: '中挽き' } },
  ];

  it('STANDARD（500円）の豆を 200g、挽き方 中挽き、手渡しで注文すると、結果は成功で、豆代 1050円が返る', () => {
    orderBook({ catalog: orderCatalog({ choices: true }) });
    expect(succeeded(run(orderOf({ delivery: '手渡し', lines: grind() })))).toMatchObject({
      subtotal: 1050,
      shipping: 0,
      total: 1050,
    });
  });

  it('注文明細に、カテゴリ「STANDARD」、選んだ候補 中挽き、選択肢の料金 50円が書かれ、DB タブの明細の文字列に「（中挽き）」が入る', () => {
    const gas = orderBook({ catalog: orderCatalog({ choices: true }) });
    run(orderOf({ lines: grind() }));
    const line = lineRows(gas)[0]!;
    expect(line).toMatchObject({ カテゴリ: 'STANDARD', 選択肢の料金: '50', 小計: '1050' });
    expect(
      readOrderLineChoices({
        category: line['カテゴリ'],
        choices: line['選択肢'],
        choicesFee: line['選択肢の料金'],
      }),
    ).toEqual({ category: 'STANDARD', choices: { 挽き方: '中挽き' }, choicesFee: 50 });
    expect(dbRows(gas)[0]!['明細']).toContain('（中挽き）');
  });

  it('何も選ばなかった明細は、選んだ候補が空で、初期値の料金（0円）が選択肢の料金になる', () => {
    const gas = orderBook({ catalog: orderCatalog({ choices: true }) });
    run(orderOf());
    const line = lineRows(gas)[0]!;
    expect(
      readOrderLineChoices({ choices: line['選択肢'], choicesFee: line['選択肢の料金'] }),
    ).toMatchObject({
      choices: {},
      choicesFee: 0,
    });
    expect(dbRows(gas)[0]!['明細']).toBe('ケニア 100g');
  });
});

describe('シナリオ: DB タブの明細の文字列の括弧の中は「・」で区切る', () => {
  it('挽き方 中挽き、袋 袋あり で、STANDARD の豆を 100g 注文すると、明細の文字列に「100g（中挽き・袋あり）」が入る', () => {
    const gas = orderBook({ catalog: orderCatalog({ choices: true }) });
    run(
      orderOf({
        lines: [{ productId: A, grams: 100, choices: { 挽き方: '中挽き', 袋: '袋あり' } }],
      }),
    );
    expect(dbRows(gas)[0]!['明細']).toContain('100g（中挽き・袋あり）');
  });
});

describe('シナリオ: 豆代が送料無料になる豆代以上なら送料は 0円になる', () => {
  const heavy: OrderRequest['lines'] = [
    { productId: D, grams: 300 },
    { productId: B, grams: 150 },
  ];

  it('郵送の送料無料になる豆代が 3000円のとき、郵送で 豆代 3000円の注文を送ると、送料 0円、合計 3000円が返る', () => {
    const gas = orderBook({ catalog: orderCatalog({ freeShippingFrom: 3000 }) });
    expect(run(orderOf({ delivery: '郵送', lines: heavy }))).toMatchObject({
      ok: true,
      subtotal: 3000,
      shipping: 0,
      total: 3000,
    });
    expect(dbRows(gas)[0]).toMatchObject({ 送料: '0', 合計: '3000' });
    expect(gas.mails[0]!.body).toContain('送料: 0円');
  });

  it('送料無料になる豆代に1円足りないときは、送料がかかる', () => {
    orderBook({ catalog: orderCatalog({ freeShippingFrom: 3001 }) });
    expect(run(orderOf({ delivery: '郵送', lines: heavy }))).toMatchObject({
      shipping: 300,
      total: 3300,
    });
  });

  it('送料無料の判定には、選択肢の料金を含めた豆代を使う（豆の代金は 2850円で、選択肢の料金を足すと 3010円）', () => {
    orderBook({ catalog: orderCatalog({ choices: true, freeShippingFrom: 3000 }) });
    const choices = { 挽き方: '中挽き', 袋: '袋あり' };
    const withFee = run(
      orderOf({
        delivery: '郵送',
        lines: [
          { productId: D, grams: 300, choices },
          { productId: C, grams: 150, choices },
        ],
      }),
    );
    expect(withFee).toMatchObject({ subtotal: 3010, shipping: 0, total: 3010 });
    const without = run(
      orderOf({
        requestId: uuidOf(2),
        delivery: '郵送',
        lines: [
          { productId: D, grams: 300 },
          { productId: C, grams: 150 },
        ],
      }),
    );
    expect(without).toMatchObject({ subtotal: 2850, shipping: 300 });
  });
});

describe('注文の読み取り', () => {
  it('JSON の文字列でも、オブジェクトと同じ注文として受け取る', () => {
    const gas = orderBook();
    expect(run(JSON.stringify(orderOf())).ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
  });

  it('注文として読めない入力は、INVALID（読み取りの文言）を返し、キャッシュもロックもシートも使わない', () => {
    const gas = orderBook();
    for (const input of [
      undefined,
      null,
      5,
      'これは JSON ではない',
      {},
      { ...orderOf(), requestId: '' },
    ]) {
      expect(run(input), String(input)).toEqual({
        ok: false,
        code: 'INVALID',
        message: MESSAGES.read,
      });
    }
    expect(gas.cacheGets).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.sheetTouches).toEqual([]);
  });
});

// #259
describe('シナリオ: 下書きで削除した豆の注文を、公開中のメニューで受ける', () => {
  const NAME = 'シナリオ: 下書きで削除した豆の注文を、公開中のメニューで受ける';
  const headers = TABS.find((t) => t.name === '豆')!.columns.map((c) => c.header);
  const order = () =>
    orderOf({
      lines: [{ productId: A, grams: 200 }],
      favorites: [A],
    });

  it(`${NAME}（豆タブにその豆の行がなくても受け付け、注文明細に公開中のメニューの豆名、カテゴリ、価格、項目の値が入る）`, () => {
    const gas = orderBook();
    gas.addTab('豆', [headers]);
    gas.resetRecords();
    expect(run(order())).toMatchObject({ ok: true, subtotal: 1000, total: 1000 });
    expect(lineRows(gas)).toHaveLength(1);
    expect(lineRows(gas)[0]).toMatchObject({
      豆ID: A,
      豆名: 'ケニア',
      カテゴリ: 'STANDARD',
      '100g価格': '500',
      小計: '1000',
      項目の値: JSON.stringify({ 焙煎度: 4, タグ: ['ナッツ'] }),
    });
    expect(dbRows(gas)[0]).toMatchObject({ お気に入り: 'ケニア' });
  });

  it(`${NAME}（下書きで非表示にし、名前と価格を変えた豆も、公開中のメニューの値で受ける。豆タブを読まない）`, () => {
    const gas = orderBook();
    const draft: Record<string, unknown> = {
      ID: A,
      表示: false,
      名前: '下書きの名前',
      カテゴリ: 'SPECIAL',
      '100g価格': 9999,
    };
    gas.addTab('豆', [headers, headers.map((h) => draft[h] ?? '')]);
    gas.resetRecords();
    expect(run(order())).toMatchObject({ ok: true, subtotal: 1000 });
    expect(lineRows(gas)[0]).toMatchObject({ 豆名: 'ケニア', '100g価格': '500' });
    expect(gas.events.filter((e) => e.includes('豆'))).toEqual([]);
  });
});
