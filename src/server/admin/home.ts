// ホームの件数と、今週の区切り（T4-12。#163。docs/to-be/spec/admin-api.md §5.2）。判断と変換だけの純粋関数。時刻は引数で受け取る。
import type { HomeData } from '../../shared/admin-api';
import { countPendingMerges } from '../../shared/dashboard/customers';
import { ERROR_LOG, orderStateOf } from '../sheets/schema';

/** 注文（DB タブの行）。receivedAt は `YYYY-MM-DDTHH:mm:ss+09:00`。 */
export type HomeOrder = { status: string; receivedAt: string; total: number };
/** `_記録` タブの行。 */
export type HomeLogRow = { at: string; kind: string };
/** お客さんタブの行。 */
export type HomeCustomer = { confirmed: boolean; reason: string; orderCount: number };

export type HomeCountsInput = {
  orders: readonly HomeOrder[];
  errorLog: readonly HomeLogRow[];
  customers: readonly HomeCustomer[];
};

export type HomeCounts = Pick<
  HomeData,
  | 'weekStartedOn'
  | 'weekOrderCount'
  | 'weekTotal'
  | 'newOrderCount'
  | 'notifyFailures7d'
  | 'pendingMergeCount'
>;

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** 今週の初日（日本時間の月曜 0:00）の時刻。 */
function weekStartMs(now: Date): number {
  const jst = now.getTime() + JST_OFFSET_MS;
  const day = Math.floor(jst / DAY_MS) * DAY_MS;
  const sinceMonday = (new Date(day).getUTCDay() + 6) % 7;
  return day - sinceMonday * DAY_MS - JST_OFFSET_MS;
}

/** 今週の初日（日本時間の月曜。YYYY-MM-DD）。 */
export const weekStartedOn = (now: Date): string =>
  new Date(weekStartMs(now) + JST_OFFSET_MS).toISOString().slice(0, 10);

/** 今週の注文、新しい注文、通知メールの失敗（直近7日）、名寄せの確認待ちの件数。 */
export function homeCounts(input: HomeCountsInput, now: Date): HomeCounts {
  const start = weekStartMs(now);
  const week = input.orders.filter((o) => {
    const t = Date.parse(o.receivedAt);
    return t >= start && t < start + WEEK_MS && o.status !== 'キャンセル';
  });
  return {
    weekStartedOn: weekStartedOn(now),
    weekOrderCount: week.length,
    weekTotal: week.reduce((sum, o) => sum + o.total, 0),
    newOrderCount: input.orders.filter((o) => orderStateOf(o.status) === '新規').length,
    notifyFailures7d: input.errorLog.filter(
      (r) => ERROR_LOG.kinds.includes(r.kind) && Date.parse(r.at) >= now.getTime() - WEEK_MS,
    ).length,
    pendingMergeCount: countPendingMerges(input.customers),
  };
}
