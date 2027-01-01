// ダッシュボードの更新と表示（T4-6。#31。docs/to-be/spec/admin-api.md §5.7、設計書 §5.2、§5.3）。
// 集計と名寄せの計算は src/shared/dashboard/ の関数。ここは行の読み書きとシートへの出力だけを持つ。時刻は引数で受け取る。
import type { ModuleContext } from '../../loader/contract';
import type { DashboardData, ModuleOpMap } from '../../shared/admin-api';
import {
  aggregateDashboard,
  countUndatedOrders,
  parseFavoriteIds,
} from '../../shared/dashboard/aggregate';
import { buildCustomerRows, countPendingMerges } from '../../shared/dashboard/customers';
import { scaleItemNames } from '../../shared/dashboard/scale-items';
import type {
  AggregationPeriod,
  ItemValue,
  OrderLineRow,
  OrderRow,
  ProductRow,
} from '../../shared/types';
import { inputText } from '../sheets/io';
import {
  DASHBOARD,
  DASHBOARD_TAB,
  MENU_TABS,
  ORDERS_TAB,
  ORDER_LINES_TAB,
  SETTING_ROWS,
  dashboardTablesFor,
  orderStateOf,
} from '../sheets/schema';
import { ensureRows } from '../publish/publish';
import { formatPublishedAt } from '../publish/version';
import { LOCK_WAIT_MS, busy, getSheet, parseRevision, type OpResult } from './base';
import { readCustomers, writeCustomers } from './customers';
import { writeLocked } from './locked-write';
import { headerOf, isChecked, orderRowsOf, rowsOf, toNumber } from './publish-ops';

type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];
type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

/** 複数の値を1つのセルに入れるときの区切り（設計書 §2.0） */
const CELL_SEPARATOR = '\n';
const PERIODS: readonly AggregationPeriod[] = ['全期間', '直近4週', '直近12週', '直近52週'];

const orderCol = (field: string) => headerOf(ORDERS_TAB, field);
const lineCol = (field: string) => headerOf(ORDER_LINES_TAB, field);

/** A列に書く更新の日時。オーナーがシートで読みやすい `YYYY/MM/DD HH:mm`（日本時間） */
const updatedAtText = (now: Date): string => {
  const iso = formatPublishedAt(now);
  return `${iso.slice(0, 10).replace(/-/g, '/')} ${iso.slice(11, 16)}`;
};

/** A列の日時を IsoDateTime（日本時間。秒は 00）に読み戻す。読めなければ null */
function parseUpdatedAt(text: string): string | null {
  const m = /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2})$/.exec(text.trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00` : null;
}

const jstToday = (now: Date): string => formatPublishedAt(now).slice(0, 10);

function parseValues(text: string | undefined): Record<string, ItemValue> {
  try {
    const value: unknown = JSON.parse(text ?? '');
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
    const out: Record<string, ItemValue> = {};
    for (const [k, v] of Object.entries(value)) {
      if (
        typeof v === 'number' ||
        typeof v === 'boolean' ||
        v === null ||
        (Array.isArray(v) && v.every((x) => typeof x === 'string'))
      ) {
        out[k] = v as ItemValue;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function readOrders(spreadsheet: Spreadsheet): OrderRow[] {
  return orderRowsOf(spreadsheet).map((r) => ({
    status: orderStateOf(r[orderCol('status')]),
    paymentConfirmed: isChecked(r[orderCol('paymentConfirmed')]),
    orderNo: r[orderCol('orderNo')] ?? '',
    receivedAt: r[orderCol('receivedAt')] ?? '',
    name: r[orderCol('name')] ?? '',
    delivery: r[orderCol('delivery')] ?? '',
    subtotal: toNumber(r[orderCol('subtotal')]),
    shipping: toNumber(r[orderCol('shipping')]),
    total: toNumber(r[orderCol('total')]),
    grams: toNumber(r[orderCol('grams')]),
    summary: r[orderCol('summary')] ?? '',
    // 明細とお気に入り（豆名）の列は表示用で、集計に使わない
    favoriteNames: [],
    favoriteIds: parseFavoriteIds(r[orderCol('favoriteIds')] ?? ''),
    note: r[orderCol('note')] ?? '',
    requestId: r[orderCol('requestId')] ?? '',
    deviceId: r[orderCol('deviceId')] ?? '',
  }));
}

function readLines(spreadsheet: Spreadsheet): OrderLineRow[] {
  return rowsOf(spreadsheet, ORDER_LINES_TAB).map((r) => ({
    orderNo: r[lineCol('orderNo')] ?? '',
    receivedAt: r[lineCol('receivedAt')] ?? '',
    name: r[lineCol('name')] ?? '',
    productId: r[lineCol('productId')] ?? '',
    productName: r[lineCol('productName')] ?? '',
    grams: toNumber(r[lineCol('grams')]),
    price100g: toNumber(r[lineCol('price100g')]),
    lineTotal: toNumber(r[lineCol('lineTotal')]),
    values: parseValues(r[lineCol('values')]),
    category: r[lineCol('category')] ?? '',
    choices: {},
    choicesFee: toNumber(r[lineCol('choicesFee')]),
  }));
}

function readProducts(spreadsheet: Spreadsheet): ProductRow[] {
  const col = (field: string) => headerOf(MENU_TABS.products, field);
  // 名前が空の豆は、明細の豆名を使う（空の名前の行を集計の表に出さない）
  return rowsOf(spreadsheet, MENU_TABS.products)
    .filter((r) => (r[col('name')] ?? '') !== '')
    .map((r) => ({ id: r[col('id')] ?? '', name: r[col('name')] ?? '' }) as ProductRow);
}

/** 項目タブの、段階評価の項目の行（項目タブの順） */
function currentScaleItems(spreadsheet: Spreadsheet) {
  const col = (field: string) => headerOf(MENU_TABS.items, field);
  return rowsOf(spreadsheet, MENU_TABS.items)
    .filter((r) => r[col('kind')] === '段階評価' && (r[col('name')] ?? '') !== '')
    .map((r) => ({
      name: r[col('name')] as string,
      levels: Number(r[col('levels')]),
      endLow: r[col('endLow')] ?? '',
      endHigh: r[col('endHigh')] ?? '',
    }));
}

/** `names` のうち、今の項目にあり、段階の数が3から10の項目の情報。同じ名前の行は上の行を使う */
function scaleDetails(
  items: ReturnType<typeof currentScaleItems>,
  names: readonly string[],
): DashboardData['scaleItemDetails'] {
  return Object.fromEntries(
    names.flatMap((name) => {
      const item = items.find((i) => i.name === name);
      if (!item || !Number.isInteger(item.levels) || item.levels < 3 || item.levels > 10) return [];
      const { levels, endLow, endHigh } = item;
      return [[name, { levels, endLow, endHigh }]];
    }),
  );
}

const periodOf = (text: string | undefined): AggregationPeriod | undefined =>
  PERIODS.find((p) => p === text);

/** 設定タブの今の「集計の期間」と、その更新番号 */
function readPeriodSetting(spreadsheet: Spreadsheet): DashboardData['periodSetting'] {
  const col = (field: string) => headerOf(MENU_TABS.settings, field);
  const def = SETTING_ROWS.find((s) => s.field === 'aggregationPeriod');
  const row = rowsOf(spreadsheet, MENU_TABS.settings).find((r) => r[col('name')] === def?.name);
  return {
    value: periodOf(row?.[col('value')]) ?? '',
    revision: parseRevision(row?.[col('revision')]),
  };
}

const lines = (cell: string): string[] => cell.split(CELL_SEPARATOR).filter((s) => s !== '');

/** ダッシュボードタブに書いてある表を読む（計算しない） */
export function getDashboard(ctx: ModuleContext): OpResult<Data<'getDashboard'>> {
  const spreadsheet = ctx.spreadsheet;
  const sheet = spreadsheet.getSheetByName(DASHBOARD_TAB);
  const customers = spreadsheet.getSheetByName(MENU_TABS.customers);
  const pendingMergeCount = customers ? countPendingMerges(readCustomers(customers).rows) : 0;
  const periodSetting = readPeriodSetting(spreadsheet);
  const lastRow = sheet ? sheet.getLastRow() : 0;
  const lastCol = sheet ? sheet.getLastColumn() : 0;
  if (!sheet || lastRow < 1 || lastCol < 1) {
    return {
      ok: true,
      data: {
        updatedAt: null,
        byProduct: [],
        byWeek: [],
        byPerson: [],
        scaleItems: [],
        scaleItemDetails: {},
        pendingMergeCount,
        period: null,
        undatedOrderCount: null,
        periodSetting,
      },
    };
  }
  const grid = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const cell = (row: number, col: number): string => grid[row - 1]?.[col - 1] ?? '';
  const [beans, weeks, people] = dashboardTablesFor([]);
  const peopleFixed = DASHBOARD.tables.find((t) => t.key === 'people')?.headers.length ?? 0;
  const suffix = DASHBOARD.itemHeaderSuffix.scale;
  const scaleItems: string[] = [];
  for (let c = (people?.firstColumn ?? 1) + peopleFixed; cell(DASHBOARD.headerRow, c) !== ''; c++) {
    const header = cell(DASHBOARD.headerRow, c);
    scaleItems.push(header.endsWith(suffix) ? header.slice(0, -suffix.length) : header);
  }
  const rowsOfTable = (first: number | undefined): number[] => {
    const out: number[] = [];
    if (first === undefined) return out;
    for (let r = DASHBOARD.headerRow + 1; r <= lastRow && cell(r, first) !== ''; r++) out.push(r);
    return out;
  };
  const num = (r: number, c: number) => toNumber(cell(r, c));
  const at = (a1: string) => cell(rowNumber(a1), columnNumber(a1));
  const updated = at(DASHBOARD.updatedAt.valueCell);
  const undated = at(DASHBOARD.undatedCount.valueCell);
  return {
    ok: true,
    data: {
      updatedAt: parseUpdatedAt(updated),
      byProduct: rowsOfTable(beans?.firstColumn).map((r) => {
        const c = beans!.firstColumn;
        return {
          productName: cell(r, c),
          grams: num(r, c + 1),
          buyers: num(r, c + 2),
          repeatBuyers: num(r, c + 3),
          hearts: num(r, c + 4),
        };
      }),
      byWeek: rowsOfTable(weeks?.firstColumn).map((r) => {
        const c = weeks!.firstColumn;
        return {
          weekStartedOn: cell(r, c),
          orderCount: num(r, c + 1),
          total: num(r, c + 2),
          grams: num(r, c + 3),
        };
      }),
      byPerson: rowsOfTable(people?.firstColumn).map((r) => {
        const c = people!.firstColumn;
        const scaleAverages: Record<string, number> = {};
        scaleItems.forEach((item, i) => {
          const text = cell(r, c + peopleFixed + i);
          if (text !== '') scaleAverages[item] = num(r, c + peopleFixed + i);
        });
        return {
          name: cell(r, c),
          orderCount: num(r, c + 1),
          lastOrderedOn: cell(r, c + 2),
          grams: num(r, c + 3),
          topProducts: lines(cell(r, c + 4)),
          favorites: lines(cell(r, c + 5)),
          scaleAverages,
        };
      }),
      scaleItems,
      scaleItemDetails: scaleDetails(currentScaleItems(spreadsheet), scaleItems),
      pendingMergeCount,
      period: periodOf(at(DASHBOARD.period.valueCell)) ?? null,
      undatedOrderCount: undated === '' ? null : toNumber(undated),
      periodSetting,
    },
  };
}

const rowNumber = (a1: string): number => Number(/\d+$/.exec(a1)?.[0]);

/** 表のほかに書く、A列の一番下の行 */
const LAST_LABEL_ROW = Math.max(
  ...[DASHBOARD.pendingCount, DASHBOARD.updatedAt, DASHBOARD.period, DASHBOARD.undatedCount].map(
    (c) => rowNumber(c.valueCell),
  ),
);

const columnNumber = (a1: string): number =>
  [...(/^[A-Z]+/.exec(a1)?.[0] ?? '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

/** 表の1ブロックを書く（見出しの行と、見出しの下の行） */
function writeTable(
  sheet: Sheet,
  firstColumn: number,
  headers: readonly string[],
  rows: readonly (string | number)[][],
): void {
  const text = (v: string | number) => (typeof v === 'string' ? inputText(v) : v);
  sheet
    .getRange(DASHBOARD.headerRow, firstColumn, 1, headers.length)
    .setValues([headers.map((h) => inputText(h))]);
  if (rows.length > 0) {
    sheet
      .getRange(DASHBOARD.headerRow + 1, firstColumn, rows.length, headers.length)
      .setValues(rows.map((r) => r.map(text)));
  }
}

/** 「ダッシュボードを更新」。ロックの中で読み直し、お客さんタブに名前を足してから、表を書き直す。グラフは作り直さない */
export function refreshDashboard(
  ctx: ModuleContext,
  now: Date = new Date(),
): OpResult<Data<'refreshDashboard'>> {
  const spreadsheet = ctx.spreadsheet;
  const result = writeLocked(LockService.getScriptLock(), LOCK_WAIT_MS, () => {
    const orders = readOrders(spreadsheet);
    const orderLines = readLines(spreadsheet);
    const customerSheet = getSheet(spreadsheet, MENU_TABS.customers);
    const existing = readCustomers(customerSheet);
    const customers = buildCustomerRows(existing.rows, orders);
    writeCustomers(customerSheet, customers, existing);

    const periodSetting = readPeriodSetting(spreadsheet);
    const period = periodSetting.value || '全期間';
    const undatedOrderCount = countUndatedOrders(orders);
    const tables = aggregateDashboard({
      orders,
      lines: orderLines,
      customers,
      products: readProducts(spreadsheet),
      period,
      today: jstToday(now),
    });
    const scaleRows = currentScaleItems(spreadsheet);
    const names = scaleItemNames(
      scaleRows.map((i) => i.name),
      tables.byPerson,
    );
    const [beans, weeks, people] = dashboardTablesFor(names);
    const sheet = getSheet(spreadsheet, DASHBOARD_TAB);
    const pending = countPendingMerges(customers);
    const updatedAt = parseUpdatedAt(updatedAtText(now)) as string;

    const lastColumn = (people?.firstColumn ?? 1) + (people?.headers.length ?? 0) - 1;
    const maxRows = Math.max(tables.byProduct.length, tables.byWeek.length, tables.byPerson.length);
    ensureRows(sheet, Math.max(maxRows + DASHBOARD.headerRow, LAST_LABEL_ROW));
    if (lastColumn > sheet.getMaxColumns()) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), lastColumn - sheet.getMaxColumns());
    }
    // 前回の内容をすべて消してから、今の内容を書く
    sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).clearContent();

    const label = (a1: string, text: string) => sheet.getRange(a1).setValue(inputText(text));
    label(DASHBOARD.pendingCount.labelCell, DASHBOARD.pendingCount.label);
    sheet.getRange(DASHBOARD.pendingCount.valueCell).setValue(pending);
    label(DASHBOARD.updatedAt.labelCell, DASHBOARD.updatedAt.label);
    label(DASHBOARD.updatedAt.valueCell, updatedAtText(now));
    label(DASHBOARD.period.labelCell, DASHBOARD.period.label);
    label(DASHBOARD.period.valueCell, period);
    label(DASHBOARD.undatedCount.labelCell, DASHBOARD.undatedCount.label);
    sheet.getRange(DASHBOARD.undatedCount.valueCell).setValue(undatedOrderCount);
    if (beans)
      writeTable(
        sheet,
        beans.firstColumn,
        beans.headers,
        tables.byProduct.map((p) => [p.productName, p.grams, p.buyers, p.repeatBuyers, p.hearts]),
      );
    if (weeks)
      writeTable(
        sheet,
        weeks.firstColumn,
        weeks.headers,
        tables.byWeek.map((w) => [w.weekStartedOn, w.orderCount, w.total, w.grams]),
      );
    if (people)
      writeTable(
        sheet,
        people.firstColumn,
        people.headers,
        tables.byPerson.map((p) => [
          p.name,
          p.orderCount,
          p.lastOrderedOn,
          p.grams,
          p.topProducts.join(CELL_SEPARATOR),
          p.favorites.join(CELL_SEPARATOR),
          ...names.map((n) => p.scaleAverages[n] ?? ''),
        ]),
      );
    const data: DashboardData = {
      updatedAt,
      ...tables,
      scaleItems: names,
      scaleItemDetails: scaleDetails(scaleRows, names),
      pendingMergeCount: pending,
      period,
      undatedOrderCount,
      periodSetting,
    };
    return data;
  });
  if (!result.ok) return busy();
  return { ok: true, data: result.value };
}
