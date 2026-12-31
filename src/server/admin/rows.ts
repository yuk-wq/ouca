// 管理画面の保存の土台のうち、行の配列を受け取る純粋関数（docs/to-be/spec/admin-api.md §2、validation.md §3）。
import type { RowTarget } from '../../shared/admin-api';
import { screenTarget, settingOf } from '../../shared/menu/error-texts';
import type { ErrorPlace, ItemValue, ValidatedTab, ValidationError } from '../../shared/types';
import { MENU_TABS, TABS } from '../sheets/schema';

const HIDDEN_TABS = new Set(TABS.filter((t) => t.hidden).map((t) => t.name));

/** 重複エラーの解消手順を作る。非表示タブは、PC でタブを開く操作を前に足す（validation.md §3）。 */
export function duplicateResolution(tab: ValidatedTab, target: '行の ID' | '行' | '列'): string {
  const open = HIDDEN_TABS.has(tab)
    ? `PC でスプレッドシートの「非表示のシートを表示」から${tab}タブを開き、`
    : '';
  const what = target === '行の ID' ? '行の ID ' : target;
  return `${open}増えた方の${what}を消してから、もう一度操作してください。`;
}

export type RowLookup =
  { type: 'found'; index: number; row: number } | { type: 'invalid'; errors: ValidationError[] };

/** 行の番号を「2行目と6行目」「2行目、4行目と7行目」の形にする（validation.md §1.2） */
function rowsText(rows: readonly number[]): string {
  const labels = rows.map((r) => `${r}行目`);
  const last = labels[labels.length - 1] as string;
  return labels.length === 1 ? last : `${labels.slice(0, -1).join('、')}と${last}`;
}

/** 保存先の行の誤り（validation.md §3）。管理画面の内容の文も message と同じ。設定は、設定名を対象の名前にする */
export function targetError(
  tab: ValidatedTab,
  places: ErrorPlace[],
  column: string | null,
  message: string,
  settingName?: string,
): ValidationError {
  return {
    tab,
    places,
    column,
    ...(tab === MENU_TABS.settings && settingName !== undefined ? settingOf(settingName) : {}),
    message,
    target: screenTarget(tab, settingName),
    content: message,
  };
}

/** 保存先の行が0行のときの誤り（validation.md §3）。places は空、column は null */
export const notFoundError = (tab: ValidatedTab, settingName?: string): ValidationError =>
  targetError(
    tab,
    [],
    null,
    `保存できませんでした。保存先の行が${tab}タブに見つかりません。画面を再読み込みして、もう一度操作してください。`,
    settingName,
  );

/** 保存先の行を ID で探す。0行と2行以上は、保存せずに知らせる誤りにする（validation.md §3）。空の ID は探さない。 */
export function locateRow(
  tab: ValidatedTab,
  ids: readonly string[],
  rowNumbers: readonly number[],
  id: string,
): RowLookup {
  const found = id === '' ? [] : ids.flatMap((v, i) => (v === id ? [i] : []));
  const only = found[0];
  if (found.length === 1 && only !== undefined) {
    return { type: 'found', index: only, row: rowNumbers[only] as number };
  }
  if (found.length === 0) return { type: 'invalid', errors: [notFoundError(tab)] };
  const rows = found.map((i) => rowNumbers[i] as number);
  return {
    type: 'invalid',
    errors: [
      targetError(
        tab,
        rows.map((row) => ({ row, rowId: id })),
        'ID',
        `保存できませんでした。${tab} ${rowsText(rows)}の ID が重なっています。${duplicateResolution(tab, '行の ID')}`,
      ),
    ],
  };
}

/** 保存先の行を名前で探す（設定は設定名。ID を持たないタブ）。0行は ID で探す保存と同じ文言。2行以上は、重なる行すべてを知らせる */
export function locateRowByName(
  tab: ValidatedTab,
  column: string,
  names: readonly string[],
  rowNumbers: readonly number[],
  name: string,
): RowLookup {
  const found = name === '' ? [] : names.flatMap((v, i) => (v === name ? [i] : []));
  const only = found[0];
  if (found.length === 1 && only !== undefined) {
    return { type: 'found', index: only, row: rowNumbers[only] as number };
  }
  if (found.length === 0) return { type: 'invalid', errors: [notFoundError(tab, name)] };
  const rows = found.map((i) => rowNumbers[i] as number);
  return {
    type: 'invalid',
    errors: [
      targetError(
        tab,
        rows.map((row) => ({ row, rowId: null })),
        column,
        `保存できませんでした。${tab} ${rowsText(rows)}の${column}『${name}』が重なっています。${duplicateResolution(tab, '行')}`,
        name,
      ),
    ],
  };
}

/** 同じ ID の行が2行以上あるときの誤り（locateRow と同じ文言）。重なった ID ごとに1件 */
export function duplicateIdErrors(
  tab: ValidatedTab,
  ids: readonly string[],
  rowNumbers: readonly number[],
): ValidationError[] {
  const seen = new Set<string>();
  const errors: ValidationError[] = [];
  for (const id of ids) {
    if (id === '' || seen.has(id)) continue;
    seen.add(id);
    const found = locateRow(tab, ids, rowNumbers, id);
    if (found.type === 'invalid') errors.push(...found.errors);
  }
  return errors;
}

export type ReorderCheck =
  | { type: 'ok'; order: string[] }
  | { type: 'conflict'; currentRevisions: Record<string, number> }
  | { type: 'bad' };

/** 並び替えの照合。after が before の ID と同じ集合でなければ bad、今の並びと更新番号が before と違えば conflict。 */
export function checkReorder(
  current: readonly RowTarget[],
  before: readonly RowTarget[],
  after: readonly string[],
): ReorderCheck {
  const beforeIds = new Set(before.map((t) => t.id));
  const afterIds = new Set(after);
  const sameSet =
    beforeIds.size === before.length &&
    afterIds.size === after.length &&
    beforeIds.size === afterIds.size &&
    [...afterIds].every((id) => beforeIds.has(id));
  if (!sameSet) return { type: 'bad' };
  const same =
    current.length === before.length &&
    current.every((c, i) => c.id === before[i]?.id && c.revision === before[i]?.revision);
  if (!same) {
    const currentRevisions: Record<string, number> = {};
    for (const c of current) {
      Object.defineProperty(currentRevisions, c.id, {
        value: c.revision,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return { type: 'conflict', currentRevisions };
  }
  return { type: 'ok', order: [...after] };
}

const setOwn = (target: Record<string, unknown>, key: string, value: unknown): void => {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
};
const hasOwn = (target: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(target, key);

/** 項目の値の合成。送られたキーだけを書き換え、null のキーは消し、項目タブにない ID は無視する。 */
export function mergeItemValues(
  current: Readonly<Record<string, unknown>>,
  sent: Readonly<Record<string, ItemValue>>,
  itemIds: readonly string[],
): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  for (const key of Object.keys(current)) setOwn(merged, key, current[key]);
  for (const id of new Set(itemIds)) {
    if (!hasOwn(sent, id)) continue;
    const value = sent[id];
    if (value === null || value === undefined) delete merged[id];
    else setOwn(merged, id, value);
  }
  return merged;
}
