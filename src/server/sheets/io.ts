// シートの読み書きの基本（docs/to-be/spec/loader.md §14.10）。
import { findHeaderIndex, normalizeHeader } from './schema';

type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

/** 見出しの行から、見出しの文字で列を探す（0 始まり）。ないときは null */
export function findColumn(headerRow: readonly string[], header: string): number | null {
  const index = findHeaderIndex(headerRow, header);
  return index < 0 ? null : index;
}

export type SheetTable = {
  headers: string[];
  rows: Record<string, string>[];
  rowNumbers: number[];
};

/** 1行目を見出しとして、2行目から最後の行までを、表示されている値で読む。欄は、前後の空白を取り除いた見出しの文字 */
export function readTable(sheet: Sheet): SheetTable {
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

/**
 * 読んだ表の中で、データが入っている最後の行の番号を返す（見出しだけのときは 1、見出しもない空の表は 0）。
 * チェックボックスの列（checkboxHeaders）は 'TRUE' のセルだけをデータとみなし、オフ（'FALSE'）だけの空の行は数えない。
 */
export function lastDataRowOf(table: SheetTable, checkboxHeaders: readonly string[] = []): number {
  if (table.headers.every((h) => h === '')) return 0;
  const checkboxes = new Set(checkboxHeaders.map(normalizeHeader));
  let last = 1;
  table.rows.forEach((row, i) => {
    const filled = Object.entries(row).some(([h, value]) => {
      const text = normalizeHeader(value);
      return checkboxes.has(h) ? text.toUpperCase() === 'TRUE' : text !== '';
    });
    if (filled) last = table.rowNumbers[i] as number;
  });
  return last;
}

/** シートの中で、データが入っている最後の行の番号を返す（チェックボックスのオフだけの空の行は数えない） */
export function lastDataRow(sheet: Sheet, checkboxHeaders: readonly string[] = []): number {
  return lastDataRowOf(readTable(sheet), checkboxHeaders);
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
