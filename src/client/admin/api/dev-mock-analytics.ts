// 手元の開発サーバー用のモックのうち、集計・顧客管理の操作。名前の統合と期間を、開いている間だけ覚える。
import { moduleData } from '../../../../mock/admin/examples';
import type { DashboardData, ListedCustomer, MergeCandidate } from '../../../shared/admin-api';
import { countPendingMerges } from '../../../shared/dashboard/customers';
import type { Handlers } from './dev-mock-editors';

const LONG_NAME = '勘解由小路 長宗我部左衛門太郎清麿之丞鐵之助藤原朝臣信長公之';
const listed = (
  orderName: string,
  orderCount: number,
  lastOrderedOn: string,
  candidates: MergeCandidate[] = [],
): ListedCustomer => ({
  orderName,
  mergedName: orderName,
  confirmed: false,
  reason: candidates.length > 0 ? '候補あり' : '',
  firstOrderedAt: '2026-11-01T10:00:00+09:00',
  firstOrderedOn: '2026-11-01',
  orderCount,
  lastOrderedOn,
  candidates,
});

const WEEK_TOTALS = [4600, 5200, 3400, 5900, 4900, 5500, 6700, 6000, 8400, 5700, 6300, 2900];

export function createAnalyticsMock() {
  let customers = [
    listed('佐藤', 4, '2026-12-05', [
      { orderName: '佐藤花子', clue: 'device' },
      { orderName: '佐藤太郎', clue: 'prefix' },
    ]),
    listed('佐藤花子', 2, '2026-12-19', [{ orderName: '佐藤', clue: 'device' }]),
    listed('佐藤太郎', 1, '2026-11-30', [{ orderName: '佐藤', clue: 'prefix' }]),
    listed('岡本', 3, '2026-12-12', [{ orderName: 'オカモト', clue: 'spelling' }]),
    listed('オカモト', 1, '2026-11-21', [{ orderName: '岡本', clue: 'spelling' }]),
    listed('さとう', 2, '2026-12-20'),
    { ...listed('サトウ', 1, '2026-11-18'), mergedName: 'さとう', confirmed: true },
    listed(LONG_NAME, 128, '2026-12-28'),
  ];
  let dashboard: DashboardData = {
    ...moduleData.getDashboard,
    byProduct: [
      {
        productName: 'エチオピア イルガチェフェ',
        grams: 4200,
        buyers: 8,
        repeatBuyers: 5,
        hearts: 4,
      },
      { productName: 'コロンビア ナチュラル', grams: 1500, buyers: 3, repeatBuyers: 1, hearts: 2 },
      { productName: 'マンデリン', grams: 0, buyers: 0, repeatBuyers: 0, hearts: 1 },
    ],
    byWeek: WEEK_TOTALS.map((total, i) => ({
      weekStartedOn: new Date(Date.UTC(2026, 9, 12 + i * 7)).toISOString().slice(0, 10),
      orderCount: 4,
      grams: total / 5,
      total,
    })),
    byPerson: [LONG_NAME, 'さとう'].map((name, i) => ({
      ...moduleData.getDashboard.byPerson[0]!,
      name,
      grams: 2400 - i * 1100,
    })),
    period: '直近12週',
  };

  const handlers: Handlers = {
    getDashboard: () => dashboard,
    refreshDashboard: () =>
      (dashboard = { ...dashboard, period: dashboard.periodSetting.value || '全期間' }),
    listCustomers: () => ({ customers, pendingMergeCount: countPendingMerges(customers) }),
    confirmCustomer: ({ changes }) => {
      customers = customers.map((c) => ({
        ...c,
        ...changes.find((change) => change.orderName === c.orderName),
      }));
      return {
        customers: customers.filter((c) => changes.some((n) => n.orderName === c.orderName)),
      };
    },
  };
  return {
    handlers,
    pendingCount: () => countPendingMerges(customers),
    setPeriod: (periodSetting: DashboardData['periodSetting']) =>
      (dashboard = { ...dashboard, periodSetting }),
  };
}
