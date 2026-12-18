// 名寄せの行を作る（設計書 §5.3）。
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

type Stat = { count: number; first: string; devices: Set<string> };

/** 手がかりの強さ（0 が一番強い）。候補でなければ null。 */
function strength(a: CustomerRow, b: CustomerRow, stats: Map<string, Stat>): number | null {
  const da = stats.get(a.orderName)?.devices;
  const db = stats.get(b.orderName)?.devices;
  if (da && db && [...da].some((d) => db.has(d))) return 0;
  const na = normalizeName(a.orderName);
  const nb = normalizeName(b.orderName);
  if (na !== '' && na === nb) return 1;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  if (short.length >= MIN_PREFIX_LENGTH && short !== long && long.startsWith(short)) return 2;
  return null;
}

export function buildCustomerRows(customers: CustomerRow[], orders: OrderRow[]): CustomerRow[] {
  const stats = new Map<string, Stat>();
  for (const o of orders) {
    if (o.status === 'キャンセル') continue;
    const s = stats.get(o.name) ?? { count: 0, first: o.receivedAt, devices: new Set<string>() };
    s.count += 1;
    if (o.receivedAt < s.first) s.first = o.receivedAt;
    if (o.deviceId !== '') s.devices.add(o.deviceId);
    stats.set(o.name, s);
  }

  const known = new Set(customers.map((c) => c.orderName));
  const added: CustomerRow[] = [...stats.entries()]
    .filter(([name]) => !known.has(name))
    .sort(([, a], [, b]) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0))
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
  const rows = [...counted, ...added];

  return rows.map((row) => {
    if (row.confirmed) return row;
    const candidates = rows
      .flatMap((other, index) => {
        if (other.orderName === row.orderName) return [];
        const rank = strength(row, other, stats);
        return rank === null ? [] : [{ other, rank, index }];
      })
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          (a.other.firstOrderedAt < b.other.firstOrderedAt
            ? -1
            : a.other.firstOrderedAt > b.other.firstOrderedAt
              ? 1
              : 0) ||
          a.index - b.index,
      );
    const only = candidates.length === 1 ? candidates[0]?.other : undefined;
    return {
      ...row,
      mergedName: only?.confirmed ? only.mergedName : row.orderName,
      reason: candidates.map((c) => REASONS[c.rank]?.(c.other.orderName)).join('、'),
    };
  });
}

/** 確認待ちの件数。確認が未了で、候補の理由がある行の数。 */
export function countPendingMerges(customers: CustomerRow[]): number {
  return customers.filter((c) => !c.confirmed && c.reason !== '').length;
}
