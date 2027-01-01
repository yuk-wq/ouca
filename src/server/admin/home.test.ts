// T4-12（#163）。ホームの今週の区切りと件数の、純粋関数のテスト。時刻は引数で渡す。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import { homeCounts, weekStartedOn, type HomeCountsInput } from './home';

const EMPTY: HomeCountsInput = { orders: [], errorLog: [], customers: [] };
/** 2026-12-20（日曜）12:00 日本時間 */
const NOW = new Date('2026-12-20T03:00:00Z');

describe('シナリオ: ホームの状態が返る（今週の区切り）', () => {
  it.each([
    ['日曜の終わり（日本時間 23:59:59）は、前の月曜', '2026-12-13T14:59:59Z', '2026-12-07'],
    ['月曜 0:00 ちょうど（日本時間）は、その月曜', '2026-12-13T15:00:00Z', '2026-12-14'],
    ['月曜の途中', '2026-12-14T03:00:00Z', '2026-12-14'],
    ['日曜 12:00', '2026-12-20T03:00:00Z', '2026-12-14'],
    [
      '協定世界時では日曜でも、日本時間で月曜 0:00 を過ぎていれば、その月曜',
      '2026-12-20T15:00:01Z',
      '2026-12-21',
    ],
    ['月をまたぐ（日本時間 2026-12-31 木曜）', '2026-12-31T03:00:00Z', '2026-12-28'],
    ['年をまたぐ（日本時間 2027-01-01 金曜）', '2027-01-01T03:00:00Z', '2026-12-28'],
  ])('%s', (_label, iso, expected) => {
    expect(weekStartedOn(new Date(iso))).toBe(expected);
  });

  it('homeCounts の weekStartedOn は weekStartedOn と同じ', () => {
    expect(homeCounts(EMPTY, NOW).weekStartedOn).toBe(weekStartedOn(NOW));
  });
});

describe('シナリオ: ホームの状態が返る（今週の注文）', () => {
  const order = (status: string, receivedAt: string, total: number) => ({
    status,
    receivedAt,
    total,
  });

  it('注文が0件なら、件数と金額はすべて 0', () => {
    expect(homeCounts(EMPTY, NOW)).toEqual({
      weekStartedOn: '2026-12-14',
      weekOrderCount: 0,
      weekTotal: 0,
      newOrderCount: 0,
      notifyFailures7d: 0,
      pendingMergeCount: 0,
    });
  });

  it('受付日時が月曜 0:00 ちょうどの注文は今週、前の日曜 23:59:59 の注文は今週に入らない', () => {
    const counts = homeCounts(
      {
        ...EMPTY,
        orders: [
          order('完了', '2026-12-14T00:00:00+09:00', 1000),
          order('完了', '2026-12-13T23:59:59+09:00', 400),
        ],
      },
      NOW,
    );
    expect(counts.weekOrderCount).toBe(1);
    expect(counts.weekTotal).toBe(1000);
  });

  it('今週の最後（日曜 23:59:59）の注文は今週に入る', () => {
    const counts = homeCounts(
      { ...EMPTY, orders: [order('新規', '2026-12-20T23:59:59+09:00', 700)] },
      NOW,
    );
    expect(counts.weekOrderCount).toBe(1);
    expect(counts.weekTotal).toBe(700);
  });

  it('キャンセルの注文は、今週の件数と金額に入らない', () => {
    const counts = homeCounts(
      {
        ...EMPTY,
        orders: [
          order('完了', '2026-12-15T10:00:00+09:00', 1200),
          order('キャンセル', '2026-12-16T10:00:00+09:00', 5000),
          order('完了', '2026-12-17T10:00:00+09:00', 800),
        ],
      },
      NOW,
    );
    expect(counts.weekOrderCount).toBe(2);
    expect(counts.weekTotal).toBe(2000);
  });

  it('新しい注文の件数は、状態が「新規」の注文の数で、期間を問わない（先週以前も数える）', () => {
    const counts = homeCounts(
      {
        ...EMPTY,
        orders: [
          order('新規', '2026-12-15T10:00:00+09:00', 100),
          order('新規', '2026-11-01T10:00:00+09:00', 100),
          order('完了', '2026-12-15T10:00:00+09:00', 100),
          order('キャンセル', '2026-12-15T10:00:00+09:00', 100),
        ],
      },
      NOW,
    );
    expect(counts.newOrderCount).toBe(2);
    expect(counts.weekOrderCount).toBe(2);
  });

  it('状態が空欄か3つの値以外の注文は、新しい注文の件数に数える', () => {
    const counts = homeCounts(
      {
        ...EMPTY,
        orders: [
          order('', '2026-12-15T10:00:00+09:00', 100),
          order('不明', '2026-12-15T10:00:00+09:00', 100),
          order('完了', '2026-12-15T10:00:00+09:00', 100),
        ],
      },
      NOW,
    );
    expect(counts.newOrderCount).toBe(2);
  });
});

describe('シナリオ: ホームの状態が返る（通知メールの失敗）', () => {
  const log = (at: string, kind = '通知メール') => ({ at, kind });

  it('種類が「通知メール」で、日時が今から7×24時間以内の行を数える。ちょうど7×24時間前は数え、1秒前は数えない', () => {
    const counts = homeCounts(
      {
        ...EMPTY,
        errorLog: [
          log('2026-12-19T10:00:00+09:00'),
          log('2026-12-13T12:00:00+09:00'),
          log('2026-12-13T11:59:59+09:00'),
          log('2026-11-01T00:00:00+09:00'),
        ],
      },
      NOW,
    );
    expect(counts.notifyFailures7d).toBe(2);
  });

  it('種類が「通知メール」でない行は数えない', () => {
    const counts = homeCounts(
      {
        ...EMPTY,
        errorLog: [
          log('2026-12-19T10:00:00+09:00', '別の種類'),
          log('2026-12-19T10:00:00+09:00', ''),
        ],
      },
      NOW,
    );
    expect(counts.notifyFailures7d).toBe(0);
  });
});

describe('シナリオ: ホームの状態が返る（名寄せの確認待ち）', () => {
  it('確認の印がなく、理由が空でない行だけを数える。理由の前後の空白（全角を含む）は除く', () => {
    const counts = homeCounts(
      {
        ...EMPTY,
        customers: [
          { confirmed: false, reason: 'ほかの名前と似ている', orderCount: 1 },
          { confirmed: false, reason: '  同じ人かもしれない ', orderCount: 2 },
          { confirmed: true, reason: 'ほかの名前と似ている', orderCount: 1 },
          { confirmed: false, reason: '', orderCount: 1 },
          { confirmed: false, reason: ' 　 ', orderCount: 1 },
        ],
      },
      NOW,
    );
    expect(counts.pendingMergeCount).toBe(2);
  });
});
