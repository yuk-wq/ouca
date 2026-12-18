// T2-1（#12）データモデル。型（src/shared/types.ts）とモック（mock/）の確認。
// 型そのもののシナリオは expectTypeOf で確かめる（型チェックで落ちる。npm run typecheck）。
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  SCHEMA_VERSION,
  type BandRow,
  type Catalog,
  type ChoiceItem,
  type CategoryRow,
  type CustomerRow,
  type DeliveryRow,
  type FilterRow,
  type FilterTarget,
  type Item,
  type ItemRow,
  type OptionColumn,
  type OrderLineRow,
  type OrderRequest,
  type OrderResult,
  type OrderRow,
  type OrderStatus,
  type PublishedServerSettings,
  type ProductRow,
  type PublishHistoryEntry,
  type ScaleItem,
  type SettingsRow,
  type SortRow,
  type TextRow,
} from '../src/shared/types';
import { APP_VERSION } from '../src/shared/version';
import {
  ORDER_STATUSES,
  PRODUCT_ID,
  catalog as checkCatalog,
  categoryRow as checkCategoryRow,
  obj,
  productRow as checkProductRow,
  publishHistoryEntry as checkPublishHistoryEntry,
  rowsMock as checkRowsMock,
  str,
  type RowsMock,
} from './helpers/shape';

const root = resolve(__dirname, '..');
const readJson = (rel: string): unknown => JSON.parse(readFileSync(resolve(root, rel), 'utf8'));
const load = (rel: string) => readJson(rel) as Catalog;
const loadRows = (rel: string) => readJson(rel) as RowsMock;

/** Catalog の形のモック（変化をつけたもの）。1シナリオ1ファイル。 */
const CATALOG_VARIANTS = [
  'scale-levels',
  'many-options',
  'sold-out',
  'closed',
  'empty',
  'long-text',
  'item-kinds',
] as const;
/** 行のモックと Catalog の組。 */
const ROWS_VARIANTS = ['discontinued', 'hidden'] as const;

const catalogVariant = (name: string) => load(`mock/variants/${name}.json`);
const allCatalogs = (): [string, Catalog][] => [
  ['mock/catalog.json', load('mock/catalog.json')],
  ...CATALOG_VARIANTS.map((n): [string, Catalog] => [`variants/${n}`, catalogVariant(n)]),
  ...ROWS_VARIANTS.map((n): [string, Catalog] => [
    `variants/${n}`,
    loadRows(`mock/variants/${n}.json`).catalog,
  ]),
];

const scaleItems = (c: Catalog) => c.items.filter((i): i is ScaleItem => i.kind === 'scale');

/** 項目の行から、項目名で引く空の値を作る（段階評価は null、選択式は []、有無は false）。 */
const emptyValue = (kind: ItemRow['kind']) =>
  kind === '段階評価' ? null : kind === '有無' ? false : [];

/** テストだけの照らし合わせ用。シートの行から Catalog の products を作る規則（spec/data-model.md の表）。 */
function expectedProducts(m: RowsMock) {
  const price = new Map(m.categories.map((c) => [c.name, c.price100g]));
  return m.products
    .filter((r) => r.visible && !r.discontinued)
    .map((r) => ({
      id: r.id,
      category: r.category,
      name: r.name,
      icon: r.icon === '' ? null : r.icon,
      emoji: r.emoji,
      isNew: r.isNew,
      soldOut: r.soldOut,
      tags: r.tags,
      description: r.description,
      price100g: r.price100g ?? price.get(r.category),
      values: Object.fromEntries(
        m.items.map((it) => {
          const v = r.values[it.id];
          return [it.name, v === undefined || v === null ? emptyValue(it.kind) : v];
        }),
      ),
    }));
}

describe('シナリオ: 型が設計書の API と一致する', () => {
  it('Catalog の欄', () => {
    expectTypeOf<keyof Catalog>().toEqualTypeOf<
      | 'schemaVersion'
      | 'version'
      | 'publishedAt'
      | 'settings'
      | 'texts'
      | 'categories'
      | 'deliveries'
      | 'items'
      | 'filters'
      | 'sorts'
      | 'products'
      | 'orderChoices'
      | 'addedIcons'
    >();
    expectTypeOf<Catalog['schemaVersion']>().toEqualTypeOf<number>();
    expectTypeOf<Catalog['settings']['accepting']>().toEqualTypeOf<boolean>();
    expect(true).toBe(true);
  });

  it('Item は kind で見分ける（scale / single と multi / flag）', () => {
    expectTypeOf<Item['kind']>().toEqualTypeOf<'scale' | 'single' | 'multi' | 'flag'>();
    expectTypeOf<Extract<Item, { kind: 'scale' }>['levels']>().toEqualTypeOf<number>();
    expectTypeOf<ChoiceItem['options']>().toEqualTypeOf<string[]>();
    expect(true).toBe(true);
  });

  it('FilterTarget の種類', () => {
    expectTypeOf<FilterTarget['type']>().toEqualTypeOf<
      'category' | 'decaf' | 'favorite' | 'item' | 'group'
    >();
    expect(true).toBe(true);
  });

  it('OrderRequest は住所と日時の欄を持たず、systemVersion を持つ', () => {
    expectTypeOf<keyof OrderRequest>().toEqualTypeOf<
      | 'requestId'
      | 'systemVersion'
      | 'catalogVersion'
      | 'name'
      | 'delivery'
      | 'note'
      | 'lines'
      | 'favorites'
      | 'deviceId'
    >();
    expect(true).toBe(true);
  });

  it('OrderResult の code に OUTDATED がある（systemVersion が違うとき）', () => {
    type Outdated = Extract<OrderResult, { code: 'OUTDATED' }>;
    expectTypeOf<Outdated>().toEqualTypeOf<{ ok: false; code: 'OUTDATED'; message: string }>();
    expectTypeOf<Extract<OrderResult, { ok: false }>['code']>().toEqualTypeOf<
      'CLOSED' | 'INVALID' | 'SOLD_OUT' | 'LIMIT' | 'BUSY' | 'CHANGED' | 'OUTDATED'
    >();
    expect(true).toBe(true);
  });

  it('systemVersion は APP_VERSION をそのまま入れる文字列（v を付けない）', () => {
    const req: OrderRequest = {
      requestId: 'r',
      systemVersion: APP_VERSION,
      catalogVersion: 'v',
      name: 'n',
      delivery: 'd',
      note: '',
      lines: [],
      favorites: [],
      deviceId: '',
    };
    expect(req.systemVersion).not.toMatch(/^v/);
  });

  it('シートの各行の型がある', () => {
    // 型が import できて、更新番号以外の欄が決まっていることを、代入で確かめる。
    const row: CategoryRow = {
      id: 'c00000001',
      name: 'a',
      price100g: 1,
      decaf: false,
      icon: '',
      description: '',
      discontinued: false,
      revision: 1,
    };
    expect(row.revision).toBe(1);
    expectTypeOf<
      [
        SettingsRow,
        ProductRow,
        ItemRow,
        OptionColumn,
        BandRow,
        FilterRow,
        SortRow,
        TextRow,
        DeliveryRow,
        OrderRow,
        OrderLineRow,
        CustomerRow,
      ]
    >().not.toBeNever();
  });

  it('注文と注文明細に、住所と日時の欄がない（受付日時だけ）', () => {
    expectTypeOf<keyof OrderRow>().toEqualTypeOf<
      | 'status'
      | 'orderNo'
      | 'receivedAt'
      | 'name'
      | 'delivery'
      | 'subtotal'
      | 'shipping'
      | 'total'
      | 'grams'
      | 'summary'
      | 'favoriteNames'
      | 'favoriteIds'
      | 'note'
      | 'requestId'
      | 'deviceId'
    >();
    expectTypeOf<OrderStatus>().toEqualTypeOf<'新規' | '確認済み' | '渡し済み' | 'キャンセル'>();
    expect([...ORDER_STATUSES]).toEqual(['新規', '確認済み', '渡し済み', 'キャンセル']);
    expect(true).toBe(true);
  });
});

describe('シナリオ: 現行メニューから作ったモックが型に合う', () => {
  const raw = readJson('_work/raw/getMenuData_2026-11-21.json') as {
    cats: { cat: string; price: number }[];
    items: Record<string, unknown>[];
  };
  const mock = load('mock/catalog.json');

  it('型に合っている', () => {
    expect(checkCatalog(mock, 'catalog')).toEqual([]);
    expect(mock.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('現行の8種類の豆が、現行の順と値のまま入っている', () => {
    expect(mock.products).toHaveLength(8);
    expect(mock.products.map((p) => p.name)).toEqual(raw.items.map((i) => i.name));
    for (const [i, p] of mock.products.entries()) {
      const r = raw.items[i]!;
      expect(p.category).toBe(r.cat);
      expect(p.price100g).toBe(r.price);
      expect(p.isNew).toBe(r.isNew);
      expect(p.emoji).toBe(r.emoji);
      expect(p.tags).toBe(r.tags);
      expect(p.description).toBe(r.desc);
      for (const [key, name] of [
        ['roast', '焙煎度'],
        ['sweet', '甘味'],
        ['acid', '酸味'],
        ['body', 'コク'],
        ['aroma', '香り'],
      ] as const) {
        expect(p.values[name], `${p.name} ${name}`).toBe(r[key]);
      }
    }
    expect(mock.categories.map((c) => [c.name, c.price100g])).toEqual(
      raw.cats.map((c) => [c.cat, c.price]),
    );
  });

  it('設定は現行の値（上限、刻み、送料、お知らせ）のまま', () => {
    const r = raw as unknown as {
      maxTypes: number;
      maxGrams: number;
      minGrams: number;
      step: number;
      shipping: number;
      notice: string;
    };
    expect(mock.settings.limits.maxTypes).toBe(r.maxTypes);
    expect(mock.settings.limits.maxTotalGrams).toBe(r.maxGrams);
    expect(mock.settings.limits.minGrams).toBe(r.minGrams);
    expect(mock.settings.limits.stepGrams).toBe(r.step);
    expect(mock.deliveries.find((d) => d.name === '郵送')?.fee).toBe(r.shipping);
    expect(mock.settings.notice).toBe(r.notice);
  });

  it('項目は設計書 §2.4 の初期の内容', () => {
    expect(mock.items.map((i) => [i.name, i.kind, i.kind === 'scale' ? i.levels : 0])).toEqual([
      ['焙煎度', 'scale', 7],
      ['甘味', 'scale', 5],
      ['酸味', 'scale', 5],
      ['コク', 'scale', 5],
      ['香り', 'scale', 5],
      ['味わい', 'multi', 0],
    ]);
  });

  it('味わいの値は、その項目の候補だけ', () => {
    const flavor = mock.items.find((i) => i.name === '味わい');
    expect(flavor?.kind).toBe('multi');
    const options = flavor?.kind === 'multi' ? flavor.options : [];
    for (const p of mock.products) {
      for (const v of p.values['味わい'] as string[]) expect(options).toContain(v);
    }
  });
});

describe('シナリオアウトライン: 変化をつけたモックが型に合う', () => {
  it('mock/variants/ のファイルは、このテストの一覧とそろっている', () => {
    const files = readdirSync(resolve(root, 'mock/variants'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
      .sort();
    expect(files).toEqual([...CATALOG_VARIANTS, ...ROWS_VARIANTS, 'order-options'].sort());
  });

  it.each(CATALOG_VARIANTS)('%s は型に合っている', (name) => {
    expect(checkCatalog(catalogVariant(name), name)).toEqual([]);
  });

  it.each(ROWS_VARIANTS)('%s（行と Catalog の組）は型に合っている', (name) => {
    expect(checkRowsMock(loadRows(`mock/variants/${name}.json`), name)).toEqual([]);
  });

  it('段階の数が項目ごとに違う（最小の 3 と最大の 10 を含む）', () => {
    const levels = scaleItems(catalogVariant('scale-levels')).map((i) => i.levels);
    expect(Math.min(...levels)).toBe(3);
    expect(Math.max(...levels)).toBe(10);
    expect(new Set(levels).size).toBeGreaterThanOrEqual(3);
  });

  it('選択式の項目の候補が多い', () => {
    const choice = catalogVariant('many-options').items.filter((i) => i.kind === 'multi');
    expect(
      Math.max(...choice.map((i) => (i.kind === 'multi' ? i.options.length : 0))),
    ).toBeGreaterThanOrEqual(30);
  });

  it('売り切れの豆がある（すべてが売り切れのカテゴリもある）', () => {
    const c = catalogVariant('sold-out');
    expect(c.products.some((p) => p.soldOut)).toBe(true);
    expect(c.products.some((p) => !p.soldOut)).toBe(true);
    const allSold = c.categories.filter((cat) =>
      c.products.filter((p) => p.category === cat.name).every((p) => p.soldOut),
    );
    expect(allSold.length).toBeGreaterThanOrEqual(1);
  });

  it('受付停止（accepting が false）でも、products は豆を含む', () => {
    const c = catalogVariant('closed');
    expect(c.settings.accepting).toBe(false);
    expect(c.settings.closedMessage).not.toBe('');
    expect(c.products.length).toBeGreaterThan(0);
  });

  it('豆が0件', () => {
    const c = catalogVariant('empty');
    expect(c.products).toEqual([]);
    expect(c.items.length).toBeGreaterThan(0);
  });

  it('文言が長い', () => {
    const c = catalogVariant('long-text');
    expect(c.settings.notice.length).toBeGreaterThanOrEqual(200);
    expect(c.settings.guide.length).toBeGreaterThanOrEqual(200);
    expect(Math.max(...c.products.map((p) => p.name.length))).toBeGreaterThanOrEqual(40);
    expect(Math.max(...c.products.map((p) => p.description.length))).toBeGreaterThanOrEqual(400);
    expect(Math.max(...c.filters.map((f) => f.label.length))).toBeGreaterThanOrEqual(20);
    expect(Math.max(...Object.values(c.texts).map((t) => t.length))).toBeGreaterThanOrEqual(60);
  });

  it('文字として出すかの確認用に、改行、タグ、数式、先頭の引用符を含む', () => {
    const c = catalogVariant('long-text');
    const fields = [
      c.settings.notice,
      c.settings.guide,
      c.settings.closedMessage,
      ...c.products.map((p) => p.description),
    ];
    for (const f of fields) {
      expect(f).toContain('\n');
      expect(f).toContain('<b>');
      expect(f).toContain('=SUM(A1)');
      expect(f.startsWith("'")).toBe(true);
    }
  });

  it('取扱終了の豆と取扱終了のカテゴリがある', () => {
    const m = loadRows('mock/variants/discontinued.json');
    expect(m.products.some((p) => p.discontinued)).toBe(true);
    expect(m.categories.some((c) => c.discontinued)).toBe(true);
  });

  it('非表示の豆がある', () => {
    const m = loadRows('mock/variants/hidden.json');
    expect(m.products.some((p) => !p.visible && !p.discontinued)).toBe(true);
  });
});

describe('シナリオ: 項目を足しても型が変わらない', () => {
  const c = catalogVariant('item-kinds');

  it('単一選択と有無の項目を足したモックが、同じ型に合う', () => {
    const kinds = new Set(c.items.map((i) => i.kind));
    expect(kinds).toEqual(new Set(['scale', 'single', 'multi', 'flag']));
    expect(checkCatalog(c, 'item-kinds')).toEqual([]);
  });

  it('値の種類が項目の種類に合う（段階は数、選択式は配列、単一は0か1件、有無は真偽）', () => {
    for (const p of c.products) {
      for (const it of c.items) {
        const v = p.values[it.name];
        const where = `${p.name} ${it.name}`;
        if (it.kind === 'scale') expect(typeof v, where).toBe('number');
        if (it.kind === 'flag') expect(typeof v, where).toBe('boolean');
        if (it.kind === 'multi') expect(Array.isArray(v), where).toBe(true);
        if (it.kind === 'single') {
          expect(Array.isArray(v), where).toBe(true);
          expect((v as string[]).length, where).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});

describe('シナリオ: モックの段階の値はすべて 1 から levels の範囲にある', () => {
  it.each(allCatalogs())('%s の値は 1 以上 levels 以下の整数', (name, c) => {
    for (const it of scaleItems(c)) {
      for (const p of c.products) {
        const v = p.values[it.name];
        expect(Number.isInteger(v), `${name} ${p.name} ${it.name}`).toBe(true);
        expect(v as number).toBeGreaterThanOrEqual(1);
        expect(v as number).toBeLessThanOrEqual(it.levels);
      }
    }
  });

  it('mock/catalog.json は levels が 5 の項目の値に、ちょうど 1 とちょうど 5 を含む', () => {
    const c = load('mock/catalog.json');
    const five = scaleItems(c).filter((i) => i.levels === 5);
    expect(five.length).toBeGreaterThan(0);
    const values = five.flatMap((i) => c.products.map((p) => p.values[i.name] as number));
    expect(values).toContain(1);
    expect(values).toContain(5);
  });

  it('scale-levels は、どの項目も、ちょうど 1 とちょうど levels の値を含む', () => {
    const c = catalogVariant('scale-levels');
    for (const it of scaleItems(c)) {
      const values = c.products.map((p) => p.values[it.name]);
      expect(values, it.name).toContain(1);
      expect(values, it.name).toContain(it.levels);
    }
  });

  it('区分けの範囲は 1 から levels の中にある', () => {
    for (const [name, c] of allCatalogs()) {
      for (const it of scaleItems(c)) {
        for (const b of it.bands) {
          expect(b.from, `${name} ${it.name} ${b.name}`).toBeGreaterThanOrEqual(1);
          expect(b.to, `${name} ${it.name} ${b.name}`).toBeLessThanOrEqual(it.levels);
          expect(b.from).toBeLessThanOrEqual(b.to);
        }
      }
    }
  });
});

describe('シナリオ: products は、おすすめ順で並び、非表示の豆と取扱終了の豆を含まない', () => {
  it.each(ROWS_VARIANTS)('%s: 行の順に並び、非表示と取扱終了を除く', (name) => {
    const m = loadRows(`mock/variants/${name}.json`);
    const got = m.catalog.products;
    expect(got).toEqual(expectedProducts(m));
  });

  it.each(ROWS_VARIANTS)('%s: 項目タブにない ID のキーは、Catalog の values に入らない', (name) => {
    const m = loadRows(`mock/variants/${name}.json`);
    const itemIds = new Set(m.items.map((i) => i.id));
    const names = m.items.map((i) => i.name).sort();
    const strays = m.products.flatMap((r) => Object.keys(r.values).filter((k) => !itemIds.has(k)));
    if (name === 'hidden') expect(strays.length).toBeGreaterThan(0);
    for (const p of m.catalog.products) {
      expect(Object.keys(p.values).sort(), `${name} ${p.name}`).toEqual(names);
      for (const k of strays) expect(p.values).not.toHaveProperty(k);
    }
  });

  it('discontinued: キーがない項目は、種類ごとの空の値になる', () => {
    const m = loadRows('mock/variants/discontinued.json');
    const missing = m.products.filter(
      (r) => r.visible && !r.discontinued && m.items.some((it) => !(it.id in r.values)),
    );
    expect(missing.length).toBeGreaterThan(0);
  });

  it('取扱終了の豆と非表示の豆の ID は products にない', () => {
    for (const name of ROWS_VARIANTS) {
      const m = loadRows(`mock/variants/${name}.json`);
      const ids = new Set(m.catalog.products.map((p) => p.id));
      for (const r of m.products.filter((r) => !r.visible || r.discontinued)) {
        expect(ids.has(r.id), `${name} ${r.name}`).toBe(false);
      }
    }
  });

  it('discontinued: 取扱終了のカテゴリは categories にも、products の category にもない', () => {
    const m = loadRows('mock/variants/discontinued.json');
    const gone = m.categories.filter((c) => c.discontinued).map((c) => c.name);
    expect(gone.length).toBeGreaterThan(0);
    expect(m.catalog.categories.map((c) => c.name)).toEqual(
      m.categories.filter((c) => !c.discontinued).map((c) => c.name),
    );
    for (const p of m.catalog.products) expect(gone).not.toContain(p.category);
  });

  it('取扱終了にしていない豆が使っているカテゴリは、取扱終了でない', () => {
    for (const name of ROWS_VARIANTS) {
      const m = loadRows(`mock/variants/${name}.json`);
      const gone = new Set(m.categories.filter((c) => c.discontinued).map((c) => c.name));
      for (const r of m.products.filter((r) => !r.discontinued)) {
        expect(gone.has(r.category), `${name} ${r.name}`).toBe(false);
      }
    }
  });

  it('取扱終了の豆は表示にならない（visible が false）', () => {
    const m = loadRows('mock/variants/discontinued.json');
    for (const r of m.products.filter((r) => r.discontinued)) expect(r.visible).toBe(false);
  });

  it('行の icon が空なら null、あれば同じ名前になる（両方の行がある）', () => {
    for (const name of ROWS_VARIANTS) {
      const m = loadRows(`mock/variants/${name}.json`);
      const shown = m.products.filter((r) => r.visible && !r.discontinued);
      expect(
        shown.some((r) => r.icon === ''),
        name,
      ).toBe(true);
      expect(
        shown.some((r) => r.icon !== ''),
        name,
      ).toBe(true);
    }
  });

  it('100g価格が空（null）なら、カテゴリの価格になる。値があればその値', () => {
    const m = loadRows('mock/variants/discontinued.json');
    expect(m.products.some((r) => r.price100g === null && r.visible && !r.discontinued)).toBe(true);
    expect(m.products.some((r) => r.price100g !== null && r.visible && !r.discontinued)).toBe(true);
  });
});

describe('シナリオ: 豆とカテゴリに取扱終了の欄がある', () => {
  it('どちらにも discontinued: boolean がある', () => {
    expectTypeOf<ProductRow['discontinued']>().toEqualTypeOf<boolean>();
    expectTypeOf<CategoryRow['discontinued']>().toEqualTypeOf<boolean>();
    expect(true).toBe(true);
  });

  it('Catalog の豆とカテゴリには取扱終了の欄がない（含めないので不要）', () => {
    expectTypeOf<Catalog['products'][number]>().not.toHaveProperty('discontinued');
    expectTypeOf<Catalog['categories'][number]>().not.toHaveProperty('discontinued');
    expect(true).toBe(true);
  });
});

describe('シナリオ: 管理画面が書く行に更新番号がある', () => {
  it('豆、カテゴリ、受け取り方法、項目、選択肢、区分け、絞り込み、並べ替え、文言の行と、設定に revision: number がある', () => {
    expectTypeOf<ProductRow['revision']>().toEqualTypeOf<number>();
    expectTypeOf<CategoryRow['revision']>().toEqualTypeOf<number>();
    expectTypeOf<DeliveryRow['revision']>().toEqualTypeOf<number>();
    expectTypeOf<ItemRow['revision']>().toEqualTypeOf<number>();
    expectTypeOf<OptionColumn['revision']>().toEqualTypeOf<number>();
    expectTypeOf<BandRow['revision']>().toEqualTypeOf<number>();
    expectTypeOf<FilterRow['revision']>().toEqualTypeOf<number>();
    expectTypeOf<SortRow['revision']>().toEqualTypeOf<number>();
    expectTypeOf<TextRow['revision']>().toEqualTypeOf<number>();
    expectTypeOf<SettingsRow['revisions']['accepting']>().toEqualTypeOf<number>();
    expect(true).toBe(true);
  });

  it('注文の状態とお客さんの行は更新番号の対象にしない', () => {
    expectTypeOf<OrderRow>().not.toHaveProperty('revision');
    expectTypeOf<CustomerRow>().not.toHaveProperty('revision');
    expect(true).toBe(true);
  });

  it('モックの行の更新番号は 1 以上の整数', () => {
    for (const name of ROWS_VARIANTS) {
      const m = loadRows(`mock/variants/${name}.json`);
      for (const r of [...m.categories, ...m.products]) {
        expect(Number.isInteger(r.revision) && r.revision >= 1, `${name} ${r.name}`).toBe(true);
      }
    }
  });
});

describe('シナリオ: 設定の型に、受付中、受付停止の文言、お知らせがある', () => {
  it('設定の欄', () => {
    expectTypeOf<keyof SettingsRow>().toEqualTypeOf<
      | 'accepting'
      | 'closedMessage'
      | 'notice'
      | 'guide'
      | 'maxTypes'
      | 'maxTotalGrams'
      | 'minGrams'
      | 'maxGramsPerItem'
      | 'stepGrams'
      | 'gramsPerCup'
      | 'favoritesEnabled'
      | 'aggregationPeriod'
      | 'notifyEmail'
      | 'revisions'
    >();
    expectTypeOf<SettingsRow['accepting']>().toEqualTypeOf<boolean>();
    expectTypeOf<SettingsRow['aggregationPeriod']>().toEqualTypeOf<
      '全期間' | '直近4週' | '直近12週' | '直近52週' | ''
    >();
    expect(true).toBe(true);
  });

  it('メール宛先は、アプリに送る Catalog の設定に入っていない', () => {
    expectTypeOf<Catalog['settings']>().not.toHaveProperty('notifyEmail');
    expectTypeOf<Catalog['settings']>().not.toHaveProperty('aggregationPeriod');
    expect(true).toBe(true);
  });
});

describe('公開中の通知先メール（PublishedServerSettings）', () => {
  it('notifyEmail だけを持つ。Catalog には入らない', () => {
    expectTypeOf<PublishedServerSettings>().toEqualTypeOf<{ notifyEmail: string }>();
    expectTypeOf<keyof Catalog['settings']>().not.toEqualTypeOf<'notifyEmail'>();
    const s: PublishedServerSettings = { notifyEmail: '' };
    expect(s.notifyEmail).toBe('');
  });
});

describe('空欄の表し方（オーナーが入力する欄）', () => {
  it('数の欄は number | null', () => {
    expectTypeOf<CategoryRow['price100g']>().toEqualTypeOf<number | null>();
    expectTypeOf<DeliveryRow['fee']>().toEqualTypeOf<number | null>();
    expectTypeOf<BandRow['from']>().toEqualTypeOf<number | null>();
    expectTypeOf<BandRow['to']>().toEqualTypeOf<number | null>();
    expectTypeOf<ItemRow['levels']>().toEqualTypeOf<number | null>();
    expectTypeOf<ProductRow['price100g']>().toEqualTypeOf<number | null>();
    for (const k of [
      'maxTypes',
      'maxTotalGrams',
      'minGrams',
      'maxGramsPerItem',
      'stepGrams',
      'gramsPerCup',
    ] as const) {
      expectTypeOf<SettingsRow[typeof k]>().toEqualTypeOf<number | null>();
    }
    expect(true).toBe(true);
  });

  it('プルダウンの文字の欄は、空文字を含む', () => {
    expectTypeOf<ItemRow['kind']>().toEqualTypeOf<
      '段階評価' | '選択式（単一選択）' | '選択式（複数選択）' | '有無' | ''
    >();
    expectTypeOf<ItemRow['display']>().toEqualTypeOf<
      'ドット' | '豆アイコン' | 'バー' | 'チップ' | ''
    >();
    expectTypeOf<SortRow['direction']>().toEqualTypeOf<'小さい順' | '大きい順' | ''>();
    expect(true).toBe(true);
  });

  it('スクリプトが書く欄は空欄を持たない', () => {
    expectTypeOf<OrderRow['total']>().toEqualTypeOf<number>();
    expectTypeOf<OrderLineRow['grams']>().toEqualTypeOf<number>();
    expectTypeOf<ProductRow['revision']>().toEqualTypeOf<number>();
    expect(true).toBe(true);
  });
});

describe('シナリオ: 公開の履歴の型がある', () => {
  it('公開日時、公開した内容、形式のバージョンがある', () => {
    const catalog = load('mock/catalog.json');
    const entry: PublishHistoryEntry = {
      publishedAt: catalog.publishedAt,
      schemaVersion: catalog.schemaVersion,
      catalogVersion: catalog.version,
      content: JSON.stringify(catalog),
    };
    expect(checkPublishHistoryEntry(entry, 'entry')).toEqual([]);
    expect(JSON.parse(entry.content)).toEqual(catalog);
    expectTypeOf<PublishHistoryEntry['content']>().toEqualTypeOf<string>();
    expectTypeOf<PublishHistoryEntry['schemaVersion']>().toEqualTypeOf<number>();
  });
});

describe('豆の ID の形式', () => {
  it('例の ID は形式に合う。長さと文字の境界は合わない', () => {
    expect('b7k2m9q4x').toMatch(PRODUCT_ID);
    expect('b00000000').toMatch(PRODUCT_ID);
    expect('bzzzzzzzz').toMatch(PRODUCT_ID);
    for (const bad of [
      '',
      'b',
      'b7k2m9q4',
      'b7k2m9q4xx',
      'B7k2m9q4x',
      'a7k2m9q4x',
      'b7k2m9q4-',
      '12345678',
    ]) {
      expect(bad, bad).not.toMatch(PRODUCT_ID);
    }
  });

  it('モックの ID は形式に合い、行のモックでは取扱終了を含めて重ならない', () => {
    for (const [name, c] of allCatalogs()) {
      for (const p of c.products) expect(p.id, `${name} ${p.name}`).toMatch(PRODUCT_ID);
      expect(new Set(c.products.map((p) => p.id)).size).toBe(c.products.length);
    }
    for (const name of ROWS_VARIANTS) {
      const ids = loadRows(`mock/variants/${name}.json`).products.map((r) => r.id);
      for (const id of ids) expect(id).toMatch(PRODUCT_ID);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

describe('モックの間の豆の ID', () => {
  it('同じ ID は、すべてのモックを通して同じ豆の名前を指し、同じ名前は同じ ID を持つ', () => {
    const pairs: [string, string, string][] = []; // [id, name, 出どころ]
    for (const [name, c] of allCatalogs())
      for (const p of c.products) pairs.push([p.id, p.name, name]);
    for (const name of ROWS_VARIANTS) {
      for (const r of loadRows(`mock/variants/${name}.json`).products)
        pairs.push([r.id, r.name, name]);
    }
    const byId = new Map<string, string>();
    const byName = new Map<string, string>();
    for (const [id, n, from] of pairs) {
      expect(byId.get(id) ?? n, `${from}: ${id}`).toBe(n);
      byId.set(id, n);
    }
    // 名前は long-text で伸ばしているので、名前から ID は、同じ名前の間だけ見る
    for (const [id, n, from] of pairs) {
      expect(byName.get(n) ?? id, `${from}: ${n}`).toBe(id);
      byName.set(n, id);
    }
  });
});

describe('モックの整合', () => {
  it.each(allCatalogs())(
    '%s: products の category、values、フィルタ、並べ替えが項目とカテゴリを指している',
    (name, c) => {
      const cats = new Set(c.categories.map((x) => x.name));
      const itemNames = c.items.map((i) => i.name);
      const groups = new Set(scaleItems(c).flatMap((i) => (i.group ? [i.group] : [])));
      expect(new Set(itemNames).size, `${name} 項目名の重複`).toBe(itemNames.length);
      for (const p of c.products) {
        expect(cats.has(p.category), `${name} ${p.name} のカテゴリ`).toBe(true);
        expect(Object.keys(p.values).sort(), `${name} ${p.name} の値の欄`).toEqual(
          [...itemNames].sort(),
        );
      }
      for (const it of c.items) {
        if (it.kind !== 'single' && it.kind !== 'multi') continue;
        for (const p of c.products) {
          for (const v of p.values[it.name] as string[]) {
            expect(it.options, `${name} ${p.name} ${it.name}`).toContain(v);
          }
        }
      }
      for (const f of c.filters) {
        if (f.target.type === 'item') expect(itemNames).toContain(f.target.item);
        if (f.target.type === 'group') expect(groups.has(f.target.group)).toBe(true);
      }
      for (const s of c.sorts) {
        if (s.key.startsWith('item:')) {
          expect(scaleItems(c).map((i) => i.name)).toContain(s.key.slice('item:'.length));
        }
      }
      expect(c.sorts[0]?.key, `${name} 先頭の並べ替えは初期の並び`).toBe('recommended');
      expect(c.schemaVersion).toBe(SCHEMA_VERSION);
    },
  );
});

describe('確認の関数そのもの', () => {
  const base = () => load('mock/catalog.json');

  it('知らない欄があれば誤りにする', () => {
    const c = { ...base(), extra: 1 };
    expect(checkCatalog(c, 'c').join()).toContain('型にない欄');
  });

  it('欄が欠けていれば誤りにする（schemaVersion）', () => {
    const { schemaVersion: _omitted, ...rest } = base();
    expect(checkCatalog(rest, 'c').join()).toContain('schemaVersion');
  });

  it('kind が知らない値なら誤りにする', () => {
    const c = base();
    const broken = { ...c, items: [{ ...c.items[0], kind: 'range' }] };
    expect(checkCatalog(broken, 'c')).not.toEqual([]);
  });

  it('型の違う値は誤りにする（豆の ID の形式、日時の形式）', () => {
    const c = base();
    expect(checkCatalog({ ...c, products: [{ ...c.products[0], id: 'x' }] }, 'c')).not.toEqual([]);
    expect(checkCatalog({ ...c, publishedAt: '2026-11-21' }, 'c')).not.toEqual([]);
  });

  it('取扱終了の欄のない豆の行は誤りにする', () => {
    const row = { ...loadRows('mock/variants/discontinued.json').products[0] } as Record<
      string,
      unknown
    >;
    delete row.discontinued;
    expect(checkProductRow(row, 'row')).not.toEqual([]);
    expect(checkCategoryRow({}, 'row')).not.toEqual([]);
    expect(obj<{ a: string }>({ a: str })({ a: 1 }, 'x')).not.toEqual([]);
  });
});
