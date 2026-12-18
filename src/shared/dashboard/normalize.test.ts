import { describe, expect, it } from 'vitest';
import { normalizeName } from './normalize';

const same = (a: string, b: string) => expect(normalizeName(a)).toBe(normalizeName(b));
const differ = (a: string, b: string) => expect(normalizeName(a)).not.toBe(normalizeName(b));

describe('名前の正規化', () => {
  it('シナリオ: 全角と半角の違いは同じ名前になる', () => {
    same('ＯＫＡＭＯＴＯ', 'OKAMOTO');
  });

  it('シナリオ: カタカナとひらがなの違いは同じ名前になる', () => {
    same('オカモト', 'おかもと');
  });

  it('シナリオ: 空白と敬称を除くと同じ名前は、同じ人の候補になる（正規化の結果が同じ）', () => {
    same('岡本', '岡本 さん');
  });

  it('シナリオ: 全角の空白を除くと同じ名前は、同じ人の候補になる（正規化の結果が同じ）', () => {
    same('岡本　太郎', '岡本太郎');
  });

  describe('validation.md §8 の例の表', () => {
    it.each([
      ['岡本', '岡本 さん'],
      ['岡本　太郎', '岡本太郎'],
      ['ＯＫＡＭＯＴＯ', 'OKAMOTO'],
      ['オカモト', 'おかもと'],
      ['ｵｶﾓﾄ', 'おかもと'],
      ['岡本様', '岡本'],
      ['岡本さま', '岡本'],
      ['岡本ちゃん', '岡本'],
      ['岡本くん', '岡本'],
      ['サトウサン', 'さとう'],
      ['さん', 'さん'],
      ['様', '様'],
      ['', ''],
    ])('同じ名前になる: %s と %s', (a, b) => same(a, b));

    it.each([
      ['岡本', '岡村'],
      ['岡本', 'さとう'],
      ['さとう', '佐藤'],
      ['岡本太郎', '岡本'],
      ['岡本さんさん', '岡本さん'],
    ])('違う名前になる: %s と %s', (a, b) => differ(a, b));

    it('敬称だけの名前は、敬称を取り除いて空にしない', () => {
      expect(normalizeName('さん')).toBe('さん');
      expect(normalizeName('様')).toBe('様');
      expect(normalizeName('')).toBe('');
    });

    it('英字は小文字、半角カナは全角カナを経てひらがなにする', () => {
      expect(normalizeName('OKAMOTO')).toBe('okamoto');
      expect(normalizeName('ｵｶﾓﾄ')).toBe('おかもと');
    });

    it('敬称は1回だけ取り除く', () => {
      expect(normalizeName('岡本さんさん')).toBe('岡本さん');
    });

    it('長音符はそのまま残る', () => {
      expect(normalizeName('コーヒー')).toBe('こーひー');
    });
  });
});
