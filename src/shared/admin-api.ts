// 管理画面の操作の型。`adminCall`、`adminUpload` の引数と返り値、拒否する理由（設計書 §3.3）。
// 型の定義はここだけに書く。仕様の文書 docs/to-be/spec/admin-api.md は意味、例、決めたことを書く。
// 画面（T5-4〜T5-6）とサーバー（T4-8、T4-9）が同じ型を前提にする。
import type { IdTab, MENU_TABS } from '../server/sheets/schema';
import type {
  AddedIconRow,
  AggregationPeriod,
  BandRow,
  Catalog,
  CategoryRow,
  CustomerRow,
  DeliveryRow,
  FilterRow,
  IsoDateTime,
  ItemRow,
  OptionColumn,
  OrderChoiceRow,
  OrderLineRow,
  OrderRow,
  OrderStatus,
  ProductRow,
  Reception,
  SettingsRow,
  SortRow,
  TextRow,
  ValidationError,
  ValidatedTab,
} from './types';

// ---------------------------------------------------------------------------
// 操作の名前の一覧
// ---------------------------------------------------------------------------

/** ローダーの処理。`adminCall` が、モジュールを読み込む前に振り分ける。画面のバージョンの確認は行わない。 */
export const LOADER_OPS = [
  'getSystemVersion',
  'checkSystemUpdate',
  'applySystemUpdate',
  'rollbackSystem',
] as const;

/** モジュールの操作。モジュールを読み込んで呼ぶ。画面のバージョンの確認を行う。 */
export const MODULE_OPS = [
  // ホーム
  'getHome',
  // 豆
  'listProducts',
  'saveProduct',
  'setProductFlags',
  'deleteProducts',
  'getUnpublishedCount',
  // 設定、カテゴリ、受け取り方法
  'getSettings',
  'saveSettings',
  'getReception',
  'saveReception',
  'saveCategory',
  'deleteCategory',
  'saveDelivery',
  // 注文時の選択肢と足したアイコン
  'getOrderChoices',
  'saveOrderChoices',
  'deleteOrderChoices',
  'listAddedIcons',
  'saveAddedIcon',
  'deleteAddedIcon',
  // 並び替え（豆、カテゴリ、受け取り方法、注文時の選択肢、アイコン、項目、区分け、絞り込み、並べ替え）
  'reorderRows',
  // 公開
  'previewPublish',
  'getDraftCatalog',
  'publish',
  // 注文
  'listOrders',
  'setOrderStatus',
  'setOrderPayment',
  // ダッシュボードと名寄せ
  'getDashboard',
  'refreshDashboard',
  'listCustomers',
  'confirmCustomer',
  // 表示設定
  'getDisplaySettings',
  'saveItem',
  'deleteItem',
  'renameGroup',
  'saveOptions',
  'saveBand',
  'deleteBand',
  'saveFilter',
  'saveSort',
  'saveText',
] as const;

/** `adminCall` が受け付ける操作の名前の全体。ローダーの処理とモジュールの操作の和。 */
export const ADMIN_OPS = [...LOADER_OPS, ...MODULE_OPS] as const;

/** `adminUpload` が受け付ける操作の名前。今は使う操作がない（豆の写真を足すときに使う）。 */
export const UPLOAD_OPS = [] as const;

export type LoaderOp = (typeof LOADER_OPS)[number];
export type ModuleOp = (typeof MODULE_OPS)[number];
export type AdminOp = (typeof ADMIN_OPS)[number];
export type UploadOp = (typeof UPLOAD_OPS)[number];

/** 拒否する理由の code の全体。 */
export const REJECTION_CODES = [
  'NOT_OWNER',
  'NOT_SET_UP',
  'CONFLICT',
  'BUSY',
  'DRAFT_CHANGED',
  'OUTDATED',
  'INVALID',
  'UNKNOWN_OP',
  'BAD_REQUEST',
  'FAILED',
] as const;

// ---------------------------------------------------------------------------
// ローダーとモジュールの取り決め（doGet の引数と、バンドルの中の管理画面の HTML の名前）
// ---------------------------------------------------------------------------

/** doGet の引数（`e.parameter`）。page=admin が管理画面、page=recovery が復旧用のページ。それ以外と引数なしは、アプリの経路。 */
export const DO_GET_PAGE = { param: 'page', admin: 'admin', recovery: 'recovery' } as const;

/** バンドル（delivery-flow.md §6.2）の中の、管理画面の HTML のファイル名。 */
export const BUNDLE_ADMIN_HTML = 'admin';

/** `adminUpload(form)` の form の隠した入力欄の名前。 */
export const UPLOAD_FIELDS = { op: 'op', systemVersion: 'systemVersion' } as const;

// ---------------------------------------------------------------------------
// 呼び出しの JSON と返り値
// ---------------------------------------------------------------------------

type OpIO = { args: unknown; data: unknown };

/** モジュールの操作の呼び出しの JSON（`adminCall` に渡す JSON の文字列の中身）。画面のシステムのバージョン（v は付けない）を持つ。 */
export type ModuleRequest<Op extends ModuleOp = ModuleOp> = {
  [K in Op]: { op: K; systemVersion: string; args: ModuleOpMap[K]['args'] };
}[Op];

/** ローダーの処理の呼び出しの JSON。画面のシステムのバージョンを持たない。 */
export type LoaderRequest<Op extends LoaderOp = LoaderOp> = {
  [K in Op]: { op: K; args: LoaderOpMap[K]['args'] };
}[Op];

/** `adminUpload` の form の隠した入力欄。今は使う操作がないので、UploadOp は never。 */
export type UploadFormFields = { op: UploadOp; systemVersion: string };

export type ModuleResponse<Op extends ModuleOp = ModuleOp> =
  { [K in Op]: { ok: true; data: ModuleOpMap[K]['data'] } }[Op] | AdminRejection;

export type LoaderResponse<Op extends LoaderOp = LoaderOp> =
  { [K in Op]: { ok: true; data: LoaderOpMap[K]['data'] } }[Op] | LoaderRejection;

// ---------------------------------------------------------------------------
// 拒否する理由。すべて開発者向けの短い説明 detail を持つ（画面に出さない。メールアドレスを含めない）
// ---------------------------------------------------------------------------

export type AdminRejection =
  /** 所有アカウント認証が通らない。 */
  | { ok: false; code: 'NOT_OWNER'; detail: string }
  /** 初期設定が済んでいない（保存した ID がない、ID で開けない、稼働バンドルの指定がない）。所有アカウント認証のうち、active が空でなく effective と同じことを確認した後だけ返す。 */
  | { ok: false; code: 'NOT_SET_UP'; detail: string }
  /** 先に別の保存があった。保存しようとした行ごとの今の更新番号を返す。キーは行の ID（設定は欄名 SettingName、受付は Reception の欄名、文言は場所、選択肢は項目名）。 */
  | { ok: false; code: 'CONFLICT'; detail: string; currentRevisions: Record<string, number> }
  /** ロックが取れない。 */
  | { ok: false; code: 'BUSY'; detail: string }
  /** 下書きの照合で違った。 */
  | { ok: false; code: 'DRAFT_CHANGED'; detail: string }
  /** 画面のバージョンの確認で違った。モジュールの操作だけが返す。 */
  | { ok: false; code: 'OUTDATED'; detail: string }
  /**
   * 入力の誤り。保存先の行が0行、2行以上のときも、この形で返す（validation.md §3）。
   * 名前で探す保存（saveSettings、saveText、saveOptions）の保存先の0行、2行以上と、renameGroup の `to` が項目名か組み込みの候補と同じとき、confirmCustomer の注文の名前が2行以上のときも返す。
   * 保存の操作で、places が空の誤りがあるときは、保存先の行が0行（画面は再読み込みのボタンを出す。validation.md §3）。
   */
  | { ok: false; code: 'INVALID'; detail: string; errors: ValidationError[] }
  /** 知らない操作の名前。 */
  | { ok: false; code: 'UNKNOWN_OP'; detail: string }
  /** 引数が文字列でない、JSON として読めない、呼び出しの JSON や args の形が違う。 */
  | { ok: false; code: 'BAD_REQUEST'; detail: string }
  /**
   * モジュールまたはローダーの処理が例外を出した、モジュールを読み込めない。`adminCall` は例外を投げず、これを返す。
   * detail は固定の文（例外の種類と、止まった操作の名前だけ）。例外の文をそのまま入れない（メールアドレスが入り得る）。
   */
  | { ok: false; code: 'FAILED'; detail: string };

export type RejectionCode = AdminRejection['code'];

/** ローダーの処理が返す共通の拒否。画面のバージョンの確認をしないので OUTDATED を返さず、更新番号も下書きも入力も持たない。 */
export type LoaderRejection = Extract<
  AdminRejection,
  { code: 'NOT_OWNER' | 'NOT_SET_UP' | 'BUSY' | 'UNKNOWN_OP' | 'BAD_REQUEST' | 'FAILED' }
>;

// ---------------------------------------------------------------------------
// ローダーの処理（`result` の名前と細部は docs/to-be/spec/loader.md §15 と admin-api.md §5.1）
// ---------------------------------------------------------------------------

export type LoaderOpMap = {
  getSystemVersion: {
    args: Record<string, never>;
    data: {
      /** 稼働中のシステムのバージョン（v は付けない）。稼働中のバンドルが読めないとき（`_コード` タブが読めない）は null。 */
      systemVersion: string | null;
      /** 稼働バンドルの指定の保存場所（稼働中のバンドルが読めないときも、指定が指す保存場所）。指定がないときは NOT_SET_UP で拒否するので、null はない。 */
      activeSlot: 'A' | 'B';
      /** 戻す先があるか。 */
      canRollback: boolean;
      /** 戻す先のバージョン（v は付けない）。戻す先がない、または見出しが読めないときは null。 */
      previousVersion: string | null;
      /** 最後に更新した日時。更新したことがなければ null。 */
      lastUpdatedAt: IsoDateTime | null;
      /** 止まった場所。止まっていなければ null。 */
      stoppedAt: string | null;
    };
  };
  checkSystemUpdate: {
    args: Record<string, never>;
    data:
      | {
          result: 'available';
          /** 今のバージョン。今の保存場所が読めないとき null。 */
          currentVersion: string | null;
          /** 取ったバンドルのバージョン。 */
          version: string;
          /** 変更点の文。 */
          notes: string;
        }
      | { result: 'same'; version: string }
      | UpdateCheckFailed;
  };
  applySystemUpdate: {
    /** 確認したシステムのバージョン。取り直したバンドルのバージョンと違えば、何も変えずに拒否する（更新の照合）。 */
    args: { expectedVersion: string };
    data:
      | {
          result: 'updated';
          systemVersion: string;
          /** 更新の前に読めたバージョン。読めなかったとき null。 */
          previousVersion: string | null;
          republish: RepublishResult;
        }
      /** 取り直したバンドルが稼働中と同じ。保存と切り替えはしないが、列と行の追加とメニューの公開のやり直しは行う。 */
      | { result: 'same'; systemVersion: string; republish: RepublishResult }
      /** 更新の照合で違った。version は取り直したバンドルのバージョン。 */
      | { result: 'mismatch'; version: string }
      | {
          result: 'failed';
          stoppedAt: UpdateStage;
          /** 止まった後に動いているバージョン。読めなければ null。 */
          systemVersion: string | null;
          /** 取得と確認、列と行の追加が止めたときだけ。工程の中の例外では付けない。 */
          reason?: UpdateFailReason;
          /** reason が missingTabs のときだけ。 */
          missing?: string[];
        };
  };
  rollbackSystem: {
    args: Record<string, never>;
    data:
      | { result: 'rolledBack'; systemVersion: string; republish: RepublishResult }
      | { result: 'nothingToRollBack' };
  };
};

/** システムを更新の工程の名前（`OUCA_L_STOPPED_AT`、`stoppedAt` の値。docs/to-be/spec/loader.md §15.2）。 */
export type UpdateStage = 'fetch' | 'save' | 'switch' | 'align' | 'republish';
/** 取得と確認で止まった理由（docs/to-be/spec/loader.md §15.3）。 */
export type UpdateFailReason = 'fetch' | 'shape' | 'missingTabs';
export type UpdateCheckFailed = {
  result: 'failed';
  reason: UpdateFailReason;
  missing?: string[];
};
/** メニューの公開のやり直しの結果（docs/to-be/spec/loader.md §15.5）。 */
export type RepublishResult = 'done' | 'notPublished' | 'needsRepublish';

// ---------------------------------------------------------------------------
// モジュールの操作の補助の型
// ---------------------------------------------------------------------------

/** 行の ID と、読んだときの更新番号。 */
export type RowTarget = { id: string; revision: number };

/** 行を保存する操作の引数。id と revision が null なら新しい行。 */
export type SaveRowArgs<Fields> =
  { id: null; revision: null; fields: Fields } | { id: string; revision: number; fields: Fields };

/**
 * 注文時の選択肢の一括保存の引数。previousName は読んだときの名前（新しい選択肢は null）、before は読んだときのその名前の行
 * （行の順。新しい選択肢は空）、values は新しい並びの全候補（新しい候補は id が null）。候補は消せないので、before の行はすべて values に入る。
 */
export type SaveOrderChoicesArgs = {
  previousName: string | null;
  name: string;
  before: RowTarget[];
  values: (Omit<RowFields<OrderChoiceRow>, 'name'> & { id: string | null })[];
};

/**
 * 行を保存した結果。rewrittenTabs は、名前の変更で書き換えた（更新番号も上げた）ほかのタブ。画面は読み直す。
 * 項目名の変更は豆、選択肢、区分け、絞り込み、並べ替え。カテゴリ名の変更は豆。候補の名前の変更と削除は豆。グループ名の変更は項目と絞り込み。
 */
export type SaveRowData = { id: string; revision: number; rewrittenTabs: ValidatedTab[] };

export type RowFields<R extends { id: string; revision: number }> = Omit<R, 'id' | 'revision'>;

/**
 * values は項目の ID から値への対応。送ったキーだけ書き換え、送らなかったキーは残す。
 * 値が null のキーは消す（ItemValue の null は空の値を表す）。項目タブにない ID のキーは無視する。
 */
export type ProductFields = RowFields<ProductRow>;

/**
 * 項目の定義の欄。出し方（表示のしかた、グループ、カードと詳細に出すか）は送らない。サーバーが決める。
 */
export type ItemDefinitionFields = Pick<ItemRow, 'name' | 'kind' | 'levels' | 'endLow' | 'endHigh'>;

/** 足したアイコンの保存の欄。name は頭のない名前（サーバーが頭を付けて書く）。 */
export type AddedIconFields = Pick<AddedIconRow, 'name' | 'image'>;

/** saveSettings で変えられる設定。受付の値は saveReception で変える。 */
export type SettingsFields = Omit<SettingsRow, 'revisions' | keyof Reception>;
export type SettingName = keyof SettingsFields;

/** 受付の画面に要る値。値は今アプリに出ているもの（公開の前は設定タブの値）で、更新番号は設定タブの行のもの。 */
export type ReceptionState = Reception & {
  /** 一度でも公開したか。false なら画面は停止と再開のボタンを出さない。 */
  published: boolean;
  revisions: Record<keyof Reception, number>;
};

/** 並び替えの対象のタブ。行の ID を持つ9つのタブ（schema.ts の IdTab と同じ）。 */
export type ReorderableTab = IdTab;

/** 変更点の部分を表す、タブの名前。 */
type MenuTab<K extends keyof typeof MENU_TABS> = (typeof MENU_TABS)[K];

/** 前と後の値。 */
export type Change<T> = { before: T; after: T };

/** 表示設定のうち、変わった部分の名前。 */
export type DisplayPart =
  '項目の出し方' | MenuTab<'bands' | 'filters' | 'sorts' | 'texts'> | 'お気に入り';

/** 項目の定義の変更。出し方（表示のしかた、グループ、カードと詳細に出すか）は表示設定に、並びは orderChanged に入れる。 */
export type ItemChange = { id: string; name: string } & (
  | { state: 'added' | 'deleted' }
  | {
      state: 'changed';
      /** 名前を変えたときの、公開中の名前。 */
      renamedFrom: string | null;
      /** 種類、段階の数、小さい側の名前、大きい側の名前のうち、変えた欄。 */
      fields: string[];
    }
);

/** 豆の変更。名前は下書きのメニューの名前で、非表示にする豆と削除する豆は公開中のメニューの名前。 */
export type ProductChange = { id: string; name: string } & (
  | { state: 'shown' | 'hidden' | 'deleted' }
  | {
      state: 'changed';
      /** 売り切れと NEW の、変わったときの後の値。 */
      soldOut: boolean | null;
      isNew: boolean | null;
      /** 100g価格。カテゴリの価格を使う豆で、カテゴリの変更に同じ価格の変更が出ているときは null。 */
      price: Change<number> | null;
      /** 売り切れ、NEW、価格のほかに変えた欄（豆フォームの並び。項目の値は項目名）。 */
      fields: string[];
    }
);

/** 名前か、価格か、ほかの欄を変えた行。 */
type ChangedRow<Price> = {
  state: 'changed';
  /** 名前を変えたときの、公開中の名前。 */
  renamedFrom: string | null;
  prices: Price[];
  /** 名前と価格のほかに変えた欄。 */
  fields: string[];
};

export type CategoryChange = { id: string; name: string } & (
  { state: 'added' | 'deleted' } | ChangedRow<{ kind: 'price100g' } & Change<number>>
);

export type DeliveryChange = { id: string; name: string } & (
  | { state: 'enabled' | 'disabled' }
  | ChangedRow<
      | ({ kind: 'fee' } & Change<number>)
      /** 送料無料になる豆代。null は条件なし（0 は常に送料無料で、null とは別）。 */
      | ({ kind: 'freeShippingFrom' } & Change<number | null>)
    >
);

/** 注文時の選択肢の、名前1つの変更。 */
export type OrderChoiceChange = {
  name: string;
  /** 候補ごとの変更。id は注文時の選択肢タブの行の ID。 */
  values: ({ id: string; value: string } & (
    | { state: 'enabled' | 'disabled' }
    | {
        state: 'changed';
        /** 選択肢の名前か候補を変えたときの、公開中の名前と候補。 */
        renamedFrom: { name: string; value: string } | null;
        /** 料金。シートの空は 0 として比べる。 */
        fee: Change<number> | null;
      }
  ))[];
  /** 両方のメニューにある候補の並びが変わったか。 */
  reordered: boolean;
};

/** 選択式の項目1つの、候補の変更。候補の名前の変更は、消した候補と足した候補として出す。 */
export type OptionChange = {
  itemId: string;
  item: string;
  added: string[];
  removed: string[];
  reordered: boolean;
};

/**
 * 前回の公開からの変更点（仕様 admin-api.md §5.5「変更点の形」）。画面の行の並びは changeRows（admin-destinations.ts）で作る。
 * 配列の欄は1件が1行（amounts と display は、空でなければ全体で1行）。
 * 初めての公開では、表示の豆すべてだけを入れる。
 */
export type PublishChanges = {
  /** 公開中のメニューがないか。 */
  firstPublish: boolean;
  /** この公開で注文の受付が始まるか（初めての公開で、設定タブの受付中がオン）。件数には数えない。 */
  startsAccepting: boolean;
  /** 未公開の変更の件数。画面の行の数。 */
  count: number;
  categories: CategoryChange[];
  items: ItemChange[];
  /** 注文数量のうち、変わった設定名（量の5つの上限と1杯あたりg。SETTING_ROWS の順）。 */
  amounts: string[];
  /** 案内文が変わったか。 */
  guideChanged: boolean;
  /** 表示設定のうち、変わった部分（項目の出し方、区分け、絞り込み、並べ替え、文言、お気に入りの順）。 */
  display: DisplayPart[];
  deliveries: DeliveryChange[];
  orderChoices: OrderChoiceChange[];
  options: OptionChange[];
  /** 画像を変えた足したアイコンの名前。 */
  iconImages: string[];
  /** 並びが変わったもの（豆、カテゴリ、項目、受け取り方法、注文時の選択肢の順）。 */
  orderChanged: MenuTab<'products' | 'categories' | 'items' | 'deliveries' | 'orderChoices'>[];
  products: ProductChange[];
  /** 公開する内容は違うのに、ほかの欄がすべて空か。変更点の計算が、メニューの新しい欄に追いついていないときの保険。公開中の内容が読めないときも true（docs/to-be/spec/admin-api.md §2）。 */
  otherChanged: boolean;
};

/** 未公開の変更の有無と件数。ホーム、豆の一覧、変更内容の確認で同じ数になる。 */
export type UnpublishedState = {
  hasUnpublishedChanges: boolean;
  /** 変更内容の確認の画面の行の数。検証の誤りがあって数えられないときは null（有無は true）。 */
  unpublishedCount: number | null;
};

export type HomeData = UnpublishedState & {
  systemVersion: string;
  needsRepublish: boolean;
  /** 今アプリに出ている受付中。公開したことがなければ null。 */
  accepting: boolean | null;
  /** 最終公開日時。公開したことがなければ null。 */
  publishedAt: IsoDateTime | null;
  /** 今週の初日（YYYY-MM-DD。月曜）。 */
  weekStartedOn: string;
  /** 今週の注文の件数。キャンセルの注文を除く。 */
  weekOrderCount: number;
  /** 今週の金額。キャンセルの注文を除く。 */
  weekTotal: number;
  /** 状態が「新規」の注文の件数。 */
  newOrderCount: number;
  /** 直近7日の、通知メールの送信の失敗の件数。 */
  notifyFailures7d: number;
  /** 名寄せの確認待ちの件数（ダッシュボードにも出す）。 */
  pendingMergeCount: number;
};

/** 注文の一覧の1件。端末ID、requestId、お気に入りの豆の ID は画面に渡さない。 */
export type AdminOrder = Omit<OrderRow, 'requestId' | 'deviceId' | 'favoriteIds'> & {
  lines: Pick<
    OrderLineRow,
    'productName' | 'grams' | 'price100g' | 'lineTotal' | 'choices' | 'choicesFee'
  >[];
};

export type DashboardData = {
  /** 最後に更新した日時（ダッシュボードタブの A列のセル。schema.ts の `DASHBOARD.updatedAt`）。まだ更新していなければ null。 */
  updatedAt: IsoDateTime | null;
  byProduct: {
    productName: string;
    grams: number;
    buyers: number;
    repeatBuyers: number;
    hearts: number;
  }[];
  byWeek: { weekStartedOn: string; orderCount: number; total: number; grams: number }[];
  byPerson: {
    name: string;
    orderCount: number;
    lastOrderedOn: string;
    grams: number;
    topProducts: string[];
    favorites: string[];
    /** 段階評価の項目名から、量で重み付けした平均。 */
    scaleAverages: Record<string, number>;
  }[];
  /** 人ごとの表の平均の列の項目名の並び（設計書 §5.2）。`byPerson[].scaleAverages` の鍵はこの中の名前。 */
  scaleItems: string[];
  /**
   * `scaleItems` の名前ごとの段階の情報。今の項目タブの値で、集計した時点の値ではない。
   * 今の項目にない名前（消した項目、名前を変えた項目）と、段階の数が3から10でない項目は含まない。
   */
  scaleItemDetails: Record<string, { levels: number; endLow: string; endHigh: string }>;
  pendingMergeCount: number;
  /** 表を集計した時点の期間。設定が空欄か候補にない値のときは全期間で集計するので「全期間」。まだ更新していないときと、この欄がない形のシートでは null。 */
  period: AggregationPeriod | null;
  /** 受付日時を読めない注文の件数（キャンセルを除く。期間を問わない）。まだ更新していないときと、この欄がない形のシートでは null。 */
  undatedOrderCount: number | null;
  /** 設定タブの今の「集計の期間」。`period` と違うことがある。空欄と候補にない値は空文字（全期間とみなす）。`revision` は `saveSettings` に送る更新番号。 */
  periodSetting: { value: AggregationPeriod | ''; revision: number };
};

/** 名寄せの確定の1行分。注文の名前の行の「集計に使う名前」と「確認」を書き換える。 */
export type CustomerChange = { orderName: string; mergedName: string; confirmed: boolean };

/** 名寄せの候補の1つ。`clue` は手がかり（`device` 同じ端末、`spelling` 書き方をそろえると同じ、`prefix` 名前の始まりが同じ）。 */
export type MergeCandidate = { orderName: string; clue: 'device' | 'spelling' | 'prefix' };

/** `listCustomers` が返す行。お客さんタブの1行に、画面で使う欄を足したもの。 */
export type ListedCustomer = CustomerRow & {
  /** 候補の理由から読み取った候補（理由の順）。 */
  candidates: MergeCandidate[];
  /** 最初の注文の日付（YYYY-MM-DD）。読めなければ空文字。 */
  firstOrderedOn: string;
  /** キャンセルでない最後の注文の日付（YYYY-MM-DD）。呼んだ時点の DB タブから求める。読める受付日時がなければ空文字。 */
  lastOrderedOn: string;
};

// ---------------------------------------------------------------------------
// モジュールの操作ごとの引数 args と、成功のときの data
// ---------------------------------------------------------------------------

export type ModuleOpMap = {
  getHome: { args: Record<string, never>; data: HomeData };

  listProducts: {
    args: Record<string, never>;
    data: UnpublishedState & {
      /** 表示と非表示の両方。豆の表の行の順（おすすめ順）。 */
      products: ProductRow[];
      items: ItemRow[];
      optionColumns: OptionColumn[];
      categories: CategoryRow[];
    };
  };
  /** 豆を1つ保存する。id が null なら新しい豆で、表示しない状態で保存し、豆の ID を振る（R-13）。 */
  saveProduct: { args: SaveRowArgs<ProductFields>; data: SaveRowData };
  /** 表示、売り切れ、NEW の切り替え。1つの豆の1回の保存。 */
  setProductFlags: {
    args: {
      id: string;
      revision: number;
      flags: { visible?: boolean; soldOut?: boolean; isNew?: boolean };
    };
    data: SaveRowData;
  };
  /** 選んだ豆をまとめて消す。1つでも更新番号が違うか、行が1つに決まらなければ、1つも消さない。 */
  deleteProducts: { args: { targets: RowTarget[] }; data: { ids: string[] } };
  /** 未公開の変更の有無と件数だけを返す。豆の一覧が、保存の後に件数を読み直すために呼ぶ。 */
  getUnpublishedCount: { args: Record<string, never>; data: UnpublishedState };

  getSettings: {
    args: Record<string, never>;
    data: { settings: SettingsRow; categories: CategoryRow[]; deliveries: DeliveryRow[] };
  };
  /** 設定の画面の保存。変えた設定だけを、読んだときの更新番号つきで送る。 */
  saveSettings: {
    args: {
      changes: { [K in SettingName]?: { value: SettingsFields[K]; revision: number } };
    };
    data: { revisions: Partial<Record<SettingName, number>> };
  };
  /** 受付の画面の値。下書きの誤りや公開中のメニューの破損に影響されずに読める。 */
  getReception: { args: Record<string, never>; data: ReceptionState };
  /** 受付の値を、切り替えでなく目的の状態で3つとも送る。公開せずにアプリに反映する。 */
  saveReception: {
    args: { values: Reception; revisions: Record<keyof Reception, number> };
    data: ReceptionState;
  };
  saveCategory: { args: SaveRowArgs<RowFields<CategoryRow>>; data: SaveRowData };
  /** カテゴリ1行の削除。豆（表示と非表示の両方）が使っているときは、消さずに INVALID を返す。 */
  deleteCategory: { args: RowTarget; data: { id: string } };
  saveDelivery: { args: SaveRowArgs<RowFields<DeliveryRow>>; data: SaveRowData };

  /** 注文時の選択肢の全行（行の順）。空の ID を振るとき BUSY。 */
  getOrderChoices: { args: Record<string, never>; data: { orderChoices: OrderChoiceRow[] } };
  /**
   * 注文時の選択肢の名前1つ分の全候補と並びを、1回で保存する。追加と編集で、「有効」を外すも含む。
   * 候補1つだけを消す操作は作らない。名前を変えても、過去の注文は書き換えない。
   */
  saveOrderChoices: { args: SaveOrderChoicesArgs; data: { values: RowTarget[] } };
  /**
   * 注文時の選択肢の名前1つ分の全行を、1回で消す。before は読んだときのその名前の行（行の順）で、今の行と一致するときだけ消す。
   * 過去の注文は書き換えない。
   */
  deleteOrderChoices: { args: { name: string; before: RowTarget[] }; data: { ids: string[] } };

  /** 足したアイコンの全行（行の順）。name は頭 `追加_` が付いた形のまま。空の ID を振るとき BUSY。 */
  listAddedIcons: { args: Record<string, never>; data: { icons: AddedIconRow[] } };
  /**
   * 足したアイコン1行の追加と編集。fields.name はオーナーが入力した、頭のない名前。サーバーが保存のとき withAddedIconPrefix で頭を付けて書く。
   * 名前を変えると、旧い名前を使う豆（表示と非表示の両方）とカテゴリのアイコンの欄も書き換える。rewrittenTabs は書き換えた分だけ `豆`、`カテゴリ`。
   */
  saveAddedIcon: { args: SaveRowArgs<AddedIconFields>; data: SaveRowData };
  /**
   * 足したアイコン1行の削除。豆（表示と非表示の両方）かカテゴリが使っているときは、消さずに INVALID を返す。
   */
  deleteAddedIcon: { args: RowTarget; data: { id: string } };

  /**
   * 並び替えの保存。before は読んだときの並びの行の ID と更新番号の組すべて、after は新しい並びの行の ID。
   * 今の並びと更新番号がすべて一致するときだけ並べ替える。更新番号は上げない。
   */
  reorderRows: {
    args: { tab: ReorderableTab; before: RowTarget[]; after: string[] };
    data: { order: string[] };
  };

  /** 変更点の確認。検証の誤りがあれば INVALID で返す。 */
  previewPublish: {
    args: Record<string, never>;
    data: {
      draftHash: string;
      changes: PublishChanges;
      /** 公開を押し直す必要があるか（getHome と同じ）。 */
      needsRepublish: boolean;
    };
  };
  /** 公開前のプレビュー用に、下書きから作ったメニューを返す。空の ID を振るほかは何も書かない。version は 'draft'、publishedAt は作った日時。検証の誤りがあれば INVALID で返す。 */
  getDraftCatalog: {
    args: Record<string, never>;
    data: { catalog: Catalog };
  };
  /** 公開。previewPublish が返した draftHash を送る。今の下書きと違えば DRAFT_CHANGED。公開でも検証をやり直す。 */
  publish: {
    args: { draftHash: string };
    data: { publishedAt: IsoDateTime; catalogVersion: string; productCount: number };
  };

  /**
   * 注文の一覧。from と to は日付（YYYY-MM-DD。その日を含む）。両方 null なら直近8週間。
   * from だけが null なら to までの全期間（受付日時を読めない注文も含み、先頭に返す）、to だけが null なら from から今まで。
   * 新しい順に最大100件。status が「完了」のときは、未入金を先頭に並べてから100件で切る。
   * matchedCount は切る前の条件に合う件数。unconfirmedPaymentCount はそのうちの未入金の件数で、status が「完了」でなければ null。
   */
  listOrders: {
    args: { from: string | null; to: string | null; status: OrderStatus | null };
    data: {
      orders: AdminOrder[];
      truncated: boolean;
      matchedCount: number;
      unconfirmedPaymentCount: number | null;
    };
  };
  /** 注文の状態の変更。受付番号で探し、更新番号を持たない。受付番号が見つからないときは BAD_REQUEST。 */
  setOrderStatus: {
    args: { orderNo: string; status: OrderStatus };
    data: { orderNo: string; status: OrderStatus };
  };
  /** 入金の確認の記録と取り消し。受付番号で探し、更新番号を持たない。受付番号が見つからないときは BAD_REQUEST。 */
  setOrderPayment: {
    args: { orderNo: string; paymentConfirmed: boolean };
    data: { orderNo: string; paymentConfirmed: boolean };
  };

  getDashboard: { args: Record<string, never>; data: DashboardData };
  refreshDashboard: { args: Record<string, never>; data: DashboardData };
  listCustomers: {
    args: Record<string, never>;
    /** お客さんタブの全部の行（行の順）と、名寄せの確認待ちの件数。 */
    data: { customers: ListedCustomer[]; pendingMergeCount: number };
  };
  /**
   * 名寄せの確定。複数の行を1回のロックでまとめて書く。注文の名前で探し、更新番号を持たない。
   * `changes` が空、同じ注文の名前が2つ、お客さんタブに0行の名前があるときは BAD_REQUEST、2行以上の名前があるときは INVALID で、どれも何も書かない。
   */
  confirmCustomer: {
    args: { changes: CustomerChange[] };
    /** 変えた行（`changes` の順）。 */
    data: { customers: CustomerRow[] };
  };

  getDisplaySettings: {
    args: Record<string, never>;
    data: {
      items: ItemRow[];
      optionColumns: OptionColumn[];
      bands: BandRow[];
      filters: FilterRow[];
      sorts: SortRow[];
      texts: TextRow[];
    };
  };
  /**
   * 項目1行の保存。豆タブに列を作らず、豆の行も書き換えない（項目名の変更も同じ）。
   * 選択式の項目を足すと、選択肢タブに列を作り、rewrittenTabs に `選択肢` を入れる（選択式でなければ空）。
   * 既存の項目の種類と段階の数は変えられない（INVALID）。空か不正な値を直す保存は受け付ける。
   */
  saveItem: { args: SaveRowArgs<ItemDefinitionFields>; data: SaveRowData };
  /**
   * 項目1行の削除。項目の行と、その項目の選択肢の列、区分けの行、無効の絞り込みと並べ替えの行を消す。豆の行は書き換えない。
   * 有効な絞り込みか並べ替えが使っているとき、有効な絞り込みが指すグループの最後の1件のときは INVALID。
   * rewrittenTabs は、行か列を消したほかのタブ。
   */
  deleteItem: { args: RowTarget; data: { id: string; rewrittenTabs: ValidatedTab[] } };
  /**
   * グループの名前の変更。from のグループに属していた項目の行（読んだときの ID と更新番号すべて）が、今と一致するときだけ書き換える。
   * to が空（前後の空白を取り除いて判断）なら BAD_REQUEST、to が項目名か組み込みの候補と同じなら INVALID、既にあるグループの名前ならまとまる（許す）。
   */
  renameGroup: {
    args: { from: string; to: string; items: RowTarget[] };
    data: { revisions: Record<string, number>; rewrittenTabs: ValidatedTab[] };
  };
  /**
   * 選択式の項目の候補1列の保存（足す、並べ替え、名前の変更、消す）。revision は列の更新番号。
   * previousName が null なら新しい候補。名前を変えた候補は豆タブの値も書き換え、今の候補のうちどの previousName にも出ないもの（消した候補）は豆タブの値から外す。
   */
  saveOptions: {
    args: {
      item: string;
      revision: number;
      options: { name: string; previousName: string | null }[];
    };
    data: { revision: number; rewrittenTabs: ValidatedTab[] };
  };
  saveBand: { args: SaveRowArgs<RowFields<BandRow>>; data: SaveRowData };
  deleteBand: { args: RowTarget; data: { id: string } };
  saveFilter: { args: SaveRowArgs<RowFields<FilterRow>>; data: SaveRowData };
  saveSort: { args: SaveRowArgs<RowFields<SortRow>>; data: SaveRowData };
  /** 文言の保存。場所で探す（0行、2行以上は INVALID）。text が空なら既定の文言を使う。 */
  saveText: {
    args: { place: string; revision: number; text: string };
    data: { revision: number };
  };
};

// 一覧と対応表の鍵が食い違ったら、型チェックで落ちる。
type Assert<T extends true> = T;
type SameKeys<A, B> = [keyof A] extends [B] ? ([B] extends [keyof A] ? true : false) : false;
export type _ModuleOpsMatch = Assert<SameKeys<ModuleOpMap, ModuleOp>>;
export type _LoaderOpsMatch = Assert<SameKeys<LoaderOpMap, LoaderOp>>;
export type _OpIO = Assert<ModuleOpMap extends Record<ModuleOp, OpIO> ? true : false>;
