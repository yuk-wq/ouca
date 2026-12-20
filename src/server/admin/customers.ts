// 名寄せの操作（T4-6。#31。docs/to-be/spec/admin-api.md §5.7、設計書 §5.3）。お客さんタブの読み書きは、ダッシュボードの更新（dashboard.ts）も使う。
import type { ModuleContext } from '../../loader/contract';
import type { ModuleOpMap } from '../../shared/admin-api';
import { countPendingMerges } from '../../shared/dashboard/customers';
import type { CustomerRow } from '../../shared/types';
import { inputText, readTable } from '../sheets/io';
import { MENU_TABS } from '../sheets/schema';
import {
  LOCK_WAIT_MS,
  badRequest,
  busy,
  columnOf,
  getSheet,
  invalid,
  writeCells,
  type OpResult,
} from './base';
import { writeLocked } from './locked-write';
import { ensureRows } from '../publish/publish';
import { headerOf, toNumber } from './publish-ops';

type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];
type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

const TAB = MENU_TABS.customers;
const head = (field: string) => headerOf(TAB, field);

/** お客さんタブの行（注文の名前が空の行を除く）と、その行番号 */
export function readCustomers(sheet: Sheet): { rows: CustomerRow[]; rowNumbers: number[] } {
  const table = readTable(sheet);
  const rows: CustomerRow[] = [];
  const rowNumbers: number[] = [];
  table.rows.forEach((r, i) => {
    const orderName = r[head('orderName')] ?? '';
    if (orderName === '') return;
    rows.push({
      orderName,
      mergedName: r[head('mergedName')] ?? '',
      confirmed: (r[head('confirmed')] ?? '').toUpperCase() === 'TRUE',
      reason: r[head('reason')] ?? '',
      firstOrderedAt: r[head('firstOrderedAt')] ?? '',
      orderCount: toNumber(r[head('orderCount')]),
    });
    rowNumbers.push(table.rowNumbers[i] as number);
  });
  return { rows, rowNumbers };
}

const FIELDS = ['mergedName', 'confirmed', 'reason', 'firstOrderedAt', 'orderCount'] as const;

const cellOf = (row: CustomerRow, field: (typeof FIELDS)[number]): unknown => {
  switch (field) {
    case 'mergedName':
      return inputText(row.mergedName);
    case 'reason':
      return inputText(row.reason);
    case 'firstOrderedAt':
      return inputText(row.firstOrderedAt);
    case 'confirmed':
      return row.confirmed;
    case 'orderCount':
      return row.orderCount;
  }
};

/**
 * 名寄せの行を書く。行が足されるとき（rowNumbers より多い分）は、タブの最後の行の下へ足す。
 * 注文の名前の列は、新しい行にだけ書く。オーナーが入力した値なので、数式にならないように書く。ロックの中で呼ぶ。
 */
export function writeCustomers(
  sheet: Sheet,
  rows: readonly CustomerRow[],
  existingRowNumbers: readonly number[],
): void {
  const headers = readTable(sheet).headers;
  const nameCol = columnOf(headers, head('orderName'), TAB);
  const numbers = [...existingRowNumbers];
  let next = Math.max(sheet.getLastRow(), 1) + 1;
  for (let i = existingRowNumbers.length; i < rows.length; i++) numbers.push(next++);
  const last = numbers[numbers.length - 1];
  if (last === undefined) return;
  ensureRows(sheet, last);
  // 続く行は、列ごとに1回で書く
  let start = 0;
  while (start < numbers.length) {
    let end = start;
    while (end + 1 < numbers.length && numbers[end + 1] === (numbers[end] as number) + 1) end++;
    const run = rows.slice(start, end + 1);
    const first = numbers[start] as number;
    if (start + run.length > existingRowNumbers.length) {
      const from = Math.max(existingRowNumbers.length - start, 0);
      const added = run.slice(from);
      sheet
        .getRange(first + from, nameCol, added.length, 1)
        .setValues(added.map((r) => [inputText(r.orderName)]));
    }
    for (const field of FIELDS) {
      const col = columnOf(headers, head(field), TAB);
      sheet.getRange(first, col, run.length, 1).setValues(run.map((r) => [cellOf(r, field)]));
    }
    start = end + 1;
  }
}

/** 名寄せの候補の一覧。ロックを取らず、何も書かない */
export function listCustomers(ctx: ModuleContext): OpResult<Data<'listCustomers'>> {
  const sheet = ctx.spreadsheet.getSheetByName(TAB);
  const customers = sheet ? readCustomers(sheet).rows : [];
  return { ok: true, data: { customers, pendingMergeCount: countPendingMerges(customers) } };
}

/** 注文の名前で探して、集計に使う名前と確認だけを書く。ロックの中で読み直す。0行は BAD_REQUEST、2行以上は INVALID */
export function confirmCustomer(
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'confirmCustomer'>> {
  const a = (args ?? {}) as Record<string, unknown>;
  if (args === null || typeof args !== 'object') return badRequest('args');
  if (typeof a.orderName !== 'string' || a.orderName === '') return badRequest('orderName');
  if (typeof a.mergedName !== 'string') return badRequest('mergedName');
  if (typeof a.confirmed !== 'boolean') return badRequest('confirmed');
  const { orderName, mergedName, confirmed } = {
    orderName: a.orderName,
    mergedName: a.mergedName,
    confirmed: a.confirmed,
  };
  const result = writeLocked(
    LockService.getScriptLock(),
    LOCK_WAIT_MS,
    (): OpResult<Data<'confirmCustomer'>> => {
      const sheet = getSheet(ctx.spreadsheet, TAB);
      const { rows, rowNumbers } = readCustomers(sheet);
      const found = rows.flatMap((r, i) => (r.orderName === orderName ? [i] : []));
      if (found.length === 0) return badRequest('orderName');
      if (found.length > 1) {
        return invalid([
          {
            tab: TAB,
            places: found.map((i) => ({ row: rowNumbers[i] as number, rowId: null })),
            column: head('orderName'),
            message: `注文の名前「${orderName}」の行が${found.length}行あります。お客さんタブで重なった行を1つにしてから、もう一度押してください。`,
          },
        ]);
      }
      const index = found[0] as number;
      const headers = readTable(sheet).headers;
      const row = rowNumbers[index] as number;
      writeCells(sheet, row, [
        { col: columnOf(headers, head('mergedName'), TAB), value: inputText(mergedName) },
        { col: columnOf(headers, head('confirmed'), TAB), value: confirmed },
      ]);
      const customer: CustomerRow = { ...(rows[index] as CustomerRow), mergedName, confirmed };
      return { ok: true, data: { customer } };
    },
  );
  if (!result.ok) return busy();
  return result.value;
}
