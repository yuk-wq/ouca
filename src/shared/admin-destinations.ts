// 変更内容の確認の行と、誤りから移る管理画面の画面（docs/to-be/admin-requirements.md §5.4、§5.5）。純粋関数と型だけ。
import { MENU_TABS, TABS } from '../server/sheets/schema';
import type {
  CategoryChange,
  DeliveryChange,
  DisplayPart,
  ItemChange,
  OptionChange,
  OrderChoiceChange,
  ProductChange,
  PublishChanges,
} from './admin-api';
import type { SettingField, ValidatedTab, ValidationError } from './types';

/** 変更内容の確認と、誤りの一覧の区分。 */
export type AdminSection = '商品管理' | '注文管理';

type Tabs = typeof MENU_TABS;

/** 直す画面。part は、画面の中の直す場所。タブと同じ名前の場所は、タブの名前の定義から引く。 */
export type Destination =
  | { screen: '受付の停止・再開' }
  | { screen: '豆の追加・編集' }
  | {
      screen: '商品の共通設定';
      part: '価格カテゴリ' | Tabs['items'] | '項目の候補' | Tabs['addedIcons'];
    }
  | {
      screen: '注文・アプリの設定';
      part:
        | '注文数量'
        | Tabs['deliveries']
        | Tabs['orderChoices']
        | '注文前の案内'
        | '通知メールの送り先';
    }
  | { screen: '集計・顧客管理'; part: '集計の期間' | 'お客さん名の統合' };

type CommonPart = Extract<Destination, { screen: '商品の共通設定' }>['part'];
type SettingsPart = Extract<Destination, { screen: '注文・アプリの設定' }>['part'];
type AnalyticsPart = Extract<Destination, { screen: '集計・顧客管理' }>['part'];
const common = (part: CommonPart): Destination => ({ screen: '商品の共通設定', part });
const appSettings = (part: SettingsPart): Destination => ({ screen: '注文・アプリの設定', part });
const analytics = (part: AnalyticsPart): Destination => ({ screen: '集計・顧客管理', part });

const RECEPTION: Destination = { screen: '受付の停止・再開' };
const PRODUCT: Destination = { screen: '豆の追加・編集' };
const AMOUNTS = appSettings('注文数量');

/** 設定ごとの移り先。null は、直す画面がない（お気に入りを使うは管理画面で直さない）。 */
const SETTING_DESTINATIONS: Record<SettingField, Destination | null> = {
  accepting: RECEPTION,
  closedMessage: RECEPTION,
  notice: RECEPTION,
  guide: appSettings('注文前の案内'),
  maxTypes: AMOUNTS,
  maxTotalGrams: AMOUNTS,
  minGrams: AMOUNTS,
  maxGramsPerItem: AMOUNTS,
  stepGrams: AMOUNTS,
  gramsPerCup: AMOUNTS,
  favoritesEnabled: null,
  aggregationPeriod: analytics('集計の期間'),
  notifyEmail: appSettings('通知メールの送り先'),
};

/** 注文数量の設定か。 */
export const isAmountSetting = (field: SettingField): boolean =>
  SETTING_DESTINATIONS[field] === AMOUNTS;

/** 項目タブのうち、項目の出し方の列の見出し。ほかの列は項目の定義。 */
const LAYOUT_COLUMNS: readonly string[] = TABS.find((t) => t.name === MENU_TABS.items)!
  .columns.filter((c) => ['display', 'group', 'onCard', 'onDetail'].includes(c.field))
  .map((c) => c.header);

/** 管理画面で直さないタブ（表示設定。admin-requirements.md §5.8）。 */
const DISPLAY_TABS: readonly ValidatedTab[] = [
  MENU_TABS.bands,
  MENU_TABS.filters,
  MENU_TABS.sorts,
  MENU_TABS.texts,
];

/** 管理画面で直さない表示設定の行か（区分け、絞り込み、並べ替え、文言のタブと、項目タブの出し方の列）。 */
export function isDisplayRow(tab: ValidatedTab, column: string | null): boolean {
  if (tab === MENU_TABS.items) return column !== null && LAYOUT_COLUMNS.includes(column);
  return DISPLAY_TABS.includes(tab);
}

/** 設定タブと項目タブのほかは、タブで決まる。 */
const TAB_DESTINATIONS: Record<
  Exclude<ValidatedTab, Tabs['settings'] | Tabs['items']>,
  Destination | null
> = {
  [MENU_TABS.products]: PRODUCT,
  [MENU_TABS.categories]: common('価格カテゴリ'),
  [MENU_TABS.deliveries]: appSettings(MENU_TABS.deliveries),
  [MENU_TABS.orderChoices]: appSettings(MENU_TABS.orderChoices),
  [MENU_TABS.addedIcons]: common(MENU_TABS.addedIcons),
  [MENU_TABS.options]: common('項目の候補'),
  [MENU_TABS.bands]: null,
  [MENU_TABS.filters]: null,
  [MENU_TABS.sorts]: null,
  [MENU_TABS.texts]: null,
  [MENU_TABS.customers]: analytics('お客さん名の統合'),
};

/** 判定に使う欄。画面に出す文字（target と文言）は使わない。 */
type ErrorSource = Pick<ValidationError, 'tab' | 'column' | 'setting'>;

/** 誤りを直す画面。null は、移れる画面がない。 */
export function errorDestination({ tab, column, setting }: ErrorSource): Destination | null {
  if (tab === MENU_TABS.settings) {
    return setting === undefined ? null : SETTING_DESTINATIONS[setting];
  }
  if (tab === MENU_TABS.items) {
    return isDisplayRow(tab, column) ? null : common(MENU_TABS.items);
  }
  return TAB_DESTINATIONS[tab];
}

/** 誤りの一覧の区分。 */
export function errorSection(error: ErrorSource): AdminSection {
  const screen = errorDestination(error)?.screen;
  return screen === '豆の追加・編集' || screen === '商品の共通設定' ? '商品管理' : '注文管理';
}

type OrderName = PublishChanges['orderChanged'][number];

/** 並びを変える画面。豆の並び順は、置き場が保留（admin-requirements.md §11）。 */
const ORDER_DESTINATIONS: Record<OrderName, Destination | null> = {
  [MENU_TABS.products]: null,
  [MENU_TABS.categories]: common('価格カテゴリ'),
  [MENU_TABS.items]: common(MENU_TABS.items),
  [MENU_TABS.deliveries]: appSettings(MENU_TABS.deliveries),
  [MENU_TABS.orderChoices]: appSettings(MENU_TABS.orderChoices),
};

/** 変更内容の確認の画面の1行。destination が null の行は押せない。 */
export type ChangeRow = { section: AdminSection; destination: Destination | null } & (
  | { field: 'categories'; change: CategoryChange }
  | { field: 'items'; change: ItemChange }
  | { field: 'options'; change: OptionChange }
  | { field: 'iconImages'; name: string }
  | { field: 'orderChanged'; name: OrderName }
  | { field: 'products'; change: ProductChange }
  | { field: 'otherChanged' }
  | { field: 'amounts'; names: string[] }
  | { field: 'deliveries'; change: DeliveryChange }
  | { field: 'orderChoices'; change: OrderChoiceChange }
  | { field: 'guideChanged' }
  | { field: 'display'; parts: DisplayPart[] }
);

/** 削除した行は、直す先がない。 */
const unlessDeleted = (change: { state: string }, destination: Destination): Destination | null =>
  change.state === 'deleted' ? null : destination;

/** 変更点から、画面の行の並び（商品管理、注文管理の順）を作る。件数はこの行の数。 */
export function changeRows(c: Omit<PublishChanges, 'count'>): ChangeRow[] {
  const goods = '商品管理';
  const orders = '注文管理';
  const orderRows = (section: AdminSection, names: readonly OrderName[]): ChangeRow[] =>
    c.orderChanged
      .filter((name) => names.includes(name))
      .map((name) => ({
        section,
        destination: ORDER_DESTINATIONS[name],
        field: 'orderChanged',
        name,
      }));
  return [
    ...c.categories.map((change): ChangeRow => ({
      section: goods,
      destination: unlessDeleted(change, common('価格カテゴリ')),
      field: 'categories',
      change,
    })),
    ...c.items.map((change): ChangeRow => ({
      section: goods,
      destination: unlessDeleted(change, common(MENU_TABS.items)),
      field: 'items',
      change,
    })),
    ...c.options.map((change): ChangeRow => ({
      section: goods,
      destination: common('項目の候補'),
      field: 'options',
      change,
    })),
    ...c.iconImages.map((name): ChangeRow => ({
      section: goods,
      destination: common(MENU_TABS.addedIcons),
      field: 'iconImages',
      name,
    })),
    ...orderRows(goods, [MENU_TABS.products, MENU_TABS.categories, MENU_TABS.items]),
    ...c.products.map((change): ChangeRow => ({
      section: goods,
      destination: unlessDeleted(change, PRODUCT),
      field: 'products',
      change,
    })),
    ...(c.otherChanged
      ? [{ section: goods, destination: null, field: 'otherChanged' } as const]
      : []),
    ...(c.amounts.length > 0
      ? [{ section: orders, destination: AMOUNTS, field: 'amounts', names: c.amounts } as const]
      : []),
    ...c.deliveries.map((change): ChangeRow => ({
      section: orders,
      destination: appSettings(MENU_TABS.deliveries),
      field: 'deliveries',
      change,
    })),
    ...c.orderChoices.map((change): ChangeRow => ({
      section: orders,
      destination: appSettings(MENU_TABS.orderChoices),
      field: 'orderChoices',
      change,
    })),
    ...orderRows(orders, [MENU_TABS.deliveries, MENU_TABS.orderChoices]),
    ...(c.guideChanged
      ? [
          {
            section: orders,
            destination: appSettings('注文前の案内'),
            field: 'guideChanged',
          } as const,
        ]
      : []),
    ...(c.display.length > 0
      ? [{ section: orders, destination: null, field: 'display', parts: c.display } as const]
      : []),
  ];
}
