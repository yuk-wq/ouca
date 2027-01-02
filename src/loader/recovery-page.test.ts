// T4-9（#61）。復旧用のページの結合テスト（全15シナリオとビルド結果の確認）。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installGas, makeBundle, type Gas } from '../../test/fakes/gas';
import { FULL_MODULE, setUpWith } from '../../test/fakes/loader-helpers';
import { makeElements } from '../../test/fakes/recovery-elements';
import { fill, flags, resetFlags, updatableModule } from '../../test/fakes/update-helpers';
import { DO_GET_PAGE } from '../shared/admin-api';
import * as loader from './main';
import { mountRecoveryView } from './recovery-view';
import { SETUP_CHECK_TABS } from './setup-tabs';
import { RECOVERY_TEXTS as R, UPDATE_TEXTS as U } from './texts';
import { stageLabel } from './update';

type Page = {
  getContent(): string;
  getTitle(): string;
  xFrameModes: string[];
  metaTags: unknown[];
};

const callRecovery = (extra: Record<string, string> = {}) =>
  loader.doGet({ parameter: { [DO_GET_PAGE.param]: DO_GET_PAGE.recovery, ...extra } }) as Page;

/** 実際の loader.adminCall と recovery-view を同期的に結ぶテスト用ハーネス。 */
function mountWithLoader() {
  const els = makeElements();
  const calls: string[] = [];
  mountRecoveryView(els, (json, onSuccess) => {
    calls.push(json);
    onSuccess(loader.adminCall(json));
  });
  return { els, calls };
}

function addCheckTabs(gas: Gas) {
  for (const name of SETUP_CHECK_TABS) gas.addTab(name, [[`${name}の見出し`]]);
}

function stubRelease(gas: Gas, bundle: ReturnType<typeof makeBundle>) {
  gas.config.fetchResponse = { code: 200, body: JSON.stringify(bundle) };
}

beforeEach(() => {
  resetFlags();
  flags();
});

afterEach(() => {
  resetFlags();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('復旧用のページの全シナリオ（#61）', () => {
  it('シナリオ: 引数で復旧用のページが返り、モジュールを読み込まない', () => {
    const gas = installGas();
    setUpWith(gas, 'throw new Error("module broken");');
    gas.resetRecords();
    const page = callRecovery();
    expect(page.getContent()).toContain(R.recoveryButtonUpdate);
    expect(page.getContent()).toContain(R.recoveryButtonRollback);
    expect(gas.hook.evals).toBe(0);
  });

  it('シナリオ: 復旧用のページの HTML にシートの値が入らない', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.addTab('秘密データ', [['secret-bean-name', 'secret@example.com']]);
    const html = callRecovery().getContent();
    expect(html).not.toContain('secret-bean-name');
    expect(html).not.toContain('secret@example.com');
    expect(html).not.toContain(gas.spreadsheetId);
    expect(html).not.toContain('@');
  });

  it('シナリオ: 復旧用のページは、今のシステムのバージョンと稼働バンドルの指定を出す', () => {
    const gas = installGas();
    gas.putSlot('B', makeBundle({ version: '1.2.0', code: FULL_MODULE }), 'id-b');
    gas.setPointer({ slot: 'B', id: 'id-b', prev: null });
    gas.setProperty('OUCA_L_STOPPED_AT', 'save');
    gas.setProperty('OUCA_L_LAST_UPDATED_AT', '2026-12-21T09:00:00+09:00');
    const { els } = mountWithLoader();
    expect(els.version.textContent).toBe(fill(R.recoveryLabelVersion, { 今のバージョン: '1.2.0' }));
    expect(els.slot.textContent).toBe(fill(R.recoveryLabelSlot, { 保存場所: 'B' }));
    expect(els.stopped.textContent).toBe(
      fill(R.recoveryLabelStopped, { 工程の名前: stageLabel('save') }),
    );
    expect(els.lastUpdated.textContent).toBe(
      fill(R.recoveryLabelLastUpdated, { 日時: '2026/12/21 09:00' }),
    );
  });

  it('シナリオ: 所有アカウント認証が通らないとき、復旧用のページが3つの案内を出す', () => {
    const gas = installGas({ activeEmail: 'other@example.com' });
    setUpWith(gas);
    const { els } = mountWithLoader();
    expect(els.guides.map((g) => g.textContent)).toEqual([
      R.recoveryNotOwnerGuide1,
      R.recoveryNotOwnerGuide2,
      R.recoveryNotOwnerGuide3,
    ]);
    for (const g of els.guides) {
      expect(g.textContent ?? '').not.toContain('所有アカウント');
      expect(g.textContent ?? '').not.toContain('@');
    }
    expect(els.heading.textContent ?? '').not.toContain('所有アカウント');
    expect(els.heading.textContent ?? '').not.toContain('@');
    expect(els.updateBtn.hidden).toBe(true);
    expect(els.rollbackBtn.hidden).toBe(true);
  });

  it('シナリオ: システムを更新は、確認と更新の2回の呼び出しで行われ、確認の表示が出る', () => {
    const gas = installGas();
    addCheckTabs(gas);
    gas.putSlot('A', makeBundle({ version: '1.2.0', code: updatableModule('old') }), 'id-a');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    stubRelease(
      gas,
      makeBundle({ version: '1.3.0', notes: '表示を改善', code: updatableModule('new') }),
    );
    const { els, calls } = mountWithLoader();

    els.updateBtn.onclick?.();
    expect(JSON.parse(calls[1]!)).toEqual({ op: 'checkSystemUpdate', args: {} });
    expect(els.confirmBox.hidden).toBe(false);
    expect(els.confirmText.textContent).toContain('v1.3.0');
    expect(els.confirmText.textContent).toContain('表示を改善');

    els.confirmBtn.onclick?.();
    expect(JSON.parse(calls[2]!)).toEqual({
      op: 'applySystemUpdate',
      args: { expectedVersion: '1.3.0' },
    });
    expect(els.message.textContent).toContain(fill(U.updated, { 新しいバージョン: '1.3.0' }));
  });

  it('シナリオ: 更新の照合で拒否されたとき、何も変わらず、その理由が出る', () => {
    const gas = installGas();
    addCheckTabs(gas);
    gas.putSlot('A', makeBundle({ version: '1.2.0', code: updatableModule('old') }), 'id-a');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    stubRelease(
      gas,
      makeBundle({ version: '1.3.0', notes: '新機能', code: updatableModule('new') }),
    );
    const { els } = mountWithLoader();
    els.updateBtn.onclick?.();

    stubRelease(
      gas,
      makeBundle({ version: '1.2.9', notes: '古いリリース', code: updatableModule('stale') }),
    );
    els.confirmBtn.onclick?.();

    expect(els.message.textContent).toContain(U.updateMismatch);
    expect(els.version.textContent).toContain('1.2.0');
  });

  it('シナリオ: 同じバージョンを取り直したとき、「既に vX.Y.Z です」と出る', () => {
    const gas = installGas();
    addCheckTabs(gas);
    gas.putSlot('A', makeBundle({ version: '1.3.0', code: updatableModule('same') }), 'id-a');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    stubRelease(gas, makeBundle({ version: '1.3.0', code: updatableModule('same') }));
    const { els } = mountWithLoader();

    els.updateBtn.onclick?.();
    els.confirmBtn.onclick?.();
    expect(els.message.textContent).toContain(
      fill(U.updateSameNotPublished, { 新しいバージョン: '1.3.0' }),
    );
  });

  it('シナリオ: 前のバージョンに戻せる', () => {
    const gas = installGas();
    gas.putSlot('A', makeBundle({ version: '1.3.0', code: updatableModule('new') }), 'id-a');
    gas.putSlot('B', makeBundle({ version: '1.2.0', code: updatableModule('old') }), 'id-b');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    const { els } = mountWithLoader();

    els.rollbackBtn.onclick?.();
    expect(els.confirmText.textContent).toContain('v1.2.0');
    els.confirmBtn.onclick?.();
    expect(els.message.textContent).toContain(fill(U.rolledBack, { 前のバージョン: '1.2.0' }));
    expect(els.slot.textContent).toContain('B');
    expect(els.version.textContent).toContain('1.2.0');
  });

  it('シナリオ: 戻す先がなければ、何も変えずに知らせる', () => {
    const gas = installGas();
    gas.putSlot('A', makeBundle({ version: '1.3.0', code: FULL_MODULE }), 'id-a');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    const { els, calls } = mountWithLoader();
    const before = calls.length;

    expect(els.rollbackBtn.hidden).toBe(false);
    els.rollbackBtn.onclick?.();
    expect(calls.length).toBe(before);
    expect(els.confirmBox.hidden).toBe(true);
    expect(els.message.textContent).toContain(U.nothingToRollBack);
  });

  it('シナリオ: 画面のシステムのバージョンが違っても、ローダーの処理は拒否されない', () => {
    const gas = installGas();
    gas.putSlot('A', makeBundle({ version: '1.3.0', code: FULL_MODULE }), 'id-a');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    for (const [op, args] of [
      ['getSystemVersion', {}],
      ['checkSystemUpdate', {}],
      ['applySystemUpdate', { expectedVersion: '1.3.0' }],
      ['rollbackSystem', {}],
    ] as const) {
      const res = JSON.parse(
        loader.adminCall(JSON.stringify({ op, systemVersion: '0.0.1', args })),
      ) as { ok: boolean; code?: string };
      expect(res.code, op).not.toBe('OUTDATED');
    }
  });

  it('シナリオ: 復旧用のページは、押したときだけ動く', () => {
    const gas = installGas();
    setUpWith(gas);
    const { calls } = mountWithLoader();
    expect(calls.map((c) => JSON.parse(c).op)).toEqual(['getSystemVersion']);
  });

  it('シナリオ: 復旧用のページは、URL の引数で操作を始めない', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.resetRecords();
    callRecovery({ op: 'applySystemUpdate', action: 'rollbackSystem' });
    expect(gas.sheetTouches).toEqual([]);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('シナリオ: 復旧用のページの HTML は ALLOWALL を使わない', () => {
    installGas();
    const page = callRecovery();
    expect(page.xFrameModes).not.toContain('ALLOWALL');
    expect(page.xFrameModes.at(-1)).toBe('DEFAULT');
  });

  it('シナリオ: 初期設定が済んでいないときは、初期設定の案内を出す', () => {
    const gas = installGas();
    gas.deleteProperty('OUCA_L_SPREADSHEET_ID');
    const { els } = mountWithLoader();
    expect(els.message.textContent).toBe(R.recoveryNotSetUp);
    expect(els.updateBtn.hidden).toBe(true);
    expect(els.rollbackBtn.hidden).toBe(true);
  });

  it('シナリオ: `_コード` が読めないときは、そのことと直し方を出す', () => {
    const gas = installGas();
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    const raw = JSON.parse(
      loader.adminCall(JSON.stringify({ op: 'getSystemVersion', args: {} })),
    ) as { ok: boolean; data: { systemVersion: string | null } };
    expect(raw.ok).toBe(true);
    expect(raw.data.systemVersion).toBeNull();
    const { els } = mountWithLoader();
    expect(els.message.textContent).toBe(R.recoveryCodeUnreadable);
  });
});

describe('復旧用のページのビルド結果と URL 引数（#61）', () => {
  const dist = resolve(__dirname, '../../dist');

  it('DO_GET_PAGE.param は GAS の予約語 c と sid ではない', () => {
    expect(['c', 'sid']).not.toContain(DO_GET_PAGE.param);
  });

  it('ビルドした dist/gas/Code.js の復旧用ページはスクリプトを含み、meta viewport を HTML に書かず、バンドルに入らない', () => {
    const gas = installGas();
    setUpWith(gas);
    const context = vm.createContext({ ...gas.globals, console });
    vm.runInContext(readFileSync(resolve(dist, 'gas/Code.js'), 'utf8'), context, {
      filename: 'Code.js',
    });
    const page = vm.runInContext('doGet({ parameter: { page: "recovery" } })', context) as Page;
    const html = page.getContent();
    expect(html).toContain('<script>');
    expect(html).toContain('id="update-btn"');
    expect(html).toContain('id="rollback-btn"');
    expect(html).not.toContain('@');
    expect(html).not.toMatch(/<meta[^>]*name="viewport"/);
    expect(page.metaTags).toEqual([
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
    ]);

    const bundle = readFileSync(resolve(dist, 'bundle/ouca-bundle.json'), 'utf8');
    // 認証の案内の文は管理画面も使うので、復旧用のページだけにある要素の名前で確認する
    expect(html).toContain('rollback-btn');
    expect(bundle).not.toContain('rollback-btn');
  });
});
