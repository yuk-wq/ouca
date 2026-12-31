// 管理画面の注文の一覧、状態の変更、入金の確認（T4-11。#162、#279。docs/to-be/spec/admin-api.md §5.6）。
// 判断と変換（期間、絞り込み、並び、切り捨て、明細の組み立て）は純粋関数に置き、時刻は引数で受け取る。
import type { ModuleContext } from '../../loader/contract';
import type { AdminOrder, AdminRejection, ModuleOpMap } from '../../shared/admin-api';
import type { OrderStatus } from '../../shared/types';
import { readTable } from '../sheets/io';
import { ORDERS_TAB, ORDER_LINES_TAB, ORDER_STATES, orderStateOf } from '../sheets/schema';
import { LOCK_WAIT_MS, badRequest, busy, columnOf, getSheet, type OpResult } from './base';
import { writeLocked } from './locked-write';
import { headerOf, isChecked, orderRowsOf, rowsOf, toNumber } from './publish-ops';

type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];

const MAX_ORDERS = 100;
const DEFAULT_DAYS = 56;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

type Row = Record<string, string>;

/** 期間の時刻。fromMs は含む、toMs は含まない。null は制限なし。 */
export type Period = { fromMs: number | null; toMs: number | null };

const jstMidnight = (date: string): number => Date.parse(`${date}T00:00:00+09:00`);

/** 日本時間の日付で期間を決める。両方 null なら、今日を含む直近56日 */
export function periodOf(from: string | null, to: string | null, now: Date): Period {
  if (from === null && to === null) {
    const today = Math.floor((now.getTime() + JST_OFFSET_MS) / DAY_MS) * DAY_MS - JST_OFFSET_MS;
    return { fromMs: today - (DEFAULT_DAYS - 1) * DAY_MS, toMs: null };
  }
  return {
    fromMs: from === null ? null : jstMidnight(from),
    toMs: to === null ? null : jstMidnight(to) + DAY_MS,
  };
}

/**
 * 受付日時の文字の時刻。年月日（4桁の年、「-」か「/」区切り）で始まらない文字は読めないとして NaN。
 * Date.parse だけでは「12/3」や「きのう 3」が 2001 年の日時になる
 */
function receivedMs(text: string): number {
  const s = text.trim();
  return /^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s) ? Date.parse(s) : NaN;
}

export type OrderListInput = {
  orders: readonly Row[];
  lines: readonly Row[];
  from: string | null;
  to: string | null;
  status: OrderStatus | null;
  now: Date;
};

const orderCol = (field: string) => headerOf(ORDERS_TAB, field);
const lineCol = (field: string) => headerOf(ORDER_LINES_TAB, field);

/** 選択肢の名前から候補への対応。空欄、読めない値、文字でない候補を含む値は {} */
function parseChoices(text: string | undefined): Record<string, string> {
  try {
    const value: unknown = JSON.parse(text ?? '');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    const entries = Object.entries(value);
    return entries.every(([, v]) => typeof v === 'string')
      ? (Object.fromEntries(entries) as Record<string, string>)
      : {};
  } catch {
    return {};
  }
}

function toLine(r: Row): AdminOrder['lines'][number] {
  return {
    productName: r[lineCol('productName')] ?? '',
    grams: toNumber(r[lineCol('grams')]),
    price100g: toNumber(r[lineCol('price100g')]),
    lineTotal: toNumber(r[lineCol('lineTotal')]),
    choices: parseChoices(r[lineCol('choices')]),
    choicesFee: toNumber(r[lineCol('choicesFee')]),
  };
}

/**
 * 注文の一覧。期間、状態の絞り込み、並び、100件での切り捨ての順に行う。
 * 受付日時を日付として読めない注文は、全期間（from が null で to がある）のときだけ含める。
 * 並びは、「完了」の絞り込みでは未入金が先。続けて、受付日時を読めない注文が先、受付日時の新しい順、受付番号の降順
 */
export function buildOrderList(input: OrderListInput): Data<'listOrders'> {
  const { fromMs, toMs } = periodOf(input.from, input.to, input.now);
  const linesByNo = new Map<string, Row[]>();
  for (const l of input.lines) {
    const no = l[lineCol('orderNo')] ?? '';
    linesByNo.set(no, [...(linesByNo.get(no) ?? []), l]);
  }
  const withUnreadable = input.from === null && input.to !== null;
  const unpaidFirst = input.status === '完了';
  const matched = input.orders
    .map((r) => ({
      r,
      at: receivedMs(r[orderCol('receivedAt')] ?? ''),
      paid: isChecked(r[orderCol('paymentConfirmed')]),
    }))
    .filter(
      ({ r, at }) =>
        (Number.isFinite(at)
          ? (fromMs === null || at >= fromMs) && (toMs === null || at < toMs)
          : withUnreadable) &&
        (input.status === null || orderStateOf(r[orderCol('status')]) === input.status),
    )
    .sort(
      (a, b) =>
        (unpaidFirst ? Number(a.paid) - Number(b.paid) : 0) ||
        Number(Number.isFinite(a.at)) - Number(Number.isFinite(b.at)) ||
        // 両方とも読めないときは差が NaN になり、受付番号の比較に進む
        b.at - a.at ||
        (b.r[orderCol('orderNo')] ?? '').localeCompare(a.r[orderCol('orderNo')] ?? ''),
    );
  const orders = matched.slice(0, MAX_ORDERS).map(({ r, paid }): AdminOrder => {
    const orderNo = r[orderCol('orderNo')] ?? '';
    const favorites = r[orderCol('favoriteNames')] ?? '';
    return {
      status: orderStateOf(r[orderCol('status')]),
      paymentConfirmed: paid,
      orderNo,
      receivedAt: r[orderCol('receivedAt')] ?? '',
      name: r[orderCol('name')] ?? '',
      delivery: r[orderCol('delivery')] ?? '',
      subtotal: toNumber(r[orderCol('subtotal')]),
      shipping: toNumber(r[orderCol('shipping')]),
      total: toNumber(r[orderCol('total')]),
      grams: toNumber(r[orderCol('grams')]),
      summary: r[orderCol('summary')] ?? '',
      favoriteNames: favorites === '' ? [] : favorites.split('、'),
      note: r[orderCol('note')] ?? '',
      lines: (linesByNo.get(orderNo) ?? []).map(toLine),
    };
  });
  return {
    orders,
    truncated: matched.length > MAX_ORDERS,
    matchedCount: matched.length,
    unconfirmedPaymentCount: unpaidFirst ? matched.filter((m) => !m.paid).length : null,
  };
}

/** YYYY-MM-DD の、実在する日付か */
const isDate = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

const isStatus = (v: unknown): v is OrderStatus => ORDER_STATES.some((s) => s === v);

/** 注文の一覧。ロックを取らず、何も書かない */
export function listOrders(
  ctx: ModuleContext,
  args: unknown,
  now: Date = new Date(),
): OpResult<Data<'listOrders'>> {
  const a = (args ?? {}) as Record<string, unknown>;
  if (args === null || typeof args !== 'object') return badRequest('args');
  if (a.from !== null && !isDate(a.from)) return badRequest('from');
  if (a.to !== null && !isDate(a.to)) return badRequest('to');
  if (a.status !== null && !isStatus(a.status)) return badRequest('status');
  return {
    ok: true,
    data: buildOrderList({
      orders: orderRowsOf(ctx.spreadsheet),
      lines: rowsOf(ctx.spreadsheet, ORDER_LINES_TAB),
      from: a.from,
      to: a.to,
      status: a.status,
      now,
    }),
  };
}

/** 受付番号の一致するすべての行の、1列だけを書く。ロックの中で読み直す。見つからなければ BAD_REQUEST */
function writeOrderCell(
  ctx: ModuleContext,
  orderNo: string,
  field: 'status' | 'paymentConfirmed',
  value: OrderStatus | boolean,
): AdminRejection | null {
  const result = writeLocked(LockService.getScriptLock(), LOCK_WAIT_MS, () => {
    const sheet = getSheet(ctx.spreadsheet, ORDERS_TAB);
    const table = readTable(sheet);
    const noKey = orderCol('orderNo');
    const col = columnOf(table.headers, orderCol(field), ORDERS_TAB);
    const found = table.rows.flatMap((r, i) =>
      r[noKey] === orderNo ? [table.rowNumbers[i] as number] : [],
    );
    for (const row of found) sheet.getRange(row, col).setValue(value);
    return found.length;
  });
  if (!result.ok) return busy();
  return result.value === 0 ? badRequest('orderNo') : null;
}

export function setOrderStatus(
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'setOrderStatus'>> {
  const a = (args ?? {}) as Record<string, unknown>;
  if (typeof a.orderNo !== 'string' || a.orderNo === '') return badRequest('orderNo');
  if (!isStatus(a.status)) return badRequest('status');
  const { orderNo, status } = { orderNo: a.orderNo, status: a.status };
  return writeOrderCell(ctx, orderNo, 'status', status) ?? { ok: true, data: { orderNo, status } };
}

export function setOrderPayment(
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'setOrderPayment'>> {
  const a = (args ?? {}) as Record<string, unknown>;
  if (typeof a.orderNo !== 'string' || a.orderNo === '') return badRequest('orderNo');
  if (typeof a.paymentConfirmed !== 'boolean') return badRequest('paymentConfirmed');
  const { orderNo, paymentConfirmed } = {
    orderNo: a.orderNo,
    paymentConfirmed: a.paymentConfirmed,
  };
  return (
    writeOrderCell(ctx, orderNo, 'paymentConfirmed', paymentConfirmed) ?? {
      ok: true,
      data: { orderNo, paymentConfirmed },
    }
  );
}
