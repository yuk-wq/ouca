// #33 API 層（モックと GAS）の振る舞いテスト。
import { describe, expect, it, vi } from 'vitest';
import type { AppApiResponse } from '../../shared/app-api';
import type { Catalog, OrderRequest } from '../../shared/types';
import { ApiTransportError, createAppApi, createGasApi, createMockApi } from './index';
import catalogJson from '../../../mock/catalog.json';

const sampleCatalog = catalogJson as Catalog;

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('API 層', () => {
  it('シナリオ: API 層はモックと GAS で同じ形の結果を返す', async () => {
    const mockApi = createMockApi({ catalog: sampleCatalog, systemVersion: '1.3.0' });
    const gasResponse: AppApiResponse<Catalog> = {
      ok: true,
      systemVersion: '1.3.0',
      data: sampleCatalog,
    };
    const fetchMock = vi.fn<typeof fetch>(async () => makeJsonResponse(gasResponse));
    const gasApi = createGasApi('https://script.google.com/macros/s/test/exec', {
      fetchImpl: fetchMock,
    });

    const fromMock = await mockApi.getCatalog();
    const fromGas = await gasApi.getCatalog();

    expect(fromMock.ok).toBe(true);
    expect(fromGas.ok).toBe(true);
    expect(Object.keys(fromMock).sort()).toEqual(Object.keys(fromGas).sort());
    if (fromMock.ok && fromGas.ok) {
      expect(fromMock.systemVersion).toBe('1.3.0');
      expect(fromGas.systemVersion).toBe('1.3.0');
      expect(Object.keys(fromMock.data).sort()).toEqual(Object.keys(fromGas.data).sort());
      expect(fromMock.data).toEqual(fromGas.data);
    }
  });

  it('シナリオ: GAS の API は doPost を text/plain の JSON の文字列で呼ぶ', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      makeJsonResponse({ ok: true, systemVersion: '1.3.0', data: sampleCatalog }),
    );
    const gasApi = createGasApi('https://script.google.com/macros/s/test/exec', {
      fetchImpl: fetchMock,
    });

    await gasApi.getCatalog();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://script.google.com/macros/s/test/exec');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('text/plain');
    expect(init?.body).toBe(JSON.stringify({ op: 'getCatalog' }));

    const order: OrderRequest = {
      requestId: '00000000-0000-4000-8000-000000000001',
      systemVersion: '1.3.0',
      catalogVersion: sampleCatalog.version,
      name: 'テスト',
      delivery: '手渡し',
      note: '',
      lines: [{ productId: sampleCatalog.products[0]!.id, grams: 100 }],
      favorites: [],
      deviceId: 'device-1',
    };
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({
        ok: true,
        systemVersion: '1.3.0',
        data: {
          ok: true,
          orderNo: '261222-01',
          subtotal: 500,
          shipping: 0,
          total: 500,
          grams: 100,
        },
      }),
    );
    await gasApi.placeOrder(order);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, placeInit] = fetchMock.mock.calls[1]!;
    expect(placeInit?.method).toBe('POST');
    expect(new Headers(placeInit?.headers).get('Content-Type')).toBe('text/plain');
    expect(placeInit?.body).toBe(JSON.stringify({ op: 'placeOrder', order }));
  });

  it('HTTP 異常、ネットワーク例外、JSON でない応答、不正な応答形は ApiTransportError を投げる', async () => {
    const cases: Array<() => Promise<Response>> = [
      async () => new Response('server error', { status: 500 }),
      async () => {
        throw new TypeError('network failed');
      },
      async () => new Response('not json', { status: 200 }),
      async () => makeJsonResponse({ unexpected: true }),
      async () => makeJsonResponse({ ok: false, systemVersion: 123, code: 'BAD_REQUEST' }),
    ];

    for (const impl of cases) {
      const api = createGasApi('https://example.com/exec', { fetchImpl: impl });
      await expect(api.getCatalog()).rejects.toBeInstanceOf(ApiTransportError);
    }

    const emptyUrlApi = createGasApi('   ');
    await expect(emptyUrlApi.getCatalog()).rejects.toBeInstanceOf(ApiTransportError);
  });

  it('createAppApi は apiUrl の有無で GAS とモックを切り替える', async () => {
    const mock = createAppApi({ apiUrl: '', catalog: sampleCatalog });
    const mockRes = await mock.getCatalog();
    expect(mockRes.ok).toBe(true);

    const fetchMock = vi.fn<typeof fetch>(async () =>
      makeJsonResponse({ ok: true, systemVersion: '1.3.0', data: sampleCatalog }),
    );
    const gas = createAppApi({
      apiUrl: 'https://example.com/exec',
      fetchImpl: fetchMock,
    });
    const gasRes = await gas.getCatalog();
    expect(gasRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
