// #34 選んだ豆の状態を変える処理のテスト
import { describe, expect, it } from 'vitest';
import type { CatalogOrderChoice } from '../../shared/types';
import { gramsById, removeProduct, setChoice, setGrams, type Selection } from './selection';

const choices: CatalogOrderChoice[] = [
  {
    name: '挽き方',
    values: [
      { id: 'o00000001', value: '豆のまま', fee: 0 },
      { id: 'o00000002', value: '中挽き', fee: 50 },
    ],
  },
  { name: '袋', values: [{ id: 'o00000003', value: '紙', fee: 0 }] },
];

describe('setGrams', () => {
  it('シナリオ: 選んだ豆に、注文時の選択肢が初期値つきで出る: 新しく選ぶと、すべての選択肢に先頭の候補が入る', () => {
    expect(setGrams({}, 'a', 100, choices)).toEqual({
      a: { grams: 100, choices: { 挽き方: '豆のまま', 袋: '紙' } },
    });
  });

  it('選択済みなら量だけを変え、選んだ候補と豆の順は残る', () => {
    const before: Selection = {
      a: { grams: 100, choices: { 挽き方: '中挽き' } },
      b: { grams: 100, choices: {} },
    };
    const after = setGrams(before, 'a', 200, choices);
    expect(after.a).toEqual({ grams: 200, choices: { 挽き方: '中挽き' } });
    expect(Object.keys(after)).toEqual(['a', 'b']);
    expect(before.a?.grams).toBe(100);
  });
});

describe('removeProduct と setChoice', () => {
  const before: Selection = {
    a: { grams: 100, choices: { 挽き方: '豆のまま' } },
    b: { grams: 150, choices: {} },
  };

  it('豆を外す。元の値は変えない', () => {
    expect(removeProduct(before, 'a')).toEqual({ b: { grams: 150, choices: {} } });
    expect(Object.keys(before)).toEqual(['a', 'b']);
  });

  it('候補を変える。元の値は変えない', () => {
    const after = setChoice(before, 'a', '挽き方', '中挽き');
    expect(after.a?.choices).toEqual({ 挽き方: '中挽き' });
    expect(before.a?.choices).toEqual({ 挽き方: '豆のまま' });
  });

  it('選んでいない豆の候補は変えない', () => {
    expect(setChoice(before, 'z', '挽き方', '中挽き')).toEqual(before);
  });

  it('gramsById は豆の ID から量にする', () => {
    expect(gramsById(before)).toEqual({ a: 100, b: 150 });
  });
});
