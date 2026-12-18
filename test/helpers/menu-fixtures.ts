// 公開時の検証と読み取りのテストの入力（T3-3。#18）。ダミーデータだけを使う。
// baseSheets は validation.md §2.1 の「例の内容」の表のとおりで、誤りがない。
// 例ごとに「変える欄」だけを patch、addRow、removeRow、setValues で変える。
import { MENU_TABS, TABS, type MenuTabKey } from '../../src/server/sheets/schema';
import type {
  MenuSheets,
  OptionSheetColumn,
  RawMenuSheets,
  SheetRows,
} from '../../src/shared/menu/types';
import type { ValidatedTab, ValidationError } from '../../src/shared/types';

export const BEAN = { ethiopia: 'b3n8x1c5d', kenya: 'b7k2m9q4x' } as const;
export const ITEM = {
  roast: 'i2r4t6y8u',
  acid: 'i3q5w7e9r',
  taste: 'i4m6n8b1v',
  origin: 'i5c7x9z2l',
  organic: 'i6k8j1h3g',
} as const;
export const CATEGORY = {
  standard: 'c1s2t3d4a',
  special: 'c2p3c4a5l',
  limited: 'c3l4m5t6d',
} as const;
export const DELIVERY = { hand: 'd1h2n3d4r', post: 'd2y3s4o5u' } as const;
export const BAND = { light: 'r1a2s3a4m', dark: 'r2f5k6a7m' } as const;
export const FILTER = { taste: 'f1a2j3w4i', roast: 'f2r3s4t5k' } as const;
export const SORT = { recommended: 's1o2s3u4m', light: 's2a3s4a5k', cheap: 's3p4r5c6e' } as const;
/** 注文時の選択肢の行の ID（validation.md §2.1。挽き方の豆のまま、中挽き、細挽き）。 */
export const ORDER_CHOICE = { plain: 'o3k5m7n9p', medium: 'o4l6n8q1r', fine: 'o5m7p9s2t' } as const;
/** 足したアイコンの行の ID（validation.md §2.1。追加_ゲイシャ、追加_季節）。 */
export const ICON = { gesha: 'a3k5m7n9p', season: 'a4l6n8q1r' } as const;
/** 形に合う短い画像（data URL。validation.md §2.12 の例）。 */
export const PNG = 'data:image/png;base64,iVBORw0KGgo=';
/** 頭を含めて length 字の、形に合う画像。 */
export const pngOf = (length: number): string => {
  const head = 'data:image/png;base64,';
  if (length < head.length + 1) throw new Error('画像の字数が短すぎる');
  return head + 'A'.repeat(length - head.length);
};

const emptyBean = {
  visible: true,
  discontinued: false,
  soldOut: false,
  isNew: false,
  icon: '',
  emoji: '',
  tags: '',
  description: '',
  price100g: null,
  revision: 0,
} as const;

const BASE_VALUES_TEXT = JSON.stringify({ [ITEM.roast]: 4, [ITEM.acid]: 3 });

const scale = (
  id: string,
  name: string,
  levels: number,
  display: string,
  group: string,
): MenuSheets['items']['rows'][number] => ({
  id,
  name,
  kind: '段階評価',
  levels,
  endLow: '弱',
  endHigh: '強',
  display,
  group,
  onCard: true,
  onDetail: true,
  revision: 0,
});

const choice = (id: string, name: string, kind: string): MenuSheets['items']['rows'][number] => ({
  id,
  name,
  kind,
  levels: null,
  endLow: '',
  endHigh: '',
  display: 'チップ',
  group: '',
  onCard: false,
  onDetail: true,
  revision: 0,
});

/** 設定の行（設定名と並びは SETTING_ROWS と同じ。2行目から）。 */
const SETTING_VALUES: [string, MenuSheets['settings']['rows'][number]['value']][] = [
  ['受付中', true],
  ['受付停止の文言', '受付を停止しています'],
  ['お知らせ', ''],
  ['案内文', '注文の前にお読みください'],
  ['種類数の上限', 3],
  ['合計の上限g', 450],
  ['1種類の最小g', 100],
  ['1種類の上限g', 300],
  ['刻みg', 50],
  ['1杯あたりg', 15],
  ['お気に入りを使う', true],
  ['集計の期間', '全期間'],
  ['通知先メール', ''],
];

/** 誤りのない入力（validation.md §2.1 の表）。呼ぶたびに新しいオブジェクトを返す。 */
export function baseSheets(): MenuSheets {
  const product = (id: string, name: string) => ({
    id,
    ...emptyBean,
    category: 'STANDARD',
    name,
    valuesText: BASE_VALUES_TEXT,
  });
  return {
    products: {
      rows: [product(BEAN.ethiopia, 'エチオピア'), product(BEAN.kenya, 'ケニア')],
      rowNumbers: [2, 5],
    },
    settings: {
      rows: SETTING_VALUES.map(([name, value]) => ({ name, value, revision: 0 })),
      rowNumbers: SETTING_VALUES.map((_, i) => i + 2),
    },
    categories: {
      rows: [
        {
          id: CATEGORY.standard,
          name: 'STANDARD',
          price100g: 500,
          decaf: false,
          icon: '',
          description: '',
          discontinued: false,
          revision: 0,
        },
        {
          id: CATEGORY.special,
          name: 'SPECIAL',
          price100g: 600,
          decaf: false,
          icon: '',
          description: '',
          discontinued: false,
          revision: 0,
        },
        {
          id: CATEGORY.limited,
          name: 'LIMITED',
          price100g: 700,
          decaf: false,
          icon: '',
          description: '',
          discontinued: true,
          revision: 0,
        },
      ],
      rowNumbers: [2, 3, 4],
    },
    deliveries: {
      rows: [
        {
          id: DELIVERY.hand,
          name: '手渡し',
          fee: 0,
          freeShippingFrom: null,
          description: '',
          enabled: true,
          revision: 0,
        },
        {
          id: DELIVERY.post,
          name: '郵送',
          fee: 300,
          freeShippingFrom: null,
          description: '',
          enabled: true,
          revision: 0,
        },
      ],
      rowNumbers: [2, 3],
    },
    // 注文時の選択肢とアイコンの2つのタブは、基準では見出しの行だけ（初期の状態）。行は withGrind、withAddedIcons で足す
    orderChoices: { rows: [], rowNumbers: [] },
    addedIcons: { rows: [], rowNumbers: [] },
    items: {
      rows: [
        scale(ITEM.roast, '焙煎度', 7, 'ドット', ''),
        scale(ITEM.acid, '酸味', 5, '豆アイコン', '味のバランス'),
        choice(ITEM.taste, '味わい', '選択式（複数選択）'),
        choice(ITEM.origin, '産地', '選択式（単一選択）'),
        { ...choice(ITEM.organic, 'オーガニック', '有無'), display: '' },
      ],
      rowNumbers: [2, 3, 4, 5, 6],
    },
    options: [
      {
        item: '味わい',
        columnNumber: 1,
        options: [
          { value: 'ナッツ', row: 3 },
          { value: 'ベリー', row: 4 },
        ],
        revision: 0,
        revisionNotNumber: false,
      },
      {
        item: '産地',
        columnNumber: 2,
        options: [{ value: 'ブラジル', row: 3 }],
        revision: 0,
        revisionNotNumber: false,
      },
    ],
    bands: {
      rows: [
        { id: BAND.light, item: '焙煎度', name: '浅め', from: 1, to: 2, revision: 0 },
        { id: BAND.dark, item: '焙煎度', name: '深め', from: 5, to: 7, revision: 0 },
      ],
      rowNumbers: [3, 4],
    },
    filters: {
      rows: [
        { id: FILTER.taste, label: '味わい', target: '味わい', enabled: true, revision: 0 },
        { id: FILTER.roast, label: '焙煎度', target: '焙煎度', enabled: true, revision: 0 },
      ],
      rowNumbers: [2, 4],
    },
    sorts: {
      rows: [
        {
          id: SORT.recommended,
          label: 'おすすめ順',
          target: 'おすすめ順',
          direction: '',
          enabled: true,
          revision: 0,
        },
        {
          id: SORT.light,
          label: '浅煎りから',
          target: '焙煎度',
          direction: '小さい順',
          enabled: true,
          revision: 0,
        },
        {
          id: SORT.cheap,
          label: '価格が安い順',
          target: '価格',
          direction: '小さい順',
          enabled: true,
          revision: 0,
        },
      ],
      rowNumbers: [2, 3, 4],
    },
    texts: {
      rows: [
        { place: '見出し', text: 'COFFEE MENU', revision: 0 },
        { place: 'タグライン', text: '丁寧に焙煎した豆', revision: 0 },
        { place: '注文ボタン', text: 'この内容で注文する', revision: 0 },
      ],
      rowNumbers: [2, 3, 4],
    },
    iconCandidates: [],
  };
}

// ---------------------------------------------------------------------------
// 注文時の選択肢とアイコンの行（validation.md §2.1 の表）
// ---------------------------------------------------------------------------

type OrderChoiceSheetRow = MenuSheets['orderChoices']['rows'][number];
type AddedIconSheetRow = MenuSheets['addedIcons']['rows'][number];

/** 注文時の選択肢の行。有効の既定はオン、更新番号は 0。 */
export const orderChoiceRow = (
  id: string,
  name: string,
  value: string,
  fee: OrderChoiceSheetRow['fee'],
  enabled = true,
): OrderChoiceSheetRow => ({ id, name, value, fee, enabled, revision: 0 });

/** 足したアイコンの行。画像の既定は形に合う短い値。 */
export const addedIconRow = (id: string, name: string, image = PNG): AddedIconSheetRow => ({
  id,
  name,
  image,
  revision: 0,
});

/** 注文時の選択肢タブに、挽き方の3行（2〜4行目）を入れる。豆のまま（料金は空）、中挽き（50）、細挽き（50、有効がオフ）。 */
export function withGrind(sheets: MenuSheets): MenuSheets {
  sheets.orderChoices = {
    rows: [
      orderChoiceRow(ORDER_CHOICE.plain, '挽き方', '豆のまま', null),
      orderChoiceRow(ORDER_CHOICE.medium, '挽き方', '中挽き', 50),
      orderChoiceRow(ORDER_CHOICE.fine, '挽き方', '細挽き', 50, false),
    ],
    rowNumbers: [2, 3, 4],
  };
  return sheets;
}

/** アイコンタブに、足したアイコン 追加_ゲイシャ（2行目）と 追加_季節（3行目）を入れる。 */
export function withAddedIcons(sheets: MenuSheets): MenuSheets {
  sheets.addedIcons = {
    rows: [addedIconRow(ICON.gesha, '追加_ゲイシャ'), addedIconRow(ICON.season, '追加_季節')],
    rowNumbers: [2, 3],
  };
  return sheets;
}

// ---------------------------------------------------------------------------
// 変える欄だけを変える
// ---------------------------------------------------------------------------

export function rowOf<R>(sheet: SheetRows<R>, row: number): R {
  const i = sheet.rowNumbers.indexOf(row);
  const r = sheet.rows[i];
  if (i < 0 || r === undefined) throw new Error(`${row}行目がない`);
  return r;
}

/** 行の欄を変える。 */
export function patch<R extends object>(sheet: SheetRows<R>, row: number, over: Partial<R>): void {
  Object.assign(rowOf(sheet, row), over);
}

/** 行を足す（行の番号の昇順を保つ）。 */
export function addRow<R>(sheet: SheetRows<R>, row: number, value: R): void {
  const pairs = sheet.rows.map((r, i) => [sheet.rowNumbers[i] as number, r] as const);
  pairs.push([row, value]);
  pairs.sort((a, b) => a[0] - b[0]);
  sheet.rows = pairs.map((p) => p[1]);
  sheet.rowNumbers = pairs.map((p) => p[0]);
}

export function removeRow<R>(sheet: SheetRows<R>, row: number): void {
  const i = sheet.rowNumbers.indexOf(row);
  if (i < 0) throw new Error(`${row}行目がない`);
  sheet.rows.splice(i, 1);
  sheet.rowNumbers.splice(i, 1);
}

/** 豆の行の「項目の値」を、JSON の文字列に直して入れる。 */
export function setValues(sheets: MenuSheets, row: number, values: unknown): void {
  patch(sheets.products, row, { valuesText: JSON.stringify(values) });
}

/** 焙煎度 4、酸味 3 に、変えたい項目の値を足した JSON のオブジェクト。 */
export const withValues = (extra: Record<string, unknown>): Record<string, unknown> => ({
  [ITEM.roast]: 4,
  [ITEM.acid]: 3,
  ...extra,
});

/** 設定の行（設定名で探す）の値を変える。 */
export function setSetting(
  sheets: MenuSheets,
  name: string,
  value: MenuSheets['settings']['rows'][number]['value'],
): void {
  const i = sheets.settings.rows.findIndex((r) => r.name === name);
  const r = sheets.settings.rows[i];
  if (r === undefined) throw new Error(`設定『${name}』がない`);
  r.value = value;
}

export const settingRowNumber = (sheets: MenuSheets, name: string): number => {
  const i = sheets.settings.rows.findIndex((r) => r.name === name);
  const n = sheets.settings.rowNumbers[i];
  if (n === undefined) throw new Error(`設定『${name}』がない`);
  return n;
};

// ---------------------------------------------------------------------------
// 期待する誤り
// ---------------------------------------------------------------------------

/** 期待する誤り。itemId は、指定したときだけ欄を持つ（項目を指さない誤りには入れない）。 */
export function err(
  tab: ValidatedTab,
  places: [row: number, rowId: string | null][],
  column: string | null,
  message: string,
  itemId?: string,
): ValidationError {
  return {
    tab,
    places: places.map(([row, rowId]) => ({ row, rowId })),
    column,
    ...(itemId === undefined ? {} : { itemId }),
    message,
  };
}

// ---------------------------------------------------------------------------
// MenuSheets から、セルの表示の文字の2次元配列に戻す（readMenuSheets の入力を作る）
// ---------------------------------------------------------------------------

const cellText = (v: unknown): string => {
  if (v === true) return 'TRUE';
  if (v === false) return 'FALSE';
  if (v === null || v === undefined) return '';
  return String(v);
};

const tabDef = (key: MenuTabKey) => {
  const t = TABS.find((x) => x.name === MENU_TABS[key]);
  if (!t) throw new Error(`定義にタブ ${key} がない`);
  return t;
};

/** 見出しの行（定義の順）。 */
export const headerRowOf = (key: MenuTabKey): string[] => tabDef(key).columns.map((c) => c.header);

/** 定義の列の欄名から、検証の入力の行の欄名へ。 */
export const rowFieldOf = (field: string): string => (field === 'values' ? 'valuesText' : field);

/** 行の番号のとおりの位置に行を置く。間の行は空。 */
export function placeRows(header: string[], rows: string[][], rowNumbers: number[]): string[][] {
  const out: string[][] = [header];
  rows.forEach((cells, i) => {
    const n = rowNumbers[i] as number;
    while (out.length < n - 1) out.push(header.map(() => ''));
    out[n - 1] = cells;
  });
  return out;
}

/**
 * T3-5（#110）で足す2つのタブの、セルの表示の文字の配列。タブが schema.ts の MENU_TABS にあるときだけ作る。
 * 実装の前（schema.ts にタブがない間）に、このタブと関係のない既存のテストが、フィクスチャのために落ちないようにする。
 * 実装を依頼する2回目で、この条件を外し、2つのタブを直接書く。
 */
function newTabs(
  make: (key: 'orderChoices' | 'addedIcons') => unknown[][],
): Partial<Pick<RawMenuSheets, 'orderChoices' | 'addedIcons'>> {
  const out: Record<string, unknown[][]> = {};
  for (const key of ['orderChoices', 'addedIcons'] as const)
    if (key in MENU_TABS) out[key] = make(key);
  return out;
}

/** 検証の入力から、セルの表示の文字の配列に戻す。readMenuSheets の逆。 */
export function toRaw(sheets: MenuSheets): RawMenuSheets {
  const table = (key: Exclude<MenuTabKey, 'customers' | 'settings' | 'options'>): string[][] => {
    const def = tabDef(key);
    const sheet = sheets[key] as SheetRows<Record<string, unknown>>;
    return placeRows(
      def.columns.map((c) => c.header),
      sheet.rows.map((r) => def.columns.map((c) => cellText(r[rowFieldOf(c.field)]))),
      sheet.rowNumbers,
    );
  };
  const settingsHeader = headerRowOf('settings');
  const settingCells = sheets.settings.rows.map((r) =>
    settingsHeader.map((h) => {
      const def = tabDef('settings').columns.find((c) => c.header === h);
      if (def?.field === 'name') return r.name;
      if (def?.field === 'value') return cellText(r.value);
      if (def?.field === 'revision') return String(r.revision);
      return '';
    }),
  );
  const width = Math.max(0, ...sheets.options.map((c) => c.columnNumber));
  const optionRows: string[][] = [[], []];
  for (const c of sheets.options) {
    const set = (row: number, value: string) => {
      while (optionRows.length < row) optionRows.push([]);
      const cells = optionRows[row - 1] as string[];
      while (cells.length < width) cells.push('');
      cells[c.columnNumber - 1] = value;
    };
    set(1, c.item);
    set(2, String(c.revision));
    for (const o of c.options) set(o.row, o.value);
  }
  return {
    products: table('products'),
    settings: placeRows(settingsHeader, settingCells, sheets.settings.rowNumbers),
    categories: table('categories'),
    deliveries: table('deliveries'),
    ...newTabs((k) => table(k)),
    items: table('items'),
    options: optionRows,
    bands: table('bands'),
    filters: table('filters'),
    sorts: table('sorts'),
    texts: table('texts'),
  };
}

/** 定義の欄名（field）で書いたセルから、見出しの順のセルの配列を作る。書かない欄は空。 */
export const rawRowOf = (key: MenuTabKey, byField: Record<string, unknown>): unknown[] =>
  tabDef(key).columns.map((c) => byField[c.field] ?? '');

/** どのタブも見出しの行だけ（選択肢タブは空）の入力。1つのタブだけ差し替えて使う。 */
export function emptyRaw(): RawMenuSheets {
  const header = (key: Exclude<MenuTabKey, 'customers' | 'options'>): unknown[][] => [
    headerRowOf(key),
  ];
  return {
    products: header('products'),
    settings: header('settings'),
    categories: header('categories'),
    deliveries: header('deliveries'),
    ...newTabs((k) => header(k)),
    items: header('items'),
    options: [],
    bands: header('bands'),
    filters: header('filters'),
    sorts: header('sorts'),
    texts: header('texts'),
  };
}

export type { OptionSheetColumn };
