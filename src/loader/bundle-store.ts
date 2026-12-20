// 最新のリリースの取得と、`_コード` への書き込み・読み直し（docs/to-be/spec/loader.md §14.5）。T4-7 の「システムを更新」も使う。
import {
  decodeCells,
  encodePointer,
  encodeSlot,
  fileRows,
  parsePointer,
  parseSlotHeader,
  validateBundle,
  CELL_PREFIX,
  type ActivePointer,
  type Bundle,
  type Slot,
} from './codec';
import { ACTIVE_BUNDLE_PROPERTY, type Props } from './runtime';
import { CODE_TAB_NAME, SLOT_COLUMN } from './storage';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

export const RELEASE_BUNDLE_URL =
  'https://github.com/yuk-wq/ouca/releases/latest/download/ouca-bundle.json';
/** schema.ts の COLOR_CODES.blue と同じ（ローダーは src/server/ を取り込めない。テストが一致を確認する） */
export const CODE_TAB_COLOR = '#4A90D9';

/** 最新のリリースのバンドル。取れない、形が違うときは例外 */
export function fetchLatestBundle(): Bundle {
  const response = UrlFetchApp.fetch(RELEASE_BUNDLE_URL, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) throw new Error('release fetch failed');
  const bundle = validateBundle(JSON.parse(response.getContentText()));
  if (!bundle) throw new Error('release bundle has a wrong shape');
  return bundle;
}

function ensureCodeTab(spreadsheet: Spreadsheet) {
  const existing = spreadsheet.getSheetByName(CODE_TAB_NAME);
  if (existing) return existing;
  const sheet = spreadsheet.insertSheet(CODE_TAB_NAME, spreadsheet.getSheets().length);
  sheet.hideSheet();
  sheet.protect().setWarningOnly(true);
  sheet.setTabColor(CODE_TAB_COLOR);
  return sheet;
}

/** 列が3つに足りなければ、右に足す */
export function ensureCodeTabColumns(sheet: GoogleAppsScript.Spreadsheet.Sheet): void {
  const max = sheet.getMaxColumns();
  if (max < 3) sheet.insertColumnsAfter(max, 3 - max);
}

/** 保存場所にバンドルを書いて読み直し、新しい id を返す。読み直しが合わなければ例外 */
export function writeSlot(spreadsheet: Spreadsheet, slot: Slot, bundle: Bundle): string {
  const id = Utilities.getUuid();
  const values = encodeSlot(bundle, id); // 見出しが長すぎるときは、書く前に例外
  const sheet = ensureCodeTab(spreadsheet);
  ensureCodeTabColumns(sheet);
  const column = SLOT_COLUMN[slot];
  const whole = sheet.getRange(1, column, sheet.getMaxRows(), 1);
  whole.clearContent();
  whole.setNumberFormat('@');
  const range = sheet.getRange(1, column, values.length, 1);
  range.setValues(values.map((v) => [v]));
  const back = range.getValues();
  if (back.some((row, i) => row[0] !== values[i])) throw new Error('read-back mismatch');
  return id;
}

/** 読める保存場所（見出しが決まりに合い、すべてのファイルの字数が合う）の id と version。読めなければ null */
export function inspectSlot(
  spreadsheet: Spreadsheet,
  slot: Slot,
): { id: string; version: string } | null {
  const sheet = spreadsheet.getSheetByName(CODE_TAB_NAME);
  if (!sheet) return null;
  const column = SLOT_COLUMN[slot];
  const header = parseSlotHeader(sheet.getRange(1, column).getValue());
  if (!header) return null;
  const total = 1 + header.files.reduce((n, f) => n + f.cells, 0);
  if (total > sheet.getMaxRows()) return null;
  const cells = sheet
    .getRange(1, column, total, 1)
    .getValues()
    .map((r) => r[0]);
  for (const file of header.files) {
    const rows = fileRows(header, file.name)!;
    if (decodeCells(cells.slice(rows.row - 1, rows.row - 1 + rows.count), rows.length) === null) {
      return null;
    }
  }
  return { id: header.id, version: header.version };
}

/** C1 の稼働バンドルの指定。ない、読めないときは null */
export function readCellPointer(spreadsheet: Spreadsheet): ActivePointer | null {
  const sheet = spreadsheet.getSheetByName(CODE_TAB_NAME);
  if (!sheet) return null;
  const value = sheet.getRange(1, SLOT_COLUMN.C).getValue();
  return typeof value === 'string' && value.startsWith(CELL_PREFIX)
    ? parsePointer(value.slice(CELL_PREFIX.length))
    : null;
}

/** スクリプトのプロパティ、C1 の順に書く。今の値と同じなら書かない */
export function writeActivePointer(
  spreadsheet: Spreadsheet,
  props: Props,
  pointer: ActivePointer,
): void {
  const text = encodePointer(pointer);
  if (props[ACTIVE_BUNDLE_PROPERTY] !== text) {
    PropertiesService.getScriptProperties().setProperty(ACTIVE_BUNDLE_PROPERTY, text);
  }
  const codeSheet = ensureCodeTab(spreadsheet);
  ensureCodeTabColumns(codeSheet);
  const cell = codeSheet.getRange(1, SLOT_COLUMN.C);
  if (cell.getValue() !== CELL_PREFIX + text) {
    cell.setNumberFormat('@');
    cell.setValue(CELL_PREFIX + text);
  }
}
