// #287
// 受付日時が空欄や別の形の注文がある名寄せの行（設計書 §5.3）。
import { describe, expect, it } from 'vitest';
import { at, customer, order } from '../../../test/helpers/dashboard-fixtures';
import type { CustomerRow, OrderRow } from '../types';
import { buildCustomerRows } from './customers';

const rowOf = (rows: CustomerRow[], name: string): CustomerRow => {
  const r = rows.find((x) => x.orderName === name);
  if (!r) throw new Error(`行がない: ${name}`);
  return r;
};

/** 名前と受付日時だけを指定した注文。受付番号は並びの順。 */
const orders = (
  ...entries: [name: string, receivedAt: string, over?: Partial<OrderRow>][]
): OrderRow[] =>
  entries.map(([name, receivedAt, over], i) =>
    order(`261201-${String(i + 1).padStart(2, '0')}`, name, { receivedAt, ...over }),
  );

// 「岡本」の候補は「岡本太郎」と「岡本花子」で、手がかりの強さは同じ
const TARO_THEN_HANAKO = '「岡本太郎」と名前の始まりが同じ、「岡本花子」と名前の始まりが同じ';

describe('最初の注文と受付日時の形', () => {
  // 空欄も「12/3」も、文字の並びでは年月日より前になる
  it.each(['', '12/3'])(
    'シナリオ: 空欄や読めない受付日時の注文があっても、読める中で最も古い注文を「最初の注文」にする（「%s」）',
    (unreadable) => {
      const list = orders(
        ['岡本', at('2026-12-10')],
        ['岡本', unreadable],
        ['岡本', at('2026-12-03')],
      );
      for (const sorted of [list, [...list].reverse()]) {
        const r = rowOf(buildCustomerRows([], sorted), '岡本');
        expect(r.firstOrderedAt).toBe(at('2026-12-03'));
        expect(r.orderCount).toBe(3);
      }
    },
  );

  it('シナリオ: 受付日時の区切りが混ざっていても、日時の順で最も古い注文を選ぶ', () => {
    // 文字の並びでは「-」区切りが「/」区切りより前になる
    const list = orders(['岡本', at('2026-12-05')], ['岡本', '2026/12/01 10:00:00']);
    for (const sorted of [list, [...list].reverse()]) {
      const r = rowOf(buildCustomerRows([], sorted), '岡本');
      expect(r.firstOrderedAt).toBe('2026/12/01 10:00:00');
    }
  });

  it('シナリオ: 受付日時の区切りが混ざっていても、日時の順で最も古い注文を選ぶ（候補と足す行の並び）', () => {
    const rows = buildCustomerRows(
      [],
      orders(
        ['岡本花子', at('2026-12-05')],
        ['岡本太郎', '2026/12/01 10:00:00'],
        ['岡本', at('2026-12-10')],
      ),
    );
    expect(rows.map((r) => r.orderName)).toEqual(['岡本太郎', '岡本花子', '岡本']);
    expect(rowOf(rows, '岡本').reason).toBe(TARO_THEN_HANAKO);
  });

  it('シナリオ: 読める注文が 1 件もない人は、「最初の注文」を空欄にする', () => {
    const rows = buildCustomerRows(
      [],
      orders(
        ['岡本花子', '12/3'],
        ['岡本花子', ''],
        ['岡本花子', at('2026-11-01'), { status: 'キャンセル' }],
        ['佐藤', '12月3日'],
        ['岡本太郎', at('2026-12-05')],
        ['岡本', at('2026-12-10')],
      ),
    );
    expect(rowOf(rows, '岡本花子').firstOrderedAt).toBe('');
    expect(rowOf(rows, '佐藤').firstOrderedAt).toBe('');
    // 読める人の後ろに並び、読めない人どうしは注文の並びの順のまま
    expect(rows.map((r) => r.orderName)).toEqual(['岡本太郎', '岡本', '岡本花子', '佐藤']);
    expect(rowOf(rows, '岡本').reason).toBe(TARO_THEN_HANAKO);
  });

  it('シナリオ: 読める注文が 1 件もない人は、「最初の注文」を空欄にする（今ある行）', () => {
    const rows = buildCustomerRows(
      [
        customer('岡本花子', { firstOrderedAt: at('2026-10-01') }),
        customer('岡本太郎'),
        customer('岡本'),
      ],
      orders(['岡本花子', ''], ['岡本太郎', at('2026-12-05')], ['岡本', at('2026-12-10')]),
    );
    expect(rowOf(rows, '岡本花子').firstOrderedAt).toBe('');
    expect(rowOf(rows, '岡本').reason).toBe(TARO_THEN_HANAKO);
  });
});
