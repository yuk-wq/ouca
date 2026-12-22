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
  status: SystemStatus | null;
  message: string | null;
  notice: string | null;
  confirm: ConfirmState | null;
  pendingRefresh: boolean;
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
  showActions: boolean;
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
    message: null,
    notice: null,
    confirm: null,
    pendingRefresh: false,
  };
}

function handleRejection(state: RecoveryState, rejection: LoaderRejection): RecoveryTransition {
  if (rejection.code === 'NOT_OWNER') {
    return {
      state: {
        ...state,
        screen: 'notOwner',
        busy: false,
        notice: null,
        message: null,
        confirm: null,
        pendingRefresh: false,
      },
      effect: null,
    };
  }
  if (rejection.code === 'NOT_SET_UP') {
    return {
      state: {
        ...state,
        screen: 'notSetUp',
        busy: false,
        notice: null,
        message: RECOVERY_TEXTS.recoveryNotSetUp,
        confirm: null,
        pendingRefresh: false,
      },
      effect: null,
    };
  }
  const message = rejection.code === 'BUSY' ? UPDATE_TEXTS.busy : RECOVERY_TEXTS.recoveryFailed;
  return {
    state: {
      ...state,
      screen: state.status !== null ? 'ready' : 'error',
      busy: false,
      notice: null,
      message,
      confirm: null,
      pendingRefresh: false,
    },
    effect: null,
  };
}

export function reduceRecovery(state: RecoveryState, action: RecoveryAction): RecoveryTransition {
  if (action.type === 'init' || action.type === 'clickRecheck') {
    return {
      state: {
        ...state,
        busy: true,
        notice: RECOVERY_TEXTS.recoveryCheckingStatus,
        message: action.type === 'clickRecheck' ? null : state.message,
        confirm: null,
        pendingRefresh: false,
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
        notice: RECOVERY_TEXTS.recoveryCheckingUpdate,
        message: null,
        confirm: null,
        pendingRefresh: false,
      },
      effect: { op: 'checkSystemUpdate', args: {} },
    };
  }

  if (action.type === 'clickRollback') {
    if (state.busy) return { state, effect: null };
    if (!state.status || !state.status.canRollback || state.status.previousVersion === null) {
      return {
        state: {
          ...state,
          confirm: null,
          message: UPDATE_TEXTS.nothingToRollBack,
        },
        effect: null,
      };
    }
    return {
      state: {
        ...state,
        message: null,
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
    if (state.confirm.kind === 'update') {
      return {
        state: {
          ...state,
          busy: true,
          notice: RECOVERY_TEXTS.recoveryUpdating,
          message: null,
          confirm: null,
        },
        effect: {
          op: 'applySystemUpdate',
          args: { expectedVersion: state.confirm.expectedVersion },
        },
      };
    }
    return {
      state: {
        ...state,
        busy: true,
        notice: RECOVERY_TEXTS.recoveryRollingBack,
        message: null,
        confirm: null,
      },
      effect: { op: 'rollbackSystem', args: {} },
    };
  }

  if (action.type === 'cancel') {
    return { state: { ...state, confirm: null }, effect: null };
  }

  if (action.type === 'transportError') {
    return {
      state: {
        ...state,
        screen: 'disconnected',
        busy: false,
        notice: null,
        message: RECOVERY_TEXTS.recoveryDisconnected,
        confirm: null,
        pendingRefresh: false,
      },
      effect: null,
    };
  }

  if (!action.response.ok) return handleRejection(state, action.response);

  if (action.op === 'getSystemVersion') {
    const data = action.response.data as LoaderOpMap['getSystemVersion']['data'];
    const message = state.pendingRefresh
      ? state.message
      : data.systemVersion === null
        ? RECOVERY_TEXTS.recoveryCodeUnreadable
        : null;
    return {
      state: {
        ...state,
        screen: 'ready',
        busy: false,
        status: data,
        notice: null,
        message,
        confirm: null,
        pendingRefresh: false,
      },
      effect: null,
    };
  }

  if (action.op === 'checkSystemUpdate') {
    const data = action.response.data as LoaderOpMap['checkSystemUpdate']['data'];
    if (data.result === 'failed') {
      return {
        state: {
          ...state,
          busy: false,
          notice: null,
          message: updateResultText(data),
          confirm: null,
        },
        effect: null,
      };
    }
    const text =
      data.result === 'available'
        ? updateConfirmText({
            version: data.version,
            currentVersion: data.currentVersion,
            notes: data.notes,
            same: false,
          })
        : updateConfirmText({
            version: data.version,
            currentVersion: data.version,
            notes: '',
            same: true,
          });
    return {
      state: {
        ...state,
        busy: false,
        notice: null,
        confirm: { kind: 'update', expectedVersion: data.version, text },
      },
      effect: null,
    };
  }

  if (action.op === 'applySystemUpdate') {
    const data = action.response.data as LoaderOpMap['applySystemUpdate']['data'];
    return {
      state: {
        ...state,
        busy: true,
        notice: RECOVERY_TEXTS.recoveryCheckingStatus,
        message: updateResultText(data),
        confirm: null,
        pendingRefresh: true,
      },
      effect: REFRESH,
    };
  }

  const data = action.response.data as LoaderOpMap['rollbackSystem']['data'];
  return {
    state: {
      ...state,
      busy: true,
      notice: RECOVERY_TEXTS.recoveryCheckingStatus,
      message: rollbackResultText(data),
      confirm: null,
      pendingRefresh: true,
    },
    effect: REFRESH,
  };
}

function stoppedLabel(stoppedAt: string): string {
  return (UPDATE_STAGES as readonly string[]).includes(stoppedAt)
    ? stageLabel(stoppedAt as UpdateStage)
    : stoppedAt;
}

export function deriveViewModel(state: RecoveryState): RecoveryViewModel {
  const status = state.status;
  const versionText =
    status === null
      ? null
      : status.systemVersion === null
        ? '現在のバージョン: 読めません'
        : `現在のバージョン: v${status.systemVersion}`;
  const slotText = status === null ? null : `稼働中の保存場所: ${status.activeSlot}`;
  const stoppedText =
    status === null || status.stoppedAt === null
      ? null
      : `前回の更新が止まった場所: ${stoppedLabel(status.stoppedAt)}`;
  const lastUpdatedText =
    status === null || status.lastUpdatedAt === null
      ? null
      : `最後に更新した日時: ${status.lastUpdatedAt}`;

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
      showActions: false,
      showConfirm: false,
      showRecheck: false,
      disabled: false,
    };
  }

  const showActions =
    state.screen === 'ready' ||
    ((state.screen === 'loading' || state.screen === 'error') && status !== null);
  const showConfirm = state.screen === 'ready' && state.confirm !== null;
  const showRecheck = state.screen === 'disconnected' || state.screen === 'error';

  return {
    screen: state.screen,
    heading: null,
    guides: [],
    versionText,
    slotText,
    stoppedText,
    lastUpdatedText,
    message: state.message,
    notice: state.notice,
    confirmText: state.confirm?.text ?? null,
    confirmLabel:
      state.confirm?.kind === 'update'
        ? '更新する'
        : state.confirm?.kind === 'rollback'
          ? '戻す'
          : null,
    showActions,
    showConfirm,
    showRecheck,
    disabled: state.busy,
  };
}
