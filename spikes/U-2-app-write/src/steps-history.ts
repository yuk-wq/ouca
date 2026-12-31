// A8（履歴と記録の古い行を消す）と A10（=NOW() のある豆の公開）。
import {
  commitPublish,
  ensureRows,
  preparePublish,
  settingTabReception,
} from '../../../src/server/publish/publish';
import { randomSuffix } from '../../../src/server/publish/version';
import { inputText } from '../../../src/server/sheets/io';
import { ERROR_LOG_TAB, PUBLISH_HISTORY_TAB } from '../../../src/server/sheets/schema';
import { book, columnOf, columnValues, dataRows, flush, publish, sheetOf, type Sheet } from './gas';
import { judgeA10, judgeA8, type PublishAttempt } from './judge-publish';
import type { Judgement } from './judgement';
import { lookOf } from './steps-setup';

const DUMMY_AT = '2026-01-01T00:00:00+09:00';
const GONE_NOTE = 'U-2 の消える行のメモ';
const KEPT_NOTE = 'U-2 の残る行のメモ';
const LOG_ROWS = 250;
/** 公開の1回目の行に足して、50行にする数 */
const HISTORY_ADDED = 49;
/** 250行のうち、消えずに残る最初の行（50行が消える） */
const LOG_KEPT = 51;

const logKey = (i: number) => `U-2 記録 ${i}`;
const historyKey = (i: number) => `u2-dummy-${i}`;

function writeRows(sheet: Sheet, first: number, rows: string[][]): void {
  const range = sheet.getRange(first, 1, rows.length, rows[0]!.length);
  range.setNumberFormat('@');
  range.setValues(rows);
}

/** データの行の、目印の列の値と、1列目のメモ */
function rowNotes(name: string, keyColumn: number): { key: string; note: string }[] {
  const count = dataRows(name);
  if (count === 0) return [];
  const sheet = sheetOf(name);
  const keys = sheet.getRange(2, keyColumn, count, 1).getValues();
  const notes = sheet.getRange(2, 1, count, 1).getNotes();
  return keys.map((k, i) => ({ key: String(k[0]), note: notes[i]?.[0] ?? '' }));
}

const clearRows = (name: string): void => {
  const count = dataRows(name);
  if (count > 0) sheetOf(name).deleteRows(2, count);
};

export function stepA8(): Judgement {
  for (const name of [PUBLISH_HISTORY_TAB, ERROR_LOG_TAB]) {
    const sheet = book().getSheetByName(name);
    if (sheet) book().deleteSheet(sheet);
  }
  publish();
  const tabs = [lookOf(PUBLISH_HISTORY_TAB), lookOf(ERROR_LOG_TAB)];
  const log = sheetOf(ERROR_LOG_TAB);
  const history = sheetOf(PUBLISH_HISTORY_TAB);
  try {
    writeRows(
      log,
      2,
      Array.from({ length: LOG_ROWS }, (_, i) => [
        DUMMY_AT,
        '通知メール',
        `u2-${i + 1}`,
        logKey(i + 1),
      ]),
    );
    writeRows(
      history,
      3,
      Array.from({ length: HISTORY_ADDED }, (_, i) => [DUMMY_AT, '1', historyKey(i + 1), '{}']),
    );
    log.getRange(2, 1).setNotes([[GONE_NOTE]]);
    log.getRange(1 + LOG_KEPT, 1).setNotes([[KEPT_NOTE]]);
    history.getRange(2, 1).setNotes([[GONE_NOTE]]);
    history.getRange(3, 1).setNotes([[KEPT_NOTE]]);
    flush();
    const logBefore = log.getMaxRows();
    const historyBefore = history.getMaxRows();
    publish();
    const maxRows = {
      logBefore,
      logAfter: log.getMaxRows(),
      historyBefore,
      historyAfter: history.getMaxRows(),
    };
    const logAfter = rowNotes(ERROR_LOG_TAB, 4);
    const historyAfter = rowNotes(PUBLISH_HISTORY_TAB, 3);
    const published = publish();
    return judgeA8({
      tabs,
      log: { rows: logAfter, keptKey: logKey(LOG_KEPT), keptNote: KEPT_NOTE, goneNote: GONE_NOTE },
      history: {
        rows: historyAfter,
        keptKey: historyKey(1),
        keptNote: KEPT_NOTE,
        goneNote: GONE_NOTE,
      },
      second: {
        published,
        logRows: dataRows(ERROR_LOG_TAB),
        historyRows: dataRows(PUBLISH_HISTORY_TAB),
      },
      maxRows,
    });
  } finally {
    clearRows(ERROR_LOG_TAB);
    clearRows(PUBLISH_HISTORY_TAB);
    flush();
  }
}

export function stepA10(): Judgement {
  const beans = sheetOf('豆');
  const headers = beans.getRange(1, 1, 1, beans.getMaxColumns()).getDisplayValues()[0] ?? [];
  const width = headers.reduce((n, h, i) => (h === '' ? n : i + 1), 0);
  // チェックボックスだけの行を getLastRow が数えるかは未確認なので、名前のある最後の豆の次の行にする
  const names = columnValues('豆', 'name').map(String);
  const row = 2 + names.reduce((count, n, i) => (n === '' ? count : i + 1), 0);
  ensureRows(beans, row);
  const idCell = () => beans.getRange(row, columnOf('豆', 'id'));
  const values = [...(beans.getRange(2, 1, 1, width).getValues()[0] ?? [])] as unknown[];
  const set = (field: string, value: unknown) => (values[columnOf('豆', field) - 1] = value);
  set('id', '');
  set('name', 'U-2 確認の豆');
  set('visible', true);
  set('revision', 0);
  try {
    beans
      .getRange(row, 1, 1, width)
      .setValues([values.map((v) => (typeof v === 'string' ? inputText(v) : v))]);
    beans.getRange(row, width + 1).setFormula('=NOW()');
    const attempts: PublishAttempt[] = [1, 2, 3].map(() => {
      idCell().setValue('');
      flush();
      const prepared = preparePublish(book(), {
        now: new Date(),
        suffix: randomSuffix(Math.random),
        random: Math.random,
      });
      if (prepared.type !== 'ready') return 'invalid';
      const outcome = commitPublish(
        book(),
        prepared,
        LockService.getScriptLock(),
        settingTabReception,
      );
      return outcome.ok ? 'published' : outcome.code;
    });
    return judgeA10(attempts);
  } finally {
    beans.getRange(row, 1, 1, beans.getMaxColumns()).clearContent();
    flush();
  }
}
