// 操作の結果を、成功、サーバーの拒否、通信の失敗の3つに分ける。
import type { AdminRejection } from '../../../shared/admin-api';
import { AdminTransportError } from './types';

export type Failure = AdminRejection | { code: 'NETWORK' };
export type Attempt<T> = { ok: true; data: T } | { ok: false; failure: Failure };

export async function attempt<T>(
  request: Promise<{ ok: true; data: T } | AdminRejection>,
): Promise<Attempt<T>> {
  try {
    const result = await request;
    return result.ok ? result : { ok: false, failure: result };
  } catch (error) {
    if (error instanceof AdminTransportError) return { ok: false, failure: { code: 'NETWORK' } };
    throw error;
  }
}
