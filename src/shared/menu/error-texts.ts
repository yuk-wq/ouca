// 誤りの文言のうち、検証（validate.ts）と保存、削除の操作（src/server/admin/）が共有する部分（docs/to-be/spec/validation.md §1.4）。純粋関数。
import { MENU_TABS, normalizeHeader } from '../../server/sheets/schema';
import type { ValidatedTab, ValidationError } from '../types';

const MAX_NAME_CHARS = 8;
const DISPLAY_SCREEN = '注文アプリの表示設定';
const DISPLAY_TABS: readonly ValidatedTab[] = [
  MENU_TABS.items,
  MENU_TABS.bands,
  MENU_TABS.filters,
  MENU_TABS.sorts,
  MENU_TABS.texts,
];

/** 表示設定の画面で直すタブか。 */
export const isDisplayTab = (tab: ValidatedTab): boolean => DISPLAY_TABS.includes(tab);

/** 管理画面での、タブの行の呼び方。カテゴリだけがタブの名前と違う（用語集）。 */
export const calledOf = (tab: ValidatedTab): string =>
  tab === MENU_TABS.categories ? '価格カテゴリ' : tab;

/** 行の名前。前後の空白を取り除き、改行は空白1つにする。 */
const oneLine = (name: string): string => normalizeHeader(name).replace(/[\r\n]+/g, ' ');

/** 誤りの場所の頭 `{タブ} {行}行目『{行の名前}』`。行の名前は、9字以上なら先頭の8字に「…」を付け、空なら『』ごと省く。 */
export function rowHead(tab: ValidatedTab, row: number, name: string): string {
  const chars = Array.from(oneLine(name));
  const short =
    chars.length > MAX_NAME_CHARS ? `${chars.slice(0, MAX_NAME_CHARS).join('')}…` : chars.join('');
  return short === '' ? `${tab} ${row}行目` : `${tab} ${row}行目『${short}』`;
}

/** 行の誤りの、対象の名前。行の名前は縮めない。 */
export function rowTarget(tab: ValidatedTab, name: string): string {
  const full = oneLine(name);
  if (isDisplayTab(tab)) return DISPLAY_SCREEN;
  if (tab === MENU_TABS.products) return full === '' ? '名前のない豆' : full;
  if (tab === MENU_TABS.settings) return full;
  if (tab === MENU_TABS.options) return `${full}の候補`;
  return full === '' ? calledOf(tab) : `${calledOf(tab)} ${full}`;
}

/** タブ全体の誤りと、保存先の行の誤りの、対象の名前。直す画面の名前で、設定は設定名。 */
export function screenTarget(tab: ValidatedTab, settingName = ''): string {
  if (isDisplayTab(tab)) return DISPLAY_SCREEN;
  if (tab === MENU_TABS.products) return '豆の追加・編集';
  if (tab === MENU_TABS.settings) return settingName;
  if (tab === MENU_TABS.customers) return '名寄せ';
  return '商品の共通設定';
}

/** 使っているので消せない誤り（カテゴリと足したアイコンの削除。validation.md §3）。使っている行1つに1件。 */
export function inUseError(use: {
  tab: typeof MENU_TABS.products | typeof MENU_TABS.categories;
  row: number;
  id: string;
  name: string;
  /** 使っている欄の見出し（アイコン、カテゴリ）と、その値。 */
  column: string;
  value: string;
}): ValidationError {
  const text = (usingRow: string, column: string, value: string) => {
    const fix =
      use.column === MENU_TABS.categories
        ? `${usingRow}の${column}を変えるか、${usingRow}を削除してから`
        : `${usingRow}の${column}を変えてから`;
    return `${column}『${value}』を使っているので、消せません。${fix}、もう一度消してください`;
  };
  const value = normalizeHeader(use.value);
  return {
    tab: use.tab,
    places: [{ row: use.row, rowId: use.id === '' ? null : use.id }],
    column: use.column,
    message: `${rowHead(use.tab, use.row, use.name)}が${text(use.tab, use.column, value)}`,
    target: rowTarget(use.tab, use.name),
    content: text(
      calledOf(use.tab),
      use.column === MENU_TABS.categories ? calledOf(MENU_TABS.categories) : use.column,
      value,
    ),
  };
}
