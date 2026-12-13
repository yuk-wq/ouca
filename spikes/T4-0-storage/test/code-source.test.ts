// 検証用バンドルの本文（DESIGN.md §2、§3）のテスト。
import { describe, expect, it } from 'vitest';
import { encodeSlot, splitText, CODE_CELL_CHARS } from '../../../src/loader/codec';
import { makeVerifyBundle, type VerifySize } from '../src/bundle';
import { padCodeSource } from '../src/text';

const SOURCE =
  "'use strict';\nglobalThis.__t40count = (globalThis.__t40count || 0) + 1;\nvar mod = { api: function () { return 1; }, name: 'x' };\nreturn mod;\n";
const count = (): number => (globalThis as unknown as { __t40count?: number }).__t40count ?? 0;
const reset = (): void => {
  (globalThis as unknown as { __t40count?: number }).__t40count = 0;
};
const wellFormed = (s: string): boolean =>
  !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

describe('padCodeSource', () => {
  const min = SOURCE.length + "'use strict';\n".length;
  for (const extra of [0, 1, 5, 29, 30, 40, 500, SOURCE.length - 1, SOURCE.length, 10000, 512000]) {
    it(`最小より ${extra} 字大きく、ちょうどの字数になる`, () => {
      const out = padCodeSource(SOURCE, min + extra);
      expect(out.length).toBe(min + extra);
      expect(wellFormed(out)).toBe(true);
    });
  }
  it("先頭は 'use strict';、最後は元の Code そのもの", () => {
    const out = padCodeSource(SOURCE, 20000);
    expect(out.startsWith("'use strict';\n")).toBe(true);
    expect(out.endsWith(SOURCE)).toBe(true);
  });
  it('評価すると、元のモジュールと同じ欄を持つオブジェクトが返る', () => {
    const out = padCodeSource(SOURCE, 20000);
    const got = new Function(out)() as Record<string, unknown>;
    const orig = new Function(SOURCE)() as Record<string, unknown>;
    expect(Object.keys(got)).toEqual(Object.keys(orig));
    expect(got.name).toBe('x');
  });
  it('包んだ本文が、評価のたびに最上位の処理を動かす（数は包んだ数 + 1）', () => {
    const out = padCodeSource(SOURCE, 20000);
    const wrapped = out.split('(function () {').length - 1;
    expect(wrapped).toBeGreaterThan(10);
    reset();
    new Function(out)();
    expect(count()).toBe(wrapped + 1);
  });
  it('端数は、日本語と絵文字の文字列を返す小さな関数の宣言で埋める。コメントで埋めない', () => {
    const out = padCodeSource(SOURCE, 20000 + 77);
    expect(out).not.toMatch(/\/\/|\/\*/);
    expect(out).toMatch(/function \w+\(\) \{ return "/);
    expect(/[぀-鿿]/.test(out)).toBe(true);
    expect(/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(out)).toBe(true);
  });
  it('同じ入力なら同じ', () => {
    expect(padCodeSource(SOURCE, 5000)).toBe(padCodeSource(SOURCE, 5000));
  });
  it('最小より小さい字数は、元の本文に触れた理由を含む例外', () => {
    expect(() => padCodeSource(SOURCE, min - 1)).toThrow(/元の本文/);
  });
  it('最後が return <名前>; でない本文は例外', () => {
    expect(() => padCodeSource("'use strict';\nvar a = 1;\n", 5000)).toThrow(/return/);
  });
});

describe.each(['expected', 'large'] as VerifySize[])(
  'makeVerifyBundle（%s）を encodeSlot にかけた列',
  (size) => {
    const bundle = makeVerifyBundle(size, SOURCE);
    const cells = encodeSlot(bundle, 'id-1');
    // 見出しのセルの次から、ファイルの順に cells 個ずつ並ぶ
    const rowsOf = (name: string): string[] => {
      let at = 1;
      for (const f of bundle.files) {
        const n = splitText(f.source, CODE_CELL_CHARS).length;
        if (f.name === name) return cells.slice(at, at + n);
        at += n;
      }
      return [];
    };
    it('admin の断片の先頭の値に、=、+、-、0012、TRUE、2026-01-01、1e5 が入る', () => {
      const heads = rowsOf('admin');
      for (const h of ['=', '+', '-', '0012', 'TRUE', '2026-01-01', '1e5']) {
        expect(heads.some((c) => c.startsWith('|' + h))).toBe(true);
      }
    });
    it('admin に、断片の字数の倍数の位置をまたぐサロゲートペアが入る', () => {
      const admin = bundle.files.find((f) => f.name === 'admin')!.source;
      let found = 0;
      for (let pos = CODE_CELL_CHARS; pos < admin.length; pos += CODE_CELL_CHARS) {
        if (/[\uD800-\uDBFF]/.test(admin[pos - 1]!) && /[\uDC00-\uDFFF]/.test(admin[pos]!)) found++;
      }
      expect(found).toBeGreaterThanOrEqual(1);
    });
    it('すべてのセルの字数が、|を含めて 45,001 以下', () => {
      for (const c of cells.slice(1)) expect(c.length).toBeLessThanOrEqual(CODE_CELL_CHARS + 1);
    });
  },
);
