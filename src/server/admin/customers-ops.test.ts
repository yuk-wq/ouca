// T4-6（#31）。管理画面の操作 listCustomers、confirmCustomer（名寄せ）。モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: チェックボックスの値を、テストダブルは true、false で持ち、表示は TRUE、FALSE にする。日時のセルは書いた文字のまま表示する（本物は日付の値に変え得る。U-4（#73））。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  at,
  customerCells,
  customerRow,
  dashboardBook,
  headersOf,
} from '../../../test/helpers/dashboard-book';
import type { Gas } from '../../../test/fakes/gas';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { CustomerRow } from '../../shared/types';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
type Call = ReturnType<typeof mod.admin>;
const call = (op: string, args: unknown = {}): Call =>
  mod.admin(ctxOf(V), { op, systemVersion: V, args });
/** 1行だけの確定 */
const confirm = (orderName: string, mergedName: string, confirmed: boolean): Call =>
  call('confirmCustomer', { changes: [{ orderName, mergedName, confirmed }] });
const MERGED_COL = headersOf('お客さん').indexOf('集計に使う名前') + 1;
const CONFIRMED_COL = headersOf('お客さん').indexOf('確認') + 1;

/** 行の順が入れ替わったお客さんタブ（佐藤、岡本太郎、岡本、おかもとの順） */
const shuffled = () =>
  dashboardBook({
    customers: [
      customerRow('佐藤', { 注文回数: 3 }),
      customerRow('岡本太郎', { 候補の理由: '「岡本」と名前の始まりが同じ', 注文回数: 1 }),
      customerRow('岡本', { 確認: true, 注文回数: 4 }),
      customerRow('おかもと', { 注文回数: 1 }),
    ],
  });
const rowsOfCustomers = (gas: Gas) => customerCells(gas);

describe('シナリオ: 名寄せの候補の一覧が、確認待ちの件数つきで返る', () => {
  const pendingBook = () =>
    dashboardBook({
      customers: [
        customerRow('岡本太郎', {
          集計に使う名前: '岡本',
          候補の理由: '同じ端末から「岡本」の注文あり',
          最初の注文: at('2026-12-03'),
          注文回数: 2,
        }),
        customerRow('岡本', { 確認: true, 候補の理由: 'これは確認済みなので数えない' }),
        customerRow('おかもと', { 候補の理由: '書き方をそろえると「岡本」と同じ', 注文回数: 1 }),
        customerRow('山田', { 最初の注文: at('2026-12-05'), 注文回数: 5 }),
      ],
    });

  it('お客さんタブの全部の行（注文の名前、集計に使う名前、確認、候補の理由、最初の注文、注文回数）を、行の順に返す', () => {
    pendingBook();
    const res = call('listCustomers');
    expect(res.ok).toBe(true);
    const data = (res as { data: { customers: CustomerRow[] } }).data;
    expect(data.customers).toEqual([
      {
        orderName: '岡本太郎',
        mergedName: '岡本',
        confirmed: false,
        reason: '同じ端末から「岡本」の注文あり',
        firstOrderedAt: at('2026-12-03'),
        orderCount: 2,
        candidates: [{ orderName: '岡本', clue: 'device' }],
        firstOrderedOn: '2026-12-03',
        lastOrderedOn: '',
      },
      {
        orderName: '岡本',
        mergedName: '岡本',
        confirmed: true,
        reason: 'これは確認済みなので数えない',
        firstOrderedAt: at('2026-11-01'),
        orderCount: 0,
        candidates: [],
        firstOrderedOn: '2026-11-01',
        lastOrderedOn: '',
      },
      {
        orderName: 'おかもと',
        mergedName: 'おかもと',
        confirmed: false,
        reason: '書き方をそろえると「岡本」と同じ',
        firstOrderedAt: at('2026-11-01'),
        orderCount: 1,
        candidates: [{ orderName: '岡本', clue: 'spelling' }],
        firstOrderedOn: '2026-11-01',
        lastOrderedOn: '',
      },
      {
        orderName: '山田',
        mergedName: '山田',
        confirmed: false,
        reason: '',
        firstOrderedAt: at('2026-12-05'),
        orderCount: 5,
        candidates: [],
        firstOrderedOn: '2026-12-05',
        lastOrderedOn: '',
      },
    ]);
  });

  it('確認待ちの件数（確認が ☐ で候補の理由がある行の数）を返す。☑ の行と、理由のない行は数えない', () => {
    pendingBook();
    expect(call('listCustomers')).toMatchObject({ ok: true, data: { pendingMergeCount: 2 } });
  });

  it('お客さんタブに行がないとき、行は空の配列で、確認待ちは 0 件', () => {
    dashboardBook();
    expect(call('listCustomers')).toEqual({
      ok: true,
      data: { customers: [], pendingMergeCount: 0 },
    });
  });

  it('一覧は読むだけ。ロックを取らず、何も書かない', () => {
    const gas = pendingBook();
    call('listCustomers');
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('シナリオ: 名寄せの確定は、お客さんタブに名前で探して書かれる', () => {
  it('行の順が入れ替わっていても、注文の名前「岡本太郎」の行だけ、集計に使う名前が「岡本」になり、確認が ☑ になる。変えた行を返す', () => {
    const gas = shuffled();
    const before = rowsOfCustomers(gas);
    const res = confirm('岡本太郎', '岡本', true);
    expect(res).toEqual({
      ok: true,
      data: {
        customers: [
          {
            orderName: '岡本太郎',
            mergedName: '岡本',
            confirmed: true,
            reason: '「岡本」と名前の始まりが同じ',
            firstOrderedAt: at('2026-11-01'),
            orderCount: 1,
          },
        ],
      },
    });
    const after = rowsOfCustomers(gas);
    expect(after[1]).toMatchObject({
      注文の名前: '岡本太郎',
      集計に使う名前: '岡本',
      確認: 'TRUE',
    });
    expect([after[0], after[2], after[3]]).toEqual([before[0], before[2], before[3]]);
  });

  it('書くのは、その行の「集計に使う名前」と「確認」の2つのセルだけ。候補の理由、最初の注文、注文回数は書かない', () => {
    const gas = shuffled();
    gas.resetRecords();
    confirm('岡本太郎', '岡本', true);
    expect(gas.writtenValues.length).toBeGreaterThan(0);
    for (const w of gas.writtenValues) {
      expect(w.tab).toBe('お客さん');
      expect(w.row).toBe(3);
      const cols = Array.from({ length: w.values[0]!.length }, (_, i) => w.col + i);
      for (const c of cols) expect([MERGED_COL, CONFIRMED_COL]).toContain(c);
    }
  });

  it('確認を外す（confirmed が false）と、その行の確認が ☐ になり、集計に使う名前は渡した値になる', () => {
    const gas = shuffled();
    expect(confirm('岡本', '岡本さん', false)).toMatchObject({
      ok: true,
      data: { customers: [{ orderName: '岡本', mergedName: '岡本さん', confirmed: false }] },
    });
    expect(rowsOfCustomers(gas)[2]).toMatchObject({ 集計に使う名前: '岡本さん', 確認: 'FALSE' });
  });

  it('集計に使う名前が = で始まっても、セルは数式にならず、文字のまま残る', () => {
    const gas = shuffled();
    confirm('岡本太郎', '=1+1', true);
    const tab = gas.tab('お客さん')!;
    expect(tab.formula(3, MERGED_COL)).toBe('');
    expect(tab.display(3, MERGED_COL)).toBe('=1+1');
  });

  it('ロックの中で、書いた後に flush してから外す', () => {
    const gas = shuffled();
    gas.resetRecords();
    confirm('岡本太郎', '岡本', true);
    expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
    const ev = gas.events;
    const writes = ev.map((e, i) => (/^sheet:お客さん:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((i) => i > ev.indexOf('lock:tryLock') && i < ev.indexOf('flush'))).toBe(
      true,
    );
    expect(ev.indexOf('flush')).toBeLessThan(ev.indexOf('lock:releaseLock'));
  });

  it('ロックが取れなければ、何も書かずに BUSY', () => {
    const gas = shuffled();
    gas.config.lockAcquired = false;
    expect(confirm('岡本太郎', '岡本', true)).toMatchObject({ ok: false, code: 'BUSY' });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('注文の名前の行が0行なら、何も書かずに BAD_REQUEST', () => {
    const gas = shuffled();
    const before = rowsOfCustomers(gas);
    expect(confirm('いない人', '岡本', true)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
    expect(rowsOfCustomers(gas)).toEqual(before);
  });

  it('注文の名前の行が2行以上なら、何も書かずに INVALID（どの行か分からないので書かない）', () => {
    const gas = dashboardBook({
      customers: [customerRow('岡本'), customerRow('佐藤'), customerRow('岡本')],
    });
    const before = rowsOfCustomers(gas);
    expect(confirm('岡本', '佐藤', true)).toEqual({
      ok: false,
      code: 'INVALID',
      detail: 'validation failed',
      errors: [
        {
          tab: 'お客さん',
          places: [
            { row: 2, rowId: null },
            { row: 4, rowId: null },
          ],
          column: '注文の名前',
          message:
            '保存できませんでした。お客さん 2行目と4行目の注文の名前『岡本』が重なっています。PC でスプレッドシートの「非表示のシートを表示」からお客さんタブを開き、増えた方の行を消してから、もう一度操作してください。',
          target: '集計・顧客管理',
          content:
            '保存できませんでした。お客さん 2行目と4行目の注文の名前『岡本』が重なっています。PC でスプレッドシートの「非表示のシートを表示」からお客さんタブを開き、増えた方の行を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(rowsOfCustomers(gas)).toEqual(before);
  });

  it('引数が文字や真偽の形でないとき（注文の名前が空、集計に使う名前が文字でない、確認が真偽でない、引数がない）は、何も書かずに BAD_REQUEST', () => {
    const gas = shuffled();
    for (const args of [
      { orderName: '', mergedName: '岡本', confirmed: true },
      { orderName: 1, mergedName: '岡本', confirmed: true },
      { orderName: '岡本太郎', mergedName: null, confirmed: true },
      { orderName: '岡本太郎', mergedName: '岡本', confirmed: 'yes' },
      { orderName: '岡本太郎', mergedName: '岡本' },
      null,
    ]) {
      expect(call('confirmCustomer', { changes: [args] }), JSON.stringify(args)).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('返り値は成功も拒否も JSON にできる', () => {
    shuffled();
    for (const r of [confirm('岡本太郎', '岡本', true), confirm('いない人', '岡本', true)])
      expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});

describe('シナリオ: 同じ名前の確定を2つの画面から書くと、後から書いた方が残る', () => {
  it('PC とスマホが同じ「岡本太郎」を別の集計に使う名前で確定すると、2つとも成功し、後から送った方の値がお客さんタブに残る', () => {
    const gas = shuffled();
    const pc = confirm('岡本太郎', '岡本', true);
    const phone = confirm('岡本太郎', 'おかもと', true);
    expect(pc).toMatchObject({ ok: true });
    expect(phone).toMatchObject({ ok: true });
    expect(rowsOfCustomers(gas)[1]).toMatchObject({
      注文の名前: '岡本太郎',
      集計に使う名前: 'おかもと',
      確認: 'TRUE',
    });
    expect(call('listCustomers')).toMatchObject({
      data: {
        customers: expect.arrayContaining([expect.objectContaining({ mergedName: 'おかもと' })]),
      },
    });
  });
});

// #176
describe('シナリオ: スプレッドシートの非表示タブで名前が重複したとき、タブを開く操作も案内する', () => {
  it('お客さんタブに「岡本太郎」が2行あるとき名寄せを確定すると、保存されず、重複した行の場所とお客さんタブを開く操作と増えた方の行を消す案内が出る', () => {
    const gas = dashboardBook({
      customers: [customerRow('岡本太郎'), customerRow('佐藤'), customerRow('岡本太郎')],
    });
    const before = rowsOfCustomers(gas);
    expect(confirm('岡本太郎', '岡本', true)).toEqual({
      ok: false,
      code: 'INVALID',
      detail: 'validation failed',
      errors: [
        {
          tab: 'お客さん',
          places: [
            { row: 2, rowId: null },
            { row: 4, rowId: null },
          ],
          column: '注文の名前',
          message:
            '保存できませんでした。お客さん 2行目と4行目の注文の名前『岡本太郎』が重なっています。PC でスプレッドシートの「非表示のシートを表示」からお客さんタブを開き、増えた方の行を消してから、もう一度操作してください。',
          target: '集計・顧客管理',
          content:
            '保存できませんでした。お客さん 2行目と4行目の注文の名前『岡本太郎』が重なっています。PC でスプレッドシートの「非表示のシートを表示」からお客さんタブを開き、増えた方の行を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(rowsOfCustomers(gas)).toEqual(before);
  });
});
