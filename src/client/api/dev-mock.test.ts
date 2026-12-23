// #34 手元の確認用のモック（app-screens.md §9）。
import { describe, expect, it } from 'vitest';
import type { OrderRequest } from '../../shared/types';
import { createDevMockApi } from './dev-mock';

const order: OrderRequest = {
  requestId: '00000000-0000-4000-8000-000000000000',
  systemVersion: '0.0.0',
  catalogVersion: 'v',
  name: '岡本',
  delivery: '手渡し',
  note: '',
  lines: [{ productId: 'b9x4t6h2j', grams: 100 }],
  favorites: [],
  deviceId: '',
};

async function catalogOf(search: string) {
  const res = await (await createDevMockApi(search)).getCatalog();
  if (!res.ok) throw new Error('getCatalog failed');
  return res.data;
}

async function resultOf(search: string) {
  const res = await (await createDevMockApi(search)).placeOrder(order);
  if (!res.ok) return res.code;
  return res.data.ok ? 'OK' : res.data.code;
}

describe('createDevMockApi', () => {
  it('mock=<名前> のメニューで描く。catalog の欄にメニューがあるものも読む', async () => {
    expect((await catalogOf('?mock=sold-out')).products[0]!.soldOut).toBe(true);
    expect((await catalogOf('?mock=order-options')).orderChoices.length).toBeGreaterThan(0);
    expect((await catalogOf('?mock=no-such-file')).products.length).toBe(8);
    expect((await catalogOf('')).products.length).toBe(8);
  });

  it('result=<code> の結果にする', async () => {
    for (const code of [
      'CLOSED',
      'SOLD_OUT',
      'LIMIT',
      'INVALID',
      'BUSY',
      'CHANGED',
      'OUTDATED',
      'FAILED',
      'BAD_REQUEST',
    ]) {
      expect(await resultOf(`?result=${code}`)).toBe(code);
    }
    expect(await resultOf('')).toBe('OK');
    await expect(resultOf('?result=NETWORK')).rejects.toThrow();
  });

  it('CHANGED には、選びやすい豆を1つ売り切れにした、バージョンの違うメニューを付ける', async () => {
    const api = await createDevMockApi('?result=CHANGED');
    const res = await api.placeOrder(order);
    if (!res.ok || res.data.ok || res.data.code !== 'CHANGED') throw new Error('not CHANGED');
    const before = await catalogOf('');
    expect(res.data.catalog.version).not.toBe(before.version);
    expect(res.data.catalog.products[0]!.soldOut).toBe(true);
  });

  it('CLOSED の後に取り直すメニューは、受付停止になる', async () => {
    const api = await createDevMockApi('?result=CLOSED');
    await api.placeOrder(order);
    const res = await api.getCatalog();
    expect(res.ok && res.data.settings.accepting).toBe(false);
  });
});
