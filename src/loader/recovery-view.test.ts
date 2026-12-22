// T4-9（#61）。復旧用のページの薄い DOM つなぎ（recovery-view.ts）のテスト。代わりの要素の値で確認する。docs/to-be/spec/loader.md §16.2、§16.3。
import { describe, expect, it } from 'vitest';
import {
  BUTTON_KEYS,
  makeElements,
  mountHarness,
  shownText,
  visibleButtons,
} from '../../test/fakes/recovery-elements';
import { fill } from '../../test/fakes/update-helpers';
import type { LoaderRejection, LoaderResponse } from '../shared/admin-api';
import { mountRecoveryView } from './recovery-view';
import { RECOVERY_TEXTS as R, UPDATE_TEXTS as U } from './texts';

const status = (patch: Record<string, unknown> = {}): LoaderResponse => ({
  ok: true,
  data: {
    systemVersion: '1.2.0',
    activeSlot: 'A',
    canRollback: true,
    previousVersion: '1.1.0',
    lastUpdatedAt: null,
    stoppedAt: null,
    ...patch,
  },
});
const reject = (code: LoaderRejection['code']): LoaderResponse => ({
  ok: false,
  code,
  detail: 'secret detail',
});
const AVAILABLE: LoaderResponse = {
  ok: true,
  data: { result: 'available', currentVersion: '1.2.0', version: '1.3.0', notes: '新機能' },
};
const UPDATED: LoaderResponse = {
  ok: true,
  data: { result: 'updated', systemVersion: '1.3.0', previousVersion: '1.2.0', republish: 'done' },
};

function openReady() {
  const h = mountHarness();
  h.answer(0, status());
  return h;
}

describe('recovery-view: 画面の状態ごとの要素', () => {
  it('開いた直後は、状態を確認中の文だけを出し、ボタンを出さず、状態の表示の箱を隠し、押せない', () => {
    const { els, ops } = mountHarness();
    expect(ops()).toEqual(['getSystemVersion']);
    expect(shownText(els)).toBe(R.recoveryCheckingStatus);
    expect(visibleButtons(els)).toEqual([]);
    expect(els.statusBox.hidden).toBe(true);
    for (const key of BUTTON_KEYS) expect(els[key].disabled, key).toBe(true);
  });

  it('状態を取得できたら、システムを更新と前のバージョンに戻すが押せる形で出て、状態の表示が出る', () => {
    const h = openReady();
    expect(visibleButtons(h.els)).toEqual(['update', 'rollback']);
    for (const key of BUTTON_KEYS) expect(h.els[key].disabled, key).toBe(false);
    expect(h.els.statusBox.hidden).toBe(false);
    expect(h.els.version.textContent).toBe(
      fill(R.recoveryLabelVersion, { 今のバージョン: '1.2.0' }),
    );
    expect(shownText(h.els)).toBe('');
  });

  it('最後に更新した日時は 2026/12/22 17:01 の形で出る', () => {
    const h = mountHarness();
    h.answer(0, status({ lastUpdatedAt: '2026-12-22T17:01:00+09:00' }));
    expect(h.els.lastUpdated.hidden).toBe(false);
    expect(h.els.lastUpdated.textContent).toBe(
      fill(R.recoveryLabelLastUpdated, { 日時: '2026/12/22 17:01' }),
    );
  });

  it.each(['FAILED', 'BAD_REQUEST', 'UNKNOWN_OP', 'BUSY'] as const)(
    '状態を取得できなかった（%s）画面では、システムを更新と今の状態を確認するが見えて、前のバージョンに戻すが隠れ、押せる',
    (code) => {
      const h = mountHarness();
      h.answer(0, reject(code));
      expect(visibleButtons(h.els)).toEqual(['update', 'recheck']);
      expect(h.els.updateBtn.disabled).toBe(false);
      expect(h.els.recheckBtn.disabled).toBe(false);
      expect(h.els.statusBox.hidden).toBe(true);
      expect(shownText(h.els)).toBe(
        code === 'BUSY'
          ? U.busy
          : code === 'FAILED'
            ? `${R.recoveryFailed}\n${R.recoveryFailedUpdateGuide}`
            : R.recoveryFailed,
      );
      expect(shownText(h.els)).not.toContain('secret detail');
    },
  );

  it('通信が切れた画面では、今の状態を確認するだけが見える', () => {
    const h = openReady();
    h.els.updateBtn.onclick?.();
    h.fail(1);
    expect(visibleButtons(h.els)).toEqual(['recheck']);
    expect(shownText(h.els)).toBe(R.recoveryDisconnected);
    expect(h.els.statusBox.hidden).toBe(true);
    expect(h.els.recheckBtn.disabled).toBe(false);
  });

  it('NOT_OWNER の画面では、見出しと3つの案内が出て、ボタンは出ない', () => {
    const h = mountHarness();
    h.answer(0, reject('NOT_OWNER'));
    expect(h.els.heading.textContent).toBe(R.recoveryNotOwnerHeading);
    expect(h.els.guides.map((g) => g.textContent)).toEqual([
      R.recoveryNotOwnerGuide1,
      R.recoveryNotOwnerGuide2,
      R.recoveryNotOwnerGuide3,
    ]);
    expect(visibleButtons(h.els)).toEqual([]);
  });

  it('結果の後の状態の取り直しに失敗した画面では、結果の文と取り直しに失敗した文が出て、拒否ではシステムを更新と今の状態を確認する、通信切れでは今の状態を確認するだけが見える', () => {
    for (const [fail, buttons] of [
      [
        (h: ReturnType<typeof mountHarness>) => h.answer(h.count() - 1, reject('FAILED')),
        ['update', 'recheck'],
      ],
      [(h: ReturnType<typeof mountHarness>) => h.fail(h.count() - 1), ['recheck']],
    ] as const) {
      const h = openReady();
      h.els.updateBtn.onclick?.();
      h.answer(1, AVAILABLE);
      h.els.confirmBtn.onclick?.();
      h.answer(2, UPDATED);
      expect(h.ops()[3]).toBe('getSystemVersion');
      expect(visibleButtons(h.els)).toEqual([]);
      for (const key of BUTTON_KEYS) expect(h.els[key].disabled, key).toBe(true);
      fail(h);
      const text = shownText(h.els);
      expect(text).toContain(fill(U.updated, { 新しいバージョン: '1.3.0' }));
      expect(text).toContain(R.recoveryRefreshFailed);
      expect(visibleButtons(h.els)).toEqual(buttons);
      expect(h.els.statusBox.hidden).toBe(true);
    }
  });
});

describe('recovery-view: 処理中とキャンセル', () => {
  it('ボタンを押すと、処理中の文が要素に出て、すべてのボタンが押せなくなり、結果が返ると戻る', () => {
    const h = openReady();
    h.els.updateBtn.onclick?.();
    expect(h.els.notice.hidden).toBe(false);
    expect(h.els.notice.textContent).toBe(R.recoveryCheckingUpdate);
    for (const key of BUTTON_KEYS) expect(h.els[key].disabled, key).toBe(true);
    expect(h.els.version.textContent).toBe(
      fill(R.recoveryLabelVersion, { 今のバージョン: '1.2.0' }),
    );

    h.answer(1, AVAILABLE);
    expect(h.els.confirmBox.hidden).toBe(false);
    expect(h.els.confirmBtn.textContent).toBe(R.recoveryButtonConfirmUpdate);
    h.els.confirmBtn.onclick?.();
    expect(h.els.notice.textContent).toBe(R.recoveryUpdating);
    for (const key of BUTTON_KEYS) expect(h.els[key].disabled, key).toBe(true);
  });

  it('前のバージョンに戻すの確認で戻すを押すと、処理中の文が出て、すべてのボタンが押せなくなる', () => {
    const h = openReady();
    h.els.rollbackBtn.onclick?.();
    expect(h.els.confirmBtn.textContent).toBe(R.recoveryButtonConfirmRollback);
    h.els.confirmBtn.onclick?.();
    expect(h.request(1)).toEqual({ op: 'rollbackSystem', args: {} });
    expect(h.els.notice.textContent).toBe(R.recoveryRollingBack);
    for (const key of BUTTON_KEYS) expect(h.els[key].disabled, key).toBe(true);
  });

  it('更新の確認でキャンセルを押すと、確認が閉じて、サーバーを呼ばない', () => {
    const h = openReady();
    h.els.updateBtn.onclick?.();
    h.answer(1, AVAILABLE);
    expect(h.els.confirmBox.hidden).toBe(false);
    const calls = h.count();
    h.els.cancelBtn.onclick?.();
    expect(h.els.confirmBox.hidden).toBe(true);
    expect(h.els.confirmBtn.hidden).toBe(true);
    expect(h.els.cancelBtn.hidden).toBe(true);
    expect(h.count()).toBe(calls);
    expect(visibleButtons(h.els)).toEqual(['update', 'rollback']);
  });

  it('前のバージョンに戻すの確認でキャンセルを押すと、確認が閉じて、サーバーを呼ばない', () => {
    const h = openReady();
    h.els.rollbackBtn.onclick?.();
    expect(h.els.confirmBox.hidden).toBe(false);
    h.els.cancelBtn.onclick?.();
    expect(h.els.confirmBox.hidden).toBe(true);
    expect(h.count()).toBe(1);
  });

  it('状態を取得できなかった画面で、システムを更新の確認と今の状態を確認するが同時に見え、前のバージョンに戻すは隠れたまま', () => {
    const h = mountHarness();
    h.answer(0, reject('FAILED'));
    h.els.updateBtn.onclick?.();
    h.answer(1, AVAILABLE);
    expect(h.els.confirmBox.hidden).toBe(false);
    expect(h.els.confirmBtn.hidden).toBe(false);
    expect(visibleButtons(h.els)).toEqual(['update', 'confirm', 'cancel', 'recheck']);
    h.els.confirmBtn.onclick?.();
    expect(h.request(2)).toEqual({ op: 'applySystemUpdate', args: { expectedVersion: '1.3.0' } });
  });

  // #209
  it('状態を取得できなかった（FAILED）画面で更新の確認をキャンセルすると、確認が閉じて案内の文が戻る', () => {
    const h = mountHarness();
    h.answer(0, reject('FAILED'));
    h.els.updateBtn.onclick?.();
    h.answer(1, AVAILABLE);
    h.els.cancelBtn.onclick?.();
    expect(h.els.confirmBox.hidden).toBe(true);
    expect(h.els.message.hidden).toBe(false);
    expect(h.els.message.textContent).toBe(`${R.recoveryFailed}\n${R.recoveryFailedUpdateGuide}`);
    expect(visibleButtons(h.els)).toEqual(['update', 'recheck']);
  });
});

describe('recovery-view: 文字としての描画と通信切れ', () => {
  it('変更点に HTML の記号が入っていても、textContent にそのまま文字として書く', () => {
    const h = openReady();
    const notes = '<script>alert(1)</script> <b>変更</b> & 確認';
    h.els.updateBtn.onclick?.();
    h.answer(1, {
      ok: true,
      data: { result: 'available', currentVersion: '1.2.0', version: '1.3.0', notes },
    });
    expect(h.els.confirmBox.hidden).toBe(false);
    expect(h.els.confirmText.textContent).toContain(notes);
    expect('innerHTML' in h.els.confirmText).toBe(false);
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
    expect(els.message.textContent).toBe(R.recoveryDisconnected);
    expect(els.recheckBtn.hidden).toBe(false);

    els.recheckBtn.onclick?.();
    expect(calls).toHaveLength(2);
    lastFail?.();
    expect(calls).toHaveLength(2);
    expect(els.message.textContent).toBe(R.recoveryDisconnected);
  });
});
