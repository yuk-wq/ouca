// 名寄せの行を作る（設計書 §5.3）。
import { receivedMs } from '../received-at';
import type { CustomerRow, OrderRow } from '../types';
import { normalizeName } from './normalize';

/** 手がかりの強い順。 */
const REASONS = [
  (n: string) => `同じ端末から「${n}」の注文あり`,
  (n: string) => `書き方をそろえると「${n}」と同じ`,
  (n: string) => `「${n}」と名前の始まりが同じ`,
] as const;

/** 名前の始まりが同じで候補にするとき、短い方に要る文字数。 */
const MIN_PREFIX_LENGTH = 2;

/** 受付日時の古い順。読めない受付日時は、読めるものより後ろで、互いに同じ順位。 */
function byReceived(a: string, b: string): number {
  const x = receivedMs(a);
  const y = receivedMs(b);
  if (Number.isNaN(x) || Number.isNaN(y)) return Number(Number.isNaN(x)) - Number(Number.isNaN(y));
  return x - y;
}

type Stat = { count: number; first: string; devices: Set<string> };

/** 集計に使う名前。前後の空白（全角を含む）を除き、空なら注文の名前。 */
export function resolvedMergedName(row: CustomerRow): string {
  return row.mergedName.trim() || row.orderName;
}

/** 候補が行き着く名前。確認済みの行は集計に使う名前、未確認の行は注文の名前。 */
const destination = (row: CustomerRow): string =>
  row.confirmed ? resolvedMergedName(row) : row.orderName;

/** 手がかりの強さ（0 が一番強い）。候補でなければ null。 */
function strength(
  a: { row: CustomerRow; norm: string },
  b: { row: CustomerRow; norm: string },
  stats: Map<string, Stat>,
): number | null {
  const da = stats.get(a.row.orderName)?.devices;
  const db = stats.get(b.row.orderName)?.devices;
  if (da && db && [...da].some((d) => db.has(d))) return 0;
  const na = a.norm;
  const nb = b.norm;
  if (na !== '' && na === nb) return 1;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  if (short.length >= MIN_PREFIX_LENGTH && short !== long && long.startsWith(short)) return 2;
  return null;
}

export function buildCustomerRows(customers: CustomerRow[], orders: OrderRow[]): CustomerRow[] {
  const stats = new Map<string, Stat>();
  for (const o of orders) {
    if (o.status === 'キャンセル') continue;
    // 最初の注文は、読める受付日時がなければ空欄のまま
    const s = stats.get(o.name) ?? { count: 0, first: '', devices: new Set<string>() };
    s.count += 1;
    if (byReceived(o.receivedAt, s.first) < 0) s.first = o.receivedAt;
    if (o.deviceId !== '') s.devices.add(o.deviceId);
    stats.set(o.name, s);
  }

  const known = new Set(customers.map((c) => c.orderName));
  const added: CustomerRow[] = [...stats.entries()]
    .filter(([name]) => !known.has(name))
    .sort(([, a], [, b]) => byReceived(a.first, b.first))
    .map(([name, s]) => ({
      orderName: name,
      mergedName: name,
      confirmed: false,
      reason: '',
      firstOrderedAt: s.first,
      orderCount: s.count,
    }));

  const counted = customers.map((c) => {
    const s = stats.get(c.orderName);
    return { ...c, orderCount: s?.count ?? 0, firstOrderedAt: s?.first ?? c.firstOrderedAt };
  });
  const rows = [...counted, ...added].map((row) => ({ row, norm: normalizeName(row.orderName) }));

  return rows.map((self) => {
    const { row } = self;
    if (row.confirmed) return row;
    const candidates = rows
      .flatMap((other, index) => {
        if (other.row.orderName === row.orderName) return [];
        const rank = strength(self, other, stats);
        return rank === null ? [] : [{ other: other.row, rank, index }];
      })
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          byReceived(a.other.firstOrderedAt, b.other.firstOrderedAt) ||
          a.index - b.index,
      );
    // 候補がすべて確認済みなら、行き着く名前が1種類のときだけ、集計に使う名前をその名前にする。
    const allConfirmed = candidates.length > 0 && candidates.every((c) => c.other.confirmed);
    const destinations = new Set(candidates.map((c) => destination(c.other)));
    const [only] = destinations;
    const settled = allConfirmed && destinations.size === 1 && only !== undefined;
    return {
      ...row,
      mergedName: settled ? only : row.orderName,
      reason:
        settled && only === row.orderName
          ? ''
          : candidates.map((c) => REASONS[c.rank]?.(c.other.orderName)).join('、'),
    };
  });
}

/** 確認待ちの件数。確認が未了で、候補の理由がある行の数。 */
export function countPendingMerges(customers: CustomerRow[]): number {
  return customers.filter((c) => !c.confirmed && c.reason !== '').length;
}
