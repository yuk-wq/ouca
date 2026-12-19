// 受付番号（docs/to-be/design.md §3.2 の7）。日付は日本時間。時刻は引数で受け取る。
import { formatPublishedAt } from '../publish/version';

const ORDER_NO = /^(\d{6})-(\d{2,})$/;

/** その日の受付番号の連番の最大に1を足す。連番は2桁まで0で埋め、100件目からは桁を増やす。 */
export function nextOrderNo(now: Date, existingOrderNos: readonly string[]): string {
  const iso = formatPublishedAt(now);
  const day = iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10);
  let max = 0;
  for (const no of existingOrderNos) {
    const m = ORDER_NO.exec(no);
    if (m && m[1] === day) max = Math.max(max, Number(m[2]));
  }
  return `${day}-${String(max + 1).padStart(2, '0')}`;
}
