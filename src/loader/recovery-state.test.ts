// T4-9（#61）。復旧用のページの純粋関数（recovery-state.ts）の、画面の状態ごとのテスト。docs/to-be/spec/loader.md §16.2。
// 画面の文は RECOVERY_TEXTS と UPDATE_TEXTS を使う（文の完全一致の照合は texts.test.ts の1か所）。
import { describe, expect, it } from 'vitest';
import {
  afterApply,
  deriveViewModel,
  errorState,
  fill,
  fixedSentences,
  initialRecoveryState,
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
import { RECOVERY_TEXTS as R, UPDATE_TEXTS as U } from './texts';
import { stageLabel } from './update';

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
    expect(joinedText(vm)).toContain(fill(U.updated, { 新しいバージョン: '1.3.0' }));
  });

  it.each([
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

  // #209
  it('シナリオ: 今の状態を取得できないとき、「システムを更新」を押すよう案内する', () => {
    const vm = deriveViewModel(errorState('FAILED'));
    expect(vm.message).toBe(`${R.recoveryFailed}\n${R.recoveryFailedUpdateGuide}`);
    expect(fixedSentences(vm)).toEqual(only(R.recoveryFailed, R.recoveryFailedUpdateGuide));
    expect(joinedText(vm)).not.toContain('secret detail');
    expect([vm.versionText, vm.slotText]).toEqual([null, null]);
    expect([vm.showUpdate, vm.showRollback, vm.showRecheck]).toEqual([true, false, true]);
    expect(vm.disabled).toBe(false);
  });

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
    expect(joinedText(vm)).toContain(fill(U.updated, { 新しいバージョン: '1.3.0' }));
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
      expect(joinedText(vm)).toContain(fill(U.updated, { 新しいバージョン: '1.3.0' }));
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
