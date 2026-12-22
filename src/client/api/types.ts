// お客さんの画面が使う API 層の型（モックと GAS で同じ形を返す）。
import type { AppApiResponse } from '../../shared/app-api';
import type { Catalog, OrderRequest, OrderResult } from '../../shared/types';

export type RequestOptions = {
  signal?: AbortSignal;
};

export interface AppApiClient {
  getCatalog(options?: RequestOptions): Promise<AppApiResponse<Catalog>>;
  placeOrder(order: OrderRequest, options?: RequestOptions): Promise<AppApiResponse<OrderResult>>;
}

/** fetch の失敗、HTTP の異常、JSON として読めない応答、応答の形が不正なときに投げる。 */
export class ApiTransportError extends Error {
  readonly cause?: unknown;

  constructor(message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = 'ApiTransportError';
    if (options && 'cause' in options) {
      this.cause = options.cause;
    }
  }
}
