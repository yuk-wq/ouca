// T4-7 のスクリプトのロックの検証（spikes/T4-7-lock/DESIGN.md）。一番外側の名前は、build.mjs が作る onOpen、メニューの関数、doGet だけ。ここの export はその中身。
// ローダーと同じ withLock（src/shared/lock.ts）に LockService.getScriptLock() を渡す。ログに、メールアドレスと例外の文を書かない。
import { withLock } from '../../../src/shared/lock';
import {
  LOG_HEADER,
  judgeLockPairs,
  logRowOf,
  parseLogRows,
  type LockLogRow,
  type LockVerdict,
} from './judge';

const LOG_TAB = '_T4-7検証';
const ID_PROPERTY = 'T47_SPREADSHEET_ID';
/** 持つ側がロックを持つ時間。取りに行く側が先に押す余裕を持たせる。 */
const HOLD_MS = 60_000;
/** 持つ側が最初にロックを取るときに待つ時間。 */
const HOLD_WAIT_MS = 1000;
/** 取りに行く側が待つ時間（ローダーの待つ時間と同じ）。 */
const TRY_WAIT_MS = 10_000;

type From = 'menu' | 'web';

function spreadsheet(from: From): GoogleAppsScript.Spreadsheet.Spreadsheet {
  const props = PropertiesService.getScriptProperties();
  if (from === 'menu') {
    const active = SpreadsheetApp.getActive();
    props.setProperty(ID_PROPERTY, active.getId());
    return active;
  }
  const id = props.getProperty(ID_PROPERTY);
  if (id === null) throw new Error('prepare is not done');
  return SpreadsheetApp.openById(id);
}

function appendLog(from: From, row: LockLogRow): void {
  const ss = spreadsheet(from);
  const sheet = ss.getSheetByName(LOG_TAB) ?? ss.insertSheet(LOG_TAB);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, LOG_HEADER.length).setValues([LOG_HEADER]);
  }
  const values = logRowOf(row);
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, values.length).setValues([values]);
}

/** 持つ側: ロックを取り、HOLD_MS 持ち、外す。 */
function hold(from: From): string {
  const result = withLock(LockService.getScriptLock(), HOLD_WAIT_MS, () => {
    appendLog(from, { at: Date.now(), from, action: 'acquired', result: null, ms: null });
    Utilities.sleep(HOLD_MS);
    appendLog(from, { at: Date.now(), from, action: 'released', result: null, ms: null });
  });
  if (!result.ok) {
    appendLog(from, { at: Date.now(), from, action: 'holdFailed', result: null, ms: null });
    return 'hold: not acquired';
  }
  return 'hold: done';
}

/** 取りに行く側: TRY_WAIT_MS まで待って tryLock を呼び、すぐ外す。 */
function tryOnce(from: From): string {
  const at = Date.now();
  const result = withLock(LockService.getScriptLock(), TRY_WAIT_MS, () => true);
  const ms = Date.now() - at;
  appendLog(from, { at, from, action: 'try', result: result.ok, ms });
  return `try: ${result.ok ? 'got' : 'timeout'} ${ms}ms`;
}

const VERDICT_TEXT: Record<LockVerdict, string> = {
  waited: '待った',
  'not-waited': '待たなかった',
  undetermined: '未確定',
};

export function onOpen(): void {
  SpreadsheetApp.getUi()
    .createMenu('T4-7 検証')
    .addItem('0. 準備（この表を覚える）', 't47Prepare')
    .addItem('1. ロックを持つ（60秒）', 't47HoldMenu')
    .addItem('2. ロックを取りに行く（最長10秒）', 't47TryMenu')
    .addItem('3. 判定を見る', 't47Judge')
    .addToUi();
}

export function t47Prepare(): void {
  spreadsheet('menu');
  SpreadsheetApp.getActive().toast('準備できました');
}

export function t47HoldMenu(): void {
  SpreadsheetApp.getActive().toast(hold('menu'));
}

export function t47TryMenu(): void {
  SpreadsheetApp.getActive().toast(tryOnce('menu'));
}

export function t47Judge(): void {
  const sheet = spreadsheet('menu').getSheetByName(LOG_TAB);
  const last = sheet?.getLastRow() ?? 0;
  const values =
    sheet && last >= 2 ? sheet.getRange(2, 1, last - 1, LOG_HEADER.length).getValues() : [];
  const verdicts = judgeLockPairs(parseLogRows(values));
  SpreadsheetApp.getUi().alert(
    [
      'L1（メニューとメニュー）',
      'L2（持つ側がメニュー、取りに行く側が Web アプリ）',
      'L3（持つ側が Web アプリ、取りに行く側がメニュー）',
    ]
      .map((label, i) => `${label}: ${VERDICT_TEXT[verdicts[(['L1', 'L2', 'L3'] as const)[i]!]]}`)
      .join('\n'),
  );
}

/** Web アプリ（テスト用のデプロイの /dev）。?t47=hold か ?t47=try だけ。 */
export function doGet(e?: {
  parameter?: Record<string, string>;
}): GoogleAppsScript.Content.TextOutput {
  const action = e?.parameter?.t47;
  const text = action === 'hold' ? hold('web') : action === 'try' ? tryOnce('web') : 'ok';
  return ContentService.createTextOutput(text);
}
