// 調査用の書き出し（T4-6。#31。設計書 §2.14「調査用に書き出す」）。メニュー OUCA の menu(ctx, 'export') が呼ぶ。
// 個人情報を持つタブは、元のタブを写さず、伏せた後の値だけを新しいタブに書く（伏せる前の値がコピーに一度も入らない）。ほかのタブは copyTo で写す。元のシートは変えない。
import type { ModuleContext } from '../../loader/contract';
import { readTable, inputText } from '../sheets/io';
import {
  CODE_TAB,
  DASHBOARD,
  DASHBOARD_TAB,
  MENU_TABS,
  ORDERS_TAB,
  ORDER_LINES_TAB,
  PUBLISHED_DATA_CELLS,
  PUBLISHED_DATA_TAB,
  SETTING_ROWS,
  TABS,
  dashboardTablesFor,
  findHeaderIndex,
  normalizeHeader,
  type ColumnDef,
} from '../sheets/schema';
import { ensureRows } from '../publish/publish';
import { headerOf, toNumber } from '../admin/publish-ops';
import { MASKED_TEXT, buildAliases, replaceNamesInReason } from './anonymize';
import { EXPORT_TEXTS } from './texts';

type Sheet = GoogleAppsScript.Spreadsheet.Sheet;
type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Aliases = ReadonlyMap<string, string>;
type Grid = unknown[][];

const TEXT_FORMAT = '@';
const NOTIFY_EMAIL = SETTING_ROWS.find((s) => s.field === 'notifyEmail')?.name ?? '';
const CUSTOMERS = MENU_TABS.customers;
const SETTINGS = MENU_TABS.settings;

/** 個人情報の列の見出しが元のタブにあるかを、作る前に確認する列（タブ、欄名） */
const PERSONAL_COLUMNS: readonly (readonly [string, string])[] = [
  [ORDERS_TAB, 'name'],
  [ORDERS_TAB, 'deviceId'],
  [ORDERS_TAB, 'note'],
  [ORDER_LINES_TAB, 'name'],
  [CUSTOMERS, 'orderName'],
  [CUSTOMERS, 'mergedName'],
  [CUSTOMERS, 'reason'],
  [SETTINGS, 'name'],
  [SETTINGS, 'value'],
];
/** 定義にある列だけを、伏せて書くタブ */
const DEFINED_COLUMN_TABS: readonly string[] = [ORDERS_TAB, ORDER_LINES_TAB, CUSTOMERS, SETTINGS];

const DEFINED_TABS: ReadonlySet<string> = new Set(TABS.map((t) => t.name));

const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const columnsOf = (tab: string): ColumnDef[] => TABS.find((t) => t.name === tab)?.columns ?? [];

/** 元のタブにある個人情報の列の見出しがすべて見つかるか。見つからない最初の列の知らせの文を返す（すべて見つかれば null）。タブがなければ、書き出す値がないので確認しない */
function missingHeader(spreadsheet: Spreadsheet): string | null {
  for (const [tab, field] of PERSONAL_COLUMNS) {
    const sheet = spreadsheet.getSheetByName(tab);
    if (!sheet) continue;
    const header = headerOf(tab, field);
    const first = sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];
    if (findHeaderIndex(first, header) < 0) return EXPORT_TEXTS.missingHeader(tab, header);
  }
  return null;
}

/** 見出しの下の値（表示の文字）。列かタブがなければ空 */
function columnValues(sheet: Sheet | null, header: string): string[] {
  return sheet ? readTable(sheet).rows.map((r) => r[normalizeHeader(header)] ?? '') : [];
}

/** ダッシュボードの使われている範囲の表示の文字 */
function usedGrid(sheet: Sheet): string[][] {
  const rows = sheet.getLastRow();
  const cols = sheet.getLastColumn();
  return rows < 1 || cols < 1 ? [] : sheet.getRange(1, 1, rows, cols).getDisplayValues();
}

/** ダッシュボードの人ごとの表の名前の列（1始まり） */
const dashboardNameColumn = (): number =>
  dashboardTablesFor([]).find((t) => t.key === 'people')?.firstColumn ?? 1;

/** 元のシートにある名前と端末ID（最初に出た順）から、別名の割り当てを作る */
function collectAliases(spreadsheet: Spreadsheet): { names: Aliases; devices: Aliases } {
  const sheetOf = (name: string) => spreadsheet.getSheetByName(name);
  const customers = sheetOf(CUSTOMERS);
  const dashboard = sheetOf(DASHBOARD_TAB);
  const col = dashboardNameColumn();
  const dashboardNames = dashboard
    ? usedGrid(dashboard)
        .slice(DASHBOARD.headerRow)
        .map((r) => r[col - 1] ?? '')
    : [];
  const names = [
    ...columnValues(sheetOf(ORDERS_TAB), headerOf(ORDERS_TAB, 'name')),
    ...columnValues(sheetOf(ORDER_LINES_TAB), headerOf(ORDER_LINES_TAB, 'name')),
    ...columnValues(customers, headerOf(CUSTOMERS, 'orderName')),
    ...columnValues(customers, headerOf(CUSTOMERS, 'mergedName')),
    ...dashboardNames,
  ];
  return {
    names: buildAliases(names, EXPORT_TEXTS.aliasPrefix.name),
    devices: buildAliases(
      columnValues(sheetOf(ORDERS_TAB), headerOf(ORDERS_TAB, 'deviceId')),
      EXPORT_TEXTS.aliasPrefix.device,
    ),
  };
}

const ifFilled = (value: string): string => (value === '' ? '' : MASKED_TEXT);
const aliasOf =
  (aliases: Aliases) =>
  (value: string): string =>
    value === '' ? '' : (aliases.get(value) ?? MASKED_TEXT);

/** 数式にも日付にもならない書き込みの値。数の列は数、確認の列は真偽、ほかは文字 */
function writable(text: string, valueType: ColumnDef['valueType'] | 'auto'): unknown {
  const isNumber = /^-?[\d,]+(\.\d+)?$/.test(text);
  if (valueType === 'boolean') return text.toUpperCase() === 'TRUE';
  if (valueType === 'integer' || valueType === 'auto') {
    if (text === '') return '';
    if (isNumber) return toNumber(text);
  }
  return inputText(text);
}

/** 定義にある列だけの表。伏せた後の値にする。オーナーが足した列は入れない */
function definedColumnsGrid(sheet: Sheet, tab: string, names: Aliases, devices: Aliases): Grid {
  const columns = columnsOf(tab);
  const table = readTable(sheet);
  const mask = (field: string, text: string, row: Record<string, string>): string => {
    if (tab === ORDERS_TAB) {
      if (field === 'name') return aliasOf(names)(text);
      if (field === 'deviceId') return aliasOf(devices)(text);
      if (field === 'note') return ifFilled(text);
    } else if (tab === ORDER_LINES_TAB) {
      if (field === 'name') return aliasOf(names)(text);
    } else if (tab === CUSTOMERS) {
      if (field === 'orderName' || field === 'mergedName') return aliasOf(names)(text);
      if (field === 'reason') return replaceNamesInReason(text, names);
    } else if (tab === SETTINGS) {
      if (field === 'value' && row[normalizeHeader(headerOf(SETTINGS, 'name'))] === NOTIFY_EMAIL) {
        return ifFilled(text);
      }
    }
    return text;
  };
  const rows = table.rows
    .map((r) => columns.map((c) => r[normalizeHeader(c.header)] ?? ''))
    .map((texts, i) => ({ texts, source: table.rows[i] as Record<string, string> }))
    .filter(({ texts }) => texts.some((t) => t !== ''));
  return [
    columns.map((c) => c.header),
    ...rows.map(({ texts, source }) =>
      columns.map((c, i) => writable(mask(c.field, texts[i] as string, source), c.valueType)),
    ),
  ];
}

/** ダッシュボードの表。人ごとの表の名前を別名にする */
function dashboardGrid(sheet: Sheet, names: Aliases): Grid {
  const col = dashboardNameColumn();
  return usedGrid(sheet).map((row, r) =>
    row.map((text, c) => {
      const masked = r >= DASHBOARD.headerRow && c === col - 1 ? aliasOf(names)(text) : text;
      return writable(masked, 'auto');
    }),
  );
}

/** `_公開データ` の公開中のサーバー用の設定（JSON）の通知先メールを伏せる。JSON として読めない中身は、空でなければ全部を伏せる */
function maskServerSettings(text: string): string {
  if (text === '') return '';
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const settings = value as Record<string, unknown>;
      if (typeof settings.notifyEmail === 'string') {
        settings.notifyEmail = ifFilled(settings.notifyEmail);
      }
      return JSON.stringify(settings);
    }
  } catch {
    // 下で全部を伏せる
  }
  return MASKED_TEXT;
}

function publishedDataGrid(sheet: Sheet): Grid {
  const cell = PUBLISHED_DATA_CELLS.serverSettings;
  const row = Number(/\d+$/.exec(cell)?.[0]);
  const col = [...(/^[A-Z]+/.exec(cell)?.[0] ?? '')].reduce(
    (n, ch) => n * 26 + ch.charCodeAt(0) - 64,
    0,
  );
  return usedGrid(sheet).map((r, i) =>
    r.map((text, j) => (i === row - 1 && j === col - 1 ? maskServerSettings(text) : text)),
  );
}

/** 作ったスプレッドシートの最後に新しいタブを足して、表を書く */
function addTab(created: Spreadsheet, name: string, grid: Grid, asText = false): void {
  const sheet = created.insertSheet(name, created.getSheets().length);
  const rows = grid.length;
  const cols = Math.max(0, ...grid.map((r) => r.length));
  if (rows === 0 || cols === 0) return;
  ensureRows(sheet, rows);
  if (cols > sheet.getMaxColumns()) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), cols - sheet.getMaxColumns());
  }
  const range = sheet.getRange(1, 1, rows, cols);
  // 公開と同じく、書式を文字にしてから生の値を書く
  if (asText) range.setNumberFormat(TEXT_FORMAT);
  range.setValues(grid.map((r) => [...r, ...Array(cols - r.length).fill('')]));
}

/** 個人情報を持つタブなら、伏せた後の値の表を返す。ほかのタブは null（元のタブを写す） */
function maskedGrid(sheet: Sheet, tab: string, names: Aliases, devices: Aliases): Grid | null {
  if (DEFINED_COLUMN_TABS.includes(tab)) return definedColumnsGrid(sheet, tab, names, devices);
  if (tab === DASHBOARD_TAB) return dashboardGrid(sheet, names);
  if (tab === PUBLISHED_DATA_TAB) return publishedDataGrid(sheet);
  return null;
}

/** 調査用に書き出す。例外で知らせ、途中で失敗したときの名前は「作成中」のまま残る（伏せる前の値は入っていない） */
export function exportForInvestigation(ctx: ModuleContext, now: Date = new Date()): void {
  const source = ctx.spreadsheet;
  const missing = missingHeader(source);
  if (missing !== null) {
    SpreadsheetApp.getUi().alert(missing);
    return;
  }
  const { names, devices } = collectAliases(source);
  const created = SpreadsheetApp.create(EXPORT_TEXTS.working);
  const initial = created.getSheets()[0];
  const copies: { sheet: Sheet; name: string }[] = [];
  for (const sheet of source.getSheets()) {
    const name = sheet.getName();
    // 定義にあるタブだけを入れる。オーナーが足したタブは、伏せる列が分からないので入れない
    if (name === CODE_TAB || !DEFINED_TABS.has(name)) continue;
    const grid = maskedGrid(sheet, name, names, devices);
    if (grid) addTab(created, name, grid, name === PUBLISHED_DATA_TAB);
    else copies.push({ sheet: sheet.copyTo(created), name });
  }
  // 作ったときの最初の空のタブを消してから、写したタブの名前を元に戻す（名前が重ならないように）
  if (initial) created.deleteSheet(initial);
  for (const { sheet, name } of copies) sheet.setName(name);
  created.rename(EXPORT_TEXTS.done(now));

  const url = escapeHtml(created.getUrl());
  const html =
    `<p>${escapeHtml(EXPORT_TEXTS.intro)}</p>` +
    `<p><a href="${url}" target="_blank" rel="noopener">${escapeHtml(EXPORT_TEXTS.link)}</a></p>` +
    `<p>${escapeHtml(EXPORT_TEXTS.next)}${escapeHtml(EXPORT_TEXTS.notMasked)}</p>`;
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput(html),
    EXPORT_TEXTS.dialogTitle,
  );
}
