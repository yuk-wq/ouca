// T4-6（#31）。人ごとの表の平均の列の項目名の並べ方（設計書 §5.2）。純粋関数。
import { describe, expect, it } from 'vitest';
import { scaleItemNames } from './scale-items';

const person = (averages: Record<string, number>) => ({ scaleAverages: averages });

describe('人ごとの表の平均の列の項目名', () => {
  it('今の段階評価の項目を項目タブの順に並べ、その後に、期間中の注文明細にあって今の項目にない項目名を名前の順に足す', () => {
    const names = scaleItemNames(
      ['酸味', '焙煎度'],
      [person({ 焙煎度: 4, 旧い項目B: 3 }), person({ 旧い項目A: 2, 酸味: 5 })],
    );
    expect(names).toEqual(['酸味', '焙煎度', '旧い項目A', '旧い項目B']);
  });

  it('期間中の注文に使われていない今の項目も、列に残す（名前を変えた直後の平均が消えず、新しい項目の列もある）', () => {
    expect(scaleItemNames(['焙煎度', '酸味'], [person({ 焙煎度: 4 })])).toEqual(['焙煎度', '酸味']);
  });

  it('注文が0件でも、今の項目の列は残る', () => {
    expect(scaleItemNames(['焙煎度', '酸味'], [])).toEqual(['焙煎度', '酸味']);
  });

  it('今の項目が0件なら、期間中の項目名だけを名前の順に並べる', () => {
    expect(scaleItemNames([], [person({ いろ: 1 }), person({ あじ: 2 })])).toEqual([
      'あじ',
      'いろ',
    ]);
  });

  it('同じ項目名は、何人にあっても1列で、今の項目と同じ名前を二度足さない', () => {
    const names = scaleItemNames(
      ['焙煎度'],
      [person({ 焙煎度: 4, 旧い: 1 }), person({ 焙煎度: 2, 旧い: 5 })],
    );
    expect(names).toEqual(['焙煎度', '旧い']);
  });

  it('名前を変えた項目は、新しい名前が今の項目の位置に、古い名前が末尾側に並び、どちらも消えない', () => {
    // 焙煎度 を ロースト に変えた。期間の中に、変える前の注文（焙煎度）と後の注文（ロースト）がある
    const names = scaleItemNames(
      ['ロースト', '酸味'],
      [person({ 焙煎度: 4 }), person({ ロースト: 3 })],
    );
    expect(names).toEqual(['ロースト', '酸味', '焙煎度']);
  });
});
