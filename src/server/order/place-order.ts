// placeOrder: 注文を受けて記録する（docs/to-be/design.md §3.2、docs/to-be/spec/validation.md §4、§6）。
import type { ModuleContext } from '../../loader/contract';
import { withLock } from '../../shared/lock';
import { CLOSED_MESSAGE, parseOrder, validateOrder } from '../../shared/order-validation';
import type {
  IsoDateTime,
  OrderLineRow,
  OrderRequest,
  OrderResult,
  OrderRow,
} from '../../shared/types';
import { readCatalogWithoutLock } from '../catalog/get-catalog';
import { createMissingTabs } from '../sheets/align';
import { inputText, lastDataRow, readTable } from '../sheets/io';
import {
  ERROR_LOG_TAB,
  MENU_TABS,
  ORDERS_TAB,
  ORDER_LINES_TAB,
  SETTING_ROWS,
  TABS,
  findHeaderIndex,
  normalizeHeader,
  type TabName,
} from '../sheets/schema';
import { ensureRows } from '../publish/publish';
import { readStoredReception, withReception } from '../publish/reception';
import { formatPublishedAt } from '../publish/version';
import { MAIL_NOT_SENT, buildNotifyMail, classifyMailFailure } from './notify';
import { nextOrderNo } from './order-no';
import { buildOrderRows } from './rows';
import { ORDER_TEXTS } from './texts';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

/** 注文のロックを待つ時間。画面が待てる長さに収める */
const ORDER_LOCK_WAIT_MS = 10000;
/** 失敗の記録のロックを待つ時間。取れなければ記録を捨てる */
const LOG_LOCK_WAIT_MS = 3000;
const RESULT_CACHE_SECONDS = 21600;
const RESULT_CACHE_PREFIX = 'OUCA_M_ORDER_';
const TEXT_FORMAT = '@';
/** 先頭に ' を付けず、そのまま書く欄（プログラムが作る値と、UUID の形に限った requestId） */
const PLAIN_FIELDS = new Set([
  'status',
  'orderNo',
  'requestId',
  'receivedAt',
  'at',
  'kind',
  'content',
]);
/** 書式を文字にして書く欄（日付や数に自動で変えられないように） */
const TEXT_FORMAT_FIELDS = ['orderNo'];

const fail = (code: 'BUSY' | 'OUTDATED', message: string): OrderResult => ({
  ok: false,
  code,
  message,
});

function getSheet(spreadsheet: Spreadsheet, name: string): Sheet {
  const sheet = spreadsheet.getSheetByName(name);
  if (!sheet) throw new Error(`${name}タブがありません`);
  return sheet;
}

/** タブの定義の欄ごとに、シートの列の番号（0 始まり）を見出しで探す */
function columnsOf(sheet: Sheet, tab: TabName): { field: string; index: number }[] {
  const headers = sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];
  return TABS.find((t) => t.name === tab)!.columns.map((c) => {
    const index = findHeaderIndex(headers, c.header);
    if (index < 0) throw new Error(`${tab}タブに『${c.header}』の列がありません`);
    return { field: c.field, index };
  });
}

/** 行の値を、定義の欄の型に合わせてセルの値にする。入力やメニューの文字は先頭に ' を付ける */
function cellOf(tab: TabName, field: string, value: unknown): unknown {
  const def = TABS.find((t) => t.name === tab)!.columns.find((c) => c.field === field)!;
  if (def.valueType === 'json') return JSON.stringify(value);
  const v = Array.isArray(value) ? value.join(def.separator ?? '、') : value;
  if (typeof v !== 'string') return v;
  return PLAIN_FIELDS.has(field) ? v : inputText(v);
}

/**
 * 値がある最後の行。チェックボックスの列があるタブは、オフだけの空の行を数えない（getLastRow は入力規則を置いた空の行まで数え得る）
 */
function lastFilledRow(sheet: Sheet, tab: TabName): number {
  const checkboxHeaders = TABS.find((t) => t.name === tab)!
    .columns.filter((c) => c.validation.type === 'checkbox')
    .map((c) => c.header);
  return checkboxHeaders.length === 0 ? sheet.getLastRow() : lastDataRow(sheet, checkboxHeaders);
}

/** タブの最後の行の次に、行を1行ずつ書く。行数が足りなければ先に足す */
function appendRows(
  spreadsheet: Spreadsheet,
  tab: TabName,
  rows: readonly Record<string, unknown>[],
): void {
  const sheet = getSheet(spreadsheet, tab);
  const columns = columnsOf(sheet, tab);
  const width = Math.max(...columns.map((c) => c.index)) + 1;
  const first = Math.max(lastFilledRow(sheet, tab), 1) + 1;
  ensureRows(sheet, first + rows.length - 1);
  for (const c of columns) {
    if (TEXT_FORMAT_FIELDS.includes(c.field)) {
      sheet.getRange(first, c.index + 1, rows.length, 1).setNumberFormat(TEXT_FORMAT);
    }
  }
  const values = rows.map((row) => {
    const cells: unknown[] = Array.from({ length: width }, () => '');
    for (const c of columns)
      if (c.field in row) cells[c.index] = cellOf(tab, c.field, row[c.field]);
    return cells;
  });
  sheet.getRange(first, 1, rows.length, width).setValues(values);
}

/** DB タブの、その日の受付番号の一覧 */
function readOrderNos(sheet: Sheet): string[] {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  const col = columnsOf(sheet, ORDERS_TAB).find((c) => c.field === 'orderNo')!.index + 1;
  return sheet
    .getRange(2, col, last - 1, 1)
    .getValues()
    .map((r) => String(r[0] ?? ''));
}

/** DB タブのリクエストID の列を探し、あれば前回の結果を作る */
function findPrevious(sheet: Sheet, requestId: string): OrderResult | null {
  const last = sheet.getLastRow();
  if (last < 2) return null;
  const columns = columnsOf(sheet, ORDERS_TAB);
  const col = columns.find((c) => c.field === 'requestId')!.index + 1;
  const hit = sheet
    .getRange(2, col, last - 1, 1)
    .createTextFinder(requestId)
    .matchEntireCell(true)
    .matchCase(true)
    .findNext();
  if (!hit) return null;
  const width = Math.max(...columns.map((c) => c.index)) + 1;
  const row = sheet.getRange(hit.getRow(), 1, 1, width).getValues()[0] ?? [];
  const at = (field: string) => row[columns.find((c) => c.field === field)!.index];
  return {
    ok: true,
    orderNo: String(at('orderNo')),
    subtotal: Number(at('subtotal')),
    shipping: Number(at('shipping')),
    total: Number(at('total')),
    grams: Number(at('grams')),
  };
}

const resultKey = (requestId: string): string | null => {
  const key = `${RESULT_CACHE_PREFIX}${requestId}`;
  return key.length <= 250 ? key : null;
};

function readResultCache(requestId: string): OrderResult | null {
  const key = resultKey(requestId);
  if (key === null) return null;
  try {
    const text = CacheService.getScriptCache()!.get(key);
    if (text === null) return null;
    const v = JSON.parse(text) as Partial<Extract<OrderResult, { ok: true }>>;
    return v.ok === true && typeof v.orderNo === 'string' ? (v as OrderResult) : null;
  } catch {
    return null;
  }
}

function putResultCache(requestId: string, result: OrderResult): void {
  const key = resultKey(requestId);
  if (key === null) return;
  try {
    CacheService.getScriptCache()!.put(key, JSON.stringify(result), RESULT_CACHE_SECONDS);
  } catch {
    // 置けなくても、DB タブから前回の結果を探せる
  }
}

/** 設定タブの通知先メール。空は送らない設定。タブ、列、行のどれかがなければ例外 */
function readNotifyEmail(spreadsheet: Spreadsheet): string {
  const headerOf = (field: string) =>
    TABS.find((t) => t.name === MENU_TABS.settings)!.columns.find((c) => c.field === field)!.header;
  const name = SETTING_ROWS.find((s) => s.field === 'notifyEmail')!.name;
  const value = readTable(getSheet(spreadsheet, MENU_TABS.settings)).rows.find(
    (r) => normalizeHeader(r[headerOf('name')] ?? '') === name,
  )?.[headerOf('value')];
  if (value === undefined) throw new Error(`設定タブの『${name}』を読めません`);
  return value.trim();
}

type NewOrder = { order: OrderRow; lines: OrderLineRow[] };
type Recorded = { result: OrderResult; mail?: NewOrder };

/** ロックの中の処理。キャッシュにない前回の結果の探し、画面のバージョンの確認、検証、金額、書き込み */
function record(ctx: ModuleContext, order: OrderRequest, now: Date): Recorded {
  const db = getSheet(ctx.spreadsheet, ORDERS_TAB);
  const previous = findPrevious(db, order.requestId);
  if (previous) return { result: previous };
  if (order.systemVersion !== ctx.systemVersion) {
    return { result: fail('OUTDATED', ORDER_TEXTS.outdated) };
  }
  const menu = readCatalogWithoutLock(ctx.spreadsheet);
  // 公開済みのメニューがないときは、受付停止と同じ
  if (menu === null) return { result: { ok: false, code: 'CLOSED', message: CLOSED_MESSAGE } };
  // 停止の直後の注文を受けないように、受付の値はキャッシュでなくシートから読む
  const catalog = withReception(menu, readStoredReception(ctx.spreadsheet));
  const validated = validateOrder(order, catalog);
  if (!validated.ok) return { result: validated };
  if (order.catalogVersion !== catalog.version) {
    return { result: { ok: false, code: 'CHANGED', message: ORDER_TEXTS.changed, catalog } };
  }
  const orderNo = nextOrderNo(now, readOrderNos(db));
  const rows = buildOrderRows({
    order: validated.order,
    catalog,
    totals: validated,
    orderNo,
    receivedAt: formatPublishedAt(now),
  });
  // DB タブを先に書く。注文明細の途中で止まっても、オーナーが注文を見落とさず、再送は前回の結果を返す
  appendRows(ctx.spreadsheet, ORDERS_TAB, [rows.order]);
  appendRows(ctx.spreadsheet, ORDER_LINES_TAB, rows.lines);
  return {
    result: {
      ok: true,
      orderNo,
      subtotal: validated.subtotal,
      shipping: validated.shipping,
      total: validated.total,
      grams: validated.grams,
    },
    mail: rows,
  };
}

/** 送信の失敗を `_記録` に1行足す。短いロックの中で書き、取れなければ捨てる。失敗しても注文は成功のまま */
function recordMailFailure(
  spreadsheet: Spreadsheet,
  orderNo: string,
  reason: string,
  at: IsoDateTime,
): void {
  try {
    withLock(LockService.getScriptLock(), LOG_LOCK_WAIT_MS, () => {
      try {
        createMissingTabs(spreadsheet, [ERROR_LOG_TAB]);
        appendRows(spreadsheet, ERROR_LOG_TAB, [
          { at, kind: '通知メール', orderNo, content: reason },
        ]);
      } finally {
        SpreadsheetApp.flush();
      }
    });
  } catch {
    // 記録できなくても、注文は成功として扱う
  }
}

/** オーナーに注文の通知メールを送る。送れなければ理由を `_記録` に残し、例外は投げない（注文は成功のまま） */
function notifyOwner(spreadsheet: Spreadsheet, { order, lines }: NewOrder): void {
  const recordFailure = (reason: string) =>
    recordMailFailure(spreadsheet, order.orderNo, reason, order.receivedAt);
  let to: string;
  try {
    to = readNotifyEmail(spreadsheet);
  } catch {
    // 送らない設定かどうか分からないので、オーナーが通知のない注文に気づけるように残す
    recordFailure(MAIL_NOT_SENT);
    return;
  }
  if (to === '') return;
  const { subject, body } = buildNotifyMail(order, lines);
  try {
    MailApp.sendEmail(to, subject, body);
  } catch {
    // 例外の文は言語で変わり得るので見ない。記録もしない（validation.md §6.2）
    recordFailure(classifyMailFailure(to, () => MailApp.getRemainingDailyQuota()));
  }
}

/** input は doPost の本文の order（オブジェクトか JSON の文字列）。now は受け付けた時刻（受付番号の日付と受付日時に使う） */
export function placeOrder(ctx: ModuleContext, input: unknown, now: Date): OrderResult {
  const parsed = parseOrder(input);
  if (!parsed.ok) return parsed;
  const order = parsed.order;
  const cached = readResultCache(order.requestId);
  if (cached) return cached;

  const locked = withLock(LockService.getScriptLock(), ORDER_LOCK_WAIT_MS, () => {
    try {
      return record(ctx, order, now);
    } finally {
      // 書く途中で例外になっても、ロックを外す前に確定させる（docs/to-be/spec/loader.md §9）
      SpreadsheetApp.flush();
    }
  });
  if (!locked.ok) return fail('BUSY', ORDER_TEXTS.busy);
  const { result, mail } = locked.value;
  if (!result.ok) return result;
  putResultCache(order.requestId, result);
  if (mail) notifyOwner(ctx.spreadsheet, mail);
  return result;
}
