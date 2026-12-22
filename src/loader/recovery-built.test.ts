// T4-9（#61）。ビルドした dist/gas/Code.js の復旧用のページを、代わりの要素と代わりの google.script.run で動かすテスト。docs/to-be/spec/loader.md §16.4。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../test/fakes/gas';
import { NEW, fill, resetFlags, updateBook } from '../../test/fakes/update-helpers';
import * as loader from './main';
import { RECOVERY_TEXTS as R, UPDATE_TEXTS as U } from './texts';

type El = {
  textContent: string | null;
  hidden: boolean;
  disabled: boolean;
  onclick: (() => void) | null;
};
type Call = { json: string; ok: (raw: string) => void; fail: (error?: unknown) => void };
type Caller = (json: string) => string | undefined;

beforeEach(() => resetFlags());
afterEach(() => {
  resetFlags();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** ビルドした Code.js に復旧用のページの HTML を作らせる */
function builtHtml(): string {
  const gas = installGas();
  const context = vm.createContext({ ...gas.globals, console });
  vm.runInContext(readFileSync(resolve(__dirname, '../../dist/gas/Code.js'), 'utf8'), context, {
    filename: 'Code.js',
  });
  const page = vm.runInContext('doGet({ parameter: { page: "recovery" } })', context) as {
    getContent(): string;
  };
  return page.getContent();
}

const scriptOf = (html: string): string => {
  const start = html.indexOf('<script>') + '<script>'.length;
  return html.slice(start, html.lastIndexOf('</script>'));
};

/**
 * HTML の id から代わりの要素を作り、HTML の中のスクリプトを vm で動かす。
 * google.script.run は、withSuccessHandler、withFailureHandler、adminCall をつなぐ代わりの口。
 * caller を渡すと、adminCall のたびに同期で成功のハンドラへ答えを返す。
 */
function runPage(html: string, caller?: Caller) {
  const els = new Map<string, El>();
  for (const m of html.matchAll(/<[a-z0-9]+ [^>]*\bid="([^"]+)"[^>]*>/g)) {
    els.set(m[1]!, {
      textContent: null,
      hidden: /\shidden(\s|>|=)/.test(m[0]!),
      disabled: false,
      onclick: null,
    });
  }
  const calls: Call[] = [];
  const chain = (ok?: (raw: string) => void, fail?: (error?: unknown) => void) => ({
    withSuccessHandler: (fn: (raw: string) => void) => chain(fn, fail),
    withFailureHandler: (fn: (error?: unknown) => void) => chain(ok, fn),
    adminCall(json: string) {
      const call: Call = { json, ok: ok!, fail: fail! };
      calls.push(call);
      const answer = caller?.(json);
      if (answer !== undefined) ok!(answer);
    },
  });
  const context = vm.createContext({
    document: {
      getElementById(id: string) {
        const el = els.get(id);
        if (!el) throw new Error(`HTML にない id を読んだ: ${id}`);
        return el;
      },
    },
    google: { script: { run: chain() } },
  });
  vm.runInContext(scriptOf(html), context, { filename: 'recovery-script.js' });
  const el = (id: string) => els.get(id)!;
  const answer = (index: number, response: unknown) => calls[index]!.ok(JSON.stringify(response));
  const visible = () =>
    ['update-btn', 'rollback-btn', 'confirm-btn', 'cancel-btn', 'recheck-btn'].filter(
      (id) => !el(id).hidden,
    );
  return {
    el,
    calls,
    answer,
    visible,
    ops: () => calls.map((c) => JSON.parse(c.json).op as string),
  };
}

const STATUS = {
  ok: true,
  data: {
    systemVersion: '1.2.0',
    activeSlot: 'A',
    canRollback: true,
    previousVersion: '1.1.0',
    lastUpdatedAt: null,
    stoppedAt: null,
  },
};

describe('ビルドした復旧用のページの作り', () => {
  it('スクリプトは1つで、埋め込んだスクリプトの中に </script がない', () => {
    const html = builtHtml();
    expect(html.match(/<script\b/gi)).toHaveLength(1);
    expect(html.match(/<\/script/gi)).toHaveLength(1);
    expect(scriptOf(html).length).toBeGreaterThan(0);
    expect(scriptOf(html)).not.toMatch(/<\/script/i);
  });

  it('HTML に固定で書くボタンの文字が、RECOVERY_TEXTS と同じ', () => {
    const html = builtHtml();
    const labels: [string, string][] = [
      ['update-btn', R.recoveryButtonUpdate],
      ['rollback-btn', R.recoveryButtonRollback],
      ['recheck-btn', R.recoveryButtonRecheck],
      ['cancel-btn', R.recoveryButtonCancel],
    ];
    for (const [id, label] of labels) {
      expect(html, id).toMatch(new RegExp(`<button id="${id}"[^>]*>${label}</button>`));
    }
  });
});

describe('ビルドした復旧用のページの動作', () => {
  it('開いたときに呼ぶのは getSystemVersion だけで、押されるまで更新も戻しも呼ばない', () => {
    const page = runPage(builtHtml());
    expect(page.ops()).toEqual(['getSystemVersion']);
    expect(page.visible()).toEqual([]);
    page.answer(0, STATUS);
    expect(page.ops()).toEqual(['getSystemVersion']);
    expect(page.visible()).toEqual(['update-btn', 'rollback-btn']);
    expect(page.el('version').textContent).toBe(
      fill(R.recoveryLabelVersion, { 今のバージョン: '1.2.0' }),
    );
  });

  it('更新の確認、適用、状態の取り直し、結果の表示まで通る', () => {
    const page = runPage(builtHtml());
    page.answer(0, STATUS);
    page.el('update-btn').onclick?.();
    expect(page.ops()).toEqual(['getSystemVersion', 'checkSystemUpdate']);
    expect(page.el('notice').textContent).toBe(R.recoveryCheckingUpdate);
    expect(page.el('update-btn').disabled).toBe(true);

    page.answer(1, {
      ok: true,
      data: { result: 'available', currentVersion: '1.2.0', version: '1.3.0', notes: '新機能' },
    });
    expect(page.el('confirm-box').hidden).toBe(false);
    expect(page.el('confirm-text').textContent).toContain('新機能');
    expect(page.el('confirm-btn').textContent).toBe(R.recoveryButtonConfirmUpdate);

    page.el('confirm-btn').onclick?.();
    expect(JSON.parse(page.calls[2]!.json)).toEqual({
      op: 'applySystemUpdate',
      args: { expectedVersion: '1.3.0' },
    });
    page.answer(2, {
      ok: true,
      data: {
        result: 'updated',
        systemVersion: '1.3.0',
        previousVersion: '1.2.0',
        republish: 'done',
      },
    });
    expect(page.ops()[3]).toBe('getSystemVersion');
    page.answer(3, { ok: true, data: { ...STATUS.data, systemVersion: '1.3.0', activeSlot: 'B' } });
    expect(page.el('version').textContent).toBe(
      fill(R.recoveryLabelVersion, { 今のバージョン: '1.3.0' }),
    );
    expect(page.el('message').textContent).toBe(fill(U.updated, { 新しいバージョン: '1.3.0' }));
    expect(page.visible()).toEqual(['update-btn', 'rollback-btn']);
  });

  it('withFailureHandler に渡した関数が呼ばれると、通信切れの画面になる', () => {
    const page = runPage(builtHtml());
    page.answer(0, STATUS);
    page.el('update-btn').onclick?.();
    page.calls[1]!.fail(new Error('network'));
    expect(page.el('message').textContent).toBe(R.recoveryDisconnected);
    expect(page.visible()).toEqual(['recheck-btn']);
    expect(page.el('status-box').hidden).toBe(true);
    page.el('recheck-btn').onclick?.();
    expect(page.ops().at(-1)).toBe('getSystemVersion');
  });

  it('開いたときの getSystemVersion の失敗でも、withFailureHandler で通信切れの画面になる', () => {
    const page = runPage(builtHtml());
    page.calls[0]!.fail(new Error('network'));
    expect(page.el('message').textContent).toBe(R.recoveryDisconnected);
    expect(page.visible()).toEqual(['recheck-btn']);
  });

  it('_コード の列を消した状態で、実際の adminCall につなぐと、ページのボタンだけで更新が終わり、新しいシステムのバージョンが出る', () => {
    const html = builtHtml(); // 先に作る（中で installGas を呼ぶため）
    const gas = updateBook();
    gas.setPointer({ slot: 'B', id: 'b1', prev: null });
    SpreadsheetApp.getActive()!.getSheetByName('_コード')!.deleteColumns(2, 25);
    const page = runPage(html, (json) => loader.adminCall(json));

    // 状態を取得できず、システムを更新と今の状態を確認するだけが見える
    expect(page.visible()).toEqual(['update-btn', 'recheck-btn']);
    expect(page.el('message').textContent).toBe(
      `${R.recoveryFailed}\n${R.recoveryFailedUpdateGuide}`,
    );
    page.el('update-btn').onclick?.();
    expect(page.el('confirm-box').hidden).toBe(false);
    expect(page.visible()).toContain('confirm-btn');
    page.el('confirm-btn').onclick?.();

    expect(page.el('version').textContent).toBe(
      fill(R.recoveryLabelVersion, { 今のバージョン: NEW }),
    );
    expect(page.el('message').textContent).toBe(fill(U.updated, { 新しいバージョン: NEW }));
    expect(page.visible()).toEqual(['update-btn', 'rollback-btn']);
    expect(page.ops()).toEqual([
      'getSystemVersion',
      'checkSystemUpdate',
      'applySystemUpdate',
      'getSystemVersion',
    ]);
  });

  // #209
  it('_コード の列を消した状態で更新の確認をキャンセルしても、案内の文が残る', () => {
    const html = builtHtml();
    const gas = updateBook();
    gas.setPointer({ slot: 'B', id: 'b1', prev: null });
    SpreadsheetApp.getActive()!.getSheetByName('_コード')!.deleteColumns(2, 25);
    const page = runPage(html, (json) => loader.adminCall(json));

    page.el('update-btn').onclick?.();
    expect(page.el('confirm-box').hidden).toBe(false);
    page.el('cancel-btn').onclick?.();
    expect(page.el('confirm-box').hidden).toBe(true);
    expect(page.el('message').textContent).toBe(
      `${R.recoveryFailed}\n${R.recoveryFailedUpdateGuide}`,
    );
  });
});
