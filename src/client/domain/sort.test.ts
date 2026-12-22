// #17 並べ替えのテスト
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalog, CatalogProduct, ItemValue } from '../../shared/types';
import { defaultSort, sortProducts } from './sort';

const root = resolve(import.meta.dirname, '../../..');
const readMock = (rel: string): Catalog =>
  JSON.parse(readFileSync(resolve(root, rel), 'utf8')) as Catalog;

function makeProduct(
  id: string,
  values: Record<string, ItemValue>,
  overrides: Partial<CatalogProduct> = {},
): CatalogProduct {
  return {
    id,
    category: 'STANDARD',
    name: `豆-${id}`,
    icon: null,
    emoji: '',
    isNew: false,
    soldOut: false,
    tags: '',
    description: '',
    price100g: 500,
    values,
    ...overrides,
  };
}

const ids = (products: readonly CatalogProduct[]) => products.map((p) => p.id);

describe('defaultSort', () => {
  it('シナリオ: 並べ替えの初期は、先頭の候補になる', () => {
    const catalog = readMock('mock/catalog.json');
    expect(defaultSort(catalog)).toEqual({ label: 'おすすめ順', key: 'recommended', dir: 'asc' });

    const custom = {
      sorts: [
        { label: '浅煎りから', key: 'item:焙煎度' as const, dir: 'asc' as const },
        { label: 'おすすめ順', key: 'recommended' as const, dir: 'asc' as const },
      ],
    };
    expect(defaultSort(custom)).toEqual({ label: '浅煎りから', key: 'item:焙煎度', dir: 'asc' });

    // sorts が空のときはおすすめ順を返す
    expect(defaultSort({ sorts: [] })).toEqual({
      label: 'おすすめ順',
      key: 'recommended',
      dir: 'asc',
    });
  });
});

describe('sortProducts', () => {
  it('シナリオ: 段階評価の項目で、小さい順と大きい順に並べる', () => {
    const products = [
      makeProduct('r3', { 焙煎度: 3 }),
      makeProduct('r1', { 焙煎度: 1 }),
      makeProduct('r2', { 焙煎度: 2 }),
    ];
    expect(ids(sortProducts(products, { key: 'item:焙煎度', dir: 'asc' }))).toEqual([
      'r1',
      'r2',
      'r3',
    ]);
    expect(ids(sortProducts(products, { key: 'item:焙煎度', dir: 'desc' }))).toEqual([
      'r3',
      'r2',
      'r1',
    ]);

    // 10段階（最小 1 と最大 10）でも数値で比較する（文字列順にならない）
    const p10 = [
      makeProduct('v10', { 焙煎度: 10 }),
      makeProduct('v2', { 焙煎度: 2 }),
      makeProduct('v1', { 焙煎度: 1 }),
    ];
    expect(ids(sortProducts(p10, { key: 'item:焙煎度', dir: 'asc' }))).toEqual(['v1', 'v2', 'v10']);
    expect(ids(sortProducts(p10, { key: 'item:焙煎度', dir: 'desc' }))).toEqual([
      'v10',
      'v2',
      'v1',
    ]);
  });

  it('シナリオ: 価格の小さい順で並べ替える', () => {
    const products = [
      makeProduct('p650', {}, { price100g: 650 }),
      makeProduct('p500', {}, { price100g: 500 }),
      makeProduct('p600', {}, { price100g: 600 }),
    ];
    expect(ids(sortProducts(products, { key: 'price', dir: 'asc' }))).toEqual([
      'p500',
      'p600',
      'p650',
    ]);
    expect(ids(sortProducts(products, { key: 'price', dir: 'desc' }))).toEqual([
      'p650',
      'p600',
      'p500',
    ]);
  });

  it('シナリオ: 新着の大きい順で並べ替えると、NEW の豆が先になる', () => {
    const products = [
      makeProduct('A', {}, { isNew: false }),
      makeProduct('B', {}, { isNew: true }),
      makeProduct('C', {}, { isNew: false }),
    ];
    expect(ids(sortProducts(products, { key: 'new', dir: 'desc' }))).toEqual(['B', 'A', 'C']);
    expect(ids(sortProducts(products, { key: 'new', dir: 'asc' }))).toEqual(['A', 'C', 'B']);
  });

  it('シナリオ: 並びが同じ豆は、おすすめ順で並ぶ', () => {
    const products = [
      makeProduct('C', { 焙煎度: 4 }),
      makeProduct('A', { 焙煎度: 4 }),
      makeProduct('B', { 焙煎度: 4 }),
    ];
    expect(ids(sortProducts(products, { key: 'item:焙煎度', dir: 'asc' }))).toEqual([
      'C',
      'A',
      'B',
    ]);
    expect(ids(sortProducts(products, { key: 'item:焙煎度', dir: 'desc' }))).toEqual([
      'C',
      'A',
      'B',
    ]);
  });

  it('シナリオ: 値が空の豆は、並べ替えの向きによらず最後に並ぶ', () => {
    const products = [
      makeProduct('empty', { 焙煎度: null }),
      makeProduct('r3', { 焙煎度: 3 }),
      makeProduct('r1', { 焙煎度: 1 }),
    ];
    expect(ids(sortProducts(products, { key: 'item:焙煎度', dir: 'asc' }))).toEqual([
      'r1',
      'r3',
      'empty',
    ]);
    expect(ids(sortProducts(products, { key: 'item:焙煎度', dir: 'desc' }))).toEqual([
      'r3',
      'r1',
      'empty',
    ]);

    // 空が複数あるとき、空どうしはおすすめ順を保つ
    const twoEmpty = [
      makeProduct('e1', { 焙煎度: null }),
      makeProduct('r2', { 焙煎度: 2 }),
      makeProduct('e2', { 焙煎度: null }),
    ];
    expect(ids(sortProducts(twoEmpty, { key: 'item:焙煎度', dir: 'asc' }))).toEqual([
      'r2',
      'e1',
      'e2',
    ]);
  });

  it('シナリオ: 売り切れの豆は、並べ替えで後ろに回らない', () => {
    const products = [
      makeProduct('r2', { 焙煎度: 2 }),
      makeProduct('r1-soldout', { 焙煎度: 1 }, { soldOut: true }),
      makeProduct('r3', { 焙煎度: 3 }),
    ];
    expect(ids(sortProducts(products, { key: 'item:焙煎度', dir: 'asc' }))).toEqual([
      'r1-soldout',
      'r2',
      'r3',
    ]);
    expect(ids(sortProducts(products, { key: 'recommended', dir: 'asc' }))).toEqual([
      'r2',
      'r1-soldout',
      'r3',
    ]);
  });

  it('0件のとき、おすすめ順の向きが desc のとき、元の配列を変更しないこと', () => {
    expect(sortProducts([], { key: 'price', dir: 'asc' })).toEqual([]);
    const products = [
      makeProduct('A', {}, { price100g: 600 }),
      makeProduct('B', {}, { price100g: 500 }),
    ];
    const sorted = sortProducts(products, { key: 'recommended', dir: 'desc' });
    expect(ids(sorted)).toEqual(['A', 'B']);
    expect(sorted).not.toBe(products);
    sortProducts(products, { key: 'price', dir: 'asc' });
    expect(ids(products)).toEqual(['A', 'B']);
  });
});
