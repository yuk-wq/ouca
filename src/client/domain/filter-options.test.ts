// #17 絞り込みの候補の組み立てのテスト
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalog, CatalogProduct, ItemValue } from '../../shared/types';
import { buildFilters, filterProducts, type FilterControl } from './filter';

const root = resolve(import.meta.dirname, '../../..');
const readMock = (rel: string): Catalog =>
  JSON.parse(readFileSync(resolve(root, rel), 'utf8')) as Catalog;

const baseCatalog = (): Catalog => readMock('mock/catalog.json');
const itemKindsCatalog = (): Catalog => readMock('mock/variants/item-kinds.json');
const soldOutCatalog = (): Catalog => readMock('mock/variants/sold-out.json');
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

function findFilter(controls: readonly FilterControl[], key: string): FilterControl | undefined {
  return controls.find((c) => c.key === key);
}

function chipOptions(controls: readonly FilterControl[], key: string): string[] | undefined {
  const c = findFilter(controls, key);
  return c && c.kind === 'chips' ? c.options : undefined;
}

describe('buildFilters: 区分けと他条件への非依存', () => {
  it('シナリオ: 0件の区分けの候補を出さない', () => {
    const catalog = baseCatalog();
    catalog.products = [makeProduct('light', { 焙煎度: 1 }), makeProduct('mid', { 焙煎度: 3 })];
    expect(chipOptions(buildFilters(catalog), 'item:焙煎度')).toEqual(['浅め', '中']);
  });

  it('シナリオ: ほかの絞り込みを選んでも、区分けの候補は変わらない', () => {
    const catalog = baseCatalog();
    // デカフェの豆を浅め（1）だけにし、通常の豆に深め（6）を残す
    catalog.products = [
      makeProduct('normal-dark', { 焙煎度: 6 }, { category: 'STANDARD' }),
      makeProduct('decaf-light', { 焙煎度: 1 }, { category: 'DECAF カフェインレス' }),
    ];
    expect(chipOptions(buildFilters(catalog), 'item:焙煎度')).toEqual(['浅め', '深め']);
    expect(filterProducts(catalog, { decaf: true, 'item:焙煎度': ['深め'] })).toEqual([]);
  });

  it('シナリオ: 売り切れの豆だけが当てはまる区分けも、候補に出る', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('mid-ok', { 焙煎度: 3 }, { soldOut: false }),
      makeProduct('dark-soldout', { 焙煎度: 6 }, { soldOut: true }),
    ];
    expect(chipOptions(buildFilters(catalog), 'item:焙煎度')).toEqual(['中', '深め']);

    // sold-out.json でもデカフェの豆は売り切れだけだが、トグルは出る
    expect(findFilter(buildFilters(soldOutCatalog()), 'decaf')).toBeDefined();
  });
});

describe('buildFilters: 0件の候補と絞り込みの除外', () => {
  it('シナリオアウトライン: 当てはまる豆が1つもない候補は出ない（選択式の項目「味わい」の候補「柑橘」）', () => {
    const catalog = baseCatalog();
    catalog.products = catalog.products.map((p) => ({
      ...p,
      values: { ...p.values, 味わい: ['フルーティー'] },
    }));
    expect(chipOptions(buildFilters(catalog), 'item:味わい')).toEqual(['フルーティー']);
  });

  it('シナリオアウトライン: 当てはまる豆が1つもない候補は出ない（カテゴリのチップ）', () => {
    const catalog: Catalog = {
      ...baseCatalog(),
      filters: [{ label: 'カテゴリ', target: { type: 'category' } }, ...baseCatalog().filters],
    };
    catalog.products = catalog.products.filter((p) => p.category !== 'SPECIAL');
    expect(chipOptions(buildFilters(catalog), 'category')).toEqual([
      'STANDARD',
      'DECAF カフェインレス',
    ]);
  });

  it('シナリオアウトライン: 当てはまる豆が1つもない候補は出ない（グループ「味のバランス」の項目「酸味」）', () => {
    const catalog = baseCatalog();
    catalog.products = [
      makeProduct('p1', { 甘味: 5, 酸味: 1, コク: 2, 香り: 2 }),
      makeProduct('p2', { 甘味: 2, 酸味: 1, コク: 5, 香り: 3 }),
    ];
    expect(chipOptions(buildFilters(catalog), 'group:味のバランス')).toEqual(['甘味', 'コク']);
  });

  it('シナリオアウトライン: 当てはまる豆が1つもない候補は出ない（デカフェのトグル）', () => {
    const catalog = baseCatalog();
    catalog.products = catalog.products.filter((p) => p.category !== 'DECAF カフェインレス');
    expect(findFilter(buildFilters(catalog), 'decaf')).toBeUndefined();
  });

  it('シナリオアウトライン: 当てはまる豆が1つもない候補は出ない（有無の項目のトグル）', () => {
    const catalog = itemKindsCatalog();
    catalog.products = catalog.products.map((p) => ({
      ...p,
      values: { ...p.values, オーガニック: false },
    }));
    expect(findFilter(buildFilters(catalog), 'item:オーガニック')).toBeUndefined();
  });

  it('シナリオ: 出す候補が1つもない絞り込みは出ない', () => {
    const catalog = baseCatalog();
    catalog.products = catalog.products.map((p) => ({
      ...p,
      values: { ...p.values, 味わい: [] },
    }));
    expect(findFilter(buildFilters(catalog), 'item:味わい')).toBeUndefined();
  });

  it('豆が0件のときは、お気に入り以外の絞り込みは出ない', () => {
    const controls = buildFilters(emptyCatalog());
    expect(controls.map((c) => c.key)).toEqual(['favorite']);
  });
});

describe('buildFilters: お気に入りと並び順', () => {
  it('シナリオ: お気に入りの絞り込みは、ハートを付けた豆がなくても出る', () => {
    const catalog = baseCatalog();
    catalog.settings.favoritesEnabled = true;
    const fav = findFilter(buildFilters(catalog), 'favorite');
    expect(fav).toEqual({
      key: 'favorite',
      label: 'お気に入り',
      target: { type: 'favorite' },
      kind: 'toggle',
    });
  });

  it('シナリオ: お気に入りを使わない設定なら、お気に入りの絞り込みは出ない', () => {
    const catalog = baseCatalog();
    catalog.settings.favoritesEnabled = false;
    expect(findFilter(buildFilters(catalog), 'favorite')).toBeUndefined();
  });

  it('filters の並び順と、各候補の並び順を保つ', () => {
    const controls = buildFilters(itemKindsCatalog());
    expect(controls.map((c) => c.key)).toEqual([
      'decaf',
      'favorite',
      'item:焙煎度',
      'group:味のバランス',
      'item:味わい',
      'item:産地',
      'item:オーガニック',
    ]);
    // 現行の8種類のモックでは浅め（1〜2）が0件なので、中・深めだけが残る
    expect(chipOptions(controls, 'item:焙煎度')).toEqual(['中', '深め']);
    expect(chipOptions(controls, 'group:味のバランス')).toEqual(['甘味', '酸味', 'コク', '香り']);
    expect(chipOptions(controls, 'item:味わい')).toEqual([
      'フルーティー',
      '柑橘',
      'フローラル',
      'チョコ・ナッツ',
      'はちみつ・キャラメル',
    ]);
    expect(chipOptions(controls, 'item:産地')).toEqual([
      'エチオピア',
      'ブラジル',
      'ケニア',
      'インド',
    ]);
  });
});
