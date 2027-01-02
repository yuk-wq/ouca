// 管理画面の金額、日時、期間の表示。純粋関数（時刻は引数で受け取る）。
import { receivedMs } from '../../../shared/received-at';

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 「完了」「キャンセル」「すべて」の初めの期間。listOrders の from と to が両方 null のときと同じ日数。 */
const RECENT_DAYS = 56;

export const yen = (amount: number): string => `${amount.toLocaleString('ja-JP')}円`;

const pad = (n: number): string => String(n).padStart(2, '0');
const jst = (ms: number): Date => new Date(ms + JST_OFFSET_MS);
const dateOf = (ms: number): string => jst(ms).toISOString().slice(0, 10);
const timeOf = (iso: string): string => jst(Date.parse(iso)).toISOString().slice(11, 16);

function dateTime(ms: number, now: Date, hour: (h: number) => string): string {
  const d = jst(ms);
  const thisYear = d.getUTCFullYear() === jst(now.getTime()).getUTCFullYear();
  const date = `${thisYear ? '' : `${d.getUTCFullYear()}/`}${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
  const weekday = '日月火水木金土'[d.getUTCDay()];
  return `${date}（${weekday}）${hour(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export const homeDateTime = (iso: string, now: Date): string =>
  dateTime(Date.parse(iso), now, String);

/** 受付日時の表示。読めるかの規則は listOrders と同じ関数で決め、読めなければ null。 */
export function orderDateTime(text: string, now: Date): string | null {
  const ms = receivedMs(text);
  return Number.isNaN(ms) ? null : dateTime(ms, now, pad);
}

export const jstToday = (now: Date): string => dateOf(now.getTime());

export const recentPeriod = (now: Date): { from: string; to: string } => ({
  from: dateOf(now.getTime() - (RECENT_DAYS - 1) * DAY_MS),
  to: jstToday(now),
});

/** 月と日。 */
export const monthDay = (date: string): string => date.split('-').slice(1).map(Number).join('/');

/** 月と日。今年でない日付には年を付ける。 */
export function shortDate(date: string, now: Date): string {
  const year = date.slice(0, 4);
  return `${year === jstToday(now).slice(0, 4) ? '' : `${year}/`}${monthDay(date)}`;
}

/** 集計の日時（12/30 18:20）。 */
export const shortDateTime = (iso: string, now: Date): string =>
  `${shortDate(dateOf(Date.parse(iso)), now)} ${timeOf(iso)}`;

/** 更新の日時（2026/12/22 17:01）。 */
export const fullDateTime = (iso: string): string =>
  `${dateOf(Date.parse(iso)).replace(/-/g, '/')} ${timeOf(iso)}`;

/** 期間の見出し。今年でない日付には年を付ける。 */
export function periodLabel(from: string | null, to: string | null, now: Date): string {
  if (from === null && to === null) return '直近8週間';
  const short = (date: string | null): string => (date === null ? '' : shortDate(date, now));
  return `${short(from)}〜${short(to)}`;
}
