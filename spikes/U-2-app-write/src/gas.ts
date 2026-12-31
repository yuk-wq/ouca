// 確認のコードが共通で使う、GAS の呼び出し。ローダーの入口は、同じスクリプトの一番外側の名前をそのまま呼ぶ。
import { inputText, lastDataRow } from '../../../src/server/sheets/io';
import {
  PUBLISHED_DATA_CELLS,
  PUBLISHED_DATA_TAB,
  TABS,
  findHeaderIndex,
  type TabName,
} from '../../../src/server/sheets/schema';
import type { Catalog } from '../../../src/shared/types';

declare function menuPublish_(): void;
declare function getCatalog(): string;
declare function adminCall(json: string): string;
declare function placeOrder(bodyJson: string): string;

export type Sheet = GoogleAppsScript.Spreadsheet.Sheet;
type Range = GoogleAppsScript.Spreadsheet.Range;

export const book = () => SpreadsheetApp.getActive();
export const flush = () => SpreadsheetApp.flush();
export const toast = (text: string) => book().toast(text);

export function sheetOf(name: string): Sheet {
  const sheet = book().getSheetByName(name);
  if (!sheet) throw new Error(`${name}タブがありません`);
  return sheet;
}

/** タブの定義の欄の列（1始まり）。1行目の見出しで探す */
export function columnOf(tab: TabName, field: string): number {
  const header = TABS.find((t) => t.name === tab)!.columns.find((c) => c.field === field)!.header;
  const sheet = sheetOf(tab);
  const row = sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];
  const index = findHeaderIndex(row, header);
  if (index < 0) throw new Error(`${tab}タブに見出しがありません`);
  return index + 1;
}

/** データの行の数（見出しを除く。チェックボックスがオフだけの空の行は数えない）。タブがなければ 0 */
export function dataRows(name: string): number {
  const sheet = book().getSheetByName(name);
  if (!sheet) return 0;
  const checkboxHeaders = (TABS.find((t) => t.name === name)?.columns ?? [])
    .filter((c) => c.validation.type === 'checkbox')
    .map((c) => c.header);
  return Math.max(lastDataRow(sheet, checkboxHeaders) - 1, 0);
}

/** 欄の、2行目から下の値 */
export function columnValues(tab: TabName, field: string): unknown[] {
  const count = dataRows(tab);
  if (count === 0) return [];
  const range = sheetOf(tab).getRange(2, columnOf(tab, field), count, 1);
  return range.getValues().map((r) => r[0]);
}

/** 読んだ値を書き戻す。文字は数式にならないようにする */
export function restore(range: Range, value: unknown): void {
  range.setValue(typeof value === 'string' ? inputText(value) : value);
}

/** 設定タブの、その設定の値のセル */
export function settingCell(name: string): Range {
  const row = columnValues('設定', 'name').indexOf(name) + 2;
  if (row < 2) throw new Error('設定の行がありません');
  return sheetOf('設定').getRange(row, columnOf('設定', 'value'));
}

/** `_公開データ` の B1（公開のたびに変わる） */
const publishedVersion = (): string =>
  String(sheetOf(PUBLISHED_DATA_TAB).getRange(PUBLISHED_DATA_CELLS.version).getValue());

/** メニュー OUCA の「メニューを公開」を動かす。公開できたら true（失敗は、ローダーがダイアログを出す） */
export function publish(): boolean {
  const before = publishedVersion();
  menuPublish_();
  flush();
  return publishedVersion() !== before;
}

export type ApiReply<T> = {
  ok: boolean;
  code?: string;
  systemVersion?: string;
  data?: T;
};

export const catalogReply = (): ApiReply<Catalog> => JSON.parse(getCatalog());

export const callAdmin = <T>(request: object): ApiReply<T> =>
  JSON.parse(adminCall(JSON.stringify(request)));

export const sendOrder = <T>(order: object): ApiReply<T> =>
  JSON.parse(placeOrder(JSON.stringify({ op: 'placeOrder', order })));
