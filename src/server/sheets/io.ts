// シートの読み書きの基本（docs/to-be/spec/loader.md §14.10）。
import { findHeaderIndex, normalizeHeader } from './schema';

type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

/** 見出しの行から、見出しの文字で列を探す（0 始まり）。ないときは null */
export function findColumn(headerRow: readonly string[], header: string): number | null {
  const index = findHeaderIndex(headerRow, header);
  return index < 0 ? null : index;
}

/** 1行目を見出しとして、2行目から最後の行までを、表示されている値で読む。欄は、前後の空白を取り除いた見出しの文字 */
export function readTable(sheet: Sheet): {
  headers: string[];
  rows: Record<string, string>[];
  rowNumbers: number[];
} {
  const last = sheet.getLastRow();
  if (last < 1) return { headers: [], rows: [], rowNumbers: [] };
  const values = sheet.getRange(1, 1, last, sheet.getMaxColumns()).getDisplayValues();
  const headers = (values[0] ?? []).map(normalizeHeader);
  const rows: Record<string, string>[] = [];
  const rowNumbers: number[] = [];
  values.slice(1).forEach((row, i) => {
    rows.push(Object.fromEntries(headers.flatMap((h, c) => (h === '' ? [] : [[h, row[c] ?? '']]))));
    rowNumbers.push(i + 2);
  });
  return { headers, rows, rowNumbers };
}

/** 入力した文字を、数式にならないように、先頭に ' を付ける。空の文字は空のまま */
export const inputText = (t: string): string => (t === '' ? '' : `'${t}`);

/** お客さんとオーナーが入力した文字を、数式にならないように、先頭に ' を付けて書く。空の文字は空のまま */
export function writeInputTexts(
  sheet: Sheet,
  row: number,
  col: number,
  texts: readonly string[],
): void {
  sheet.getRange(row, col, 1, texts.length).setValues([texts.map(inputText)]);
}
