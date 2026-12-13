// push:test の補助の純粋関数（docs/to-be/spec/loader.md §2）。D22。
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  formatLoaderKbLine,
  makeTestClaspConfig,
  padLoaderJs,
  parsePadLoaderKb,
  // @ts-expect-error .mjs には型がない
} from '../scripts/test-push-plan.mjs';

describe('D22 parsePadLoaderKb', () => {
  it('D22 --pad-loader-kb がなければ null', () => {
    expect(parsePadLoaderKb([])).toBeNull();
    expect(parsePadLoaderKb(['--other=1'])).toBeNull();
  });

  it('D22 --pad-loader-kb=3000 は 3000', () => {
    expect(parsePadLoaderKb(['--pad-loader-kb=3000'])).toBe(3000);
    expect(parsePadLoaderKb(['--x', '--pad-loader-kb=3'])).toBe(3);
  });

  for (const bad of ['0', '-1', 'abc', '1.5', '', '1e3', ' 5']) {
    it(`D22 --pad-loader-kb=${JSON.stringify(bad)} は理由を含む例外`, () => {
      expect(() => parsePadLoaderKb([`--pad-loader-kb=${bad}`])).toThrow(/pad-loader-kb/);
    });
  }

  it('D22 値のない --pad-loader-kb は理由を含む例外', () => {
    expect(() => parsePadLoaderKb(['--pad-loader-kb'])).toThrow(/pad-loader-kb/);
  });

  it('D22 前の --pad-index-kb は、もう読まない（なければ null）', () => {
    expect(parsePadLoaderKb(['--pad-index-kb=1000'])).toBeNull();
  });
});

describe('D22 padLoaderJs', () => {
  const js = 'var ouca_ = { n: 1 };\nfunction doGet() { return ouca_.n; }\n';

  it('D22 足した後の字数が、ちょうど kb * 1024 字増える', () => {
    for (const kb of [1, 2, 10]) {
      expect(padLoaderJs(js, kb).length - js.length).toBe(kb * 1024);
    }
  });

  it('D22 元のコードが先頭にそのまま残り、足した部分は JavaScript のコメント1つ（ASCII）で、*/ は末尾の1か所だけ', () => {
    const out = padLoaderJs(js, 1) as string;
    expect(out.startsWith(js)).toBe(true);
    const added = out.slice(js.length);
    expect(added).toMatch(/^[\x20-\x7e\n]+$/);
    const start = added.indexOf('/*');
    expect(start).toBeGreaterThanOrEqual(0);
    expect(added.slice(0, start).trim()).toBe('');
    expect(added.endsWith('*/')).toBe(true);
    expect(added.indexOf('*/')).toBe(added.length - 2);
    expect(added.slice(start + 2, -2)).not.toContain('/*');
  });

  it('D22 足した後も、元のコードと同じように動く（構文の誤りがなく、結果が変わらない）', () => {
    const run = (source: string) => vm.runInNewContext(`${source}\ndoGet();`) as unknown;
    expect(run(padLoaderJs(js, 3))).toBe(run(js));
  });

  it('D22 元のコードが改行で終わっていなくても、コメントとして足せる', () => {
    const noNewline = 'var a_ = 1;';
    const out = padLoaderJs(noNewline, 1) as string;
    expect(out.length - noNewline.length).toBe(1024);
    expect(vm.runInNewContext(`${out}\na_;`)).toBe(1);
  });
});

describe('D22 makeTestClaspConfig', () => {
  it('D22 scriptId を持ち、rootDir は既定で dist/gas', () => {
    expect(makeTestClaspConfig('abc123')).toEqual({ scriptId: 'abc123', rootDir: 'dist/gas' });
  });

  it('D22 rootDir を渡せば、その場所（dist/gas-padded）を送り先にする', () => {
    expect(makeTestClaspConfig('abc123', 'dist/gas-padded')).toEqual({
      scriptId: 'abc123',
      rootDir: 'dist/gas-padded',
    });
  });
});

describe('D22 formatLoaderKbLine（V4 の判定の入力に使う、ローダーの大きさの1行）', () => {
  it('D22 バイト数 ÷ 1024 を、小数1桁にして loaderKb=<数> の形にする', () => {
    expect(formatLoaderKbLine(1024)).toBe('loaderKb=1.0');
    expect(formatLoaderKbLine(44544)).toBe('loaderKb=43.5');
    expect(formatLoaderKbLine(0)).toBe('loaderKb=0.0');
  });

  it('D22 小数1桁に丸める', () => {
    expect(formatLoaderKbLine(1126)).toBe('loaderKb=1.1'); // 1.0996
    expect(formatLoaderKbLine(1100)).toBe('loaderKb=1.1'); // 1.0742
    expect(formatLoaderKbLine(1075)).toBe('loaderKb=1.0'); // 1.0498
  });

  it('D22 1行で、改行を含まない', () => {
    expect(formatLoaderKbLine(123456)).not.toContain('\n');
  });

  for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '100', null, undefined]) {
    it(`D22 バイト数が ${String(bad)} なら、バイト数に触れた理由を含む例外`, () => {
      expect(() => formatLoaderKbLine(bad)).toThrow(/バイト数/);
    });
  }
});
