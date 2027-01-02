// #62
import { describe, expect, it } from 'vitest';
import {
  fullDateTime,
  homeDateTime,
  jstToday,
  orderDateTime,
  periodLabel,
  recentPeriod,
  shortDateTime,
} from './format';

const NOW = new Date('2026-12-29T12:00:00+09:00');

describe('日時の表示', () => {
  it('ホームの最終公開日時は、日本時間の月/日（曜日）時:分', () => {
    expect(homeDateTime('2026-11-21T09:00:00+09:00', NOW)).toBe('11/21（土）9:00');
    expect(homeDateTime('2026-11-20T15:05:00Z', NOW)).toBe('11/21（土）0:05');
  });

  it('今年でない日時には年を付ける', () => {
    expect(homeDateTime('2025-12-22T16:55:00+09:00', NOW)).toBe('2025/12/22（月）16:55');
    expect(orderDateTime('2025-12-22T16:55:00+09:00', NOW)).toBe('2025/12/22（月）16:55');
  });

  it('注文の受付日時は、時を2桁にする', () => {
    expect(orderDateTime('2026-12-29T09:12:00+09:00', NOW)).toBe('12/29（火）09:12');
  });

  it.each(['12/3', '', 'きのう 3', '2026-13-40'])(
    'listOrders が読めないとする受付日時「%s」は null',
    (text) => {
      expect(orderDateTime(text, NOW)).toBeNull();
    },
  );
});

describe('注文の期間', () => {
  it('今日は日本時間の日付', () => {
    expect(jstToday(new Date('2026-12-28T15:00:00Z'))).toBe('2026-12-29');
    expect(jstToday(new Date('2026-12-28T14:59:59Z'))).toBe('2026-12-28');
  });

  it('直近8週間は、今日を含む56日', () => {
    expect(recentPeriod(NOW)).toEqual({ from: '2026-11-04', to: '2026-12-29' });
  });

  it('期間の見出し', () => {
    expect(periodLabel(null, null, NOW)).toBe('直近8週間');
    expect(periodLabel('2026-07-01', '2026-12-31', NOW)).toBe('7/1〜12/31');
    expect(periodLabel('2025-07-01', '2026-12-31', NOW)).toBe('2025/7/1〜12/31');
    expect(periodLabel(null, '2026-12-31', NOW)).toBe('〜12/31');
    expect(periodLabel('2026-07-01', null, NOW)).toBe('7/1〜');
  });
});

// #64
it('集計の日時は今年なら月/日と時:分、更新の日時は年/月/日と時:分で、日本時間にする', () => {
  expect(shortDateTime('2026-11-20T15:05:00Z', NOW)).toBe('11/21 00:05');
  expect(shortDateTime('2025-12-30T18:20:00+09:00', NOW)).toBe('2025/12/30 18:20');
  expect(fullDateTime('2026-01-05T09:01:00+09:00')).toBe('2026/01/05 09:01');
});
