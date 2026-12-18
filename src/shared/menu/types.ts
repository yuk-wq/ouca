// シートの値の読み取り（readMenuSheets）と検証（validateMenu）の入出力の型（T3-3。#18）。
// 行の型は src/shared/types.ts のものを元に、数として読めない文字と、候補にない値を持てるように、次の欄だけを広げた。
// - union の欄（項目の種類 kind、表示のしかた display、並べ替えの向き direction）は string
// - オーナーが入力する数の欄は number | string | null（string は数として読めなかった文字）
// - 豆の項目の値は、パースせずにセルの文字 valuesText で持つ（parseItemValues が1か所でパースする）
import type {
  AddedIconRow,
  BandRow,
  CategoryRow,
  DeliveryRow,
  FilterRow,
  ItemRow,
  OrderChoiceRow,
  ProductRow,
  SortRow,
  TextRow,
} from '../types';
import type { MenuTabKey } from '../../server/sheets/schema';

/** 数の欄のセル。空は null、数の表記は数、ほかは前後の空白を除いた文字のまま（検証が誤りにする）。 */
export type NumberCell = number | string | null;

/** 行の型の配列と、同じ添字のシートの行の番号（見出しの行が1行目）。 */
export type SheetRows<R> = { rows: R[]; rowNumbers: number[] };

export type ProductSheetRow = Omit<ProductRow, 'price100g' | 'values'> & {
  price100g: NumberCell;
  /** 「項目の値」のセルの文字。 */
  valuesText: string;
};
export type CategorySheetRow = Omit<CategoryRow, 'price100g'> & { price100g: NumberCell };
export type DeliverySheetRow = Omit<DeliveryRow, 'fee' | 'freeShippingFrom'> & {
  fee: NumberCell;
  freeShippingFrom: NumberCell;
};
export type OrderChoiceSheetRow = Omit<OrderChoiceRow, 'fee'> & { fee: NumberCell };
export type AddedIconSheetRow = AddedIconRow;
export type ItemSheetRow = Omit<ItemRow, 'kind' | 'display' | 'levels'> & {
  kind: string;
  display: string;
  levels: NumberCell;
};
export type BandSheetRow = Omit<BandRow, 'from' | 'to'> & { from: NumberCell; to: NumberCell };
export type FilterSheetRow = FilterRow;
export type SortSheetRow = Omit<SortRow, 'direction'> & { direction: string };
export type TextSheetRow = TextRow;

/** 設定タブの1行。値は、設定の入力の種類で読む（integer は数のセル、checkbox は真偽、ほかは文字）。 */
export type SettingSheetRow = {
  name: string;
  value: NumberCell | boolean;
  revision: number;
};

/** 選択肢タブの1列。 */
export type OptionSheetColumn = {
  /** 1行目の項目名。 */
  item: string;
  /** シートの列の番号（A列が1）。 */
  columnNumber: number;
  /** 3行目から下の候補。空のセルは含めない。row はシートの行の番号。 */
  options: { value: string; row: number }[];
  /** 2行目の更新番号（0以上の整数でなければ 0）。 */
  revision: number;
  /** 2行目が数でない文字だったか（誤りにする）。 */
  revisionNotNumber: boolean;
};

/** validateMenu の入力。readMenuSheets が作る。 */
export type MenuSheets = {
  products: SheetRows<ProductSheetRow>;
  settings: SheetRows<SettingSheetRow>;
  categories: SheetRows<CategorySheetRow>;
  deliveries: SheetRows<DeliverySheetRow>;
  orderChoices: SheetRows<OrderChoiceSheetRow>;
  addedIcons: SheetRows<AddedIconSheetRow>;
  items: SheetRows<ItemSheetRow>;
  options: OptionSheetColumn[];
  bands: SheetRows<BandSheetRow>;
  filters: SheetRows<FilterSheetRow>;
  sorts: SheetRows<SortSheetRow>;
  texts: SheetRows<TextSheetRow>;
  /** アイコンの候補（`_リスト` タブのアイコンの列）。豆とカテゴリのアイコンの検証が使う。 */
  iconCandidates: string[];
};

/** readMenuSheets の入力の、タブごとのセルの表示の文字の2次元配列（getDisplayValues）。添字0がシートの1行目。 */
export type RawMenuSheets = Record<
  Exclude<MenuTabKey, 'customers'>,
  readonly (readonly unknown[])[]
> & {
  /** `_リスト` タブのアイコンの列の表示の文字の1次元の配列。省いたときは候補なし。 */
  icons?: readonly unknown[];
};
