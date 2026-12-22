// GAS の doPost を fetch（POST、Content-Type: text/plain、JSON の文字列）で呼ぶ API 層。
import { APP_API_REJECTION_CODES, type AppApiResponse } from '../../shared/app-api';
import type { Catalog, OrderRequest, OrderResult } from '../../shared/types';
import { ApiTransportError, type AppApiClient, type RequestOptions } from './types';

export type GasApiOptions = {
  fetchImpl?: typeof fetch;
};

const REJECTION_CODE_SET = new Set<string>(APP_API_REJECTION_CODES);

function isAppApiResponse<T>(value: unknown): value is AppApiResponse<T> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  if (record.ok === true) {
    return typeof record.systemVersion === 'string' && 'data' in record;
  }
  if (record.ok === false) {
    const validVersion = record.systemVersion === null || typeof record.systemVersion === 'string';
    return (
      validVersion &&
      typeof record.code === 'string' &&
      REJECTION_CODE_SET.has(record.code) &&
      typeof record.detail === 'string'
    );
  }
  return false;
}

export function createGasApi(apiUrl: string, options: GasApiOptions = {}): AppApiClient {
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));

  async function post<T>(
    payload: Record<string, unknown>,
    reqOptions?: RequestOptions,
  ): Promise<AppApiResponse<T>> {
    if (apiUrl.trim() === '') {
      throw new ApiTransportError('API の URL が設定されていません');
    }
    let response: Response;
    try {
      response = await fetchImpl(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: JSON.stringify(payload),
        signal: reqOptions?.signal,
      });
    } catch (error) {
      throw new ApiTransportError('通信に失敗しました', { cause: error });
    }

    if (!response.ok) {
      throw new ApiTransportError(`HTTP エラー: ${response.status}`);
    }

    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch (error) {
      throw new ApiTransportError('応答を JSON として読めませんでした', { cause: error });
    }

    if (!isAppApiResponse<T>(parsed)) {
      throw new ApiTransportError('応答の形が不正です');
    }
    return parsed;
  }

  return {
    getCatalog(reqOptions) {
      return post<Catalog>({ op: 'getCatalog' }, reqOptions);
    },
    placeOrder(order: OrderRequest, reqOptions) {
      return post<OrderResult>({ op: 'placeOrder', order }, reqOptions);
    },
  };
}
