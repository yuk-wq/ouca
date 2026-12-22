// T4-9（#61）。復旧用のページの純粋関数テストが共有するヘルパー。
// 画面の文は RECOVERY_TEXTS と UPDATE_TEXTS を使う（文の完全一致の照合は texts.test.ts の1か所）。
import {
  deriveViewModel,
  initialRecoveryState,
  reduceRecovery,
  type RecoveryState,
  type RecoveryViewModel,
  type SystemStatus,
} from '../../src/loader/recovery-state';
import { RECOVERY_TEXTS as R, UPDATE_TEXTS as U } from '../../src/loader/texts';
import type { LoaderOp, LoaderRejection, LoaderResponse } from '../../src/shared/admin-api';
import { fill } from './update-helpers';

export const SENTENCES = [
  R.recoveryNotOwnerHeading,
  R.recoveryNotOwnerGuide1,
  R.recoveryNotOwnerGuide2,
  R.recoveryNotOwnerGuide3,
  R.recoveryNotSetUp,
  R.recoveryCodeUnreadable,
  R.recoveryCheckingStatus,
  R.recoveryCheckingUpdate,
  R.recoveryUpdating,
  R.recoveryRollingBack,
  R.recoveryDisconnected,
  R.recoveryFailed,
  R.recoveryFailedUpdateGuide,
  R.recoveryRefreshFailed,
  U.busy,
  U.nothingToRollBack,
];

export function joinedText(vm: RecoveryViewModel): string {
  return Object.entries(vm)
    .filter(([key]) => key !== 'screen' && key !== 'confirmLabel')
    .flatMap(([, value]) =>
      typeof value === 'string' ? [value] : Array.isArray(value) ? (value as string[]) : [],
    )
    .join('\n');
}

/** 画面に出ている文のうち、固定の文（SENTENCES）に当たるもの。状態の表示とボタンの文字は含めない */
export function fixedSentences(vm: RecoveryViewModel): string[] {
  const joined = joinedText(vm);
  return SENTENCES.filter((s) => joined.includes(s)).sort();
}

export const only = (...sentences: string[]) => [...sentences].sort();

export const statusOf = (patch: Partial<SystemStatus> = {}): SystemStatus => ({
  systemVersion: '1.2.0',
  activeSlot: 'A',
  canRollback: true,
  previousVersion: '1.1.0',
  lastUpdatedAt: null,
  stoppedAt: null,
  ...patch,
});

export const respond = (state: RecoveryState, op: LoaderOp, response: LoaderResponse) =>
  reduceRecovery(state, { type: 'response', op, response });

export const reject = (code: LoaderRejection['code']): LoaderRejection => ({
  ok: false,
  code,
  detail: 'secret detail',
});

export const ok = (data: unknown) => ({ ok: true, data }) as LoaderResponse;

export const loadingState = () => reduceRecovery(initialRecoveryState(), { type: 'init' }).state;

export const readyState = (patch: Partial<SystemStatus> = {}): RecoveryState =>
  respond(loadingState(), 'getSystemVersion', ok(statusOf(patch))).state;

export const errorState = (code: LoaderRejection['code'] = 'FAILED'): RecoveryState =>
  respond(loadingState(), 'getSystemVersion', reject(code)).state;

export const act = (
  state: RecoveryState,
  type: 'clickUpdate' | 'clickRollback' | 'confirm' | 'cancel' | 'clickRecheck',
) => reduceRecovery(state, { type });

export const UPDATED = ok({
  result: 'updated',
  systemVersion: '1.3.0',
  previousVersion: '1.2.0',
  republish: 'done',
});

export const UPDATED_TEXT = fill(U.updated, { 新しいバージョン: '1.3.0' });

export const AVAILABLE = ok({
  result: 'available',
  currentVersion: '1.2.0',
  version: '1.3.0',
  notes: '新機能を追加しました',
});

/** 更新を確認から適用まで進め、適用の結果が返った直後（状態の取り直し中）の状態にする */
export function afterApply(from: RecoveryState, response: LoaderResponse = UPDATED): RecoveryState {
  const checked = respond(act(from, 'clickUpdate').state, 'checkSystemUpdate', AVAILABLE);
  const applying = act(checked.state, 'confirm');
  return respond(applying.state, 'applySystemUpdate', response).state;
}

export { deriveViewModel, fill, initialRecoveryState, reduceRecovery, type RecoveryState };
