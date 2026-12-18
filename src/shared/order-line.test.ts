// 注文明細の行の、カテゴリ、選択肢、選択肢の料金のセルの読み方（T3-5、#110。data-model.md §6）。
// 列を足す前の過去の行（セルが空、またはセル自体がない）は、カテゴリを ''、選択肢を {}、選択肢の料金を 0 として読む。
import { describe, expect, it } from 'vitest';
import { readOrderLineChoices } from './order-line';

describe('シナリオ: 選択肢の列が空の過去の注文明細は、選択肢なしとして読む', () => {
  it('選択肢の列が空の行は、選択肢は空の対応、選択肢の料金は 0、カテゴリは空として読まれる', () => {
    expect(readOrderLineChoices({ category: '', choices: '', choicesFee: '' })).toStrictEqual({
      category: '',
      choices: {},
      choicesFee: 0,
    });
  });

  it('列そのものがない（セルが undefined、null）過去の行も、同じに読む', () => {
    const expected = { category: '', choices: {}, choicesFee: 0 };
    expect(readOrderLineChoices({})).toStrictEqual(expected);
    expect(
      readOrderLineChoices({ category: undefined, choices: undefined, choicesFee: undefined }),
    ).toStrictEqual(expected);
    expect(readOrderLineChoices({ category: null, choices: null, choicesFee: null })).toStrictEqual(
      expected,
    );
  });

  it('空白だけのセルも、空として読む', () => {
    expect(readOrderLineChoices({ category: ' ', choices: ' 　', choicesFee: ' ' })).toStrictEqual({
      category: '',
      choices: {},
      choicesFee: 0,
    });
  });
});

describe('注文明細の選択肢のセルの読み方（data-model.md §6）', () => {
  it('選択肢の列は、選択肢の名前から候補への JSON の文字列として読む（項目の値の列と同じ書き方）', () => {
    expect(
      readOrderLineChoices({
        category: 'STANDARD',
        choices: '{"挽き方":"中挽き","袋":"袋あり"}',
        choicesFee: 80,
      }),
    ).toStrictEqual({
      category: 'STANDARD',
      choices: { 挽き方: '中挽き', 袋: '袋あり' },
      choicesFee: 80,
    });
  });

  it('何も変えなかった明細の {} は、空の対応として読む', () => {
    expect(
      readOrderLineChoices({ category: 'STANDARD', choices: '{}', choicesFee: 0 }),
    ).toStrictEqual({ category: 'STANDARD', choices: {}, choicesFee: 0 });
  });

  it.each([
    ['JSON として読めない', '{"挽き方":'],
    ['配列', '["中挽き"]'],
    ['文字', '"中挽き"'],
    ['数', '5'],
    ['null', 'null'],
    ['真偽', 'true'],
  ])('選択肢の列が %s ときは、空の対応として読む', (_n, text) => {
    expect(
      readOrderLineChoices({ category: '', choices: text, choicesFee: 0 }).choices,
    ).toStrictEqual({});
  });

  it('選択肢の料金は、数のセルも、数の表示の文字（"50"）も、数として読む', () => {
    expect(readOrderLineChoices({ choicesFee: 50 }).choicesFee).toBe(50);
    expect(readOrderLineChoices({ choicesFee: '50' }).choicesFee).toBe(50);
    expect(readOrderLineChoices({ choicesFee: 0 }).choicesFee).toBe(0);
  });

  it('カテゴリは、前後の空白を取り除く', () => {
    expect(readOrderLineChoices({ category: ' STANDARD　' }).category).toBe('STANDARD');
  });
});
