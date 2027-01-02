import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { transform } from 'esbuild';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from './fakes/gas';
import {
  HEADER_MAX_CHARS,
  CELL_PREFIX,
  encodeSlot,
  makeSlotHeader,
  parseSlotHeader,
  validateBundle,
} from '../src/loader/codec';
import { APP_ENTRY_URL } from '../src/shared/app-api';
import { SCHEMA_VERSION } from '../src/shared/types';

const dist = resolve(__dirname, '../dist');

// T4-0（#70）。ローダーとバンドルの2つにビルドする（docs/to-be/spec/loader.md §2）。
describe('S1 シナリオ: ローダーとバンドルの2つにビルドされる', () => {
  const read = (path: string) => readFileSync(resolve(dist, path), 'utf8');
  const bundleJson = () => JSON.parse(read('bundle/ouca-bundle.json')) as unknown;

  it('S1 dist/gas/ は Code.js と appsscript.json だけ', () => {
    expect(readdirSync(resolve(dist, 'gas')).sort()).toEqual(['Code.js', 'appsscript.json']);
  });

  // #230
  it('シナリオ: ビルドしたローダーに、GAS が保存のときに構文エラーにする書き方がない', async () => {
    // GAS は、BigInt の直書き（0n）のあるファイルを保存できない（docs/to-be/spikes.md の U-2）。esbuild の警告で見つける
    const { warnings } = await transform(read('gas/Code.js'), {
      supported: { bigint: false },
      logLevel: 'silent',
    });
    expect(warnings.map((w) => `${w.location?.line}行目 ${w.text}`)).toEqual([]);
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

  it('S1 files の名前は Code、index、admin の順で、中身は dist/client/index.html と dist/admin/index.html と同じ', () => {
    const bundle = validateBundle(bundleJson())!;
    expect(bundle.files.map((f) => f.name)).toEqual(['Code', 'index', 'admin']);
    expect(bundle.files[1]!.source).toBe(read('client/index.html'));
    expect(bundle.files[2]!.source).toBe(read('admin/index.html'));
  });

  it('S1 バンドルから作った保存場所の見出しが §3.2 の決まりを満たす（読める形で、ファイルの名前と種類が決まりどおり、Code がある、30,000 字以下）', () => {
    const bundle = validateBundle(bundleJson())!;
    const id = 'x'.repeat(36);
    const cell = encodeSlot(bundle, id)[0]!; // 30,000 字を超えれば RangeError
    expect(cell.startsWith(CELL_PREFIX)).toBe(true);
    expect(cell.length - CELL_PREFIX.length).toBeLessThanOrEqual(HEADER_MAX_CHARS);
    const header = parseSlotHeader(cell);
    expect(header).toEqual(makeSlotHeader(bundle, id));
    expect(header!.files.map((f) => [f.name, f.type])).toEqual([
      ['Code', 'SERVER_JS'],
      ['index', 'HTML'],
      ['admin', 'HTML'],
    ]);
  });
});

describe('シナリオ: ローダーはバンドルを持たない', () => {
  const read = (path: string) => readFileSync(resolve(dist, path), 'utf8');
  const bundleFile = (name: string) =>
    validateBundle(JSON.parse(read('bundle/ouca-bundle.json')))!.files.find((f) => f.name === name)!
      .source;

  // 埋め込むと、文字列の定数としてエスケープされた形で入る。エスケープの違いを無くして比べる（改行、バックスラッシュ、引用符を除く）
  const normalize = (text: string) =>
    text
      .replace(/\\n/g, '')
      .replace(/\n/g, '')
      .replace(/[\\"'`]/g, '');

  it('シナリオ: ローダーはバンドルを持たない（Code、index、admin の本文の全体が、ローダーのファイルにない）', () => {
    const loader = normalize(read('gas/Code.js'));
    for (const name of ['Code', 'index', 'admin']) {
      const source = bundleFile(name);
      expect(source.length, name).toBeGreaterThan(1000); // 確認の前提: 比べる本文が小さすぎない
      expect(loader.includes(normalize(source)), name).toBe(false);
    }
  });

  it('シナリオ: ローダーはバンドルを持たない（index の本文の一部だけを埋めてもいない）', () => {
    // Code の一部は src/shared/ の同じコードをローダーも持つので比べない。index は画面の HTML でローダーと重ならない
    const loader = normalize(read('gas/Code.js'));
    const index = normalize(bundleFile('index'));
    for (let at = 0; at + 100 <= index.length; at += 100) {
      expect(loader.includes(index.slice(at, at + 100)), `index の ${at} 字目`).toBe(false);
    }
  });
});

describe('ローダーのビルド結果は、_コード タブのバンドルを読んで動く', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const bundle = () =>
    validateBundle(JSON.parse(readFileSync(resolve(dist, 'bundle/ouca-bundle.json'), 'utf8')))!;

  // ビルドで出たバンドルを _コード タブに書いた状態で、dist/gas/Code.js を vm で動かす
  function runLoader(arrange: (gas: ReturnType<typeof installGas>) => void) {
    const gas = installGas();
    arrange(gas);
    const context = vm.createContext({ ...gas.globals, console });
    vm.runInContext(readFileSync(resolve(dist, 'gas/Code.js'), 'utf8'), context, {
      filename: 'Code.js',
    });
    return context;
  }

  it('S1 adminCall の getSystemVersion は、バンドルの version を返し、usingInitialCode の欄はない', () => {
    const context = runLoader((gas) => gas.setUp(bundle()));
    const raw = vm.runInContext(
      'adminCall(JSON.stringify({ op: "getSystemVersion", args: {} }))',
      context,
    ) as string;
    const result = JSON.parse(raw) as { ok: boolean; data: Record<string, unknown> };
    expect(result).toMatchObject({ ok: true, data: { systemVersion: bundle().version } });
    expect(Object.keys(result.data)).not.toContain('usingInitialCode');
  });

  // 変更（T4-3）: 引数なしの doGet は、index でなく、アプリの経路のページ（リンクだけ）を返す
  it('S1 引数なしの doGet は、APP_ENTRY_URL へのリンクのページを返す', () => {
    const context = runLoader((gas) => gas.setUp(bundle()));
    const page = vm.runInContext('doGet({})', context) as { getContent(): string };
    expect(page.getContent()).toContain(APP_ENTRY_URL);
  });

  it('シナリオ: `_コード` が読めないときは、「システムを更新」を押すよう案内する（ビルド結果のローダーで、_コード タブがないとき）', () => {
    const context = runLoader((gas) => gas.setPointer({ slot: 'A', id: 'id-a', prev: null }));
    const raw = vm.runInContext(
      'adminCall(JSON.stringify({ op: "getSystemVersion", args: {} }))',
      context,
    ) as string;
    expect(JSON.parse(raw)).toMatchObject({ ok: true, data: { systemVersion: null } });
    const post = vm.runInContext(
      'doPost({ postData: { contents: JSON.stringify({ op: "getCatalog" }) } })',
      context,
    ) as { getContent(): string };
    expect(JSON.parse(post.getContent())).toEqual({
      ok: false,
      systemVersion: null,
      code: 'FAILED',
      detail: 'failed: bundle CodeUnreadable',
    });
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
