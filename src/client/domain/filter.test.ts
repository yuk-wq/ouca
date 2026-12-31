// #17 絞り込みの判定のテスト
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalog, CatalogProduct, ItemValue } from '../../shared/types';
import { filterKey, filterProducts } from './filter';

const root = resolve(import.meta.dirname, '../../..');
const readMock = (rel: string): Catalog =>
  JSON.parse(readFileSync(resolve(root, rel), 'utf8')) as Catalog;

const baseCatalog = (): Catalog => readMock('mock/catalog.json');
const itemKindsCatalog = (): Catalog => readMock('mock/variants/item-kinds.json');
const scaleLevelsCatalog = (): Catalog => readMock('mock/variants/scale-levels.json');
const emptyCatalog = (): Catalog => readMock('mock/variants/empty.json');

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
    isNew: false,
    soldOut: false,
    description: '',
    price100g: 500,
    values,
    ...overrides,
  };
}

const ids = (products: readonly CatalogProduct[]) => products.map((p) => p.id);

describe('filterKey', () => {
  it('絞り込みの対象ごとに一意なキーを返す', () => {
    expect(filterKey({ type: 'category' })).toBe('category');
    expect(filterKey({ type: 'decaf' })).toBe('decaf');
    expect(filterKey({ type: 'favorite' })).toBe('favorite');
    expect(filterKey({ type: 'item', item: '焙煎度' })).toBe('item:焙煎度');
    expect(filterKey({ type: 'group', group: '味のバランス' })).toBe('group:味のバランス');
  });
});

describe('filterProducts: 基本の絞り込み', () => {
  it('シナリオ: 絞り込みを選んでいないとき、すべての豆が出る', () => {
    const catalog = baseCatalog();
    const expectedIds = ids(catalog.products);
    expect(expectedIds).toHaveLength(8);
    expect(ids(filterProducts(catalog, {}))).toEqual(expectedIds);
    expect(ids(filterProducts(catalog, { decaf: false, 'item:焙煎度': [] }))).toEqual(expectedIds);
  });

  it('シナリオ: デカフェのみで絞り込む', () => {
    const catalog = baseCatalog();
    const result = filterProducts(catalog, { decaf: true });
    expect(ids(result)).toEqual(['b8h1j5l7n', 'bw0e3u6ct']);
  });

  it('シナリオ: お気に入りで絞り込む', () => {
    const catalog = baseCatalog();
    expect(ids(filterProducts(catalog, { favorite: true }, ['b7k2m9q4x', 'bw0e3u6ct']))).toEqual([
      'b7k2m9q4x',
      'bw0e3u6ct',
    ]);
    expect(ids(filterProducts(catalog, { favorite: true }, new Set(['b2d6f8g1m'])))).toEqual([
      'b2d6f8g1m',
    ]);
    expect(ids(filterProducts(catalog, { favorite: true }, []))).toEqual([]);
  });

  it('お気に入りを使わない設定のときは、favorite が true でも無視する', () => {
    const catalog = baseCatalog();
    catalog.settings.favoritesEnabled = false;
    expect(ids(filterProducts(catalog, { favorite: true }, ['b7k2m9q4x']))).toEqual(
      ids(catalog.products),
    );
  });

  it('カテゴリで絞り込むと、選んだカテゴリのどれかに属する豆が出る', () => {
    const catalog: Catalog = {
      ...baseCatalog(),
      filters: [{ label: 'カテゴリ', target: { type: 'category' } }, ...baseCatalog().filters],
    };
    expect(ids(filterProducts(catalog, { category: ['SPECIAL'] }))).toEqual([
      'b2d6f8g1m',
      'bk4p9s3ye',
    ]);
    expect(ids(filterProducts(catalog, { category: ['SPECIAL', 'DECAF カフェインレス'] }))).toEqual(
      ['b2d6f8g1m', 'bk4p9s3ye', 'b8h1j5l7n', 'bw0e3u6ct'],
    );
  });

  it('元の catalog.products を変更しない', () => {
    const catalog = baseCatalog();
    const before = ids(catalog.products);
    filterProducts(catalog, { decaf: true });
    expect(ids(catalog.products)).toEqual(before);
  });
});

describe('filterProducts: 段階評価の区分けと組み合わせ', () => {
  it('シナリオ: 段階評価の項目は、区分けの範囲で絞り込む', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('r1', { 焙煎度: 1 }),
      makeProduct('r2', { 焙煎度: 2 }),
      makeProduct('r3', { 焙煎度: 3 }),
    ];
    expect(ids(filterProducts(catalog, { 'item:焙煎度': ['浅め'] }))).toEqual(['r1', 'r2']);
  });

  it('シナリオ: 区分けの範囲の端は含まれる', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('r2', { 焙煎度: 2 }),
      makeProduct('r3', { 焙煎度: 3 }),
      makeProduct('r4', { 焙煎度: 4 }),
      makeProduct('r5', { 焙煎度: 5 }),
    ];
    expect(ids(filterProducts(catalog, { 'item:焙煎度': ['中'] }))).toEqual(['r3', 'r4']);

    // 幅 1 の区分け（from === to）でもちょうどその値だけが含まれる
    const roast = catalog.items.find((i) => i.name === '焙煎度');
    if (roast && roast.kind === 'scale') {
      roast.bands = [{ name: '極浅', from: 1, to: 1 }];
    }
    catalog.products = [makeProduct('r1', { 焙煎度: 1 }), makeProduct('r2', { 焙煎度: 2 })];
    expect(ids(filterProducts(catalog, { 'item:焙煎度': ['極浅'] }))).toEqual(['r1']);
  });

  it('シナリオ: 同じ絞り込みの中で複数選ぶと、どれかに当てはまる豆が出る', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('r1', { 焙煎度: 1, タグ: ['ナッツ'] }),
      makeProduct('r3', { 焙煎度: 3, タグ: ['フローラル'] }),
      makeProduct('r6', { 焙煎度: 6, タグ: ['チョコ'] }),
    ];
    expect(ids(filterProducts(catalog, { 'item:焙煎度': ['浅め', '深め'] }))).toEqual(['r1', 'r6']);
    expect(ids(filterProducts(catalog, { 'item:タグ': ['ナッツ', 'チョコ'] }))).toEqual([
      'r1',
      'r6',
    ]);
  });

  it('シナリオ: 別の絞り込みどうしは、すべてに当てはまる豆が出る', () => {
    const catalog = baseCatalog();
    expect(ids(filterProducts(catalog, { decaf: true, 'item:焙煎度': ['深め'] }))).toEqual([
      'bw0e3u6ct',
    ]);
    expect(
      ids(
        filterProducts(catalog, { decaf: true, 'item:焙煎度': ['深め'], 'item:タグ': ['ベリー'] }),
      ),
    ).toEqual([]);
  });

  it('シナリオ: 値が空の豆は、区分けの絞り込みでは出ない', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('empty', { 焙煎度: null }),
      makeProduct('light', { 焙煎度: 2 }),
    ];
    expect(ids(filterProducts(catalog, { 'item:焙煎度': ['浅め'] }))).toEqual(['light']);
    expect(ids(filterProducts(catalog, {}))).toEqual(['empty', 'light']);
  });

  it('シナリオ: 絞り込んで0件になる', () => {
    const catalog = baseCatalog();
    expect(filterProducts(catalog, { decaf: true, 'item:焙煎度': ['浅め'] })).toEqual([]);
    expect(filterProducts(emptyCatalog(), {})).toEqual([]);
  });
});

describe('filterProducts: 選択式と有無', () => {
  it('シナリオ: 選択式の項目は、選んだ候補のどれかを含む豆が出る', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('a', { タグ: ['ベリー', 'ナッツ'] }),
      makeProduct('b', { タグ: ['チョコ'] }),
      makeProduct('c', { タグ: [] }),
    ];
    expect(ids(filterProducts(catalog, { 'item:タグ': ['ナッツ'] }))).toEqual(['a']);

    // 単一選択の項目（item-kinds.json の「産地」）でも同じ判定で絞り込める
    const kinds = itemKindsCatalog();
    expect(ids(filterProducts(kinds, { 'item:産地': ['ブラジル'] }))).toEqual(['bq5r7v0za']);
  });

  it('シナリオ: 有無の項目は、有の豆が出る', () => {
    const kinds = itemKindsCatalog();
    expect(ids(filterProducts(kinds, { 'item:オーガニック': true }))).toEqual(['b2d6f8g1m']);
    expect(ids(filterProducts(kinds, { 'item:オーガニック': false }))).toEqual(ids(kinds.products));
  });
});

describe('filterProducts: グループ', () => {
  it('シナリオ: グループは、大きい側から2段階以内の豆が出る', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('hi4', { 甘味: 5, 酸味: 4, コク: 5, 香り: 5 }),
      makeProduct('max3', { 甘味: 2, 酸味: 3, コク: 2, 香り: 1 }),
      makeProduct('low3', { 甘味: 4, 酸味: 3, コク: 2, 香り: 1 }),
    ];
    expect(ids(filterProducts(catalog, { 'group:味のバランス': ['酸味'] }))).toEqual([
      'hi4',
      'max3',
    ]);
  });

  it('シナリオ: グループの判定は、段階の数によらない', () => {
    // 最小の 3段階（2以上が出る。1は最大でない限り出ない）
    const c3 = baseCatalog();
    c3.items = [
      {
        id: 'i00000001',
        name: '甘味',
        kind: 'scale',
        levels: 3,
        ends: ['弱', '強'],
        display: 'bar',
        group: '味のバランス',
        onCard: false,
        onDetail: true,
        bands: [],
      },
      {
        id: 'i00000002',
        name: '酸味',
        kind: 'scale',
        levels: 3,
        ends: ['弱', '強'],
        display: 'bar',
        group: '味のバランス',
        onCard: false,
        onDetail: true,
        bands: [],
      },
    ];
    c3.products = [
      makeProduct('v2', { 甘味: 3, 酸味: 2 }),
      makeProduct('v1_low', { 甘味: 2, 酸味: 1 }),
      makeProduct('v1_max', { 甘味: 1, 酸味: 1 }),
    ];
    expect(ids(filterProducts(c3, { 'group:味のバランス': ['酸味'] }))).toEqual(['v2', 'v1_max']);

    // 最大の 10段階（9以上が出る。8は最大でない限り出ない）
    const c10 = baseCatalog();
    c10.items = [
      {
        id: 'i00000003',
        name: '甘味',
        kind: 'scale',
        levels: 10,
        ends: ['弱', '強'],
        display: 'bar',
        group: '味のバランス',
        onCard: false,
        onDetail: true,
        bands: [],
      },
      {
        id: 'i00000004',
        name: '酸味',
        kind: 'scale',
        levels: 10,
        ends: ['弱', '強'],
        display: 'bar',
        group: '味のバランス',
        onCard: false,
        onDetail: true,
        bands: [],
      },
    ];
    c10.products = [
      makeProduct('v9', { 甘味: 10, 酸味: 9 }),
      makeProduct('v8_low', { 甘味: 9, 酸味: 8 }),
      makeProduct('v8_max', { 甘味: 7, 酸味: 8 }),
    ];
    expect(ids(filterProducts(c10, { 'group:味のバランス': ['酸味'] }))).toEqual(['v9', 'v8_max']);

    // モックの scale-levels.json（3, 5, 7, 4 段階が混在。b7k2m9q4x は全項目 1 で同値最大、b3n8w1c5d は甘味 3/3）
    const scaled = scaleLevelsCatalog();
    expect(ids(filterProducts(scaled, { 'group:味のバランス': ['甘味'] }))).toEqual([
      'b7k2m9q4x',
      'b3n8w1c5d',
    ]);
  });

  it('シナリオ: グループの中で同じ値が並ぶと、どれも一番大きいとして出る', () => {
    const catalog = baseCatalog();
    catalog.products = [makeProduct('tied', { 甘味: 2, 酸味: 2, コク: 2, 香り: 2 })];
    expect(ids(filterProducts(catalog, { 'group:味のバランス': ['酸味'] }))).toEqual(['tied']);
  });

  it('シナリオ: グループの判定は、値のある項目だけで比べる', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('A', { 甘味: 2, 酸味: null, コク: 2, 香り: 2 }),
      makeProduct('B', { 甘味: null, 酸味: 3, コク: 2, 香り: 1 }),
    ];
    expect(ids(filterProducts(catalog, { 'group:味のバランス': ['酸味'] }))).toEqual(['B']);
  });

  it('シナリオ: グループの項目の段階の数が違っても、値をそのまま比べる', () => {
    const catalog = baseCatalog();
    catalog.items = [
      {
        id: 'i00000005',
        name: '項目3',
        kind: 'scale',
        levels: 3,
        ends: ['弱', '強'],
        display: 'bar',
        group: '味のバランス',
        onCard: false,
        onDetail: true,
        bands: [],
      },
      {
        id: 'i00000006',
        name: '項目10',
        kind: 'scale',
        levels: 10,
        ends: ['弱', '強'],
        display: 'bar',
        group: '味のバランス',
        onCard: false,
        onDetail: true,
        bands: [],
      },
    ];
    catalog.products = [makeProduct('p1', { 項目3: 1, 項目10: 2 })];
    expect(ids(filterProducts(catalog, { 'group:味のバランス': ['項目10'] }))).toEqual(['p1']);
    expect(ids(filterProducts(catalog, { 'group:味のバランス': ['項目3'] }))).toEqual([]);
  });

  it('同じグループで複数選ぶと、どれかに当てはまる豆が出る', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('sweet', { 甘味: 5, 酸味: 1, コク: 2, 香り: 2 }),
      makeProduct('acid', { 甘味: 1, 酸味: 5, コク: 2, 香り: 2 }),
      makeProduct('body', { 甘味: 1, 酸味: 1, コク: 5, 香り: 2 }),
    ];
    expect(ids(filterProducts(catalog, { 'group:味のバランス': ['甘味', '酸味'] }))).toEqual([
      'sweet',
      'acid',
    ]);
  });
});
