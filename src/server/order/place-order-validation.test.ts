// placeOrder（T4-4。#29）。受付停止・売り切れ・入力検証・境界値・制御文字・数式対策のテスト（place-order.test.ts から分割）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  columnOf,
  dbRows,
  extraProductId,
  lineRows,
  orderBook,
  orderCatalog,
  orderOf,
} from '../../../test/helpers/order-book';
import { A, B, C, D, S } from '../../../test/helpers/order-fixtures';
import {
  MESSAGES,
  cellsWithFormula,
  eventsBetween,
  lockSpan,
  run,
} from '../../../test/helpers/place-order';
import type { OrderRequest } from '../../shared/types';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
    const gas = orderBook();
    SpreadsheetApp.getActive()!.getSheetByName('_公開データ')!.getRange(1, 1, 1, 4).clearContent();
    for (const key of gas.cacheKeys()) gas.cacheRemove(key);
    expect(run(orderOf())).toEqual({ ok: false, code: 'CLOSED', message: MESSAGES.closed });
    expect(dbRows(gas)).toHaveLength(0);
  });
});

describe('シナリオ: 設定タブの下書きの受付中は、CLOSED の判定に使わない', () => {
  it('設定タブの受付中をオフにしたが公開していないとき、注文は受け付けられる。注文のロックの中では設定タブを読まない', () => {
    const gas = orderBook({ draftSettings: [['受付中', false]] });
    expect(run(orderOf()).ok).toBe(true);
    expect(dbRows(gas)).toHaveLength(1);
    const { lock, release } = lockSpan(gas);
    expect(eventsBetween(gas, lock, release)).not.toContain('read:設定');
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
      expect(cellsWithFormula(gas, 'DB', 16)).toEqual([]);
      expect(cellsWithFormula(gas, '注文明細', 12)).toEqual([]);
    });
  }

  it('備考、豆名、お気に入り、明細の文字列など、入力やメニューの文字を書くセルは、どれも数式にならない', () => {
    const catalog = orderCatalog();
    catalog.products.find((p) => p.id === A)!.name = '=SUM(1)';
    const gas = orderBook({ catalog });
    run(orderOf({ name: '+1+1', note: '=HYPERLINK("x")', favorites: [A] }));
    expect(cellsWithFormula(gas, 'DB', 16)).toEqual([]);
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
