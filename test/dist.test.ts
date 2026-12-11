import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from './fakes/gas';
import { HEADER_MAX_CHARS, makeSlotHeader, validateBundle } from '../src/loader/codec';
import { SCHEMA_VERSION } from '../src/shared/types';

const dist = resolve(__dirname, '../dist');

describe('dist/', () => {
  it('Code.js、index.html、appsscript.json の3つだけがある', () => {
    expect(readdirSync(dist).sort()).toEqual(['Code.js', 'appsscript.json', 'index.html']);
  });

  it('index.html は外部の JS と CSS を読まない', () => {
    const html = readFileSync(resolve(dist, 'index.html'), 'utf8');
    expect(html).not.toMatch(/<script[^>]*\ssrc=/i);
    expect(html).not.toMatch(/<link[^>]*rel=["']?stylesheet/i);
    expect(html).not.toMatch(/<link[^>]*rel=["']?modulepreload/i);
  });

  it('共通コード（formatVersionLabel）が画面とサーバーの両方に入っている', () => {
    // 関数名は縮小で変わるので、出力する文字列（版の接頭辞）で確かめる。
    const html = readFileSync(resolve(dist, 'index.html'), 'utf8');
    const code = readFileSync(resolve(dist, 'Code.js'), 'utf8');
    expect(html).toMatch(/startsWith\(["'`]v["'`]\)/);
    expect(code).toMatch(/formatVersionLabel/);
  });
});

// T4-0（#70）。ローダーとバンドルの2つにビルドする（docs/to-be/spec/loader.md §2）。
// 上の dist/ のテストは、2回目の実装で、この下のテストに置き換わる。
describe('S1 ローダーとバンドルの2つにビルドされる', () => {
  const read = (path: string) => readFileSync(resolve(dist, path), 'utf8');
  const bundleJson = () => JSON.parse(read('bundle/ouca-bundle.json')) as unknown;

  it('S1 dist/gas/ は Code.js と appsscript.json だけ', () => {
    expect(readdirSync(resolve(dist, 'gas')).sort()).toEqual(['Code.js', 'appsscript.json']);
  });

  it('S1 dist/bundle/ は ouca-bundle.json だけ', () => {
    expect(readdirSync(resolve(dist, 'bundle'))).toEqual(['ouca-bundle.json']);
  });

  it('S1 dist/client/ に index.html、dist/meta/ に loader.json と module.json（esbuild の metafile）がある', () => {
    expect(readdirSync(resolve(dist, 'client'))).toContain('index.html');
    expect(readdirSync(resolve(dist, 'meta')).sort()).toEqual(['loader.json', 'module.json']);
    for (const name of ['loader.json', 'module.json']) {
      expect(Object.keys(JSON.parse(read(`meta/${name}`)).inputs).length).toBeGreaterThan(0);
    }
  });

  it('S1 ouca-bundle.json は validateBundle を通り、app、version、schemaVersion、notes が決まりどおり', () => {
    const bundle = validateBundle(bundleJson());
    expect(bundle).not.toBeNull();
    const { version } = JSON.parse(readFileSync(resolve(dist, '../package.json'), 'utf8')) as {
      version: string;
    };
    expect(bundle).toMatchObject({
      app: 'ouca',
      version,
      schemaVersion: SCHEMA_VERSION,
      notes: '',
    });
  });

  it('S1 files の名前は Code、index の順で、index の中身は dist/client/index.html と同じ', () => {
    const bundle = validateBundle(bundleJson())!;
    expect(bundle.files.map((f) => f.name)).toEqual(['Code', 'index']);
    expect(bundle.files[1]!.source).toBe(read('client/index.html'));
  });

  it('S1 バンドルから作った保存場所の見出しの JSON は 30,000 字以下', () => {
    const header = makeSlotHeader(validateBundle(bundleJson())!, 'x'.repeat(36));
    expect(JSON.stringify(header).length).toBeLessThanOrEqual(HEADER_MAX_CHARS);
  });
});

describe('S1 埋め込んだ初期のコードは dist/bundle/ouca-bundle.json と同じ', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const bundle = () =>
    validateBundle(JSON.parse(readFileSync(resolve(dist, 'bundle/ouca-bundle.json'), 'utf8')))!;

  // 稼働バンドルの指定が読めない保存場所を指す状態で、dist/gas/Code.js を vm で動かす
  function runLoader() {
    const gas = installGas();
    gas.setPointer({ slot: 'A', id: 'unreadable', prev: null });
    const context = vm.createContext({ ...gas.globals, console });
    vm.runInContext(readFileSync(resolve(dist, 'gas/Code.js'), 'utf8'), context, {
      filename: 'Code.js',
    });
    return context;
  }

  it('S1 adminCall の getSystemVersion は、バンドルの version を返し、usingInitialCode は真', () => {
    const context = runLoader();
    const raw = vm.runInContext(
      'adminCall(JSON.stringify({ op: "getSystemVersion", args: {} }))',
      context,
    ) as string;
    expect(JSON.parse(raw)).toMatchObject({
      ok: true,
      data: { systemVersion: bundle().version, usingInitialCode: true },
    });
  });

  it('S1 doGet の中身は、バンドルの index の source と同じ', () => {
    const context = runLoader();
    const page = vm.runInContext('doGet({})', context) as { getContent(): string };
    expect(page.getContent()).toBe(bundle().files.find((f) => f.name === 'index')!.source);
  });
});

describe('D21 取り込みの境目', () => {
  const inputs = (name: string): string[] =>
    Object.keys(JSON.parse(readFileSync(resolve(dist, `meta/${name}`), 'utf8')).inputs);

  it('D21 ローダーの入力に src/loader/ があり、src/server/ はない', () => {
    const files = inputs('loader.json');
    expect(files.some((f) => f.includes('src/loader/'))).toBe(true);
    expect(files.filter((f) => f.includes('src/server/'))).toEqual([]);
  });

  it('D21 モジュールの入力に src/server/ があり、src/loader/ はない', () => {
    const files = inputs('module.json');
    expect(files.some((f) => f.includes('src/server/'))).toBe(true);
    expect(files.filter((f) => f.includes('src/loader/'))).toEqual([]);
  });

  it('D21 どちらも画面（src/client/）を取り込まない', () => {
    for (const name of ['loader.json', 'module.json']) {
      for (const f of inputs(name)) expect(f.includes('src/client/'), `${name}: ${f}`).toBe(false);
    }
  });
});
