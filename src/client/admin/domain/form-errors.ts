// 編集の画面の、保存の前の検証（docs/to-be/spec/validation.md §3）。純粋関数。
// 規則は、サーバーの保存と同じ validateMenu で確認する。画面だけの必須の欄は、validation.md §3 の「画面だけが確認するもの」。
import { MENU_TABS, SETTING_ROWS, normalizeHeader } from '../../../server/sheets/schema';
import type { ItemDefinitionFields } from '../../../shared/admin-api';
import { withAddedIconPrefix } from '../../../shared/added-icons';
import { isMailAddressValid } from '../../../shared/mail-address';
import type { MenuSheets, NumberCell, SheetRows } from '../../../shared/menu/types';
import { validateMenu } from '../../../shared/menu/validate';
import type {
  AddedIconRow,
  CategoryRow,
  DeliveryRow,
  ItemRow,
  OptionColumn,
  ProductRow,
  SettingField,
  ValidationError,
} from '../../../shared/types';

/** 欄の名前から、欄の下に出す文。欄の名前は、列の見出し、設定の欄名、`item:{項目の ID}`、候補は並びの番号。 */
export type FieldErrors = Record<string, string>;

const EMPTY_NAME = '候補の名前が空です';
const NOT_AMOUNT = '0以上の整数';

/** 数の欄の文字を、シートのセルと同じ形で読む。全角の数字と桁区切りも受け取る。 */
export function numberCell(text: string): NumberCell {
  const s = text.normalize('NFKC').trim();
  if (s === '') return null;
  const plain = s.replace(/,/g, '');
  return /^-?\d+(\.\d+)?$/.test(plain) ? Number(plain) : s;
}

export const numberText = (value: NumberCell): string => (value === null ? '' : String(value));

/** 欄の下に出す短い文。ほかの誤りは content をそのまま出す（validation.md §5）。 */
function shortText(content: string): string {
  if (/^(名前|項目名|選択肢の名前)『.*』が、ほかの.*と重なっています$/.test(content)) {
    return '登録済みの名前';
  }
  if (content.endsWith('0以上の整数ではありません')) return NOT_AMOUNT;
  return content.replace(/^(候補『.*』が重)なっています$/, '$1複');
}

/** 誤りの入力欄の名前。変更内容の確認の誤りから移るときも、同じ名前で探す。 */
export const fieldOf = (e: {
  itemId?: string;
  setting?: SettingField;
  column?: string | null;
}): string => (e.itemId ? `item:${e.itemId}` : (e.setting ?? e.column ?? ''));

/** サーバーの誤りを、画面にある欄の誤りと、ほかの誤りに分ける。 */
export function fieldErrors(
  errors: readonly ValidationError[],
  known: readonly string[],
): { fields: FieldErrors; rest: ValidationError[] } {
  const fields: FieldErrors = {};
  const rest: ValidationError[] = [];
  for (const e of errors) {
    const field = fieldOf(e);
    if (e.places.length === 0 || !known.includes(field)) rest.push(e);
    else fields[field] ??= shortText(e.content);
  }
  return { fields, rest };
}

const FIRST_ROW = 2;
const sheetOf = <R>(rows: readonly R[]): SheetRows<R> => ({
  rows: [...rows],
  rowNumbers: rows.map((_, i) => i + FIRST_ROW),
});

/**
 * 渡したタブだけに行がある内容を検証し、tab のタブの対象の行の誤りだけを返す。
 * ID の誤りは画面の欄で直せないので除き、サーバーの保存の拒否で知らせる。
 */
function validate(
  sheets: Partial<MenuSheets>,
  tab: ValidationError['tab'],
  isTarget: (row: number) => boolean,
): ValidationError[] {
  const none = sheetOf<never>([]);
  return validateMenu({
    products: none,
    settings: none,
    categories: none,
    deliveries: none,
    orderChoices: none,
    addedIcons: none,
    items: none,
    options: [],
    bands: none,
    filters: none,
    sorts: none,
    texts: none,
    iconCandidates: [],
    ...sheets,
  }).filter((e) => e.tab === tab && e.column !== 'ID' && e.places.some((p) => isTarget(p.row)));
}

const texts = (errors: readonly ValidationError[]): FieldErrors => {
  const fields: FieldErrors = {};
  for (const e of errors) fields[fieldOf(e)] ??= shortText(e.content);
  return fields;
};

/** 保存する行を、同じ ID の行と入れ替えて先頭に置く。新しい行の ID は空。 */
const replaced = <R extends { id: string }, S extends { id: string }>(
  row: S,
  rows: readonly R[],
): (R | S)[] => [row, ...rows.filter((r) => r.id !== row.id)];
const isFirst = (row: number): boolean => row === FIRST_ROW;

type WithNumbers<R, K extends keyof R> = Omit<R, K> & Record<K, NumberCell>;

export function productErrors(
  product: WithNumbers<ProductRow, 'price100g'>,
  list: {
    products: readonly ProductRow[];
    items: readonly ItemRow[];
    optionColumns: readonly OptionColumn[];
    categories: readonly CategoryRow[];
  },
): FieldErrors {
  const products = replaced(product, list.products).map(({ values, ...p }) => ({
    ...p,
    valuesText: JSON.stringify(values),
  }));
  return texts(
    validate(
      {
        products: sheetOf(products),
        items: sheetOf(list.items),
        categories: sheetOf(list.categories),
        options: list.optionColumns.map((c, i) => optionSheet(c.item, c.options, i + 1)),
        // アイコンは選択欄から選ぶだけなので、一覧にあるかはサーバーが確認する
        iconCandidates: [product.icon],
      },
      MENU_TABS.products,
      isFirst,
    ),
  );
}

export const categoryErrors = (
  category: WithNumbers<CategoryRow, 'price100g'>,
  rows: readonly CategoryRow[],
): FieldErrors =>
  texts(
    validate(
      { categories: sheetOf(replaced(category, rows)), iconCandidates: [category.icon] },
      MENU_TABS.categories,
      isFirst,
    ),
  );

export const deliveryErrors = (
  delivery: WithNumbers<DeliveryRow, 'fee' | 'freeShippingFrom'>,
  rows: readonly DeliveryRow[],
): FieldErrors =>
  texts(validate({ deliveries: sheetOf(replaced(delivery, rows)) }, MENU_TABS.deliveries, isFirst));

export function itemErrors(
  item: ItemDefinitionFields & { id: string },
  rows: readonly ItemRow[],
): FieldErrors {
  // 出し方はサーバーが決めるので、出し方の誤りは見ない
  const layout = { display: '', group: '', onCard: false, onDetail: true, revision: 0 };
  const fields = texts(
    validate({ items: sheetOf(replaced({ ...item, ...layout }, rows)) }, MENU_TABS.items, isFirst),
  );
  delete fields['表示のしかた'];
  if (item.kind === '段階評価') {
    if (item.endLow.trim() === '') fields['小さい側の名前'] = '最小側の名前が空です';
    if (item.endHigh.trim() === '') fields['大きい側の名前'] = '最大側の名前が空です';
  }
  return fields;
}

/** image は、読めない画像を選んだ後と、まだ選んでいないときは空。 */
export function iconErrors(
  icon: { id: string; name: string; image: string },
  rows: readonly AddedIconRow[],
): FieldErrors {
  const row = { ...icon, name: withAddedIconPrefix(icon.name), revision: 0 };
  return texts(
    validate({ addedIcons: sheetOf(replaced(row, rows)) }, MENU_TABS.addedIcons, isFirst),
  );
}

const OPTION_FIRST_ROW = 3;
const optionSheet = (item: string, options: readonly string[], columnNumber: number) => ({
  item,
  columnNumber,
  options: options.map((value, i) => ({ value, row: i + OPTION_FIRST_ROW })),
  revision: 0,
  revisionNotNumber: false,
});

/** 鍵は候補の並びの番号。重複は、2つ目からの候補に出す。 */
export function optionErrors(item: string, names: readonly string[]): FieldErrors {
  const fields: FieldErrors = {};
  const errors = validate(
    { options: [optionSheet(item, names, 1)] },
    MENU_TABS.options,
    () => true,
  );
  for (const e of errors) {
    for (const p of e.places.slice(1)) {
      fields[p.row - OPTION_FIRST_ROW] = shortText(e.content);
    }
  }
  names.forEach((name, i) => {
    if (name.trim() === '') fields[i] = EMPTY_NAME;
  });
  return fields;
}

export type ChoiceValue = { id: string | null; value: string; fee: string; enabled: boolean };

/** 鍵は name と `{候補の並びの番号}:value`、`{候補の並びの番号}:fee`。 */
export function choiceErrors(
  choice: { name: string; values: readonly ChoiceValue[] },
  otherNames: readonly string[],
): FieldErrors {
  const rows = choice.values.map((v) => ({
    ...v,
    id: '',
    name: choice.name,
    fee: numberCell(v.fee),
    revision: 0,
  }));
  const fields: FieldErrors = {};
  for (const e of validate({ orderChoices: sheetOf(rows) }, MENU_TABS.orderChoices, () => true)) {
    const places = e.places.length > 1 ? e.places.slice(1) : e.places;
    for (const p of places) {
      const at = p.row - FIRST_ROW;
      if (e.column === '選択肢の名前') fields.name = e.content;
      else if (e.column === '候補') fields[`${at}:value`] = shortText(e.content);
      else fields[`${at}:fee`] = shortText(e.content);
    }
  }
  choice.values.forEach((v, i) => {
    if (v.value.trim() === '') fields[`${i}:value`] = EMPTY_NAME;
    if (v.fee.trim() === '') fields[`${i}:fee`] = NOT_AMOUNT;
  });
  const name = normalizeHeader(choice.name);
  if (name !== '' && otherNames.some((n) => normalizeHeader(n) === name)) {
    fields.name = '登録済みの名前';
  }
  return fields;
}

export const AMOUNT_FIELDS = [
  'minGrams',
  'maxGramsPerItem',
  'stepGrams',
  'maxTypes',
  'maxTotalGrams',
  'gramsPerCup',
] as const;
export type AmountField = (typeof AMOUNT_FIELDS)[number];

export function amountErrors(amounts: Record<AmountField, string>): FieldErrors {
  const rows = SETTING_ROWS.filter((s) => s.field in amounts).map((s) => ({
    name: s.name,
    value: numberCell(amounts[s.field as AmountField]),
    revision: 0,
  }));
  const fields: FieldErrors = {};
  for (const e of validate({ settings: sheetOf(rows) }, MENU_TABS.settings, () => true)) {
    const field = e.setting!;
    if (e.places.length === 1) fields[field] = '1以上の整数';
    else if (field === 'minGrams') {
      fields[field] = `上限（${numberCell(amounts.maxGramsPerItem)}g）以下`;
    } else fields[field] = e.content;
  }
  return fields;
}

/** 空なら通知を送らない。サーバーの saveSettings と同じ関数で確認する。 */
export const emailErrors = (address: string): FieldErrors =>
  address.trim() === '' || isMailAddressValid(address.trim())
    ? {}
    : { notifyEmail: '形式エラー（例: name@example.com、複数はカンマ区切り）' };
