// #63
import { describe, expect, it } from 'vitest';
import { moduleData } from '../../../../mock/admin/examples';
import type { ProductRow } from '../../../shared/types';
import {
  amountErrors,
  categoryErrors,
  choiceErrors,
  deliveryErrors,
  emailErrors,
  fieldErrors,
  itemErrors,
  numberCell,
  optionErrors,
  productErrors,
} from './form-errors';

const { products, items, categories, optionColumns } = moduleData.listProducts;
const product: ProductRow = products[0]!;
const list = { products, items, categories, optionColumns };
const amounts = {
  minGrams: '100',
  maxGramsPerItem: '300',
  stepGrams: '50',
  maxTypes: '3',
  maxTotalGrams: '450',
  gramsPerCup: '15',
};
const delivery = { id: 'd', name: '郵送', fee: 300, freeShippingFrom: null, enabled: true };

describe('入力欄の誤り', () => {
  it.each([
    ['', null],
    [' １２０ ', 120],
    ['1,200', 1200],
    ['-5', -5],
    ['1.5', 1.5],
    ['abc', 'abc'],
  ])('数の欄の「%s」を読む', (text, expected) => {
    expect(numberCell(text)).toBe(expected);
  });

  it('シナリオ: 段階評価の項目の値が範囲外なら知らせる', () => {
    const scale = [{ ...items[0]!, levels: 5 }];
    const errors = (value: number) =>
      productErrors(
        { ...product, values: { [scale[0]!.id]: value } },
        { ...list, items: scale },
      );
    expect(errors(5)).toEqual({});
    expect(errors(6)).toEqual({ [`item:${scale[0]!.id}`]: '焙煎度が1〜5の整数ではありません' });
  });

  it('非表示の豆は、段階評価の項目の値が空でもよい', () => {
    const empty = { ...product, values: {} };
    expect(productErrors({ ...empty, visible: false }, list)).toEqual({});
    expect(productErrors({ ...empty, visible: true }, list)).toEqual({
      [`item:${items[0]!.id}`]: '焙煎度が空です',
    });
  });

  it('名前の重複は、保存する行だけに短い文で出す', () => {
    const copy = { ...product, id: 'b3n8x1c5d' };
    expect(productErrors({ ...copy, id: '' }, list)).toEqual({ 名前: '登録済みの名前' });
    expect(productErrors(product, list)).toEqual({});
    const category = { ...categories[0]!, id: '', price100g: -500 };
    expect(categoryErrors(category, categories)).toEqual({
      名前: '登録済みの名前',
      '100g価格': '0以上の整数',
    });
  });

  it('シナリオ: 値の矛盾は、保存の前に知らせる', () => {
    expect(amountErrors({ ...amounts, minGrams: '350' })).toEqual({ minGrams: '上限（300g）以下' });
    expect(amountErrors({ ...amounts, minGrams: '300' })).toEqual({});
    expect(amountErrors({ ...amounts, stepGrams: '', maxTypes: '0' })).toEqual({
      stepGrams: '1以上の整数',
      maxTypes: '1以上の整数',
    });
    expect(amountErrors({ ...amounts, maxTotalGrams: '99' })).toEqual({
      maxTotalGrams: '『1種類の最小』より小さいです',
    });
  });

  it('送料無料条件は、空なら条件なしで、負の数は誤り', () => {
    const row = { ...delivery, description: '', revision: 1 };
    expect(deliveryErrors(row, [row])).toEqual({});
    expect(deliveryErrors({ ...row, fee: null, freeShippingFrom: -1 }, [row])).toEqual({
      料金: '送料が空です',
      送料無料になる豆代: '0以上の整数',
    });
  });

  it('項目は、段階評価のときだけ両端の名前を求める', () => {
    const base = { id: '', name: '苦味', kind: '段階評価' as const, levels: 5 };
    expect(itemErrors({ ...base, endLow: '', endHigh: ' ' }, items)).toEqual({
      小さい側の名前: '最小側の名前が空です',
      大きい側の名前: '最大側の名前が空です',
    });
    expect(
      itemErrors({ ...base, kind: '有無', levels: null, endLow: '', endHigh: '' }, items),
    ).toEqual({});
    expect(
      itemErrors({ ...base, name: 'タグ', kind: '', endLow: '', endHigh: '' }, items),
    ).toEqual({ 項目名: '登録済みの名前', 種類: '種類が空です' });
  });

  it('候補の重複と空は、その候補の行に出す', () => {
    expect(optionErrors('タグ', ['ベリー', 'ナッツ', ' ナッツ', ''])).toEqual({
      2: '候補『ナッツ』が重複',
      3: '候補の名前が空です',
    });
  });

  it('注文時の選択肢は、名前の重複、候補の重複、料金を見る', () => {
    const value = (name: string, fee: string) => ({ id: null, value: name, fee, enabled: true });
    const values = [value('豆のまま', '0'), value('豆のまま', '-1')];
    expect(choiceErrors({ name: '挽き方', values }, ['挽き方'])).toEqual({
      name: '登録済みの名前',
      '1:value': '候補『豆のまま』が重複',
      '1:fee': '0以上の整数',
    });
    expect(choiceErrors({ name: '', values: [value('', '')] }, [])).toEqual({
      name: '選択肢の名前が空です',
      '0:value': '候補の名前が空です',
      '0:fee': '0以上の整数',
    });
  });

  it('通知メールの送り先は、空と、カンマ区切りの複数の宛先を通す', () => {
    const text = '形式エラー（例: name@example.com、複数はカンマ区切り）';
    expect(emailErrors('a@')).toEqual({ notifyEmail: text });
    expect(emailErrors('a@example.com, b@')).toEqual({ notifyEmail: text });
    for (const ok of ['', '　', 'a@example.com', 'a@example.com, b@example.com']) {
      expect(emailErrors(ok), ok).toEqual({});
    }
  });

  it('サーバーの誤りのうち、画面にない欄のものは分けて返す', () => {
    const base = { tab: '豆' as const, places: [{ row: 2, rowId: 'a' }], message: '', target: '' };
    const known = { ...base, column: '名前', content: '名前『ケニア』が、ほかの豆と重なっています' };
    const unknown = { ...base, column: 'ID', content: 'ID が重なっています' };
    expect(fieldErrors([known, unknown], ['名前'])).toEqual({
      fields: { 名前: '登録済みの名前' },
      rest: [unknown],
    });
  });
});
