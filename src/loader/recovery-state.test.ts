// T4-9（#61）。復旧用のページの純粋関数（recovery-state.ts）と薄い DOM つなぎ（recovery-view.ts）のテスト。
import { describe, expect, it } from 'vitest';
import type { LoaderOp, LoaderResponse } from '../shared/admin-api';
import {
  deriveViewModel,
  initialRecoveryState,
  reduceRecovery,
  type RecoveryState,
  type SystemStatus,
} from './recovery-state';
import {
  mountRecoveryView,
  type AdminCaller,
  type RecoveryButtonEl,
  type RecoveryElements,
  type RecoveryTextEl,
} from './recovery-view';

// docs/to-be/spec/validation.md §5 と docs/to-be/spec/loader.md §8.2 に記載した文言。
const TEXTS = {
  notOwnerHeading: 'このページを使えません。次のことを確認してください。',
  notOwnerGuides: [
    'このページは、お店のスプレッドシートを持っている Google アカウントでログインしたときだけ使えます',
    'Google アカウントを複数使っている場合は、お店のスプレッドシートを持っているアカウントだけでログインしたブラウザ（PC なら管理画面用の Chrome のプロフィール）で開いてください',
    'LINE の中で開いた場合は、Safari か Chrome で開き直してください',
  ],
  notSetUp:
    '初期設定が済んでいないため、使えません。お店のスプレッドシートを開いて、「OUCA ▸ 初期設定」を押してください。',
  codeUnreadable: 'システムを読み込めませんでした。「システムを更新」を押してください。',
  checkingStatus: '状態を確認しています。このままお待ちください。',
  checkingUpdate: '最新のシステムを確認しています。ページを閉じずにお待ちください。',
  updating: 'システムを更新しています。ページを閉じずにお待ちください。',
  rollingBack: '前のバージョンに戻しています。ページを閉じずにお待ちください。',
  disconnected:
    '通信が切れたため、結果を確認できませんでした。「今の状態を確認する」を押して、システムのバージョンを確認してください。',
  failed:
    '操作を完了できませんでした。画面を再読み込みして、もう一度操作してください。解決しないときは、開発者に連絡してください。',
  busy: 'ほかの操作が動いています。少し待ってから、もう一度押してください。',
  nothingToRollBack: '戻す先のバージョンがありません。何も変えていません。',
  mismatch:
    '取得したシステムのバージョンが、確認したものと違います。何も変えていません。もう一度「システムを更新」を押して、確認し直してください。',
};

const statusOf = (patch: Partial<SystemStatus> = {}): SystemStatus => ({
  systemVersion: '1.2.0',
  activeSlot: 'A',
  canRollback: true,
  previousVersion: '1.1.0',
  lastUpdatedAt: null,
  stoppedAt: null,
  ...patch,
});

const respond = (state: RecoveryState, op: LoaderOp, response: LoaderResponse) =>
  reduceRecovery(state, { type: 'response', op, response });

const readyState = (patch: Partial<SystemStatus> = {}): RecoveryState => {
  const init = reduceRecovery(initialRecoveryState(), { type: 'init' });
  return respond(init.state, 'getSystemVersion', { ok: true, data: statusOf(patch) }).state;
};

function makeTextEl(): RecoveryTextEl {
  return { textContent: null, hidden: false };
}

function makeButtonEl(): RecoveryButtonEl {
  return { textContent: null, hidden: false, disabled: false, onclick: null };
}

function makeElements(): RecoveryElements {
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

describe('recovery-state: 初期表示と状態取得', () => {
  it('init で getSystemVersion だけを呼び、処理中表示・ボタン無効になる', () => {
    const t = reduceRecovery(initialRecoveryState(), { type: 'init' });
    expect(t.effect).toEqual({ op: 'getSystemVersion', args: {} });
    const vm = deriveViewModel(t.state);
    expect(vm.disabled).toBe(true);
    expect(vm.notice).toBe(TEXTS.checkingStatus);
    expect(vm.showConfirm).toBe(false);
  });

  it('getSystemVersion が成功するとバージョン・保存場所・停止場所・最終更新日時を出す', () => {
    const state = readyState({
      systemVersion: '1.2.0',
      activeSlot: 'B',
      stoppedAt: 'align',
      lastUpdatedAt: '2026-12-20T10:30:00+09:00',
    });
    const vm = deriveViewModel(state);
    expect(vm.screen).toBe('ready');
    expect(vm.disabled).toBe(false);
    expect(vm.showActions).toBe(true);
    expect(vm.versionText).toContain('1.2.0');
    expect(vm.slotText).toContain('B');
    expect(vm.stoppedText).toContain('列と行の追加');
    expect(vm.lastUpdatedText).toContain('2026-12-20T10:30:00+09:00');
  });

  it('systemVersion が null のとき、読めないことと「システムを更新」を押す案内を出す', () => {
    const vm = deriveViewModel(readyState({ systemVersion: null }));
    expect(vm.showActions).toBe(true);
    expect(vm.message).toBe(TEXTS.codeUnreadable);
  });

  it('NOT_OWNER は見出しと3つの案内を出し、「所有アカウント」と @ を含まずボタンを出さない', () => {
    const init = reduceRecovery(initialRecoveryState(), { type: 'init' });
    const t = respond(init.state, 'getSystemVersion', {
      ok: false,
      code: 'NOT_OWNER',
      detail: 'not owner',
    });
    const vm = deriveViewModel(t.state);
    expect(vm.screen).toBe('notOwner');
    expect(vm.heading).toBe(TEXTS.notOwnerHeading);
    expect(vm.guides).toEqual(TEXTS.notOwnerGuides);
    expect(vm.showActions).toBe(false);
    for (const text of [vm.heading ?? '', ...vm.guides]) {
      expect(text).not.toContain('所有アカウント');
      expect(text).not.toContain('@');
    }
  });

  it('NOT_SET_UP は初期設定の案内を出し、ボタンを出さない', () => {
    const init = reduceRecovery(initialRecoveryState(), { type: 'init' });
    const t = respond(init.state, 'getSystemVersion', {
      ok: false,
      code: 'NOT_SET_UP',
      detail: 'not set up',
    });
    const vm = deriveViewModel(t.state);
    expect(vm.screen).toBe('notSetUp');
    expect(vm.message).toBe(TEXTS.notSetUp);
    expect(vm.showActions).toBe(false);
  });

  it('BUSY と FAILED はそれぞれの文言を出し、detail は画面に出さない', () => {
    const base = readyState();
    const busy = respond(base, 'checkSystemUpdate', {
      ok: false,
      code: 'BUSY',
      detail: 'lock not acquired',
    });
    expect(deriveViewModel(busy.state).message).toBe(TEXTS.busy);
    expect(deriveViewModel(busy.state).message).not.toContain('lock not acquired');

    const failed = respond(base, 'checkSystemUpdate', {
      ok: false,
      code: 'FAILED',
      detail: 'failed: loader.checkSystemUpdate Error',
    });
    expect(deriveViewModel(failed.state).message).toBe(TEXTS.failed);
    expect(deriveViewModel(failed.state).message).not.toContain('loader.checkSystemUpdate');
  });
});

describe('recovery-state: 更新とロールバックの流れ', () => {
  it('更新: 押したら処理中・全ボタン無効→確認表示→更新するで expectedVersion 送信→結果後に getSystemVersion 再取得', () => {
    const start = readyState();
    const clicked = reduceRecovery(start, { type: 'clickUpdate' });
    expect(clicked.effect).toEqual({ op: 'checkSystemUpdate', args: {} });
    expect(deriveViewModel(clicked.state).disabled).toBe(true);
    expect(deriveViewModel(clicked.state).notice).toBe(TEXTS.checkingUpdate);

    const checked = respond(clicked.state, 'checkSystemUpdate', {
      ok: true,
      data: {
        result: 'available',
        currentVersion: '1.2.0',
        version: '1.3.0',
        notes: '新機能を追加しました',
      },
    });
    const confirmVm = deriveViewModel(checked.state);
    expect(confirmVm.showConfirm).toBe(true);
    expect(confirmVm.confirmText).toContain('v1.3.0');
    expect(confirmVm.confirmText).toContain('新機能を追加しました');

    const appliedClick = reduceRecovery(checked.state, { type: 'confirm' });
    expect(appliedClick.effect).toEqual({
      op: 'applySystemUpdate',
      args: { expectedVersion: '1.3.0' },
    });
    expect(deriveViewModel(appliedClick.state).disabled).toBe(true);
    expect(deriveViewModel(appliedClick.state).notice).toBe(TEXTS.updating);

    const applied = respond(appliedClick.state, 'applySystemUpdate', {
      ok: true,
      data: {
        result: 'updated',
        systemVersion: '1.3.0',
        previousVersion: '1.2.0',
        republish: 'done',
      },
    });
    expect(applied.effect).toEqual({ op: 'getSystemVersion', args: {} });
    expect(deriveViewModel(applied.state).message).toContain('v1.3.0 に更新しました。');

    const refreshed = respond(applied.state, 'getSystemVersion', {
      ok: true,
      data: statusOf({ systemVersion: '1.3.0', activeSlot: 'B', previousVersion: '1.2.0' }),
    });
    expect(deriveViewModel(refreshed.state).message).toContain('v1.3.0 に更新しました。');
    expect(deriveViewModel(refreshed.state).versionText).toContain('1.3.0');
    expect(deriveViewModel(refreshed.state).slotText).toContain('B');
  });

  it('更新: same の確認と cancel でサーバーを呼ばない', () => {
    const checked = respond(readyState(), 'checkSystemUpdate', {
      ok: true,
      data: { result: 'same', version: '1.2.0' },
    });
    expect(deriveViewModel(checked.state).showConfirm).toBe(true);
    expect(deriveViewModel(checked.state).confirmText).toContain('既に v1.2.0 です。');

    const cancelled = reduceRecovery(checked.state, { type: 'cancel' });
    expect(cancelled.effect).toBeNull();
    expect(deriveViewModel(cancelled.state).showConfirm).toBe(false);
  });

  it('更新: mismatch の結果の文を出して getSystemVersion を呼び直す', () => {
    const mismatch = respond(readyState(), 'applySystemUpdate', {
      ok: true,
      data: { result: 'mismatch', version: '1.2.9' },
    });
    expect(deriveViewModel(mismatch.state).message).toBe(TEXTS.mismatch);
    expect(mismatch.effect).toEqual({ op: 'getSystemVersion', args: {} });
  });

  it('ロールバック: 戻す先ありなら確認に previousVersion を出し、確認後に rollbackSystem → getSystemVersion 再取得', () => {
    const clicked = reduceRecovery(readyState({ previousVersion: '1.1.0' }), {
      type: 'clickRollback',
    });
    expect(clicked.effect).toBeNull();
    expect(deriveViewModel(clicked.state).showConfirm).toBe(true);
    expect(deriveViewModel(clicked.state).confirmText).toContain('v1.1.0');
    expect(deriveViewModel(clicked.state).confirmText).toContain('v1.2.0');

    const confirmed = reduceRecovery(clicked.state, { type: 'confirm' });
    expect(confirmed.effect).toEqual({ op: 'rollbackSystem', args: {} });
    expect(deriveViewModel(confirmed.state).disabled).toBe(true);
    expect(deriveViewModel(confirmed.state).notice).toBe(TEXTS.rollingBack);

    const rolled = respond(confirmed.state, 'rollbackSystem', {
      ok: true,
      data: { result: 'rolledBack', systemVersion: '1.1.0', republish: 'done' },
    });
    expect(rolled.effect).toEqual({ op: 'getSystemVersion', args: {} });
    expect(deriveViewModel(rolled.state).message).toContain('v1.1.0 に戻しました。');
  });

  it('ロールバック: 戻す先がないときもボタンは出たままにし、押すと確認を出さずにサーバーを呼ばず文言を出す', () => {
    const state = readyState({ canRollback: false, previousVersion: null });
    expect(deriveViewModel(state).showActions).toBe(true);
    const clicked = reduceRecovery(state, { type: 'clickRollback' });
    expect(clicked.effect).toBeNull();
    const vm = deriveViewModel(clicked.state);
    expect(vm.showConfirm).toBe(false);
    expect(vm.message).toBe(TEXTS.nothingToRollBack);
  });

  it('通信切れ: 自動でやり直さず、確認の文言と「今の状態を確認する」ボタンを出す', () => {
    const broken = reduceRecovery(readyState(), { type: 'transportError' });
    expect(broken.effect).toBeNull();
    const vm = deriveViewModel(broken.state);
    expect(vm.screen).toBe('disconnected');
    expect(vm.message).toBe(TEXTS.disconnected);
    expect(vm.showRecheck).toBe(true);
    expect(vm.disabled).toBe(false);

    const recheck = reduceRecovery(broken.state, { type: 'clickRecheck' });
    expect(recheck.effect).toEqual({ op: 'getSystemVersion', args: {} });
    expect(deriveViewModel(recheck.state).disabled).toBe(true);
  });
});

describe('recovery-view: 薄い DOM つなぎと文字としての描画', () => {
  it('変更点に HTML の記号が入っていても textContent にそのまま文字として書く', () => {
    const els = makeElements();
    const calls: string[] = [];
    const handlers: { ok: (raw: string) => void; fail: () => void }[] = [];
    const caller: AdminCaller = (json, ok, fail) => {
      calls.push(json);
      handlers.push({ ok, fail });
    };
    const notes = '<script>alert(1)</script> <b>変更</b> & 確認';

    mountRecoveryView(els, caller);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]!)).toEqual({ op: 'getSystemVersion', args: {} });

    handlers[0]!.ok(JSON.stringify({ ok: true, data: statusOf() }));
    els.updateBtn.onclick?.();
    expect(JSON.parse(calls[1]!)).toEqual({ op: 'checkSystemUpdate', args: {} });

    handlers[1]!.ok(
      JSON.stringify({
        ok: true,
        data: { result: 'available', currentVersion: '1.2.0', version: '1.3.0', notes },
      }),
    );
    expect(els.confirmBox.hidden).toBe(false);
    expect(els.confirmText.textContent).toContain(notes);
    expect('innerHTML' in els.confirmText).toBe(false);
  });

  it('JSON として読めない応答と失敗コールバックで通信切れの表示になり、自動では再送信しない', () => {
    const els = makeElements();
    const calls: string[] = [];
    let lastOk: ((raw: string) => void) | undefined;
    let lastFail: (() => void) | undefined;
    mountRecoveryView(els, (json, ok, fail) => {
      calls.push(json);
      lastOk = ok;
      lastFail = fail;
    });
    lastOk?.('{not-json');
    expect(calls).toHaveLength(1);
    expect(els.message.textContent).toBe(TEXTS.disconnected);
    expect(els.recheckBtn.hidden).toBe(false);

    els.recheckBtn.onclick?.();
    expect(calls).toHaveLength(2);
    lastFail?.();
    expect(calls).toHaveLength(2);
    expect(els.message.textContent).toBe(TEXTS.disconnected);
  });
});
