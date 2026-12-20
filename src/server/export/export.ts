// 調査用の書き出し（T4-6。#31。設計書 §2.14「調査用に書き出す」）。メニュー OUCA の menu(ctx, 'export') が呼ぶ。
// 新しいスプレッドシートを作り、`_コード` のほかの全部のタブを写して、タブごとにすぐ個人情報を伏せる。元のシートは変えない。
import type { ModuleContext } from '../../loader/contract';
import { inputText, readTable } from '../sheets/io';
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
  dashboardTablesFor,
  findHeaderIndex,
} from '../sheets/schema';
import { headerOf } from '../admin/publish-ops';
import { MASKED_TEXT, buildAliases, replaceNamesInReason } from './anonymize';
import { EXPORT_TEXTS } from './texts';

type Sheet = GoogleAppsScript.Spreadsheet.Sheet;
type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Aliases = ReadonlyMap<string, string>;

const NOTIFY_EMAIL = SETTING_ROWS.find((s) => s.field === 'notifyEmail')?.name ?? '';

const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** 見出しの行から探した列の、見出しの下の値（表示の文字）。列かタブがなければ空 */
function columnValues(sheet: Sheet | null, header: string): string[] {
  if (!sheet) return [];
  const table = readTable(sheet);
  return table.rows.map((r) => r[header] ?? '');
}

/** ダッシュボードの人ごとの表の名前の列（行の番号と値）。表がなければ空 */
function dashboardNameColumn(sheet: Sheet): { col: number; values: string[] } | null {
  const people = dashboardTablesFor([]).find((t) => t.key === 'people');
  const lastRow = sheet.getLastRow();
  if (!people || lastRow < DASHBOARD.headerRow + 1) return null;
  const values = sheet
    .getRange(DASHBOARD.headerRow + 1, people.firstColumn, lastRow - DASHBOARD.headerRow, 1)
    .getDisplayValues()
    .map((r) => r[0] ?? '');
  return { col: people.firstColumn, values };
}

/** 元のシートにある名前と端末ID（最初に出た順）から、別名の割り当てを作る */
function collectAliases(spreadsheet: Spreadsheet): { names: Aliases; devices: Aliases } {
  const sheetOf = (name: string) => spreadsheet.getSheetByName(name);
  const customers = sheetOf(MENU_TABS.customers);
  const dashboard = sheetOf(DASHBOARD_TAB);
  const dashboardNames = dashboard ? (dashboardNameColumn(dashboard)?.values ?? []) : [];
  const names = [
    ...columnValues(sheetOf(ORDERS_TAB), headerOf(ORDERS_TAB, 'name')),
    ...columnValues(sheetOf(ORDER_LINES_TAB), headerOf(ORDER_LINES_TAB, 'name')),
    ...columnValues(customers, headerOf(MENU_TABS.customers, 'orderName')),
    ...columnValues(customers, headerOf(MENU_TABS.customers, 'mergedName')),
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

/** 列の見出しの下のすべての値を、fn で置き換えて書く。列がないか、行がなければ何もしない */
function rewriteColumn(sheet: Sheet, header: string, fn: (value: string) => string): void {
  const table = readTable(sheet);
  const index = findHeaderIndex(table.headers, header);
  if (index < 0 || table.rows.length === 0) return;
  const values = table.rows.map((r) => [inputText(fn(r[table.headers[index] as string] ?? ''))]);
  sheet.getRange(2, index + 1, values.length, 1).setValues(values);
}

const ifFilled = (value: string): string => (value === '' ? '' : MASKED_TEXT);
const aliasOf =
  (aliases: Aliases) =>
  (value: string): string =>
    value === '' ? '' : (aliases.get(value) ?? MASKED_TEXT);

/** `_公開データ` の公開中のサーバー用の設定（JSON）の通知先メールを伏せる。JSON として読めない中身は、空でなければ全部を伏せる */
function maskServerSettings(sheet: Sheet): void {
  const cell = sheet.getRange(PUBLISHED_DATA_CELLS.serverSettings);
  const text = String(cell.getDisplayValue());
  if (text === '') return;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const settings = value as Record<string, unknown>;
      if (typeof settings.notifyEmail === 'string') {
        settings.notifyEmail = ifFilled(settings.notifyEmail);
      }
      cell.setValue(inputText(JSON.stringify(settings)));
      return;
    }
  } catch {
    // 下で全部を伏せる
  }
  cell.setValue(inputText(MASKED_TEXT));
}

/** 写したタブ（sheet）の個人情報を、元のタブの名前（tab）に合わせて伏せる */
function maskTab(sheet: Sheet, tab: string, names: Aliases, devices: Aliases): void {
  if (tab === ORDERS_TAB) {
    rewriteColumn(sheet, headerOf(ORDERS_TAB, 'name'), aliasOf(names));
    rewriteColumn(sheet, headerOf(ORDERS_TAB, 'deviceId'), aliasOf(devices));
    rewriteColumn(sheet, headerOf(ORDERS_TAB, 'note'), ifFilled);
  } else if (tab === ORDER_LINES_TAB) {
    rewriteColumn(sheet, headerOf(ORDER_LINES_TAB, 'name'), aliasOf(names));
  } else if (tab === MENU_TABS.customers) {
    const col = (field: string) => headerOf(MENU_TABS.customers, field);
    rewriteColumn(sheet, col('orderName'), aliasOf(names));
    rewriteColumn(sheet, col('mergedName'), aliasOf(names));
    rewriteColumn(sheet, col('reason'), (reason) => replaceNamesInReason(reason, names));
  } else if (tab === DASHBOARD_TAB) {
    const column = dashboardNameColumn(sheet);
    if (column) {
      sheet
        .getRange(DASHBOARD.headerRow + 1, column.col, column.values.length, 1)
        .setValues(column.values.map((v) => [inputText(aliasOf(names)(v))]));
    }
  } else if (tab === MENU_TABS.settings) {
    const nameHeader = headerOf(MENU_TABS.settings, 'name');
    const valueHeader = headerOf(MENU_TABS.settings, 'value');
    const table = readTable(sheet);
    const valueCol = findHeaderIndex(table.headers, valueHeader);
    table.rows.forEach((r, i) => {
      if (r[nameHeader] === NOTIFY_EMAIL && valueCol >= 0) {
        sheet
          .getRange(table.rowNumbers[i] as number, valueCol + 1)
          .setValue(inputText(ifFilled(r[valueHeader] ?? '')));
      }
    });
  } else if (tab === PUBLISHED_DATA_TAB) {
    maskServerSettings(sheet);
  }
}

/** 調査用に書き出す。例外で知らせ、途中で失敗したときの名前は「作成中」のまま残る */
export function exportForInvestigation(ctx: ModuleContext, now: Date = new Date()): void {
  const source = ctx.spreadsheet;
  const { names, devices } = collectAliases(source);
  const created = SpreadsheetApp.create(EXPORT_TEXTS.working);
  const initial = created.getSheets()[0];
  const copies: { sheet: Sheet; name: string }[] = [];
  for (const sheet of source.getSheets()) {
    const name = sheet.getName();
    if (name === CODE_TAB) continue;
    const copy = sheet.copyTo(created);
    copies.push({ sheet: copy, name });
    maskTab(copy, name, names, devices);
  }
  // 作ったときの最初の空のタブを消してから、タブの名前を元に戻す（名前が重ならないように）
  if (initial) created.deleteSheet(initial);
  for (const { sheet, name } of copies) sheet.setName(name);
  created.rename(EXPORT_TEXTS.done(now));

  const url = escapeHtml(created.getUrl());
  const html =
    `<p>${escapeHtml(EXPORT_TEXTS.intro)}</p>` +
    `<p><a href="${url}" target="_blank" rel="noopener">${escapeHtml(EXPORT_TEXTS.link)}</a></p>` +
    `<p>${escapeHtml(EXPORT_TEXTS.next)}</p>`;
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput(html),
    EXPORT_TEXTS.dialogTitle,
  );
}
