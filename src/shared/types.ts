// データモデルの型。画面、サーバー、シートの読み書きで共有する（設計書 §3、仕様 docs/to-be/spec/data-model.md）。
// 型の定義はここだけに書く。仕様の文書は意味、取りうる値、不変条件、例を書く。
// 値の範囲の検証（範囲外の値を誤りにするなど）は公開時の検証（T3-3）の仕事で、ここには置かない。

import type { VALIDATED_TABS } from '../server/sheets/schema';

/** 形式のバージョン（Catalog.schemaVersion）の今の値。古い形式の公開データを読み分けるために使う。 */
export const SCHEMA_VERSION = 1;

/** ISO 8601 の日時の文字列。+09:00 付き（例 2026-11-21T09:30:00+09:00）。シートの Date との変換は、シートを読み書きする処理の仕事。 */
export type IsoDateTime = string;

/**
 * 豆の項目の値。段階評価は 1〜levels の整数（空は null）、
 * 選択式は選ばれた候補の配列（単一選択は 0 件か 1 件。空は []）、有無は真偽（空は false）。
 */
export type ItemValue = number | string[] | boolean | null;

// ---------------------------------------------------------------------------
// Catalog（アプリに出すメニュー。公開で作り、_公開データに置く。設計書 §3.1）
// ---------------------------------------------------------------------------

/** 段階評価の項目。1〜levels の数で表す（焙煎度 1〜7 など）。 */
export type ScaleItem = {
  /** 項目タブの行の ID。 */
  id: string;
  name: string;
  kind: 'scale';
  /** 段階の数（3〜10）。 */
  levels: number;
  /** 小さい側と大きい側の名前（「浅」「深」）。 */
  ends: [string, string];
  display: 'dots' | 'beans' | 'bar';
  /** グループの名前。同じ名前の項目を1つのブロックで出す。ないときは欄ごと省く。 */
  group?: string;
  onCard: boolean;
  onDetail: boolean;
  /** 絞り込みの区分け。使わない項目は空の配列。 */
  bands: { name: string; from: number; to: number }[];
};

/** 選択式の項目。single は1つ、multi は複数選ぶ。 */
export type ChoiceItem = {
  /** 項目タブの行の ID。 */
  id: string;
  name: string;
  kind: 'single' | 'multi';
  /** 候補。上からの順が表示順。 */
  options: string[];
  display: 'chips';
  onCard: boolean;
  onDetail: boolean;
};

/** 有無の項目。チェックボックスで表す。 */
export type FlagItem = {
  /** 項目タブの行の ID。 */
  id: string;
  name: string;
  kind: 'flag';
  onCard: boolean;
  onDetail: boolean;
};

export type Item = ScaleItem | ChoiceItem | FlagItem;

/** 絞り込みの対象。 */
export type FilterTarget =
  | { type: 'category' }
  | { type: 'decaf' }
  | { type: 'favorite' }
  | { type: 'item'; item: string }
  | { type: 'group'; group: string };

/** 並べ替えの対象。recommended は豆の表の行の順。item:項目名 は段階評価の項目。 */
export type SortKey = 'recommended' | 'price' | 'new' | `item:${string}`;

export type CatalogSettings = {
  /** 受付中か。false なら画面は豆を出さず、受付停止の文言を出す。 */
  accepting: boolean;
  /** 受付停止の画面に出す文。 */
  closedMessage: string;
  /** お知らせ。空なら出さない。 */
  notice: string;
  /** 「ご注文の前に」の案内文。 */
  guide: string;
  limits: {
    maxTypes: number;
    maxTotalGrams: number;
    minGrams: number;
    maxGramsPerItem: number;
    stepGrams: number;
  };
  /** 1杯あたりのグラム数。 */
  gramsPerCup: number;
  favoritesEnabled: boolean;
};

export type CatalogCategory = {
  /** 行の ID。公開の変更点を、名前でなく ID で突き合わせるために持つ。 */
  id: string;
  name: string;
  price100g: number;
  decaf: boolean;
  /** アイコンセットの名前。アイコンなしは null。 */
  icon: string | null;
  description: string;
};

export type CatalogDelivery = {
  /** 行の ID。 */
  id: string;
  name: string;
  fee: number;
  /** 送料無料になる豆代。豆代がこの値以上なら送料は 0。0 は常に送料 0。null は条件なし。 */
  freeShippingFrom: number | null;
  description: string;
};

/** 注文時の選択肢の1つの名前（挽き方など）と、その有効な候補。先頭の候補が初期値。 */
export type CatalogOrderChoice = {
  name: string;
  /** id は注文時の選択肢タブの行の ID。 */
  values: { id: string; value: string; fee: number }[];
};

export type CatalogFilter = { label: string; target: FilterTarget };

export type CatalogSort = { label: string; key: SortKey; dir: 'asc' | 'desc' };

export type CatalogProduct = {
  /** 豆の ID（形式は仕様の「豆の ID」）。 */
  id: string;
  /** カテゴリの名前。Catalog.categories にある名前を指す。 */
  category: string;
  name: string;
  /** アイコンセットの名前。空は null（既定のアイコン）。 */
  icon: string | null;
  isNew: boolean;
  soldOut: boolean;
  description: string;
  /** 100g の価格。豆の価格が空ならカテゴリの価格を入れて渡す。 */
  price100g: number;
  /** 項目名から値。キーは Catalog.items の項目名と同じ。 */
  values: Record<string, ItemValue>;
};

export type Catalog = {
  /** 形式のバージョン。今は SCHEMA_VERSION。 */
  schemaVersion: number;
  /** メニューのバージョン。公開ごとに変わる。 */
  version: string;
  publishedAt: IsoDateTime;
  settings: CatalogSettings;
  /** 文言（場所 → 文）。空の行は含めない。 */
  texts: Record<string, string>;
  /** カテゴリタブのすべての行。行の順。 */
  categories: CatalogCategory[];
  /** 有効な受け取り方法だけ。行の順。 */
  deliveries: CatalogDelivery[];
  /** 項目タブの順。 */
  items: Item[];
  /** 使う絞り込みだけ。行の順。 */
  filters: CatalogFilter[];
  /** 使う並べ替えだけ。先頭が初期の並び。 */
  sorts: CatalogSort[];
  /** おすすめ順（豆の表の行の順）。非表示の豆を含まない。受付停止中も含む。 */
  products: CatalogProduct[];
  /** 注文時の選択肢。名前の並びは、タブで最初に出てくる行の順。有効な候補がない名前は含めない。なければ []。 */
  orderChoices: CatalogOrderChoice[];
  /** 足したアイコン。名前（頭に「追加_」）から画像（data URL）。使われているものだけ。なければ {}。 */
  addedIcons: Record<string, string>;
};

// ---------------------------------------------------------------------------
// 注文（設計書 §3.2）。住所と日時（手渡し）の欄はない（D-2）
// ---------------------------------------------------------------------------

export type OrderRequest = {
  /** 画面が送信ごとに作る UUID。 */
  requestId: string;
  /** 画面のシステムのバージョン（APP_VERSION の値そのまま。例 1.3.0。v は付けない）。 */
  systemVersion: string;
  /** 画面が使っているメニューのバージョン。 */
  catalogVersion: string;
  name: string;
  /** 受け取り方法の名前。 */
  delivery: string;
  note: string;
  lines: {
    productId: string;
    grams: number;
    /** 選択肢の名前から候補。省略できる（送られなかった名前は初期値）。 */
    choices?: Record<string, string>;
  }[];
  /** ハートを付けた豆の ID。 */
  favorites: string[];
  /** 端末ごとの匿名の ID。 */
  deviceId: string;
};

export type OrderResult =
  | { ok: true; orderNo: string; subtotal: number; shipping: number; total: number; grams: number }
  | {
      ok: false;
      code: 'CLOSED' | 'INVALID' | 'SOLD_OUT' | 'LIMIT' | 'BUSY';
      message: string;
      productIds?: string[];
    }
  | { ok: false; code: 'CHANGED'; message: string; catalog: Catalog }
  /** systemVersion がサーバーのシステムのバージョンと違う。画面は再読み込みを促す。 */
  | { ok: false; code: 'OUTDATED'; message: string };

// ---------------------------------------------------------------------------
// シートの行の型。見出しで列を探して読んだ後の値（生のセルの配列ではない）。
// 空のセルは、文字は ''、数は null、真偽は false で表す。
// オーナーが入力する欄は、空欄を表せる型にする（数は number | null、プルダウンは '' を含む）。
// 空欄は公開時の検証（T3-3）が、必須の空欄として見つける。
// スクリプトが書く欄（注文、注文明細、revision）は空欄を持たない。
// revision は更新番号（0 以上の整数。管理画面の保存ごとに1増える。シートで直接足した行は 0、保存した行は 1 以上）。
// ---------------------------------------------------------------------------

/** 設定タブ。設定名と値の行を、1つの値にまとめて読んだもの。 */
export type SettingsRow = {
  accepting: boolean;
  closedMessage: string;
  notice: string;
  guide: string;
  maxTypes: number | null;
  maxTotalGrams: number | null;
  minGrams: number | null;
  maxGramsPerItem: number | null;
  stepGrams: number | null;
  gramsPerCup: number | null;
  favoritesEnabled: boolean;
  aggregationPeriod: AggregationPeriod | '';
  /** 注文の通知メールの宛先。空なら送らない。Catalog には入れず、公開のときに PublishedServerSettings へ写す。 */
  notifyEmail: string;
  /** 更新番号。設定の行ごとに持つ（設計書 §2.0）。キーは、この型の値の欄名。 */
  revisions: Record<Exclude<keyof SettingsRow, 'revisions'>, number>;
};

export type AggregationPeriod = '全期間' | '直近4週' | '直近12週' | '直近52週';

export type CategoryRow = {
  /** 行の ID。スクリプトが振る。まだ振っていない行は ''。 */
  id: string;
  name: string;
  price100g: number | null;
  decaf: boolean;
  /** アイコンセットの名前。空は ''。 */
  icon: string;
  description: string;
  revision: number;
};

export type ProductRow = {
  /** 豆の ID。まだ振っていない行は ''。 */
  id: string;
  /** 表示。オフならメニューに出さない。 */
  visible: boolean;
  soldOut: boolean;
  isNew: boolean;
  category: string;
  name: string;
  /** アイコンセットの名前。空は ''。 */
  icon: string;
  description: string;
  /** 100g価格。空なら null（カテゴリの価格を使う）。 */
  price100g: number | null;
  /** 項目の ID から値（豆タブの「項目の値」の欄の JSON）。 */
  values: Record<string, ItemValue>;
  revision: number;
};

/** 項目タブの「種類」「表示のしかた」は、シートの選択肢の文字のまま持つ。 */
export type ItemKindLabel = '段階評価' | '選択式（単一選択）' | '選択式（複数選択）' | '有無';
export type DisplayLabel = 'ドット' | '豆アイコン' | 'バー' | 'チップ';

export type ItemRow = {
  /** 行の ID。スクリプトが振る。まだ振っていない行は ''。 */
  id: string;
  name: string;
  kind: ItemKindLabel | '';
  /** 段階の数。段階評価以外は null。 */
  levels: number | null;
  /** 小さい側の名前。段階評価以外は ''。 */
  endLow: string;
  /** 大きい側の名前。段階評価以外は ''。 */
  endHigh: string;
  display: DisplayLabel | '';
  /** グループの名前。なければ ''。 */
  group: string;
  onCard: boolean;
  onDetail: boolean;
  revision: number;
};

/** 選択肢タブの1列（1つの選択式の項目の候補）。 */
export type OptionColumn = {
  /** 1行目の項目名。 */
  item: string;
  /** 3行目から下の候補。上からの順。空のセルは含めない。 */
  options: string[];
  /** 更新番号。列ごとに持ち、2行目に置く（設計書 §2.0）。 */
  revision: number;
};

export type BandRow = {
  /** 行の ID。スクリプトが振る。まだ振っていない行は ''。 */
  id: string;
  item: string;
  name: string;
  from: number | null;
  to: number | null;
  revision: number;
};

export type FilterRow = {
  /** 行の ID。スクリプトが振る。まだ振っていない行は ''。 */
  id: string;
  label: string;
  /** 組み込みの候補（カテゴリ、デカフェ、お気に入り）か、項目名か、グループの名前。 */
  target: string;
  enabled: boolean;
  revision: number;
};

export type SortDirectionLabel = '小さい順' | '大きい順' | '';

export type SortRow = {
  /** 行の ID。スクリプトが振る。まだ振っていない行は ''。 */
  id: string;
  label: string;
  /** おすすめ順、価格、新着、または段階評価の項目名。 */
  target: string;
  /** おすすめ順は ''。 */
  direction: SortDirectionLabel;
  enabled: boolean;
  revision: number;
};

export type TextRow = {
  /** 場所（見出し、タグライン、注文ボタンなど）。保護された列。 */
  place: string;
  /** 空なら画面の既定の文言を使う。 */
  text: string;
  revision: number;
};

export type DeliveryRow = {
  /** 行の ID。スクリプトが振る。まだ振っていない行は ''。 */
  id: string;
  name: string;
  fee: number | null;
  /** 送料無料になる豆代。空は条件なし（null）。 */
  freeShippingFrom: number | null;
  description: string;
  enabled: boolean;
  revision: number;
};

/** 注文時の選択肢タブの1行（1つの候補）。 */
export type OrderChoiceRow = {
  /** 行の ID。スクリプトが振る。まだ振っていない行は ''。 */
  id: string;
  /** 選択肢の名前（挽き方など）。 */
  name: string;
  /** 候補。 */
  value: string;
  /** 料金。空は null（無料）。 */
  fee: number | null;
  enabled: boolean;
  revision: number;
};

/** アイコンタブの1行（オーナーが足したアイコン）。名前は頭に「追加_」を付けた形。 */
export type AddedIconRow = {
  /** 行の ID。スクリプトが振る。まだ振っていない行は ''。 */
  id: string;
  name: string;
  /** data URL（svg+xml か png の base64）。 */
  image: string;
  revision: number;
};

/** DB タブの状態。シートに書く値のまま。 */
export type OrderStatus = '新規' | '確認済み' | '渡し済み' | 'キャンセル';

/** DB タブ（注文の一覧）の1行。更新番号の対象にしない（受付番号で探して書く）。住所と日時（手渡し）の欄はない。 */
export type OrderRow = {
  status: OrderStatus;
  /** 受付番号（年月日 + その日の連番。例 261121-03）。 */
  orderNo: string;
  receivedAt: IsoDateTime;
  name: string;
  /** 受け取り方法の名前。 */
  delivery: string;
  /** 豆代。 */
  subtotal: number;
  shipping: number;
  total: number;
  grams: number;
  /** 一覧用の文字列。 */
  summary: string;
  /** ハートを付けた豆の名前。シートには「、」で区切った表示用の文字列で書く。 */
  favoriteNames: string[];
  /** ハートを付けた豆の ID。シートには改行で区切って書く（右端の非表示の列）。 */
  favoriteIds: string[];
  note: string;
  requestId: string;
  deviceId: string;
};

/** 注文明細タブの1行。豆名、価格、項目の値は注文時点の値。 */
export type OrderLineRow = {
  orderNo: string;
  receivedAt: IsoDateTime;
  name: string;
  productId: string;
  productName: string;
  grams: number;
  price100g: number;
  /** 小計。 */
  lineTotal: number;
  values: Record<string, ItemValue>;
  /** 注文時点のカテゴリの名前。 */
  category: string;
  /** お客さんが初期値から変えた候補だけの、選択肢の名前から候補への対応。 */
  choices: Record<string, string>;
  /** 使った候補（初期値を含む）の料金の和。小計に含まれる。 */
  choicesFee: number;
};

/** お客さんタブ（名寄せ）の1行。更新番号の対象にしない（後から書いた方を残す）。 */
export type CustomerRow = {
  /** 注文に書かれた名前。 */
  orderName: string;
  /** 集計に使う名前。 */
  mergedName: string;
  confirmed: boolean;
  /** スクリプトが書く候補の理由。 */
  reason: string;
  firstOrderedAt: IsoDateTime;
  orderCount: number;
};

// ---------------------------------------------------------------------------
// 公開中のサーバー用の設定（設計書 §2.13、§3.2）
// ---------------------------------------------------------------------------

/**
 * 公開中の、サーバーだけが読む設定。お客さんの画面に渡す Catalog とは別に置く。
 * 公開のときに、設定の行から写す。お客さんの画面に渡す getCatalog の応答には入れない。セルの置き場は `_公開データ` の D1（設計書 §2.13）。
 */
export type PublishedServerSettings = {
  /** 注文の通知メールの宛先。空なら送らない。 */
  notifyEmail: string;
};

// ---------------------------------------------------------------------------
// 公開の履歴（設計書 §2.13）。置き場は `_公開の履歴` タブで、直近50回を残す
// ---------------------------------------------------------------------------

export type PublishHistoryEntry = {
  publishedAt: IsoDateTime;
  /** 公開した Catalog の形式のバージョン。 */
  schemaVersion: number;
  /** 公開したメニューのバージョン。 */
  catalogVersion: string;
  /** 公開した Catalog の JSON の文字列。古い形式は今の Catalog の型で表せないので、文字列で持つ。 */
  content: string;
};

// ---------------------------------------------------------------------------
// 検証の誤り（仕様 docs/to-be/spec/validation.md §1.1）。公開時の検証と管理画面の保存前の検証が、
// 同じ純粋関数 validateMenu（T3-3）で返す。管理画面の操作の拒否（INVALID）も、この型を使う
// ---------------------------------------------------------------------------

/**
 * 検証するタブ（schema.ts の VALIDATED_TABS。豆、設定、カテゴリ、受け取り方法、注文時の選択肢、アイコン、項目、選択肢、区分け、絞り込み、並べ替え、文言、お客さん）。
 * お客さんは管理画面の名寄せの確定（名前で探す保存の誤り）だけが使い、validateMenu は返さない。
 */
export type ValidatedTab = (typeof VALIDATED_TABS)[number];

export type ErrorPlace = {
  /** シートの行の番号。見出しの行が1行目。 */
  row: number;
  /** 行の ID。豆は豆の ID。ID を持たない行（設定、選択肢）と、まだ ID を振っていない行は null。 */
  rowId: string | null;
};

export type ValidationError = {
  tab: ValidatedTab;
  /**
   * 誤りのある行。重なりのように複数の行にまたがる誤りは、すべての行（行の番号の小さい順）。
   * タブ全体の誤り（表示中の豆が0件など）は []。
   */
  places: ErrorPlace[];
  /**
   * 入力欄を探す名前。列の見出しの文字（設定は設定名）。豆の項目の値の誤りは「項目の値」。
   * 選択肢タブは項目名（1行目の見出し）。タブ全体の誤りは null。
   */
  column: string | null;
  /** 豆の「項目の値」の誤りのときだけ入れる項目の ID。管理画面が入力欄へ移るために使う。 */
  itemId?: string;
  /** タブと行の番号から始まる文言。メニュー OUCA のダイアログとセルのメモに出す。文言も検証の関数が作る。 */
  message: string;
  /** 管理画面の誤りの一覧の上段に出す、対象の名前（仕様 validation.md §1.4）。 */
  target: string;
  /** 管理画面の誤りの一覧の下段と、入力欄の横に出す、内容の文。シートで直す誤りを除き、行の番号を含まない。 */
  content: string;
};
