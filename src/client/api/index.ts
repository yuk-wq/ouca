// API 層の切り替え入口。apiUrl があれば GAS、なければモックを返す。
import type { Catalog } from '../../shared/types';
import { createGasApi } from './gas';
import { createMockApi } from './mock';
import type { AppApiClient } from './types';

export { ApiTransportError, type AppApiClient, type RequestOptions } from './types';
export { createGasApi, type GasApiOptions } from './gas';
export { createMockApi, type MockApiOptions } from './mock';

export type CreateAppApiOptions = {
  apiUrl: string;
  catalog?: Catalog;
  systemVersion?: string;
  fetchImpl?: typeof fetch;
};

export function createAppApi(options: CreateAppApiOptions): AppApiClient {
  if (options.apiUrl.trim() !== '') {
    return createGasApi(options.apiUrl, { fetchImpl: options.fetchImpl });
  }
  return createMockApi({
    catalog: options.catalog,
    systemVersion: options.systemVersion,
  });
}
