// メニューのバージョンと公開日時の形（docs/to-be/spec/data-model.md §3 の version、publishedAt）。時刻と乱数は引数で受け取る。
import type { RandomFn } from '../../shared/menu/ids';
import type { IsoDateTime } from '../../shared/types';

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const SUFFIX_CHARS = '0123456789abcdefghijklmnopqrstuvwxyz';
const SUFFIX_LENGTH = 4;

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/** 日本時間の日時の各部分。 */
function jstParts(now: Date) {
  const d = new Date(now.getTime() + JST_OFFSET_MS);
  return {
    date: `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`,
  };
}

/** 公開日時。日本時間の `YYYY-MM-DDTHH:mm:ss+09:00`。 */
export function formatPublishedAt(now: Date): IsoDateTime {
  const { date, time } = jstParts(now);
  return `${date}T${time}+09:00`;
}

/** メニューのバージョン。日本時間の公開日時と4字の乱数をつなぐ `YYYYMMDD-HHmmss-xxxx`。 */
export function formatMenuVersion(now: Date, suffix: string): string {
  const { date, time } = jstParts(now);
  return `${date.replace(/-/g, '')}-${time.replace(/:/g, '')}-${suffix}`;
}

/** `[0-9a-z]` の4字。 */
export function randomSuffix(random: RandomFn): string {
  let out = '';
  for (let i = 0; i < SUFFIX_LENGTH; i++) {
    const r = random();
    const index = Number.isFinite(r) ? Math.floor(r * SUFFIX_CHARS.length) : 0;
    out += SUFFIX_CHARS[Math.min(SUFFIX_CHARS.length - 1, Math.max(0, index))];
  }
  return out;
}
