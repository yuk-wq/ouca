// #34 豆カードの並びとカテゴリの見出しのテスト
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalog } from '../../shared/types';
import { productSections, type ProductSection } from './product-list';

const mock = (): Catalog =>
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../mock/catalog.json'), 'utf8'),
  ) as Catalog;

const shape = (sections: ProductSection[]) =>
  sections.map((s) => [s.category?.name ?? null, s.products.map((p) => p.id)]);

describe('productSections', () => {
  const catalog = mock();
  const [a, b] = catalog.products;
  const special = { ...b!, category: 'SPECIAL' };
  const unknown = { ...a!, id: 'zz', category: '消えた' };

  it('おすすめ順は、カテゴリの順に分け、中はおすすめ順。豆のないカテゴリは出さない', () => {
    const sections = productSections(catalog, [special, a!], {
      key: 'recommended',
      dir: 'asc',
    });
    expect(shape(sections)).toEqual([
      ['STANDARD', [a!.id]],
      ['SPECIAL', [b!.id]],
    ]);
  });

  it('シナリオ: 並べ替えを選ぶと、豆の順が変わる: 浅煎りからは、見出しのない1つの並び', () => {
    const sections = productSections(catalog, [b!, a!], { key: 'item:焙煎度', dir: 'asc' });
    expect(shape(sections)).toEqual([[null, [a!.id, b!.id]]]);
  });

  it('メニューの categories にないカテゴリの豆は、最後にまとめる', () => {
    const sections = productSections(catalog, [unknown, a!], { key: 'recommended', dir: 'asc' });
    expect(shape(sections)).toEqual([
      ['STANDARD', [a!.id]],
      [null, ['zz']],
    ]);
  });

  it.each(['recommended', 'price'] as const)('豆が0件なら空の配列（%s）', (key) => {
    expect(productSections(catalog, [], { key, dir: 'asc' })).toEqual([]);
  });
});
