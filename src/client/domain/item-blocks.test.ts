// #34 カードと詳細に出す項目の並びとバッジのテスト
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Catalog, CatalogProduct, Item } from '../../shared/types';
import { flagBadges, itemBlocks, type ItemBlock } from './item-blocks';

const mock = (): Catalog =>
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../mock/catalog.json'), 'utf8'),
  ) as Catalog;

const shape = (blocks: ItemBlock[]) =>
  blocks.map((b) =>
    b.kind === 'single' ? b.entry.item.name : [b.name, b.entries.map((e) => e.item.name)],
  );

const flag = (name: string, onCard = true, onDetail = true): Item => ({
  id: `item-${name}`,
  name,
  kind: 'flag',
  onCard,
  onDetail,
});

const product = (values: CatalogProduct['values']): CatalogProduct => ({
  ...mock().products[0]!,
  values,
});

describe('itemBlocks', () => {
  const { items, products } = mock();
  /** タグが付いた豆（エチオピア イルガチェフェ ハルスケ ナチュラル） */
  const bean = products[2]!;

  it('シナリオ: 豆カードに名前と、カードに出す項目が出る: カードは焙煎度とタグだけで、甘味は出ない', () => {
    expect(shape(itemBlocks(items, bean, 'card'))).toEqual(['焙煎度', 'タグ']);
  });

  it('シナリオ: 同じグループの名前の段階評価の項目は、1つのブロックで並ぶ: 味のバランスの4項目', () => {
    expect(shape(itemBlocks(items, bean, 'detail'))).toEqual([
      '焙煎度',
      ['味のバランス', ['甘味', '酸味', 'コク', '香り']],
      'タグ',
    ]);
  });

  it('グループの位置は、出す項目のうち最初の項目の位置', () => {
    const scale = (name: string, onDetail: boolean, group?: string): Item => ({
      id: `item-${name}`,
      name,
      kind: 'scale',
      levels: 3,
      ends: ['弱', '強'],
      display: 'dots',
      onCard: false,
      onDetail,
      bands: [],
      ...(group ? { group } : {}),
    });
    const list = [scale('x', false, 'G'), scale('y', true), scale('z', true, 'G')];
    expect(shape(itemBlocks(list, product({ x: 1, y: 2, z: 3 }), 'detail'))).toEqual([
      'y',
      ['G', ['z']],
    ]);
  });

  it('シナリオ: 選択式の項目はチップで出る: 値を持ち、候補が空の項目は除く', () => {
    const choice = items.find((i) => i.name === 'タグ')!;
    expect(itemBlocks([choice], product({ タグ: ['ベリー', 'ナッツ'] }), 'detail')).toEqual([
      { kind: 'single', entry: { item: choice, value: ['ベリー', 'ナッツ'] } },
    ]);
    expect(itemBlocks([choice], product({ タグ: [] }), 'detail')).toEqual([]);
    expect(itemBlocks([choice], product({}), 'detail')).toEqual([]);
  });

  it('有無の項目は、カードでは除き、詳細では値が無でも出す', () => {
    const list = [flag('限定')];
    expect(itemBlocks(list, product({ 限定: true }), 'card')).toEqual([]);
    expect(itemBlocks(list, product({}), 'detail')).toEqual([
      { kind: 'single', entry: { item: list[0], value: false } },
    ]);
  });

  it('値は、豆の自分のプロパティだけを見る', () => {
    const list = [flag('constructor')];
    expect(itemBlocks(list, product({}), 'detail')[0]).toMatchObject({ entry: { value: false } });
  });
});

describe('flagBadges', () => {
  it('シナリオ: カードに出す有無の項目は、値が有の豆にだけバッジで出る: 有でカードに出す項目だけ', () => {
    const list = [flag('限定'), flag('季節'), flag('詳細だけ', false)];
    expect(flagBadges(list, product({ 限定: true, 季節: false, 詳細だけ: true }))).toEqual([
      '限定',
    ]);
    expect(flagBadges(list, product({}))).toEqual([]);
  });
});
