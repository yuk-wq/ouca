// 名寄せの操作（T4-6。#31。docs/to-be/spec/admin-api.md §5.7、設計書 §5.3）。お客さんタブの読み書きは、ダッシュボードの更新（dashboard.ts）も使う。
import type { ModuleContext } from '../../loader/contract';
import type { CustomerChange, ModuleOpMap } from '../../shared/admin-api';
import {
  countPendingMerges,
  lastOrderedDates,
  mergeCandidates,
} from '../../shared/dashboard/customers';
import { receivedDate } from '../../shared/received-at';
import type { CustomerRow } from '../../shared/types';
import {
  inputText,
  lastDataRowInValues,
  readSheetValues,
  readTable,
  tableFromValues,
} from '../sheets/io';
import { MENU_TABS, ORDERS_TAB, TABS, orderStateOf } from '../sheets/schema';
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
import { headerOf, orderRowsOf, toNumber } from './publish-ops';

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
  const rows = sheet ? readCustomers(sheet).rows : [];
  const col = (field: string) => headerOf(ORDERS_TAB, field);
  const lastDates = lastOrderedDates(
    orderRowsOf(ctx.spreadsheet).map((r) => ({
      status: orderStateOf(r[col('status')]),
      name: r[col('name')] ?? '',
      receivedAt: r[col('receivedAt')] ?? '',
    })),
  );
  const candidates = mergeCandidates(rows);
  const customers = rows.map((row, i) => ({
    ...row,
    candidates: candidates[i] ?? [],
    firstOrderedOn: receivedDate(row.firstOrderedAt) ?? '',
    lastOrderedOn: lastDates.get(row.orderName) ?? '',
  }));
  return { ok: true, data: { customers, pendingMergeCount: countPendingMerges(rows) } };
}

/** `changes` の形を確かめる。配列でない、空、要素の形が違う、同じ注文の名前が2つなら null */
function parseChanges(args: unknown): CustomerChange[] | null {
  const raw = (args as { changes?: unknown } | null)?.changes;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const changes: CustomerChange[] = [];
  const names = new Set<string>();
  for (const item of raw as unknown[]) {
    const { orderName, mergedName, confirmed } = (item ?? {}) as Record<string, unknown>;
    if (typeof orderName !== 'string' || orderName === '' || names.has(orderName)) return null;
    if (typeof mergedName !== 'string' || typeof confirmed !== 'boolean') return null;
    names.add(orderName);
    changes.push({ orderName, mergedName, confirmed });
  }
  return changes;
}

/**
 * 注文の名前で探して、集計に使う名前と確認だけを書く。ロックの中で読み直し、全部の行が1行に決まってから書く。
 * 0行の名前があれば BAD_REQUEST、2行以上の名前があれば INVALID
 */
export function confirmCustomer(
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'confirmCustomer'>> {
  const changes = parseChanges(args);
  if (!changes) return badRequest('changes');
  const result = writeLocked(
    LockService.getScriptLock(),
    LOCK_WAIT_MS,
    (): OpResult<Data<'confirmCustomer'>> => {
      const sheet = getSheet(ctx.spreadsheet, TAB);
      const { rows, rowNumbers } = readCustomers(sheet);
      const names = rows.map((r) => r.orderName);
      if (changes.some((c) => !names.includes(c.orderName))) return badRequest('orderName');
      const located = changes.map((change) => ({
        change,
        found: locateRowByName(TAB, head('orderName'), names, rowNumbers, change.orderName),
      }));
      const errors = located.flatMap(({ found }) => (found.type === 'invalid' ? found.errors : []));
      if (errors.length > 0) return invalid(errors);
      const headers = readTable(sheet).headers;
      const mergedCol = columnOf(headers, head('mergedName'), TAB);
      const confirmedCol = columnOf(headers, head('confirmed'), TAB);
      const customers = located.flatMap(({ change, found }): CustomerRow[] => {
        if (found.type !== 'found') return [];
        const { mergedName, confirmed } = change;
        writeCells(sheet, found.row, [
          { col: mergedCol, value: inputText(mergedName) },
          { col: confirmedCol, value: confirmed },
        ]);
        return [{ ...(rows[found.index] as CustomerRow), mergedName, confirmed }];
      });
      return { ok: true, data: { customers } };
    },
  );
  if (!result.ok) return busy();
  return result.value;
}
