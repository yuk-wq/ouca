// 手元の確認とテスト用のモック API 層。GAS と同じ AppApiResponse の形を返す。
import defaultCatalogJson from '../../../mock/catalog.json';
import { calcTotals, choicesFeeOf, lineTotal, shippingFor } from '../../shared/pricing';
import type { Catalog, OrderRequest, OrderResult } from '../../shared/types';
import { APP_VERSION } from '../../shared/version';
import type { AppApiClient } from './types';

export type MockApiOptions = {
  catalog?: Catalog;
  systemVersion?: string;
};

export function createMockApi(options: MockApiOptions = {}): AppApiClient {
  const catalog = options.catalog ?? (defaultCatalogJson as Catalog);
  const systemVersion = options.systemVersion ?? APP_VERSION;

  return {
    async getCatalog() {
      return {
        ok: true,
        systemVersion,
        data: catalog,
      };
    },
    async placeOrder(order: OrderRequest) {
      const delivery = catalog.deliveries.find((d) => d.name === order.delivery);
      const productsById = new Map(catalog.products.map((p) => [p.id, p]));
      const lines = order.lines.map((line) => {
        const product = productsById.get(line.productId);
        return {
          price100g: product?.price100g ?? 0,
          grams: line.grams,
          choicesFee: choicesFeeOf(catalog.orderChoices, line.choices),
        };
      });
      const subtotal = lines.reduce(
        (sum, l) => sum + lineTotal(l.price100g, l.grams, l.choicesFee),
        0,
      );
      const shipping = delivery ? shippingFor(delivery, subtotal) : 0;
      const totals = calcTotals(lines, shipping);
      const data: OrderResult = {
        ok: true,
        orderNo: 'MOCK-01',
        subtotal: totals.subtotal,
        shipping: totals.shipping,
        total: totals.total,
        grams: totals.grams,
      };
      return {
        ok: true,
        systemVersion,
        data,
      };
    },
  };
}
