// #292
// 名寄せの一括の確定と、一覧の候補（docs/to-be/spec/admin-api.md §5.7）。モジュールの admin(ctx, request) をテストダブルの上で動かす。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  at,
  customerCells,
  customerRow,
  dashboardBook,
  order,
} from '../../../test/helpers/dashboard-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { CustomerChange, ListedCustomer } from '../../shared/admin-api';
import { mergeChanges, mergeGroups } from '../../shared/dashboard/merge';
import { homeCounts } from './home';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
const call = (op: string, args: unknown = {}) =>
  mod.admin(ctxOf(V), { op, systemVersion: V, args });
const confirm = (changes: unknown) => call('confirmCustomer', { changes });
const list = (): ListedCustomer[] => {
  const res = call('listCustomers');
  if (!res.ok) throw new Error(res.code);
  return (res.data as { customers: ListedCustomer[] }).customers;
};
const listed = (name: string): ListedCustomer => list().find((c) => c.orderName === name)!;
const change = (orderName: string, mergedName = orderName): CustomerChange => ({
  orderName,
  mergedName,
  confirmed: true,
});
const pending = (orderName: string, other: string, extra: Record<string, unknown> = {}) =>
  customerRow(orderName, {
    候補の理由: `「${other}」と名前の始まりが同じ`,
    注文回数: 1,
    ...extra,
  });

describe('シナリオ: 複数の名前の行を1回のロックでまとめて確定できる', () => {
  const book = () =>
    dashboardBook({
      customers: [pending('佐藤', '佐藤花子'), customerRow('山田'), pending('佐藤花子', '佐藤')],
    });

  it('1回のロックで両方が確定し、確認待ちから消える。変えた行を送った順に返す', () => {
    const gas = book();
    const res = confirm([change('佐藤花子', '佐藤'), change('佐藤')]);
    expect(res).toMatchObject({
      ok: true,
      data: {
        customers: [
          { orderName: '佐藤花子', mergedName: '佐藤', confirmed: true, orderCount: 1 },
          { orderName: '佐藤', mergedName: '佐藤', confirmed: true, orderCount: 1 },
        ],
      },
    });
    expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
    expect(customerCells(gas).map((r) => [r['集計に使う名前'], r['確認']])).toEqual([
      ['佐藤', 'TRUE'],
      ['山田', 'FALSE'],
      ['佐藤', 'TRUE'],
    ]);
    expect(call('listCustomers')).toMatchObject({ data: { pendingMergeCount: 0 } });
  });

  it('同じ内容を送り直しても、同じ結果になる', () => {
    const gas = book();
    const changes = [change('佐藤花子', '佐藤'), change('佐藤')];
    confirm(changes);
    const after = customerCells(gas);
    expect(confirm(changes)).toMatchObject({ ok: true });
    expect(customerCells(gas)).toEqual(after);
  });
});

describe('シナリオ: 1行でも見つからない場合は何も書かない', () => {
  it('「佐藤」だけがあるとき、「佐藤」と存在しない名前を送ると BAD_REQUEST で、お客さんタブを変えない', () => {
    const gas = dashboardBook({ customers: [customerRow('佐藤')] });
    const before = customerCells(gas);
    expect(confirm([change('佐藤'), change('いない人', '佐藤')])).toMatchObject({
      ok: false,
      code: 'BAD_REQUEST',
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(customerCells(gas)).toEqual(before);
  });

  it('2行以上ある名前が1つでもあれば INVALID で何も書かない。見つからない名前もあれば BAD_REQUEST を先に返す', () => {
    const gas = dashboardBook({
      customers: [customerRow('佐藤'), customerRow('岡本'), customerRow('岡本')],
    });
    expect(confirm([change('佐藤'), change('岡本')])).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          places: [
            { row: 3, rowId: null },
            { row: 4, rowId: null },
          ],
        },
      ],
    });
    expect(confirm([change('岡本'), change('いない人')])).toMatchObject({ code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('changes が配列でない、空、同じ注文の名前が2つ、要素の形が違うときは、ロックを取らずに BAD_REQUEST', () => {
    const gas = dashboardBook({ customers: [customerRow('佐藤')] });
    const ok = change('佐藤');
    for (const changes of [
      undefined,
      {},
      [],
      [ok, ok],
      [ok, change('佐藤', '別')],
      [ok, null],
      [{ ...ok, orderName: '' }],
      [{ ...ok, orderName: 1 }],
      [{ ...ok, mergedName: null }],
      [{ ...ok, confirmed: 'yes' }],
    ]) {
      expect(confirm(changes), JSON.stringify(changes)).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(call('confirmCustomer', null)).toMatchObject({ code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('同じ名前の行が2つあるシートで、組を確定する', () => {
  it('一覧から作った changes を送ると、重なる2行の場所を持つ INVALID が返り、何も書かない', () => {
    const gas = dashboardBook({
      customers: [
        pending('佐藤', '佐藤花子'),
        pending('佐藤', '佐藤花子'),
        pending('佐藤花子', '佐藤'),
      ],
    });
    const customers = list();
    const group = mergeGroups(customers)[0]!;
    for (const same of [{ persons: ['佐藤', '佐藤花子'], name: '佐藤' }, null]) {
      expect(confirm(mergeChanges(customers, group, same))).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [
          {
            places: [
              { row: 2, rowId: null },
              { row: 3, rowId: null },
            ],
          },
        ],
      });
    }
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('一覧の候補と注文日', () => {
  it('候補の理由から、名前と手がかりを理由の順に返す。名前に「、」と「」」があっても読み取る', () => {
    const odd = 'a、b」の注文あり';
    dashboardBook({
      customers: [
        customerRow('佐藤', {
          候補の理由: `同じ端末から「佐藤花子」の注文あり、書き方をそろえると「サトウ」と同じ、「${odd}」と名前の始まりが同じ`,
          注文回数: 1,
        }),
        customerRow('サトウ', { 注文回数: 1 }),
        customerRow(odd, { 注文回数: 1 }),
        customerRow('佐藤花子', { 注文回数: 1 }),
        customerRow('b', { 注文回数: 1 }),
      ],
    });
    expect(listed('佐藤').candidates).toEqual([
      { orderName: '佐藤花子', clue: 'device' },
      { orderName: 'サトウ', clue: 'spelling' },
      { orderName: odd, clue: 'prefix' },
    ]);
    expect(listed('サトウ').candidates).toEqual([]);
  });

  it('注文0回の未確認の名前は候補にせず、確認済みの名前は注文0回でも候補にする。理由を直接直した行の候補は空', () => {
    dashboardBook({
      customers: [
        customerRow('岡本', {
          候補の理由: '「岡本太郎」と名前の始まりが同じ、「岡本花子」と名前の始まりが同じ',
          注文回数: 1,
        }),
        customerRow('岡本太郎', { 注文回数: 0 }),
        customerRow('岡本花子', { 確認: true, 注文回数: 0 }),
        customerRow('田中', { 候補の理由: '田中さんかも', 注文回数: 1 }),
      ],
    });
    expect(listed('岡本').candidates).toEqual([{ orderName: '岡本花子', clue: 'prefix' }]);
    expect(listed('田中').candidates).toEqual([]);
  });

  it('最初の注文と最後の注文を日付にする。最後の注文はキャンセルを除き、読める受付日時がなければ空文字', () => {
    dashboardBook({
      customers: [
        customerRow('佐藤', { 最初の注文: '2026/12/1 10:00:00' }),
        customerRow('山田', { 最初の注文: '' }),
      ],
      orders: [
        order('261210-01', '佐藤', '2026-12-10', { 受付日時: '2026/12/10 9:00:00' }),
        order('261201-01', '佐藤', '2026-12-01'),
        order('261215-01', '佐藤', '2026-12-15', { 状態: 'キャンセル' }),
        order('261216-01', '佐藤', '2026-12-16', { 受付日時: '12/16' }),
        order('261217-01', '山田', '2026-12-17', { 受付日時: 'きのう' }),
      ],
    });
    expect(listed('佐藤')).toMatchObject({
      firstOrderedOn: '2026-12-01',
      lastOrderedOn: '2026-12-10',
    });
    expect(listed('山田')).toMatchObject({ firstOrderedOn: '', lastOrderedOn: '' });
  });
});

describe('ホームの確認待ちの件数', () => {
  it('注文0回の行は数えない', () => {
    const row = { confirmed: false, reason: 'あり' };
    const counts = homeCounts(
      {
        orders: [],
        errorLog: [],
        customers: [
          { ...row, orderCount: 1 },
          { ...row, orderCount: 0 },
        ],
      },
      new Date(at('2026-12-20')),
    );
    expect(counts.pendingMergeCount).toBe(1);
  });
});
