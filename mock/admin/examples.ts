// 管理画面の手元の確認用のモック。操作ごとの呼び出しの JSON と成功の例、拒否の例、境界の例。
// 型（src/shared/admin-api.ts）に合うことは、satisfies と npm run typecheck で確認する。
// ダミーの名前だけを使う。メールアドレスを含めない。
import type {
  AdminRejection,
  HomeData,
  LoaderOp,
  LoaderOpMap,
  LoaderRequest,
  ModuleOp,
  ModuleOpMap,
  ModuleRequest,
  ProductFields,
  PublishChanges,
  ReceptionState,
  RejectionCode,
} from '../../src/shared/admin-api';
import type {
  AddedIconRow,
  BandRow,
  Catalog,
  CategoryRow,
  CustomerRow,
  DeliveryRow,
  FilterRow,
  ItemRow,
  OptionColumn,
  OrderChoiceRow,
  ProductRow,
  Reception,
  SettingsRow,
  SortRow,
  TextRow,
} from '../../src/shared/types';
import catalogJson from '../catalog.json';

const V = '1.3.0';

const product: ProductRow = {
  id: 'b7k2m9q4x',
  visible: true,
  soldOut: false,
  isNew: true,
  category: 'STANDARD',
  name: 'ケニア',
  icon: '',
  description: 'ベリーのような酸味',
  price100g: null,
  values: { i2k9m4p7s: 5, i4m6n8b1v: ['ベリー'] },
  revision: 3,
};
const { id: _id, revision: _rev, ...productFields } = product;
const newProductFields: ProductFields = { ...productFields, name: '新しい豆', visible: false };

const categories: CategoryRow[] = [
  {
    id: 'c3h8k2m5p',
    name: 'STANDARD',
    price100g: 500,
    decaf: false,
    icon: '',
    description: '',
    revision: 1,
  },
];
const ICON_IMAGE = 'data:image/png;base64,iVBORw0KGgo=';
const orderChoiceRow: OrderChoiceRow = {
  id: 'o3k7m1p5s',
  name: '挽き方',
  value: '中挽き',
  fee: 50,
  enabled: true,
  revision: 1,
};
const addedIconRow: AddedIconRow = {
  id: 'a3k5m7n9p',
  name: '追加_ゲイシャ',
  image: ICON_IMAGE,
  revision: 1,
};

const deliveries: DeliveryRow[] = [
  {
    id: 'd4j7n1q6r',
    name: '手渡し',
    fee: 0,
    freeShippingFrom: null,
    description: '',
    enabled: true,
    revision: 1,
  },
];
const items: ItemRow[] = [
  {
    id: 'i2k9m4p7s',
    name: '焙煎度',
    kind: '段階評価',
    levels: 7,
    endLow: '浅',
    endHigh: '深',
    display: 'ドット',
    group: '',
    onCard: true,
    onDetail: true,
    revision: 1,
  },
  {
    id: 'i4m6n8b1v',
    name: 'タグ',
    kind: '選択式（複数選択）',
    levels: null,
    endLow: '',
    endHigh: '',
    display: 'チップ',
    group: '',
    onCard: true,
    onDetail: true,
    revision: 1,
  },
];
const optionColumns: OptionColumn[] = [
  { item: 'タグ', options: ['ベリー', 'ナッツ'], revision: 2 },
];
const bands: BandRow[] = [
  { id: 'r5m8q2t6w', item: '焙煎度', name: '浅め', from: 1, to: 2, revision: 1 },
];
const filters: FilterRow[] = [
  { id: 'f6n3r9u2x', label: 'デカフェのみ', target: 'デカフェ', enabled: true, revision: 1 },
];
const sorts: SortRow[] = [
  {
    id: 's7p4t1w8y',
    label: 'おすすめ順',
    target: 'おすすめ順',
    direction: '',
    enabled: true,
    revision: 1,
  },
];
const texts: TextRow[] = [{ place: '見出し', text: '', revision: 1 }];
const settings: SettingsRow = {
  accepting: true,
  closedMessage: '現在、ご注文の受付を停止しています。',
  notice: '',
  guide: '',
  maxTypes: 3,
  maxTotalGrams: 450,
  minGrams: 100,
  maxGramsPerItem: 300,
  stepGrams: 50,
  gramsPerCup: 15,
  favoritesEnabled: true,
  aggregationPeriod: '全期間',
  notifyEmail: '',
  revisions: {
    accepting: 1,
    closedMessage: 1,
    notice: 1,
    guide: 1,
    maxTypes: 1,
    maxTotalGrams: 1,
    minGrams: 1,
    maxGramsPerItem: 1,
    stepGrams: 1,
    gramsPerCup: 1,
    favoritesEnabled: 1,
    aggregationPeriod: 1,
    notifyEmail: 1,
  },
};
const customer: CustomerRow = {
  orderName: '佐藤花子',
  mergedName: '佐藤',
  confirmed: true,
  reason: '同じ端末から「佐藤」の注文あり',
  firstOrderedAt: '2026-12-05T10:00:00+09:00',
  orderCount: 1,
};
/** 未公開の変更の有無と件数。ホーム、豆の一覧、変更内容の確認で同じ数にする（changes.count）。 */
const unpublished = { hasUnpublishedChanges: true, unpublishedCount: 2 };
const home: HomeData = {
  systemVersion: V,
  needsRepublish: false,
  accepting: true,
  publishedAt: '2026-11-21T09:00:00+09:00',
  ...unpublished,
  weekStartedOn: '2026-11-30',
  weekOrderCount: 4,
  weekTotal: 6200,
  newOrderCount: 2,
  notifyFailures7d: 0,
  pendingMergeCount: 1,
};
/** 変更点が何もない形。変わる欄だけを差し替えて使う。 */
const noChanges: PublishChanges = {
  firstPublish: false,
  startsAccepting: false,
  count: 0,
  categories: [],
  items: [],
  amounts: [],
  guideChanged: false,
  display: [],
  deliveries: [],
  orderChoices: [],
  options: [],
  iconImages: [],
  orderChanged: [],
  products: [],
  otherChanged: false,
};
const changes: PublishChanges = {
  ...noChanges,
  count: unpublished.unpublishedCount,
  categories: [
    {
      id: 'c3h8k2m5p',
      name: 'STANDARD',
      state: 'changed',
      renamedFrom: null,
      prices: [{ kind: 'price100g', before: 500, after: 550 }],
      fields: [],
    },
  ],
  products: [{ id: 'b7k2m9q4x', name: 'ケニア', state: 'shown' }],
};
const receptionValues: Reception = {
  accepting: true,
  closedMessage: '現在、ご注文の受付を停止しています。',
  notice: '',
};
const reception: ReceptionState = {
  ...receptionValues,
  published: true,
  revisions: { accepting: 1, closedMessage: 1, notice: 1 },
};
const stopped: ReceptionState = {
  ...reception,
  accepting: false,
  revisions: { accepting: 2, closedMessage: 2, notice: 2 },
};
const dashboard = {
  updatedAt: '2026-12-06T09:00:00+09:00',
  byProduct: [{ productName: 'ケニア', grams: 400, buyers: 3, repeatBuyers: 1, hearts: 2 }],
  byWeek: [{ weekStartedOn: '2026-11-30', orderCount: 4, total: 6200, grams: 1200 }],
  byPerson: [
    {
      name: '佐藤',
      orderCount: 4,
      lastOrderedOn: '2026-12-05',
      grams: 800,
      topProducts: ['ケニア'],
      favorites: ['ケニア'],
      scaleAverages: { 焙煎度: 4.2 },
    },
  ],
  scaleItems: ['焙煎度'],
  scaleItemDetails: { 焙煎度: { levels: 7, endLow: '浅', endHigh: '深' } },
  pendingMergeCount: 1,
  period: '全期間' as const,
  undatedOrderCount: 0,
  periodSetting: { value: '直近12週' as const, revision: 2 },
};
const HASH = 'a3f1c9d2e7b84a5069d1c2e3f4a5b6c7d8e9f0a1b2c3d4e5f60718293a4b5c6d';
const saved = { id: 'b7k2m9q4x', revision: 4, rewrittenTabs: [] };
const order = {
  status: '新規' as const,
  paymentConfirmed: false,
  orderNo: '261205-01',
  receivedAt: '2026-12-05T10:00:00+09:00',
  name: '佐藤',
  delivery: '手渡し',
  subtotal: 1500,
  shipping: 0,
  total: 1500,
  grams: 300,
  summary: 'ケニア 300g',
  favoriteNames: ['ケニア'],
  note: '',
  lines: [
    {
      productName: 'ケニア',
      grams: 300,
      price100g: 500,
      lineTotal: 1500,
      choices: {},
      choicesFee: 0,
    },
  ],
};
/** 注文時の選択肢（挽き方 中挽き、料金 50円）を選んだ明細がある注文。小計は豆の代金 650円 + 50円。 */
const orderWithChoices = {
  ...order,
  orderNo: '261205-02',
  subtotal: 700,
  total: 700,
  grams: 100,
  summary: 'エチオピア 100g（中挽き）',
  favoriteNames: [],
  lines: [
    {
      productName: 'エチオピア',
      grams: 100,
      price100g: 650,
      lineTotal: 700,
      choices: { 挽き方: '中挽き' },
      choicesFee: 50,
    },
  ],
};
const none = {} as Record<string, never>;

// ---------------------------------------------------------------------------
// ローダーの処理（呼び出しの JSON は systemVersion を持たない）
// ---------------------------------------------------------------------------

export const loaderRequests = {
  getSystemVersion: { op: 'getSystemVersion', args: none },
  checkSystemUpdate: { op: 'checkSystemUpdate', args: none },
  applySystemUpdate: { op: 'applySystemUpdate', args: { expectedVersion: '1.4.0' } },
  rollbackSystem: { op: 'rollbackSystem', args: none },
} satisfies { [K in LoaderOp]: LoaderRequest<K> };

export const loaderData = {
  getSystemVersion: {
    systemVersion: V,
    activeSlot: 'A',
    canRollback: false,
    previousVersion: null,
    lastUpdatedAt: null,
    stoppedAt: null,
  },
  checkSystemUpdate: {
    result: 'available',
    currentVersion: V,
    version: '1.4.0',
    notes: '絞り込みの見た目を変更しました',
  },
  applySystemUpdate: {
    result: 'updated',
    systemVersion: '1.4.0',
    previousVersion: V,
    republish: 'done',
  },
  rollbackSystem: { result: 'rolledBack', systemVersion: V, republish: 'done' },
} satisfies { [K in LoaderOp]: LoaderOpMap[K]['data'] };

// ---------------------------------------------------------------------------
// モジュールの操作（呼び出しの JSON は systemVersion を持つ）
// ---------------------------------------------------------------------------

export const moduleRequests = {
  getHome: { op: 'getHome', systemVersion: V, args: none },
  listProducts: { op: 'listProducts', systemVersion: V, args: none },
  saveProduct: {
    op: 'saveProduct',
    systemVersion: V,
    args: { id: 'b7k2m9q4x', revision: 3, fields: productFields },
  },
  setProductFlags: {
    op: 'setProductFlags',
    systemVersion: V,
    args: { id: 'b7k2m9q4x', revision: 3, flags: { soldOut: true } },
  },
  deleteProducts: {
    op: 'deleteProducts',
    systemVersion: V,
    args: {
      targets: [
        { id: 'b7k2m9q4x', revision: 3 },
        { id: 'b3n8x1c5d', revision: 1 },
      ],
    },
  },
  getUnpublishedCount: { op: 'getUnpublishedCount', systemVersion: V, args: none },
  getSettings: { op: 'getSettings', systemVersion: V, args: none },
  saveSettings: {
    op: 'saveSettings',
    systemVersion: V,
    args: { changes: { favoritesEnabled: { value: false, revision: 1 } } },
  },
  getReception: { op: 'getReception', systemVersion: V, args: none },
  saveReception: {
    op: 'saveReception',
    systemVersion: V,
    args: {
      values: { ...receptionValues, accepting: false },
      revisions: reception.revisions,
    },
  },
  saveCategory: {
    op: 'saveCategory',
    systemVersion: V,
    args: {
      id: 'c3h8k2m5p',
      revision: 1,
      fields: {
        name: 'STANDARD',
        price100g: 550,
        decaf: false,
        icon: '',
        description: '',
      },
    },
  },
  deleteCategory: {
    op: 'deleteCategory',
    systemVersion: V,
    args: { id: 'c3h8k2m5p', revision: 1 },
  },
  saveDelivery: {
    op: 'saveDelivery',
    systemVersion: V,
    args: {
      id: null,
      revision: null,
      fields: { name: '郵送', fee: 300, freeShippingFrom: null, description: '', enabled: true },
    },
  },
  getOrderChoices: { op: 'getOrderChoices', systemVersion: V, args: none },
  saveOrderChoices: {
    op: 'saveOrderChoices',
    systemVersion: V,
    args: {
      previousName: '挽き方',
      name: '挽き方',
      before: [{ id: 'o3k7m1p5s', revision: 1 }],
      values: [
        { id: 'o3k7m1p5s', value: '中挽き', fee: 50, enabled: true },
        { id: null, value: '細挽き', fee: 50, enabled: true },
      ],
    },
  },
  deleteOrderChoices: {
    op: 'deleteOrderChoices',
    systemVersion: V,
    args: { name: '挽き方', before: [{ id: 'o3k7m1p5s', revision: 1 }] },
  },
  listAddedIcons: { op: 'listAddedIcons', systemVersion: V, args: none },
  saveAddedIcon: {
    op: 'saveAddedIcon',
    systemVersion: V,
    args: {
      id: 'a3k5m7n9p',
      revision: 1,
      fields: { name: 'ゲイシャ', image: ICON_IMAGE },
    },
  },
  deleteAddedIcon: {
    op: 'deleteAddedIcon',
    systemVersion: V,
    args: { id: 'a3k5m7n9p', revision: 1 },
  },
  reorderRows: {
    op: 'reorderRows',
    systemVersion: V,
    args: {
      tab: '豆',
      before: [
        { id: 'b7k2m9q4x', revision: 3 },
        { id: 'b3n8x1c5d', revision: 1 },
      ],
      after: ['b3n8x1c5d', 'b7k2m9q4x'],
    },
  },
  previewPublish: { op: 'previewPublish', systemVersion: V, args: none },
  getDraftCatalog: { op: 'getDraftCatalog', systemVersion: V, args: none },
  publish: { op: 'publish', systemVersion: V, args: { draftHash: HASH } },
  listOrders: {
    op: 'listOrders',
    systemVersion: V,
    args: { from: null, to: null, status: null },
  },
  setOrderStatus: {
    op: 'setOrderStatus',
    systemVersion: V,
    args: { orderNo: '261205-01', status: '完了' },
  },
  setOrderPayment: {
    op: 'setOrderPayment',
    systemVersion: V,
    args: { orderNo: '261205-01', paymentConfirmed: true },
  },
  getDashboard: { op: 'getDashboard', systemVersion: V, args: none },
  refreshDashboard: { op: 'refreshDashboard', systemVersion: V, args: none },
  listCustomers: { op: 'listCustomers', systemVersion: V, args: none },
  confirmCustomer: {
    op: 'confirmCustomer',
    systemVersion: V,
    args: {
      changes: [
        { orderName: '佐藤', mergedName: '佐藤', confirmed: true },
        { orderName: '佐藤花子', mergedName: '佐藤', confirmed: true },
      ],
    },
  },
  getDisplaySettings: { op: 'getDisplaySettings', systemVersion: V, args: none },
  saveItem: {
    op: 'saveItem',
    systemVersion: V,
    args: {
      id: null,
      revision: null,
      fields: {
        name: '甘味',
        kind: '段階評価',
        levels: 5,
        endLow: '弱',
        endHigh: '強',
      },
    },
  },
  deleteItem: { op: 'deleteItem', systemVersion: V, args: { id: 'i8q3t6w9z', revision: 1 } },
  saveOptions: {
    op: 'saveOptions',
    systemVersion: V,
    args: {
      item: 'タグ',
      revision: 2,
      options: [
        { name: 'ベリー', previousName: 'ベリー' },
        { name: 'ナッツ類', previousName: 'ナッツ' },
        { name: 'チョコ', previousName: null },
      ],
    },
  },
  renameGroup: {
    op: 'renameGroup',
    systemVersion: V,
    args: { from: '味のバランス', to: '味の特徴', items: [{ id: 'i2k9m4p7s', revision: 1 }] },
  },
  saveBand: {
    op: 'saveBand',
    systemVersion: V,
    args: {
      id: 'r5m8q2t6w',
      revision: 1,
      fields: { item: '焙煎度', name: '浅め', from: 1, to: 3 },
    },
  },
  deleteBand: { op: 'deleteBand', systemVersion: V, args: { id: 'r5m8q2t6w', revision: 1 } },
  saveFilter: {
    op: 'saveFilter',
    systemVersion: V,
    args: {
      id: 'f6n3r9u2x',
      revision: 1,
      fields: { label: 'デカフェのみ', target: 'デカフェ', enabled: false },
    },
  },
  saveSort: {
    op: 'saveSort',
    systemVersion: V,
    args: {
      id: null,
      revision: null,
      fields: { label: '価格が安い順', target: '価格', direction: '小さい順', enabled: true },
    },
  },
  saveText: {
    op: 'saveText',
    systemVersion: V,
    args: { place: '見出し', revision: 1, text: 'COFFEE MENU' },
  },
} satisfies { [K in ModuleOp]: ModuleRequest<K> };

export const moduleData = {
  getHome: home,
  listProducts: { products: [product], items, optionColumns, categories, ...unpublished },
  saveProduct: saved,
  setProductFlags: { ...saved, revision: 4 },
  deleteProducts: { ids: ['b7k2m9q4x', 'b3n8x1c5d'] },
  getUnpublishedCount: unpublished,
  getSettings: { settings, categories, deliveries },
  saveSettings: { revisions: { favoritesEnabled: 2 } },
  getReception: reception,
  saveReception: stopped,
  saveCategory: { id: 'c3h8k2m5p', revision: 2, rewrittenTabs: ['豆'] },
  deleteCategory: { id: 'c3h8k2m5p' },
  saveDelivery: { id: 'd5k8p2s7t', revision: 1, rewrittenTabs: [] },
  getOrderChoices: { orderChoices: [orderChoiceRow] },
  saveOrderChoices: {
    values: [
      { id: 'o3k7m1p5s', revision: 2 },
      { id: 'o8n2r6t4v', revision: 1 },
    ],
  },
  deleteOrderChoices: { ids: ['o3k7m1p5s'] },
  listAddedIcons: { icons: [addedIconRow] },
  saveAddedIcon: { id: 'a3k5m7n9p', revision: 2, rewrittenTabs: ['豆', 'カテゴリ'] },
  deleteAddedIcon: { id: 'a3k5m7n9p' },
  reorderRows: { order: ['b3n8x1c5d', 'b7k2m9q4x'] },
  previewPublish: { draftHash: HASH, changes, needsRepublish: false },
  getDraftCatalog: {
    catalog: {
      ...(catalogJson as Catalog),
      version: 'draft',
      publishedAt: '2026-12-06T09:30:00+09:00',
    },
  },
  publish: {
    publishedAt: '2026-12-06T10:00:00+09:00',
    catalogVersion: '20261206-1000',
    productCount: 8,
  },
  listOrders: {
    orders: [order, orderWithChoices],
    truncated: false,
    matchedCount: 2,
    unconfirmedPaymentCount: null,
  },
  setOrderStatus: { orderNo: '261205-01', status: '完了' },
  setOrderPayment: { orderNo: '261205-01', paymentConfirmed: true },
  getDashboard: dashboard,
  refreshDashboard: dashboard,
  listCustomers: {
    customers: [
      {
        ...customer,
        candidates: [{ orderName: '佐藤', clue: 'device' }],
        firstOrderedOn: '2026-12-05',
        lastOrderedOn: '2026-12-05',
      },
    ],
    pendingMergeCount: 0,
  },
  confirmCustomer: {
    customers: [
      {
        orderName: '佐藤',
        mergedName: '佐藤',
        confirmed: true,
        reason: '同じ端末から「佐藤花子」の注文あり',
        firstOrderedAt: '2026-11-21T10:00:00+09:00',
        orderCount: 4,
      },
      customer,
    ],
  },
  getDisplaySettings: { items, optionColumns, bands, filters, sorts, texts },
  saveItem: { id: 'i8q3t6w9z', revision: 1, rewrittenTabs: [] },
  deleteItem: { id: 'i8q3t6w9z', rewrittenTabs: ['区分け', '並べ替え'] },
  saveOptions: { revision: 3, rewrittenTabs: ['豆'] },
  renameGroup: { revisions: { i2k9m4p7s: 2 }, rewrittenTabs: ['項目', '絞り込み'] },
  saveBand: { id: 'r5m8q2t6w', revision: 2, rewrittenTabs: [] },
  deleteBand: { id: 'r5m8q2t6w' },
  saveFilter: { id: 'f6n3r9u2x', revision: 2, rewrittenTabs: [] },
  saveSort: { id: 's9r2v5y8b', revision: 1, rewrittenTabs: [] },
  saveText: { revision: 2 },
} satisfies { [K in ModuleOp]: ModuleOpMap[K]['data'] };

// ---------------------------------------------------------------------------
// 拒否の例。理由ごとに1つ以上
// ---------------------------------------------------------------------------

export const rejections: { [C in RejectionCode]: (AdminRejection & { code: C })[] } = {
  NOT_OWNER: [{ ok: false, code: 'NOT_OWNER', detail: 'not owner' }],
  NOT_SET_UP: [{ ok: false, code: 'NOT_SET_UP', detail: 'not set up' }],
  CONFLICT: [
    {
      ok: false,
      code: 'CONFLICT',
      detail: 'revision changed before save',
      currentRevisions: { b7k2m9q4x: 4 },
    },
    {
      ok: false,
      code: 'CONFLICT',
      detail: 'setting revision changed before save',
      currentRevisions: { favoritesEnabled: 2 },
    },
    {
      ok: false,
      code: 'CONFLICT',
      detail: 'reception revision changed before save',
      currentRevisions: stopped.revisions,
    },
  ],
  BUSY: [{ ok: false, code: 'BUSY', detail: 'lock not acquired' }],
  DRAFT_CHANGED: [{ ok: false, code: 'DRAFT_CHANGED', detail: 'draft hash differs' }],
  OUTDATED: [{ ok: false, code: 'OUTDATED', detail: 'screen 1.2.0, server 1.3.0' }],
  INVALID: [
    {
      ok: false,
      code: 'INVALID',
      detail: 'validation errors',
      errors: [
        {
          tab: '豆',
          places: [{ row: 5, rowId: 'b7k2m9q4x' }],
          column: '項目の値',
          itemId: 'i2k9m4p7s',
          message: '豆 5行目『ケニア』焙煎度が空です',
          target: 'ケニア',
          content: '焙煎度が空です',
        },
      ],
    },
    {
      ok: false,
      code: 'INVALID',
      detail: 'target row not found',
      errors: [
        {
          tab: '豆',
          places: [],
          column: null,
          message:
            '保存できませんでした。保存先の行が豆タブに見つかりません。画面を再読み込みして、もう一度操作してください。',
          target: '豆の追加・編集',
          content:
            '保存できませんでした。保存先の行が豆タブに見つかりません。画面を再読み込みして、もう一度操作してください。',
        },
      ],
    },
    {
      ok: false,
      code: 'INVALID',
      detail: 'added icon is in use',
      errors: [
        {
          tab: '豆',
          places: [{ row: 5, rowId: 'b7k2m9q4x' }],
          column: 'アイコン',
          message:
            '豆 5行目『ケニア』がアイコン『追加_ゲイシャ』を使っているので、消せません。豆のアイコンを変えてから、もう一度消してください',
          target: 'ケニア',
          content:
            'アイコン『追加_ゲイシャ』を使っているので、消せません。豆のアイコンを変えてから、もう一度消してください',
        },
      ],
    },
    {
      ok: false,
      code: 'INVALID',
      detail: 'category is in use',
      errors: [
        {
          tab: '豆',
          places: [{ row: 5, rowId: 'b7k2m9q4x' }],
          column: 'カテゴリ',
          message:
            '豆 5行目『ケニア』がカテゴリ『STANDARD』を使っているので、消せません。豆のカテゴリを変えるか、豆を削除してから、もう一度消してください',
          target: 'ケニア',
          content:
            '価格カテゴリ『STANDARD』を使っているので、消せません。豆の価格カテゴリを変えるか、豆を削除してから、もう一度消してください',
        },
      ],
    },
    {
      ok: false,
      code: 'INVALID',
      detail: 'validation errors',
      errors: [
        {
          tab: '設定',
          places: [
            { row: 8, rowId: null },
            { row: 9, rowId: null },
          ],
          column: '1種類の最小g',
          setting: 'minGrams',
          message: '設定 8行目『1種類の最小g』が、9行目『1種類の上限g』より大きいです',
          target: '最小',
          content: '『上限』より大きいです',
        },
      ],
    },
  ],
  UNKNOWN_OP: [{ ok: false, code: 'UNKNOWN_OP', detail: 'op not in list' }],
  BAD_REQUEST: [{ ok: false, code: 'BAD_REQUEST', detail: 'argument is not a JSON string' }],
  FAILED: [
    { ok: false, code: 'FAILED', detail: 'module threw an exception: op=saveProduct' },
    { ok: false, code: 'FAILED', detail: 'module could not be loaded: op=getHome' },
  ],
};

// ---------------------------------------------------------------------------
// 境界の例
// ---------------------------------------------------------------------------

export const boundaries = {
  /** 豆が0件。 */
  noProducts: {
    ok: true,
    data: {
      products: [],
      items: [],
      optionColumns: [],
      categories: [],
      hasUnpublishedChanges: true,
      unpublishedCount: null,
    },
  } satisfies { ok: true; data: ModuleOpMap['listProducts']['data'] },
  /** 空欄。説明と100g価格が空の豆を保存する。価格の空欄はカテゴリの価格を使う。 */
  blankFields: {
    op: 'saveProduct',
    systemVersion: V,
    args: {
      id: null,
      revision: null,
      fields: { ...newProductFields, description: '', price100g: null, values: {} },
    },
  } satisfies ModuleRequest<'saveProduct'>,
  /** 新しい豆の保存。表示しない状態で保存され、豆の ID と更新番号を返す。 */
  createdProduct: {
    ok: true,
    data: { id: 'b4h7k1n6q', revision: 1, rewrittenTabs: [] },
  } satisfies {
    ok: true;
    data: ModuleOpMap['saveProduct']['data'];
  },
  /** 先に別の保存があった。更新番号が3から4に変わっていた。 */
  conflict: rejections.CONFLICT[0]!,
  /** 注文が0件。 */
  noOrders: {
    ok: true,
    data: { orders: [], truncated: false, matchedCount: 0, unconfirmedPaymentCount: null },
  } satisfies {
    ok: true;
    data: ModuleOpMap['listOrders']['data'];
  },
  /** 初めての公開。公開中のメニューがない。 */
  firstPublish: {
    ok: true,
    data: {
      draftHash: HASH,
      changes: {
        ...noChanges,
        firstPublish: true,
        startsAccepting: true,
        count: 1,
        products: [{ id: 'b7k2m9q4x', name: 'ケニア', state: 'shown' }],
      },
      needsRepublish: false,
    },
  } satisfies { ok: true; data: ModuleOpMap['previewPublish']['data'] },
  /** 変更点が何もない確認。 */
  noChanges: {
    ok: true,
    data: { draftHash: HASH, changes: noChanges, needsRepublish: false },
  } satisfies { ok: true; data: ModuleOpMap['previewPublish']['data'] },
  /** 変更は何もないが、システムの更新の後に公開を押し直す必要がある確認。 */
  republishOnly: {
    ok: true,
    data: { draftHash: HASH, changes: noChanges, needsRepublish: true },
  } satisfies { ok: true; data: ModuleOpMap['previewPublish']['data'] },
  /** すべての欄に変更がある確認。画面の行の形を手元で確認するため。 */
  manyChanges: {
    ok: true,
    data: {
      draftHash: HASH,
      changes: {
        firstPublish: false,
        startsAccepting: false,
        count: 23,
        amounts: ['合計の上限g'],
        guideChanged: true,
        display: ['項目の出し方', '絞り込み', 'お気に入り'],
        items: [
          {
            id: 'i2k4m6n8p',
            name: '煎り',
            state: 'changed',
            renamedFrom: '焙煎度',
            fields: ['段階の数'],
          },
          { id: 'i9q7r5s3t', name: '精製', state: 'added' },
          { id: 'i3u5v7w9x', name: 'オーガニック', state: 'deleted' },
        ],
        categories: [
          {
            id: 'c3h8k2m5p',
            name: 'BASIC',
            state: 'changed',
            renamedFrom: 'STANDARD',
            prices: [{ kind: 'price100g', before: 500, after: 550 }],
            fields: ['説明'],
          },
          { id: 'c7n2q5s8v', name: 'NEW', state: 'added' },
          { id: 'c5l1m4t7d', name: 'LIMITED', state: 'deleted' },
        ],
        deliveries: [
          {
            id: 'd5k8p2s7t',
            name: '郵送',
            state: 'changed',
            renamedFrom: null,
            prices: [
              { kind: 'fee', before: 300, after: 400 },
              { kind: 'freeShippingFrom', before: null, after: 0 },
            ],
            fields: [],
          },
          { id: 'd4j7n1q6r', name: '手渡し', state: 'disabled' },
        ],
        orderChoices: [
          {
            name: '挽き方',
            values: [
              {
                id: 'o3k7m1p5s',
                value: '中挽き',
                state: 'changed',
                renamedFrom: null,
                fee: { before: 50, after: 80 },
              },
              { id: 'o5m9q3s7v', value: '細挽き', state: 'enabled' },
            ],
            reordered: true,
          },
        ],
        options: [
          {
            itemId: 'i4m6n8b1v',
            item: 'タグ',
            added: ['キャラメル'],
            removed: ['ベリー'],
            reordered: false,
          },
        ],
        iconImages: ['追加_ゲイシャ'],
        orderChanged: ['豆', 'カテゴリ', '項目', '受け取り方法', '注文時の選択肢'],
        products: [
          { id: 'b4h7k1n6q', name: '新しい豆', state: 'shown' },
          {
            id: 'b7k2m9q4x',
            name: 'ケニア',
            state: 'changed',
            soldOut: true,
            isNew: false,
            price: { before: 600, after: 650 },
            fields: ['名前', '説明文', 'タグ'],
          },
          { id: 'b3n8x1c5d', name: 'エチオピア', state: 'hidden' },
          { id: 'b6p1r8t3w', name: 'ブラジル', state: 'deleted' },
        ],
        otherChanged: false,
      },
      needsRepublish: false,
    },
  } satisfies { ok: true; data: ModuleOpMap['previewPublish']['data'] },
  /** 使われている足したアイコンの削除。消さずに、使っている豆を知らせる。 */
  addedIconInUse: rejections.INVALID[2]!,
  /** 豆が使っているカテゴリの削除。消さずに、使っている豆を知らせる。 */
  categoryInUse: rejections.INVALID[3]!,
  /** 足したアイコンの名前を変える保存。豆とカテゴリのアイコンの欄も書き換え、読み直しを促す。 */
  renamedAddedIcon: {
    ok: true,
    data: { id: 'a3k5m7n9p', revision: 2, rewrittenTabs: ['豆', 'カテゴリ'] },
  } satisfies { ok: true; data: ModuleOpMap['saveAddedIcon']['data'] },
  /** 戻す先がない（テンプレートのコピーの直後など）。 */
  nothingToRollBack: {
    ok: true,
    data: { result: 'nothingToRollBack' },
  } satisfies { ok: true; data: LoaderOpMap['rollbackSystem']['data'] },
  /** 更新の照合で違った。 */
  updateMismatch: {
    ok: true,
    data: { result: 'mismatch', version: '1.3.0' },
  } satisfies { ok: true; data: LoaderOpMap['applySystemUpdate']['data'] },
};
