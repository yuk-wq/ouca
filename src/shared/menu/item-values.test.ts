// 豆の「項目の値」のセルの文字のパース（data-model.md §3、validation.md §2.7）。
import { describe, expect, it } from 'vitest';
import { parseItemValues } from './item-values';

describe('項目の値のセルのパース', () => {
  it.each(['', '   ', '　　', '\n'])('空のセル（%j）は {} と同じに読む', (text) => {
    expect(parseItemValues(text)).toEqual({ ok: true, values: {} });
  });

  it('項目の ID から値への JSON のオブジェクトは、そのまま読む', () => {
    expect(parseItemValues('{"i2r4t6y8u":4,"i4m6n8b1v":["ナッツ"],"i6k8j1h3g":true}')).toEqual({
      ok: true,
      values: { i2r4t6y8u: 4, i4m6n8b1v: ['ナッツ'], i6k8j1h3g: true },
    });
  });

  it('前後の空白（全角を含む）を取り除いてから読む', () => {
    expect(parseItemValues('　 {"a":1} 　')).toEqual({ ok: true, values: { a: 1 } });
  });

  it('型に合わない値（文字、真偽の文字列、数を含む配列）は、型を直さずにそのまま渡す', () => {
    const r = parseItemValues('{"a":"4","b":["ナッツ",1],"c":"true","d":null,"e":{"x":1}}');
    expect(r).toEqual({
      ok: true,
      values: { a: '4', b: ['ナッツ', 1], c: 'true', d: null, e: { x: 1 } },
    });
  });

  it.each(['{"a":1,', '{', 'abc', '{a:1}', '[4,3]', '"4"', '4', 'null', 'true', '[]'])(
    'JSON として読めない、または JSON のオブジェクトでない（%j）ときは、読めなかったと返す',
    (text) => {
      expect(parseItemValues(text)).toEqual({ ok: false });
    },
  );

  it('深い入れ子でも例外を出さない', () => {
    const deepArray = '['.repeat(100000) + ']'.repeat(100000);
    const deepObject = '{"a":'.repeat(100000) + '1' + '}'.repeat(100000);
    for (const text of [deepArray, deepObject]) {
      const r = parseItemValues(text);
      expect(typeof r.ok).toBe('boolean');
    }
  });

  it('キー __proto__ があっても、読んだ値のほかのオブジェクトを書き換えない', () => {
    const r = parseItemValues('{"__proto__":{"polluted":1},"a":1}');
    expect(r.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
