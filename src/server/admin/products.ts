// 豆の操作と、保存の土台（T4-8。#60。docs/to-be/spec/admin-api.md §2、§5.3、§5.9、validation.md §3）。
// 判断と変換は純粋関数に分け、GAS の API を呼ぶ部分は薄くする。検証はロックの外、ロックを持つのは書き込みの間だけ。
import type { ModuleContext } from '../../loader/contract';
import type { AdminRejection, ModuleOpMap, ProductFields, RowTarget } from '../../shared/admin-api';
import { applyIds, assignMissingIds, draw } from '../../shared/menu/ids';
import { parseItemValues } from '../../shared/menu/item-values';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets, ProductSheetRow, RawMenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type {
  CategoryRow,
  ItemKindLabel,
  ItemRow,
  ItemValue,
  OptionColumn,
  ProductRow,
  ValidationError,
} from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { ensureRows } from '../publish/publish';
import { ID_PREFIXES, MENU_TABS, TABS, findHeaderIndex, normalizeHeader } from '../sheets/schema';
import { findColumn, inputText, readTable } from '../sheets/io';
import { writeLocked } from './locked-write';
import { checkReorder, locateRow, mergeItemValues } from './rows';

type Sheet = GoogleAppsScript.Spreadsheet.Sheet;
type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];
export type OpResult<T> = { ok: true; data: T } | AdminRejection;

const TAB = MENU_TABS.products;
/** ロックを待つ時間。取れなければ BUSY（docs/to-be/spec/loader.md §9） */
const LOCK_WAIT_MS = 10000;
const MAX_REDRAWS = 100;

const reject = (code: 'BUSY' | 'BAD_REQUEST', detail: string): AdminRejection => ({
  ok: false,
  code,
  detail,
});
const invalid = (errors: ValidationError[]): AdminRejection => ({
  ok: false,
  code: 'INVALID',
  detail: 'validation failed',
  errors,
});
const conflict = (currentRevisions: Record<string, number>): AdminRejection => ({
  ok: false,
  code: 'CONFLICT',
  detail: 'revision changed',
  currentRevisions,
});
const busy = (): AdminRejection => reject('BUSY', 'lock not acquired');
const badRequest = (what: string): AdminRejection => reject('BAD_REQUEST', `bad args: ${what}`);

// ---------------------------------------------------------------------------
// 引数の形（外から届く値。型の確認は信用しない）
// ---------------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isRevision = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

const FLAG_KEYS = ['visible', 'soldOut', 'isNew'] as const;
const BOOLEAN_FIELDS = ['visible', 'discontinued', 'soldOut', 'isNew'] as const;
const TEXT_FIELDS = ['category', 'name', 'icon', 'emoji', 'tags', 'description'] as const;

function readFields(v: unknown): ProductFields | null {
  if (!isObject(v) || !isObject(v.values)) return null;
  if (!BOOLEAN_FIELDS.every((k) => typeof v[k] === 'boolean')) return null;
  if (!TEXT_FIELDS.every((k) => typeof v[k] === 'string')) return null;
  const price = v.price100g;
  if (price !== null && !(typeof price === 'number' && Number.isFinite(price))) return null;
  return v as unknown as ProductFields;
}

// ---------------------------------------------------------------------------
// 豆の行の変換（純粋関数）
// ---------------------------------------------------------------------------

type Field = keyof ProductSheetRow;

/** 書き込む欄のセルの値。文字は先頭に ' を付け、数と真偽はそのまま書く（設計書 §2.0） */
export function cellOf(row: ProductSheetRow, field: Field): unknown {
  switch (field) {
    case 'id':
      return /^[0-9a-z]*$/i.test(row.id) ? row.id : inputText(row.id);
    case 'visible':
    case 'discontinued':
    case 'soldOut':
    case 'isNew':
      return row[field];
    case 'price100g':
      return typeof row.price100g === 'number'
        ? row.price100g
        : inputText(row.price100g === null ? '' : row.price100g);
    case 'revision':
      return row.revision;
    case 'valuesText':
      return inputText(row.valuesText);
    default:
      return inputText(row[field]);
  }
}

const HEADER_OF: Record<Field, string> = Object.fromEntries(
  TABS.find((t) => t.name === TAB)!.columns.map((c) => [
    c.field === 'values' ? 'valuesText' : c.field,
    c.header,
  ]),
) as Record<Field, string>;

const ALL_FIELDS = Object.keys(HEADER_OF) as Field[];

/** 豆の行を書くセルの組（列の番号は1始まり）。列が見つからない欄があれば例外 */
function cellsOf(headers: readonly string[], row: ProductSheetRow, fields: readonly Field[]) {
  return fields.map((f) => {
    const col = findColumn(headers, HEADER_OF[f]);
    if (col === null) throw new Error(`${TAB}タブに ${HEADER_OF[f]} の列がありません`);
    return { col: col + 1, value: cellOf(row, f) };
  });
}

/** 隣り合う列を1回の setValues にまとめて書く */
function writeCells(sheet: Sheet, row: number, cells: { col: number; value: unknown }[]): void {
  const sorted = [...cells].sort((a, b) => a.col - b.col);
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1]!.col === sorted[j]!.col + 1) j++;
    const run = sorted.slice(i, j + 1);
    sheet.getRange(row, run[0]!.col, 1, run.length).setValues([run.map((c) => c.value)]);
    i = j + 1;
  }
}

const parseRevision = (text: string | undefined): number => {
  const s = normalizeHeader(text ?? '');
  const n = /^\d+$/.test(s) ? Number(s) : 0;
  return Number.isSafeInteger(n) ? n : 0;
};

function getSheet(spreadsheet: Spreadsheet, name: string): Sheet {
  const sheet = spreadsheet.getSheetByName(name);
  if (!sheet) throw new Error(`${name}タブがありません`);
  return sheet;
}

/** ロックの中で読み直す、豆タブの ID と更新番号 */
function readIds(sheet: Sheet) {
  const table = readTable(sheet);
  const idKey = normalizeHeader(HEADER_OF.id);
  const revKey = normalizeHeader(HEADER_OF.revision);
  return {
    table,
    ids: table.rows.map((r) => r[idKey] ?? ''),
    revisions: table.rows.map((r) => parseRevision(r[revKey])),
  };
}

const lockOf = (): GoogleAppsScript.Lock.Lock => LockService.getScriptLock();

/** 保存を反映した後のタブに validateMenu を動かし、保存する行に関わる誤りだけを返す */
function errorsForRow(sheets: MenuSheets, id: string): ValidationError[] {
  return validateMenu(sheets).filter((e) => e.places.some((p) => p.rowId === id));
}

function withProducts(
  sheets: MenuSheets,
  rows: ProductSheetRow[],
  rowNumbers: number[],
): MenuSheets {
  return { ...sheets, products: { rows, rowNumbers } };
}

const read = (spreadsheet: Spreadsheet) => {
  const raw = collectRawMenuSheets(spreadsheet);
  return { raw, sheets: readMenuSheets(raw) };
};

// ---------------------------------------------------------------------------
// listProducts
// ---------------------------------------------------------------------------

const idHeader = (tab: string): string =>
  TABS.find((t) => t.name === tab)?.columns.find((c) => c.field === 'id')?.header ?? 'ID';

/** 空の ID に振った ID を書く。呼び出し元がロックを持っている */
function writeAssigned(
  spreadsheet: Spreadsheet,
  assigned: ReturnType<typeof assignMissingIds>,
): void {
  for (const a of assigned) {
    const sheet = getSheet(spreadsheet, a.tab);
    const headers = sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];
    const col = findHeaderIndex(headers, idHeader(a.tab));
    if (col < 0) throw new Error(`${a.tab}タブに ID の列がありません`);
    sheet.getRange(a.row, col + 1).setValue(a.id);
  }
}

function toProductRow(r: ProductSheetRow): ProductRow {
  const parsed = parseItemValues(r.valuesText);
  const { valuesText: _text, price100g, ...rest } = r;
  return {
    ...rest,
    price100g: typeof price100g === 'number' ? price100g : null,
    values: (parsed.ok ? parsed.values : {}) as Record<string, ItemValue>,
  };
}

const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

function listData(sheets: MenuSheets): Data<'listProducts'> {
  return {
    products: sheets.products.rows.map(toProductRow),
    items: sheets.items.rows.map((r): ItemRow => ({
      ...r,
      kind: r.kind as ItemKindLabel | '',
      display: r.display as ItemRow['display'],
      levels: num(r.levels),
    })),
    optionColumns: sheets.options.map((c): OptionColumn => ({
      item: c.item,
      options: c.options.map((o) => o.value),
      revision: c.revision,
    })),
    categories: sheets.categories.rows.map((r): CategoryRow => ({
      ...r,
      price100g: num(r.price100g),
    })),
  };
}

/** 豆の一覧と編集に要るものを1回で返す。空の ID があれば、短いロックの中で振ってから返す */
export function listProducts(ctx: ModuleContext): OpResult<Data<'listProducts'>> {
  const spreadsheet = ctx.spreadsheet;
  let { sheets } = read(spreadsheet);
  if (assignMissingIds(sheets, Math.random).length > 0) {
    const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () => {
      const fresh = read(spreadsheet).sheets;
      const assigned = assignMissingIds(fresh, Math.random);
      writeAssigned(spreadsheet, assigned);
      return applyIds(fresh, assigned);
    });
    if (!locked.ok) return busy();
    sheets = locked.value;
  }
  return { ok: true, data: listData(sheets) };
}

// ---------------------------------------------------------------------------
// saveProduct、setProductFlags
// ---------------------------------------------------------------------------

/** 保存する豆の行を作る（existing が null なら新しい行）。書くのは項目の値だけ、送られたキーを合わせる */
function nextRow(
  existing: ProductSheetRow | null,
  id: string,
  fields: ProductFields,
  itemIds: readonly string[],
): ProductSheetRow {
  const current = parseItemValues(existing?.valuesText ?? '');
  const valuesText = current.ok
    ? JSON.stringify(mergeItemValues(current.values, fields.values, itemIds))
    : (existing?.valuesText ?? '');
  return {
    id,
    visible: existing === null ? false : fields.visible,
    discontinued: fields.discontinued,
    soldOut: fields.soldOut,
    isNew: fields.isNew,
    category: fields.category,
    name: fields.name,
    icon: fields.icon,
    emoji: fields.emoji,
    tags: fields.tags,
    description: fields.description,
    price100g: fields.price100g,
    valuesText,
    revision: existing?.revision ?? 0,
  };
}

/** 保存先の豆を探し、更新番号を比べ、cells を書く。ロックの中で呼ぶ */
function updateRowLocked(
  spreadsheet: Spreadsheet,
  id: string,
  revision: number,
  row: ProductSheetRow,
  fields: readonly Field[],
): OpResult<{ id: string; revision: number; rewrittenTabs: [] }> {
  const sheet = getSheet(spreadsheet, TAB);
  const { table, ids, revisions } = readIds(sheet);
  const found = locateRow(TAB, ids, table.rowNumbers, id);
  if (found.type === 'invalid') return invalid(found.errors);
  const now = revisions[found.index] as number;
  if (now !== revision) return conflict({ [id]: now });
  const next = now + 1;
  writeCells(sheet, found.row, cellsOf(table.headers, { ...row, revision: next }, fields));
  return { ok: true, data: { id, revision: next, rewrittenTabs: [] } };
}

/** 保存先の行を探す（ロックの外）。見つからないか2行以上なら INVALID */
function findTarget(sheets: MenuSheets, id: string) {
  const found = locateRow(
    TAB,
    sheets.products.rows.map((r) => r.id),
    sheets.products.rowNumbers,
    id,
  );
  return found;
}

const UPDATE_FIELDS: Field[] = ALL_FIELDS.filter((f) => f !== 'id');

export function saveProduct(ctx: ModuleContext, args: unknown): OpResult<Data<'saveProduct'>> {
  if (!isObject(args)) return badRequest('args');
  const fields = readFields(args.fields);
  const isNew = args.id === null;
  if (fields === null) return badRequest('fields');
  if (isNew ? args.revision !== null : typeof args.id !== 'string' || !isRevision(args.revision)) {
    return badRequest('id and revision');
  }
  const spreadsheet = ctx.spreadsheet;
  const { raw, sheets } = read(spreadsheet);
  const itemIds = sheets.items.rows.map((r) => r.id).filter((v) => v !== '');
  const taken = new Set(sheets.products.rows.map((r) => r.id));
  let id = args.id as string | null;
  let existing: ProductSheetRow | null = null;
  let index = -1;
  if (id === null) {
    id = newId(taken);
  } else {
    const found = findTarget(sheets, id);
    if (found.type === 'invalid') return invalid(found.errors);
    index = found.index;
    existing = sheets.products.rows[index] as ProductSheetRow;
  }
  const row = nextRow(existing, id, fields, itemIds);
  const rows = [...sheets.products.rows];
  const rowNumbers = [...sheets.products.rowNumbers];
  if (existing === null) {
    rows.push(row);
    rowNumbers.push(raw.products.length + 1);
  } else rows[index] = row;
  const errors = errorsForRow(withProducts(sheets, rows, rowNumbers), id);
  if (errors.length > 0) return invalid(errors);

  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () => {
    if (existing !== null) {
      return updateRowLocked(spreadsheet, id, args.revision as number, row, UPDATE_FIELDS);
    }
    const sheet = getSheet(spreadsheet, TAB);
    const { table, ids } = readIds(sheet);
    const now = new Set(ids);
    let own = id;
    for (let i = 0; now.has(own); i++) {
      if (i >= MAX_REDRAWS) throw new Error('豆の ID を作り直しても重なった');
      own = newId(now);
    }
    const target = Math.max(sheet.getLastRow(), 1) + 1;
    ensureRows(sheet, target);
    writeCells(sheet, target, cellsOf(table.headers, { ...row, id: own, revision: 1 }, ALL_FIELDS));
    return { ok: true as const, data: { id: own, revision: 1, rewrittenTabs: [] as [] } };
  });
  return locked.ok ? locked.value : busy();
}

function newId(taken: ReadonlySet<string>): string {
  for (let i = 0; i < MAX_REDRAWS; i++) {
    const id = draw(Math.random, ID_PREFIXES[TAB]);
    if (!taken.has(id)) return id;
  }
  throw new Error('豆の ID を作り直しても重なった');
}

export function setProductFlags(
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'setProductFlags'>> {
  if (!isObject(args) || typeof args.id !== 'string' || !isRevision(args.revision)) {
    return badRequest('id and revision');
  }
  const flags = args.flags;
  if (
    !isObject(flags) ||
    !FLAG_KEYS.every((k) => flags[k] === undefined || typeof flags[k] === 'boolean')
  ) {
    return badRequest('flags');
  }
  const spreadsheet = ctx.spreadsheet;
  const { sheets } = read(spreadsheet);
  const found = findTarget(sheets, args.id);
  if (found.type === 'invalid') return invalid(found.errors);
  const existing = sheets.products.rows[found.index] as ProductSheetRow;
  const changed = FLAG_KEYS.filter((k) => typeof flags[k] === 'boolean');
  const row: ProductSheetRow = { ...existing };
  for (const k of changed) row[k] = flags[k] as boolean;
  const rows = [...sheets.products.rows];
  rows[found.index] = row;
  const errors = errorsForRow(withProducts(sheets, rows, [...sheets.products.rowNumbers]), args.id);
  if (errors.length > 0) return invalid(errors);
  const id = args.id;
  const revision = args.revision;
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () =>
    updateRowLocked(spreadsheet, id, revision, row, [...changed, 'revision']),
  );
  return locked.ok ? locked.value : busy();
}

// ---------------------------------------------------------------------------
// reorderRows
// ---------------------------------------------------------------------------

function readTargets(v: unknown): RowTarget[] | null {
  if (!Array.isArray(v)) return null;
  const out: RowTarget[] = [];
  for (const t of v) {
    if (!isObject(t) || typeof t.id !== 'string' || !isRevision(t.revision)) return null;
    out.push({ id: t.id, revision: t.revision });
  }
  return out;
}

export function reorderRows(ctx: ModuleContext, args: unknown): OpResult<Data<'reorderRows'>> {
  if (!isObject(args) || args.tab !== TAB) return badRequest('tab');
  const before = readTargets(args.before);
  const after =
    Array.isArray(args.after) && args.after.every((v) => typeof v === 'string')
      ? (args.after as string[])
      : null;
  if (before === null || after === null) return badRequest('before and after');
  if (checkReorder(before, before, after).type === 'bad') return badRequest('after');
  const spreadsheet = ctx.spreadsheet;
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Data<'reorderRows'>> => {
    const sheet = getSheet(spreadsheet, TAB);
    const last = sheet.getLastRow();
    const display =
      last < 1 ? [] : sheet.getRange(1, 1, last, sheet.getMaxColumns()).getDisplayValues();
    const products = readMenuSheets({ products: display } as unknown as RawMenuSheets).products;
    const current = products.rows.map((r) => ({ id: r.id, revision: r.revision }));
    const result = checkReorder(current, before, after);
    if (result.type === 'bad') return badRequest('after');
    if (result.type === 'conflict') return conflict(result.currentRevisions);
    const byId = new Map(
      products.rows.map((r, i) => [r.id, { row: r, at: products.rowNumbers[i] as number }]),
    );
    const headers = (display[0] ?? []).map((h) => String(h));
    // 管理する列のほかに、オーナーが足した列（メモなど）も、豆の行と一緒に動かす
    const managed = new Set(
      cellsOf(headers, products.rows[0] ?? ({} as ProductSheetRow), ALL_FIELDS).map((c) => c.col),
    );
    const width = sheet.getLastColumn();
    const area = sheet.getRange(1, 1, last, width);
    const values = area.getValues();
    const formulas = area.getFormulas();
    const extrasOf = (at: number) =>
      Array.from({ length: width }, (_, c) => c + 1)
        .filter((col) => !managed.has(col))
        .map((col) => {
          const formula = formulas[at - 1]?.[col - 1] ?? '';
          const value = values[at - 1]?.[col - 1] ?? '';
          return {
            col,
            value: formula !== '' ? formula : typeof value === 'string' ? inputText(value) : value,
          };
        });
    // 書き直す前に、動かす行の中身をすべて読んでおく
    const moves = result.order.map((id) => {
      const from = byId.get(id)!;
      return [...cellsOf(headers, from.row, ALL_FIELDS), ...extrasOf(from.at)];
    });
    moves.forEach((cells, i) => writeCells(sheet, products.rowNumbers[i] as number, cells));
    return { ok: true, data: { order: result.order } };
  });
  return locked.ok ? locked.value : busy();
}
