// 管理画面の注文の一覧と状態の変更（T4-11。#162。docs/to-be/spec/admin-api.md §5.6）。
// 判断と変換（期間、絞り込み、並び、切り捨て、明細の組み立て）は純粋関数に置き、時刻は引数で受け取る。
import type { ModuleContext } from '../../loader/contract';
import type { AdminOrder, ModuleOpMap } from '../../shared/admin-api';
import type { OrderStatus } from '../../shared/types';
import { readTable } from '../sheets/io';
import { ORDERS_TAB, ORDER_LINES_TAB } from '../sheets/schema';
import { LOCK_WAIT_MS, badRequest, busy, columnOf, getSheet, type OpResult } from './base';
import { writeLocked } from './locked-write';
import { headerOf, rowsOf, toNumber } from './publish-ops';

type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];

const ORDER_STATUSES: readonly OrderStatus[] = ['新規', '確認済み', '渡し済み', 'キャンセル'];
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

const statusOf = (text: string | undefined): OrderStatus =>
  ORDER_STATUSES.find((s) => s === text) ?? '新規';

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

/** 注文の一覧。期間、状態の絞り込み、新しい順の並び、100件での切り捨ての順に行う */
export function buildOrderList(input: OrderListInput): {
  orders: AdminOrder[];
  truncated: boolean;
} {
  const { fromMs, toMs } = periodOf(input.from, input.to, input.now);
  const linesByNo = new Map<string, Row[]>();
  for (const l of input.lines) {
    const no = l[lineCol('orderNo')] ?? '';
    linesByNo.set(no, [...(linesByNo.get(no) ?? []), l]);
  }
  const matched = input.orders
    .map((r) => ({ r, at: Date.parse(r[orderCol('receivedAt')] ?? '') }))
    .filter(
      ({ r, at }) =>
        Number.isFinite(at) &&
        (fromMs === null || at >= fromMs) &&
        (toMs === null || at < toMs) &&
        (input.status === null || statusOf(r[orderCol('status')]) === input.status),
    )
    .sort(
      (a, b) =>
        b.at - a.at ||
        (b.r[orderCol('orderNo')] ?? '').localeCompare(a.r[orderCol('orderNo')] ?? ''),
    );
  const orders = matched.slice(0, MAX_ORDERS).map(({ r }): AdminOrder => {
    const orderNo = r[orderCol('orderNo')] ?? '';
    const favorites = r[orderCol('favoriteNames')] ?? '';
    return {
      status: statusOf(r[orderCol('status')]),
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
  return { orders, truncated: matched.length > MAX_ORDERS };
}

/** YYYY-MM-DD の、実在する日付か */
const isDate = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

const isStatus = (v: unknown): v is OrderStatus => ORDER_STATUSES.some((s) => s === v);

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
      orders: rowsOf(ctx.spreadsheet, ORDERS_TAB),
      lines: rowsOf(ctx.spreadsheet, ORDER_LINES_TAB),
      from: a.from,
      to: a.to,
      status: a.status,
      now,
    }),
  };
}

/** 受付番号で探して、状態の列だけを書く。ロックの中で読み直す。見つからなければ BAD_REQUEST */
export function setOrderStatus(
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'setOrderStatus'>> {
  const a = (args ?? {}) as Record<string, unknown>;
  if (typeof a.orderNo !== 'string' || a.orderNo === '') return badRequest('orderNo');
  if (!isStatus(a.status)) return badRequest('status');
  const { orderNo, status } = { orderNo: a.orderNo, status: a.status };
  const result = writeLocked(LockService.getScriptLock(), LOCK_WAIT_MS, () => {
    const sheet = getSheet(ctx.spreadsheet, ORDERS_TAB);
    const table = readTable(sheet);
    const noKey = orderCol('orderNo');
    const col = columnOf(table.headers, orderCol('status'), ORDERS_TAB);
    const found = table.rows.flatMap((r, i) =>
      r[noKey] === orderNo ? [table.rowNumbers[i] as number] : [],
    );
    for (const row of found) sheet.getRange(row, col).setValue(status);
    return found.length;
  });
  if (!result.ok) return busy();
  if (result.value === 0) return badRequest('orderNo');
  return { ok: true, data: { orderNo, status } };
}
