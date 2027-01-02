// 管理画面の API 層の型。手元のモックと GAS で同じ形を返す（docs/to-be/spec/admin-api.md §3）。
import type {
  LoaderOp,
  LoaderOpMap,
  LoaderRejection,
  ModuleOp,
  ModuleOpMap,
  AdminRejection,
} from '../../../shared/admin-api';

export type ModuleResult<Op extends ModuleOp> =
  { ok: true; data: ModuleOpMap[Op]['data'] } | AdminRejection;
export type LoaderResult<Op extends LoaderOp> =
  { ok: true; data: LoaderOpMap[Op]['data'] } | LoaderRejection;

/** 通信の失敗と読めない応答では AdminTransportError を投げる。サーバーの拒否は投げずに返す。 */
export interface AdminApi {
  call<Op extends ModuleOp>(op: Op, args: ModuleOpMap[Op]['args']): Promise<ModuleResult<Op>>;
  callLoader<Op extends LoaderOp>(op: Op, args: LoaderOpMap[Op]['args']): Promise<LoaderResult<Op>>;
}

export class AdminTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminTransportError';
  }
}
