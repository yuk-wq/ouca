// テスト用スクリプトで、手元のバンドルを `_コード` に入れる道具（docs/to-be/spec/loader.md §14.8）。
// 本番のローダー（dist/gas/）と入口の一覧は変えない。道具の中身は、ローダーの書き込みの関数（src/loader/bundle-store.ts）を使う。
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas, makeBundle, moduleSource, type Gas } from './fakes/gas';
import { encodePointer, encodeSlot, parseSlotHeader, type Bundle } from '../src/loader/codec';
import * as loader from '../src/loader/main';
import { SETUP_CHECK_TABS } from '../src/loader/setup-tabs';

import {
  checkPushTestOptions,
  parsePadLoaderKb,
  parseWithBundle,
  // @ts-expect-error .mjs には型がない
} from '../scripts/test-push-plan.mjs';
// @ts-expect-error .mjs には型がない
import { buildInstallerJs, makeTestBundleSource } from '../scripts/build-test-bundle.mjs';

const root = resolve(__dirname, '..');
const dist = resolve(root, 'dist');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される（push:test --with-bundle の引数）', () => {
  const NAME =
    'シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される';

  it(`${NAME}（--with-bundle があれば true、なければ false）`, () => {
    expect(parseWithBundle(['--with-bundle'])).toBe(true);
    expect(parseWithBundle([])).toBe(false);
    expect(parseWithBundle(['--pad-loader-kb=3'])).toBe(false);
  });

  it(`${NAME}（--with-bundle=x のように値をつけた形、似た名前は、指定にならない）`, () => {
    expect(parseWithBundle(['--with-bundle=1'])).toBe(false);
    expect(parseWithBundle(['--with-bundles'])).toBe(false);
  });

  it(`${NAME}（--pad-loader-kb と同時に使うと、2つを同時に使えないと伝える理由つきの例外）`, () => {
    const padKb = parsePadLoaderKb(['--pad-loader-kb=100']);
    expect(() => checkPushTestOptions({ padKb, withBundle: true })).toThrow(/--with-bundle/);
    expect(() => checkPushTestOptions({ padKb, withBundle: true })).toThrow(/--pad-loader-kb/);
  });

  it(`${NAME}（どちらか一方、またはどちらもなしなら、例外にならない）`, () => {
    expect(() => checkPushTestOptions({ padKb: 100, withBundle: false })).not.toThrow();
    expect(() => checkPushTestOptions({ padKb: null, withBundle: true })).not.toThrow();
    expect(() => checkPushTestOptions({ padKb: null, withBundle: false })).not.toThrow();
  });
});

describe('TestBundle.js の中身', () => {
  const bundleOf = (version: string): Bundle =>
    makeBundle({ version, code: moduleSource({ setup: '() => undefined' }) });

  it('シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される（TestBundle.js は、バンドルの JSON と、一番外側の関数 installTestBundle を持つ）', async () => {
    const installerJs = await buildInstallerJs(root);
    const source = makeTestBundleSource({
      bundleJson: JSON.stringify(bundleOf('9.9.9')),
      installerJs,
    }) as string;
    expect(source).toContain('9.9.9');
    const context = vm.createContext({ console });
    vm.runInContext(source, context);
    expect(typeof vm.runInContext('installTestBundle', context)).toBe('function');
  });

  it('シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される（本番のローダー dist/gas/ は、Code.js と appsscript.json だけで、道具を含まない）', () => {
    expect(readdirSync(resolve(dist, 'gas')).sort()).toEqual(['Code.js', 'appsscript.json']);
    expect(readFileSync(resolve(dist, 'gas/Code.js'), 'utf8')).not.toContain('installTestBundle');
    const inputs = Object.keys(
      JSON.parse(readFileSync(resolve(dist, 'meta/loader.json'), 'utf8')).inputs,
    );
    expect(inputs.filter((f) => f.includes('test-install'))).toEqual([]);
  });

  it('シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される（バンドルの JSON が形に合わないときは、installTestBundle が例外にして、何も書かない）', async () => {
    const gas = installGas();
    gas.addTab('シート1');
    const installerJs = await buildInstallerJs(root);
    const source = makeTestBundleSource({ bundleJson: '{"app":"x"}', installerJs }) as string;
    const context = vm.createContext({ ...gas.globals, console: { log: vi.fn() } });
    vm.runInContext(source, context);
    gas.resetRecords();
    expect(() => vm.runInContext('installTestBundle()', context)).toThrow();
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.propertyWrites).toEqual([]);
  });
});

describe('installTestBundle（偽物の上で、TestBundle.js を動かす）', () => {
  const NAME =
    'シナリオ: 空のスプレッドシートでは、稼働バンドルの指定が両方に書かれ、最新のリリースのバンドルが A に保存される';
  const NEW = makeBundle({ version: '9.9.9', code: moduleSource({ setup: '() => undefined' }) });
  const old = (version: string) =>
    makeBundle({ version, code: moduleSource({ setup: '() => undefined' }) });

  async function install(gas: Gas) {
    const installerJs = await buildInstallerJs(root);
    const source = makeTestBundleSource({ bundleJson: JSON.stringify(NEW), installerJs }) as string;
    const log = vi.fn();
    const context = vm.createContext({ ...gas.globals, console: { log, error: vi.fn() } });
    vm.runInContext(source, context);
    gas.resetRecords();
    let error: unknown;
    try {
      vm.runInContext('installTestBundle()', context);
    } catch (e) {
      error = e;
    }
    return { log, error };
  }
  const prop = (gas: Gas) =>
    JSON.parse(gas.properties().OUCA_L_ACTIVE_BUNDLE!) as Record<string, unknown>;
  const book = () => {
    const gas = installGas({ savedId: false });
    for (const name of SETUP_CHECK_TABS) gas.addTab(name, [['h']]);
    return gas;
  };

  it(`${NAME}（指定がなければ A に書く。バンドルを書いて読み直し、プロパティと C1 に A を指す指定を、prev なしで書く）`, async () => {
    const gas = book();
    const { error } = await install(gas);
    expect(error).toBeUndefined();
    const id = parseSlotHeader(gas.readColumn('A')[0])!.id;
    expect(gas.readColumn('A')).toEqual(encodeSlot(NEW, id));
    expect(prop(gas)).toEqual({ slot: 'A', id, prev: null });
    expect(gas.readPointerCell()).toBe(`|${encodePointer({ slot: 'A', id, prev: null })}`);
    expect(gas.tabNames()).toContain('_コード');
  });

  it(`${NAME}（書く順は、保存場所、プロパティ、C1）`, async () => {
    const gas = book();
    await install(gas);
    const at = (pattern: RegExp) => gas.events.findIndex((e) => pattern.test(e));
    const order = [
      at(/^sheet:_コード:setValues:A/),
      at(/^prop:set:OUCA_L_ACTIVE_BUNDLE$/),
      at(/^sheet:_コード:setValues?:C1$/),
    ];
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it(`${NAME}（結果を console.log に1行だけ出す。入れたバンドルのバージョンと、書いた保存場所が分かる）`, async () => {
    const gas = book();
    const { log } = await install(gas);
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]![0]);
    expect(line).not.toContain('\n');
    expect(line).toContain('9.9.9');
    expect(line).toMatch(/\bA\b/);
  });

  it(`${NAME}（プロパティの指定が A（読める）を指していれば B に書き、prev は前の指定 A。A は変えない）`, async () => {
    const gas = book();
    const { id: idA } = gas.setUp(old('1.0.0'), { slot: 'A', id: 'id-a' });
    const aBefore = gas.readColumn('A');
    await install(gas);
    const idB = parseSlotHeader(gas.readColumn('B')[0])!.id;
    expect(prop(gas)).toEqual({ slot: 'B', id: idB, prev: { slot: 'A', id: idA } });
    expect(gas.readPointerCell()).toBe(
      `|${encodePointer({ slot: 'B', id: idB, prev: { slot: 'A', id: idA } })}`,
    );
    expect(gas.readColumn('A')).toEqual(aBefore);
    expect(gas.readColumn('B')).toEqual(encodeSlot(NEW, idB));
  });

  it(`${NAME}（指定が B を指していれば A に書き、prev は B）`, async () => {
    const gas = book();
    gas.setUp(old('1.0.0'), { slot: 'B', id: 'id-b' });
    await install(gas);
    const idA = parseSlotHeader(gas.readColumn('A')[0])!.id;
    expect(prop(gas)).toEqual({ slot: 'A', id: idA, prev: { slot: 'B', id: 'id-b' } });
  });

  it(`${NAME}（指定が読めない保存場所を指していれば、A に書き、prev は null）`, async () => {
    const gas = book();
    gas.setPointer({ slot: 'B', id: 'id-gone', prev: null });
    await install(gas);
    const idA = parseSlotHeader(gas.readColumn('A')[0])!.id;
    expect(prop(gas)).toEqual({ slot: 'A', id: idA, prev: null });
  });

  it(`${NAME}（プロパティがなければ、C1 の指定が読める保存場所を指していても見ず、A に書き、prev は null）`, async () => {
    const gas = book();
    gas.putSlot('A', old('1.0.0'), 'id-a');
    gas.setPointerCell(`|${encodePointer({ slot: 'A', id: 'id-a', prev: null })}`);
    await install(gas);
    const idA = parseSlotHeader(gas.readColumn('A')[0])!.id;
    expect(prop(gas)).toEqual({ slot: 'A', id: idA, prev: null });
  });

  it(`${NAME}（所有アカウント認証が通らないときは、シートにもプロパティにも書かない）`, async () => {
    const gas = book();
    gas.config.activeEmail = 'stranger@example.com';
    const { log } = await install(gas);
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.propertyWrites).toEqual([]);
    expect(gas.readColumn('A')).toEqual([]);
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('9.9.9'));
  });

  it(`${NAME}（書いた後の読み直しが合わないときは、例外にして、指定を切り替えない）`, async () => {
    const gas = book();
    gas.setUp(old('1.0.0'), { slot: 'A', id: 'id-a' });
    gas.config.codeWriteMangles = true;
    const before = gas.properties().OUCA_L_ACTIVE_BUNDLE;
    const { error } = await install(gas);
    expect(error).toBeDefined();
    expect(gas.properties().OUCA_L_ACTIVE_BUNDLE).toBe(before);
  });

  it(`${NAME}（入れた後に「OUCA ▸ 初期設定」を押すと、最新のリリースを取得せず、入れたバンドルで setup が呼ばれる）`, async () => {
    const gas = book();
    await install(gas);
    loader.menuSetup_();
    expect(gas.fetchCalls).toEqual([]);
    const calls = gas.moduleCalls('setup');
    expect(calls).toHaveLength(1);
    expect((calls[0]!.args[0] as { systemVersion: string }).systemVersion).toBe('9.9.9');
  });
});
