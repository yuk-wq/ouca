// シートの値の読み取り（T3-3。#18。docs/to-be/spec/data-model.md §4.1）。
// セルの表示の文字（getDisplayValues）の2次元配列を、検証の入力 MenuSheets に直す。例外は出さない。
import {
  MENU_TABS,
  SETTING_ROWS,
  TABS,
  findHeaderIndex,
  normalizeHeader,
  type ColumnDef,
  type MenuTabKey,
} from '../../server/sheets/schema';
import type {
  MenuSheets,
  NumberCell,
  OptionSheetColumn,
  RawMenuSheets,
  SettingSheetRow,
  SheetRows,
} from './types';

const NUMBER_PATTERN = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
/** 整数の部分を3桁ごとに半角のカンマで区切った数の表記（桁区切りの書式を付けたセルの表示「1,200」など。#166） */
const GROUPED_NUMBER_PATTERN = /^[+-]?\d{1,3}(,\d{3})+(\.\d*)?$/;
const INTEGER_PATTERN = /^\d+$/;

/** セルの値を、前後の空白（全角を含む）を取り除いた文字にする。null と undefined は空。 */
function text(v: unknown): string {
  if (v === null || v === undefined) return '';
  try {
    return normalizeHeader(String(v));
  } catch {
    // 文字に直せない値（toString を持たないオブジェクトなど）は空として読む
    return '';
  }
}

function numberCell(v: unknown): NumberCell {
  const s = text(v);
  if (s === '') return null;
  if (NUMBER_PATTERN.test(s)) return Number(s);
  return GROUPED_NUMBER_PATTERN.test(s) ? Number(s.replace(/,/g, '')) : s;
}

const checkbox = (v: unknown): boolean => text(v).toUpperCase() === 'TRUE';

/** 更新番号。0以上の整数として読めない文字は 0。 */
function revision(v: unknown): number {
  const s = text(v);
  if (!INTEGER_PATTERN.test(s)) return 0;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : 0;
}

const asRows = (tab: unknown): readonly unknown[] => (Array.isArray(tab) ? tab : []);

type ReadKey = Exclude<MenuTabKey, 'customers'>;

function tabDef(key: MenuTabKey) {
  const def = TABS.find((t) => t.name === MENU_TABS[key]);
  if (!def) throw new Error(`構成の定義にタブ ${key} がない`);
  return def;
}

const rowField = (c: ColumnDef): string => (c.field === 'values' ? 'valuesText' : c.field);

function readCell(c: ColumnDef, v: unknown): unknown {
  if (c.field === 'revision') return revision(v);
  if (c.valueType === 'boolean') return checkbox(v);
  if (c.valueType === 'integer') return numberCell(v);
  return text(v);
}

/** 固定の列を持つタブを、見出しの文字で列を探して読む。 */
function readTable<R>(key: ReadKey, rawTab: unknown): SheetRows<R> {
  const rows = asRows(rawTab);
  const header = Array.isArray(rows[0]) ? Array.from(rows[0] as unknown[], (h) => text(h)) : [];
  const columns = tabDef(key).columns.map((c) => ({ c, index: findHeaderIndex(header, c.header) }));
  const out: SheetRows<R> = { rows: [], rowNumbers: [] };
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    if (!Array.isArray(cells)) continue;
    const row: Record<string, unknown> = {};
    let filled = false;
    for (const { c, index } of columns) {
      const value = readCell(c, index >= 0 ? cells[index] : undefined);
      row[rowField(c)] = value;
      // 空の行は、更新番号を除くすべての列が空（チェックボックスは false）の行
      if (c.field !== 'revision' && value !== '' && value !== false && value !== null)
        filled = true;
    }
    if (!filled) continue;
    out.rows.push(row as R);
    out.rowNumbers.push(i + 1);
  }
  return out;
}

/** 設定タブの表示の文字の2次元配列を読む。 */
export function readSettings(rawTab: unknown): SheetRows<SettingSheetRow> {
  const rows = asRows(rawTab);
  const header = Array.isArray(rows[0]) ? Array.from(rows[0] as unknown[], (h) => text(h)) : [];
  const columns = tabDef('settings').columns;
  const indexOf = (field: string): number => {
    const c = columns.find((x) => x.field === field);
    return c ? findHeaderIndex(header, c.header) : -1;
  };
  const nameIndex = indexOf('name');
  const valueIndex = indexOf('value');
  const revisionIndex = indexOf('revision');
  const out: SheetRows<SettingSheetRow> = { rows: [], rowNumbers: [] };
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    if (!Array.isArray(cells)) continue;
    const name = text(nameIndex >= 0 ? cells[nameIndex] : undefined);
    const def = SETTING_ROWS.find((s) => s.name === name);
    if (!def) continue;
    const raw = valueIndex >= 0 ? cells[valueIndex] : undefined;
    const value =
      def.input === 'integer'
        ? numberCell(raw)
        : def.input === 'checkbox'
          ? checkbox(raw)
          : text(raw);
    out.rows.push({
      name,
      value,
      revision: revision(revisionIndex >= 0 ? cells[revisionIndex] : undefined),
    });
    out.rowNumbers.push(i + 1);
  }
  return out;
}

function readOptions(rawTab: unknown): OptionSheetColumn[] {
  const rows = asRows(rawTab);
  const header = Array.isArray(rows[0]) ? (rows[0] as unknown[]) : [];
  const revisionRow = Array.isArray(rows[1]) ? (rows[1] as unknown[]) : [];
  const columns: OptionSheetColumn[] = [];
  for (let c = 0; c < header.length; c++) {
    const item = text(header[c]);
    if (item === '') continue;
    const revisionText = text(revisionRow[c]);
    const isNumber = revisionText === '' || NUMBER_PATTERN.test(revisionText);
    const options: OptionSheetColumn['options'] = [];
    for (let r = 2; r < rows.length; r++) {
      const cells = rows[r];
      if (!Array.isArray(cells)) continue;
      const value = text(cells[c]);
      if (value !== '') options.push({ value, row: r + 1 });
    }
    columns.push({
      item,
      columnNumber: c + 1,
      options,
      revision: revision(revisionText),
      revisionNotNumber: !isNumber,
    });
  }
  return columns;
}

/** アイコンの候補。前後の空白を除き、空のセルを飛ばす。配列でなければ候補なし。 */
function readIconCandidates(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.map((v) => text(v)).filter((v) => v !== '') : [];
}

/** セルの表示の文字の2次元配列（タブごと）を、検証の入力に読む。例外は出さない。 */
export function readMenuSheets(raw: RawMenuSheets): MenuSheets {
  const tab = (key: ReadKey): unknown => (raw as Partial<Record<ReadKey, unknown>> | null)?.[key];
  return {
    products: readTable('products', tab('products')),
    settings: readSettings(tab('settings')),
    categories: readTable('categories', tab('categories')),
    deliveries: readTable('deliveries', tab('deliveries')),
    orderChoices: readTable('orderChoices', tab('orderChoices')),
    addedIcons: readTable('addedIcons', tab('addedIcons')),
    items: readTable('items', tab('items')),
    options: readOptions(tab('options')),
    bands: readTable('bands', tab('bands')),
    filters: readTable('filters', tab('filters')),
    sorts: readTable('sorts', tab('sorts')),
    texts: readTable('texts', tab('texts')),
    iconCandidates: readIconCandidates((raw as { icons?: unknown } | null)?.icons),
  };
}
