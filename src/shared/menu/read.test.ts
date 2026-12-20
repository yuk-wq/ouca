// シートの値の読み取り readMenuSheets（Issue #18 のシナリオ、T3-3 の決定 D3）。
// 入力は、セルの表示の文字（getDisplayValues）の2次元配列。添字0がシートの1行目。
import { describe, expect, it } from 'vitest';
import { emptyRaw, headerRowOf, rawRowOf } from '../../../test/helpers/menu-fixtures';
import { readMenuSheets } from './read';
import type { RawMenuSheets } from './types';

const withTab = <K extends keyof RawMenuSheets>(key: K, rows: RawMenuSheets[K]): RawMenuSheets => ({
  ...emptyRaw(),
  [key]: rows,
});

const categoryRaw = (cells: Record<string, unknown>) => rawRowOf('categories', cells);
const readCategories = (...rows: unknown[][]) =>
  readMenuSheets(withTab('categories', [headerRowOf('categories'), ...rows])).categories;
const readProducts = (...rows: unknown[][]) =>
  readMenuSheets(withTab('products', [headerRowOf('products'), ...rows])).products;

describe('シナリオ: セルの表示の文字が、行の型に直る', () => {
  it('豆の行は、数の欄は数、チェックボックスは真偽、空欄は値なしになり、文字は前後の空白を取り除く', () => {
    const { rows, rowNumbers } = readProducts(
      rawRowOf('products', {
        id: 'b3n8x1c5d',
        visible: 'TRUE',
        discontinued: 'FALSE',
        soldOut: 'true',
        isNew: '',
        category: 'STANDARD',
        name: '　ケニア　',
        icon: '',
        emoji: '☕',
        tags: 'フルーティー',
        description: '1行目\n2行目',
        price100g: '500',
        values: '{"i2r4t6y8u":4}',
        revision: '3',
      }),
    );
    expect(rowNumbers).toEqual([2]);
    expect(rows).toStrictEqual([
      {
        id: 'b3n8x1c5d',
        visible: true,
        discontinued: false,
        soldOut: true,
        isNew: false,
        category: 'STANDARD',
        name: 'ケニア',
        icon: '',
        emoji: '☕',
        tags: 'フルーティー',
        description: '1行目\n2行目',
        price100g: 500,
        valuesText: '{"i2r4t6y8u":4}',
        revision: 3,
      },
    ]);
  });

  it.each([
    ['500', 500],
    ['0', 0],
    ['', null],
    ['　', null],
    [' 12 ', 12],
    ['1.5', 1.5],
    ['-1', -1],
    ['+3', 3],
    ['.5', 0.5],
    ['5.', 5],
  ])('数の欄の文字 %j は、数または値なし（%j）として読む', (text, expected) => {
    expect(readCategories(categoryRaw({ name: 'A', price100g: text })).rows[0]?.price100g).toBe(
      expected,
    );
  });

  it.each(['¥500', '500円', '1e3', '５００', 'abc', '-', '.', '0x10'])(
    '数として読めない文字 %j は、検証が知らせられるように文字のまま残る',
    (text) => {
      expect(readCategories(categoryRaw({ name: 'A', price100g: text })).rows[0]?.price100g).toBe(
        text,
      );
    },
  );

  describe('桁区切りの書式が付いた数の欄（#166）', () => {
    it.each([
      ['1,200', 1200],
      [' 1,200　', 1200],
      ['12,345', 12345],
      ['1,234,567', 1234567],
      ['-1,000', -1000],
      ['+1,000', 1000],
      ['1,234.5', 1234.5],
    ])('3桁ごとに半角のカンマで区切った文字 %j は、数 %j として読む', (text, expected) => {
      expect(readCategories(categoryRaw({ name: 'A', price100g: text })).rows[0]?.price100g).toBe(
        expected,
      );
    });

    it.each([
      '1,2',
      '1,20',
      '12,00',
      '1,2345',
      '1234,567',
      ',200',
      '1,',
      '1,,200',
      '¥1,200',
      '1，200',
    ])('区切りの位置が3桁ごとでない文字や、ほかの字が付いた文字 %j は、文字のまま残る', (text) => {
      expect(readCategories(categoryRaw({ name: 'A', price100g: text })).rows[0]?.price100g).toBe(
        text,
      );
    });
  });

  it('数として読めない文字は、前後の空白を取り除いた文字のまま渡す', () => {
    expect(
      readCategories(categoryRaw({ name: 'A', price100g: '　 ¥500 ' })).rows[0]?.price100g,
    ).toBe('¥500');
  });

  it.each([
    ['TRUE', true],
    ['true', true],
    [' True　', true],
    ['FALSE', false],
    ['', false],
    ['yes', false],
    ['1', false],
    ['はい', false],
    ['TRUE!', false],
  ])('チェックボックスの文字 %j は、真偽 %j として読む', (text, expected) => {
    expect(readCategories(categoryRaw({ name: 'A', decaf: text })).rows[0]?.decaf).toBe(expected);
  });

  it('項目、並べ替えの union の欄（種類、表示のしかた、向き）は、候補にない文字も文字のまま渡す', () => {
    const items = readMenuSheets(
      withTab('items', [
        headerRowOf('items'),
        rawRowOf('items', { name: '焙煎度', kind: '段階評価', display: 'ドット', levels: '7' }),
        rawRowOf('items', { name: '謎', kind: ' 謎の種類 ', display: 'バー', levels: 'なな' }),
      ]),
    ).items.rows;
    expect(items.map((r) => [r.kind, r.display, r.levels])).toEqual([
      ['段階評価', 'ドット', 7],
      ['謎の種類', 'バー', 'なな'],
    ]);
    const sorts = readMenuSheets(
      withTab('sorts', [
        headerRowOf('sorts'),
        rawRowOf('sorts', { label: 'A', target: '焙煎度', direction: '大きい順' }),
        rawRowOf('sorts', { label: 'B', target: '価格', direction: '上へ' }),
      ]),
    ).sorts.rows;
    expect(sorts.map((r) => r.direction)).toEqual(['大きい順', '上へ']);
  });

  it('区分けのから・まで、受け取り方法の料金も、数の欄として読む', () => {
    const bands = readMenuSheets(
      withTab('bands', [
        headerRowOf('bands'),
        rawRowOf('bands', { item: '焙煎度', name: '浅め', from: '1', to: '' }),
        rawRowOf('bands', { item: '焙煎度', name: '深め', from: '五', to: '7' }),
      ]),
    ).bands.rows;
    expect(bands.map((r) => [r.from, r.to])).toEqual([
      [1, null],
      ['五', 7],
    ]);
    const deliveries = readMenuSheets(
      withTab('deliveries', [
        headerRowOf('deliveries'),
        rawRowOf('deliveries', { name: '手渡し', fee: '0', enabled: 'TRUE' }),
        rawRowOf('deliveries', { name: '郵送', fee: '三百', enabled: 'FALSE' }),
      ]),
    ).deliveries.rows;
    expect(deliveries.map((r) => [r.fee, r.enabled])).toEqual([
      [0, true],
      ['三百', false],
    ]);
  });

  it('項目、区分け、絞り込み、並べ替え、受け取り方法、文言の行も、定義の欄名で読む', () => {
    const raw: RawMenuSheets = {
      ...emptyRaw(),
      items: [
        headerRowOf('items'),
        rawRowOf('items', {
          id: 'i2r4t6y8u',
          name: '焙煎度',
          kind: '段階評価',
          levels: '7',
          endLow: '浅',
          endHigh: '深',
          display: 'ドット',
          group: '',
          onCard: 'TRUE',
          onDetail: 'FALSE',
          revision: '1',
        }),
      ],
      bands: [
        headerRowOf('bands'),
        rawRowOf('bands', { id: 'r1a2s3a4m', item: '焙煎度', name: '浅め', from: '1', to: '2' }),
      ],
      filters: [
        headerRowOf('filters'),
        rawRowOf('filters', {
          id: 'f1a2j3w4i',
          label: '味わい',
          target: '味わい',
          enabled: 'TRUE',
        }),
      ],
      sorts: [
        headerRowOf('sorts'),
        rawRowOf('sorts', {
          id: 's2a3s4a5k',
          label: '浅煎りから',
          target: '焙煎度',
          direction: '小さい順',
          enabled: 'TRUE',
          revision: '2',
        }),
      ],
      deliveries: [
        headerRowOf('deliveries'),
        rawRowOf('deliveries', {
          id: 'd2y3s4o5u',
          name: '郵送',
          fee: '300',
          description: '住所は LINE',
          enabled: 'TRUE',
        }),
      ],
      texts: [
        headerRowOf('texts'),
        rawRowOf('texts', { place: '見出し', text: 'COFFEE', revision: '4' }),
      ],
    };
    const r = readMenuSheets(raw);
    expect(r.items.rows).toStrictEqual([
      {
        id: 'i2r4t6y8u',
        name: '焙煎度',
        kind: '段階評価',
        levels: 7,
        endLow: '浅',
        endHigh: '深',
        display: 'ドット',
        group: '',
        onCard: true,
        onDetail: false,
        revision: 1,
      },
    ]);
    expect(r.bands.rows).toStrictEqual([
      { id: 'r1a2s3a4m', item: '焙煎度', name: '浅め', from: 1, to: 2, revision: 0 },
    ]);
    expect(r.filters.rows).toStrictEqual([
      { id: 'f1a2j3w4i', label: '味わい', target: '味わい', enabled: true, revision: 0 },
    ]);
    expect(r.sorts.rows).toStrictEqual([
      {
        id: 's2a3s4a5k',
        label: '浅煎りから',
        target: '焙煎度',
        direction: '小さい順',
        enabled: true,
        revision: 2,
      },
    ]);
    expect(r.deliveries.rows).toStrictEqual([
      {
        id: 'd2y3s4o5u',
        name: '郵送',
        fee: 300,
        freeShippingFrom: null,
        description: '住所は LINE',
        enabled: true,
        revision: 0,
      },
    ]);
    expect(r.texts.rows).toStrictEqual([{ place: '見出し', text: 'COFFEE', revision: 4 }]);
  });
});

describe('シナリオ: 更新番号とチェックボックスの空欄は、0 とオフとして読む', () => {
  it('シートで直接足した豆の行は、更新番号 0、表示オフになる', () => {
    const { rows } = readProducts(
      rawRowOf('products', { name: 'ケニア', category: 'STANDARD', visible: '', revision: '' }),
    );
    expect(rows[0]?.revision).toBe(0);
    expect(rows[0]?.visible).toBe(false);
  });

  it.each([
    ['5', 5],
    ['0', 0],
    ['', 0],
    ['-1', 0],
    ['1.5', 0],
    ['abc', 0],
  ])('更新番号の文字 %j は %j として読む（0以上の整数でなければ 0）', (text, expected) => {
    expect(readCategories(categoryRaw({ name: 'A', revision: text })).rows[0]?.revision).toBe(
      expected,
    );
  });
});

describe('シナリオ: 空の行は飛ばし、行の番号はシートのままにする', () => {
  const blank = headerRowOf('products').map(() => '');

  it('すべて空の行と空白だけの行を飛ばし、残した行の番号はシートの行の番号のままである', () => {
    const { rows, rowNumbers } = readProducts(
      rawRowOf('products', { name: 'エチオピア' }),
      blank,
      headerRowOf('products').map(() => '　 '),
      rawRowOf('products', { name: 'ケニア' }),
    );
    expect(rows.map((r) => r.name)).toEqual(['エチオピア', 'ケニア']);
    expect(rowNumbers).toEqual([2, 5]);
  });

  it('更新番号だけが入った行と、チェックボックスが FALSE だけの行は、空の行として飛ばす', () => {
    const { rowNumbers } = readProducts(
      rawRowOf('products', { revision: '5' }),
      rawRowOf('products', { visible: 'FALSE' }),
      rawRowOf('products', { name: 'ケニア' }),
    );
    expect(rowNumbers).toEqual([4]);
  });

  it('ID だけが入った行と、チェックボックスが TRUE だけの行は、空の行にしない', () => {
    const { rowNumbers } = readProducts(
      rawRowOf('products', { id: 'b3n8x1c5d' }),
      rawRowOf('products', { visible: 'TRUE' }),
    );
    expect(rowNumbers).toEqual([2, 3]);
  });

  it('文言、設定の空の行も飛ばし、選択肢の空の列と空のセルも飛ばして、行の番号を保つ', () => {
    const r = readMenuSheets({
      ...emptyRaw(),
      texts: [
        headerRowOf('texts'),
        rawRowOf('texts', { place: '見出し', text: 'A' }),
        ['', '', ''],
        rawRowOf('texts', { place: '完了の文', text: '' }),
      ],
      settings: [
        headerRowOf('settings'),
        ['受付中', 'TRUE', '', ''],
        ['', '', '', ''],
        ['刻みg', '50', '', ''],
      ],
    });
    expect(r.texts.rowNumbers).toEqual([2, 4]);
    expect(r.settings.rowNumbers).toEqual([2, 4]);
  });
});

describe('見出しが見つからない列、見出しの順、行の長さ', () => {
  it('見出しが見つからない列は、全行を空として読む（必須の列なら検証が空です と知らせる）', () => {
    const header = headerRowOf('categories').filter((h) => h !== '名前');
    const r = readMenuSheets(
      withTab('categories', [header, ['c1s2t3d4a', '500', 'FALSE', '', '', 'FALSE', '0']]),
    ).categories;
    expect(r.rows[0]?.name).toBe('');
    expect(r.rows[0]?.price100g).toBe(500);
    expect(r.rowNumbers).toEqual([2]);
  });

  it('見出しの前後の空白を取り除いて列を探し、見出しの順が定義と違っても読める', () => {
    const header = ['　100g価格 ', '名前'];
    const r = readMenuSheets(withTab('categories', [header, ['500', 'STANDARD']])).categories;
    expect(r.rows[0]?.price100g).toBe(500);
    expect(r.rows[0]?.name).toBe('STANDARD');
  });

  it('行の長さが足りないとき（右端の空のセルが省かれたとき）は、足りないセルを空として読む', () => {
    const r = readCategories(['c1s2t3d4a', 'STANDARD']);
    expect(r.rows[0]).toStrictEqual({
      id: 'c1s2t3d4a',
      name: 'STANDARD',
      price100g: null,
      decaf: false,
      icon: '',
      description: '',
      discontinued: false,
      revision: 0,
    });
  });

  it('文字でない値（数、真偽、null、undefined）が来ても、例外にせず文字に直して読む', () => {
    const r = readCategories(
      categoryRaw({
        id: null,
        name: 123,
        price100g: 500,
        decaf: true,
        icon: undefined,
        description: { a: 1 },
        discontinued: false,
        revision: 2,
      }),
    );
    expect(r.rows[0]).toMatchObject({
      id: '',
      name: '123',
      price100g: 500,
      decaf: true,
      icon: '',
      discontinued: false,
      revision: 2,
    });
    expect(typeof r.rows[0]?.description).toBe('string');
  });

  it('見出しだけのタブ、空の配列のタブ、タブの欠けた入力は、行を0行として読む', () => {
    const empty = readMenuSheets(emptyRaw());
    expect(empty.products.rows).toEqual([]);
    expect(empty.products.rowNumbers).toEqual([]);
    expect(empty.settings.rows).toEqual([]);
    expect(empty.options).toEqual([]);
    const r = readMenuSheets({ ...emptyRaw(), products: [], categories: [] });
    expect(r.products.rows).toEqual([]);
    expect(r.categories.rows).toEqual([]);
    expect(() => readMenuSheets({} as never)).not.toThrow();
    expect(readMenuSheets({} as never).items.rows).toEqual([]);
  });

  it('行が配列でない（null、文字、数）ときは、空の行として飛ばす', () => {
    const r = readMenuSheets(
      withTab('products', [
        headerRowOf('products'),
        null as never,
        'abc' as never,
        5 as never,
        rawRowOf('products', { name: 'ケニア' }),
      ]),
    ).products;
    expect(r.rowNumbers).toEqual([5]);
  });

  it('入力の配列を書き換えない', () => {
    const raw = withTab('categories', [
      headerRowOf('categories'),
      categoryRaw({ name: ' A ', price100g: '5' }),
    ]);
    const before = JSON.stringify(raw);
    readMenuSheets(raw);
    expect(JSON.stringify(raw)).toBe(before);
  });
});

describe('設定タブの読み取り', () => {
  const settingRaw = (rows: unknown[][]) =>
    readMenuSheets(withTab('settings', [headerRowOf('settings'), ...rows])).settings;

  it('設定名、値、更新番号の行として読み、値は設定の入力の種類（数、チェックボックス、文字）で読む', () => {
    const { rows, rowNumbers } = settingRaw([
      ['受付中', 'TRUE', '説明', '2'],
      ['受付停止の文言', '  停止中  ', '', ''],
      ['種類数の上限', '3', '', ''],
      ['合計の上限g', '', '', ''],
      ['刻みg', 'abc', '', ''],
      ['集計の期間', '直近4週', '', ''],
      ['お気に入りを使う', '', '', ''],
    ]);
    expect(rowNumbers).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(rows).toStrictEqual([
      { name: '受付中', value: true, revision: 2 },
      { name: '受付停止の文言', value: '停止中', revision: 0 },
      { name: '種類数の上限', value: 3, revision: 0 },
      { name: '合計の上限g', value: null, revision: 0 },
      { name: '刻みg', value: 'abc', revision: 0 },
      { name: '集計の期間', value: '直近4週', revision: 0 },
      { name: 'お気に入りを使う', value: false, revision: 0 },
    ]);
  });

  it('数の設定の値も、3桁ごとに半角のカンマで区切った文字を数として読む（#166）', () => {
    const { rows } = settingRaw([
      ['合計の上限g', '1,000', '', ''],
      ['刻みg', '1,0', '', ''],
    ]);
    expect(rows.map((r) => r.value)).toStrictEqual([1000, '1,0']);
  });

  it('設定名が一覧にない行は無視する。行の番号はシートのままにする', () => {
    const { rows, rowNumbers } = settingRaw([
      ['謎の設定', 'x', '', ''],
      ['刻みg', '50', '', ''],
    ]);
    expect(rows.map((r) => r.name)).toEqual(['刻みg']);
    expect(rowNumbers).toEqual([3]);
  });

  it('設定名の前後の空白を取り除いて、一覧と照合する', () => {
    const { rows } = settingRaw([['　刻みg ', '50', '', '']]);
    expect(rows.map((r) => r.name)).toEqual(['刻みg']);
  });

  it('同じ設定名の行は、どちらも残す（重なりは検証が知らせる）', () => {
    const { rows, rowNumbers } = settingRaw([
      ['案内文', 'A', '', ''],
      ['案内文', 'B', '', ''],
    ]);
    expect(rows.map((r) => r.value)).toEqual(['A', 'B']);
    expect(rowNumbers).toEqual([2, 3]);
  });
});

describe('選択肢タブの読み取り', () => {
  const optionsRaw = (rows: unknown[][]) => readMenuSheets(withTab('options', rows)).options;

  it('列ごとに、1行目を項目名、2行目を更新番号、3行目から下を候補として読む。空のセルは飛ばし、行の番号は保つ', () => {
    const r = optionsRaw([
      ['味わい', '産地', '', '焙煎'],
      ['3', '', '5', ''],
      ['ナッツ', 'ブラジル', 'x', ''],
      ['　ベリー ', '', '', ''],
      ['', 'ペルー', '', ''],
    ]);
    expect(r).toStrictEqual([
      {
        item: '味わい',
        columnNumber: 1,
        options: [
          { value: 'ナッツ', row: 3 },
          { value: 'ベリー', row: 4 },
        ],
        revision: 3,
        revisionNotNumber: false,
      },
      {
        item: '産地',
        columnNumber: 2,
        options: [
          { value: 'ブラジル', row: 3 },
          { value: 'ペルー', row: 5 },
        ],
        revision: 0,
        revisionNotNumber: false,
      },
      {
        item: '焙煎',
        columnNumber: 4,
        options: [],
        revision: 0,
        revisionNotNumber: false,
      },
    ]);
  });

  it('項目名が空の列は、候補があっても飛ばす', () => {
    const r = optionsRaw([
      ['', '味わい'],
      ['', '1'],
      ['x', 'ナッツ'],
    ]);
    expect(r.map((c) => [c.item, c.columnNumber])).toEqual([['味わい', 2]]);
  });

  it.each([
    ['', 0, false],
    ['3', 3, false],
    ['0', 0, false],
    ['-2', 0, false],
    ['1.5', 0, false],
    ['ナッツ', 0, true],
  ])(
    '2行目が %j のとき、更新番号は %j で、数でない文字だったかは %j',
    (text, revision, notNumber) => {
      const c = optionsRaw([['味わい'], [text]])[0];
      expect(c?.revision).toBe(revision);
      expect(c?.revisionNotNumber).toBe(notNumber);
    },
  );

  it('見出しだけ、2行目までのタブ、空の配列は、候補なしの列、または列なしとして読む', () => {
    expect(optionsRaw([])).toEqual([]);
    expect(optionsRaw([['味わい']])[0]?.options).toEqual([]);
    expect(optionsRaw([['味わい'], ['2']])[0]?.options).toEqual([]);
  });
});
