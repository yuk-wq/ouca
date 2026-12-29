// 名寄せの操作（T4-6。#31。docs/to-be/spec/admin-api.md §5.7、設計書 §5.3）。お客さんタブの読み書きは、ダッシュボードの更新（dashboard.ts）も使う。
import type { ModuleContext } from '../../loader/contract';
import type { ModuleOpMap } from '../../shared/admin-api';
import { countPendingMerges } from '../../shared/dashboard/customers';
import type { CustomerRow } from '../../shared/types';
import {
  inputText,
  lastDataRowInValues,
  readSheetValues,
  readTable,
  tableFromValues,
} from '../sheets/io';
import { MENU_TABS, TABS } from '../sheets/schema';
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
import { locateRowByName } from './rows';
import { ensureRows } from '../publish/publish';
import { headerOf, toNumber } from './publish-ops';

type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];
type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

const TAB = MENU_TABS.customers;
const head = (field: string) => headerOf(TAB, field);
const CUSTOMER_CHECKBOX_HEADERS = (TABS.find((t) => t.name === TAB)?.columns ?? [])
  .filter((c) => c.validation.type === 'checkbox')
  .map((c) => c.header);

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

type Field = 'mergedName' | 'confirmed' | 'reason' | 'firstOrderedAt' | 'orderCount';

const cellOf = (row: CustomerRow, field: Field): unknown => {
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
 * 名寄せの行を書く。足す行は、タブの最後の行の下へ足す。ロックの中で呼ぶ。
 * オーナーの入力を書き換えない。「確認」は足す行にだけ、「集計に使う名前」と「候補の理由」は ☑ のない行と足す行にだけ書く（数え直す「最初の注文」と「注文回数」はすべての行）。
 * オーナーが入力した値なので、文字は数式にならないように書く。
 */
export function writeCustomers(
  sheet: Sheet,
  rows: readonly CustomerRow[],
  existing: { rows: readonly CustomerRow[]; rowNumbers: readonly number[] },
): void {
  const values = readSheetValues(sheet);
  const headers = tableFromValues(values).headers;
  const numbers = [...existing.rowNumbers];
  const lastRow = Math.max(
    lastDataRowInValues(values, CUSTOMER_CHECKBOX_HEADERS),
    existing.rowNumbers.reduce((m, r) => Math.max(m, r), 1),
    1,
  );
  let next = lastRow + 1;
  for (let i = existing.rowNumbers.length; i < rows.length; i++) numbers.push(next++);
  const last = numbers[numbers.length - 1];
  if (last === undefined) return;
  ensureRows(sheet, last);
  const isAdded = (i: number) => i >= existing.rows.length;
  const writes: { field: Field | 'orderName'; allowed: (i: number) => boolean }[] = [
    { field: 'orderName', allowed: isAdded },
    { field: 'confirmed', allowed: isAdded },
    { field: 'mergedName', allowed: (i) => isAdded(i) || !existing.rows[i]?.confirmed },
    { field: 'reason', allowed: (i) => isAdded(i) || !existing.rows[i]?.confirmed },
    { field: 'firstOrderedAt', allowed: () => true },
    { field: 'orderCount', allowed: () => true },
  ];
  for (const { field, allowed } of writes) {
    const col = columnOf(headers, head(field), TAB);
    // 書く行が続く範囲ごとに、1回で書く
    let i = 0;
    while (i < rows.length) {
      if (!allowed(i)) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < rows.length && allowed(j + 1) && numbers[j + 1] === (numbers[j] as number) + 1)
        j++;
      const run = rows.slice(i, j + 1);
      sheet
        .getRange(numbers[i] as number, col, run.length, 1)
        .setValues(
          run.map((r) => [field === 'orderName' ? inputText(r.orderName) : cellOf(r, field)]),
        );
      i = j + 1;
    }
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
      if (!rows.some((r) => r.orderName === orderName)) return badRequest('orderName');
      const located = locateRowByName(
        TAB,
        head('orderName'),
        rows.map((r) => r.orderName),
        rowNumbers,
        orderName,
      );
      if (located.type === 'invalid') return invalid(located.errors);
      const index = located.index;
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
