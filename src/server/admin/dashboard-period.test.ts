// #292
// 集計の期間、受付日時を読めない注文の件数、段階の情報、注文0回の名前（docs/to-be/spec/admin-api.md §5.7、sheets.md）。
// テストダブルの違い得る点: A列の新しいセルを書いた文字と数のまま表示する（本物のシートは値の型を変え得る。U-4（#73））。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cellAt,
  customerCells,
  customerRow,
  dashboardBook,
  fixedNow,
  line,
  order,
  scaleItem,
} from '../../../test/helpers/dashboard-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { DashboardData, ListedCustomer } from '../../shared/admin-api';
import { mergeChanges, mergeGroups } from '../../shared/dashboard/merge';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const V = '1.0.0';
const call = (op: string, args: unknown = {}) =>
  mod.admin(ctxOf(V), { op, systemVersion: V, args });
const data = <T>(op: string, args: unknown = {}): T => {
  const res = call(op, args);
  if (!res.ok) throw new Error(`拒否された: ${res.code} ${res.detail}`);
  return res.data as T;
};
const refresh = () => data<DashboardData>('refreshDashboard');
const read = () => data<DashboardData>('getDashboard');
const listing = () =>
  data<{ customers: ListedCustomer[]; pendingMergeCount: number }>('listCustomers');
const dashboardSheet = () => SpreadsheetApp.getActive()!.getSheetByName('ダッシュボード')!;
const setPeriod = (value: string, revision: number): void => {
  const sheet = SpreadsheetApp.getActive()!.getSheetByName('設定')!;
  sheet.getRange(2, 2, 1, 1).setValues([[value]]);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0]!;
  sheet.getRange(2, headers.indexOf('更新番号') + 1).setValue(revision);
};

describe('シナリオ: 注文0回の未確認の名前は確認待ちの件数と候補から除かれる', () => {
  it('「岡本さん」の注文をすべてキャンセルして更新すると、件数にも候補にも含まれない', () => {
    fixedNow();
    const gas = dashboardBook({
      customers: [customerRow('岡本'), customerRow('岡本さん')],
      orders: [
        order('261201-01', '岡本', '2026-12-01'),
        order('261202-01', '岡本さん', '2026-12-02', { 状態: 'キャンセル' }),
      ],
    });
    expect(refresh().pendingMergeCount).toBe(0);
    const { customers, pendingMergeCount } = listing();
    expect(pendingMergeCount).toBe(0);
    expect(customers.map((c) => c.candidates)).toEqual([[], []]);
    expect(customerCells(gas).map((r) => [r['候補の理由'], r['集計に使う名前']])).toEqual([
      ['', '岡本'],
      ['', '岡本さん'],
    ]);
    expect(mergeGroups(customers)).toEqual([]);
  });
});

describe('シナリオ: 別の人と確定した後に同じ組が再び確認待ちにならない', () => {
  const sameDevice = () =>
    dashboardBook({
      orders: [
        order('261201-01', '佐藤', '2026-12-01', { 端末ID: 'dev-1', 合計g: 100 }),
        order('261202-01', '佐藤花子', '2026-12-02', { 端末ID: 'dev-1', 合計g: 100 }),
      ],
    });

  it('組の全員を「別の人」で一括確定して更新しても、確認待ちに戻らない', () => {
    fixedNow();
    sameDevice();
    expect(refresh().pendingMergeCount).toBe(2);
    const { customers } = listing();
    const [group, ...others] = mergeGroups(customers);
    expect(others).toEqual([]);
    data('confirmCustomer', { changes: mergeChanges(customers, group!, null) });
    expect(listing().pendingMergeCount).toBe(0);
    expect(refresh().pendingMergeCount).toBe(0);
    expect(mergeGroups(listing().customers)).toEqual([]);
  });

  it('同じ人で一括確定して更新すると、確認待ちは 0 で、1人として集計される', () => {
    fixedNow();
    sameDevice();
    refresh();
    const { customers } = listing();
    const same = { persons: ['佐藤', '佐藤花子'], name: '佐藤' };
    data('confirmCustomer', {
      changes: mergeChanges(customers, mergeGroups(customers)[0]!, same),
    });
    expect(listing().pendingMergeCount).toBe(0);
    const after = refresh();
    expect(after.pendingMergeCount).toBe(0);
    expect(after.byPerson.map((p) => [p.name, p.orderCount])).toEqual([['佐藤', 2]]);
  });
});

describe('シナリオ: 集計の期間と受付日時を読めない注文の件数を保存して返す', () => {
  const book = (period = '直近4週') =>
    dashboardBook({
      period,
      orders: [
        order('261215-01', '岡本', '2026-12-15'),
        order('261001-01', '佐藤', '2026-10-01', { 受付日時: '12月3日' }),
        order('261002-01', '佐藤', '2026-10-02', { 受付日時: '' }),
        order('261003-01', '佐藤', '2026-10-03', { 受付日時: '', 状態: 'キャンセル' }),
      ],
    });

  it('集計した時点の期間と、期間を問わないキャンセル以外の読めない注文の件数を、A7、A8、A10、A11 に書いて返す', () => {
    fixedNow();
    const gas = book();
    const refreshed = refresh();
    expect(refreshed).toMatchObject({
      period: '直近4週',
      undatedOrderCount: 2,
      periodSetting: { value: '直近4週', revision: 1 },
    });
    expect([cellAt(gas, 'A7'), cellAt(gas, 'A8'), cellAt(gas, 'A10'), cellAt(gas, 'A11')]).toEqual([
      '集計の期間',
      '直近4週',
      '受付日時を読めない注文',
      '2',
    ]);
    expect(read()).toEqual(refreshed);
  });

  it('期間の設定だけを変えても、再集計するまで period は変わらず、periodSetting は今の値になる', () => {
    fixedNow();
    book();
    refresh();
    setPeriod('直近12週', 2);
    expect(read()).toMatchObject({
      period: '直近4週',
      periodSetting: { value: '直近12週', revision: 2 },
    });
    expect(refresh().period).toBe('直近12週');
  });

  it.each(['', '直近8週'])(
    '設定が「%s」のとき、period は「全期間」で、periodSetting の値は空文字',
    (value) => {
      fixedNow();
      book(value);
      expect(refresh()).toMatchObject({
        period: '全期間',
        periodSetting: { value: '', revision: 1 },
      });
    },
  );

  it('まだ更新していないときと、前の形のシートでは、period と undatedOrderCount が null で、periodSetting は返る', () => {
    const expected = {
      period: null,
      undatedOrderCount: null,
      periodSetting: { value: '直近4週', revision: 1 },
    };
    book();
    expect(read()).toMatchObject({ updatedAt: null, ...expected });
    dashboardBook({
      period: '直近4週',
      dashboard: [['名寄せの確認待ち'], [0], [''], ['最後に更新した日時'], ['2026/12/01 10:00']],
    });
    expect(read()).toMatchObject({ updatedAt: '2026-12-01T10:00:00+09:00', ...expected });
  });
});

describe('シナリオ: 行数が少ないダッシュボードタブでもA列の新セル書き込みで失敗しない', () => {
  it('ダッシュボードタブが5行しかなくても、行を確保してから書く', () => {
    fixedNow();
    const gas = dashboardBook();
    dashboardSheet().deleteRows(6, 995);
    expect(dashboardSheet().getMaxRows()).toBe(5);
    expect(call('refreshDashboard')).toMatchObject({ ok: true });
    expect(cellAt(gas, 'A8')).toBe('全期間');
    expect(cellAt(gas, 'A11')).toBe('0');
  });
});

describe('段階の情報', () => {
  it('今の項目タブから、段階評価の項目の段階の数と両端の名前を返す。消した項目と、段階の数が3から10でない項目は含めない', () => {
    fixedNow();
    dashboardBook({
      items: [
        { ...scaleItem('i01', '焙煎度'), 小さい側の名前: '浅', 大きい側の名前: '深' },
        { ...scaleItem('i02', '酸味'), 段階の数: '' },
        { ...scaleItem('i03', '甘み'), 段階の数: 11 },
      ],
      orders: [order('261215-01', '岡本', '2026-12-15')],
      lines: [line('261215-01', '岡本', '2026-12-15', 'b01', 100, { 項目の値: '{"旧い項目":3}' })],
    });
    const refreshed = refresh();
    expect(refreshed.scaleItems).toEqual(['焙煎度', '酸味', '甘み', '旧い項目']);
    expect(refreshed.scaleItemDetails).toEqual({
      焙煎度: { levels: 7, endLow: '浅', endHigh: '深' },
    });
    expect(read().scaleItemDetails).toEqual(refreshed.scaleItemDetails);
  });
});
