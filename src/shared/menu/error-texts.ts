// 誤りの文言のうち、検証（validate.ts）と保存、削除の操作（src/server/admin/）が共有する部分（docs/to-be/spec/validation.md §1.4）。純粋関数。
import { MENU_TABS, SETTING_ROWS, normalizeHeader } from '../../server/sheets/schema';
import { errorDestination } from '../admin-destinations';
import type { SettingField, ValidatedTab, ValidationError } from '../types';

const MAX_NAME_CHARS = 8;
const DISPLAY_SCREEN = '表示設定';
/** 画面の欄の呼び方が設定名と違う設定（用語集）。ほかは設定名のまま。 */
const SETTING_CALLED: Partial<Record<SettingField, string>> = {
  accepting: '受付の停止・再開',
  closedMessage: '停止中の画面に出す文',
  notice: '注文アプリ上部に出す案内',
  notifyEmail: '通知メールの送り先',
};

/** 設定名の行の、誤りに入れる設定の欄名。定義にない設定名は何も入れない。 */
export function settingOf(name: string): Pick<ValidationError, 'setting'> {
  const def = SETTING_ROWS.find((s) => s.name === name);
  return def ? { setting: def.field } : {};
}

/** 管理画面での、設定の呼び方。 */
function settingCalled(name: string): string {
  const { setting } = settingOf(name);
  return (setting && SETTING_CALLED[setting]) ?? name;
}

/** 表示設定の画面で直す、行の誤りか。設定タブの行は、設定ごとの呼び方と文にするので含めない。 */
export function isDisplayRow(tab: ValidatedTab, column: string | null): boolean {
  if (tab === MENU_TABS.settings) return false;
  const destination = errorDestination({ tab, column });
  return destination !== null && 'part' in destination && destination.part === DISPLAY_SCREEN;
}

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
export function rowTarget(tab: ValidatedTab, name: string, column: string | null): string {
  const full = oneLine(name);
  if (isDisplayRow(tab, column)) return DISPLAY_SCREEN;
  if (tab === MENU_TABS.products) return full === '' ? '名前のない豆' : full;
  if (tab === MENU_TABS.settings) return settingCalled(full);
  if (tab === MENU_TABS.options) return `${full}の候補`;
  return full === '' ? calledOf(tab) : `${calledOf(tab)} ${full}`;
}

/** タブ全体の誤りと、保存先の行の誤りの、対象の名前。直す画面の名前で、設定は画面の欄の呼び方。 */
export function screenTarget(tab: ValidatedTab, settingName = ''): string {
  if (tab === MENU_TABS.settings) return settingCalled(settingName);
  const destination = errorDestination({ tab, column: null });
  if (destination === null) return '名寄せ';
  return isDisplayRow(tab, null) ? DISPLAY_SCREEN : destination.screen;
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
    target: rowTarget(use.tab, use.name, use.column),
    content: text(
      calledOf(use.tab),
      use.column === MENU_TABS.categories ? calledOf(MENU_TABS.categories) : use.column,
      value,
    ),
  };
}
