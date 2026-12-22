// 復旧用のページの薄い DOM と google.script.run のつなぎ（docs/to-be/spec/loader.md §16）。
// src/loader/tsconfig.json は DOM 型を持たないため、構造型だけで表す。
// 表示する文字はすべて textContent で書き、innerHTML は使わない。
import type { LoaderResponse } from '../shared/admin-api';
import {
  deriveViewModel,
  initialRecoveryState,
  reduceRecovery,
  type RecoveryAction,
  type RecoveryState,
} from './recovery-state';

export type RecoveryTextEl = {
  textContent: string | null;
  hidden: boolean;
};

export type RecoveryButtonEl = RecoveryTextEl & {
  disabled: boolean;
  onclick: (() => void) | null;
};

export type RecoveryElements = {
  heading: RecoveryTextEl;
  guides: RecoveryTextEl[];
  statusBox: RecoveryTextEl;
  version: RecoveryTextEl;
  slot: RecoveryTextEl;
  stopped: RecoveryTextEl;
  lastUpdated: RecoveryTextEl;
  message: RecoveryTextEl;
  notice: RecoveryTextEl;
  confirmBox: RecoveryTextEl;
  confirmText: RecoveryTextEl;
  updateBtn: RecoveryButtonEl;
  rollbackBtn: RecoveryButtonEl;
  confirmBtn: RecoveryButtonEl;
  cancelBtn: RecoveryButtonEl;
  recheckBtn: RecoveryButtonEl;
};

export type AdminCaller = (
  json: string,
  onSuccess: (raw: string) => void,
  onFailure: () => void,
) => void;

function setText(el: RecoveryTextEl, text: string | null): void {
  el.textContent = text ?? '';
  el.hidden = text === null;
}

function parseResponse(raw: unknown): LoaderResponse | null {
  if (typeof raw !== 'string') return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    if (typeof (value as { ok?: unknown }).ok !== 'boolean') return null;
    return value as LoaderResponse;
  } catch {
    return null;
  }
}

function render(els: RecoveryElements, state: RecoveryState): void {
  const vm = deriveViewModel(state);
  setText(els.heading, vm.heading);
  els.guides.forEach((guide, index) => setText(guide, vm.guides[index] ?? null));
  setText(els.version, vm.versionText);
  setText(els.slot, vm.slotText);
  setText(els.stopped, vm.stoppedText);
  setText(els.lastUpdated, vm.lastUpdatedText);
  els.statusBox.hidden = vm.versionText === null && vm.slotText === null;
  setText(els.message, vm.message);
  setText(els.notice, vm.notice);
  els.confirmBox.hidden = !vm.showConfirm;
  setText(els.confirmText, vm.showConfirm ? vm.confirmText : null);
  els.confirmBtn.textContent = vm.confirmLabel ?? '';
  els.updateBtn.hidden = !vm.showUpdate;
  els.rollbackBtn.hidden = !vm.showRollback;
  els.confirmBtn.hidden = !vm.showConfirm;
  els.cancelBtn.hidden = !vm.showConfirm;
  els.recheckBtn.hidden = !vm.showRecheck;
  els.updateBtn.disabled = vm.disabled;
  els.rollbackBtn.disabled = vm.disabled;
  els.confirmBtn.disabled = vm.disabled;
  els.cancelBtn.disabled = vm.disabled;
  els.recheckBtn.disabled = vm.disabled;
}

export function mountRecoveryView(els: RecoveryElements, callAdmin: AdminCaller): void {
  let state = initialRecoveryState();

  const dispatch = (action: RecoveryAction): void => {
    const transition = reduceRecovery(state, action);
    state = transition.state;
    render(els, state);
    const effect = transition.effect;
    if (effect === null) return;
    callAdmin(
      JSON.stringify(effect),
      (raw) => {
        const response = parseResponse(raw);
        if (response === null) {
          dispatch({ type: 'transportError' });
          return;
        }
        dispatch({ type: 'response', op: effect.op, response });
      },
      () => dispatch({ type: 'transportError' }),
    );
  };

  els.updateBtn.onclick = () => dispatch({ type: 'clickUpdate' });
  els.rollbackBtn.onclick = () => dispatch({ type: 'clickRollback' });
  els.confirmBtn.onclick = () => dispatch({ type: 'confirm' });
  els.cancelBtn.onclick = () => dispatch({ type: 'cancel' });
  els.recheckBtn.onclick = () => dispatch({ type: 'clickRecheck' });
  dispatch({ type: 'init' });
}
