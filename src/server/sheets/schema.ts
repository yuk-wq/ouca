// スプレッドシート構成の定義（設計書 §2、T2-2）。タブ、列、入力規則、保護、色を、ここ1か所に置く。
// 初期設定、公開時の検証、列と行の追加は、この定義だけを参照する。
// GAS の API は使わない。データと純粋関数だけを置く。
import type {
  BandRow,
  CategoryRow,
  DeliveryRow,
  FilterRow,
  ItemRow,
  OptionColumn,
  OrderStatus,
  SettingField,
  SortRow,
} from '../../shared/types';

/** 注文の状態の3つの値（DB タブの状態の列の入力規則と、注文の一覧の読み方が使う） */
export const ORDER_STATES: readonly OrderStatus[] = ['新規', '完了', 'キャンセル'];

/** DB タブの状態の文字を読む。3つの値のどれでもない（空欄を含む）ときは「新規」 */
export const orderStateOf = (text: string | undefined): OrderStatus =>
  ORDER_STATES.find((s) => s === text) ?? '新規';

// ---------------------------------------------------------------------------
// タブ
// ---------------------------------------------------------------------------

export type TabName =
  | '豆'
  | 'ダッシュボード'
  | 'DB'
  | '設定'
  | 'カテゴリ'
  | '受け取り方法'
  | '注文時の選択肢'
  | 'アイコン'
  | '項目'
  | '選択肢'
  | '区分け'
  | '絞り込み'
  | '並べ替え'
  | '文言'
  | 'お客さん'
  | '注文明細'
  | 'アイコン一覧'
  | '_公開データ'
  | '_公開の履歴'
  | '_記録'
  | '_リスト'
  | '_コード';

/**
 * コードがタブを指すための英字のキーから、タブの名前への対応（タブの名前の文字列を、この定義のほかに持たないため）。
 * 公開時の検証と、シートの値の読み取りが使う。customers（お客さん）は管理画面の名寄せの確定だけが使う。
 */
export const MENU_TABS = {
  products: '豆',
  settings: '設定',
  categories: 'カテゴリ',
  deliveries: '受け取り方法',
  orderChoices: '注文時の選択肢',
  addedIcons: 'アイコン',
  items: '項目',
  options: '選択肢',
  bands: '区分け',
  filters: '絞り込み',
  sorts: '並べ替え',
  texts: '文言',
  customers: 'お客さん',
} as const satisfies Record<string, TabName>;

export type MenuTabKey = keyof typeof MENU_TABS;

/** 検証の誤りに載せるタブ（ValidatedTab）。並びは TABS の順。 */
export const VALIDATED_TABS = [
  MENU_TABS.products,
  MENU_TABS.settings,
  MENU_TABS.categories,
  MENU_TABS.deliveries,
  MENU_TABS.orderChoices,
  MENU_TABS.addedIcons,
  MENU_TABS.items,
  MENU_TABS.options,
  MENU_TABS.bands,
  MENU_TABS.filters,
  MENU_TABS.sorts,
  MENU_TABS.texts,
  MENU_TABS.customers,
] as const;

/** 普段見えるタブ、オーナーが入力する隠すタブ、スクリプトが書くタブ（設計書 §2.0）。 */
export type TabKind = 'visible' | 'ownerInput' | 'scriptWritten';
export type TabColor = 'brown' | 'gray' | 'blue';
/** sheet: タブ全体を保護する。headerAndManagedColumns: 見出しの行とスクリプトが管理する列だけを保護する。 */
export type TabProtection = 'sheet' | 'headerAndManagedColumns' | 'none';

/** json: セルの文字を JSON として読み書きする欄（オブジェクトを持つ欄。豆タブと注文明細の「項目の値」）。 */
export type ValueType = 'text' | 'integer' | 'boolean' | 'datetime' | 'json';

/** プルダウンの候補の出どころ。 */
export type DropdownSource =
  | { kind: 'values'; values: readonly string[] }
  | { kind: 'integers'; from: number; to: number }
  /** `_リスト` タブの名前付きの候補。 */
  | { kind: 'list'; list: ListName };

export type Validation =
  { type: 'none' } | { type: 'checkbox' } | { type: 'dropdown'; source: DropdownSource };

/**
 * 個人情報のマーク。調査用の書き出し（設計書 §2.14）は、伏せる値をこの印から決める。
 * none は個人情報ではない値。name はお客さんの名前（別名にする）。nameInText は文の「」の中の名前。deviceId は端末ID（別名にする）。
 * freeText は空でなければ全部を伏せる文。settingValue は設定タブの値で、伏せるかは行の設定名で決まる（SettingRowDef.personal）。
 */
export type PersonalMark =
  'none' | 'name' | 'nameInText' | 'deviceId' | 'freeText' | 'settingValue';

export type ColumnDef = {
  /** 見出しの文字。コードはこの文字で列を探す。 */
  header: string;
  /** src/shared/types.ts の行の型の欄名。 */
  field: string;
  valueType: ValueType;
  validation: Validation;
  /** 必須の空欄は薄い赤にする。 */
  required: boolean;
  /** スクリプトが管理する列。保護して灰色にする。 */
  managed: boolean;
  hidden?: boolean;
  /** 1つのセルに複数の値を持つ列の区切り（改行は、プログラムが読む欄。「、」は、人が読む表示用の欄）。 */
  separator?: '\n' | '、';
  /** 使わない欄を灰色にする条件。field の値が notEqualTo のどれでもないとき、使わない。 */
  unusedWhen?: { field: string; notEqualTo: readonly string[] };
  /** 「列と行の追加」で、足すときに入れる値。 */
  defaultValue?: string | number | boolean;
  /** 個人情報のマーク。省略は未設定で、none とは違う。個人情報を持つタブの列は、すべて付ける（未設定の列は書き出しで伏せる）。 */
  personal?: PersonalMark;
};

export type TabDef = {
  name: TabName;
  kind: TabKind;
  color: TabColor;
  /** 非表示のタブ。 */
  hidden: boolean;
  protection: TabProtection;
  /** 見出しの行。表として持つタブは 1、表でないタブは null。 */
  headerRow: 1 | null;
  headerProtected: boolean;
  /** 初期設定の「タブがそろっている」判定の対象。 */
  inSetupCheck: boolean;
  /** 固定の列。選択肢タブとダッシュボードは、ここに含めない。 */
  columns: ColumnDef[];
  /** 個人情報を持つタブ。調査用の書き出しは、元のタブを写さず、伏せた後の値だけを書く。 */
  personal: boolean;
};

// ---------------------------------------------------------------------------
// 保護、条件付き書式
// ---------------------------------------------------------------------------

/** 色の名前から色のコードへの対応。 */
export const COLOR_CODES: Record<'brown' | 'gray' | 'blue' | 'lightRed', string> = {
  brown: '#8B5A2B',
  gray: '#9E9E9E',
  blue: '#4A90D9',
  lightRed: '#F4C7C3',
};

export const PROTECTION_STYLE: { warningOnly: boolean; fill: 'gray' | '' } = {
  warningOnly: true,
  fill: 'gray',
};

export const CONDITIONAL_FORMAT_COLORS: {
  requiredBlank: 'lightRed' | '';
  unused: 'gray' | '';
} = { requiredBlank: 'lightRed', unused: 'gray' };

// ---------------------------------------------------------------------------
// 行の ID
// ---------------------------------------------------------------------------

export type IdTab =
  | '豆'
  | 'カテゴリ'
  | '受け取り方法'
  | '注文時の選択肢'
  | 'アイコン'
  | '項目'
  | '区分け'
  | '絞り込み'
  | '並べ替え';

/** ID の先頭の英字（1文字）。 */
export const ID_PREFIXES: Record<IdTab, string> = {
  豆: 'b',
  カテゴリ: 'c',
  受け取り方法: 'd',
  注文時の選択肢: 'o',
  アイコン: 'a',
  項目: 'i',
  区分け: 'r',
  絞り込み: 'f',
  並べ替え: 's',
};

/** 先頭の英字の後ろ。bodyChars は正規表現の文字クラスの中身。 */
export const ID_FORMAT: { bodyLength: number; bodyChars: string } = {
  bodyLength: 8,
  bodyChars: '0-9a-z',
};

// ---------------------------------------------------------------------------
// _リスト（プルダウンの候補）
// ---------------------------------------------------------------------------

export type ListName = 'categories' | 'icons' | 'scaleItems' | 'filterTargets' | 'sortTargets';

/** 組み込みの絞り込みの対象。後で FilterTarget（category、decaf、favorite）に変えるときの元の文字。 */
export const FILTER_BUILTIN_TARGETS = ['カテゴリ', 'デカフェ', 'お気に入り'] as const;
/** 組み込みの並べ替えの対象。後で SortKey（recommended、price、new）に変えるときの元の文字。 */
export const SORT_BUILTIN_TARGETS = ['おすすめ順', '価格', '新着'] as const;

/**
 * 候補を集める元。タブの列（見出し）の値を、行の順に集める。
 * - 値は前後の空白（全角を含む）を取り除いて比べる（normalizeHeader と同じ考え方）。空白だけの値は候補に入れない。
 * - 同じ値は最初の1つだけを残す（グループの名前は複数の行に出る）。組み込みの候補（ListDef.builtins）と同じ値は、集めた値から除き、組み込みを優先して1つだけ残す。
 * - where があれば、その列が equals の行だけ。
 */
export type ListSource = {
  tab: TabName;
  header: string;
  where?: { header: string; equals: string };
};

/** 候補 = builtins に、sources の値を順に足したもの。定義だけから、`_リスト` の数式を作れる。 */
export type ListDef = {
  name: ListName;
  /** `_リスト` タブの列（A から）。 */
  column: string;
  /** 組み込みの候補。 */
  builtins: readonly string[];
  /** 組み込みの後ろに足す元。アイコンの一覧のように、タブから集めないものは空（公開のときに書く）。 */
  sources: ListSource[];
};

const SCALE_ITEM_SOURCE: ListSource = {
  tab: '項目',
  header: '項目名',
  where: { header: '種類', equals: '段階評価' },
};

export const LISTS: ListDef[] = [
  {
    name: 'categories',
    column: 'A',
    builtins: [],
    sources: [{ tab: 'カテゴリ', header: '名前' }],
  },
  /** アイコンセットの名前は公開のときに書く（T7-3）。足したアイコンの名前は、アイコンタブの名前の列から集める。 */
  { name: 'icons', column: 'B', builtins: [], sources: [{ tab: 'アイコン', header: '名前' }] },
  /** 項目タブのうち、種類が段階評価の項目名。区分けの項目と、並べ替えの対象に使う。 */
  { name: 'scaleItems', column: 'C', builtins: [], sources: [SCALE_ITEM_SOURCE] },
  /** 組み込みの候補（カテゴリ、デカフェ、お気に入り）に、すべての項目名と、段階評価の項目のグループの名前を足したもの。 */
  {
    name: 'filterTargets',
    column: 'D',
    builtins: FILTER_BUILTIN_TARGETS,
    sources: [
      { tab: '項目', header: '項目名' },
      { tab: '項目', header: 'グループ', where: SCALE_ITEM_SOURCE.where },
    ],
  },
  /** おすすめ順、価格、新着に、段階評価の項目名を足したもの。 */
  {
    name: 'sortTargets',
    column: 'E',
    builtins: SORT_BUILTIN_TARGETS,
    sources: [SCALE_ITEM_SOURCE],
  },
];

// ---------------------------------------------------------------------------
// 設定タブの行、文言タブの行、初期の行
// ---------------------------------------------------------------------------

export type SettingInput = 'checkbox' | 'text' | 'multilineText' | 'integer' | 'dropdown' | 'email';

export type SettingRowDef = {
  /** 設定名（設定タブの1列目の文字）。 */
  name: string;
  /** SettingsRow の欄名。 */
  field: SettingField;
  input: SettingInput;
  options?: readonly string[];
  description: string;
  defaultValue: string | number | boolean;
  /** 値が個人情報の行。調査用の書き出しで伏せる。 */
  personal: boolean;
};

export const SETTING_ROWS: SettingRowDef[] = [
  {
    name: '受付中',
    field: 'accepting',
    input: 'checkbox',
    description:
      'オフにすると、アプリは豆を出さず、受付停止の文言を出す。管理画面で変えると、すぐにアプリに反映される。このタブを直したときは、メニュー OUCA の「メニューを公開」で反映される',
    defaultValue: true,
    personal: false,
  },
  {
    name: '受付停止の文言',
    field: 'closedMessage',
    input: 'multilineText',
    description: '受付停止の画面に出す文。反映のしかたは「受付中」と同じ',
    defaultValue: '現在、ご注文の受付を停止しています。再開まで、しばらくお待ちください。',
    personal: false,
  },
  {
    name: 'お知らせ',
    field: 'notice',
    input: 'multilineText',
    description: '空なら出さない。反映のしかたは「受付中」と同じ',
    defaultValue: '',
    personal: false,
  },
  {
    name: '案内文',
    field: 'guide',
    input: 'multilineText',
    description: '「ご注文の前に」の本文',
    defaultValue:
      'ご注文後、内容を確認して LINE でご連絡します。受け取り方法が郵送のときの住所と、手渡しのときの日時は、LINE でお伺いします。',
    personal: false,
  },
  {
    name: '種類数の上限',
    field: 'maxTypes',
    input: 'integer',
    description: '1回の注文で選べる豆の種類の数',
    defaultValue: 3,
    personal: false,
  },
  {
    name: '合計の上限g',
    field: 'maxTotalGrams',
    input: 'integer',
    description: '1回の注文の合計の上限（グラム）',
    defaultValue: 450,
    personal: false,
  },
  {
    name: '1種類の最小g',
    field: 'minGrams',
    input: 'integer',
    description: '1種類あたりの最小（グラム）',
    defaultValue: 100,
    personal: false,
  },
  {
    name: '1種類の上限g',
    field: 'maxGramsPerItem',
    input: 'integer',
    description: '1種類あたりの上限（グラム）',
    defaultValue: 300,
    personal: false,
  },
  {
    name: '刻みg',
    field: 'stepGrams',
    input: 'integer',
    description: '量を選ぶときの刻み（グラム）',
    defaultValue: 50,
    personal: false,
  },
  {
    name: '1杯あたりg',
    field: 'gramsPerCup',
    input: 'integer',
    description: '1杯あたりの豆の量（グラム）',
    defaultValue: 15,
    personal: false,
  },
  {
    name: 'お気に入りを使う',
    field: 'favoritesEnabled',
    input: 'checkbox',
    description: 'オフにすると、ハートの機能を出さない',
    defaultValue: true,
    personal: false,
  },
  {
    name: '集計の期間',
    field: 'aggregationPeriod',
    input: 'dropdown',
    options: ['全期間', '直近4週', '直近12週', '直近52週'],
    description: 'ダッシュボードの集計の対象の期間',
    defaultValue: '全期間',
    personal: false,
  },
  {
    name: '通知先メール',
    field: 'notifyEmail',
    input: 'email',
    description: '空なら、注文の通知メールを送らない',
    defaultValue: '',
    personal: true,
  },
];

export type TextRowDef = {
  /** 場所。 */
  place: string;
  /** 「列と行の追加」で足すときの文言。タブには「既定」の列を持たない。 */
  defaultText: string;
};

export const TEXT_ROWS: TextRowDef[] = [
  { place: '見出し', defaultText: 'COFFEE MENU' },
  { place: 'タグライン', defaultText: '丁寧に焙煎した、豆のある暮らし' },
  { place: '注文フォームの見出し', defaultText: 'ご注文はこちら' },
  { place: '注文ボタン', defaultText: 'この内容で注文する' },
  { place: '完了の文', defaultText: '内容を確認したら、LINEで連絡します。' },
];

type Seed<T> = Omit<T, 'id' | 'revision'>;

/** 現行サイトを再現する初期の行。豆の初期データは置かない。 */
export type InitialRows = {
  categories: Seed<CategoryRow>[];
  deliveries: Seed<DeliveryRow>[];
  items: Seed<ItemRow>[];
  bands: Seed<BandRow>[];
  filters: Seed<FilterRow>[];
  sorts: Seed<SortRow>[];
  /** 選択肢タブの列と、初期の候補。オーナーは後から足す、消す、名前を変えることができる。 */
  options: Seed<OptionColumn>[];
};

const scaleSeed = (
  name: string,
  levels: number,
  endLow: string,
  endHigh: string,
  display: ItemRow['display'],
  group: string,
  onCard: boolean,
): Seed<ItemRow> => ({
  name,
  kind: '段階評価',
  levels,
  endLow,
  endHigh,
  display,
  group,
  onCard,
  onDetail: true,
});

/** 段階評価の項目をまとめて出すグループの名前。初期の行と、管理画面で足す段階評価の項目が使う */
export const BALANCE_GROUP = '味のバランス';

/**
 * 管理画面で足す項目と、種類を直す項目の、出し方の固定値（docs/to-be/spec/admin-api.md §5.8）。
 * 段階評価は詳細の「味のバランス」、選択式は詳細のチップ、有無はカードのバッジと詳細に出す。
 */
export const ITEM_LAYOUTS: Record<
  (typeof ITEM_KINDS)[number],
  Pick<ItemRow, 'display' | 'group' | 'onCard' | 'onDetail'>
> = {
  段階評価: { display: '豆アイコン', group: BALANCE_GROUP, onCard: false, onDetail: true },
  '選択式（単一選択）': { display: 'チップ', group: '', onCard: false, onDetail: true },
  '選択式（複数選択）': { display: 'チップ', group: '', onCard: false, onDetail: true },
  有無: { display: '', group: '', onCard: true, onDetail: true },
};

export const INITIAL_ROWS: InitialRows = {
  categories: [
    {
      name: 'STANDARD',
      price100g: 500,
      decaf: false,
      icon: '',
      description: '',
    },
    {
      name: 'SPECIAL',
      price100g: 600,
      decaf: false,
      icon: '',
      description: '',
    },
    {
      name: 'DECAF カフェインレス',
      price100g: 650,
      decaf: true,
      icon: '',
      description: '',
    },
  ],
  deliveries: [
    { name: '手渡し', fee: 0, freeShippingFrom: null, description: '', enabled: true },
    {
      name: '郵送',
      fee: 300,
      freeShippingFrom: null,
      description: '住所はLINEで伺います',
      enabled: true,
    },
  ],
  items: [
    scaleSeed('焙煎度', 7, '浅', '深', 'ドット', '', true),
    scaleSeed('甘味', 5, '弱', '強', '豆アイコン', BALANCE_GROUP, false),
    scaleSeed('酸味', 5, '弱', '強', '豆アイコン', BALANCE_GROUP, false),
    scaleSeed('コク', 5, '弱', '強', '豆アイコン', BALANCE_GROUP, false),
    scaleSeed('香り', 5, '弱', '強', '豆アイコン', BALANCE_GROUP, false),
    {
      name: 'タグ',
      kind: '選択式（複数選択）',
      levels: null,
      endLow: '',
      endHigh: '',
      display: 'チップ',
      group: '',
      onCard: true,
      onDetail: true,
    },
  ],
  bands: [
    { item: '焙煎度', name: '浅め', from: 1, to: 2 },
    { item: '焙煎度', name: '中', from: 3, to: 4 },
    { item: '焙煎度', name: '深め', from: 5, to: 7 },
  ],
  filters: [
    { label: 'デカフェのみ', target: 'デカフェ', enabled: true },
    { label: 'お気に入り', target: 'お気に入り', enabled: true },
    { label: '焙煎度', target: '焙煎度', enabled: true },
    { label: BALANCE_GROUP, target: BALANCE_GROUP, enabled: true },
    { label: 'タグ', target: 'タグ', enabled: true },
    { label: 'カテゴリ', target: 'カテゴリ', enabled: false },
  ],
  sorts: [
    { label: 'おすすめ順', target: 'おすすめ順', direction: '', enabled: true },
    { label: '浅煎りから', target: '焙煎度', direction: '小さい順', enabled: true },
    { label: '深煎りから', target: '焙煎度', direction: '大きい順', enabled: true },
    { label: '酸味が強い順', target: '酸味', direction: '大きい順', enabled: false },
    { label: '価格が安い順', target: '価格', direction: '小さい順', enabled: false },
    { label: 'NEW を先に', target: '新着', direction: '大きい順', enabled: false },
  ],
  options: [
    {
      item: 'タグ',
      options: ['ベリー', 'チョコ', 'ナッツ', 'はちみつ', 'やきいも', 'フローラル', 'バター'],
    },
  ],
};

// ---------------------------------------------------------------------------
// 選択肢タブ
// ---------------------------------------------------------------------------

export const OPTIONS_TAB: {
  headerRow: number;
  revisionRow: number;
  firstOptionRow: number;
  /** 選択式の項目が増えると右に列が増える。列の数の上限（なしは null）。 */
  maxColumns: number | null;
  /** 2行目（更新番号）を、スクリプトが管理する行として保護し、灰色にする。 */
  revisionRowManaged: boolean;
} = { headerRow: 1, revisionRow: 2, firstOptionRow: 3, maxColumns: null, revisionRowManaged: true };

// ---------------------------------------------------------------------------
// _公開データ、_公開の履歴、_記録
// ---------------------------------------------------------------------------

export const PUBLISHED_DATA_CELLS: {
  menu: string;
  version: string;
  publishedAt: string;
  /** 公開中のサーバー用の設定。公開中の受付の値（受付中、受付停止の文言、お知らせ）の JSON を置く。 */
  serverSettings: string;
  /** メニューが長いとき、2つ目以降を入れる先頭のセル。下に続ける。 */
  menuOverflowStart: string;
} = {
  menu: 'A1',
  version: 'B1',
  publishedAt: 'C1',
  serverSettings: 'D1',
  menuOverflowStart: 'A2',
};

/** 1つのセルに入れる字数。maxChars を超えるときは、chunkChars ずつに分ける。 */
export const CELL_LIMITS: { maxChars: number; chunkChars: number } = {
  maxChars: 50000,
  chunkChars: 45000,
};

/** 長い文字を、セルに入れる大きさに分ける。 */
export function splitIntoCells(text: string): string[] {
  if (text.length <= CELL_LIMITS.maxChars) return [text];
  const parts: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + CELL_LIMITS.chunkChars, text.length);
    // サロゲートペアの途中で切らない
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    parts.push(text.slice(start, end));
    start = end;
  }
  return parts;
}

export const PUBLISHED_DATA_TAB: TabName = '_公開データ';
export const PUBLISH_HISTORY_TAB: TabName = '_公開の履歴';
export const ERROR_LOG_TAB: TabName = '_記録';
export const ORDERS_TAB: TabName = 'DB';
export const ORDER_LINES_TAB: TabName = '注文明細';

export const PUBLISH_HISTORY: { keep: number } = { keep: 50 };

/** 公開の履歴の見出しの行。内容の列の数だけ「内容1」「内容2」…を右に足す。 */
export function historyHeaders(contentColumns: number): string[] {
  const contents = Array.from({ length: Math.max(1, contentColumns) }, (_, i) => `内容${i + 1}`);
  return ['公開日時', '形式のバージョン', 'メニューのバージョン', ...contents];
}

export const ERROR_LOG: {
  keep: number;
  kinds: readonly string[];
  /** 内容に書かないもの。 */
  contentExcludes: readonly ('emailAddress' | 'exceptionMessage')[];
} = { keep: 200, kinds: ['通知メール'], contentExcludes: ['emailAddress', 'exceptionMessage'] };

/** 残す行数を超えた、消す古い行の数。 */
export function excessRowCount(dataRows: number, keep: number): number {
  return Math.max(0, dataRows - keep);
}

// ---------------------------------------------------------------------------
// ダッシュボード
// ---------------------------------------------------------------------------

export type DashboardTable = {
  key: 'beans' | 'weeks' | 'people';
  /** 固定の列の見出し。 */
  headers: string[];
  /** 項目ごとに列が増える表（人ごと）。増える列の見出しは dashboardTables が作る。 */
  perItem: boolean;
  /** 固定の列の見出しから、個人情報のマークへの対応。項目ごとに増える列は集計値なので、マークの対象外。 */
  personal: Readonly<Record<string, PersonalMark>>;
};

/** ダッシュボードのグラフ。範囲は、表の見出しの列の列全体（DASHBOARD.chartRange）。シートにあるかは題名で見分ける。 */
export type DashboardChart = {
  title: string;
  table: DashboardTable['key'];
  /** bar は横棒、column は縦棒 */
  type: 'bar' | 'column';
  /** 横軸の見出しと、縦軸の見出し（表の見出し） */
  xHeader: string;
  yHeader: string;
};

export const DASHBOARD: {
  /** 名寄せの確認待ちの件数を置く列。B列は空け、表は firstTableColumn から並べる。 */
  pendingCountColumn: string;
  /** 豆ごとの表の最初の列（1始まり。C列）。 */
  firstTableColumn: number;
  /** 左から右の順。 */
  tables: DashboardTable[];
  chartRange: 'wholeColumn' | 'fixed';
  /** 表の見出しの行。 */
  headerRow: number;
  /** 表と表の間に空ける列の数。 */
  gapColumns: number;
  pendingCount: { label: string; labelCell: string; valueCell: string };
  /** 最後に更新した日時。A列の、名寄せの確認待ちの件数の下。 */
  updatedAt: { label: string; labelCell: string; valueCell: string };
  /** 表を集計した時点の期間。A列の、最後に更新した日時の下。 */
  period: { label: string; labelCell: string; valueCell: string };
  /** 受付日時を読めない注文の件数。A列の、集計の期間の下。 */
  undatedCount: { label: string; labelCell: string; valueCell: string };
  /** 項目名に付けて、人ごとの表の増える列の見出しにする語。段階評価の項目だけが列を持つ。 */
  itemHeaderSuffix: { scale: string };
  charts: DashboardChart[];
} = {
  pendingCountColumn: 'A',
  firstTableColumn: 3,
  tables: [
    {
      key: 'beans',
      headers: ['豆名', '注文g', '注文した人数', '2回以上買った人数', 'ハートの数'],
      perItem: false,
      personal: {
        豆名: 'none',
        注文g: 'none',
        注文した人数: 'none',
        '2回以上買った人数': 'none',
        ハートの数: 'none',
      },
    },
    {
      key: 'weeks',
      headers: ['週の初日', '注文件数', '合計金額', '合計g'],
      perItem: false,
      personal: { 週の初日: 'none', 注文件数: 'none', 合計金額: 'none', 合計g: 'none' },
    },
    {
      key: 'people',
      headers: ['名前', '注文回数', '最終注文日', '合計g', 'よく買う豆', 'お気に入り'],
      perItem: true,
      personal: {
        名前: 'name',
        注文回数: 'none',
        最終注文日: 'none',
        合計g: 'none',
        よく買う豆: 'none',
        お気に入り: 'none',
      },
    },
  ],
  chartRange: 'wholeColumn',
  headerRow: 1,
  gapColumns: 1,
  pendingCount: { label: '名寄せの確認待ち', labelCell: 'A1', valueCell: 'A2' },
  updatedAt: { label: '最後に更新した日時', labelCell: 'A4', valueCell: 'A5' },
  period: { label: '集計の期間', labelCell: 'A7', valueCell: 'A8' },
  undatedCount: { label: '受付日時を読めない注文', labelCell: 'A10', valueCell: 'A11' },
  itemHeaderSuffix: { scale: 'の平均' },
  charts: [
    { title: '豆ごとの注文g', table: 'beans', type: 'bar', xHeader: '豆名', yHeader: '注文g' },
    {
      title: '週ごとの合計金額',
      table: 'weeks',
      type: 'column',
      xHeader: '週の初日',
      yHeader: '合計金額',
    },
    { title: '人ごとの合計g', table: 'people', type: 'bar', xHeader: '名前', yHeader: '合計g' },
  ],
};

/** コードが指すための、表でないタブの名前（タブの名前の文字列を、schema.ts のほかに持たないため）。 */
export const DASHBOARD_TAB: TabName = 'ダッシュボード';
export const LIST_TAB: TabName = '_リスト';
export const CODE_TAB: TabName = '_コード';

/** 段階評価の項目名から、3つの表の見出しと最初の列（1始まり）を作る。項目の数で右端の人ごとの表だけが広がる。 */
export function dashboardTablesFor(
  scaleItemNames: readonly string[],
): { key: DashboardTable['key']; firstColumn: number; headers: string[] }[] {
  const itemHeaders = scaleItemNames.map((name) => `${name}${DASHBOARD.itemHeaderSuffix.scale}`);
  let next = DASHBOARD.firstTableColumn;
  return DASHBOARD.tables.map((t) => {
    const headers = t.perItem ? [...t.headers, ...itemHeaders] : [...t.headers];
    const firstColumn = next;
    next += headers.length + DASHBOARD.gapColumns;
    return { key: t.key, firstColumn, headers };
  });
}

/** 項目の行から、3つの表の見出しと最初の列（1始まり）を作る。選択式と有無と、種類が空欄の項目（公開時の検証 T3-3 が知らせる）は列を持たない。 */
export function dashboardTables(
  items: readonly ItemRow[],
): { key: DashboardTable['key']; firstColumn: number; headers: string[] }[] {
  return dashboardTablesFor(items.filter((i) => i.kind === '段階評価').map((i) => i.name));
}

// ---------------------------------------------------------------------------
// 見出しの照合
// ---------------------------------------------------------------------------

/** 前後の空白（半角と全角）を取り除く。 */
export function normalizeHeader(header: string): string {
  return header.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
}

/** 見出しの行から、見出しの文字で列を探す。ないときは -1。 */
export function findHeaderIndex(headerRow: readonly string[], header: string): number {
  const target = normalizeHeader(header);
  return headerRow.findIndex((h) => normalizeHeader(h) === target);
}

// ---------------------------------------------------------------------------
// タブと列（設計書 §2.1〜§2.13）
// ---------------------------------------------------------------------------

type Opts = Partial<ColumnDef>;

const blank = (valueType: ValueType): string | boolean => (valueType === 'boolean' ? false : '');

const col = (
  header: string,
  field: string,
  valueType: ValueType = 'text',
  opts: Opts = {},
): ColumnDef => ({
  header,
  field,
  valueType,
  validation: { type: 'none' },
  required: false,
  managed: false,
  defaultValue: blank(valueType),
  ...opts,
});
/** スクリプトが書く列（保護して灰色にする）。DB の状態と入金確認以外は、オーナーが直さない。 */
const script = (
  header: string,
  field: string,
  valueType: ValueType = 'text',
  opts: Opts = {},
): ColumnDef => col(header, field, valueType, { managed: true, ...opts });
const check = (header: string, field: string, opts: Opts = {}): ColumnDef =>
  col(header, field, 'boolean', { validation: { type: 'checkbox' }, ...opts });
const pick = (source: DropdownSource): Validation => ({ type: 'dropdown', source });
const idCol = (): ColumnDef => col('ID', 'id', 'text', { managed: true });
const revCol = (opts: Opts = {}): ColumnDef =>
  col('更新番号', 'revision', 'integer', { managed: true, defaultValue: 0, ...opts });
export const ITEM_KINDS = ['段階評価', '選択式（単一選択）', '選択式（複数選択）', '有無'] as const;
const DISPLAYS = ['ドット', '豆アイコン', 'バー', 'チップ'] as const;
const onlyScale = { field: 'kind', notEqualTo: ['段階評価'] } as const;
const notFlag = {
  field: 'kind',
  notEqualTo: ITEM_KINDS.filter((k) => k !== '有無'),
} as const;

const KIND_COLOR: Record<TabKind, TabColor> = {
  visible: 'brown',
  ownerInput: 'gray',
  scriptWritten: 'blue',
};

const tab = (
  name: TabName,
  kind: TabKind,
  o: {
    personal: boolean;
    columns?: ColumnDef[];
    protection?: TabProtection;
    table?: boolean;
    inSetupCheck?: boolean;
  },
): TabDef => ({
  name,
  kind,
  color: KIND_COLOR[kind],
  hidden: kind !== 'visible',
  protection: o.protection ?? 'headerAndManagedColumns',
  headerRow: o.table === false ? null : 1,
  headerProtected: o.table !== false,
  inSetupCheck: o.inSetupCheck ?? true,
  columns: o.columns ?? [],
  personal: o.personal,
});

export const TABS: TabDef[] = [
  tab('豆', 'visible', {
    personal: false,
    columns: [
      idCol(),
      check('表示', 'visible'),
      check('売り切れ', 'soldOut'),
      check('NEW', 'isNew'),
      col('カテゴリ', 'category', 'text', {
        required: true,
        validation: pick({ kind: 'list', list: 'categories' }),
      }),
      col('名前', 'name', 'text', { required: true }),
      col('アイコン', 'icon', 'text', { validation: pick({ kind: 'list', list: 'icons' }) }),
      col('説明', 'description'),
      col('100g価格', 'price100g', 'integer'),
      // 項目の ID から値への JSON（設計書 §2.3）。
      col('項目の値', 'values', 'json', { defaultValue: '' }),
      revCol(),
    ],
  }),
  tab('ダッシュボード', 'visible', { personal: true, table: false, protection: 'none' }),
  tab('DB', 'visible', {
    personal: true,
    columns: [
      col('状態', 'status', 'text', {
        validation: pick({
          kind: 'values',
          values: [...ORDER_STATES],
        }),
        personal: 'none',
      }),
      check('入金確認', 'paymentConfirmed', { personal: 'none' }),
      script('受付番号', 'orderNo', 'text', { personal: 'none' }),
      script('受付日時', 'receivedAt', 'datetime', { personal: 'none' }),
      script('名前', 'name', 'text', { personal: 'name' }),
      script('受け取り方法', 'delivery', 'text', { personal: 'none' }),
      script('豆代', 'subtotal', 'integer', { personal: 'none' }),
      script('送料', 'shipping', 'integer', { personal: 'none' }),
      script('合計', 'total', 'integer', { personal: 'none' }),
      script('合計g', 'grams', 'integer', { personal: 'none' }),
      script('明細', 'summary', 'text', { separator: '、', personal: 'none' }),
      script('お気に入り', 'favoriteNames', 'text', { separator: '、', personal: 'none' }),
      script('備考', 'note', 'text', { personal: 'freeText' }),
      script('リクエストID', 'requestId', 'text', { hidden: true, personal: 'none' }),
      script('端末ID', 'deviceId', 'text', { hidden: true, personal: 'deviceId' }),
      script('お気に入りの豆の ID', 'favoriteIds', 'text', {
        hidden: true,
        separator: '\n',
        personal: 'none',
      }),
    ],
  }),
  tab('設定', 'ownerInput', {
    personal: true,
    columns: [
      col('設定名', 'name', 'text', { managed: true, personal: 'none' }),
      col('値', 'value', 'text', { personal: 'settingValue' }),
      col('説明', 'description', 'text', { managed: true, personal: 'none' }),
      revCol({ personal: 'none' }),
    ],
  }),
  tab('カテゴリ', 'ownerInput', {
    personal: false,
    columns: [
      idCol(),
      col('名前', 'name', 'text', { required: true }),
      col('100g価格', 'price100g', 'integer', { required: true }),
      check('デカフェ', 'decaf'),
      col('アイコン', 'icon', 'text', { validation: pick({ kind: 'list', list: 'icons' }) }),
      col('説明', 'description'),
      revCol(),
    ],
  }),
  tab('受け取り方法', 'ownerInput', {
    personal: false,
    columns: [
      idCol(),
      col('名前', 'name', 'text', { required: true }),
      col('料金', 'fee', 'integer', { required: true }),
      // 空は条件なし、0 は常に送料無料。0以上の整数でない値は、公開時の検証が知らせる
      col('送料無料になる豆代', 'freeShippingFrom', 'integer'),
      col('説明', 'description'),
      check('有効', 'enabled', { defaultValue: true }),
      revCol(),
    ],
  }),
  tab('注文時の選択肢', 'ownerInput', {
    personal: false,
    columns: [
      idCol(),
      col('選択肢の名前', 'name', 'text', { required: true }),
      col('候補', 'value', 'text', { required: true }),
      // 空は無料。0以上の整数でない値は、公開時の検証が知らせる
      col('料金', 'fee', 'integer'),
      check('有効', 'enabled', { defaultValue: true }),
      revCol(),
    ],
  }),
  tab('アイコン', 'ownerInput', {
    personal: false,
    columns: [
      idCol(),
      col('名前', 'name', 'text', { required: true }),
      col('画像', 'image', 'text', { required: true }),
      revCol(),
    ],
  }),
  tab('項目', 'ownerInput', {
    personal: false,
    columns: [
      idCol(),
      col('項目名', 'name', 'text', { managed: true, required: true }),
      col('種類', 'kind', 'text', {
        required: true,
        validation: pick({ kind: 'values', values: ITEM_KINDS }),
      }),
      col('段階の数', 'levels', 'integer', {
        validation: pick({ kind: 'integers', from: 3, to: 10 }),
        unusedWhen: onlyScale,
      }),
      col('小さい側の名前', 'endLow', 'text', { unusedWhen: onlyScale }),
      col('大きい側の名前', 'endHigh', 'text', { unusedWhen: onlyScale }),
      col('表示のしかた', 'display', 'text', {
        validation: pick({ kind: 'values', values: DISPLAYS }),
        unusedWhen: notFlag,
      }),
      col('グループ', 'group', 'text', { unusedWhen: onlyScale }),
      check('カードに出す', 'onCard', { defaultValue: true }),
      check('詳細に出す', 'onDetail', { defaultValue: true }),
      revCol(),
    ],
  }),
  tab('選択肢', 'ownerInput', { personal: false }),
  tab('区分け', 'ownerInput', {
    personal: false,
    columns: [
      idCol(),
      col('項目', 'item', 'text', {
        required: true,
        validation: pick({ kind: 'list', list: 'scaleItems' }),
      }),
      col('区分けの名前', 'name', 'text', { required: true }),
      col('から', 'from', 'integer', {
        required: true,
        validation: pick({ kind: 'integers', from: 1, to: 10 }),
      }),
      col('まで', 'to', 'integer', {
        required: true,
        validation: pick({ kind: 'integers', from: 1, to: 10 }),
      }),
      revCol(),
    ],
  }),
  tab('絞り込み', 'ownerInput', {
    personal: false,
    columns: [
      idCol(),
      col('名前', 'label', 'text', { required: true }),
      col('対象', 'target', 'text', {
        required: true,
        validation: pick({ kind: 'list', list: 'filterTargets' }),
      }),
      check('使う', 'enabled', { defaultValue: true }),
      revCol(),
    ],
  }),
  tab('並べ替え', 'ownerInput', {
    personal: false,
    columns: [
      idCol(),
      col('名前', 'label', 'text', { required: true }),
      col('対象', 'target', 'text', {
        required: true,
        validation: pick({ kind: 'list', list: 'sortTargets' }),
      }),
      col('向き', 'direction', 'text', {
        validation: pick({ kind: 'values', values: ['小さい順', '大きい順'] }),
      }),
      check('使う', 'enabled', { defaultValue: true }),
      revCol(),
    ],
  }),
  tab('文言', 'ownerInput', {
    personal: false,
    columns: [col('場所', 'place', 'text', { managed: true }), col('文言', 'text'), revCol()],
  }),
  tab('お客さん', 'ownerInput', {
    personal: true,
    columns: [
      col('注文の名前', 'orderName', 'text', { managed: true, personal: 'name' }),
      col('集計に使う名前', 'mergedName', 'text', { personal: 'name' }),
      check('確認', 'confirmed', { personal: 'none' }),
      col('候補の理由', 'reason', 'text', { managed: true, personal: 'nameInText' }),
      col('最初の注文', 'firstOrderedAt', 'datetime', { managed: true, personal: 'none' }),
      col('注文回数', 'orderCount', 'integer', { managed: true, personal: 'none' }),
    ],
  }),
  tab('注文明細', 'scriptWritten', {
    personal: true,
    protection: 'sheet',
    columns: [
      col('受付番号', 'orderNo', 'text', { personal: 'none' }),
      col('受付日時', 'receivedAt', 'datetime', { personal: 'none' }),
      col('名前', 'name', 'text', { personal: 'name' }),
      col('豆ID', 'productId', 'text', { personal: 'none' }),
      col('豆名', 'productName', 'text', { personal: 'none' }),
      col('カテゴリ', 'category', 'text', { personal: 'none' }),
      col('量g', 'grams', 'integer', { personal: 'none' }),
      col('100g価格', 'price100g', 'integer', { personal: 'none' }),
      col('選択肢の料金', 'choicesFee', 'integer', { personal: 'none' }),
      col('小計', 'lineTotal', 'integer', { personal: 'none' }),
      col('項目の値', 'values', 'json', { hidden: true, personal: 'none' }),
      // 選択肢の名前から候補への JSON（お客さんが初期値から変えた候補だけ。項目の値と同じ書き方）
      col('選択肢', 'choices', 'json', { hidden: true, personal: 'none' }),
    ],
  }),
  tab('_公開データ', 'scriptWritten', { personal: true, table: false, protection: 'sheet' }),
  tab('_公開の履歴', 'scriptWritten', {
    personal: false,
    protection: 'sheet',
    inSetupCheck: false,
    columns: [
      col('公開日時', 'publishedAt', 'datetime'),
      col('形式のバージョン', 'schemaVersion', 'integer'),
      col('メニューのバージョン', 'catalogVersion'),
      col('内容1', 'content'),
    ],
  }),
  tab('_記録', 'scriptWritten', {
    personal: false,
    protection: 'sheet',
    inSetupCheck: false,
    columns: [
      col('日時', 'at', 'datetime'),
      col('種類', 'kind'),
      col('受付番号', 'orderNo'),
      col('内容', 'content'),
    ],
  }),
  tab('_リスト', 'scriptWritten', { personal: false, table: false, protection: 'sheet' }),
  tab('_コード', 'scriptWritten', {
    personal: false,
    table: false,
    protection: 'sheet',
    inSetupCheck: false,
  }),
];
