// 集計・顧客管理のテストで共通に使うデータと操作（#64）。テストのファイルではない。
import type { DashboardData, ListedCustomer } from '../../../../shared/admin-api';
import { flush, home, press, setup, type SetupOptions } from './admin-harness';

export const dashboard = (over: Partial<DashboardData> = {}): DashboardData => ({
  updatedAt: '2026-12-28T18:20:00+09:00',
  byProduct: [
    { productName: 'ケニア', grams: 400, buyers: 3, repeatBuyers: 1, hearts: 2 },
    { productName: 'ブラジル', grams: 0, buyers: 0, repeatBuyers: 0, hearts: 1 },
  ],
  byWeek: [
    { weekStartedOn: '2026-12-21', orderCount: 2, total: 3000, grams: 600 },
    { weekStartedOn: '2026-12-28', orderCount: 1, total: 1200, grams: 200 },
  ],
  byPerson: [
    {
      name: '高橋',
      orderCount: 6,
      lastOrderedOn: '2026-12-28',
      grams: 2400,
      topProducts: ['ケニア', 'ブラジル'],
      favorites: ['ケニア'],
      scaleAverages: { 焙煎度: 4.2, 旧項目: 3 },
    },
  ],
  scaleItems: ['焙煎度', '旧項目'],
  scaleItemDetails: { 焙煎度: { levels: 7, endLow: '浅', endHigh: '深' } },
  pendingMergeCount: 0,
  period: '直近12週',
  undatedOrderCount: 0,
  periodSetting: { value: '直近12週', revision: 2 },
  ...over,
});

export const customer = (
  orderName: string,
  over: Partial<ListedCustomer> = {},
): ListedCustomer => ({
  orderName,
  mergedName: orderName,
  confirmed: false,
  reason: (over.candidates ?? []).length > 0 ? '理由あり' : '',
  firstOrderedAt: '2026-11-01T10:00:00+09:00',
  orderCount: 1,
  candidates: [],
  firstOrderedOn: '2026-11-01',
  lastOrderedOn: '2026-12-05',
  ...over,
});

export const listed = (customers: ListedCustomer[]) => ({
  customers,
  pendingMergeCount: customers.filter((c) => !c.confirmed && c.reason !== '').length,
});

/** 佐藤は、佐藤花子と同じ端末で、佐藤太郎と名前の先頭が同じ。 */
export const SATO = [
  customer('佐藤', {
    orderCount: 4,
    candidates: [
      { orderName: '佐藤花子', clue: 'device' },
      { orderName: '佐藤太郎', clue: 'prefix' },
    ],
  }),
  customer('佐藤花子', {
    orderCount: 2,
    lastOrderedOn: '2026-12-19',
    candidates: [{ orderName: '佐藤', clue: 'device' }],
  }),
  customer('佐藤太郎', {
    lastOrderedOn: '2026-11-30',
    candidates: [{ orderName: '佐藤', clue: 'prefix' }],
  }),
];
export const TAKAHASHI = [
  customer('高橋', { confirmed: true, orderCount: 5, lastOrderedOn: '2026-12-28' }),
  customer('高橋 美咲', { confirmed: true, mergedName: '高橋' }),
];
export const OKAMOTO = [
  customer('岡本', { orderCount: 3, candidates: [{ orderName: 'オカモト', clue: 'spelling' }] }),
  customer('オカモト', { candidates: [{ orderName: '岡本', clue: 'spelling' }] }),
];

/** ホームから集計・顧客管理を開き、path の行を順に押す。 */
export async function openAnalytics(
  path: (string | RegExp)[] = [],
  ops: SetupOptions['ops'] = {},
  customers: ListedCustomer[] = [...SATO, ...TAKAHASHI],
) {
  const view = setup({
    ops: {
      getHome: () => home(),
      getDashboard: () => dashboard(),
      listCustomers: () => listed(customers),
      ...ops,
    },
  });
  await flush();
  for (const name of [/^集計・顧客管理/, ...path]) await press(name);
  return view;
}
