// 手元の開発サーバー用のモック（T5-2、#34。app-screens.md §9）。本番のビルドには入れない。
import defaultCatalogJson from '../../../mock/catalog.json';
import type { Catalog, OrderResult } from '../../shared/types';
import { APP_VERSION } from '../../shared/version';
import { createMockApi } from './mock';
import { ApiTransportError, type AppApiClient } from './types';

const variants = import.meta.glob('../../../mock/variants/*.json');

async function loadCatalog(name: string | null): Promise<Catalog> {
  const load = variants[`../../../mock/variants/${name}.json`];
  if (!load) return defaultCatalogJson as Catalog;
  const json = ((await load()) as { default: unknown }).default as { catalog?: Catalog };
  // 行のモックと組になったファイルは、catalog の欄がメニュー
  return json.catalog ?? (json as unknown as Catalog);
}

/** 選びやすい豆（売り切れでない最初の豆）を1つ売り切れにした、バージョンの違うメニュー。 */
function changedMenu(catalog: Catalog): Catalog {
  const target = catalog.products.find((p) => !p.soldOut)?.id;
  return {
    ...catalog,
    version: `${catalog.version}-changed`,
    products: catalog.products.map((p) => (p.id === target ? { ...p, soldOut: true } : p)),
  };
}

function failure(code: string, catalog: Catalog, productIds: string[]): OrderResult | null {
  const message = `モックの結果: ${code}`;
  switch (code) {
    case 'CLOSED':
    case 'LIMIT':
    case 'INVALID':
    case 'BUSY':
    case 'OUTDATED':
      return { ok: false, code, message };
    case 'SOLD_OUT':
      return { ok: false, code, message, productIds };
    case 'CHANGED':
      return { ok: false, code, message, catalog: changedMenu(catalog) };
    default:
      return null;
  }
}

/** search は画面の URL の引数。mock=<名前> でメニュー、result=<code> で注文の結果を決める。 */
export async function createDevMockApi(search: string): Promise<AppApiClient> {
  const params = new URLSearchParams(search);
  const catalog = await loadCatalog(params.get('mock'));
  const base = createMockApi({ catalog });
  const code = params.get('result') ?? '';
  let closed = false;

  return {
    async getCatalog() {
      const data = closed
        ? { ...catalog, settings: { ...catalog.settings, accepting: false } }
        : catalog;
      return { ok: true, systemVersion: APP_VERSION, data };
    },
    async placeOrder(order) {
      if (code === 'NETWORK') throw new ApiTransportError('モックの通信の失敗');
      if (code === 'FAILED' || code === 'BAD_REQUEST') {
        return { ok: false, systemVersion: APP_VERSION, code, detail: 'mock' };
      }
      const ids = order.lines.slice(0, 1).map((l) => l.productId);
      const data = failure(code, catalog, ids);
      if (!data) return base.placeOrder(order);
      closed = code === 'CLOSED';
      return { ok: true, systemVersion: APP_VERSION, data };
    },
  };
}
