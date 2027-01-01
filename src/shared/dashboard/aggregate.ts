// ダッシュボードの集計（設計書 §5.2）。
import type { DashboardData } from '../admin-api';
import { TABS } from '../../server/sheets/schema';
import { receivedDate, receivedMs } from '../received-at';
import { resolvedMergedName } from './customers';
import type { AggregationPeriod, CustomerRow, OrderLineRow, OrderRow, ProductRow } from '../types';

export type DashboardInput = {
  orders: OrderRow[];
  lines: OrderLineRow[];
  customers: CustomerRow[];
  products: ProductRow[];
  period: AggregationPeriod | '';
  /** 日本時間の今日。YYYY-MM-DD。 */
  today: string;
};

export type DashboardTables = Pick<DashboardData, 'byProduct' | 'byWeek' | 'byPerson'>;

const FAVORITE_SEPARATOR =
  TABS.flatMap((t) => t.columns).find((c) => c.field === 'favoriteIds')?.separator ?? '\n';

/** 人ごとの表の、よく買う豆の数。 */
const TOP_PRODUCTS = 3;
const DAY_MS = 86_400_000;

/** お気に入りの豆の ID の列の文字を読む。 */
export function parseFavoriteIds(cell: string): string[] {
  return cell
    .split(FAVORITE_SEPARATOR)
    .map((s) => s.trim())
    .filter((s) => s !== '');
}

const dayNumber = (date: string): number => {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
};
const dayText = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10);
/** 月曜の日番号。1970-01-01 は木曜。 */
const mondayOf = (n: number): number => n - ((n + 3) % 7);

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** 期間の最初の日（含む）。期間で絞らないときは null。 */
function periodStart(period: DashboardInput['period'], today: string): string | null {
  const weeks = /^直近(\d+)週$/.exec(period)?.[1];
  if (weeks === undefined) return null;
  return dayText(mondayOf(dayNumber(today)) - 7 * (Number(weeks) - 1));
}

/** 新旧を比べる時刻。受付日時を読めなければ、読める注文より古いとする */
const timeOf = (receivedAt: string): number => {
  const ms = receivedMs(receivedAt);
  return Number.isNaN(ms) ? -Infinity : ms;
};

const isNewer = (
  a: Pick<OrderRow, 'receivedAt' | 'orderNo'>,
  b: Pick<OrderRow, 'receivedAt' | 'orderNo'>,
): boolean => {
  const ta = timeOf(a.receivedAt);
  const tb = timeOf(b.receivedAt);
  return ta > tb || (ta === tb && a.orderNo > b.orderNo);
};

const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

/** 受付日時を読めない注文の件数。キャンセルを除き、集計の期間で絞らない。 */
export const countUndatedOrders = (
  orders: readonly Pick<OrderRow, 'status' | 'receivedAt'>[],
): number =>
  orders.filter((o) => o.status !== 'キャンセル' && receivedDate(o.receivedAt) === null).length;

export function aggregateDashboard(input: DashboardInput): DashboardTables {
  const start = periodStart(input.period, input.today);
  // 期間で絞るときは、受付日時を読めない注文を含めない
  const orders = input.orders.filter(
    (o) =>
      o.status !== 'キャンセル' && (start === null || (receivedDate(o.receivedAt) ?? '') >= start),
  );
  const orderByNo = new Map(orders.map((o) => [o.orderNo, o]));
  const lines = input.lines.filter((l) => orderByNo.has(l.orderNo));

  const customerByName = new Map<string, CustomerRow>();
  for (const c of input.customers)
    if (!customerByName.has(c.orderName)) customerByName.set(c.orderName, c);
  const personOf = (o: OrderRow): string => {
    const c = customerByName.get(o.name);
    return c?.confirmed ? resolvedMergedName(c) : o.name;
  };

  // 豆名: 豆タブの今の名前、なければ一番新しい明細の豆名、なければ ID。
  // 削除した豆は、期間の中にハートだけがあることもあるので、明細は期間とキャンセルで絞らずに探す。
  const productNames = new Map(input.products.map((p) => [p.id, p.name]));
  const newestLine = new Map<string, OrderLineRow>();
  for (const l of input.lines) {
    const cur = newestLine.get(l.productId);
    if (!cur || isNewer(l, cur)) newestLine.set(l.productId, l);
  }
  const nameOf = (id: string): string =>
    productNames.get(id) ?? newestLine.get(id)?.productName ?? id;

  const people = new Map<string, { orders: OrderRow[]; lines: OrderLineRow[] }>();
  for (const o of orders) {
    const g = people.get(personOf(o)) ?? { orders: [], lines: [] };
    g.orders.push(o);
    people.set(personOf(o), g);
  }
  for (const l of lines) {
    const o = orderByNo.get(l.orderNo);
    if (o) people.get(personOf(o))?.lines.push(l);
  }
  const latestOf = (os: OrderRow[]): OrderRow => os.reduce((a, b) => (isNewer(b, a) ? b : a));

  // 豆ごと
  const beans = new Map<
    string,
    { grams: number; buyers: Set<string>; orderNos: Map<string, Set<string>>; hearts: number }
  >();
  const bean = (id: string) => {
    const b = beans.get(id) ?? {
      grams: 0,
      buyers: new Set<string>(),
      orderNos: new Map<string, Set<string>>(),
      hearts: 0,
    };
    beans.set(id, b);
    return b;
  };
  for (const [name, g] of people) {
    for (const l of g.lines) {
      const b = bean(l.productId);
      b.grams += l.grams;
      b.buyers.add(name);
      b.orderNos.set(name, (b.orderNos.get(name) ?? new Set<string>()).add(l.orderNo));
    }
    for (const id of new Set(latestOf(g.orders).favoriteIds)) bean(id).hearts += 1;
  }
  const byProduct: DashboardTables['byProduct'] = [...beans.entries()]
    .sort(([ia, a], [ib, b]) => b.grams - a.grams || cmp(ia, ib))
    .map(([id, b]) => ({
      productName: nameOf(id),
      grams: b.grams,
      buyers: b.buyers.size,
      repeatBuyers: [...b.orderNos.values()].filter((s) => s.size >= 2).length,
      hearts: b.hearts,
    }));

  // 週ごと
  const weeks = new Map<number, { orderCount: number; total: number; grams: number }>();
  for (const o of orders) {
    const date = receivedDate(o.receivedAt);
    if (date === null) continue;
    const monday = mondayOf(dayNumber(date));
    const w = weeks.get(monday) ?? { orderCount: 0, total: 0, grams: 0 };
    w.orderCount += 1;
    w.total += o.total;
    w.grams += o.grams;
    weeks.set(monday, w);
  }
  const byWeek: DashboardTables['byWeek'] = [];
  if (weeks.size > 0) {
    // 直近N週は期間の始まりの週から、それ以外は最初の注文の週から、今日を含む週まで。
    const first = start === null ? Math.min(...weeks.keys()) : mondayOf(dayNumber(start));
    const last = Math.max(mondayOf(dayNumber(input.today)), ...weeks.keys());
    for (let m = first; m <= last; m += 7) {
      byWeek.push({
        weekStartedOn: dayText(m),
        ...(weeks.get(m) ?? { orderCount: 0, total: 0, grams: 0 }),
      });
    }
  }

  // 人ごと
  const byPerson: DashboardTables['byPerson'] = [...people.entries()]
    .map(([name, g]) => {
      const byId = new Map<string, number>();
      for (const l of g.lines) byId.set(l.productId, (byId.get(l.productId) ?? 0) + l.grams);
      const topProducts = [...byId.entries()]
        .sort(([ia, a], [ib, b]) => b - a || cmp(ia, ib))
        .slice(0, TOP_PRODUCTS)
        .map(([id]) => nameOf(id));

      const scale = new Map<string, { weighted: number; grams: number }>();
      for (const l of g.lines) {
        for (const [item, v] of Object.entries(l.values)) {
          if (typeof v !== 'number') continue;
          const s = scale.get(item) ?? { weighted: 0, grams: 0 };
          s.weighted += v * l.grams;
          s.grams += l.grams;
          scale.set(item, s);
        }
      }
      const scaleAverages: Record<string, number> = {};
      for (const [item, s] of scale) {
        if (s.grams > 0) scaleAverages[item] = Math.round((s.weighted / s.grams) * 10) / 10;
      }

      return {
        name,
        orderCount: g.orders.length,
        lastOrderedOn: receivedDate(latestOf(g.orders).receivedAt) ?? '',
        grams: sum(g.orders.map((o) => o.grams)),
        topProducts,
        favorites: latestOf(g.orders).favoriteIds.map(nameOf),
        scaleAverages,
      };
    })
    .sort((a, b) => b.grams - a.grams || cmp(a.name, b.name));

  return { byProduct, byWeek, byPerson };
}
