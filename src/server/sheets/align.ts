// 「定義に合わせる」処理（設計書 §2.14「列と行の追加の中身」、docs/to-be/spec/loader.md §14.6）。
// 初期設定のモジュールの部分（setup）と、「システムを更新」（T4-7）が同じ処理を使う。
// 判断は純粋関数 planAlign（今のシートの様子から、行う操作の一覧を返す）で、alignSheets は GAS を呼んで操作を行う。
import type { ItemRow } from '../../shared/types';
import { draw, type RandomFn } from '../../shared/menu/ids';
import { INITIAL_BEANS } from './initial-beans';
import { lastDataRow, readTable } from './io';
import {
  CODE_TAB,
  COLOR_CODES,
  CONDITIONAL_FORMAT_COLORS,
  DASHBOARD,
  DASHBOARD_TAB,
  ID_PREFIXES,
  INITIAL_ROWS,
  LISTS,
  LIST_TAB,
  MENU_TABS,
  OPTIONS_TAB,
  PROTECTION_STYLE,
  SETTING_ROWS,
  TABS,
  TEXT_ROWS,
  dashboardTables,
  findHeaderIndex,
  normalizeHeader,
  type ColumnDef,
  type IdTab,
  type ListDef,
  type TabDef,
  type TabName,
} from './schema';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Sheet = GoogleAppsScript.Spreadsheet.Sheet;

/** タブごとの、1行目の見出しと、設定タブの設定名、文言タブの場所（2行目から下の1列目）。表でないタブは両方とも空 */
export type AlignState = {
  tabs: Record<string, { headers: readonly string[]; keys: readonly string[] }>;
  chartTitles: readonly string[];
};

export type AlignOp =
  | { type: 'createTab'; tab: string }
  | { type: 'addColumn'; tab: string; header: string }
  | { type: 'addSettingRow'; name: string }
  | { type: 'addTextRow'; place: string }
  | { type: 'refreshValidation'; tab: string }
  | { type: 'refreshConditionalFormat'; tab: string }
  | { type: 'refreshLists' }
  | { type: 'createChart'; title: string };

export type AlignPlan =
  | { type: 'stop'; missing: string[] }
  /** empty は、判定に含むタブが1つもない（空のスプレッドシート） */
  | { type: 'run'; ops: AlignOp[]; empty: boolean };

const trimmed = (list: readonly string[]) => list.map(normalizeHeader);

export function planAlign(state: AlignState, defs: readonly TabDef[] = TABS): AlignPlan {
  const defined = defs.filter((d) => d.name !== CODE_TAB);
  const checked = defined.filter((d) => d.inSetupCheck);
  const missing = checked.filter((d) => !(d.name in state.tabs)).map((d) => d.name as string);
  const empty = missing.length === checked.length;
  if (!empty && missing.length > 0) return { type: 'stop', missing };

  const ops: AlignOp[] = [];
  for (const d of defined)
    if (!(d.name in state.tabs)) ops.push({ type: 'createTab', tab: d.name });
  for (const chart of DASHBOARD.charts) {
    if (!state.chartTitles.includes(chart.title))
      ops.push({ type: 'createChart', title: chart.title });
  }
  for (const d of defined) {
    const tab = state.tabs[d.name];
    if (!tab) continue;
    if (d.headerRow === 1 && d.columns.length > 0) {
      const present = trimmed(tab.headers);
      for (const c of d.columns) {
        if (!present.includes(normalizeHeader(c.header))) {
          ops.push({ type: 'addColumn', tab: d.name, header: c.header });
        }
      }
    }
    if (d.name === MENU_TABS.settings) {
      const present = trimmed(tab.keys);
      for (const r of SETTING_ROWS) {
        if (!present.includes(r.name)) ops.push({ type: 'addSettingRow', name: r.name });
      }
    }
    if (d.name === MENU_TABS.texts) {
      const present = trimmed(tab.keys);
      for (const r of TEXT_ROWS) {
        if (!present.includes(r.place)) ops.push({ type: 'addTextRow', place: r.place });
      }
    }
    if (d.headerRow === 1 && d.columns.length > 0) {
      ops.push({ type: 'refreshValidation', tab: d.name });
      ops.push({ type: 'refreshConditionalFormat', tab: d.name });
    }
  }
  ops.push({ type: 'refreshLists' });
  return { type: 'run', ops, empty };
}

// ---------------------------------------------------------------------------
// GAS を呼ぶ部分
// ---------------------------------------------------------------------------

export type AlignResult = { type: 'done' } | { type: 'stopped'; missing: string[] };

const columnLetter = (n: number): string => {
  let s = '';
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26))
    s = String.fromCharCode(65 + ((k - 1) % 26)) + s;
  return s;
};
const listColumn = (list: ListDef): number => list.column.charCodeAt(0) - 64;

function readState(spreadsheet: Spreadsheet, defs: readonly TabDef[]): AlignState {
  const tabs: AlignState['tabs'] = {};
  let chartTitles: string[] = [];
  for (const sheet of spreadsheet.getSheets()) {
    const name = sheet.getName();
    const d = defs.find((x) => x.name === name);
    if (!d || d.headerRow !== 1) {
      tabs[name] = { headers: [], keys: [] };
    } else {
      const headers = sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];
      const last = sheet.getLastRow();
      const keyed = name === MENU_TABS.settings || name === MENU_TABS.texts;
      const keys =
        keyed && last >= 2
          ? sheet
              .getRange(2, 1, last - 1, 1)
              .getDisplayValues()
              .map((r) => r[0] ?? '')
          : [];
      tabs[name] = { headers: headers.filter((h) => h !== ''), keys };
    }
    if (name === DASHBOARD_TAB) {
      chartTitles = sheet.getCharts().map((c) => String(c.getOptions().get('title')));
    }
  }
  return { tabs, chartTitles };
}

/** 定義に合わせる。判定に含むタブが欠けているときは、何も変えずに止める */
export function alignSheets(
  spreadsheet: Spreadsheet,
  options: { defs?: readonly TabDef[]; random?: RandomFn } = {},
): AlignResult {
  const defs = options.defs ?? TABS;
  const random = options.random ?? Math.random;
  const defined = defs.filter((d) => d.name !== CODE_TAB);
  const plan = planAlign(readState(spreadsheet, defs), defs);
  if (plan.type === 'stop') return { type: 'stopped', missing: plan.missing };

  const created: string[] = [];
  try {
    const creating = plan.ops.flatMap((o) => (o.type === 'createTab' ? [o.tab] : []));
    for (const name of creating) {
      spreadsheet.insertSheet(name, spreadsheet.getSheets().length);
      created.push(name);
    }
    const seeds = new Seeder(random);
    for (const name of creating)
      buildTab(
        spreadsheet,
        defined.find((d) => d.name === name)!,
        seeds,
      );
    for (const op of plan.ops) {
      const d = 'tab' in op ? defined.find((x) => x.name === op.tab) : undefined;
      const sheet = d && spreadsheet.getSheetByName(d.name);
      if (op.type === 'addColumn' && d && sheet) addColumn(spreadsheet, sheet, d, op.header);
      else if (op.type === 'addSettingRow')
        addKeyedRow(spreadsheet, MENU_TABS.settings, defined, op.name);
      else if (op.type === 'addTextRow')
        addKeyedRow(spreadsheet, MENU_TABS.texts, defined, op.place);
      else if (op.type === 'refreshValidation' && d && sheet)
        applyValidations(spreadsheet, sheet, d);
      else if (op.type === 'refreshConditionalFormat' && d && sheet)
        applyConditionalFormats(sheet, d);
      else if (op.type === 'refreshLists') writeLists(spreadsheet);
      else if (op.type === 'createChart') createChart(spreadsheet, op.title);
    }
    if (plan.empty) {
      writeBeans(spreadsheet, defined, seeds);
      removeEmptyUndefinedTabs(spreadsheet, defined);
    }
  } catch (error) {
    // どの形でも、この実行で作ったタブだけを消してから、例外を投げ直す（足した列と行は残す。押し直すと、やり直せる）
    for (const name of created) {
      const sheet = spreadsheet.getSheetByName(name);
      if (sheet) spreadsheet.deleteSheet(sheet);
    }
    throw error;
  }
  return { type: 'done' };
}

/** 指定したタブのうち、ないものだけを作る（見出し、保護、色、隠す設定。定義に合わせる処理のほかは何も変えない）。途中で失敗したら、この実行で作ったタブを消して例外を投げ直す */
export function createMissingTabs(
  spreadsheet: Spreadsheet,
  names: readonly TabName[],
  options: { random?: RandomFn } = {},
): void {
  const missing = TABS.filter((d) => names.includes(d.name) && !spreadsheet.getSheetByName(d.name));
  const created: string[] = [];
  try {
    for (const d of missing) {
      spreadsheet.insertSheet(d.name, spreadsheet.getSheets().length);
      created.push(d.name);
    }
    const seeds = new Seeder(options.random ?? Math.random);
    for (const d of missing) buildTab(spreadsheet, d, seeds);
  } catch (error) {
    for (const name of created) {
      const sheet = spreadsheet.getSheetByName(name);
      if (sheet) spreadsheet.deleteSheet(sheet);
    }
    throw error;
  }
}

/** 行の ID を振る。同じタブの中で重ならない */
class Seeder {
  private readonly taken = new Map<string, Set<string>>();
  constructor(private readonly random: RandomFn) {}
  id(tab: IdTab): string {
    const taken = this.taken.get(tab) ?? new Set<string>();
    this.taken.set(tab, taken);
    for (;;) {
      const id = draw(this.random, ID_PREFIXES[tab]);
      if (!taken.has(id)) {
        taken.add(id);
        return id;
      }
    }
  }
}

const liveHeaders = (sheet: Sheet): string[] =>
  sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];
const lastHeaderColumn = (sheet: Sheet): number =>
  liveHeaders(sheet).reduce((n, h, i) => (h === '' ? n : i + 1), 0);
const gray = COLOR_CODES[PROTECTION_STYLE.fill === '' ? 'gray' : PROTECTION_STYLE.fill];

/** 見出しの列に合わせて、欄名の値を並べた1行。定義にない列は空 */
function rowFor(headers: readonly string[], d: TabDef, fields: Record<string, unknown>): unknown[] {
  return headers.map((h) => {
    const c = d.columns.find((x) => normalizeHeader(x.header) === normalizeHeader(h));
    const v = c ? fields[c.field] : '';
    return v === undefined || v === null ? '' : v;
  });
}

function protectRange(range: GoogleAppsScript.Spreadsheet.Range): void {
  range.protect().setWarningOnly(PROTECTION_STYLE.warningOnly);
  if (PROTECTION_STYLE.fill !== '') range.setBackground(gray);
}

function setValidation(spreadsheet: Spreadsheet, sheet: Sheet, c: ColumnDef, column: number): void {
  if (c.validation.type === 'none') return;
  const rule = SpreadsheetApp.newDataValidation();
  if (c.validation.type === 'checkbox') rule.requireCheckbox();
  else if (c.validation.source.kind === 'values')
    rule.requireValueInList([...c.validation.source.values], true);
  else if (c.validation.source.kind === 'integers') {
    rule.requireNumberBetween(c.validation.source.from, c.validation.source.to);
  } else {
    const name = c.validation.source.list;
    const list = LISTS.find((l) => l.name === name)!;
    const lists = spreadsheet.getSheetByName(LIST_TAB);
    if (!lists) return;
    rule.requireValueInRange(lists.getRange(1, listColumn(list), lists.getMaxRows(), 1), true);
  }
  sheet
    .getRange(2, column, sheet.getMaxRows() - 1, 1)
    .setDataValidation(rule.setAllowInvalid(false).build());
}

function applyValidations(spreadsheet: Spreadsheet, sheet: Sheet, d: TabDef): void {
  const headers = liveHeaders(sheet);
  for (const c of d.columns) {
    const index = findHeaderIndex(headers, c.header);
    if (index >= 0) setValidation(spreadsheet, sheet, c, index + 1);
  }
}

/** タブの条件付き書式を、定義の規則で置き換える。常に必須の列の空欄は薄い赤、使わない欄は灰色 */
function applyConditionalFormats(sheet: Sheet, d: TabDef): void {
  const headers = liveHeaders(sheet);
  const rows = sheet.getMaxRows() - 1;
  const rules: GoogleAppsScript.Spreadsheet.ConditionalFormatRule[] = [];
  for (const c of d.columns) {
    const index = findHeaderIndex(headers, c.header);
    if (index < 0) continue;
    const range = sheet.getRange(2, index + 1, rows, 1);
    if (c.required) {
      rules.push(
        SpreadsheetApp.newConditionalFormatRule()
          .whenCellEmpty()
          .setBackground(COLOR_CODES[CONDITIONAL_FORMAT_COLORS.requiredBlank || 'lightRed'])
          .setRanges([range])
          .build(),
      );
    }
    if (c.unusedWhen) {
      const field = d.columns.find((x) => x.field === c.unusedWhen!.field);
      const at = field ? findHeaderIndex(headers, field.header) : -1;
      if (at < 0) continue;
      const ref = `$${columnLetter(at + 1)}2`;
      const others = c.unusedWhen.notEqualTo.map((v) => `${ref}<>"${v}"`).join(',');
      rules.push(
        SpreadsheetApp.newConditionalFormatRule()
          .whenFormulaSatisfied(`=AND(${ref}<>"",${others})`)
          .setBackground(COLOR_CODES[CONDITIONAL_FORMAT_COLORS.unused || 'gray'])
          .setRanges([range])
          .build(),
      );
    }
  }
  sheet.setConditionalFormatRules(rules);
}

/** 設定タブの値の欄は、行ごとの入力に合わせる */
function setSettingValidation(sheet: Sheet, row: number, name: string, valueColumn: number): void {
  const setting = SETTING_ROWS.find((r) => r.name === name);
  if (!setting) return;
  const rule = SpreadsheetApp.newDataValidation().setAllowInvalid(false);
  if (setting.input === 'checkbox') rule.requireCheckbox();
  else if (setting.input === 'dropdown')
    rule.requireValueInList([...(setting.options ?? [])], true);
  else return;
  sheet.getRange(row, valueColumn).setDataValidation(rule.build());
}

const seedsOf = (name: string): { tab: IdTab; rows: readonly object[] } | null => {
  const map: [string, IdTab, readonly object[]][] = [
    [MENU_TABS.categories, MENU_TABS.categories, INITIAL_ROWS.categories],
    [MENU_TABS.deliveries, MENU_TABS.deliveries, INITIAL_ROWS.deliveries],
    [MENU_TABS.items, MENU_TABS.items, INITIAL_ROWS.items],
    [MENU_TABS.bands, MENU_TABS.bands, INITIAL_ROWS.bands],
    [MENU_TABS.filters, MENU_TABS.filters, INITIAL_ROWS.filters],
    [MENU_TABS.sorts, MENU_TABS.sorts, INITIAL_ROWS.sorts],
  ];
  const found = map.find(([n]) => n === name);
  return found ? { tab: found[1], rows: found[2] } : null;
};

/** 作ったばかりのタブに、見出し、保護、色、非表示、初期の行を付ける（入力規則と条件付き書式は、ここで付ける） */
function buildTab(spreadsheet: Spreadsheet, d: TabDef, seeds: Seeder): void {
  const sheet = spreadsheet.getSheetByName(d.name)!;
  if (d.hidden) sheet.hideSheet();
  sheet.setTabColor(COLOR_CODES[d.color]);
  const isOptions = d.name === MENU_TABS.options;
  const width = isOptions ? INITIAL_ROWS.options.length : d.columns.length;
  const headers = d.columns.map((c) => c.header);

  if (isOptions) {
    INITIAL_ROWS.options.forEach((o, i) => {
      sheet.getRange(OPTIONS_TAB.headerRow, i + 1).setValue(o.item);
      sheet.getRange(OPTIONS_TAB.revisionRow, i + 1).setValue(0);
      sheet
        .getRange(OPTIONS_TAB.firstOptionRow, i + 1, o.options.length, 1)
        .setValues(o.options.map((option) => [option]));
    });
  } else if (width > 0) {
    sheet.getRange(1, 1, 1, width).setValues([headers]);
  }

  if (d.protection === 'sheet') {
    sheet.protect().setWarningOnly(PROTECTION_STYLE.warningOnly);
    if (d.headerProtected && d.headerRow === 1)
      sheet.getRange(1, 1, 1, Math.max(width, 1)).setBackground(gray);
  } else if (d.protection === 'headerAndManagedColumns') {
    if (d.headerProtected && d.headerRow === 1)
      protectRange(sheet.getRange(1, 1, 1, Math.max(width, 1)));
    d.columns.forEach((c, i) => {
      if (c.managed) protectRange(sheet.getRange(2, i + 1, sheet.getMaxRows() - 1, 1));
    });
    if (isOptions && OPTIONS_TAB.revisionRowManaged) {
      protectRange(sheet.getRange(OPTIONS_TAB.revisionRow, 1, 1, width));
    }
  }
  d.columns.forEach((c, i) => {
    if (c.hidden) sheet.hideColumns(i + 1);
  });

  if (d.name === MENU_TABS.settings) {
    const valueColumn = headers.indexOf(d.columns.find((c) => c.field === 'value')!.header) + 1;
    sheet.getRange(2, 1, SETTING_ROWS.length, width).setValues(
      SETTING_ROWS.map((r) =>
        rowFor(headers, d, {
          name: r.name,
          value: r.defaultValue,
          description: r.description,
          revision: 0,
        }),
      ),
    );
    SETTING_ROWS.forEach((r, i) => setSettingValidation(sheet, 2 + i, r.name, valueColumn));
  } else if (d.name === MENU_TABS.texts) {
    sheet
      .getRange(2, 1, TEXT_ROWS.length, width)
      .setValues(
        TEXT_ROWS.map((r) => rowFor(headers, d, { place: r.place, text: '', revision: 0 })),
      );
  } else if (d.name === DASHBOARD_TAB) {
    sheet.getRange(DASHBOARD.pendingCount.labelCell).setValue(DASHBOARD.pendingCount.label);
    sheet.getRange(DASHBOARD.updatedAt.labelCell).setValue(DASHBOARD.updatedAt.label);
    sheet.getRange(DASHBOARD.period.labelCell).setValue(DASHBOARD.period.label);
    sheet.getRange(DASHBOARD.undatedCount.labelCell).setValue(DASHBOARD.undatedCount.label);
    for (const t of dashboardTables(seedItems())) {
      sheet
        .getRange(DASHBOARD.headerRow, t.firstColumn, 1, t.headers.length)
        .setValues([t.headers]);
    }
  } else {
    const seeded = seedsOf(d.name);
    if (seeded && seeded.rows.length > 0) {
      sheet
        .getRange(2, 1, seeded.rows.length, width)
        .setValues(
          seeded.rows.map((seed) =>
            rowFor(headers, d, { ...seed, id: seeds.id(seeded.tab), revision: 0 }),
          ),
        );
    }
  }

  if (d.headerRow === 1 && d.columns.length > 0) {
    applyValidations(spreadsheet, sheet, d);
    applyConditionalFormats(sheet, d);
  }
}

const seedItems = (): ItemRow[] =>
  INITIAL_ROWS.items.map((i) => ({ ...i, id: '', revision: 0 })) as unknown as ItemRow[];

function addColumn(spreadsheet: Spreadsheet, sheet: Sheet, d: TabDef, header: string): void {
  const c = d.columns.find((x) => x.header === header)!;
  const column = lastHeaderColumn(sheet) + 1;
  const checkboxHeaders = d.columns
    .filter((col) => col.validation.type === 'checkbox')
    .map((col) => col.header);
  const dataRows = Math.max(lastDataRow(sheet, checkboxHeaders) - 1, 0);
  const head = sheet.getRange(1, column);
  head.setValue(header);
  if (d.headerProtected) protectRange(head);
  if (dataRows > 0) {
    const fill = c.defaultValue ?? '';
    sheet
      .getRange(2, column, dataRows, 1)
      .setValues(Array.from({ length: dataRows }, () => [fill]));
  }
  if (c.hidden) sheet.hideColumns(column);
  if (c.managed && d.protection === 'headerAndManagedColumns') {
    protectRange(sheet.getRange(2, column, sheet.getMaxRows() - 1, 1));
  }
  setValidation(spreadsheet, sheet, c, column);
}

/** 設定タブの足りない設定の行、文言タブの足りない場所の行を、一番下に足す */
function addKeyedRow(
  spreadsheet: Spreadsheet,
  tab: string,
  defs: readonly TabDef[],
  key: string,
): void {
  const sheet = spreadsheet.getSheetByName(tab);
  const d = defs.find((x) => x.name === tab);
  if (!sheet || !d) return;
  const headers = liveHeaders(sheet).slice(0, lastHeaderColumn(sheet));
  const row = Math.max(sheet.getLastRow(), 1) + 1;
  const setting = SETTING_ROWS.find((r) => r.name === key);
  const fields =
    tab === MENU_TABS.settings && setting
      ? {
          name: setting.name,
          value: setting.defaultValue,
          description: setting.description,
          revision: 0,
        }
      : {
          place: key,
          text: TEXT_ROWS.find((r) => r.place === key)?.defaultText ?? '',
          revision: 0,
        };
  sheet.getRange(row, 1, 1, headers.length).setValues([rowFor(headers, d, fields)]);
  if (setting) {
    const valueHeader = d.columns.find((c) => c.field === 'value')!.header;
    setSettingValidation(sheet, row, key, findHeaderIndex(headers, valueHeader) + 1);
  }
}

/** `_リスト` の数式を、定義から作って書く。候補 = 組み込みの候補に、元のタブの列の値を順に足したもの（空白を取り除き、空と重なりを除く） */
function writeLists(spreadsheet: Spreadsheet): void {
  const lists = spreadsheet.getSheetByName(LIST_TAB);
  if (!lists) return;
  for (const list of LISTS) {
    const parts = list.builtins.map((b) => `{"${b}"}`);
    for (const source of list.sources) {
      const sheet = spreadsheet.getSheetByName(source.tab);
      if (!sheet) continue;
      const headers = liveHeaders(sheet);
      const at = findHeaderIndex(headers, source.header);
      if (at < 0) continue;
      const range = (n: number) => `'${source.tab}'!${columnLetter(n)}2:${columnLetter(n)}`;
      let values = range(at + 1);
      if (source.where) {
        const w = findHeaderIndex(headers, source.where.header);
        if (w < 0) continue;
        values = `IFERROR(FILTER(${values},${range(w + 1)}="${source.where.equals}"),"")`;
      }
      parts.push(values);
    }
    const body = parts.length > 0 ? parts.join(';') : '""';
    lists
      .getRange(1, listColumn(list))
      .setFormula(`=LET(a,ARRAYFORMULA(TRIM({${body}})),UNIQUE(FILTER(a,a<>"")))`);
  }
}

function createChart(spreadsheet: Spreadsheet, title: string): void {
  const sheet = spreadsheet.getSheetByName(DASHBOARD_TAB);
  const at = DASHBOARD.charts.findIndex((c) => c.title === title);
  if (!sheet || at < 0) return;
  const chart = DASHBOARD.charts[at]!;
  const tables = dashboardTables(liveItems(spreadsheet));
  const table = tables.find((t) => t.key === chart.table)!;
  const people = tables.find((t) => t.key === 'people')!;
  const builder = sheet
    .newChart()
    .setChartType(chart.type === 'bar' ? Charts.ChartType.BAR : Charts.ChartType.COLUMN);
  for (const h of [chart.xHeader, chart.yHeader]) {
    const letter = columnLetter(table.firstColumn + table.headers.indexOf(h));
    // 範囲は列全体にする（行が増えても作り直さない）
    builder.addRange(
      sheet.getRange(
        DASHBOARD.chartRange === 'wholeColumn'
          ? `${letter}:${letter}`
          : `${letter}1:${letter}${sheet.getMaxRows()}`,
      ),
    );
  }
  // 人ごとの表の右に2列空けた列から、縦に並べる。作る時点の列で決め、作った後は動かさない
  const column = people.firstColumn + people.headers.length + 2;
  sheet.insertChart(
    builder
      .setPosition(1 + at * 20, column, 0, 0)
      .setOption('title', title)
      .build(),
  );
}

/** 項目タブの今の行（なければ初期の行）。ダッシュボードの人ごとの表の列を決めるため */
function liveItems(spreadsheet: Spreadsheet): ItemRow[] {
  const sheet = spreadsheet.getSheetByName(MENU_TABS.items);
  if (!sheet) return seedItems();
  const d = TABS.find((t) => t.name === MENU_TABS.items)!;
  const name = d.columns.find((c) => c.field === 'name')!.header;
  const kind = d.columns.find((c) => c.field === 'kind')!.header;
  return readTable(sheet).rows.map((r) => ({
    name: r[name],
    kind: r[kind],
  })) as unknown as ItemRow[];
}

/** 豆の表の初期データ。項目の値は、項目タブの今の ID をキーにした JSON */
function writeBeans(spreadsheet: Spreadsheet, defs: readonly TabDef[], seeds: Seeder): void {
  const beansDef = defs.find((d) => d.name === MENU_TABS.products)!;
  const itemsDef = defs.find((d) => d.name === MENU_TABS.items)!;
  const beans = spreadsheet.getSheetByName(beansDef.name)!;
  const items = spreadsheet.getSheetByName(itemsDef.name)!;
  const header = (d: TabDef, field: string) => d.columns.find((c) => c.field === field)!.header;
  const idByName = Object.fromEntries(
    readTable(items).rows.map((r) => [r[header(itemsDef, 'name')], r[header(itemsDef, 'id')]]),
  );
  const names = INITIAL_ROWS.items.map((i) => i.name);
  const [roast, sweet, acid, body, aroma, tags] = names.map((n) => idByName[n]!);
  const headers = beansDef.columns.map((c) => c.header);
  beans.getRange(2, 1, INITIAL_BEANS.length, headers.length).setValues(
    INITIAL_BEANS.map((b) =>
      rowFor(headers, beansDef, {
        id: seeds.id(MENU_TABS.products),
        visible: true,
        soldOut: false,
        isNew: b.isNew,
        category: b.category,
        name: b.name,
        description: b.description,
        values: JSON.stringify({
          [roast!]: b.scales.roast,
          [sweet!]: b.scales.sweet,
          [acid!]: b.scales.acid,
          [body!]: b.scales.body,
          [aroma!]: b.scales.aroma,
          [tags!]: b.tags,
        }),
        revision: 0,
      }),
    ),
  );
}

/** 定義にない空のタブ（既定の「シート1」。値も、グラフもないタブ）を消す。`_コード` と、値のあるタブは消さない */
function removeEmptyUndefinedTabs(spreadsheet: Spreadsheet, defs: readonly TabDef[]): void {
  for (const sheet of spreadsheet.getSheets()) {
    const name = sheet.getName();
    if (name === CODE_TAB || defs.some((d) => d.name === name)) continue;
    const empty =
      sheet.getLastRow() === 0 && sheet.getLastColumn() === 0 && sheet.getCharts().length === 0;
    if (empty) spreadsheet.deleteSheet(sheet);
  }
}
