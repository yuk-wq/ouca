// 結果のタブ「U-2 結果」。番号、確認すること、判定、実測、時刻の行で書く。
import { inputText } from '../../../src/server/sheets/io';
import { formatPublishedAt } from '../../../src/server/publish/version';
import { book, flush, type Sheet } from './gas';
import type { Judgement } from './judgement';

export const RESULT_TAB = 'U-2 結果';
const HEADER = ['番号', '確認すること', '判定', '実測', '時刻'];

function resultSheet(): Sheet {
  const found = book().getSheetByName(RESULT_TAB);
  if (found) return found;
  const sheet = book().insertSheet(RESULT_TAB, book().getSheets().length);
  sheet.getRange(1, 1, 1, HEADER.length).setValues([HEADER]);
  return sheet;
}

/** 結果のある番号 */
export function doneNumbers(): Set<string> {
  const sheet = resultSheet();
  const last = sheet.getLastRow();
  if (last < 2) return new Set();
  const values = sheet.getRange(2, 1, last - 1, 1).getDisplayValues();
  return new Set(values.map((r) => r[0] ?? ''));
}

export function writeResult(no: string, title: string, judgement: Judgement): void {
  const sheet = resultSheet();
  const row = [no, title, judgement.verdict, judgement.actual, formatPublishedAt(new Date())];
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, row.length).setValues([row.map(inputText)]);
  flush();
}
