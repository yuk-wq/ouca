import { APP_ENTRY_URL } from '../src/shared/app-api';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi, afterEach } from 'vitest';
import * as loaderMain from '../src/loader/main';
import { validateBundle } from '../src/loader/codec';
import { installGas } from './fakes/gas';

// @ts-expect-error .mjs には型がない
import { GAS_ENTRIES } from '../scripts/gas-globals.mjs';

const dist = resolve(__dirname, '../dist');

// ---------------------------------------------------------------------------
// T4-0（#70）。ローダー（dist/gas/Code.js）の一番外側の名前と、モジュールの評価（docs/to-be/spec/loader.md §7、§2）
// ---------------------------------------------------------------------------

// docs/to-be/spec/loader.md §7 の13の入口。Issue のシナリオの「名前と種類の組」なので、ここに直接書く。
const LOADER_ENTRIES: [string, string][] = [
  ['doGet', 'webapp'],
  ['doPost', 'webapp'],
  ['getCatalog', 'api'],
  ['placeOrder', 'api'],
  ['adminCall', 'admin'],
  ['adminUpload', 'admin'],
  ['onOpen', 'simpleTrigger'],
  ['menuPublish_', 'ownerMenu'],
  ['menuUpdate_', 'ownerMenu'],
  ['menuRollback_', 'ownerMenu'],
  ['menuExport_', 'ownerMenu'],
  ['menuSetup_', 'ownerMenu'],
  ['onTimer_', 'installedTrigger'],
];
const entryNames = LOADER_ENTRIES.map(([n]) => n);

afterEach(() => {
  vi.unstubAllGlobals();
});

/** テストダブルのすべての関数の呼び出しを log に残す。オブジェクトは再帰的に包む。 */
function recordCalls<T extends object>(target: T, path: string[], log: string[]): T {
  return new Proxy(target, {
    get(t, key, receiver) {
      const value = Reflect.get(t, key, receiver);
      const name = [...path, String(key)];
      if (typeof value === 'function') {
        return (...args: unknown[]) => {
          log.push(name.join('.'));
          return value.apply(t, args);
        };
      }
      if (value !== null && typeof value === 'object') return recordCalls(value, name, log);
      return value;
    },
  });
}

describe('S2 シナリオ: ローダーの一番外側の関数は入口の一覧と一致する', () => {
  const loaderCode = () => readFileSync(resolve(dist, 'gas/Code.js'), 'utf8');

  it('S2 一覧は、設計書 §3.3 の6つの種類をすべて持つ', () => {
    const kinds = new Set((GAS_ENTRIES as { kind: string }[]).map((e) => e.kind));
    expect([...kinds].sort()).toEqual(
      ['admin', 'api', 'installedTrigger', 'ownerMenu', 'simpleTrigger', 'webapp'].sort(),
    );
  });

  it('S2 一覧は、loader.md §7 の13の名前と種類の組と同じ', () => {
    const list = (GAS_ENTRIES as { name: string; kind: string }[]).map((e) => [e.name, e.kind]);
    expect(list.sort()).toEqual([...LOADER_ENTRIES].sort());
  });

  it('S2 dist/gas/Code.js の一番外側の名前（OUCA_ を除く）は、一覧と同じ', () => {
    const context = vm.createContext({});
    vm.runInContext(loaderCode(), context, { filename: 'Code.js' });
    const names = Object.getOwnPropertyNames(context).filter((n) => n !== 'OUCA_');
    expect([...names].sort()).toEqual(
      [...(GAS_ENTRIES as { name: string }[]).map((e) => e.name)].sort(),
    );
    for (const name of names)
      expect(typeof (context as Record<string, unknown>)[name], name).toBe('function');
  });

  it('S2 src/loader/main.ts の export は、一覧と同じ（末尾 _ を含む）', () => {
    expect(Object.keys(loaderMain).sort()).toEqual(
      (GAS_ENTRIES as { name: string }[]).map((e) => e.name).sort(),
    );
    expect(Object.keys(loaderMain).sort()).toEqual([...entryNames].sort());
  });
});

describe('S3 シナリオ: モジュールを評価しても一番外側の名前が増えない', () => {
  const loaderCode = () => readFileSync(resolve(dist, 'gas/Code.js'), 'utf8');
  const bundleCode = () => {
    const bundle = JSON.parse(readFileSync(resolve(dist, 'bundle/ouca-bundle.json'), 'utf8')) as {
      files: { name: string; source: string }[];
    };
    return bundle.files.find((f) => f.name === 'Code')!.source;
  };

  // ローダーはバンドルを持たない。ビルドで出たバンドルを、_コード タブに書いた状態にする
  const builtBundle = () =>
    validateBundle(JSON.parse(readFileSync(resolve(dist, 'bundle/ouca-bundle.json'), 'utf8')))!;
  const setUpBuiltBundle = (gas: ReturnType<typeof installGas>) => gas.setUp(builtBundle());

  it('S3(a) Code.js を読み込むだけでは、GAS のテストダブルのどのメソッドも呼ばれない', () => {
    const gas = installGas();
    const log: string[] = [];
    const context = vm.createContext({ ...recordCalls(gas.globals, [], log), console });
    vm.runInContext(loaderCode(), context, { filename: 'Code.js' });
    expect(log).toEqual([]);
  });

  it('S3(a) JSON.parse を呼んだ回数を数える。Code.js を読み込んだだけでは0回、_コード のバンドルで doGet を呼んだ後は1回以上', () => {
    const gas = installGas();
    setUpBuiltBundle(gas);
    let count = 0;
    const CountingJSON = new Proxy(JSON, {
      get(target, key) {
        if (key === 'parse') {
          return (...args: Parameters<typeof JSON.parse>) => {
            count++;
            return target.parse(...args);
          };
        }
        return Reflect.get(target, key);
      },
    });
    const context = vm.createContext({ ...gas.globals, console, JSON: CountingJSON });
    vm.runInContext(loaderCode(), context, { filename: 'Code.js' });
    expect(count).toBe(0);
    vm.runInContext('doGet({})', context);
    expect(count).toBeGreaterThanOrEqual(1);
  });

  it('S3 Function を作った回数を数える。Code.js を読み込んだだけでは0回、doGet を呼んだ後は1回以上', () => {
    const gas = installGas();
    setUpBuiltBundle(gas);
    let count = 0;
    const CountingFunction = new Proxy(Function, {
      construct(target, args) {
        count++;
        return Reflect.construct(target, args);
      },
    });
    const context = vm.createContext({ ...gas.globals, console, Function: CountingFunction });
    vm.runInContext(loaderCode(), context, { filename: 'Code.js' });
    expect(count).toBe(0);
    vm.runInContext('doGet({})', context);
    expect(count).toBeGreaterThanOrEqual(1);
  });

  it('S3(b) _コード のバンドルのモジュールを評価する入口（doGet、doPost、adminCall）を呼んだ後も、一番外側の名前が変わらない', () => {
    const gas = installGas();
    setUpBuiltBundle(gas);
    const context = vm.createContext({ ...gas.globals, console });
    vm.runInContext(loaderCode(), context, { filename: 'Code.js' });
    const before = Object.getOwnPropertyNames(context).sort();
    const page = vm.runInContext('doGet({})', context) as { getContent(): string };
    // 変更（T4-3）: 引数なしの doGet はアプリの経路のページを返す
    expect(page.getContent()).toContain(APP_ENTRY_URL);
    vm.runInContext(
      'doPost({ postData: { contents: JSON.stringify({ op: "getCatalog" }) } })',
      context,
    );
    vm.runInContext('adminCall(JSON.stringify({ op: "getSystemVersion", args: {} }))', context);
    expect(Object.getOwnPropertyNames(context).sort()).toEqual(before);
  });

  it('S3(c) バンドルの Code を new Function(source)() で評価しても、一番外側の名前が増えず、doGet と adminOps、uploadOps を持つオブジェクトが返る', () => {
    const context = vm.createContext({ source: bundleCode() });
    const before = Object.getOwnPropertyNames(context).sort();
    const module = vm.runInContext('new Function(source)()', context) as Record<string, unknown>;
    expect(Object.getOwnPropertyNames(context).sort()).toEqual(before);
    expect(typeof module.doGet).toBe('function');
    expect(Array.isArray(module.adminOps)).toBe(true);
    expect(Array.isArray(module.uploadOps)).toBe(true);
  });

  it("S3(d) Code は 'use strict'; で始まり、宣言のない代入が例外になる", () => {
    const source = bundleCode();
    expect(source.startsWith("'use strict';")).toBe(true);
    const injected = source.replace("'use strict';", "'use strict'; undeclaredName_ = 1;");
    const context = vm.createContext({ source: injected });
    expect(() => vm.runInContext('new Function(source)()', context)).toThrow(/undeclaredName_/);
    expect(Object.getOwnPropertyNames(context)).not.toContain('undeclaredName_');
  });
});
