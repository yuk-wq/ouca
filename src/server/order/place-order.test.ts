// placeOrder（T4-4。#29）。テストダブルの GAS（SpreadsheetApp、LockService、CacheService、MailApp、TextFinder）で、注文を受けて記録する処理を確かめる。ダミーデータだけを使う。
// 金額と検証は src/shared/ の関数が決めるので、ここでは、結果とシートの記録に正しく通ることを確かめる（検証そのものの境界は order-validation.test.ts）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  DEVICE_ID,
  NOW_JST_1121,
  NOW_JST_1121_ISO,
  OWNER_MAIL,
  SERVER_VERSION,
  columnOf,
  dbRowOf,
  dbRows,
  errorRows,
  extraProductId,
  lineRows,
  maxLockDepth,
  orderBook,
  orderCatalog,
  orderOf,
  uuidOf,
} from '../../../test/helpers/order-book';
import { A, B, C, D, S } from '../../../test/helpers/order-fixtures';
import { ctxOf } from '../../../test/helpers/sheet-book';
import { readOrderLineChoices } from '../../shared/order-line';
import type { OrderRequest, OrderResult } from '../../shared/types';
import { COLOR_CODES } from '../sheets/schema';
import { placeOrder } from './place-order';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const run = (input: unknown, now: Date = NOW_JST_1121): OrderResult =>
  placeOrder(ctxOf(SERVER_VERSION), input, now);

/** 成功の結果であることを確かめて返す */
function succeeded(result: OrderResult) {
  if (!result.ok) throw new Error(`成功のはずが ${result.code}: ${result.message}`);
  return result;
}

const MESSAGES = {
  busy: 'ただいま注文が混み合っています。少し待ってから、もう一度注文してください。',
  changed: 'メニューが更新されました。内容を確認して、もう一度注文してください。',
  outdated: '画面が古くなっています。ページを開き直してから、もう一度注文してください。',
  closed: '現在、ご注文の受付を停止しています。再開まで、しばらくお待ちください。',
  read: '注文の内容を読み取れませんでした。ページを開き直して、もう一度注文してください。',
} as const;

/** ロックを取った後から外すまでの、シートの書き込みの呼び出し（イベントの文字） */
const eventsBetween = (gas: Gas, from: number, to: number) => gas.events.slice(from, to);

/** 注文のためにロックを取ったときの位置と、外したときの位置、flush の位置 */
function lockSpan(gas: Gas, nth = 0) {
  const lock = gas.events
    .map((e, i) => [e, i] as const)
    .filter(([e]) => e === 'lock:tryLock')
    .map(([, i]) => i);
  const release = gas.events
    .map((e, i) => [e, i] as const)
    .filter(([e]) => e === 'lock:releaseLock')
    .map(([, i]) => i);
  return {
    lock: lock[nth]!,
    release: release[nth]!,
    count: { lock: lock.length, release: release.length },
  };
}

const cellsWithFormula = (gas: Gas, tab: string, columns: number): string[] => {
  const t = gas.tab(tab)!;
  const out: string[] = [];
  for (let r = 1; r <= t.lastRow(); r++) {
    for (let c = 1; c <= columns; c++) if (t.formula(r, c) !== '') out.push(`${tab}:${r},${c}`);
  }
  return out;
};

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
    expect(JSON.parse(first!['項目の値']!)).toEqual({ 焙煎度: 4, 味わい: ['柑橘'] });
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

describe('シナリオ: 同じ requestId の再送は新しく記録せず、前回の結果を返す', () => {
  it('前回と同じ受付番号と金額が返り、DB タブの行も注文明細タブの行も増えない', () => {
    const gas = orderBook();
    const first = run(orderOf());
    const second = run(orderOf());
    expect(second).toEqual(first);
    expect(dbRows(gas)).toHaveLength(1);
    expect(lineRows(gas)).toHaveLength(1);
  });

  it('キャッシュにあれば、ロックもシートの書き込みも検索もしない', () => {
    const gas = orderBook();
    run(orderOf());
    gas.resetRecords();
    run(orderOf());
    expect(gas.lockCalls).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.events.filter((e) => e.startsWith('textfinder:'))).toEqual([]);
  });

  it('通知メールも2通目は送らない', () => {
    const gas = orderBook();
    run(orderOf());
    run(orderOf());
    expect(gas.mails).toHaveLength(1);
  });

  it('ロックが取れない状態でも、前回の結果があれば返す（BUSY にしない）', () => {
    const gas = orderBook();
    const first = run(orderOf());
    gas.config.lockAcquired = false;
    expect(run(orderOf())).toEqual(first);
  });

  it('requestId が違えば、別の注文として記録する', () => {
    const gas = orderBook();
    run(orderOf({ requestId: uuidOf(1) }));
    run(orderOf({ requestId: uuidOf(2) }));
    expect(dbRows(gas)).toHaveLength(2);
  });
});

describe('シナリオ: キャッシュが消えていても requestId の重複を見つける', () => {
  /** 前回の注文を記録し、キャッシュを空にする */
  function afterCacheLost(gas: Gas) {
    const first = run(
      orderOf({
        delivery: '郵送',
        lines: [
          { productId: A, grams: 200 },
          { productId: B, grams: 100 },
        ],
      }),
    );
    for (const key of gas.cacheKeys()) gas.cacheRemove(key);
    gas.resetRecords();
    return first;
  }

  it('DB タブにあるので、DB タブの行は増えず、前回と同じ受付番号と金額が返る', () => {
    const gas = orderBook();
    const first = afterCacheLost(gas);
    const again = run(
      orderOf({
        delivery: '郵送',
        lines: [
          { productId: A, grams: 200 },
          { productId: B, grams: 100 },
        ],
      }),
    );
    expect(again).toEqual(first);
    expect(dbRows(gas)).toHaveLength(1);
    expect(lineRows(gas)).toHaveLength(2);
    expect(gas.mails).toHaveLength(0);
  });

  it('リクエストID の列を TextFinder で探す', () => {
    const gas = orderBook();
    afterCacheLost(gas);
    run(orderOf());
    expect(gas.events.some((e) => e.startsWith('textfinder:DB:'))).toBe(true);
  });

  it('見つけた後は、受付番号の連番を進めず、シートに書かない', () => {
    const gas = orderBook();
    afterCacheLost(gas);
    run(orderOf());
    expect(gas.sheetWrites).toEqual([]);
  });

  it('リクエストID の一部だけが合う別の注文は、重複とみなさない', () => {
    const gas = orderBook({
      dbRows: [dbRowOf({ 受付番号: '261121-01', リクエストID: `${uuidOf(1)}-x` })],
    });
    expect(succeeded(run(orderOf())).orderNo).toBe('261121-02');
    expect(dbRows(gas)).toHaveLength(2);
  });
});

describe('シナリオ: ロックが取れないときは BUSY を返す', () => {
  it('別の注文の処理がロックを持っているとき、code が BUSY の結果が返り、DB タブの行は増えない', () => {
    const gas = orderBook();
    gas.config.lockAcquired = false;
    expect(run(orderOf())).toEqual({ ok: false, code: 'BUSY', message: MESSAGES.busy });
    expect(dbRows(gas)).toHaveLength(0);
    expect(lineRows(gas)).toHaveLength(0);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.mails).toHaveLength(0);
  });

  it('BUSY は結果として残さない。ロックが空いてから同じ requestId で送ると、記録される', () => {
    const gas = orderBook();
    gas.config.lockAcquired = false;
    run(orderOf());
    gas.config.lockAcquired = true;
    expect(succeeded(run(orderOf())).orderNo).toBe('261121-01');
    expect(dbRows(gas)).toHaveLength(1);
  });
});

describe('シナリオ: 公開中のメニューの受付中がオフなら CLOSED を返す', () => {
  it('code が CLOSED の結果が返り、記録されない', () => {
    const gas = orderBook({ catalog: orderCatalog({ accepting: false }) });
    expect(run(orderOf())).toEqual({ ok: false, code: 'CLOSED', message: MESSAGES.closed });
    expect(dbRows(gas)).toHaveLength(0);
    expect(gas.mails).toHaveLength(0);
  });
});

describe('まだ一度も公開していないとき', () => {
  it('公開済みのメニューがなければ、受付停止と同じ CLOSED を返し、記録しない', () => {
    const gas = orderBook({ rawServerSettings: '' });
    SpreadsheetApp.getActive()!.getSheetByName('_公開データ')!.getRange(1, 1, 1, 4).clearContent();
    for (const key of gas.cacheKeys()) gas.cacheRemove(key);
    expect(run(orderOf())).toEqual({ ok: false, code: 'CLOSED', message: MESSAGES.closed });
    expect(dbRows(gas)).toHaveLength(0);
  });
});

describe('シナリオ: 設定タブの下書きの受付中は、CLOSED の判定に使わない', () => {
  it('設定タブの受付中をオフにしたが公開していないとき、注文は受け付けられる。設定タブは読まない', () => {
    const gas = orderBook({ draftSettings: [['受付中', false]] });
    expect(run(orderOf()).ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
    expect(gas.events).not.toContain('read:設定');
  });
});

describe('シナリオ: 売り切れの豆を含むと SOLD_OUT を返す', () => {
  it('豆「ケニア」が売り切れのとき、code が SOLD_OUT で、productIds に「ケニア」の ID が入り、記録されない', () => {
    const catalog = orderCatalog();
    catalog.products.find((p) => p.id === A)!.soldOut = true;
    const gas = orderBook({ catalog });
    const result = run(orderOf({ lines: [{ productId: A, grams: 100 }] }));
    expect(result).toMatchObject({ ok: false, code: 'SOLD_OUT', productIds: [A] });
    expect(dbRows(gas)).toHaveLength(0);
  });

  it('もとから売り切れの豆（ルワンダ）も同じ', () => {
    orderBook();
    expect(run(orderOf({ lines: [{ productId: S, grams: 100 }] }))).toMatchObject({
      code: 'SOLD_OUT',
      productIds: [S],
    });
  });
});

describe('シナリオ: 公開されていない豆の ID を含むと誤りになる', () => {
  it('存在しない豆の ID を含む注文は、INVALID の結果が返り、記録されない', () => {
    const gas = orderBook();
    const result = run(orderOf({ lines: [{ productId: 'no-such-bean', grams: 100 }] }));
    expect(result).toMatchObject({ ok: false, code: 'INVALID' });
    expect(dbRows(gas)).toHaveLength(0);
    expect(lineRows(gas)).toHaveLength(0);
  });
});

describe('シナリオ: 無効な受け取り方法は誤りになる', () => {
  it('受け取り方法「郵送」の有効がオフで公開されているとき、郵送で注文すると INVALID の結果が返り、記録されない', () => {
    const catalog = orderCatalog();
    catalog.deliveries = catalog.deliveries.filter((d) => d.name !== '郵送');
    const gas = orderBook({ catalog });
    expect(run(orderOf({ delivery: '郵送' }))).toMatchObject({ ok: false, code: 'INVALID' });
    expect(dbRows(gas)).toHaveLength(0);
  });
});

describe('シナリオアウトライン: 名前の長さの境界', () => {
  const cases: [number, boolean][] = [
    [0, false],
    [1, true],
    [30, true],
    [31, false],
  ];
  for (const [length, ok] of cases) {
    it(`名前が ${length} 字なら、結果は${ok ? '成功' : '誤り'}になる`, () => {
      const gas = orderBook();
      const result = run(orderOf({ name: 'あ'.repeat(length) }));
      expect(result.ok).toBe(ok);
      if (!ok) expect(result).toMatchObject({ code: 'INVALID' });
      expect(dbRows(gas)).toHaveLength(ok ? 1 : 0);
    });
  }
});

describe('シナリオアウトライン: 備考の長さの境界', () => {
  const cases: [number, boolean][] = [
    [0, true],
    [500, true],
    [501, false],
  ];
  for (const [length, ok] of cases) {
    it(`備考が ${length} 字なら、結果は${ok ? '成功' : '誤り'}になる`, () => {
      const gas = orderBook();
      const result = run(orderOf({ note: 'あ'.repeat(length) }));
      expect(result.ok).toBe(ok);
      if (!ok) expect(result).toMatchObject({ code: 'INVALID' });
      expect(dbRows(gas)).toHaveLength(ok ? 1 : 0);
    });
  }
});

describe('シナリオアウトライン: 量と種類数の境界', () => {
  const lines = (...pairs: [string, number][]): OrderRequest['lines'] =>
    pairs.map(([productId, grams]) => ({ productId, grams }));
  const cases: [string, OrderRequest['lines'], boolean][] = [
    ['明細が0件', [], false],
    ['100g を 1種類', lines([A, 100]), true],
    ['50g を 1種類（最小未満）', lines([A, 50]), false],
    ['120g を 1種類（刻みに合わない）', lines([A, 120]), false],
    ['300g を 1種類（1種類の上限ちょうど）', lines([A, 300]), true],
    ['350g を 1種類（1種類の上限超え）', lines([A, 350]), false],
    ['150g を 3種類（合計 450g、上限ちょうど）', lines([A, 150], [B, 150], [C, 150]), true],
    [
      '200g、150g、150g を 3種類（合計 500g、上限超え）',
      lines([A, 200], [B, 150], [C, 150]),
      false,
    ],
    ['100g を 4種類（種類数の上限超え）', lines([A, 100], [B, 100], [C, 100], [D, 100]), false],
    ['同じ豆を2行', lines([A, 100], [A, 100]), false],
    ['量が小数（100.5g）', lines([A, 100.5]), false],
  ];
  for (const [name, orderLines, ok] of cases) {
    it(`${name}の注文は、結果が${ok ? '成功' : '誤り'}になる`, () => {
      const gas = orderBook();
      const result = run(orderOf({ lines: orderLines }));
      expect(result.ok).toBe(ok);
      expect(dbRows(gas)).toHaveLength(ok ? 1 : 0);
      expect(lineRows(gas)).toHaveLength(ok ? orderLines.length : 0);
    });
  }
});

describe('シナリオ: 名前と備考の制御文字は取り除かれる', () => {
  it('名前に改行やタブなどの制御文字を含めて送ると、記録された名前に制御文字は残らない', () => {
    const gas = orderBook();
    run(orderOf({ name: 'テ\nス\tト\u0000' }));
    expect(dbRows(gas)[0]!['名前']).toBe('テスト');
    expect(lineRows(gas)[0]!['名前']).toBe('テスト');
  });

  it('備考は、改行を残して、ほかの制御文字を取り除く', () => {
    const gas = orderBook();
    run(orderOf({ note: 'あ\u0007い\nう\tえ' }));
    expect(dbRows(gas)[0]!['備考']).toBe('あい\nうえ');
  });
});

describe("シナリオアウトライン: 数式になる入力は先頭に `'` を付けて書かれる", () => {
  const cases: [string, string][] = [
    ['=1+1', "'=1+1"],
    ['@SUM(1)', "'@SUM(1)"],
  ];
  for (const [input, written] of cases) {
    it(`名前「${input}」で注文を送ると、DB タブの名前のセルは「${written}」で書かれ、数式として計算されない`, () => {
      const gas = orderBook();
      run(orderOf({ name: input }));
      const written_ = gas.writtenValues
        .filter((w) => w.tab === 'DB')
        .flatMap((w) => w.values.flat());
      expect(written_).toContain(written);
      expect(gas.tab('DB')!.formula(2, columnOf('DB', '名前'))).toBe('');
      expect(dbRows(gas)[0]!['名前']).toBe(input);
      expect(cellsWithFormula(gas, 'DB', 15)).toEqual([]);
      expect(cellsWithFormula(gas, '注文明細', 12)).toEqual([]);
    });
  }

  it('備考、豆名、お気に入り、明細の文字列など、入力やメニューの文字を書くセルは、どれも数式にならない', () => {
    const catalog = orderCatalog();
    catalog.products.find((p) => p.id === A)!.name = '=SUM(1)';
    const gas = orderBook({ catalog });
    run(orderOf({ name: '+1+1', note: '=HYPERLINK("x")', favorites: [A] }));
    expect(cellsWithFormula(gas, 'DB', 15)).toEqual([]);
    expect(cellsWithFormula(gas, '注文明細', 12)).toEqual([]);
    expect(dbRows(gas)[0]).toMatchObject({
      名前: '+1+1',
      備考: '=HYPERLINK("x")',
      明細: '=SUM(1) 100g',
      お気に入り: '=SUM(1)',
    });
    expect(lineRows(gas)[0]!['豆名']).toBe('=SUM(1)');
  });

  it("通知メールの本文は、シートに書く値と違い、先頭に ' を付けない文字のまま", () => {
    const gas = orderBook();
    run(orderOf({ name: '=1+1' }));
    expect(gas.mails[0]!.body).toContain('名前: =1+1');
    expect(gas.mails[0]!.body).not.toContain("'=1+1");
    expect(gas.mails[0]!.subject).toBe('新しい注文 261121-01 =1+1');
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

describe('シナリオアウトライン: お気に入りの件数の境界', () => {
  const cases: [number, number][] = [
    [50, 50],
    [51, 50],
  ];
  for (const [count, recorded] of cases) {
    it(`favorites に公開中の豆の ID が ${count} 件ある注文を送ると、記録されるお気に入りは ${recorded} 件になる`, () => {
      const gas = orderBook({ catalog: orderCatalog({ extraProducts: 60 }) });
      const favorites = Array.from({ length: count }, (_, i) => extraProductId(i));
      expect(run(orderOf({ favorites })).ok).toBe(true);
      const row = dbRows(gas)[0]!;
      expect(row['お気に入りの豆の ID']!.split('\n')).toEqual(favorites.slice(0, recorded));
      expect(row['お気に入り']!.split('、')).toHaveLength(recorded);
    });
  }
});

describe('シナリオ: 端末ID が UUID の形でなければ空にして記録する', () => {
  it('端末ID に「abc」を入れて注文を送ると、注文は成功し、記録される端末ID は空になる', () => {
    const gas = orderBook();
    expect(run(orderOf({ deviceId: 'abc' })).ok).toBe(true);
    expect(dbRows(gas)[0]!['端末ID']).toBe('');
  });
});

describe('シナリオ: メニューのバージョンが違えば、変更の中身を見ずに CHANGED を返す', () => {
  it('画面のバージョンと公開中のバージョンが違い、注文の内容に検証の誤りがなければ、code が CHANGED で新しいメニューが返り、記録されない', () => {
    const catalog = orderCatalog({ version: 'v-new' });
    const gas = orderBook({ catalog });
    const result = run(orderOf({ catalogVersion: 'v-old' }));
    expect(result).toEqual({ ok: false, code: 'CHANGED', message: MESSAGES.changed, catalog });
    expect(dbRows(gas)).toHaveLength(0);
    expect(lineRows(gas)).toHaveLength(0);
    expect(gas.mails).toHaveLength(0);
  });

  it('バージョンが違っても、検証の誤り（CLOSED、INVALID、LIMIT）が先に返る', () => {
    orderBook({ catalog: orderCatalog({ version: 'v-new' }) });
    expect(run(orderOf({ catalogVersion: 'v-old', name: '' }))).toMatchObject({ code: 'INVALID' });
    expect(
      run(orderOf({ catalogVersion: 'v-old', lines: [{ productId: A, grams: 350 }] })),
    ).toMatchObject({
      code: 'LIMIT',
    });
    vi.unstubAllGlobals();
    orderBook({ catalog: orderCatalog({ version: 'v-new', accepting: false }) });
    expect(run(orderOf({ catalogVersion: 'v-old' }))).toMatchObject({ code: 'CLOSED' });
  });

  it('バージョンが同じなら CHANGED にしない', () => {
    orderBook({ catalog: orderCatalog({ version: 'v-same' }) });
    expect(run(orderOf({ catalogVersion: 'v-same' })).ok).toBe(true);
  });
});

describe('シナリオ: 画面のシステムのバージョンが違えば OUTDATED を返す', () => {
  it('画面が 1.2.0、サーバーが 1.3.0 で、同じ requestId の前回の結果がなければ、code が OUTDATED で、記録されない', () => {
    const gas = orderBook();
    const result = run(orderOf({ systemVersion: '1.2.0' }));
    expect(result).toEqual({ ok: false, code: 'OUTDATED', message: MESSAGES.outdated });
    expect(dbRows(gas)).toHaveLength(0);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.mails).toHaveLength(0);
  });

  it('OUTDATED は、注文の内容の検証より先に返る', () => {
    orderBook();
    expect(run(orderOf({ systemVersion: '1.2.0', name: '' }))).toMatchObject({ code: 'OUTDATED' });
  });
});

describe('シナリオ: 前回の結果があれば、システムのバージョンが違っても前回の結果を返す', () => {
  it('キャッシュにあるとき、バージョンが違う再送にも、前回の受付番号と金額を返す（OUTDATED を返さない）', () => {
    orderBook();
    const first = run(orderOf());
    expect(run(orderOf({ systemVersion: '1.2.0' }))).toEqual(first);
  });

  it('キャッシュが消えていて DB タブにあるときも、前回の結果を返す', () => {
    const gas = orderBook();
    const first = run(orderOf());
    for (const key of gas.cacheKeys()) gas.cacheRemove(key);
    expect(run(orderOf({ systemVersion: '1.2.0' }))).toEqual(first);
    expect(dbRows(gas)).toHaveLength(1);
  });
});

describe('シナリオ: 通知先メールがあれば、ロックを外した後に注文の通知を送る', () => {
  it('公開中の通知先メールの宛先に、メールが1通、文字だけの本文で送られ、本文に受付番号と合計が含まれる', () => {
    const gas = orderBook();
    run(orderOf({ name: '岡本', delivery: '郵送' }));
    expect(gas.mails).toHaveLength(1);
    const mail = gas.mails[0]!;
    expect(mail.to).toBe(OWNER_MAIL);
    expect(mail.subject).toBe('新しい注文 261121-01 岡本');
    expect(mail.body).toContain('261121-01');
    expect(mail.body).toContain('合計: 800円');
    expect(mail.options).toBeUndefined();
  });

  it('注文の書き込みと flush が済み、ロックを外した後に送る。ロックは1回だけ取る', () => {
    const gas = orderBook();
    run(orderOf());
    const { lock, release, count } = lockSpan(gas);
    const flush = gas.events.indexOf('flush');
    const write = gas.events.findIndex((e) => e.startsWith('sheet:DB:setValues'));
    const mail = gas.events.indexOf('mail:send');
    expect(count).toEqual({ lock: 1, release: 1 });
    expect(lock).toBeLessThan(write);
    expect(write).toBeLessThan(flush);
    expect(flush).toBeLessThan(release);
    expect(release).toBeLessThan(mail);
  });
});

describe('シナリオ: 通知先メールは、設定タブの下書きでなく公開中の設定から読む', () => {
  it('設定タブの通知先メールを書き換えたが公開していないとき、公開中の設定の宛先にメールが送られる。設定タブは読まない', () => {
    const gas = orderBook({ draftSettings: [['通知先メール', 'draft@example.com']] });
    run(orderOf());
    expect(gas.mails.map((m) => m.to)).toEqual([OWNER_MAIL]);
    expect(gas.events).not.toContain('read:設定');
  });
});

describe('シナリオ: 通知先メールが空なら送らない', () => {
  it('公開中の通知先メールが空なら、メールは送られず、`_記録` にも書かない', () => {
    const gas = orderBook({ notifyEmail: '' });
    expect(run(orderOf()).ok).toBe(true);
    expect(gas.mails).toEqual([]);
    expect(gas.events).not.toContain('mail:send');
    expect(errorRows(gas)).toEqual([]);
  });

  it('公開中のサーバー用の設定が読めない文字でも、注文は成功し、メールは送らない', () => {
    const gas = orderBook({ rawServerSettings: 'これは JSON ではない' });
    expect(run(orderOf()).ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
    expect(gas.mails).toEqual([]);
  });
});

describe('シナリオ: メールの送信に失敗しても注文は成功として扱い、失敗が `_記録` タブに記録される', () => {
  const LIMIT_MESSAGE = 'Service invoked too many times for one day: email.';

  it('結果は成功で、DB タブに記録されている', () => {
    const gas = orderBook();
    gas.config.mailThrows = LIMIT_MESSAGE;
    const result = run(orderOf());
    expect(result).toMatchObject({ ok: true, orderNo: '261121-01' });
    expect(dbRows(gas)).toHaveLength(1);
  });

  it('`_記録` タブに、日時、種類「通知メール」、受付番号、内容（プログラムが決めた短い理由の文）の1行が足される', () => {
    const gas = orderBook();
    gas.config.mailThrows = LIMIT_MESSAGE;
    run(orderOf());
    expect(errorRows(gas)).toEqual([
      {
        日時: NOW_JST_1121_ISO,
        種類: '通知メール',
        受付番号: '261121-01',
        内容: '1日の送信数の上限に達した',
      },
    ]);
    expect(gas.tab('_記録')!.numberFormat(2, columnOf('_記録', '受付番号'))).toBe('@');
  });

  it('内容に、メールアドレスと例外の文は書かれない（ログにも出さない）', () => {
    const spies = (['log', 'info', 'warn', 'error'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    const gas = orderBook();
    gas.config.mailThrows = `Invalid email: ${OWNER_MAIL} 想定外の文`;
    run(orderOf());
    const logged = JSON.stringify(errorRows(gas));
    expect(logged).not.toContain(OWNER_MAIL);
    expect(logged).not.toContain('想定外の文');
    expect(logged).not.toContain('Invalid email');
    expect(errorRows(gas)[0]!['内容']).toBe('宛先の形式が正しくない');
    for (const spy of spies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(OWNER_MAIL);
      expect(JSON.stringify(spy.mock.calls)).not.toContain('想定外の文');
    }
  });

  it('そのほかの例外は「そのほかの原因で送信できなかった」', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'Exception: 想定外のエラー';
    run(orderOf());
    expect(errorRows(gas)[0]!['内容']).toBe('そのほかの原因で送信できなかった');
  });

  it('送信に失敗した注文の再送は、前回の結果を返し、メールも失敗の記録も増やさない', () => {
    const gas = orderBook();
    gas.config.mailThrows = LIMIT_MESSAGE;
    const first = run(orderOf());
    expect(run(orderOf())).toEqual(first);
    expect(errorRows(gas)).toHaveLength(1);
    expect(gas.events.filter((e) => e === 'mail:send')).toHaveLength(1);
  });

  it('`_記録` に書けなくても、注文は成功のままで、ロックは外れている', () => {
    const gas = orderBook();
    gas.config.mailThrows = LIMIT_MESSAGE;
    gas.config.throwOnTab = '_記録';
    const result = run(orderOf());
    expect(result.ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
    const { count } = lockSpan(gas);
    expect(count.lock).toBe(count.release);
  });
});

describe('シナリオ: 失敗の記録の追記は、短いロックの中で行う', () => {
  it('メールの送信が失敗し、注文のロックはすでに外れているとき、追記は別のロックの中で行われ、その中で flush が呼ばれる', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'Service invoked too many times for one day: email.';
    run(orderOf());
    const first = lockSpan(gas, 0);
    const second = lockSpan(gas, 1);
    expect(first.count).toEqual({ lock: 2, release: 2 });
    const mail = gas.events.indexOf('mail:send');
    expect(first.release).toBeLessThan(mail);
    expect(mail).toBeLessThan(second.lock);
    const append = gas.events.findIndex(
      (e, i) => i > mail && e.startsWith('sheet:_記録:setValues'),
    );
    expect(second.lock).toBeLessThan(append);
    const flush = gas.events.findIndex((e, i) => i > append && e === 'flush');
    expect(flush).toBeGreaterThan(append);
    expect(flush).toBeLessThan(second.release);
    expect(append).toBeLessThan(second.release);
  });

  it('注文のロックの中では、`_記録` に書かない', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'x';
    run(orderOf());
    const { lock, release } = lockSpan(gas, 0);
    expect(eventsBetween(gas, lock, release).filter((e) => e.startsWith('sheet:_記録:'))).toEqual(
      [],
    );
  });
});

describe('失敗の記録のロックが取れないとき', () => {
  it('`_記録` に書かずに捨てる。注文は成功のままで、例外にしない', () => {
    const gas = orderBook();
    gas.config.mailThrows = 'Service invoked too many times for one day: email.';
    gas.config.lockQueue = [true, false];
    expect(run(orderOf()).ok).toBe(true);
    expect(errorRows(gas)).toEqual([]);
    expect(dbRows(gas)).toHaveLength(1);
    expect(gas.events.filter((e) => e.startsWith('sheet:_記録:setValues'))).toEqual([]);
  });
});

describe('シナリオ: `_記録` タブがなければ、記録のときに作られる', () => {
  it('`_記録` タブがないとき、メールの送信が失敗した注文を送ると、タブが非表示、青、保護で作られ、1行が足される', () => {
    const gas = orderBook({ errorLog: null });
    expect(gas.tab('_記録')).toBeNull();
    gas.config.mailThrows = 'Service invoked too many times for one day: email.';
    expect(run(orderOf()).ok).toBe(true);
    const tab = gas.tab('_記録')!;
    expect(tab.hidden).toBe(true);
    expect(tab.tabColor).toBe(COLOR_CODES.blue);
    expect(tab.protections.some((p) => p.scope === 'sheet')).toBe(true);
    expect(tab.displayRow(1, 4)).toEqual(['日時', '種類', '受付番号', '内容']);
    expect(errorRows(gas)).toHaveLength(1);
  });

  it('メールが送れたとき、`_記録` タブは作らない', () => {
    const gas = orderBook({ errorLog: null });
    run(orderOf());
    expect(gas.tab('_記録')).toBeNull();
  });
});

describe('`_記録`、DB、注文明細の行数', () => {
  /** 見出しの下をすべて消し、タブの行数を、見出しと既存の行だけにする */
  function shrinkToData(gas: Gas, tab: string) {
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(tab)!;
    const last = sheet.getLastRow();
    sheet.deleteRows(last + 1, sheet.getMaxRows() - last);
    gas.resetRecords();
    return sheet;
  }

  it('`_記録` に追記する行が getMaxRows() を超えるなら、先に insertRowsAfter で行を足してから書く', () => {
    const gas = orderBook({
      errorLog: [
        ['2026-11-20T00:00:00+09:00', '通知メール', '261120-01', '1日の送信数の上限に達した'],
        ['2026-11-20T00:01:00+09:00', '通知メール', '261120-02', '1日の送信数の上限に達した'],
      ],
    });
    const sheet = shrinkToData(gas, '_記録');
    expect(sheet.getMaxRows()).toBe(3);
    gas.config.mailThrows = 'Service invoked too many times for one day: email.';
    run(orderOf());
    const insert = gas.events.findIndex((e) => e.startsWith('sheet:_記録:insertRowsAfter:3:'));
    const append = gas.events.findIndex((e) => e.startsWith('sheet:_記録:setValues'));
    expect(insert).toBeGreaterThanOrEqual(0);
    expect(insert).toBeLessThan(append);
    expect(errorRows(gas)).toHaveLength(3);
    expect(errorRows(gas)[2]).toMatchObject({ 受付番号: '261121-01', 種類: '通知メール' });
  });

  it('行数に余裕があるときは、行を足さない', () => {
    const gas = orderBook();
    gas.resetRecords();
    gas.config.mailThrows = 'x';
    run(orderOf());
    expect(gas.events.filter((e) => e.includes('insertRowsAfter'))).toEqual([]);
  });

  it('DB タブと注文明細タブも、行数が足りないときは、先に行を足してから書く', () => {
    const gas = orderBook();
    shrinkToData(gas, 'DB');
    shrinkToData(gas, '注文明細');
    const result = run(
      orderOf({
        lines: [
          { productId: A, grams: 100 },
          { productId: B, grams: 100 },
        ],
      }),
    );
    expect(result.ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
    expect(lineRows(gas)).toHaveLength(2);
    expect(gas.events.some((e) => e.startsWith('sheet:DB:insertRowsAfter:'))).toBe(true);
    expect(gas.events.some((e) => e.startsWith('sheet:注文明細:insertRowsAfter:'))).toBe(true);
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

describe('シナリオ: 通知メールの本文の明細に、選んだ候補が入る', () => {
  it('通知先メールが設定されていて、挽き方 中挽き で注文を送ると、メールの本文の明細に、選んだ候補 中挽き と選択肢の料金が入る', () => {
    const gas = orderBook({ catalog: orderCatalog({ choices: true }) });
    run(orderOf({ lines: [{ productId: A, grams: 100, choices: { 挽き方: '中挽き' } }] }));
    expect(gas.mails[0]!.body).toContain('・ケニア 100g（中挽き） 選択肢の料金 50円');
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

describe('シナリオ: 有効でない候補を選んだ注文は記録しない', () => {
  it('候補 中挽き の有効がオフにされて公開されているとき、挽き方 中挽き の注文は、誤りの結果が返り、記録されない', () => {
    const catalog = orderCatalog({ choices: true });
    catalog.orderChoices = catalog.orderChoices.map((o) =>
      o.name === '挽き方' ? { ...o, values: o.values.filter((v) => v.value !== '中挽き') } : o,
    );
    const gas = orderBook({ catalog });
    const result = run(
      orderOf({ lines: [{ productId: A, grams: 100, choices: { 挽き方: '中挽き' } }] }),
    );
    expect(result).toMatchObject({ ok: false, code: 'INVALID' });
    expect(dbRows(gas)).toHaveLength(0);
    expect(lineRows(gas)).toHaveLength(0);
    expect(gas.mails).toEqual([]);
  });
});

describe('requestId の書き方と探し方', () => {
  it("DB タブには、requestId を先頭の ' なしで書く（UUID は数式にならない）", () => {
    const gas = orderBook();
    run(orderOf());
    const written = gas.writtenValues.filter((w) => w.tab === 'DB').flatMap((w) => w.values.flat());
    expect(written).toContain(uuidOf(1));
    expect(written).not.toContain(`'${uuidOf(1)}`);
  });

  it('リクエストID の列は、見出しの行を除いて、2行目から探す', () => {
    const gas = orderBook({
      dbRows: [dbRowOf({ 受付番号: '261121-01', リクエストID: uuidOf(90) })],
    });
    run(orderOf({ requestId: uuidOf(2) }));
    const finder = gas.events.find((e) => e.startsWith('textfinder:DB:'))!;
    expect(finder).toMatch(/^textfinder:DB:[A-Z]+2(:|$)/);
  });

  it('大文字と小文字だけが違う requestId は、別の注文として記録する（キャッシュが消えていても）', () => {
    const gas = orderBook();
    run(orderOf());
    for (const key of gas.cacheKeys()) gas.cacheRemove(key);
    const upper = succeeded(run(orderOf({ requestId: uuidOf(1).toUpperCase() })));
    expect(upper.orderNo).toBe('261121-02');
    expect(dbRows(gas)).toHaveLength(2);
  });

  it('失敗の結果はキャッシュに置かない。直した注文を同じ requestId で送ると記録される', () => {
    const gas = orderBook();
    expect(run(orderOf({ name: '' })).ok).toBe(false);
    expect(gas.cachePuts.filter((p) => !p.key.startsWith('OUCA_M_CATALOG'))).toEqual([]);
    expect(run(orderOf()).ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
  });
});

describe('書き込みの途中で止まった注文の再送', () => {
  it('注文明細の書き込みで例外になった後、同じ requestId で送ると、DB タブの行のまま前回の受付番号が返り、次の別の注文は連番が進む', () => {
    const gas = orderBook();
    gas.config.throwOnTab = '注文明細';
    expect(() => run(orderOf())).toThrow();
    gas.config.throwOnTab = null;
    const again = succeeded(run(orderOf()));
    expect(again.orderNo).toBe('261121-01');
    expect(dbRows(gas)).toHaveLength(1);
    expect(gas.mails).toEqual([]);
    expect(succeeded(run(orderOf({ requestId: uuidOf(2) }))).orderNo).toBe('261121-02');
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

describe('ロックと flush', () => {
  it('書き込みの後、ロックを外す前に flush を1回呼ぶ（ロックは1回取り、1回外す）', () => {
    const gas = orderBook();
    run(orderOf());
    const { release, count } = lockSpan(gas);
    expect(count).toEqual({ lock: 1, release: 1 });
    expect(gas.events.filter((e) => e === 'flush')).toHaveLength(1);
    expect(gas.events.indexOf('flush')).toBeLessThan(release);
  });

  it('書く途中で例外になったときも、ロックを外す前に flush を呼び、例外はそのまま伝える。結果もメールもキャッシュに残さない', () => {
    const gas = orderBook();
    gas.config.throwOnTab = '注文明細';
    expect(() => run(orderOf())).toThrow();
    const { release, count } = lockSpan(gas);
    expect(count).toEqual({ lock: 1, release: 1 });
    const flush = gas.events.indexOf('flush');
    expect(flush).toBeGreaterThanOrEqual(0);
    expect(flush).toBeLessThan(release);
    expect(gas.mails).toEqual([]);
    expect(gas.cachePuts.filter((p) => !p.key.startsWith('OUCA_M_CATALOG'))).toEqual([]);
  });

  it('メニューのキャッシュが空のときも、注文のロックの中で、別のロックを取らない（入れ子にしない）', () => {
    const gas = orderBook({ warmCache: false });
    expect(run(orderOf()).ok).toBe(true);
    expect(maxLockDepth(gas)).toBe(1);
    expect(dbRows(gas)).toHaveLength(1);
  });

  it('DB タブの書き込みは、注文明細タブの書き込みより先に行う', () => {
    const gas = orderBook();
    run(orderOf());
    const db = gas.events.findIndex((e) => e.startsWith('sheet:DB:setValues'));
    const lines = gas.events.findIndex((e) => e.startsWith('sheet:注文明細:setValues'));
    expect(db).toBeGreaterThanOrEqual(0);
    expect(db).toBeLessThan(lines);
  });

  it('メールの送信は、ロックを外した後（flush の後）に行う', () => {
    const gas = orderBook();
    run(orderOf());
    expect(gas.events.indexOf('mail:send')).toBeGreaterThan(
      gas.events.lastIndexOf('lock:releaseLock'),
    );
    expect(gas.events.indexOf('mail:send')).toBeGreaterThan(gas.events.indexOf('flush'));
  });
});
