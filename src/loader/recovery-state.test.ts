// T4-9（#61）。復旧用のページの純粋関数（recovery-state.ts）のテスト。docs/to-be/spec/loader.md §16.2、§16.3。
// 画面の文は RECOVERY_TEXTS と UPDATE_TEXTS を使う（文の完全一致の照合は texts.test.ts の1か所）。
import { describe, expect, it } from 'vitest';
import { fill } from '../../test/fakes/update-helpers';
import type { LoaderOp, LoaderRejection, LoaderResponse } from '../shared/admin-api';
import {
  deriveViewModel,
  initialRecoveryState,
  reduceRecovery,
  type RecoveryState,
  type RecoveryViewModel,
  type SystemStatus,
} from './recovery-state';
import { RECOVERY_TEXTS as R, UPDATE_TEXTS as U } from './texts';
import { stageLabel } from './update';

const SENTENCES = [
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
  R.recoveryRefreshFailed,
  U.busy,
  U.nothingToRollBack,
];

/** 画面に出ている文のうち、固定の文（SENTENCES）に当たるもの。状態の表示とボタンの文字は含めない */
function fixedSentences(vm: RecoveryViewModel): string[] {
  const joined = joinedText(vm);
  return SENTENCES.filter((s) => joined.includes(s)).sort();
}
function joinedText(vm: RecoveryViewModel): string {
  return Object.entries(vm)
    .filter(([key]) => key !== 'screen' && key !== 'confirmLabel')
    .flatMap(([, value]) =>
      typeof value === 'string' ? [value] : Array.isArray(value) ? (value as string[]) : [],
    )
    .join('\n');
}
const only = (...sentences: string[]) => [...sentences].sort();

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
const reject = (code: LoaderRejection['code']): LoaderRejection => ({
  ok: false,
  code,
  detail: 'secret detail',
});
const ok = (data: unknown) => ({ ok: true, data }) as LoaderResponse;

const loadingState = () => reduceRecovery(initialRecoveryState(), { type: 'init' }).state;
const readyState = (patch: Partial<SystemStatus> = {}): RecoveryState =>
  respond(loadingState(), 'getSystemVersion', ok(statusOf(patch))).state;
const errorState = (code: LoaderRejection['code'] = 'FAILED'): RecoveryState =>
  respond(loadingState(), 'getSystemVersion', reject(code)).state;
const act = (
  state: RecoveryState,
  type: 'clickUpdate' | 'clickRollback' | 'confirm' | 'cancel' | 'clickRecheck',
) => reduceRecovery(state, { type });

const UPDATED = ok({
  result: 'updated',
  systemVersion: '1.3.0',
  previousVersion: '1.2.0',
  republish: 'done',
});
const UPDATED_TEXT = fill(U.updated, { 新しいバージョン: '1.3.0' });
const AVAILABLE = ok({
  result: 'available',
  currentVersion: '1.2.0',
  version: '1.3.0',
  notes: '新機能を追加しました',
});

/** 更新を確認から適用まで進め、適用の結果が返った直後（状態の取り直し中）の状態にする */
function afterApply(from: RecoveryState, response: LoaderResponse = UPDATED): RecoveryState {
  const checked = respond(act(from, 'clickUpdate').state, 'checkSystemUpdate', AVAILABLE);
  const applying = act(checked.state, 'confirm');
  return respond(applying.state, 'applySystemUpdate', response).state;
}

describe('recovery-state: 画面の状態ごとの文、状態の表示、ボタン（§16.2）', () => {
  it('開いた直後の確認中は、状態を確認中の文だけを出し、状態の表示もボタンも出さず、押せない', () => {
    const t = reduceRecovery(initialRecoveryState(), { type: 'init' });
    expect(t.effect).toEqual({ op: 'getSystemVersion', args: {} });
    const vm = deriveViewModel(t.state);
    expect(fixedSentences(vm)).toEqual(only(R.recoveryCheckingStatus));
    expect([vm.versionText, vm.slotText, vm.stoppedText, vm.lastUpdatedText]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect([vm.showUpdate && vm.showRollback, vm.showRecheck, vm.showConfirm]).toEqual([
      false,
      false,
      false,
    ]);
    expect(vm.disabled).toBe(true);
  });

  it('状態を取得できたら、文は出さず、状態の表示とボタンを出し、押せる', () => {
    const vm = deriveViewModel(readyState());
    expect(fixedSentences(vm)).toEqual([]);
    expect(vm.versionText).toBe(fill(R.recoveryLabelVersion, { 今のバージョン: '1.2.0' }));
    expect(vm.slotText).toBe(fill(R.recoveryLabelSlot, { 保存場所: 'A' }));
    expect([vm.showUpdate && vm.showRollback, vm.showRecheck, vm.showConfirm]).toEqual([
      true,
      false,
      false,
    ]);
    expect(vm.disabled).toBe(false);
  });

  it('止まった場所と最後に更新した日時は、値があるときだけ出し、日時は 2026/12/22 17:01 の形にする', () => {
    const shown = deriveViewModel(
      readyState({ stoppedAt: 'align', lastUpdatedAt: '2026-12-22T17:01:00+09:00' }),
    );
    expect(shown.stoppedText).toBe(
      fill(R.recoveryLabelStopped, { 工程の名前: stageLabel('align') }),
    );
    expect(shown.lastUpdatedText).toBe(
      fill(R.recoveryLabelLastUpdated, { 日時: '2026/12/22 17:01' }),
    );
    const padded = deriveViewModel(readyState({ lastUpdatedAt: '2026-01-05T09:05:59+09:00' }));
    expect(padded.lastUpdatedText).toBe(
      fill(R.recoveryLabelLastUpdated, { 日時: '2026/01/05 09:05' }),
    );
    const none = deriveViewModel(readyState());
    expect([none.stoppedText, none.lastUpdatedText]).toEqual([null, null]);
  });

  it('今のバージョンが読めない（systemVersion が null）ときは、読めませんのラベルと、システムを読み込めない文を出す', () => {
    const vm = deriveViewModel(readyState({ systemVersion: null }));
    expect(vm.versionText).toBe(R.recoveryLabelVersionUnreadable);
    expect(fixedSentences(vm)).toEqual(only(R.recoveryCodeUnreadable));
    expect(vm.showUpdate && vm.showRollback).toBe(true);
  });

  it('操作の結果の文があるときは、systemVersion が null でも、システムを読み込めない文を足さない', () => {
    const afterRefresh = respond(
      afterApply(readyState()),
      'getSystemVersion',
      ok(statusOf({ systemVersion: null })),
    ).state;
    const vm = deriveViewModel(afterRefresh);
    expect(fixedSentences(vm)).toEqual([]);
    expect(joinedText(vm)).toContain(UPDATED_TEXT);
  });

  it.each([
    ['FAILED', R.recoveryFailed],
    ['BAD_REQUEST', R.recoveryFailed],
    ['UNKNOWN_OP', R.recoveryFailed],
    ['BUSY', U.busy],
  ] as const)(
    '状態を取得できなかった（%s）ときは、拒否の文だけを出し、状態の表示を出さず、今の状態を確認するを出す',
    (code, sentence) => {
      const vm = deriveViewModel(errorState(code));
      expect(fixedSentences(vm)).toEqual(only(sentence));
      expect(joinedText(vm)).not.toContain('secret detail');
      expect([vm.versionText, vm.slotText]).toEqual([null, null]);
      expect(vm.showRecheck).toBe(true);
      expect(vm.disabled).toBe(false);
    },
  );

  it('通信が切れたときは、通信切れの文だけを出し、前に取得した状態の表示を消し、今の状態を確認するだけを出す', () => {
    const t = reduceRecovery(readyState({ lastUpdatedAt: '2026-12-22T17:01:00+09:00' }), {
      type: 'transportError',
    });
    const vm = deriveViewModel(t.state);
    expect(t.effect).toBeNull();
    expect(fixedSentences(vm)).toEqual(only(R.recoveryDisconnected));
    expect([vm.versionText, vm.slotText, vm.stoppedText, vm.lastUpdatedText]).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect([vm.showRecheck, vm.showUpdate && vm.showRollback]).toEqual([true, false]);
    expect(vm.disabled).toBe(false);
  });

  it('結果が返った後の状態の取り直し中は、結果の文と状態を確認中の文を出し、状態の表示もボタンも出さず、押せない', () => {
    const state = afterApply(readyState());
    const vm = deriveViewModel(state);
    expect(fixedSentences(vm)).toEqual(only(R.recoveryCheckingStatus));
    expect(joinedText(vm)).toContain(UPDATED_TEXT);
    expect([vm.versionText, vm.slotText]).toEqual([null, null]);
    expect([vm.showUpdate && vm.showRollback, vm.showRecheck, vm.showConfirm]).toEqual([
      false,
      false,
      false,
    ]);
    expect(vm.disabled).toBe(true);
  });

  it.each([
    ['拒否', (s: RecoveryState) => respond(s, 'getSystemVersion', reject('FAILED')).state],
    ['通信切れ', (s: RecoveryState) => reduceRecovery(s, { type: 'transportError' }).state],
  ])(
    '結果が返った後の状態の取り直しに失敗（%s）したときは、結果の文と取り直しに失敗した文を出し、状態の表示を出さず、今の状態を確認するを出す',
    (_name, fail) => {
      const vm = deriveViewModel(fail(afterApply(readyState())));
      expect(fixedSentences(vm)).toEqual(only(R.recoveryRefreshFailed));
      expect(joinedText(vm)).toContain(UPDATED_TEXT);
      expect([vm.versionText, vm.slotText]).toEqual([null, null]);
      expect(vm.showRecheck).toBe(true);
      expect(vm.disabled).toBe(false);
    },
  );

  it('NOT_OWNER は、見出しと3つの案内だけを出し、所有アカウントの語とメールアドレスを出さず、ボタンを出さない', () => {
    const vm = deriveViewModel(errorState('NOT_OWNER'));
    expect(vm.screen).toBe('notOwner');
    expect(fixedSentences(vm)).toEqual(
      only(
        R.recoveryNotOwnerHeading,
        R.recoveryNotOwnerGuide1,
        R.recoveryNotOwnerGuide2,
        R.recoveryNotOwnerGuide3,
      ),
    );
    expect(joinedText(vm)).not.toContain('所有アカウント');
    expect(joinedText(vm)).not.toContain('@');
    expect([vm.showUpdate && vm.showRollback, vm.showRecheck, vm.showConfirm]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('NOT_SET_UP は、初期設定の案内だけを出し、ボタンを出さない', () => {
    const vm = deriveViewModel(errorState('NOT_SET_UP'));
    expect(vm.screen).toBe('notSetUp');
    expect(fixedSentences(vm)).toEqual(only(R.recoveryNotSetUp));
    expect([vm.showUpdate && vm.showRollback, vm.showRecheck]).toEqual([false, false]);
  });
});

describe('recovery-state: 操作の流れと拒否の扱い（§16.3）', () => {
  it('ボタンを押したらすぐ、処理中の文を出して押せなくし、押す前の状態の表示を残す', () => {
    const clicked = act(readyState(), 'clickUpdate');
    expect(clicked.effect).toEqual({ op: 'checkSystemUpdate', args: {} });
    const vm = deriveViewModel(clicked.state);
    expect(fixedSentences(vm)).toEqual(only(R.recoveryCheckingUpdate));
    expect(vm.disabled).toBe(true);
    expect(vm.versionText).toBe(fill(R.recoveryLabelVersion, { 今のバージョン: '1.2.0' }));

    const checked = respond(clicked.state, 'checkSystemUpdate', AVAILABLE);
    const applying = act(checked.state, 'confirm');
    expect(applying.effect).toEqual({
      op: 'applySystemUpdate',
      args: { expectedVersion: '1.3.0' },
    });
    expect(fixedSentences(deriveViewModel(applying.state))).toEqual(only(R.recoveryUpdating));
    expect(deriveViewModel(applying.state).disabled).toBe(true);

    const rollbackConfirm = act(readyState(), 'clickRollback');
    const rolling = act(rollbackConfirm.state, 'confirm');
    expect(rolling.effect).toEqual({ op: 'rollbackSystem', args: {} });
    expect(fixedSentences(deriveViewModel(rolling.state))).toEqual(only(R.recoveryRollingBack));
    expect(deriveViewModel(rolling.state).disabled).toBe(true);
  });

  it('更新の確認では、新しいバージョンと変更点を出し、確認のボタンの文字は更新するにする。キャンセルではサーバーを呼ばない', () => {
    const checked = respond(act(readyState(), 'clickUpdate').state, 'checkSystemUpdate', AVAILABLE);
    const vm = deriveViewModel(checked.state);
    expect(vm.showConfirm).toBe(true);
    expect(vm.confirmText).toContain('v1.3.0');
    expect(vm.confirmText).toContain('新機能を追加しました');
    expect(vm.confirmLabel).toBe(R.recoveryButtonConfirmUpdate);
    const cancelled = act(checked.state, 'cancel');
    expect(cancelled.effect).toBeNull();
    expect(deriveViewModel(cancelled.state).showConfirm).toBe(false);
  });

  it('前のバージョンに戻すの確認では、戻すのボタンの文字を出す。戻す先がないときは、確認を出さず、サーバーを呼ばず、その文を出す', () => {
    const asked = act(readyState(), 'clickRollback');
    expect(asked.effect).toBeNull();
    const vm = deriveViewModel(asked.state);
    expect(vm.confirmText).toContain('v1.1.0');
    expect(vm.confirmLabel).toBe(R.recoveryButtonConfirmRollback);

    const none = act(readyState({ canRollback: false, previousVersion: null }), 'clickRollback');
    expect(none.effect).toBeNull();
    expect(deriveViewModel(none.state).showConfirm).toBe(false);
    expect(fixedSentences(deriveViewModel(none.state))).toEqual(only(U.nothingToRollBack));
  });

  it('同じバージョンの確認は、既にそのバージョンであることを出し、確認したバージョンを送る', () => {
    const checked = respond(
      act(readyState(), 'clickUpdate').state,
      'checkSystemUpdate',
      ok({ result: 'same', version: '1.2.0' }),
    );
    expect(deriveViewModel(checked.state).confirmText).toContain('既に v1.2.0 です。');
    expect(act(checked.state, 'confirm').effect).toEqual({
      op: 'applySystemUpdate',
      args: { expectedVersion: '1.2.0' },
    });
  });

  it('適用の結果が返ったら、結果の文を保ったまま状態を取り直し、成功すると状態の表示を新しくして結果の文を残す', () => {
    const applied = afterApply(readyState());
    expect(joinedText(deriveViewModel(applied))).toContain(UPDATED_TEXT);
    const refreshed = respond(
      applied,
      'getSystemVersion',
      ok(statusOf({ systemVersion: '1.3.0', activeSlot: 'B', previousVersion: '1.2.0' })),
    );
    const vm = deriveViewModel(refreshed.state);
    expect(vm.versionText).toBe(fill(R.recoveryLabelVersion, { 今のバージョン: '1.3.0' }));
    expect(vm.slotText).toBe(fill(R.recoveryLabelSlot, { 保存場所: 'B' }));
    expect(joinedText(vm)).toContain(UPDATED_TEXT);
    expect(fixedSentences(vm)).toEqual([]);
    expect(vm.disabled).toBe(false);
  });

  it('適用と戻しの結果が返ると、getSystemVersion を呼び直す', () => {
    const checked = respond(act(readyState(), 'clickUpdate').state, 'checkSystemUpdate', AVAILABLE);
    const mismatch = respond(
      act(checked.state, 'confirm').state,
      'applySystemUpdate',
      ok({ result: 'mismatch', version: '1.2.9' }),
    );
    expect(mismatch.effect).toEqual({ op: 'getSystemVersion', args: {} });
    expect(joinedText(deriveViewModel(mismatch.state))).toContain(U.updateMismatch);

    const rolling = act(act(readyState(), 'clickRollback').state, 'confirm');
    const rolled = respond(
      rolling.state,
      'rollbackSystem',
      ok({ result: 'rolledBack', systemVersion: '1.1.0', republish: 'done' }),
    );
    expect(rolled.effect).toEqual({ op: 'getSystemVersion', args: {} });
    expect(joinedText(deriveViewModel(rolled.state))).toContain('v1.1.0 に戻しました。');
  });

  it('結果の後の取り直しに失敗しても、今の状態を確認するで状態を取得できれば回復し、結果の文は残り、取り直しに失敗した文は消える', () => {
    for (const fail of [
      (s: RecoveryState) => respond(s, 'getSystemVersion', reject('FAILED')).state,
      (s: RecoveryState) => reduceRecovery(s, { type: 'transportError' }).state,
    ]) {
      const failed = fail(afterApply(readyState()));
      const rechecking = act(failed, 'clickRecheck');
      expect(rechecking.effect).toEqual({ op: 'getSystemVersion', args: {} });
      expect(deriveViewModel(rechecking.state).disabled).toBe(true);
      const recovered = respond(
        rechecking.state,
        'getSystemVersion',
        ok(statusOf({ systemVersion: '1.3.0' })),
      );
      const vm = deriveViewModel(recovered.state);
      expect(vm.versionText).toBe(fill(R.recoveryLabelVersion, { 今のバージョン: '1.3.0' }));
      expect(joinedText(vm)).toContain(UPDATED_TEXT);
      expect(fixedSentences(vm)).toEqual([]);
      expect([vm.showUpdate && vm.showRollback, vm.showRecheck]).toEqual([true, false]);
    }
  });

  it('結果の文は、次にシステムを更新か前のバージョンに戻すを押したときに消える', () => {
    const afterResult = respond(afterApply(readyState()), 'getSystemVersion', ok(statusOf())).state;
    const update = deriveViewModel(act(afterResult, 'clickUpdate').state);
    expect(joinedText(update)).not.toContain(UPDATED_TEXT);
    const rollback = deriveViewModel(act(afterResult, 'clickRollback').state);
    expect(joinedText(rollback)).not.toContain(UPDATED_TEXT);
    expect(rollback.showConfirm).toBe(true);
    const nothing = deriveViewModel(
      act(
        respond(
          afterApply(readyState()),
          'getSystemVersion',
          ok(statusOf({ canRollback: false, previousVersion: null })),
        ).state,
        'clickRollback',
      ).state,
    );
    expect(joinedText(nothing)).not.toContain(UPDATED_TEXT);
    expect(fixedSentences(nothing)).toEqual(only(U.nothingToRollBack));
  });

  it('checkSystemUpdate が拒否されても、何も変わっていないので状態の表示を残し、拒否の文と今の状態を確認するを出す', () => {
    const state = act(readyState(), 'clickUpdate').state;
    const busy = deriveViewModel(respond(state, 'checkSystemUpdate', reject('BUSY')).state);
    expect(fixedSentences(busy)).toEqual(only(U.busy));
    expect(busy.versionText).not.toBeNull();
    expect(busy.showUpdate && busy.showRollback).toBe(true);
    const failed = deriveViewModel(respond(state, 'checkSystemUpdate', reject('FAILED')).state);
    expect(fixedSentences(failed)).toEqual(only(R.recoveryFailed));
    expect(failed.versionText).not.toBeNull();
    expect(failed.showRecheck).toBe(true);
    expect(joinedText(failed)).not.toContain('secret detail');
  });

  it('applySystemUpdate と rollbackSystem の BUSY は、何も変わっていないので状態の表示を残す', () => {
    const checked = respond(act(readyState(), 'clickUpdate').state, 'checkSystemUpdate', AVAILABLE);
    const applyBusy = deriveViewModel(
      respond(act(checked.state, 'confirm').state, 'applySystemUpdate', reject('BUSY')).state,
    );
    expect(fixedSentences(applyBusy)).toEqual(only(U.busy));
    expect(applyBusy.versionText).not.toBeNull();
    expect(applyBusy.showUpdate && applyBusy.showRollback).toBe(true);

    const rolling = act(act(readyState(), 'clickRollback').state, 'confirm').state;
    const rollbackBusy = deriveViewModel(respond(rolling, 'rollbackSystem', reject('BUSY')).state);
    expect(fixedSentences(rollbackBusy)).toEqual(only(U.busy));
    expect(rollbackBusy.versionText).not.toBeNull();
    expect(rollbackBusy.showUpdate && rollbackBusy.showRollback).toBe(true);
  });

  it('applySystemUpdate と rollbackSystem の BUSY 以外の拒否は、状態の表示を消し、状態を取得できなかったときと同じボタンにする', () => {
    const checked = respond(act(readyState(), 'clickUpdate').state, 'checkSystemUpdate', AVAILABLE);
    const applying = act(checked.state, 'confirm').state;
    const rolling = act(act(readyState(), 'clickRollback').state, 'confirm').state;
    const cases: [RecoveryState, LoaderOp][] = [
      [applying, 'applySystemUpdate'],
      [rolling, 'rollbackSystem'],
    ];
    for (const [state, op] of cases) {
      const vm = deriveViewModel(respond(state, op, reject('FAILED')).state);
      expect(fixedSentences(vm)).toEqual(only(R.recoveryFailed));
      expect([vm.versionText, vm.slotText]).toEqual([null, null]);
      expect(vm.showRecheck).toBe(true);
      expect(vm.showConfirm).toBe(false);
      expect(vm.disabled).toBe(false);
    }
  });

  it('状態を取得できなかった状態からも、システムを更新の確認を出し、確認した更新が適用でき、状態を取り直せる', () => {
    const state = errorState('FAILED');
    const clicked = act(state, 'clickUpdate');
    expect(clicked.effect).toEqual({ op: 'checkSystemUpdate', args: {} });
    const checked = respond(clicked.state, 'checkSystemUpdate', AVAILABLE);
    const confirmVm = deriveViewModel(checked.state);
    expect(confirmVm.showConfirm).toBe(true);
    expect(confirmVm.confirmText).toContain('v1.3.0');
    expect([confirmVm.versionText, confirmVm.slotText]).toEqual([null, null]);
    expect(confirmVm.showRecheck).toBe(true);

    const cancelled = deriveViewModel(act(checked.state, 'cancel').state);
    expect(cancelled.showConfirm).toBe(false);
    expect(cancelled.showRecheck).toBe(true);

    const applying = act(checked.state, 'confirm');
    expect(applying.effect).toEqual({
      op: 'applySystemUpdate',
      args: { expectedVersion: '1.3.0' },
    });
    const refreshing = respond(applying.state, 'applySystemUpdate', UPDATED);
    expect(refreshing.effect).toEqual({ op: 'getSystemVersion', args: {} });
    const done = deriveViewModel(
      respond(refreshing.state, 'getSystemVersion', ok(statusOf({ systemVersion: '1.3.0' }))).state,
    );
    expect(done.versionText).toBe(fill(R.recoveryLabelVersion, { 今のバージョン: '1.3.0' }));
    expect(joinedText(done)).toContain(UPDATED_TEXT);
    expect(done.showUpdate && done.showRollback).toBe(true);
  });

  it('更新の確認の結果が失敗（fetch）のときは、その文を出し、状態の表示を残す', () => {
    const state = respond(
      act(readyState(), 'clickUpdate').state,
      'checkSystemUpdate',
      ok({ result: 'failed', reason: 'fetch' }),
    ).state;
    const vm = deriveViewModel(state);
    expect(joinedText(vm)).toContain(U.updateFetchFailed);
    expect(vm.versionText).not.toBeNull();
    expect(vm.showUpdate && vm.showRollback).toBe(true);
  });
});
