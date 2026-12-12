// 検証用の本文を作る純粋関数のテスト（DESIGN.md §2、§3）。
import { beforeAll, describe, expect, it } from 'vitest';
import { CACHE_CHUNK_CHARS, CODE_CELL_CHARS, splitText } from '../../../src/loader/codec';
import { makeBoundaryText, makeEmojiText, makeText, makeThreeByteText } from '../src/text';

const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const wellFormed = (s: string): boolean => !LONE.test(s);
const bytes = (s: string): number => Buffer.byteLength(s, 'utf8');

describe('makeText', () => {
  for (const n of [0, 1, 2, 3, 99, 10001]) {
    it(`ちょうど ${n} 字で、ペアを割らない`, () => {
      const t = makeText('s', n);
      expect(t.length).toBe(n);
      expect(wellFormed(t)).toBe(true);
    });
  }
  it('同じ種と字数なら同じ。種が違えば違う', () => {
    expect(makeText('a', 5000)).toBe(makeText('a', 5000));
    expect(makeText('a', 5000)).not.toBe(makeText('b', 5000));
  });
  it('ASCII、3バイトの字、絵文字を含む', () => {
    const t = makeText('mix', 10000);
    expect(/[\x20-\x7e]/.test(t)).toBe(true);
    expect(/[ࠀ-￿]/.test(t.replace(/[\uD800-\uDFFF]/g, ''))).toBe(true);
    expect(/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(t)).toBe(true);
  });
  it('JavaScript の文字列に埋められるよう、引用符、バックスラッシュ、スラッシュ、改行を含まない', () => {
    expect(makeText('q', 20000)).not.toMatch(/["\\/\n\r]/);
  });
});

describe('makeBoundaryText', () => {
  const total = CODE_CELL_CHARS * 10 + 123;
  let text = '';
  let parts: string[] = [];
  beforeAll(() => {
    text = makeBoundaryText('b', total);
    parts = splitText(text, CODE_CELL_CHARS);
  });

  it('ちょうど指定の字数で、ペアを割らず、同じ種なら同じ', () => {
    expect(text.length).toBe(total);
    expect(wellFormed(text)).toBe(true);
    expect(makeBoundaryText('b', total)).toBe(text);
  });
  for (const head of ['=', '+', '-', '0012', 'TRUE', '2026-01-01', '1e5']) {
    it(`先頭が ${head} で始まる断片がある`, () => {
      expect(parts.some((p) => p.startsWith(head))).toBe(true);
    });
  }
  it('元の文字列に、断片の字数の倍数の位置の直前が上位サロゲート、直後が下位サロゲートである所がある', () => {
    let found = 0;
    for (let pos = CODE_CELL_CHARS; pos < text.length; pos += CODE_CELL_CHARS) {
      if (/[\uD800-\uDBFF]/.test(text[pos - 1]!) && /[\uDC00-\uDFFF]/.test(text[pos]!)) found++;
    }
    expect(found).toBeGreaterThanOrEqual(1);
  });
  it('splitText の結果の各断片はペアを割らず、つなぐと元に戻る', () => {
    for (const p of parts) expect(wellFormed(p)).toBe(true);
    expect(parts.join('')).toBe(text);
  });
  it('短すぎる字数は RangeError', () => {
    expect(() => makeBoundaryText('b', CODE_CELL_CHARS)).toThrow(RangeError);
  });
});

describe('キャッシュの検証用の値', () => {
  it('すべて3バイトの字: 字数と UTF-8 のバイト数', () => {
    const t = makeThreeByteText(CACHE_CHUNK_CHARS);
    expect(t.length).toBe(CACHE_CHUNK_CHARS);
    expect(bytes(t)).toBe(CACHE_CHUNK_CHARS * 3);
  });
  it('すべて絵文字: 字数と UTF-8 のバイト数', () => {
    const t = makeEmojiText(CACHE_CHUNK_CHARS);
    expect(t.length).toBe(CACHE_CHUNK_CHARS);
    expect(bytes(t)).toBe(CACHE_CHUNK_CHARS * 2);
    expect(wellFormed(t)).toBe(true);
  });
  it('絵文字の字数が奇数なら例外', () => {
    expect(() => makeEmojiText(3)).toThrow(RangeError);
  });
});
