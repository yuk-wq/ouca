// T3-5（#110）注文時の選択肢、送料無料の条件、足したアイコンの型とモックの確認。
// 型（src/shared/types.ts）とモック（mock/）が食い違わないことを確かめる。型は expectTypeOf で確かめる（npm run typecheck で落ちる）。
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { checkIconImage } from '../src/shared/added-icons';
import {
  SCHEMA_VERSION,
  type AddedIconRow,
  type Catalog,
  type CatalogDelivery,
  type OrderChoiceRow,
  type OrderRequest,
} from '../src/shared/types';
import {
  catalog as checkCatalog,
  orderOptionsMock as checkOrderOptionsMock,
  type OrderOptionsMock,
} from './helpers/shape';

const root = resolve(__dirname, '..');
const readJson = (rel: string): unknown => JSON.parse(readFileSync(resolve(root, rel), 'utf8'));
const options = () => readJson('mock/variants/order-options.json') as OrderOptionsMock;

/** 新しい欄を持たない（空のままにする）モック。現行メニューのモックと、画面の確認用の変化のモック。 */
const EMPTY_OPTION_MOCKS = [
  'mock/catalog.json',
  ...readdirSync(resolve(root, 'mock/variants'))
    .filter((f) => f.endsWith('.json') && f !== 'order-options.json')
    .map((f) => `mock/variants/${f}`),
];

describe('型: 注文時の選択肢、送料無料になる豆代、足したアイコン', () => {
  it('Catalog の orderChoices は、選択肢の名前ごとの候補の配列。候補は id（行の ID）と value と fee（円の整数）', () => {
    expectTypeOf<Catalog['orderChoices']>().toEqualTypeOf<
      { name: string; values: { id: string; value: string; fee: number }[] }[]
    >();
    expect(true).toBe(true);
  });

  it('Catalog の addedIcons は、名前から画像（data URL）への対応', () => {
    expectTypeOf<Catalog['addedIcons']>().toEqualTypeOf<Record<string, string>>();
    expect(true).toBe(true);
  });

  it('受け取り方法の送料無料になる豆代 freeShippingFrom は、数か null（条件なし）', () => {
    expectTypeOf<CatalogDelivery['freeShippingFrom']>().toEqualTypeOf<number | null>();
    expect(true).toBe(true);
  });

  it('注文の明細の choices は省略でき、選択肢の名前から候補への対応', () => {
    type Line = OrderRequest['lines'][number];
    expectTypeOf<Line['choices']>().toEqualTypeOf<Record<string, string> | undefined>();
    expectTypeOf<Line>().toHaveProperty('productId');
    expectTypeOf<Line>().toHaveProperty('grams');
    expect(true).toBe(true);
  });

  it('行の型 OrderChoiceRow と AddedIconRow の欄', () => {
    expectTypeOf<keyof OrderChoiceRow>().toEqualTypeOf<
      'id' | 'name' | 'value' | 'fee' | 'enabled' | 'revision'
    >();
    expectTypeOf<keyof AddedIconRow>().toEqualTypeOf<'id' | 'name' | 'image' | 'revision'>();
    expect(true).toBe(true);
  });

  it('最初のリリースの前なので、形式のバージョンは 1 のまま', () => {
    expect(SCHEMA_VERSION).toBe(1);
  });
});

describe('現行メニューと変化をつけたモックの、新しい欄は空のまま（data-model.md §7）', () => {
  it.each(EMPTY_OPTION_MOCKS)(
    '%s は、新しい欄を持つ型に合い、orderChoices は []、addedIcons は {}',
    (rel) => {
      const json = readJson(rel);
      // 行と Catalog の組のモックは、catalog の欄に Catalog を持つ
      const c = (
        typeof json === 'object' && json !== null && 'catalog' in json ? json.catalog : json
      ) as Catalog;
      expect(checkCatalog(c, rel)).toEqual([]);
      expect(c.orderChoices).toEqual([]);
      expect(c.addedIcons).toEqual({});
    },
  );

  it.each(EMPTY_OPTION_MOCKS)('%s の受け取り方法は、すべて freeShippingFrom が null', (rel) => {
    const json = readJson(rel);
    const c = (
      typeof json === 'object' && json !== null && 'catalog' in json ? json.catalog : json
    ) as Catalog;
    for (const d of c.deliveries) expect(d.freeShippingFrom, `${rel} ${d.name}`).toBeNull();
  });
});

describe('mock/variants/order-options.json: 注文時の選択肢、送料無料の条件、足したアイコンの例', () => {
  it('行と Catalog の組が、型に合っている', () => {
    expect(checkOrderOptionsMock(options(), 'order-options')).toEqual([]);
  });

  it('注文時の選択肢の行は、挽き方（豆のまま 料金が空、中挽き 50、細挽き 50 で有効がオフ）と、袋（袋なし 料金が空、袋あり 30）', () => {
    const rows = options().orderChoiceRows.map((r) => [r.name, r.value, r.fee, r.enabled]);
    expect(rows).toEqual([
      ['挽き方', '豆のまま', null, true],
      ['挽き方', '中挽き', 50, true],
      ['挽き方', '細挽き', 50, false],
      ['袋', '袋なし', null, true],
      ['袋', '袋あり', 30, true],
    ]);
  });

  it('Catalog の orderChoices は、行から作った形（有効な候補だけ、料金の空は 0、名前は最初に出てくる行の順）', () => {
    expect(options().catalog.orderChoices).toEqual([
      {
        name: '挽き方',
        values: [
          { id: 'o00000001', value: '豆のまま', fee: 0 },
          { id: 'o00000002', value: '中挽き', fee: 50 },
        ],
      },
      {
        name: '袋',
        values: [
          { id: 'o00000004', value: '袋なし', fee: 0 },
          { id: 'o00000005', value: '袋あり', fee: 30 },
        ],
      },
    ]);
  });

  it('受け取り方法の行は、手渡しの送料無料になる豆代が空、郵送が 3000。Catalog の受け取り方法に同じ値が入る', () => {
    const m = options();
    expect(m.deliveryRows.map((d) => [d.name, d.freeShippingFrom])).toEqual([
      ['手渡し', null],
      ['郵送', 3000],
    ]);
    const enabled = m.deliveryRows.filter((d) => d.enabled);
    expect(m.catalog.deliveries.map((d) => [d.name, d.fee, d.freeShippingFrom])).toEqual(
      enabled.map((d) => [d.name, d.fee ?? 0, d.freeShippingFrom]),
    );
  });

  it('足したアイコンの行は、追加_ゲイシャ、追加_季節、どの豆もカテゴリも使わない 追加_限定。画像は形に合う', () => {
    const m = options();
    expect(m.addedIconRows.map((r) => r.name)).toEqual(['追加_ゲイシャ', '追加_季節', '追加_限定']);
    for (const r of m.addedIconRows) expect(checkIconImage(r.image), r.name).toBe('ok');
  });

  it('豆1件が 追加_ゲイシャ、カテゴリ1件が 追加_季節 を使い、追加_限定 は使われない。Catalog の addedIcons は2つだけ', () => {
    const m = options();
    expect(m.products.filter((p) => p.icon === '追加_ゲイシャ')).toHaveLength(1);
    expect(m.categories.filter((c) => c.icon === '追加_季節')).toHaveLength(1);
    expect([...m.products.map((p) => p.icon), ...m.categories.map((c) => c.icon)]).not.toContain(
      '追加_限定',
    );
    expect(Object.keys(m.catalog.addedIcons)).toEqual(['追加_ゲイシャ', '追加_季節']);
    for (const [name, image] of Object.entries(m.catalog.addedIcons)) {
      expect(image, name).toBe(m.addedIconRows.find((r) => r.name === name)?.image);
    }
  });

  it('Catalog の豆とカテゴリの icon に、足したアイコンの名前が入っている', () => {
    const { catalog } = options();
    expect(catalog.products.map((p) => p.icon)).toContain('追加_ゲイシャ');
    expect(catalog.categories.map((c) => c.icon)).toContain('追加_季節');
  });

  it('形式のバージョンは SCHEMA_VERSION', () => {
    expect(options().catalog.schemaVersion).toBe(SCHEMA_VERSION);
  });
});
