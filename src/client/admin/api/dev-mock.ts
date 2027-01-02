// 手元の開発サーバー用のモック（`npm run dev:admin`）。切り替え、編集、注文の変更、公開を、開いている間だけ覚える。本番のビルドには入れない。
import { loaderData, moduleData } from '../../../../mock/admin/examples';
import catalogJson from '../../../../mock/catalog.json';
import type { AdminOrder, LoaderOp } from '../../../shared/admin-api';
import type { Catalog, ProductRow } from '../../../shared/types';
import { createAnalyticsMock } from './dev-mock-analytics';
import { createEditorMock, type Handlers } from './dev-mock-editors';
import type { AdminApi } from './types';

const catalog = catalogJson as Catalog;
const SYSTEM_VERSION = {
  ...loaderData.getSystemVersion,
  canRollback: true,
  previousVersion: '1.2.0',
  lastUpdatedAt: '2026-12-22T17:01:00+09:00',
};
const DELAY_MS = import.meta.env.MODE === 'test' ? 0 : 600;

function initialProducts(): ProductRow[] {
  const ids = new Map(catalog.items.map((i) => [i.name, i.id]));
  return catalog.products.map((p, i) => ({
    ...p,
    icon: p.icon ?? '',
    price100g: null,
    visible: i % 3 !== 2,
    values: Object.fromEntries(Object.entries(p.values).map(([k, v]) => [ids.get(k) ?? k, v])),
    revision: 1,
  }));
}

export function createMockAdminApi(): AdminApi {
  const editors = createEditorMock(initialProducts());
  const { beans } = editors;
  const analytics = createAnalyticsMock();
  let orders: AdminOrder[] = moduleData.listOrders.orders.map((o) => ({ ...o }));
  let unpublished = { hasUnpublishedChanges: true, unpublishedCount: 2 };
  let publishedAt = moduleData.getHome.publishedAt;

  const handlers: Handlers = {
    ...editors.handlers,
    ...analytics.handlers,
    getHome: () => ({
      ...moduleData.getHome,
      ...unpublished,
      publishedAt,
      pendingMergeCount: analytics.pendingCount(),
      newOrderCount: orders.filter((o) => o.status === '新規').length,
    }),
    listProducts: () => ({
      ...moduleData.listProducts,
      categories: editors.categories.rows(),
      items: editors.items.rows(),
      optionColumns: editors.optionColumns(),
      products: beans.rows(),
      ...unpublished,
    }),
    setProductFlags: ({ id, revision, flags }) => {
      const before = beans.rows().find((p) => p.id === id);
      const saved = before
        ? beans.save({ id, revision, fields: { ...before, ...flags } }, before)
        : null;
      if (saved) unpublished = { hasUnpublishedChanges: true, unpublishedCount: 2 };
      return saved;
    },
    deleteProducts: ({ targets }) => {
      const ids = targets.map((t) => t.id);
      beans.set(beans.rows().filter((p) => !ids.includes(p.id)));
      return { ids };
    },
    saveSettings: (args) => {
      const period = args.changes.aggregationPeriod;
      if (period) analytics.setPeriod({ value: period.value, revision: period.revision + 1 });
      return editors.handlers.saveSettings!(args);
    },
    getUnpublishedCount: () => unpublished,
    previewPublish: () => ({
      ...moduleData.previewPublish,
      changes: unpublished.hasUnpublishedChanges
        ? moduleData.previewPublish.changes
        : { ...moduleData.previewPublish.changes, count: 0, categories: [], products: [] },
    }),
    publish: () => {
      unpublished = { hasUnpublishedChanges: false, unpublishedCount: 0 };
      publishedAt = new Date().toISOString();
      return { ...moduleData.publish, publishedAt };
    },
    listOrders: ({ status }) => {
      const found = orders.filter((o) => status === null || o.status === status);
      return {
        orders: found,
        truncated: false,
        matchedCount: found.length,
        unconfirmedPaymentCount:
          status === '完了' ? found.filter((o) => !o.paymentConfirmed).length : null,
      };
    },
    setOrderStatus: ({ orderNo, status }) => {
      orders = orders.map((o) => (o.orderNo === orderNo ? { ...o, status } : o));
      return { orderNo, status };
    },
    setOrderPayment: ({ orderNo, paymentConfirmed }) => {
      orders = orders.map((o) => (o.orderNo === orderNo ? { ...o, paymentConfirmed } : o));
      return { orderNo, paymentConfirmed };
    },
  };

  const reply = async (data: unknown): Promise<unknown> => {
    await new Promise((resolve) => setTimeout(resolve, DELAY_MS));
    if (data === null) {
      return { ok: false, code: 'CONFLICT', detail: 'mock', currentRevisions: {} };
    }
    return { ok: true, data };
  };
  return {
    call: (op, args) => {
      const handler = handlers[op] as ((a: unknown) => unknown) | undefined;
      return reply(handler ? handler(args) : moduleData[op]) as never;
    },
    callLoader: (op: LoaderOp) =>
      reply(op === 'getSystemVersion' ? SYSTEM_VERSION : loaderData[op]) as never,
  };
}
