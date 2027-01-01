import { describe, expect, it } from 'vitest';
import { at, customer, order } from '../../../test/helpers/dashboard-fixtures';
import { buildCustomerRows, countPendingMerges } from './customers';
import type { CustomerRow, OrderRow } from '../types';

const rowOf = (rows: CustomerRow[], name: string): CustomerRow => {
  const r = rows.find((x) => x.orderName === name);
  if (!r) throw new Error(`行がない: ${name}`);
  return r;
};

/** 日付の古い順に受付番号を振った注文。 */
const orders = (...entries: [name: string, date: string, over?: Partial<OrderRow>][]): OrderRow[] =>
  entries.map(([name, date, over], i) =>
    order(`${date.slice(2).replaceAll('-', '')}-${String(i + 1).padStart(2, '0')}`, name, {
      receivedAt: at(date),
      ...over,
    }),
  );

describe('名寄せの行（候補と理由）', () => {
  it('シナリオ: 空白と敬称を除くと同じ名前は、同じ人の候補になる', () => {
    const rows = buildCustomerRows([], orders(['岡本', '2026-11-01'], ['岡本 さん', '2026-11-02']));
    expect(rowOf(rows, '岡本 さん').reason).toBe('書き方をそろえると「岡本」と同じ');
    expect(rowOf(rows, '岡本').reason).toBe('書き方をそろえると「岡本 さん」と同じ');
  });

  it('シナリオ: 全角の空白を除くと同じ名前は、同じ人の候補になる', () => {
    const rows = buildCustomerRows(
      [],
      orders(['岡本　太郎', '2026-11-01'], ['岡本太郎', '2026-11-02']),
    );
    expect(rowOf(rows, '岡本太郎').reason).toBe('書き方をそろえると「岡本　太郎」と同じ');
  });

  it('シナリオ: カタカナとひらがなの違いは同じ名前になる（候補の理由が付く）', () => {
    const rows = buildCustomerRows(
      [],
      orders(['オカモト', '2026-11-01'], ['おかもと', '2026-11-02']),
    );
    expect(rowOf(rows, 'おかもと').reason).toBe('書き方をそろえると「オカモト」と同じ');
  });

  it('シナリオ: 一方がもう一方で始まる名前は、候補になる', () => {
    const rows = buildCustomerRows(
      [customer('岡本', { confirmed: true })],
      orders(['岡本', '2026-11-01'], ['岡本太郎', '2026-11-02']),
    );
    const r = rowOf(rows, '岡本太郎');
    expect(r.mergedName).toBe('岡本');
    expect(r.reason).toBe('「岡本」と名前の始まりが同じ');
  });

  it('シナリオ: 1文字の名前は、始まりが同じでも候補にならない', () => {
    const rows = buildCustomerRows([], orders(['岡', '2026-11-01'], ['岡本', '2026-11-02']));
    for (const n of ['岡', '岡本']) {
      expect(rowOf(rows, n).reason).toBe('');
      expect(rowOf(rows, n).mergedName).toBe(n);
    }
  });

  it('シナリオ: 同じ端末から別の名前の注文があると、候補になる', () => {
    const rows = buildCustomerRows(
      [],
      orders(
        ['岡本', '2026-11-01', { deviceId: 'dev-1' }],
        ['岡本太郎', '2026-11-02', { deviceId: 'dev-1' }],
      ),
    );
    expect(rowOf(rows, '岡本太郎').reason).toBe('同じ端末から「岡本」の注文あり');
  });

  it('シナリオ: 候補が2つ以上あるときは、集計に使う名前を変えずに、理由に候補をすべて書く', () => {
    const rows = buildCustomerRows(
      [],
      orders(['岡本', '2026-11-01'], ['岡本太郎', '2026-11-02'], ['岡本花子', '2026-11-03']),
    );
    const r = rowOf(rows, '岡本');
    expect(r.mergedName).toBe('岡本');
    expect(r.reason).toBe('「岡本太郎」と名前の始まりが同じ、「岡本花子」と名前の始まりが同じ');
  });

  it('シナリオ: 候補が2つ以上あるときは、集計に使う名前を変えずに、理由に候補をすべて書く（未確認の候補があれば確認済みの候補があっても変えない）', () => {
    const rows = buildCustomerRows(
      [customer('岡本', { confirmed: true })],
      orders(['岡本', '2026-11-01'], ['岡本 さん', '2026-11-02'], ['岡本太郎', '2026-11-03']),
    );
    const r = rowOf(rows, '岡本 さん');
    expect(r.mergedName).toBe('岡本 さん');
    expect(r.reason).toBe('書き方をそろえると「岡本」と同じ、「岡本太郎」と名前の始まりが同じ');
  });

  it('未確認の候補が混じるときは、行き着く名前が同じでも、集計に使う名前を変えない（連鎖を作らない）', () => {
    // 「岡本花子」（☑、岡本太郎）と「岡本太郎」（☐）はどちらも、行き着く名前が「岡本太郎」
    const rows = buildCustomerRows(
      [customer('岡本花子', { confirmed: true, mergedName: '岡本太郎' })],
      orders(['岡本', '2026-11-01'], ['岡本太郎', '2026-11-02'], ['岡本花子', '2026-11-03']),
    );
    expect(rowOf(rows, '岡本').mergedName).toBe('岡本');
  });

  it('候補がすべて確認済みで、行き着く名前が1種類なら、集計に使う名前をその名前にし、理由に候補をすべて書く', () => {
    const rows = buildCustomerRows(
      [
        customer('佐藤', { confirmed: true }),
        customer('佐藤花子', { confirmed: true, mergedName: '佐藤' }),
      ],
      orders(['佐藤', '2026-11-01'], ['佐藤花子', '2026-11-02'], ['佐藤 さん', '2026-11-03']),
    );
    const r = rowOf(rows, '佐藤 さん');
    expect(r.mergedName).toBe('佐藤');
    expect(r.reason).toBe('書き方をそろえると「佐藤」と同じ、「佐藤花子」と名前の始まりが同じ');
  });

  it('候補がすべて確認済みでも、行き着く名前が2種類以上なら、集計に使う名前を変えず、理由に候補をすべて書く', () => {
    const rows = buildCustomerRows(
      [
        customer('佐藤花子', { confirmed: true, mergedName: '佐藤花子' }),
        customer('佐藤太郎', { confirmed: true, mergedName: '佐藤太郎' }),
      ],
      orders(['佐藤花子', '2026-11-01'], ['佐藤太郎', '2026-11-02'], ['佐藤', '2026-11-03']),
    );
    const r = rowOf(rows, '佐藤');
    expect(r.mergedName).toBe('佐藤');
    expect(r.reason).toBe('「佐藤花子」と名前の始まりが同じ、「佐藤太郎」と名前の始まりが同じ');
  });

  it('候補がすべて確認済みで、行き着く名前が自分の注文の名前だけなら、理由は空で確認待ちに数えない', () => {
    const rows = buildCustomerRows(
      [customer('岡本太郎', { confirmed: true, mergedName: '岡本' }), customer('岡本')],
      orders(['岡本', '2026-11-01'], ['岡本太郎', '2026-11-02']),
    );
    const r = rowOf(rows, '岡本');
    expect(r.mergedName).toBe('岡本');
    expect(r.reason).toBe('');
    expect(countPendingMerges(rows)).toBe(0);
  });

  it.each(['', '　', ' '])(
    '確認済みの行の集計に使う名前が空欄（%j）でも、別の行の集計に使う名前は空にならない',
    (blank) => {
      const rows = buildCustomerRows(
        [customer('岡本', { confirmed: true, mergedName: blank })],
        orders(['岡本', '2026-11-01'], ['岡本太郎', '2026-11-02']),
      );
      expect(rowOf(rows, '岡本太郎').mergedName).toBe('岡本');
    },
  );

  it('シナリオ: 集計に使う名前の候補が、別の候補を指す連鎖にならない', () => {
    // 岡本太郎の候補は岡本（未確認）。岡本には岡本花子という別の候補がある。
    const rows = buildCustomerRows(
      [],
      orders(['岡本', '2026-11-01'], ['岡本太郎', '2026-11-02'], ['岡本花子', '2026-11-03']),
    );
    // 確認済みの行がないので、どの行も自分の名前のまま（候補が候補を指さない）
    for (const r of rows) expect(r.mergedName).toBe(r.orderName);
    // 候補が確認済みの行なら、その行の集計に使う名前になる
    const rows2 = buildCustomerRows(
      [customer('岡本', { confirmed: true, mergedName: 'おかもと' })],
      orders(['岡本', '2026-11-01'], ['岡本太郎', '2026-11-02']),
    );
    expect(rowOf(rows2, '岡本太郎').mergedName).toBe('おかもと');
  });

  it('シナリオ: ひらがなと漢字の違いは、自動では寄せない', () => {
    const rows = buildCustomerRows([], orders(['おかもと', '2026-11-01'], ['岡本', '2026-11-02']));
    for (const n of ['おかもと', '岡本']) {
      expect(rowOf(rows, n).reason).toBe('');
      expect(rowOf(rows, n).mergedName).toBe(n);
    }
  });

  it('シナリオ: 端末ID だけでは、確認なしに束ねない（集計に使う名前は自分のまま）', () => {
    const rows = buildCustomerRows(
      [],
      orders(
        ['あいう', '2026-11-01', { deviceId: 'dev-1' }],
        ['zzz', '2026-11-02', { deviceId: 'dev-1' }],
      ),
    );
    expect(rowOf(rows, 'zzz').mergedName).toBe('zzz');
    expect(rowOf(rows, 'zzz').confirmed).toBe(false);
    expect(rowOf(rows, 'あいう').mergedName).toBe('あいう');
  });

  it('シナリオ: まだ表にない注文の名前が、行として足される', () => {
    const rows = buildCustomerRows([], orders(['田中', '2026-11-05']));
    expect(rows).toEqual([
      {
        orderName: '田中',
        mergedName: '田中',
        confirmed: false,
        reason: '',
        firstOrderedAt: at('2026-11-05'),
        orderCount: 1,
      },
    ]);
  });
});

describe('名寄せの行の境界', () => {
  it('端末ID が空の注文どうしは候補にならない', () => {
    const rows = buildCustomerRows([], orders(['あいう', '2026-11-01'], ['zzz', '2026-11-02']));
    expect(rowOf(rows, 'zzz').reason).toBe('');
    expect(rowOf(rows, 'あいう').reason).toBe('');
  });

  it('同じ端末の別の名前が、強い手がかりの端末だけを理由に書く', () => {
    const rows = buildCustomerRows(
      [],
      orders(
        ['岡本', '2026-11-01', { deviceId: 'd' }],
        ['岡本太郎', '2026-11-02', { deviceId: 'd' }],
      ),
    );
    expect(rowOf(rows, '岡本太郎').reason).toBe('同じ端末から「岡本」の注文あり');
  });

  it('候補の並びは、強い順で、同じなら最初の注文の古い順', () => {
    const rows = buildCustomerRows(
      [],
      orders(
        ['岡本花子', '2026-11-03'],
        ['岡本', '2026-11-01', { deviceId: 'd' }],
        ['岡本さん', '2026-11-02'],
        ['岡本太郎', '2026-11-04', { deviceId: 'd' }],
      ),
    );
    // 岡本の候補: 端末（岡本太郎）、書き方（「岡本さん」）、始まり（岡本花子）の順
    expect(rowOf(rows, '岡本').reason).toBe(
      '同じ端末から「岡本太郎」の注文あり、書き方をそろえると「岡本さん」と同じ、「岡本花子」と名前の始まりが同じ',
    );
  });

  it('確認済みの行は、集計に使う名前、確認、理由を作り直さない', () => {
    const confirmed = customer('岡本太郎', {
      mergedName: '岡本',
      confirmed: true,
      reason: '手で書いた理由',
    });
    const rows = buildCustomerRows(
      [confirmed],
      orders(['岡本', '2026-11-01'], ['岡本太郎', '2026-11-02'], ['岡本花子', '2026-11-03']),
    );
    const r = rowOf(rows, '岡本太郎');
    expect(r.mergedName).toBe('岡本');
    expect(r.confirmed).toBe(true);
    expect(r.reason).toBe('手で書いた理由');
  });

  it('未確認の行は、毎回候補と理由を作り直す（古い理由は残さない）', () => {
    const rows = buildCustomerRows(
      [customer('あいう', { mergedName: '別の名前', reason: '古い理由' })],
      orders(['あいう', '2026-11-01']),
    );
    expect(rowOf(rows, 'あいう').mergedName).toBe('あいう');
    expect(rowOf(rows, 'あいう').reason).toBe('');
  });

  it('今ある行は元の順のまま残し、注文回数と最初の注文を数え直す', () => {
    const rows = buildCustomerRows(
      [
        customer('B', { orderCount: 99, firstOrderedAt: at('2026-01-01') }),
        customer('A', { orderCount: 0 }),
      ],
      orders(
        ['A', '2026-11-10'],
        ['A', '2026-11-03'],
        ['B', '2026-11-20'],
        ['C', '2026-11-01'],
        ['D', '2026-10-01'],
      ),
    );
    expect(rows.map((r) => r.orderName)).toEqual(['B', 'A', 'D', 'C']);
    expect(rowOf(rows, 'B').orderCount).toBe(1);
    expect(rowOf(rows, 'B').firstOrderedAt).toBe(at('2026-11-20'));
    expect(rowOf(rows, 'A').orderCount).toBe(2);
    expect(rowOf(rows, 'A').firstOrderedAt).toBe(at('2026-11-03'));
  });

  it('キャンセルの注文は、注文回数、最初の注文、端末の手がかりに数えない', () => {
    const rows = buildCustomerRows(
      [],
      orders(
        ['あいう', '2026-11-01', { deviceId: 'd' }],
        ['zzz', '2026-11-02', { deviceId: 'd', status: 'キャンセル' }],
        ['あいう', '2026-11-03', { status: 'キャンセル' }],
      ),
    );
    expect(rowOf(rows, 'あいう').orderCount).toBe(1);
    expect(rowOf(rows, 'あいう').reason).toBe('');
    expect(rows.some((r) => r.orderName === 'zzz')).toBe(false);
  });

  it('キャンセルのみの人の今ある行は、行を消さず、注文回数 0 で最初の注文はそのまま', () => {
    const existing = customer('あいう', { orderCount: 3, firstOrderedAt: at('2026-10-10') });
    const rows = buildCustomerRows(
      [existing],
      orders(['あいう', '2026-11-01', { status: 'キャンセル' }]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.orderCount).toBe(0);
    expect(rows[0]?.firstOrderedAt).toBe(at('2026-10-10'));
  });

  it('注文が0件のときは、今ある行だけが残り、行は足されない', () => {
    expect(buildCustomerRows([], [])).toEqual([]);
    const rows = buildCustomerRows([customer('あいう')], []);
    expect(rows.map((r) => r.orderName)).toEqual(['あいう']);
    expect(rows[0]?.orderCount).toBe(0);
  });

  it('足す行は、最初の注文の古い順に並ぶ', () => {
    const rows = buildCustomerRows(
      [],
      orders(['新しい', '2026-11-20'], ['古い', '2026-11-01'], ['中', '2026-11-10']),
    );
    expect(rows.map((r) => r.orderName)).toEqual(['古い', '中', '新しい']);
  });
});

describe('確認待ちの件数', () => {
  it('確認が未了で、理由がある行だけを数える', () => {
    expect(
      countPendingMerges([
        customer('a', { reason: '理由', orderCount: 1 }),
        customer('b', { reason: '', orderCount: 1 }),
        customer('c', { reason: '理由', confirmed: true, orderCount: 1 }),
        customer('d', { reason: '理由', orderCount: 1 }),
      ]),
    ).toBe(2);
    expect(countPendingMerges([])).toBe(0);
  });
});
