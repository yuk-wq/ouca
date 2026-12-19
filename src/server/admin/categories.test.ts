// T4-10（#161）。カテゴリの保存の純粋関数（行の配列を渡す）。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import { eightBeans } from '../../../test/helpers/publish-book';
import { patch } from '../../../test/helpers/menu-fixtures';
import { rowsUsingCategory } from './categories';

describe('rowsUsingCategory: そのカテゴリの名前を使う豆の行', () => {
  it('名前が同じ豆のシートの行の番号を、行の順に返す。取扱終了や非表示の豆も含む。使う豆がなければ空', () => {
    const s = eightBeans();
    patch(s.products, 3, { category: 'SPECIAL' });
    patch(s.products, 5, { category: 'SPECIAL', discontinued: true, visible: false });
    expect(rowsUsingCategory(s.products, 'SPECIAL')).toEqual([3, 5]);
    expect(rowsUsingCategory(s.products, 'LIMITED')).toEqual([]);
  });

  it('名前の前後の空白（全角を含む）は無視して照らし、名前の一部が合うだけの豆は含めない', () => {
    const s = eightBeans();
    patch(s.products, 2, { category: ' STANDARD　' });
    patch(s.products, 3, { category: 'STANDARD2' });
    expect(rowsUsingCategory(s.products, 'STANDARD')).toEqual([2, 4, 5, 6, 7, 8, 9]);
  });
});
