// 復旧用のページ（T4-9、#61）のテストが共有する、代わりの要素と、代わりの呼び出し口。
import type { LoaderResponse } from '../../src/shared/admin-api';
import {
  mountRecoveryView,
  type RecoveryButtonEl,
  type RecoveryElements,
  type RecoveryTextEl,
} from '../../src/loader/recovery-view';

export const makeTextEl = (): RecoveryTextEl => ({ textContent: null, hidden: false });
export const makeButtonEl = (): RecoveryButtonEl => ({
  textContent: null,
  hidden: false,
  disabled: false,
  onclick: null,
});

export function makeElements(): RecoveryElements {
  return {
    heading: makeTextEl(),
    guides: [makeTextEl(), makeTextEl(), makeTextEl()],
    statusBox: makeTextEl(),
    version: makeTextEl(),
    slot: makeTextEl(),
    stopped: makeTextEl(),
    lastUpdated: makeTextEl(),
    message: makeTextEl(),
    notice: makeTextEl(),
    confirmBox: makeTextEl(),
    confirmText: makeTextEl(),
    updateBtn: makeButtonEl(),
    rollbackBtn: makeButtonEl(),
    confirmBtn: makeButtonEl(),
    cancelBtn: makeButtonEl(),
    recheckBtn: makeButtonEl(),
  };
}

export const BUTTON_KEYS = [
  'updateBtn',
  'rollbackBtn',
  'confirmBtn',
  'cancelBtn',
  'recheckBtn',
] as const;

/** 出ているボタン（hidden が偽）の名前 */
export function visibleButtons(els: RecoveryElements): string[] {
  return BUTTON_KEYS.filter((key) => !els[key].hidden).map((key) => key.replace('Btn', ''));
}

/** 出ている文（message と notice）をつなげたもの */
export function shownText(els: RecoveryElements): string {
  return [els.message, els.notice]
    .filter((el) => !el.hidden)
    .map((el) => el.textContent ?? '')
    .join('\n');
}

/** mountRecoveryView に、呼び出しを溜めるだけの口をつなぐ。答えは answer と fail で返す */
export function mountHarness() {
  const els = makeElements();
  const pending: { json: string; ok: (raw: string) => void; fail: () => void }[] = [];
  mountRecoveryView(els, (json, ok, fail) => pending.push({ json, ok, fail }));
  return {
    els,
    ops: () => pending.map((p) => (JSON.parse(p.json) as { op: string }).op),
    request: (index: number) => JSON.parse(pending[index]!.json) as { op: string; args: unknown },
    answer: (index: number, response: LoaderResponse) =>
      pending[index]!.ok(JSON.stringify(response)),
    fail: (index: number) => pending[index]!.fail(),
    count: () => pending.length,
  };
}
