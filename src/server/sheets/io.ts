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

/** シートの1行目から最後の行までを、表示されている値の2次元配列で読む。空のシートは空の配列 */
export function readSheetValues(sheet: Sheet): string[][] {
  const last = sheet.getLastRow();
  if (last < 1) return [];
  return sheet.getRange(1, 1, last, sheet.getMaxColumns()).getDisplayValues();
}

/** 1行目を見出しとした2次元配列を、前後の空白を取り除いた見出しを欄にした表にする */
export function tableFromValues(values: readonly (readonly string[])[]): SheetTable {
  if (values.length === 0) return { headers: [], rows: [], rowNumbers: [] };
  const headers = (values[0] ?? []).map(normalizeHeader);
  const rows: Record<string, string>[] = [];
  const rowNumbers: number[] = [];
  values.slice(1).forEach((row, i) => {
    rows.push(Object.fromEntries(headers.flatMap((h, c) => (h === '' ? [] : [[h, row[c] ?? '']]))));
    rowNumbers.push(i + 2);
  });
  return { headers, rows, rowNumbers };
}

/** 1行目を見出しとして、2行目から最後の行までを、表示されている値で読む。欄は、前後の空白を取り除いた見出しの文字 */
export function readTable(sheet: Sheet): SheetTable {
  return tableFromValues(readSheetValues(sheet));
}

/**
 * 表示の値の2次元配列（1行目が見出し）から、データが入っている最後の行の番号を返す（見出しだけのときは 1、空は 0）。
 * チェックボックスの列（checkboxHeaders）は 'TRUE' のセルだけをデータとみなし、オフ（'FALSE'）だけの空の行は数えない。
 * 見出しのない列を含むすべての列を見て、空白以外の文字がある行はデータありとみなす（メモだけの行に重ねないため）。
 */
export function lastDataRowInValues(
  values: readonly (readonly unknown[])[],
  checkboxHeaders: readonly string[] = [],
): number {
  if (values.length === 0) return 0;
  const headers = (values[0] ?? []).map((cell) => normalizeHeader(String(cell ?? '')));
  const checkboxes = new Set(checkboxHeaders.map(normalizeHeader));
  const isCheckboxCol = headers.map((h) => h !== '' && checkboxes.has(h));
  let last = 0;
  for (let i = 0; i < values.length; i++) {
    const row = values[i] ?? [];
    const filled = row.some((cell, c) => {
      const text = normalizeHeader(String(cell ?? ''));
      return i > 0 && isCheckboxCol[c] ? text.toUpperCase() === 'TRUE' : text !== '';
    });
    if (filled) last = i + 1;
  }
  return last;
}

/** シートの中で、データが入っている最後の行の番号を返す（チェックボックスのオフだけの空の行は数えない） */
export function lastDataRow(sheet: Sheet, checkboxHeaders: readonly string[] = []): number {
  return lastDataRowInValues(readSheetValues(sheet), checkboxHeaders);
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
