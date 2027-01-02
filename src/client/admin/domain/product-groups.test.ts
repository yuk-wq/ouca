// #62
import { describe, expect, it } from 'vitest';
import type { CategoryRow, ProductRow } from '../../../shared/types';
import { groupProducts } from './product-groups';

const category = (name: string, price100g: number): CategoryRow => ({
  id: name,
  name,
  price100g,
  decaf: false,
  icon: '',
  description: '',
  revision: 1,
});
const product = (name: string, categoryName: string, visible = true): ProductRow => ({
  id: name,
  name,
  category: categoryName,
  visible,
  soldOut: false,
  isNew: false,
  icon: '',
  description: '',
  price100g: null,
  values: {},
  revision: 1,
});

describe('豆の一覧の並び', () => {
  it('シナリオ: 豆の一覧に、すべての豆が2つの区分に分かれて出る: 区分の中は価格カテゴリの価格、カテゴリタブの行、豆タブの行の順', () => {
    const categories = [category('B', 600), category('A', 600), category('C', 500)];
    const products = [
      product('a1', 'A'),
      product('b1', 'B'),
      product('c1', 'C'),
      product('b2', 'B'),
      product('c2', 'C', false),
      product('不明', 'なくなったカテゴリ'),
    ];
    const g = groupProducts(products, categories);
    expect(g.shown.map((p) => p.id)).toEqual(['c1', 'b1', 'b2', 'a1', '不明']);
    expect(g.hidden.map((p) => p.id)).toEqual(['c2']);
  });
});
