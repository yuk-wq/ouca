// シートの表示の値から、読み取り（readMenuSheets）の入力を集める。GAS を呼ぶ薄い層。
import type { RawMenuSheets } from '../../shared/menu/types';
import { LISTS, LIST_TAB, MENU_TABS, type MenuTabKey } from '../sheets/schema';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

/** 1行目から最後の行までを、表示の値で読む。タブがない、空のときは空の配列 */
function readTab(spreadsheet: Spreadsheet, name: string): string[][] {
  const sheet = spreadsheet.getSheetByName(name);
  if (!sheet) return [];
  const last = sheet.getLastRow();
  if (last < 1) return [];
  return sheet.getRange(1, 1, last, sheet.getMaxColumns()).getDisplayValues();
}

const ICON_COLUMN = (LISTS.find((l) => l.name === 'icons')?.column ?? 'B').charCodeAt(0) - 64;

/** 検証する12のタブの表示の値と、`_リスト` タブのアイコンの列を読む。タブがなければ空として読む。 */
export function collectRawMenuSheets(spreadsheet: Spreadsheet): RawMenuSheets {
  const keys = (Object.keys(MENU_TABS) as MenuTabKey[]).filter((k) => k !== 'customers');
  const raw = Object.fromEntries(
    keys.map((k) => [k, readTab(spreadsheet, MENU_TABS[k])]),
  ) as unknown as RawMenuSheets;
  const list = spreadsheet.getSheetByName(LIST_TAB);
  const last = list ? list.getLastRow() : 0;
  const icons =
    list && last >= 1
      ? list
          .getRange(1, ICON_COLUMN, last, 1)
          .getDisplayValues()
          .map((r) => r[0] ?? '')
      : [];
  return { ...raw, icons };
}
