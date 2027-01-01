// 管理画面の保存の土台（タブに依らない。T4-8。#60。docs/to-be/spec/admin-api.md §2、§5.9、validation.md §3）。
// T4-10〜T4-13、T4-5、T4-6 が、タブの定義（`tabSpec`）を渡して使う。ロックを取るのは呼び出し元（`writeLocked`）で、
// 「Locked」の名前の関数はロックの中で呼ぶ。
import type { AdminRejection, RowTarget } from '../../shared/admin-api';
import { applyIds, assignMissingIds, draw } from '../../shared/menu/ids';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets } from '../../shared/menu/types';
import type { ValidationError } from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { ensureRows } from '../publish/publish';
import {
  findColumn,
  inputText,
  lastDataRowInValues,
  readSheetValues,
  tableFromValues,
} from '../sheets/io';
import { ID_PREFIXES, TABS, findHeaderIndex, normalizeHeader, type IdTab } from '../sheets/schema';
import { checkReorder, duplicateIdErrors, locateRow, type RowLookup } from './rows';

type Sheet = GoogleAppsScript.Spreadsheet.Sheet;
type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

export type OpResult<T> = { ok: true; data: T } | AdminRejection;

export const reject = (code: 'BUSY' | 'BAD_REQUEST', detail: string): AdminRejection => ({
  ok: false,
  code,
  detail,
});
export const invalid = (errors: ValidationError[]): AdminRejection => ({
  ok: false,
  code: 'INVALID',
  detail: 'validation failed',
  errors,
});
export const conflict = (currentRevisions: Record<string, number>): AdminRejection => ({
  ok: false,
  code: 'CONFLICT',
  detail: 'revision changed',
  currentRevisions,
});
export const busy = (): AdminRejection => reject('BUSY', 'lock not acquired');
export const badRequest = (what: string): AdminRejection =>
  reject('BAD_REQUEST', `bad args: ${what}`);

/** ロックを待つ時間。取れなければ BUSY（docs/to-be/spec/loader.md §9） */
export const LOCK_WAIT_MS = 10000;
const MAX_REDRAWS = 100;

/** 行の ID と更新番号の列の見出し（タブの定義から引く） */
export type TabSpec = {
  tab: IdTab;
  idHeader: string;
  revisionHeader: string;
  /** 空の行かの判定に使う列（更新番号を除く、タブの定義のすべての列） */
  fillColumns: { header: string; checkbox: boolean }[];
};

export function tabSpec(tab: IdTab): TabSpec {
  const columns = TABS.find((t) => t.name === tab)?.columns ?? [];
  const header = (field: string) => columns.find((c) => c.field === field)?.header;
  const idHeader = header('id');
  const revisionHeader = header('revision');
  if (idHeader === undefined || revisionHeader === undefined) {
    throw new Error(`${tab}タブの定義に ID か更新番号の列がありません`);
  }
  const fillColumns = columns
    .filter((c) => c.field !== 'revision')
    .map((c) => ({ header: normalizeHeader(c.header), checkbox: c.valueType === 'boolean' }));
  return { tab, idHeader, revisionHeader, fillColumns };
}

export function getSheet(spreadsheet: Spreadsheet, name: string): Sheet {
  const sheet = spreadsheet.getSheetByName(name);
  if (!sheet) throw new Error(`${name}タブがありません`);
  return sheet;
}

export const parseRevision = (text: string | undefined): number => {
  const s = normalizeHeader(text ?? '');
  const n = /^\d+$/.test(s) ? Number(s) : 0;
  return Number.isSafeInteger(n) ? n : 0;
};

/** 空の行（更新番号を除くすべての列が空。チェックボックスはオフ）か。readMenuSheets と同じ判定 */
export function isBlankRow(row: Record<string, string>, spec: TabSpec): boolean {
  return spec.fillColumns.every(({ header, checkbox }) => {
    const text = normalizeHeader(row[header] ?? '');
    return checkbox ? text.toUpperCase() !== 'TRUE' : text === '';
  });
}

/** ロックの中で読み直す、タブの ID と更新番号（空欄と数でない更新番号は 0）。空の行（メモだけの行を含む）は除く */
export function readIdTable(sheet: Sheet, spec: TabSpec) {
  const values = readSheetValues(sheet);
  const all = tableFromValues(values);
  const keep = all.rows.map((r) => !isBlankRow(r, spec));
  const table = {
    headers: all.headers,
    rows: all.rows.filter((_, i) => keep[i]),
    rowNumbers: all.rowNumbers.filter((_, i) => keep[i]),
  };
  const idKey = normalizeHeader(spec.idHeader);
  const revKey = normalizeHeader(spec.revisionHeader);
  return {
    values,
    table,
    ids: table.rows.map((r) => r[idKey] ?? ''),
    revisions: table.rows.map((r) => parseRevision(r[revKey])),
  };
}

/** 列の見出しから、書く列（1始まり）を探す。ないときは例外 */
export function columnOf(headers: readonly string[], header: string, tab: string): number {
  const col = findColumn(headers, header);
  if (col === null) throw new Error(`${tab}タブに ${header} の列がありません`);
  return col + 1;
}

/** 隣り合う列を1回の setValues にまとめて書く */
export function writeCells(
  sheet: Sheet,
  row: number,
  cells: readonly { col: number; value: unknown }[],
): void {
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

/** 新しい行の ID。同じタブの ID（taken）と重ならない */
export function newId(tab: IdTab, taken: ReadonlySet<string>): string {
  for (let i = 0; i < MAX_REDRAWS; i++) {
    const id = draw(Math.random, ID_PREFIXES[tab]);
    if (!taken.has(id)) return id;
  }
  throw new Error(`${tab}の ID を作り直しても重なった`);
}

export type WriteRow = (sheet: Sheet, row: number, headers: string[], revision: number) => void;

/** 保存先の行を ID で探し、更新番号を比べ、write で書く。ロックの中で呼ぶ */
export function updateRowLocked(
  spreadsheet: Spreadsheet,
  spec: TabSpec,
  id: string,
  revision: number,
  write: WriteRow,
): OpResult<{ id: string; revision: number; rewrittenTabs: [] }> {
  const sheet = getSheet(spreadsheet, spec.tab);
  const { table, ids, revisions } = readIdTable(sheet, spec);
  const found = locateRow(spec.tab, ids, table.rowNumbers, id);
  if (found.type === 'invalid') return invalid(found.errors);
  const now = revisions[found.index] as number;
  if (now !== revision) return conflict({ [id]: now });
  const next = now + 1;
  write(sheet, found.row, table.headers, next);
  return { ok: true, data: { id, revision: next, rewrittenTabs: [] } };
}

/** 行の番号の行を、下の行から、続いた範囲ごとに消す（消した後に、残りの行の番号が変わらない）。ロックの中で呼ぶ */
export function deleteSheetRows(sheet: Sheet, numbers: readonly number[]): void {
  const rows = [...numbers].sort((a, b) => b - a);
  for (let i = 0; i < rows.length;) {
    let j = i;
    while (rows[j + 1] === (rows[j] as number) - 1) j++;
    sheet.deleteRows(rows[j] as number, j - i + 1);
    i = j + 1;
  }
}

/**
 * 行をまとめて消す。すべての行が1行ずつあり、更新番号が一致するときだけ消し、1つでも違えば1つも消さない。
 * ロックの中で呼ぶ
 */
export function deleteRowsLocked(
  spreadsheet: Spreadsheet,
  spec: TabSpec,
  targets: readonly RowTarget[],
): OpResult<{ ids: string[] }> {
  const sheet = getSheet(spreadsheet, spec.tab);
  const { table, ids, revisions } = readIdTable(sheet, spec);
  const found = targets.map((t) => ({
    ...t,
    at: locateRow(spec.tab, ids, table.rowNumbers, t.id),
  }));
  const errors = found.flatMap((f) => (f.at.type === 'invalid' ? f.at.errors : []));
  if (errors.length > 0) return invalid(errors);
  const now = found.map((f) => {
    const at = f.at as Extract<RowLookup, { type: 'found' }>;
    return { id: f.id, sent: f.revision, row: at.row, revision: revisions[at.index] as number };
  });
  const changed = now.filter((n) => n.revision !== n.sent);
  if (changed.length > 0)
    return conflict(Object.fromEntries(changed.map((n) => [n.id, n.revision])));
  deleteSheetRows(
    sheet,
    now.map((n) => n.row),
  );
  return { ok: true, data: { ids: targets.map((t) => t.id) } };
}

/** 表示の値（1行目が見出しの2次元配列）から、新しい行を足す行番号を返す（チェックボックスのオフを除き、メモの列を含むいずれかの列に値がある最後の行のすぐ下。データがないときは 2） */
export const nextRowFromValues = (
  values: readonly (readonly unknown[])[],
  spec: TabSpec,
): number => {
  const checkboxes = spec.fillColumns.filter((c) => c.checkbox).map((c) => c.header);
  return Math.max(lastDataRowInValues(values, checkboxes), 1) + 1;
};

/** 新しい行を最後に足す。ロックの中で ID の重なりを確認し、重なっていれば作り直す。ロックの中で呼ぶ */
export function appendRowLocked(
  spreadsheet: Spreadsheet,
  spec: TabSpec,
  firstId: string,
  write: (sheet: Sheet, row: number, headers: string[], id: string) => void,
): { id: string; revision: 1; rewrittenTabs: [] } {
  const sheet = getSheet(spreadsheet, spec.tab);
  const { values, table, ids } = readIdTable(sheet, spec);
  const taken = new Set(ids);
  const id = taken.has(firstId) ? newId(spec.tab, taken) : firstId;
  const row = nextRowFromValues(values, spec);
  ensureRows(sheet, row);
  write(sheet, row, table.headers, id);
  return { id, revision: 1, rewrittenTabs: [] };
}

/** 空の ID に ID を振って書き、振った後の内容を返す。読み直しはロックの中で行う（呼び出し元がロックを持つ） */
export function fillEmptyIdsLocked(spreadsheet: Spreadsheet): MenuSheets {
  const fresh = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const assigned = assignMissingIds(fresh, Math.random);
  for (const a of assigned) {
    const sheet = getSheet(spreadsheet, a.tab);
    const headers = sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];
    const col = findHeaderIndex(headers, tabSpec(a.tab).idHeader);
    if (col < 0) throw new Error(`${a.tab}タブに ID の列がありません`);
    sheet.getRange(a.row, col + 1).setValue(a.id);
  }
  return applyIds(fresh, assigned);
}

// ---------------------------------------------------------------------------
// 並び替え
// ---------------------------------------------------------------------------

const isFormula = (f: string | null | undefined): f is string =>
  f !== undefined && f !== null && f !== '';

/** 数式の列は R1C1 形式で書き直すので、値の配列には空の文字を置く */
const asWritable = (value: unknown): unknown =>
  typeof value === 'string' ? inputText(value) : value;

/**
 * 行の中身（そのタブの最後の列までのすべての列の値、数式、背景色、ノート）を、行の位置を入れ替えて書き直す。
 * order[i] は、行 rows[i] に移す行の番号。rows は昇順。ほかの書式は動かさない。ロックの中で呼ぶ。
 * 値は表示でなく生の値（getValues）で読み、文字は inputText で、数、真偽、日付はそのまま書く。
 */
export function moveRowContents(
  sheet: Sheet,
  rows: readonly number[],
  order: readonly number[],
): void {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (first === undefined || last === undefined) return;
  const width = Math.max(sheet.getLastColumn(), 1);
  const area = sheet.getRange(first, 1, last - first + 1, width);
  const values = area.getValues();
  const formulas = area.getFormulasR1C1();
  const backgrounds = area.getBackgrounds();
  const notes = area.getNotes();
  const at = (row: number) => row - first;
  const slot = new Map<number, number>(rows.map((r, i) => [r, order[i] as number]));
  const sourceOf = (row: number) => at(slot.get(row) ?? row);
  const pick = <T>(grid: T[][]) => grid.map((_, i) => grid[sourceOf(first + i)] as T[]);
  const moved = {
    formulas: pick(formulas),
    backgrounds: pick(backgrounds),
    notes: pick(notes),
  };
  const nextValues = pick(values).map((row, i) =>
    row.map((v, c) => ((moved.formulas[i] as string[])[c] !== '' ? '' : asWritable(v))),
  );
  area.setValues(nextValues);
  // 式は、式のあるセルが列方向に続く範囲ごとに、まとめて書く。式のない範囲には書かない
  for (let c = 0; c < width; c++) {
    let i = 0;
    while (i < moved.formulas.length) {
      if (!isFormula(moved.formulas[i]?.[c])) {
        i++;
        continue;
      }
      let j = i;
      while (j + 1 < moved.formulas.length && isFormula(moved.formulas[j + 1]?.[c])) j++;
      const run = moved.formulas.slice(i, j + 1).map((row) => [row[c] as string]);
      sheet.getRange(first + i, c + 1, run.length, 1).setFormulasR1C1(run);
      i = j + 1;
    }
  }
  area.setBackgrounds(moved.backgrounds);
  area.setNotes(moved.notes.map((row) => row.map((n) => (n === '' ? null : n))));
}

/** 並び替え。今のタブの ID の重なり、並びと更新番号の照合をしてから、行を移す。ロックの中で呼ぶ */
export function reorderLocked(
  spreadsheet: Spreadsheet,
  spec: TabSpec,
  before: readonly RowTarget[],
  after: readonly string[],
): OpResult<{ order: string[] }> {
  const sheet = getSheet(spreadsheet, spec.tab);
  const { table, ids, revisions } = readIdTable(sheet, spec);
  const duplicated = duplicateIdErrors(spec.tab, ids, table.rowNumbers);
  if (duplicated.length > 0) return invalid(duplicated);
  const current = ids.map((id, i) => ({ id, revision: revisions[i] as number }));
  const result = checkReorder(current, before, after);
  if (result.type === 'bad') return badRequest('after');
  if (result.type === 'conflict') return conflict(result.currentRevisions);
  const rowOf = new Map(ids.map((id, i) => [id, table.rowNumbers[i] as number]));
  moveRowContents(
    sheet,
    table.rowNumbers,
    result.order.map((id) => rowOf.get(id) as number),
  );
  return { ok: true, data: { order: result.order } };
}
