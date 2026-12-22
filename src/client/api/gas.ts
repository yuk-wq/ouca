// GAS の doPost を fetch（POST、Content-Type: text/plain、JSON の文字列）で呼ぶ API 層。
import type { Catalog, OrderRequest, OrderResult } from '../../shared/types';
import { postAppApi } from './response';
import type { AppApiClient } from './types';

export type GasApiOptions = {
  fetchImpl?: typeof fetch;
};

export function createGasApi(apiUrl: string, options: GasApiOptions = {}): AppApiClient {
  return {
    getCatalog(reqOptions) {
      return postAppApi<Catalog>(
        apiUrl,
        { op: 'getCatalog' },
        { fetchImpl: options.fetchImpl, reqOptions },
      );
    },
    placeOrder(order: OrderRequest, reqOptions) {
      return postAppApi<OrderResult>(
        apiUrl,
        { op: 'placeOrder', order },
        { fetchImpl: options.fetchImpl, reqOptions },
      );
    },
  };
}
