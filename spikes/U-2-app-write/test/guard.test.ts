// #71 U-2 の関数は、所有アカウントでなければ何も変えない。
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error .mjs には型がない
import { OUTER_NAMES } from '../build.mjs';
import { prepareAndSetUp, setupEnv, u2Source, type U2 } from './env';

let source = '';
beforeAll(async () => {
  source = await u2Source();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('シナリオ: 入口が所有アカウントとそれ以外で分かれる', () => {
  it.each([
    ['ほかのアカウント', { activeEmail: 'other@example.com' }],
    ['ログインしていない', { activeEmail: '', hasActive: false }],
    ['Session が例外', { activeUserThrows: true }],
  ])('%sでは、どの関数も何も変えない', (_label, config) => {
    const env = setupEnv(source);
    prepareAndSetUp(env);
    Object.assign(env.gas.config, config);
    env.gas.resetRecords();
    const before = env.gas.snapshot();
    const triggers = [...env.triggers];
    // u2OnOpen_ はメニューを出すだけ（下のテスト）
    const names = (OUTER_NAMES as (keyof U2)[]).filter((n) => n !== 'u2OnOpen_');
    for (const name of names) env.u2[name]();
    expect(env.gas.snapshot()).toEqual(before);
    expect(env.triggers).toEqual(triggers);
    expect(env.gas.sheetWrites).toEqual([]);
    expect(env.gas.propertyWrites).toEqual([]);
    expect(env.gas.cachePuts).toEqual([]);
    expect(env.gas.toasts).toEqual([]);
    expect(env.gas.menus).toEqual([]);
  });

  it('トリガーで Session からアカウントが分からなくても、メニューは出て、ほかは何も変えない', () => {
    const env = setupEnv(source);
    prepareAndSetUp(env);
    env.gas.config.activeEmail = '';
    env.gas.resetRecords();
    const before = env.gas.snapshot();
    env.u2.u2OnOpen_();
    expect(env.gas.addedMenus().map((m) => m.caption)).toEqual(['U-2 確認']);
    expect(env.gas.snapshot()).toEqual(before);
    expect(env.gas.propertyWrites).toEqual([]);
  });
});
