// 5万字のセルの本文を作る純粋関数のテスト（DESIGN.md §4 の 1c）。
import { describe, expect, it } from 'vitest';
import { asciiPool, makeAsciiText, makeMixedText } from '../src/text';

const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('makeAsciiText（1c の1行目と3行目）', () => {
  for (const n of [0, 1, 50000, 50001]) {
    it(`ちょうど ${n} 字で、英数字だけ`, () => {
      const t = makeAsciiText(n);
      expect(t.length).toBe(n);
      expect(/^[A-Za-z0-9]*$/.test(t)).toBe(true);
    });
  }
  it('負の数と整数でない数は RangeError', () => {
    expect(() => makeAsciiText(-1)).toThrow(RangeError);
    expect(() => makeAsciiText(1.5)).toThrow(RangeError);
  });
  it('先頭が = + - などの、シートが数式や数に読む文字で始まらない', () => {
    expect(/^[A-Za-z]/.test(makeAsciiText(50000))).toBe(true);
  });
  it('先頭の字の集まりは英字だけで、先頭以外は数字も含む（種の乱数に頼らず確かめる）', () => {
    expect(/^[A-Za-z]+$/.test(asciiPool(0))).toBe(true);
    expect(/^[A-Za-z0-9]+$/.test(asciiPool(1))).toBe(true);
    expect(/[0-9]/.test(asciiPool(1))).toBe(true);
  });
});

describe('makeMixedText（1c の2行目）', () => {
  it('UTF-16 の単位でちょうど 50,000 字で、日本語と絵文字を含む', () => {
    const t = makeMixedText(50000);
    expect(t.length).toBe(50000);
    expect(/[぀-ヿ一-鿿]/.test(t)).toBe(true);
    expect(/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(t)).toBe(true);
  });
  it('サロゲートペアがちょうど5万字目をまたぐ長さでも、ペアを割らず字数が合う', () => {
    // 5万字目が上位サロゲートになる本文を、長さ 49,990〜50,010 から必ず1つ以上含めて確かめる
    let straddled = 0;
    for (let n = 49990; n <= 50010; n++) {
      const t = makeMixedText(n);
      expect(t.length).toBe(n);
      expect(LONE.test(t)).toBe(false);
    }
    // 割らない処理が働く場面（長さの直前が絵文字の前半）を、作りの側で起こす
    for (let n = 49990; n <= 50010; n++) {
      const longer = makeMixedText(n + 1);
      if (/[\uD800-\uDBFF]/.test(longer[n - 1]!)) straddled++;
    }
    expect(straddled).toBeGreaterThanOrEqual(1);
  });
  it('同じ長さなら同じ本文（押し直しても比べられる）', () => {
    expect(makeMixedText(50000)).toBe(makeMixedText(50000));
  });
  it('0 字は空、負の数は RangeError', () => {
    expect(makeMixedText(0)).toBe('');
    expect(() => makeMixedText(-1)).toThrow(RangeError);
  });
});
