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
  type PersonalMark,
  type TabDef,
} from '../sheets/schema';
import { ensureRows } from '../publish/publish';
import { toNumber } from '../admin/publish-ops';
import { MASKED_TEXT, buildAliases, replaceNamesInReason } from './anonymize';
import { EXPORT_TEXTS } from './texts';

type Sheet = GoogleAppsScript.Spreadsheet.Sheet;
type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Aliases = ReadonlyMap<string, string>;
type AllAliases = { names: Aliases; devices: Aliases };
type Grid = unknown[][];

const TEXT_FORMAT = '@';

/** 別名の番号を振る順と、見出しを確認する順で、先に見るタブ。ほかのタブは定義の順で後に続く。伏せる列は、ここでは決めない */
const FIRST_TABS: readonly string[] = [ORDERS_TAB, ORDER_LINES_TAB, MENU_TABS.customers];

const escapeHtml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const tabOrder = (tab: TabDef): number => {
  const i = FIRST_TABS.indexOf(tab.name);
  return i < 0 ? FIRST_TABS.length : i;
};

/** 個人情報を持つタブ（FIRST_TABS の順、残りは定義の順） */
const personalTabs = (): TabDef[] =>
  TABS.filter((t) => t.personal).sort((a, b) => tabOrder(a) - tabOrder(b));

/** 元のタブにある個人情報の列の見出しがすべて見つかるか。見つからない最初の列の知らせの文を返す（すべて見つかれば null）。タブがなければ、書き出す値がないので確認しない */
function missingHeader(spreadsheet: Spreadsheet): string | null {
  for (const tab of personalTabs()) {
    const sheet = spreadsheet.getSheetByName(tab.name);
    // 固定の列がないタブ（ダッシュボード、_公開データ）は、見出しで列を探さない
    if (!sheet || tab.columns.length === 0) continue;
    // 設定の値を伏せるかは行の設定名で決まるので、設定名の列の見出しも確認する
    const byRow = tab.columns.some((c) => c.personal === 'settingValue');
    const first = sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];
    for (const column of tab.columns) {
      if (column.personal === 'none' && !(byRow && column.field === 'name')) continue;
      if (findHeaderIndex(first, column.header) < 0) {
        return EXPORT_TEXTS.missingHeader(tab.name, normalizeHeader(column.header));
      }
    }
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

/** ダッシュボードの表の固定の列の、位置（1始まり）からマークへの対応。項目ごとに増える列は、集計値なので含めない */
function dashboardMarks(): ReadonlyMap<number, PersonalMark | undefined> {
  const placed = dashboardTablesFor([]);
  return new Map(
    DASHBOARD.tables.flatMap((table) => {
      const first = placed.find((p) => p.key === table.key)?.firstColumn ?? 1;
      return table.headers.map((h, i) => [first + i, table.personal[h]] as const);
    }),
  );
}

/** 元のシートにある名前と端末ID（最初に出た順）から、別名の割り当てを作る */
function collectAliases(spreadsheet: Spreadsheet): AllAliases {
  const valuesOf = (mark: PersonalMark): string[] =>
    personalTabs().flatMap((tab) => {
      const sheet = spreadsheet.getSheetByName(tab.name);
      return tab.columns
        .filter((c) => c.personal === mark)
        .flatMap((c) => columnValues(sheet, c.header));
    });
  const dashboard = spreadsheet.getSheetByName(DASHBOARD_TAB);
  const rows = dashboard ? usedGrid(dashboard).slice(DASHBOARD.headerRow) : [];
  const dashboardNames = [...dashboardMarks()]
    .filter(([, mark]) => mark === 'name')
    .flatMap(([column]) => rows.map((r) => r[column - 1] ?? ''));
  return {
    names: buildAliases([...valuesOf('name'), ...dashboardNames], EXPORT_TEXTS.aliasPrefix.name),
    devices: buildAliases(valuesOf('deviceId'), EXPORT_TEXTS.aliasPrefix.device),
  };
}

const ifFilled = (value: string): string => (value === '' ? '' : MASKED_TEXT);
const aliasOf =
  (aliases: Aliases) =>
  (value: string): string =>
    value === '' ? '' : (aliases.get(value) ?? MASKED_TEXT);

/** 値をそのまま書いてよい設定名（定義にあって、個人情報でない行）。前後の空白は無視する */
const isPublicSetting = (name: string): boolean =>
  SETTING_ROWS.some((s) => !s.personal && normalizeHeader(s.name) === normalizeHeader(name));

/** マークのとおりに伏せた文字。マークが未設定の値は、空でなければ伏せる。settingName は設定の値の行の設定名 */
function maskText(
  mark: PersonalMark | undefined,
  text: string,
  { names, devices }: AllAliases,
  settingName = '',
): string {
  switch (mark) {
    case 'none':
      return text;
    case 'name':
      return aliasOf(names)(text);
    case 'nameInText':
      return replaceNamesInReason(text, names);
    case 'deviceId':
      return aliasOf(devices)(text);
    case 'settingValue':
      return isPublicSetting(settingName) ? text : ifFilled(text);
    case 'freeText':
    case undefined:
      return ifFilled(text);
  }
}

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
function definedColumnsGrid(sheet: Sheet, { columns }: TabDef, aliases: AllAliases): Grid {
  const table = readTable(sheet);
  const settingName = normalizeHeader(columns.find((c) => c.field === 'name')?.header ?? '');
  const rows = table.rows
    .map((r) => columns.map((c) => r[normalizeHeader(c.header)] ?? ''))
    .map((texts, i) => ({ texts, source: table.rows[i] as Record<string, string> }))
    .filter(({ texts }) =>
      texts.some((t, i) =>
        columns[i]?.valueType === 'boolean' ? t.toUpperCase() === 'TRUE' : t !== '',
      ),
    );
  return [
    columns.map((c) => c.header),
    ...rows.map(({ texts, source }) =>
      columns.map((c, i) =>
        writable(
          maskText(c.personal, texts[i] as string, aliases, source[settingName]),
          c.valueType,
        ),
      ),
    ),
  ];
}

/** ダッシュボードの表。見出しの下の、表の固定の列をマークのとおりに伏せる */
function dashboardGrid(sheet: Sheet, aliases: AllAliases): Grid {
  const marks = dashboardMarks();
  return usedGrid(sheet).map((row, r) =>
    row.map((text, c) => {
      const inTable = r >= DASHBOARD.headerRow && marks.has(c + 1);
      return writable(inTable ? maskText(marks.get(c + 1), text, aliases) : text, 'auto');
    }),
  );
}

/** `_公開データ` の公開中のサーバー用の設定（JSON）の、個人情報の設定（通知先メール）を伏せる。JSON として読めない中身は、空でなければ全部を伏せる */
function maskServerSettings(text: string): string {
  if (text === '') return '';
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const settings = value as Record<string, unknown>;
      for (const { field, personal } of SETTING_ROWS) {
        const current = settings[field];
        // 文字でない値（数値など）も伏せる
        if (personal && current !== undefined && current !== null && current !== '') {
          settings[field] = MASKED_TEXT;
        }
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
  const rows = sheet.getLastRow();
  const cols = sheet.getLastColumn();
  // 表示の文字でなく、値を文字にして読む（先頭に ' を付けて書いたセルの表示は未確認。getValues は ' のない文字を返す。U-2 の A9）
  const values =
    rows < 1 || cols < 1
      ? []
      : sheet
          .getRange(1, 1, rows, cols)
          .getValues()
          .map((r) => r.map((v) => String(v ?? '')));
  return values.map((r, i) =>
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
  // 文字にする表は、先頭が = や + のセルが数式にならないように、先頭に ' を付けて書く
  const cell = (value: unknown): unknown =>
    asText && typeof value === 'string' ? inputText(value) : value;
  range.setValues(
    grid.map((r) => [...r.map((text) => cell(text)), ...Array(cols - r.length).fill('')]),
  );
}

/** 個人情報を持つタブなら、伏せた後の値の表を返す。ほかのタブは null（元のタブを写す） */
function maskedGrid(sheet: Sheet, tab: TabDef, aliases: AllAliases): Grid | null {
  if (!tab.personal) return null;
  if (tab.name === DASHBOARD_TAB) return dashboardGrid(sheet, aliases);
  if (tab.name === PUBLISHED_DATA_TAB) return publishedDataGrid(sheet);
  return definedColumnsGrid(sheet, tab, aliases);
}

/** 調査用に書き出す。例外で知らせ、途中で失敗したときの名前は「作成中」のまま残る（伏せる前の値は入っていない） */
export function exportForInvestigation(ctx: ModuleContext, now: Date = new Date()): void {
  const source = ctx.spreadsheet;
  const missing = missingHeader(source);
  if (missing !== null) {
    SpreadsheetApp.getUi().alert(missing);
    return;
  }
  const aliases = collectAliases(source);
  const created = SpreadsheetApp.create(EXPORT_TEXTS.working);
  const initial = created.getSheets()[0];
  const copies: { sheet: Sheet; name: string }[] = [];
  for (const sheet of source.getSheets()) {
    const name = sheet.getName();
    // 定義にあるタブだけを入れる。オーナーが足したタブは、伏せる列が分からないので入れない
    const tab = TABS.find((t) => t.name === name);
    if (name === CODE_TAB || !tab) continue;
    const grid = maskedGrid(sheet, tab, aliases);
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
