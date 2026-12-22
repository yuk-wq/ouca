// T4-9（#61）。復旧用のページの純粋関数（recovery-state.ts）の、操作の流れと拒否の扱いのテスト。docs/to-be/spec/loader.md §16.3。
// 画面の文は RECOVERY_TEXTS と UPDATE_TEXTS を使う（文の完全一致の照合は texts.test.ts の1か所）。
import { describe, expect, it } from 'vitest';
import {
  AVAILABLE,
  UPDATED,
  UPDATED_TEXT,
  act,
  afterApply,
  deriveViewModel,
  errorState,
  fill,
  fixedSentences,
  joinedText,
  ok,
  only,
  readyState,
  reduceRecovery,
  reject,
  respond,
  statusOf,
  type RecoveryState,
} from '../../test/fakes/recovery-state-helpers';
import type { LoaderOp } from '../shared/admin-api';
import { RECOVERY_TEXTS as R, UPDATE_TEXTS as U } from './texts';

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

  // #209
  it('シナリオ: 今の状態を取得できない画面で更新の確認をキャンセルしても、案内が残る', () => {
    const checked = respond(
      act(errorState('FAILED'), 'clickUpdate').state,
      'checkSystemUpdate',
      AVAILABLE,
    ).state;
    const cancelled = act(checked, 'cancel').state;
    const vm = deriveViewModel(cancelled);
    expect(vm.showConfirm).toBe(false);
    expect(vm.message).toBe(`${R.recoveryFailed}\n${R.recoveryFailedUpdateGuide}`);
    expect(fixedSentences(vm)).toEqual(only(R.recoveryFailed, R.recoveryFailedUpdateGuide));
    expect([vm.showUpdate, vm.showRollback, vm.showRecheck]).toEqual([true, false, true]);

    const againChecked = respond(
      act(cancelled, 'clickUpdate').state,
      'checkSystemUpdate',
      AVAILABLE,
    ).state;
    const againVm = deriveViewModel(act(againChecked, 'cancel').state);
    expect(againVm.message).toBe(`${R.recoveryFailed}\n${R.recoveryFailedUpdateGuide}`);
  });

  // #209
  it('更新の確認をキャンセルしたとき、押す前の拒否の文と取り直しの失敗の文だけを戻し、操作の結果の文は消したままにする', () => {
    const cancelAfterUpdate = (from: RecoveryState) =>
      deriveViewModel(
        act(respond(act(from, 'clickUpdate').state, 'checkSystemUpdate', AVAILABLE).state, 'cancel')
          .state,
      );

    for (const [code, expected] of [
      ['BUSY', U.busy],
      ['BAD_REQUEST', R.recoveryFailed],
    ] as const) {
      const vm = cancelAfterUpdate(errorState(code));
      expect(fixedSentences(vm)).toEqual(only(expected));
      expect(vm.showRecheck).toBe(true);
    }

    const refreshFailed = respond(
      afterApply(readyState()),
      'getSystemVersion',
      reject('FAILED'),
    ).state;
    const refreshVm = cancelAfterUpdate(refreshFailed);
    expect(fixedSentences(refreshVm)).toEqual(only(R.recoveryRefreshFailed));
    expect(joinedText(refreshVm)).not.toContain(UPDATED_TEXT);
    expect(refreshVm.showRecheck).toBe(true);

    const checkFailed = respond(
      act(readyState(), 'clickUpdate').state,
      'checkSystemUpdate',
      reject('FAILED'),
    ).state;
    const checkVm = cancelAfterUpdate(checkFailed);
    expect(fixedSentences(checkVm)).toEqual(only(R.recoveryFailed));
    expect(checkVm.showRecheck).toBe(true);

    const afterResult = respond(afterApply(readyState()), 'getSystemVersion', ok(statusOf())).state;
    const resultVm = cancelAfterUpdate(afterResult);
    expect(resultVm.message).toBeNull();
  });

  // #209
  it('拒否の文が別の操作や確認の失敗で消えた後は、更新の確認をキャンセルしても、古い拒否の文を戻さない', () => {
    const click = (s: RecoveryState) => act(s, 'clickUpdate').state;
    const busy = respond(click(readyState()), 'checkSystemUpdate', reject('BUSY')).state;
    const afterRollbackCancel = act(act(busy, 'clickRollback').state, 'cancel').state;
    const afterFetchFailed = respond(
      click(busy),
      'checkSystemUpdate',
      ok({ result: 'failed', reason: 'fetch' }),
    ).state;
    for (const from of [afterRollbackCancel, afterFetchFailed]) {
      const checked = respond(click(from), 'checkSystemUpdate', AVAILABLE).state;
      expect(deriveViewModel(act(checked, 'cancel').state).message).toBeNull();
    }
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
