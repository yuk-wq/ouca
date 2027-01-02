// google.script.run の adminCall を呼ぶ API 層（docs/to-be/spec/admin-api.md §3）。
import { REJECTION_CODES } from '../../../shared/admin-api';
import { AdminTransportError, type AdminApi } from './types';

export type GasRun = {
  withSuccessHandler(fn: (raw: unknown) => void): GasRun;
  withFailureHandler(fn: () => void): GasRun;
  adminCall(json: string): void;
};

const CODES = new Set<string>(REJECTION_CODES);

function parseResponse(raw: unknown): unknown {
  let value: unknown;
  try {
    value = JSON.parse(raw as string);
  } catch {
    throw new AdminTransportError('応答を JSON として読めませんでした');
  }
  if (typeof value === 'object' && value !== null) {
    const r = value as Record<string, unknown>;
    if (r.ok === true && 'data' in r) return r;
    if (r.ok === false && typeof r.code === 'string' && CODES.has(r.code)) return r;
  }
  throw new AdminTransportError('応答の形が不正です');
}

export function createGasAdminApi(run: GasRun | undefined, systemVersion: string): AdminApi {
  const send = (request: object): Promise<unknown> =>
    new Promise<unknown>((resolve, reject) => {
      if (!run) throw new AdminTransportError('google.script.run がありません');
      run
        .withSuccessHandler(resolve)
        .withFailureHandler(() => reject(new AdminTransportError('通信に失敗しました')))
        .adminCall(JSON.stringify(request));
    }).then(parseResponse);
  return {
    call: (op, args) => send({ op, systemVersion, args }) as never,
    callLoader: (op, args) => send({ op, args }) as never,
  };
}
