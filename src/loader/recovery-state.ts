// 復旧用のページの表示内容・ボタン状態・次の呼び出しを決める純粋関数（docs/to-be/spec/loader.md §16）。
import type {
  LoaderOp,
  LoaderOpMap,
  LoaderRejection,
  LoaderRequest,
  LoaderResponse,
} from '../shared/admin-api';
import { RECOVERY_TEXTS, UPDATE_TEXTS } from './texts';
import { UPDATE_STAGES, stageLabel, type UpdateStage } from './update';
import {
  fill,
  rollbackConfirmText,
  rollbackResultText,
  updateConfirmText,
  updateResultText,
} from './update-texts';

export type SystemStatus = LoaderOpMap['getSystemVersion']['data'];

export type ConfirmState =
  { kind: 'update'; expectedVersion: string; text: string } | { kind: 'rollback'; text: string };

export type RecoveryScreen =
  'loading' | 'ready' | 'notOwner' | 'notSetUp' | 'disconnected' | 'error';

export type RecoveryState = {
  screen: RecoveryScreen;
  busy: boolean;
  /** 状態の表示に出す、最後に取得できた状態。取得できていない間は null */
  status: SystemStatus | null;
  /** 更新と戻しの結果の文。次にシステムを更新か前のバージョンに戻すを押すまで残す */
  result: string | null;
  /** 拒否、通信切れ、取り直しの失敗などの文 */
  message: string | null;
  /** 処理中の文 */
  notice: string | null;
  confirm: ConfirmState | null;
  /** 状態の表示を残したまま拒否の文を出すとき、今の状態を確認するも出す */
  offerRecheck: boolean;
  /** 更新の確認をキャンセルしたときに戻す、押す前の拒否の文と取り直しの失敗の文 */
  savedMessage: { message: string; offerRecheck: boolean } | null;
};

export type RecoveryAction =
  | { type: 'init' }
  | { type: 'clickUpdate' }
  | { type: 'clickRollback' }
  | { type: 'confirm' }
  | { type: 'cancel' }
  | { type: 'clickRecheck' }
  | { type: 'response'; op: LoaderOp; response: LoaderResponse }
  | { type: 'transportError' };

export type RecoveryEffect = LoaderRequest | null;

export type RecoveryTransition = {
  state: RecoveryState;
  effect: RecoveryEffect;
};

export type RecoveryViewModel = {
  screen: RecoveryScreen;
  heading: string | null;
  guides: string[];
  versionText: string | null;
  slotText: string | null;
  stoppedText: string | null;
  lastUpdatedText: string | null;
  message: string | null;
  notice: string | null;
  confirmText: string | null;
  confirmLabel: string | null;
  showUpdate: boolean;
  showRollback: boolean;
  showConfirm: boolean;
  showRecheck: boolean;
  disabled: boolean;
};

const REFRESH: LoaderRequest = { op: 'getSystemVersion', args: {} };

export function initialRecoveryState(): RecoveryState {
  return {
    screen: 'loading',
    busy: false,
    status: null,
    result: null,
    message: null,
    notice: null,
    confirm: null,
    offerRecheck: false,
    savedMessage: null,
  };
}

function handleRejection(
  state: RecoveryState,
  op: LoaderOp,
  rejection: LoaderRejection,
): RecoveryTransition {
  const settled = {
    ...state,
    busy: false,
    notice: null,
    confirm: null,
    offerRecheck: false,
    savedMessage: null,
  };
  if (rejection.code === 'NOT_OWNER') {
    return { state: { ...settled, screen: 'notOwner', status: null, message: null }, effect: null };
  }
  if (rejection.code === 'NOT_SET_UP') {
    return {
      state: {
        ...settled,
        screen: 'notSetUp',
        status: null,
        message: RECOVERY_TEXTS.recoveryNotSetUp,
      },
      effect: null,
    };
  }
  const busy = rejection.code === 'BUSY';
  const refreshOfResult = op === 'getSystemVersion' && state.result !== null;
  const guideOnStatusFailed =
    op === 'getSystemVersion' && !refreshOfResult && rejection.code === 'FAILED';
  const message = refreshOfResult
    ? RECOVERY_TEXTS.recoveryRefreshFailed
    : busy
      ? UPDATE_TEXTS.busy
      : guideOnStatusFailed
        ? `${RECOVERY_TEXTS.recoveryFailed}\n${RECOVERY_TEXTS.recoveryFailedUpdateGuide}`
        : RECOVERY_TEXTS.recoveryFailed;
  // 何も変わっていない拒否は、状態の表示を残す
  const unchanged = op === 'checkSystemUpdate' || (busy && op !== 'getSystemVersion');
  const status = unchanged ? state.status : null;
  return {
    state: {
      ...settled,
      screen: status !== null ? 'ready' : 'error',
      status,
      message,
      offerRecheck: !busy,
      savedMessage: { message, offerRecheck: !busy },
    },
    effect: null,
  };
}

/** 操作の結果が返った後。結果の文を残したまま、状態の表示を消して取り直す */
function refreshAfterResult(state: RecoveryState, result: string): RecoveryTransition {
  return {
    state: {
      ...state,
      screen: 'loading',
      busy: true,
      status: null,
      result,
      message: null,
      notice: RECOVERY_TEXTS.recoveryCheckingStatus,
      confirm: null,
      offerRecheck: false,
      savedMessage: null,
    },
    effect: REFRESH,
  };
}

export function reduceRecovery(state: RecoveryState, action: RecoveryAction): RecoveryTransition {
  if (action.type === 'init' || action.type === 'clickRecheck') {
    return {
      state: {
        ...state,
        busy: true,
        message: null,
        notice: RECOVERY_TEXTS.recoveryCheckingStatus,
        confirm: null,
        offerRecheck: false,
        savedMessage: null,
      },
      effect: REFRESH,
    };
  }

  if (action.type === 'clickUpdate') {
    if (state.busy) return { state, effect: null };
    return {
      state: {
        ...state,
        busy: true,
        result: null,
        message: null,
        notice: RECOVERY_TEXTS.recoveryCheckingUpdate,
        confirm: null,
        offerRecheck: false,
      },
      effect: { op: 'checkSystemUpdate', args: {} },
    };
  }

  if (action.type === 'clickRollback') {
    if (state.busy || state.status === null) return { state, effect: null };
    const base = { ...state, result: null, message: null, offerRecheck: false, savedMessage: null };
    if (!state.status.canRollback || state.status.previousVersion === null) {
      return {
        state: { ...base, confirm: null, message: UPDATE_TEXTS.nothingToRollBack },
        effect: null,
      };
    }
    return {
      state: {
        ...base,
        confirm: {
          kind: 'rollback',
          text: rollbackConfirmText({
            previousVersion: state.status.previousVersion,
            currentVersion: state.status.systemVersion,
          }),
        },
      },
      effect: null,
    };
  }

  if (action.type === 'confirm') {
    if (state.busy || state.confirm === null) return { state, effect: null };
    const next = {
      ...state,
      busy: true,
      message: null,
      confirm: null,
      offerRecheck: false,
      savedMessage: null,
    };
    if (state.confirm.kind === 'update') {
      return {
        state: { ...next, notice: RECOVERY_TEXTS.recoveryUpdating },
        effect: {
          op: 'applySystemUpdate',
          args: { expectedVersion: state.confirm.expectedVersion },
        },
      };
    }
    return {
      state: { ...next, notice: RECOVERY_TEXTS.recoveryRollingBack },
      effect: { op: 'rollbackSystem', args: {} },
    };
  }

  if (action.type === 'cancel') {
    if (state.busy || state.confirm === null) return { state, effect: null };
    const restored =
      state.confirm.kind === 'update' && state.savedMessage !== null
        ? {
            message: state.savedMessage.message,
            offerRecheck: state.savedMessage.offerRecheck,
          }
        : {};
    return { state: { ...state, ...restored, confirm: null }, effect: null };
  }

  if (action.type === 'transportError') {
    return {
      state: {
        ...state,
        screen: 'disconnected',
        busy: false,
        status: null,
        message:
          state.result !== null
            ? RECOVERY_TEXTS.recoveryRefreshFailed
            : RECOVERY_TEXTS.recoveryDisconnected,
        notice: null,
        confirm: null,
        offerRecheck: false,
        savedMessage: null,
      },
      effect: null,
    };
  }

  if (!action.response.ok) return handleRejection(state, action.op, action.response);

  if (action.op === 'getSystemVersion') {
    const data = action.response.data as LoaderOpMap['getSystemVersion']['data'];
    return {
      state: {
        ...state,
        screen: 'ready',
        busy: false,
        status: data,
        message:
          state.result === null && data.systemVersion === null
            ? RECOVERY_TEXTS.recoveryCodeUnreadable
            : null,
        notice: null,
        confirm: null,
        offerRecheck: false,
        savedMessage: null,
      },
      effect: null,
    };
  }

  if (action.op === 'checkSystemUpdate') {
    const data = action.response.data as LoaderOpMap['checkSystemUpdate']['data'];
    const settled = { ...state, busy: false, notice: null };
    if (data.result === 'failed') {
      return {
        state: { ...settled, message: updateResultText(data), confirm: null, savedMessage: null },
        effect: null,
      };
    }
    const same = data.result === 'same';
    const text = updateConfirmText(
      same
        ? { version: data.version, currentVersion: data.version, notes: '', same: true }
        : {
            version: data.version,
            currentVersion: data.currentVersion,
            notes: data.notes,
            same: false,
          },
    );
    return {
      state: { ...settled, confirm: { kind: 'update', expectedVersion: data.version, text } },
      effect: null,
    };
  }

  if (action.op === 'applySystemUpdate') {
    const data = action.response.data as LoaderOpMap['applySystemUpdate']['data'];
    return refreshAfterResult(state, updateResultText(data));
  }

  const data = action.response.data as LoaderOpMap['rollbackSystem']['data'];
  return refreshAfterResult(state, rollbackResultText(data));
}

function stoppedLabel(stoppedAt: string): string {
  return (UPDATE_STAGES as readonly string[]).includes(stoppedAt)
    ? stageLabel(stoppedAt as UpdateStage)
    : stoppedAt;
}

/** `2026-12-22T17:01:00+09:00` を `2026/12/22 17:01` にする */
function formatUpdatedAt(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  return m === null ? iso : `${m[1]}/${m[2]}/${m[3]} ${m[4]}:${m[5]}`;
}

export function deriveViewModel(state: RecoveryState): RecoveryViewModel {
  const status = state.status;

  if (state.screen === 'notOwner') {
    return {
      screen: state.screen,
      heading: RECOVERY_TEXTS.recoveryNotOwnerHeading,
      guides: [
        RECOVERY_TEXTS.recoveryNotOwnerGuide1,
        RECOVERY_TEXTS.recoveryNotOwnerGuide2,
        RECOVERY_TEXTS.recoveryNotOwnerGuide3,
      ],
      versionText: null,
      slotText: null,
      stoppedText: null,
      lastUpdatedText: null,
      message: null,
      notice: null,
      confirmText: null,
      confirmLabel: null,
      showUpdate: false,
      showRollback: false,
      showConfirm: false,
      showRecheck: false,
      disabled: false,
    };
  }

  const message = [state.result, state.message].filter((t) => t !== null).join('\n');
  return {
    screen: state.screen,
    heading: null,
    guides: [],
    versionText:
      status === null
        ? null
        : status.systemVersion === null
          ? RECOVERY_TEXTS.recoveryLabelVersionUnreadable
          : fill(RECOVERY_TEXTS.recoveryLabelVersion, { 今のバージョン: status.systemVersion }),
    slotText:
      status === null
        ? null
        : fill(RECOVERY_TEXTS.recoveryLabelSlot, { 保存場所: status.activeSlot }),
    stoppedText:
      status === null || status.stoppedAt === null
        ? null
        : fill(RECOVERY_TEXTS.recoveryLabelStopped, { 工程の名前: stoppedLabel(status.stoppedAt) }),
    lastUpdatedText:
      status === null || status.lastUpdatedAt === null
        ? null
        : fill(RECOVERY_TEXTS.recoveryLabelLastUpdated, {
            日時: formatUpdatedAt(status.lastUpdatedAt),
          }),
    message: message === '' ? null : message,
    notice: state.notice,
    confirmText: state.confirm?.text ?? null,
    confirmLabel:
      state.confirm === null
        ? null
        : state.confirm.kind === 'update'
          ? RECOVERY_TEXTS.recoveryButtonConfirmUpdate
          : RECOVERY_TEXTS.recoveryButtonConfirmRollback,
    showUpdate: state.screen === 'ready' || state.screen === 'error',
    showRollback: state.screen === 'ready',
    showConfirm: state.confirm !== null,
    showRecheck: state.screen === 'disconnected' || state.screen === 'error' || state.offerRecheck,
    disabled: state.busy,
  };
}
