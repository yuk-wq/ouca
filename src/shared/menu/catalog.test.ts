// 公開用のメニュー（Catalog）の作成のテスト（T3-3 後半。#18）。ダミーデータだけを使う。
// 写し方の元は docs/to-be/spec/data-model.md §3、§4.2。入力は baseSheets（validation.md §2.1 の表のとおりで誤りがない）。
import { describe, expect, it } from 'vitest';
import {
  BEAN,
  CATEGORY,
  DELIVERY,
  ICON,
  ITEM,
  ORDER_CHOICE,
  PNG,
  addRow,
  addedIconRow,
  baseSheets,
  orderChoiceRow,
  patch,
  pngOf,
  rowOf,
  setSetting,
  setValues,
  withAddedIcons,
  withGrind,
  withValues,
} from '../../../test/helpers/menu-fixtures';
import { catalog as checkCatalog } from '../../../test/helpers/shape';
import { SCHEMA_VERSION } from '../types';
import { buildCatalog } from './catalog';
import type { MenuSheets, ProductSheetRow } from './types';
import { validateMenu } from './validate';

const META = { version: 'v-test-1', publishedAt: '2026-12-01T10:00:00+09:00' };
const build = (s: MenuSheets) => buildCatalog(s, META);
const productOf = (s: MenuSheets, id: string) => build(s).catalog.products.find((p) => p.id === id);

/** 豆の行を足す（既存の2行の間や後ろ）。基準の1行目を元に、変える欄だけ指定する。 */
function addBean(s: MenuSheets, row: number, over: Partial<ProductSheetRow>) {
  addRow(s.products, row, { ...rowOf(s.products, 2), ...over });
}

describe('シナリオ: 誤りがなければ、公開用のメニューができる', () => {
  it('検証を通る入力から、型に合うメニューと、通知先メールの設定が返る', () => {
    const s = baseSheets();
    expect(validateMenu(s)).toStrictEqual([]);
    const { catalog, serverSettings } = build(s);
    expect(checkCatalog(catalog, 'catalog')).toStrictEqual([]);
    expect(serverSettings).toStrictEqual({ notifyEmail: '' });
  });

  it('形式のバージョンは SCHEMA_VERSION、バージョンと公開日時は引数のとおり', () => {
    const { catalog } = build(baseSheets());
    expect(catalog.schemaVersion).toBe(SCHEMA_VERSION);
    expect(catalog.version).toBe(META.version);
    expect(catalog.publishedAt).toBe(META.publishedAt);
  });

  it('基準の入力の全体が、写し方の表のとおりのメニューになる', () => {
    const { catalog } = build(baseSheets());
    const { schemaVersion, version, publishedAt, ...rest } = catalog;
    void schemaVersion;
    void version;
    void publishedAt;
    expect(rest).toStrictEqual({
      settings: {
        accepting: true,
        closedMessage: '受付を停止しています',
        notice: '',
        guide: '注文の前にお読みください',
        limits: {
          maxTypes: 3,
          maxTotalGrams: 450,
          minGrams: 100,
          maxGramsPerItem: 300,
          stepGrams: 50,
        },
        gramsPerCup: 15,
        favoritesEnabled: true,
      },
      texts: {
        見出し: 'COFFEE MENU',
        タグライン: '丁寧に焙煎した豆',
        注文ボタン: 'この内容で注文する',
      },
      categories: [
        ['STANDARD', 500, CATEGORY.standard],
        ['SPECIAL', 600, CATEGORY.special],
        ['LIMITED', 700, CATEGORY.limited],
      ].map(([name, price100g, id]) => ({
        id,
        name,
        price100g,
        decaf: false,
        icon: null,
        description: '',
      })),
      deliveries: [
        { id: DELIVERY.hand, name: '手渡し', fee: 0, freeShippingFrom: null, description: '' },
        { id: DELIVERY.post, name: '郵送', fee: 300, freeShippingFrom: null, description: '' },
      ],
      orderChoices: [],
      addedIcons: {},
      items: [
        {
          id: ITEM.roast,
          name: '焙煎度',
          kind: 'scale',
          levels: 7,
          ends: ['弱', '強'],
          display: 'dots',
          onCard: true,
          onDetail: true,
          bands: [
            { name: '浅め', from: 1, to: 2 },
            { name: '深め', from: 5, to: 7 },
          ],
        },
        {
          id: ITEM.acid,
          name: '酸味',
          kind: 'scale',
          levels: 5,
          ends: ['弱', '強'],
          display: 'beans',
          group: '味のバランス',
          onCard: true,
          onDetail: true,
          bands: [],
        },
        {
          id: ITEM.tag,
          name: 'タグ',
          kind: 'multi',
          options: ['ナッツ', 'ベリー'],
          display: 'chips',
          onCard: false,
          onDetail: true,
        },
        {
          id: ITEM.origin,
          name: '産地',
          kind: 'single',
          options: ['ブラジル'],
          display: 'chips',
          onCard: false,
          onDetail: true,
        },
        { id: ITEM.organic, name: 'オーガニック', kind: 'flag', onCard: false, onDetail: true },
      ],
      filters: [
        { label: 'タグ', target: { type: 'item', item: 'タグ' } },
        { label: '焙煎度', target: { type: 'item', item: '焙煎度' } },
      ],
      sorts: [
        { label: 'おすすめ順', key: 'recommended', dir: 'asc' },
        { label: '浅煎りから', key: 'item:焙煎度', dir: 'asc' },
        { label: '価格が安い順', key: 'price', dir: 'asc' },
      ],
      products: ['エチオピア', 'ケニア'].map((name, i) => ({
        id: [BEAN.ethiopia, BEAN.kenya][i],
        category: 'STANDARD',
        name,
        icon: null,
        isNew: false,
        soldOut: false,
        description: '',
        price100g: 500,
        values: { 焙煎度: 4, 酸味: 3, タグ: [], 産地: [], オーガニック: false },
      })),
    });
  });

  it('入力を変えない', () => {
    const s = baseSheets();
    const before = structuredClone(s);
    build(s);
    expect(s).toStrictEqual(before);
  });
});

describe('シナリオ: 項目タブにない ID の値は無視する', () => {
  it('誤りは返らず（例外にならず）、その値はメニューに入らない', () => {
    const s = baseSheets();
    setValues(s, 2, withValues({ i9z9z9z9z: 4, [ITEM.tag]: ['ナッツ'] }));
    expect(validateMenu(s)).toStrictEqual([]);
    const p = productOf(s, BEAN.ethiopia);
    expect(Object.keys(p!.values).sort()).toStrictEqual(
      build(s)
        .catalog.items.map((i) => i.name)
        .sort(),
    );
    expect(JSON.stringify(p)).not.toContain('i9z9z9z9z');
  });
});

describe('シナリオ: 項目の名前を変えると、公開したメニューに新しい名前で出る', () => {
  it('項目「焙煎度」を「焙煎の度合い」に変えると、豆の値のキーが新しい名前になる（値は前と同じ）', () => {
    const s = baseSheets();
    const from = '焙煎度';
    const to = '焙煎の度合い';
    patch(s.items, 2, { name: to });
    for (const b of s.bands.rows) if (b.item === from) b.item = to;
    for (const f of s.filters.rows) if (f.target === from) f.target = to;
    for (const o of s.sorts.rows) if (o.target === from) o.target = to;
    expect(validateMenu(s)).toStrictEqual([]);
    const { catalog } = build(s);
    expect(catalog.products[0]!.values[to]).toBe(4);
    expect(Object.keys(catalog.products[0]!.values)).not.toContain(from);
    expect(catalog.items[0]!.name).toBe(to);
    expect(catalog.sorts[1]!.key).toBe(`item:${to}`);
  });
});

describe('シナリオ: 表示がオフの豆は、公開用のメニューに含まれない', () => {
  it('表示がオフの豆と表示がオンの豆から、表示がオンの豆だけが、行の順に並ぶ（A、B（非表示）、C（非表示で作りかけ）、D → A、D）', () => {
    const s = baseSheets(); // 2行目 エチオピア（A）、5行目 ケニア（D）
    addBean(s, 3, { id: 'b1h1d1d1n', name: '非表示の豆', visible: false });
    addBean(s, 4, { id: 'b2d2s2c2n', name: '作りかけの豆', visible: false, valuesText: '' });
    expect(validateMenu(s)).toStrictEqual([]);
    expect(build(s).catalog.products.map((p) => p.id)).toStrictEqual([BEAN.ethiopia, BEAN.kenya]);
  });

  it('豆の表の行の順に並ぶ（名前や ID の順ではない）', () => {
    const s = baseSheets();
    s.products.rows.reverse(); // ケニア（5行目の位置に置いた行）が先
    const ids = s.products.rows.map((r) => r.id);
    expect(build(s).catalog.products.map((p) => p.id)).toStrictEqual(ids);
    expect(ids[0]).toBe(BEAN.kenya);
  });

  it('受付停止（受付中がオフ）でも、豆を含む', () => {
    const s = baseSheets();
    setSetting(s, '受付中', false);
    const { catalog } = build(s);
    expect(catalog.settings.accepting).toBe(false);
    expect(catalog.products).toHaveLength(2);
  });

  it('表示中の豆が0件の入力は、検証の誤り（表示中の豆が0件です）なので例外になる', () => {
    const s = baseSheets();
    for (const r of s.products.rows) r.visible = false;
    expect(() => build(s)).toThrow(/表示中の豆が0件です/);
  });
});

describe('シナリオ: 使わない絞り込みと並べ替え、無効な受け取り方法は含まれない', () => {
  it('使わない絞り込みは含まれない', () => {
    const s = baseSheets();
    patch(s.filters, 4, { enabled: false });
    expect(build(s).catalog.filters.map((f) => f.label)).toStrictEqual(['タグ']);
  });

  it('使わない並べ替えは含まれず、先頭が初期の並びになる', () => {
    const s = baseSheets();
    patch(s.sorts, 2, { enabled: false });
    expect(build(s).catalog.sorts.map((o) => o.key)).toStrictEqual(['item:焙煎度', 'price']);
  });

  it('どの豆も使っていないカテゴリも、すべて入る', () => {
    const { catalog } = build(baseSheets());
    expect(catalog.categories.map((c) => c.name)).toStrictEqual(['STANDARD', 'SPECIAL', 'LIMITED']);
    expect(catalog.products.map((p) => p.category)).not.toContain('LIMITED');
  });

  it('無効な受け取り方法は含まれない', () => {
    const s = baseSheets();
    patch(s.deliveries, 3, { enabled: false });
    expect(build(s).catalog.deliveries.map((d) => d.name)).toStrictEqual(['手渡し']);
  });
});

describe('シナリオ: 豆の 100g 価格が空ならカテゴリの価格になる', () => {
  it('豆の価格が空で、カテゴリの価格が 500 円なら 500', () => {
    const s = baseSheets();
    patch(s.products, 2, { price100g: null });
    expect(productOf(s, BEAN.ethiopia)?.price100g).toBe(500);
  });

  it('豆の価格が 650 なら 650（カテゴリの価格より優先）', () => {
    const s = baseSheets();
    patch(s.products, 2, { price100g: 650 });
    expect(productOf(s, BEAN.ethiopia)?.price100g).toBe(650);
  });

  it('豆の価格が 0 なら、空ではないので 0 のまま（カテゴリの価格にならない）', () => {
    const s = baseSheets();
    patch(s.products, 2, { price100g: 0 });
    expect(productOf(s, BEAN.ethiopia)?.price100g).toBe(0);
  });
});

describe('シナリオ: 空の文言は含まれない', () => {
  it('文言タブに文言が空の行があると、その場所は texts にない', () => {
    const s = baseSheets();
    patch(s.texts, 3, { text: '' });
    const { texts } = build(s).catalog;
    expect(Object.keys(texts)).toStrictEqual(['見出し', '注文ボタン']);
    expect(texts['見出し']).toBe('COFFEE MENU');
  });
});

describe('写し方の表の例（data-model.md §4.2）', () => {
  it('カテゴリ STANDARD 500、豆 A（価格が空）: products[0].price100g は 500', () => {
    const s = baseSheets();
    patch(s.products, 2, { price100g: null });
    expect(build(s).catalog.products[0]!.price100g).toBe(500);
  });

  it('同じ豆 A の 100g 価格が 650: products[0].price100g は 650', () => {
    const s = baseSheets();
    patch(s.products, 2, { price100g: 650 });
    expect(build(s).catalog.products[0]!.price100g).toBe(650);
  });

  it('豆の行が A（表示）、B（非表示）、C（非表示）、D（表示）の順: products は A、D の順', () => {
    const s = baseSheets();
    addBean(s, 3, { id: 'b1h1d1d1n', name: 'B', visible: false });
    addBean(s, 4, { id: 'b2d2s2c2n', name: 'C', visible: false });
    expect(build(s).catalog.products.map((p) => p.name)).toStrictEqual(['エチオピア', 'ケニア']);
  });

  it('豆の行がすべて非表示: 表示中の豆が0件の誤りになり、メニューは作らず、例外を出す', () => {
    const s = baseSheets();
    for (const r of s.products.rows) r.visible = false;
    expect(() => build(s)).toThrow(/表示中の豆が0件です/);
  });

  it('LIMITED を使う豆が非表示の豆だけ: categories は LIMITED も入り、products[].category に LIMITED は出ない', () => {
    const s = baseSheets();
    addBean(s, 3, { id: 'b1h1d1d1n', name: 'B', visible: false, category: 'LIMITED' });
    const { catalog } = build(s);
    expect(catalog.categories.map((c) => c.name)).toContain('LIMITED');
    expect(catalog.products.every((p) => p.category !== 'LIMITED')).toBe(true);
  });

  it('豆 A がタグに [柑橘]、産地は未選択: values は { タグ: [柑橘], 産地: [] }（ほかの項目は基準の値と空の値）', () => {
    const s = baseSheets();
    s.options[0]!.options.push({ value: '柑橘', row: 5 });
    setValues(s, 2, withValues({ [ITEM.tag]: ['柑橘'] }));
    expect(productOf(s, BEAN.ethiopia)?.values).toStrictEqual({
      焙煎度: 4,
      酸味: 3,
      タグ: ['柑橘'],
      産地: [],
      オーガニック: false,
    });
  });

  it('項目 焙煎度 と タグ の ID と値のキー: values は項目名のキーで、同じ値になる', () => {
    const s = baseSheets();
    setValues(s, 2, withValues({ [ITEM.roast]: 4, [ITEM.tag]: ['ナッツ'] }));
    const v = productOf(s, BEAN.ethiopia)!.values;
    expect(v['焙煎度']).toBe(4);
    expect(v['タグ']).toStrictEqual(['ナッツ']);
  });

  it('豆 A の値に、項目タブにない ID のキーがある: values に含めない。公開は止まらない', () => {
    const s = baseSheets();
    setValues(s, 2, withValues({ i9z9z9z9z: 1 }));
    expect(() => build(s)).not.toThrow();
    expect(Object.keys(productOf(s, BEAN.ethiopia)!.values)).not.toContain('i9z9z9z9z');
  });

  it('OptionColumn が タグ の列を持たない: 項目は残り、options は []', () => {
    const s = baseSheets();
    s.options = s.options.filter((c) => c.item !== 'タグ');
    const item = build(s).catalog.items.find((i) => i.name === 'タグ');
    expect(item).toBeDefined();
    expect(item).toMatchObject({ kind: 'multi', options: [] });
  });

  it('TextRow の 完了の文 の text が空: texts に 完了の文 の欄がない', () => {
    const s = baseSheets();
    addRow(s.texts, 5, { place: '完了の文', text: '', revision: 0 });
    expect(Object.keys(build(s).catalog.texts)).not.toContain('完了の文');
  });

  it('受付中が false: settings.accepting は false。products は豆を含む', () => {
    const s = baseSheets();
    setSetting(s, '受付中', false);
    const { catalog } = build(s);
    expect(catalog.settings.accepting).toBe(false);
    expect(catalog.products.length).toBeGreaterThan(0);
  });
});

describe('写し方の境界', () => {
  it('icon が空なら null（カテゴリと豆）', () => {
    const { catalog } = build(baseSheets());
    expect(catalog.categories.every((c) => c.icon === null)).toBe(true);
    expect(catalog.products.every((p) => p.icon === null)).toBe(true);
  });

  it('icon が空でないときは、アイコンの名前がそのまま入る（豆とカテゴリ）', () => {
    const s = baseSheets();
    s.iconCandidates = ['cup', 'bean'];
    patch(s.products, 2, { icon: 'cup' });
    patch(s.categories, 2, { icon: 'bean' });
    const { catalog } = build(s);
    expect(catalog.products[0]!.icon).toBe('cup');
    expect(catalog.products[1]!.icon).toBeNull();
    expect(catalog.categories[0]!.icon).toBe('bean');
    expect(catalog.categories[1]!.icon).toBeNull();
  });

  it('豆 A の項目の値のセルが空で、項目が選択式と有無だけなら、選択式は []、有無は false', () => {
    const s = baseSheets();
    s.items = {
      rows: s.items.rows.filter((i) => i.kind !== '段階評価'),
      rowNumbers: [4, 5, 6],
    };
    s.bands = { rows: [], rowNumbers: [] };
    s.filters.rows = s.filters.rows.filter((f) => f.target !== '焙煎度');
    s.filters.rowNumbers = [2];
    s.sorts.rows = s.sorts.rows.filter((o) => o.target !== '焙煎度');
    s.sorts.rowNumbers = [2, 4];
    patch(s.products, 2, { valuesText: '' });
    expect(validateMenu(s)).toStrictEqual([]);
    expect(productOf(s, BEAN.ethiopia)!.values).toStrictEqual({
      タグ: [],
      産地: [],
      オーガニック: false,
    });
  });

  it('group が空の項目は group の欄を持たず、group がある項目は持つ', () => {
    const { items } = build(baseSheets()).catalog;
    const roast = items.find((i) => i.name === '焙煎度')!;
    const acid = items.find((i) => i.name === '酸味')!;
    expect('group' in roast).toBe(false);
    expect(acid).toMatchObject({ group: '味のバランス' });
  });

  it('区分けがない段階評価は bands が []、選択肢の列がない選択式は options が []', () => {
    const s = baseSheets();
    s.options = [];
    const { items } = build(s).catalog;
    expect(items.find((i) => i.name === '酸味')).toMatchObject({ bands: [] });
    expect(items.find((i) => i.name === '産地')).toMatchObject({ options: [] });
  });

  it('区分けと候補は、行の順に集める', () => {
    const s = baseSheets();
    s.bands.rows.reverse(); // 深め（5行目の位置に置いた行）が先
    s.bands.rowNumbers = [3, 4];
    s.options[0]!.options = [
      { value: 'ベリー', row: 3 },
      { value: 'ナッツ', row: 4 },
    ];
    const { items } = build(s).catalog;
    const roast = items.find((i) => i.name === '焙煎度');
    expect(roast).toMatchObject({ bands: [{ name: '深め' }, { name: '浅め' }] });
    expect(items.find((i) => i.name === 'タグ')).toMatchObject({ options: ['ベリー', 'ナッツ'] });
  });

  it('有無の項目は display、options、bands の欄を持たない', () => {
    const flag = build(baseSheets()).catalog.items.find((i) => i.kind === 'flag')!;
    expect(Object.keys(flag).sort()).toStrictEqual(['id', 'kind', 'name', 'onCard', 'onDetail']);
  });

  it('段階評価の表示のしかたと、選択式の種類が変換される', () => {
    const { items } = build(baseSheets()).catalog;
    expect(items.find((i) => i.name === '焙煎度')).toMatchObject({
      kind: 'scale',
      display: 'dots',
    });
    expect(items.find((i) => i.name === '酸味')).toMatchObject({ display: 'beans' });
    expect(items.find((i) => i.name === 'タグ')).toMatchObject({
      kind: 'multi',
      display: 'chips',
    });
    expect(items.find((i) => i.name === '産地')).toMatchObject({
      kind: 'single',
      display: 'chips',
    });
  });

  it('段階評価の表示のしかたがバーなら bar', () => {
    const s = baseSheets();
    patch(s.items, 2, { display: 'バー' });
    expect(build(s).catalog.items[0]).toMatchObject({ display: 'bar' });
  });

  it('項目の値の null と欠けたキーは、種類ごとの空の値になる（選択式は []、有無は false）', () => {
    const s = baseSheets();
    setValues(s, 2, withValues({ [ITEM.tag]: null, [ITEM.organic]: null }));
    setValues(s, 5, withValues({}));
    for (const id of [BEAN.ethiopia, BEAN.kenya]) {
      const v = productOf(s, id)!.values;
      expect(v['タグ']).toStrictEqual([]);
      expect(v['産地']).toStrictEqual([]);
      expect(v['オーガニック']).toBe(false);
    }
  });

  it('有無の true と、選択式の値は、そのまま入る', () => {
    const s = baseSheets();
    setValues(s, 2, withValues({ [ITEM.organic]: true, [ITEM.origin]: ['ブラジル'] }));
    const v = productOf(s, BEAN.ethiopia)!.values;
    expect(v['オーガニック']).toBe(true);
    expect(v['産地']).toStrictEqual(['ブラジル']);
  });

  it('選択式の各文字の前後の空白（全角を含む）を取り除く', () => {
    const s = baseSheets();
    setValues(s, 2, withValues({ [ITEM.tag]: [' ナッツ ', 'ベリー　'] }));
    expect(productOf(s, BEAN.ethiopia)!.values['タグ']).toStrictEqual(['ナッツ', 'ベリー']);
  });

  it('並べ替えの おすすめ順 は、向きが空でも「大きい順」でも asc', () => {
    for (const direction of ['', '大きい順', '小さい順']) {
      const s = baseSheets();
      patch(s.sorts, 2, { direction });
      expect(build(s).catalog.sorts[0], direction).toStrictEqual({
        label: 'おすすめ順',
        key: 'recommended',
        dir: 'asc',
      });
    }
  });

  it('並べ替えの向きは、小さい順が asc、大きい順が desc。価格と新着と項目も同じ', () => {
    const s = baseSheets();
    patch(s.sorts, 3, { direction: '大きい順' }); // 焙煎度
    patch(s.sorts, 4, { direction: '大きい順' }); // 価格
    const sorts = build(s).catalog.sorts;
    expect(sorts[1]).toStrictEqual({ label: '浅煎りから', key: 'item:焙煎度', dir: 'desc' });
    expect(sorts[2]).toStrictEqual({ label: '価格が安い順', key: 'price', dir: 'desc' });
    patch(s.sorts, 4, { target: '新着', label: '新着順', direction: '小さい順' });
    expect(build(s).catalog.sorts[2]).toStrictEqual({ label: '新着順', key: 'new', dir: 'asc' });
  });

  it('絞り込みの組み込みの対象（カテゴリ、デカフェ、お気に入り）が変換される', () => {
    const types: Record<string, string> = {
      カテゴリ: 'category',
      デカフェ: 'decaf',
      お気に入り: 'favorite',
    };
    for (const [target, type] of Object.entries(types)) {
      const s = baseSheets();
      patch(s.filters, 2, { target, label: target });
      expect(build(s).catalog.filters[0], target).toStrictEqual({
        label: target,
        target: { type },
      });
    }
  });

  it('絞り込みの対象がグループの名前なら group、項目名なら item', () => {
    const s = baseSheets();
    patch(s.filters, 2, { target: '味のバランス', label: '味のバランス' });
    const { filters } = build(s).catalog;
    expect(filters[0]).toStrictEqual({
      label: '味のバランス',
      target: { type: 'group', group: '味のバランス' },
    });
    expect(filters[1]!.target).toStrictEqual({ type: 'item', item: '焙煎度' });
  });

  it('notifyEmail は serverSettings に入り、catalog に入らない', () => {
    const s = baseSheets();
    setSetting(s, '通知先メール', 'owner@example.com');
    const { catalog, serverSettings } = build(s);
    expect(serverSettings).toStrictEqual({ notifyEmail: 'owner@example.com' });
    expect(JSON.stringify(catalog)).not.toContain('owner@example.com');
  });

  it('settings に aggregationPeriod、revision、notifyEmail は入らず、限度の数は limits にまとまる', () => {
    const s = baseSheets();
    setSetting(s, '種類数の上限', 5);
    setSetting(s, '合計の上限g', 600);
    setSetting(s, '1杯あたりg', 20);
    const { settings } = build(s).catalog;
    expect(Object.keys(settings).sort()).toStrictEqual(
      [
        'accepting',
        'closedMessage',
        'favoritesEnabled',
        'gramsPerCup',
        'guide',
        'limits',
        'notice',
      ].sort(),
    );
    expect(settings.limits).toMatchObject({ maxTypes: 5, maxTotalGrams: 600 });
    expect(settings.gramsPerCup).toBe(20);
  });

  it('カテゴリ、受け取り方法、項目、豆に、元の行にしかない欄（revision、enabled など）が入らない', () => {
    const { catalog } = build(baseSheets());
    const banned = ['revision', 'enabled', 'visible', 'valuesText'];
    for (const row of [
      ...catalog.categories,
      ...catalog.deliveries,
      ...catalog.items,
      ...catalog.products,
    ]) {
      for (const k of banned) expect(Object.keys(row), k).not.toContain(k);
    }
  });
});

describe('例外', () => {
  it('検証の誤りがある入力では、誤りの件数と最初の誤りの文言を入れた例外を出す', () => {
    const s = baseSheets();
    patch(s.products, 2, { category: 'STANDRD' });
    patch(s.products, 5, { category: 'STANDRD' });
    const errors = validateMenu(s);
    expect(errors.length).toBeGreaterThanOrEqual(2);
    expect(() => build(s)).toThrow(errors[0]!.message);
    expect(() => build(s)).toThrow(`${errors.length}件`);
  });

  it('誤りのある入力を渡しても、入力を変えない', () => {
    const s = baseSheets();
    patch(s.products, 2, { category: 'STANDRD' });
    const before = structuredClone(s);
    expect(() => build(s)).toThrow();
    expect(s).toStrictEqual(before);
  });

  // #259
  it.each<[string, (s: MenuSheets) => void, string]>([
    ['表示の豆', (s) => patch(s.products, 5, { id: '' }), '豆の ID が空です（5行目）'],
    [
      'どの豆も使っていないカテゴリ',
      (s) => patch(s.categories, 4, { id: '' }),
      'カテゴリの ID が空です（4行目）',
    ],
    ['項目（選択式）', (s) => patch(s.items, 4, { id: '' }), '項目の ID が空です（4行目）'],
    [
      '有効な受け取り方法',
      (s) => patch(s.deliveries, 3, { id: '' }),
      '受け取り方法の ID が空です（3行目）',
    ],
    [
      '有効な注文時の選択肢の候補',
      (s) => patch(withGrind(s).orderChoices, 3, { id: '' }),
      '注文時の選択肢の ID が空です（3行目）',
    ],
  ])(
    'メニューに ID が入る行（%s）の ID が空のときは、それが分かる例外を出す',
    (_label, edit, text) => {
      const s = baseSheets();
      edit(s);
      expect(validateMenu(s)).toStrictEqual([]);
      expect(() => build(s)).toThrow(text);
    },
  );

  it('メニューに ID が入らない行（非表示の豆、無効な受け取り方法と候補、区分け、絞り込み、並べ替え、アイコン）の ID が空でも、例外にならない', () => {
    const s = withAddedIcons(withGrind(baseSheets()));
    addBean(s, 3, { id: '', name: '非表示の豆', visible: false });
    patch(s.deliveries, 3, { id: '', enabled: false });
    patch(s.orderChoices, 4, { id: '' });
    for (const sheet of [s.bands, s.filters, s.sorts, s.addedIcons]) {
      for (const r of sheet.rows) r.id = '';
    }
    expect(build(s).catalog.products).toHaveLength(2);
  });
});

describe('選択式の表示のしかたが「チップ」でない入力', () => {
  it('検証の誤りの例外になる（写し方の前に止まる）', () => {
    const s = baseSheets();
    patch(s.items, 4, { display: 'バー' });
    const errors = validateMenu(s);
    expect(errors.length).toBeGreaterThan(0);
    expect(() => build(s)).toThrow(errors[0]!.message);
  });
});

describe('項目の ID が空の項目', () => {
  it('段階評価の項目の ID が空だと、検証の誤りの例外になる', () => {
    const s = baseSheets();
    patch(s.items, 3, { id: '' });
    expect(() => build(s)).toThrow(/酸味が空です/);
  });
});

// 注文時の選択肢、送料無料になる豆代、足したアイコン（T3-5、#110。data-model.md §4.2 の例）。
const GRIND = [
  { id: ORDER_CHOICE.plain, value: '豆のまま', fee: 0 },
  { id: ORDER_CHOICE.medium, value: '中挽き', fee: 50 },
];

// #110
describe('シナリオ: 公開するメニューに、有効な候補だけが選択肢の名前ごとにまとまって入る', () => {
  it('挽き方は 豆のまま、中挽き の順で入り、細挽き は入らない。初期値は先頭の 豆のまま', () => {
    const s = withGrind(baseSheets());
    expect(validateMenu(s)).toStrictEqual([]);
    const { orderChoices } = build(s).catalog;
    expect(orderChoices).toStrictEqual([{ name: '挽き方', values: GRIND }]);
    expect(orderChoices[0]?.values[0]?.value).toBe('豆のまま');
  });

  it('候補の行の有効と更新番号は、メニューに入らない', () => {
    const s = withGrind(baseSheets());
    const json = JSON.stringify(build(s).catalog.orderChoices);
    for (const k of ['enabled', 'revision']) expect(json).not.toContain(`"${k}"`);
  });

  it('同じ名前でも、先頭の候補を有効でなくすると、有効な先頭が初期値になる', () => {
    const s = withGrind(baseSheets());
    patch(s.orderChoices, 2, { enabled: false });
    expect(build(s).catalog.orderChoices[0]?.values.map((v) => v.value)).toStrictEqual(['中挽き']);
  });
});

// #110
describe('シナリオ: 料金が空の候補は無料になる', () => {
  it('料金が空（null）の候補は fee 0、料金があればその数', () => {
    const { orderChoices } = build(withGrind(baseSheets())).catalog;
    expect(orderChoices[0]?.values.map((v) => v.fee)).toStrictEqual([0, 50]);
  });

  it('料金が 0 と書かれた候補も fee 0', () => {
    const s = withGrind(baseSheets());
    patch(s.orderChoices, 3, { fee: 0 });
    expect(build(s).catalog.orderChoices[0]?.values[1]?.fee).toBe(0);
  });
});

// #110
describe('シナリオ: 選択肢の名前の並びは、タブで最初に出てくる行の順になる', () => {
  const rows = (): ReturnType<typeof baseSheets> => {
    const s = baseSheets();
    s.orderChoices = {
      rows: [
        orderChoiceRow('o1a2b3c4d', '袋', '袋なし', null),
        orderChoiceRow('o2a2b3c4d', '挽き方', '豆のまま', null),
        orderChoiceRow('o3a2b3c4d', '挽き方', '中挽き', 50),
        orderChoiceRow('o4a2b3c4d', '袋', '袋あり', 30),
      ],
      rowNumbers: [2, 3, 4, 5],
    };
    return s;
  };

  it('袋が1行目、挽き方が2行目と3行目、袋がもう1行4行目のとき、名前は 袋、挽き方 の順で、袋の候補は1行目、4行目の順', () => {
    const s = rows();
    expect(validateMenu(s)).toStrictEqual([]);
    expect(build(s).catalog.orderChoices).toStrictEqual([
      {
        name: '袋',
        values: [
          { id: 'o1a2b3c4d', value: '袋なし', fee: 0 },
          { id: 'o4a2b3c4d', value: '袋あり', fee: 30 },
        ],
      },
      {
        name: '挽き方',
        values: [
          { id: 'o2a2b3c4d', value: '豆のまま', fee: 0 },
          { id: 'o3a2b3c4d', value: '中挽き', fee: 50 },
        ],
      },
    ]);
  });

  it('最初に出てくる行が有効でなくても、その行で順を数える（袋が1行目で無効、挽き方、袋が3行目で有効）', () => {
    const s = baseSheets();
    s.orderChoices = {
      rows: [
        orderChoiceRow('o1a2b3c4d', '袋', '袋なし', null, false),
        orderChoiceRow('o2a2b3c4d', '挽き方', '豆のまま', null),
        orderChoiceRow('o3a2b3c4d', '袋', '袋あり', 30),
      ],
      rowNumbers: [2, 3, 4],
    };
    expect(build(s).catalog.orderChoices).toStrictEqual([
      { name: '袋', values: [{ id: 'o3a2b3c4d', value: '袋あり', fee: 30 }] },
      { name: '挽き方', values: [{ id: 'o2a2b3c4d', value: '豆のまま', fee: 0 }] },
    ]);
  });
});

// #110
describe('シナリオ: 有効な候補がない選択肢はメニューに入らない', () => {
  it('袋の行が1行あり、有効がオフなら、袋はメニューに入らず、挽き方だけが入る', () => {
    const s = withGrind(baseSheets());
    addRow(s.orderChoices, 5, orderChoiceRow('o6a2b3c4d', '袋', '袋なし', null, false));
    expect(validateMenu(s)).toStrictEqual([]);
    expect(build(s).catalog.orderChoices.map((o) => o.name)).toStrictEqual(['挽き方']);
  });

  it('すべての行が有効でないとき、orderChoices は空の配列', () => {
    const s = withGrind(baseSheets());
    for (const r of s.orderChoices.rows) r.enabled = false;
    expect(build(s).catalog.orderChoices).toStrictEqual([]);
  });

  it('注文時の選択肢タブが見出しの行だけ（初期の状態）でも、公開は止まらず orderChoices は空', () => {
    const s = baseSheets();
    expect(validateMenu(s)).toStrictEqual([]);
    expect(build(s).catalog.orderChoices).toStrictEqual([]);
  });
});

describe('送料無料になる豆代は、受け取り方法に入る', () => {
  it('空は null、3000 は 3000、0 は 0（常に送料無料）のまま入る', () => {
    const s = baseSheets();
    patch(s.deliveries, 3, { freeShippingFrom: 3000 });
    expect(build(s).catalog.deliveries.map((d) => d.freeShippingFrom)).toStrictEqual([null, 3000]);
    patch(s.deliveries, 3, { freeShippingFrom: 0 });
    expect(build(s).catalog.deliveries.map((d) => d.freeShippingFrom)).toStrictEqual([null, 0]);
  });
});

// #110
describe('シナリオ: 公開するメニューには、使われている足したアイコンだけが入る', () => {
  /** 豆 A（エチオピア、2行目）が 追加_ゲイシャ を使う。追加_季節 はどの豆もカテゴリも使わない。 */
  const gesha = () => {
    const s = withAddedIcons(baseSheets());
    patch(s.products, 2, { icon: '追加_ゲイシャ' });
    return s;
  };

  it('足したアイコン「ゲイシャ」と「季節」があり、豆が「ゲイシャ」だけを使うと、addedIcons は 追加_ゲイシャ だけ', () => {
    const s = gesha();
    expect(validateMenu(s)).toStrictEqual([]);
    expect(build(s).catalog.addedIcons).toStrictEqual({ 追加_ゲイシャ: PNG });
  });

  it('デザイナーのアイコンセットのアイコンは、addedIcons に入らない（豆が 果物_みかん を使う）', () => {
    const s = gesha();
    s.iconCandidates = ['果物_みかん'];
    patch(s.products, 5, { icon: '果物_みかん' });
    const { catalog } = build(s);
    expect(Object.keys(catalog.addedIcons)).toStrictEqual(['追加_ゲイシャ']);
    expect(catalog.products.find((p) => p.id === BEAN.kenya)?.icon).toBe('果物_みかん');
  });

  it('カテゴリが使う足したアイコンも入る', () => {
    const s = withAddedIcons(baseSheets());
    patch(s.categories, 2, { icon: '追加_季節' });
    expect(Object.keys(build(s).catalog.addedIcons)).toStrictEqual(['追加_季節']);
  });

  it('豆 A と豆 B が同じアイコンを使っても、1つだけ入る', () => {
    const s = gesha();
    patch(s.products, 5, { icon: '追加_ゲイシャ' });
    expect(Object.keys(build(s).catalog.addedIcons)).toStrictEqual(['追加_ゲイシャ']);
  });

  it('使うのが非表示の豆だけのときは入らない', () => {
    const s = withAddedIcons(baseSheets());
    patch(s.products, 5, { icon: '追加_季節', visible: false });
    expect(build(s).catalog.addedIcons).toStrictEqual({});
  });

  it('アイコンタブが見出しの行だけ（初期の状態）なら、addedIcons は空のオブジェクト', () => {
    expect(build(baseSheets()).catalog.addedIcons).toStrictEqual({});
  });

  it('入る順は、アイコンタブの行の順（使う順ではない）', () => {
    const s = withAddedIcons(baseSheets());
    patch(s.products, 2, { icon: '追加_季節' });
    patch(s.products, 5, { icon: '追加_ゲイシャ' });
    expect(Object.keys(build(s).catalog.addedIcons)).toStrictEqual(['追加_ゲイシャ', '追加_季節']);
  });

  it('画像の id と更新番号は入らず、画像（data URL）だけが入る', () => {
    const s = gesha();
    patch(s.addedIcons, 2, { image: pngOf(100) });
    expect(build(s).catalog.addedIcons).toStrictEqual({ 追加_ゲイシャ: pngOf(100) });
  });
});

describe('注文時の選択肢とアイコンの誤りがある入力は、メニューを作らない', () => {
  it('同じ選択肢の名前に同じ候補の行が2つあると、検証の誤りの例外になる', () => {
    const s = withGrind(baseSheets());
    addRow(s.orderChoices, 5, orderChoiceRow('o7a2b3c4d', '挽き方', '中挽き', 60));
    const errors = validateMenu(s);
    expect(errors).toHaveLength(1);
    expect(() => build(s)).toThrow(errors[0]!.message);
  });

  it('足したアイコンの画像の形が正しくないと、検証の誤りの例外になる', () => {
    const s = withAddedIcons(baseSheets());
    patch(s.addedIcons, 2, { image: 'data:image/gif;base64,AAAA' });
    expect(() => build(s)).toThrow(/画像の形が正しくありません/);
  });
});

describe('注文時の選択肢と足したアイコンの行は、使わない欄を持たずにメニューへ写る', () => {
  it('addedIconRow を使った行から作ったメニューにも、アイコンの行の id と revision が入らない', () => {
    const s = baseSheets();
    s.addedIcons = {
      rows: [addedIconRow(ICON.gesha, '追加_ゲイシャ')],
      rowNumbers: [2],
    };
    s.orderChoices = {
      rows: [orderChoiceRow(ORDER_CHOICE.plain, '挽き方', '豆のまま', null)],
      rowNumbers: [2],
    };
    patch(s.products, 2, { icon: '追加_ゲイシャ' });
    expect(JSON.stringify(build(s).catalog)).not.toContain(ICON.gesha);
  });
});
