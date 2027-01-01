// 表示設定の操作（T4-5。#30。docs/to-be/spec/admin-api.md §5.8、§5.9、validation.md §2.5、§3）。保存の土台は base.ts と rows.ts に置く。
// 項目の名前を変えた保存は、同じロックの中で、その名前を使う選択肢の列、区分け、絞り込み、並べ替えの行も書き換える（設計書 §2.0）。豆タブは書き換えない。
// 項目の削除は、その名前を使う選択肢の列、区分け、無効の絞り込みと並べ替えの行も消す。種類と段階の数は固定し、出し方はサーバーが決める。
// 選択肢の名前の変更と削除は、同じロックの中で、豆の項目の値も書き換える。判断は純粋関数に分け、GAS の API を呼ぶ部分は薄くする。
import type { ModuleContext } from '../../loader/contract';
import type { ItemDefinitionFields, ModuleOpMap, RowTarget } from '../../shared/admin-api';
import { rowHead, rowTarget } from '../../shared/menu/error-texts';
import { assignMissingIds } from '../../shared/menu/ids';
import { parseItemValues } from '../../shared/menu/item-values';
import { readMenuSheets } from '../../shared/menu/read';
import type { ItemSheetRow, MenuSheets, SheetRows } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type {
  BandRow,
  FilterRow,
  ItemKindLabel,
  ItemRow,
  OptionColumn,
  SortRow,
  TextRow,
  ValidatedTab,
  ValidationError,
} from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { inputText, readTable } from '../sheets/io';
import {
  FILTER_BUILTIN_TARGETS,
  ITEM_KINDS,
  ITEM_LAYOUTS,
  MENU_TABS,
  SORT_BUILTIN_TARGETS,
  TABS,
  normalizeHeader,
  type IdTab,
} from '../sheets/schema';
import {
  LOCK_WAIT_MS,
  appendRowLocked,
  nextRowFromValues,
  badRequest,
  busy,
  columnOf,
  conflict,
  deleteSheetRows,
  fillEmptyIdsLocked,
  getSheet,
  invalid,
  newId,
  parseRevision,
  tabSpec,
  updateRowLocked,
  writeCells,
  type OpResult,
  type TabSpec,
} from './base';
import { writeFields } from './categories';
import { writeLocked } from './locked-write';
import {
  duplicateResolution,
  locateRow,
  locateRowByName,
  notFoundError,
  targetError,
} from './rows';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];

const lockOf = (): GoogleAppsScript.Lock.Lock => LockService.getScriptLock();
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isRevision = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isNumberOrNull = (v: unknown): boolean =>
  v === null || (typeof v === 'number' && Number.isFinite(v));
const isString = (v: unknown): v is string => typeof v === 'string';
const same = (a: string, b: string): boolean => normalizeHeader(a) === normalizeHeader(b);

const SCALE: ItemKindLabel = '段階評価';
const OPTION_KINDS: readonly string[] = ['選択式（単一選択）', '選択式（複数選択）'];

// ---------------------------------------------------------------------------
// 純粋関数
// ---------------------------------------------------------------------------

/** 選択式の項目（選択肢タブに列が要る種類）か */
export const needsOptionColumn = (kind: string): boolean => OPTION_KINDS.includes(kind);

export type ItemRenameTargets = {
  /** 選択肢タブの列の番号。なければ null */
  optionColumn: number | null;
  bands: number[];
  filters: number[];
  sorts: number[];
};

const rowsWhere = <R>(sheet: SheetRows<R>, test: (r: R) => boolean): number[] =>
  sheet.rowNumbers.filter((_, i) => test(sheet.rows[i] as R));

/**
 * その項目名を使う、選択肢タブの列と、区分け、絞り込み、並べ替えの行の番号。名前の前後の空白は、読み取りと同じに無視する。
 * 組み込みの候補を指す絞り込みと並べ替え、グループの名前でもある名前の絞り込みは、項目を指していないので含めない。
 */
export function itemRenameTargets(sheets: MenuSheets, from: string): ItemRenameTargets {
  const named = (list: readonly string[]) => list.some((v) => same(v, from));
  const filtersElsewhere =
    named(FILTER_BUILTIN_TARGETS) ||
    sheets.items.rows.some((r) => r.kind === SCALE && same(r.group, from));
  return {
    optionColumn: sheets.options.find((c) => same(c.item, from))?.columnNumber ?? null,
    bands: rowsWhere(sheets.bands, (r) => same(r.item, from)),
    filters: filtersElsewhere ? [] : rowsWhere(sheets.filters, (r) => same(r.target, from)),
    sorts: named(SORT_BUILTIN_TARGETS) ? [] : rowsWhere(sheets.sorts, (r) => same(r.target, from)),
  };
}

/**
 * 項目の名前の変更で、ほかのタブも書き換えるか。元の名前が空のときと、同じ名前の項目の行がほかにもあるときは、
 * ほかのタブはそちらを指し続けるか、何も指していないので、書き換えない。
 */
export function rewritesOthers(
  items: SheetRows<ItemSheetRow>,
  rowId: string,
  from: string,
): boolean {
  return (
    normalizeHeader(from) !== '' && !items.rows.some((r) => r.id !== rowId && same(r.name, from))
  );
}

/**
 * 項目の名前の変更で、見出しも新しい項目名にする絞り込みの行の番号。項目を指す絞り込みのうち、見出しが元の項目名と同じ行。
 * ほかの絞り込みの見出しが新しい項目名と同じときは、見出しが重なるので変えない。
 */
export function syncedLabelRows(
  filters: SheetRows<FilterRow>,
  targetRows: readonly number[],
  from: string,
  to: string,
): number[] {
  const rows = rowsWhere(filters, (r) => same(r.label, from)).filter((n) => targetRows.includes(n));
  const taken = filters.rows.some(
    (r, i) => !rows.includes(filters.rowNumbers[i]!) && same(r.label, to),
  );
  return taken ? [] : rows;
}

// --- 項目の定義 ---

const isKind = (v: string): v is ItemKindLabel => (ITEM_KINDS as readonly string[]).includes(v);
const isLevels = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 3 && v <= 10;

export type ItemToSave = {
  row: Omit<ItemSheetRow, 'id' | 'revision'>;
  /** 固定した欄のうち、変えようとした欄 */
  fixed: ('kind' | 'levels')[];
  /** 空か不正な種類、段階の数を直す保存か */
  repair: boolean;
};

const NO_LAYOUT = { display: '', group: '', onCard: false, onDetail: false };

/**
 * 保存する項目の行。既存の項目の種類と段階の数は固定し、出し方は今の値を残す。
 * 新しい項目と、種類が空か候補にない項目は、種類ごとの固定の出し方にする。
 */
export function itemToSave(
  existing: ItemSheetRow | null,
  fields: ItemDefinitionFields,
): ItemToSave {
  const { name, endLow, endHigh } = fields;
  const kind = normalizeHeader(fields.kind);
  if (existing === null || !isKind(existing.kind)) {
    const levels = kind === SCALE ? fields.levels : null;
    const layout = isKind(kind) ? ITEM_LAYOUTS[kind] : NO_LAYOUT;
    return {
      row: { name, kind, levels, endLow, endHigh, ...layout },
      fixed: [],
      repair: existing !== null,
    };
  }
  const scale = existing.kind === SCALE;
  const repair = scale && !isLevels(existing.levels);
  const fixed: ItemToSave['fixed'] = [];
  if (kind !== existing.kind) fixed.push('kind');
  if (scale && !repair && fields.levels !== existing.levels) fixed.push('levels');
  const { display, group, onCard, onDetail } = existing;
  return {
    row: {
      name,
      kind: existing.kind,
      levels: repair ? fields.levels : existing.levels,
      endLow,
      endHigh,
      display,
      group,
      onCard,
      onDetail,
    },
    fixed,
    repair,
  };
}

// --- 項目の削除 ---

export type ItemDeletion =
  | { type: 'inUse'; content: string }
  | { type: 'ok'; columns: number[]; bands: number[]; filters: number[]; sorts: number[] };

/** 項目の行（index）の削除で、一緒に消すもの。消せないときは、その理由の文 */
export function planItemDeletion(sheets: MenuSheets, index: number): ItemDeletion {
  const item = sheets.items.rows[index]!;
  const name = normalizeHeader(item.name);
  const others = {
    rows: sheets.items.rows.filter((_, i) => i !== index),
    rowNumbers: sheets.items.rowNumbers.filter((_, i) => i !== index),
  };
  // 同じ名前の項目がほかにもあるときは、参照はそちらに残る
  const owns = rewritesOthers(sheets.items, item.id, name);
  const refs = owns
    ? itemRenameTargets({ ...sheets, items: others }, name)
    : { bands: [], filters: [], sorts: [] };
  const columns = owns
    ? sheets.options.filter((c) => same(c.item, name)).map((c) => c.columnNumber)
    : [];

  // グループの最後の1件を消すと、グループを指す絞り込みの対象がなくなる
  const group = item.kind === SCALE ? normalizeHeader(item.group) : '';
  const lastOfGroup =
    group !== '' &&
    !FILTER_BUILTIN_TARGETS.some((b) => same(b, group)) &&
    !others.rows.some((r) => same(r.name, group) || (r.kind === SCALE && same(r.group, group)));
  const groupFilters = lastOfGroup ? rowsWhere(sheets.filters, (r) => same(r.target, group)) : [];

  const enabled = <R extends { enabled: boolean }>(sheet: SheetRows<R>, rows: readonly number[]) =>
    rows.some((n) => sheet.rows[sheet.rowNumbers.indexOf(n)]!.enabled);
  const uses = [
    ...(enabled(sheets.filters, refs.filters) ? [MENU_TABS.filters] : []),
    ...(enabled(sheets.sorts, refs.sorts) ? [MENU_TABS.sorts] : []),
  ];
  if (uses.length > 0) {
    return { type: 'inUse', content: `注文アプリの${uses.join('と')}で使っているので、消せません` };
  }
  if (enabled(sheets.filters, groupFilters)) {
    return {
      type: 'inUse',
      content: `${MENU_TABS.filters}『${group}』に使う最後の項目なので、消せません`,
    };
  }
  return {
    type: 'ok',
    columns,
    bands: refs.bands,
    filters: [...new Set([...refs.filters, ...groupFilters])],
    sorts: refs.sorts,
  };
}

/** グループの名前の変更で書き換える、項目の行と絞り込みの行の番号 */
export function groupRenameTargets(
  items: SheetRows<ItemSheetRow>,
  filters: SheetRows<FilterRow>,
  from: string,
): { items: number[]; filters: number[] } {
  return {
    items: rowsWhere(items, (r) => same(r.group, from)),
    filters: rowsWhere(filters, (r) => same(r.target, from)),
  };
}

export type OptionDiff = { renames: { from: string; to: string }[]; removed: string[] };

/** 候補の保存の差分。名前を変えた候補と、消した候補（今の候補のうち、どの previousName にも出ないもの） */
export function diffOptions(
  current: readonly string[],
  next: readonly { name: string; previousName: string | null }[],
): OptionDiff {
  return {
    renames: next.flatMap((n) =>
      n.previousName !== null && n.previousName !== n.name
        ? [{ from: n.previousName, to: n.name }]
        : [],
    ),
    removed: current.filter((c) => !next.some((n) => n.previousName === c)),
  };
}

const hasOwn = (target: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(target, key);
const setOwn = (target: Record<string, unknown>, key: string, value: unknown): void => {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
};

/**
 * 豆の項目の値のうち、その項目の候補を、名前の変更と削除に合わせて書き換える。変わらないときは null。
 * 配列の各文字は、前後の空白を取り除いて候補と比べる。
 */
export function rewriteOptionValues(
  current: Readonly<Record<string, unknown>>,
  itemId: string,
  renames: readonly { from: string; to: string }[],
  removed: readonly string[],
): Record<string, unknown> | null {
  if (!hasOwn(current, itemId)) return null;
  const value = current[itemId];
  if (!Array.isArray(value)) return null;
  let changed = false;
  const next: unknown[] = [];
  for (const el of value) {
    if (typeof el !== 'string') {
      next.push(el);
      continue;
    }
    const name = normalizeHeader(el);
    if (removed.includes(name)) {
      changed = true;
      continue;
    }
    const rename = renames.find((r) => r.from === name);
    if (rename !== undefined) {
      changed = true;
      next.push(rename.to);
    } else next.push(el);
  }
  if (!changed) return null;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(current)) setOwn(out, key, current[key]);
  setOwn(out, itemId, next);
  return out;
}

// ---------------------------------------------------------------------------
// getDisplaySettings
// ---------------------------------------------------------------------------

const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

function displayData(sheets: MenuSheets): Data<'getDisplaySettings'> {
  return {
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
    bands: sheets.bands.rows.map((r): BandRow => ({ ...r, from: num(r.from), to: num(r.to) })),
    filters: [...sheets.filters.rows],
    sorts: sheets.sorts.rows.map((r): SortRow => ({
      ...r,
      direction: r.direction as SortRow['direction'],
    })),
    texts: [...sheets.texts.rows] as TextRow[],
  };
}

/** 表示設定の画面に要るものを1回で返す。空の ID があれば、短いロックの中で振ってから返す */
export function getDisplaySettings(ctx: ModuleContext): OpResult<Data<'getDisplaySettings'>> {
  const spreadsheet = ctx.spreadsheet;
  let sheets = readMenuSheets(collectRawMenuSheets(spreadsheet));
  if (assignMissingIds(sheets, Math.random).length > 0) {
    const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () => fillEmptyIdsLocked(spreadsheet));
    if (!locked.ok) return busy();
    sheets = locked.value;
  }
  return { ok: true, data: displayData(sheets) };
}

// ---------------------------------------------------------------------------
// シートの読み書き（ロックの中で呼ぶ）
// ---------------------------------------------------------------------------

const headerRowOf = (sheet: GoogleAppsScript.Spreadsheet.Sheet): string[] =>
  sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];

const headerOfField = (tab: string, field: string): string => {
  const h = TABS.find((t) => t.name === tab)?.columns.find((c) => c.field === field)?.header;
  if (h === undefined) throw new Error(`${tab}タブの定義に ${field} の列がありません`);
  return h;
};

type Plan = { tabs: ValidatedTab[]; apply: () => void };

/** 行の番号の行の1つの欄を新しい値にし、更新番号を1上げる書き込みを用意する（列がなければ、何も書く前に例外） */
function planRewriteColumn(
  spreadsheet: Spreadsheet,
  tab: IdTab,
  field: string,
  rows: readonly { row: number; revision: number }[],
  value: string,
): () => void {
  const sheet = getSheet(spreadsheet, tab);
  const headers = headerRowOf(sheet);
  const col = columnOf(headers, headerOfField(tab, field), tab);
  const revCol = columnOf(headers, tabSpec(tab).revisionHeader, tab);
  return () => {
    for (const r of rows) {
      writeCells(sheet, r.row, [
        { col, value: inputText(value) },
        { col: revCol, value: r.revision + 1 },
      ]);
    }
  };
}

const withRevisions = <R extends { revision: number }>(
  sheet: SheetRows<R>,
  rowNumbers: readonly number[],
) =>
  rowNumbers.map((row) => ({
    row,
    revision: (sheet.rows[sheet.rowNumbers.indexOf(row)] as R).revision,
  }));

/** 項目の名前の変更で書き換える、選択肢タブの列、区分け、絞り込み、並べ替えの行を、ロックの中で読み直して用意する */
function planItemRename(spreadsheet: Spreadsheet, from: string, to: string): Plan {
  const fresh = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const targets = itemRenameTargets(fresh, from);
  const tabs: ValidatedTab[] = [];
  const steps: (() => void)[] = [];
  const column = fresh.options.find((c) => c.columnNumber === targets.optionColumn);
  if (column !== undefined) {
    const sheet = getSheet(spreadsheet, MENU_TABS.options);
    tabs.push(MENU_TABS.options);
    steps.push(() => {
      sheet.getRange(1, column.columnNumber).setValue(inputText(to));
      sheet.getRange(2, column.columnNumber).setValue(column.revision + 1);
    });
  }
  const others = [
    [MENU_TABS.bands, 'item', fresh.bands, targets.bands],
    [MENU_TABS.filters, 'target', fresh.filters, targets.filters],
    [MENU_TABS.sorts, 'target', fresh.sorts, targets.sorts],
  ] as const;
  for (const [tab, field, sheet, rows] of others) {
    if (rows.length === 0) continue;
    tabs.push(tab);
    steps.push(
      planRewriteColumn(
        spreadsheet,
        tab,
        field,
        withRevisions(sheet as SheetRows<{ revision: number }>, rows),
        to,
      ),
    );
  }
  const labels = syncedLabelRows(fresh.filters, targets.filters, from, to);
  if (labels.length > 0) {
    const sheet = getSheet(spreadsheet, MENU_TABS.filters);
    const header = headerOfField(MENU_TABS.filters, 'label');
    const col = columnOf(headerRowOf(sheet), header, MENU_TABS.filters);
    steps.push(() => {
      for (const row of labels) writeCells(sheet, row, [{ col, value: inputText(to) }]);
    });
  }
  return { tabs, apply: () => steps.forEach((s) => s()) };
}

/** 選択肢タブの右に、更新番号 1 の新しい列を足す */
function addOptionColumnLocked(spreadsheet: Spreadsheet, name: string): void {
  const sheet = getSheet(spreadsheet, MENU_TABS.options);
  const headers = headerRowOf(sheet);
  const last = headers.reduce((n, h, i) => (normalizeHeader(String(h)) === '' ? n : i + 1), 0);
  const col = last + 1;
  // 最後の列より右に書くと例外になり得る（未確認）ので、先に列を足す
  if (col > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), 1);
  writeCells(sheet, 1, [{ col, value: inputText(name) }]);
  sheet.getRange(2, col).setValue(1);
}

// ---------------------------------------------------------------------------
// 項目、区分け、絞り込み、並べ替えの保存
// ---------------------------------------------------------------------------

type Kind = {
  tab: IdTab;
  key: 'items' | 'bands' | 'filters' | 'sorts';
  spec: TabSpec;
  read: (v: unknown) => Record<string, unknown> | null;
};

const kindOf = (
  tab: IdTab,
  key: Kind['key'],
  test: (v: Record<string, unknown>) => boolean,
): Kind => ({
  tab,
  key,
  spec: tabSpec(tab),
  read: (v) => (isObject(v) && test(v) ? v : null),
});

const ITEM_KIND = kindOf(
  MENU_TABS.items,
  'items',
  (v) =>
    ['name', 'kind', 'endLow', 'endHigh'].every((k) => isString(v[k])) && isNumberOrNull(v.levels),
);
const BAND_KIND = kindOf(
  MENU_TABS.bands,
  'bands',
  (v) => isString(v.item) && isString(v.name) && isNumberOrNull(v.from) && isNumberOrNull(v.to),
);
const FILTER_KIND = kindOf(
  MENU_TABS.filters,
  'filters',
  (v) => isString(v.label) && isString(v.target) && typeof v.enabled === 'boolean',
);
const SORT_KIND = kindOf(
  MENU_TABS.sorts,
  'sorts',
  (v) =>
    isString(v.label) &&
    isString(v.target) &&
    isString(v.direction) &&
    typeof v.enabled === 'boolean',
);

type Saved = Data<'saveItem'>;

/** 保存する項目の行の誤り（管理画面の保存だけの確認。validation.md §3） */
function itemError(
  row: number,
  id: string,
  name: string,
  field: 'name' | 'kind' | 'levels',
  content: string,
): ValidationError {
  const tab = MENU_TABS.items;
  const column = headerOfField(tab, field);
  const named = normalizeHeader(name);
  return {
    tab,
    places: [{ row, rowId: id }],
    column,
    message: `${rowHead(tab, row, named)}${named === '' ? ' ' : ''}${content}`,
    target: rowTarget(tab, named, column),
    content,
  };
}

/** 参照の行（区分け、絞り込み、並べ替え）の誤りが、修復の後に増えるか。場所と欄で比べる（名前の変更で文は変わる） */
function addedReferenceErrors(before: MenuSheets, after: MenuSheets): ValidationError[] {
  const referencing: readonly ValidatedTab[] = [
    MENU_TABS.bands,
    MENU_TABS.filters,
    MENU_TABS.sorts,
  ];
  const errorsOf = (s: MenuSheets) => validateMenu(s).filter((e) => referencing.includes(e.tab));
  const key = (e: ValidationError) =>
    `${e.tab}\u0000${e.places.map((p) => p.row).join(',')}\u0000${e.column}`;
  const known = new Set(errorsOf(before).map(key));
  return errorsOf(after).filter((e) => !known.has(key(e)));
}

/** 項目の名前を変えた後の、区分け、絞り込み、並べ替え（検証用） */
function renamedReferences(sheets: MenuSheets, from: string, to: string): MenuSheets {
  const targets = itemRenameTargets(sheets, from);
  const renamed = <R>(sheet: SheetRows<R>, rows: readonly number[], patch: Partial<R>) => ({
    rows: sheet.rows.map((r, i) => (rows.includes(sheet.rowNumbers[i]!) ? { ...r, ...patch } : r)),
    rowNumbers: sheet.rowNumbers,
  });
  return {
    ...sheets,
    bands: renamed(sheets.bands, targets.bands, { item: to }),
    filters: renamed(sheets.filters, targets.filters, { target: to }),
    sorts: renamed(sheets.sorts, targets.sorts, { target: to }),
  };
}

function saveRow(ctx: ModuleContext, args: unknown, kind: Kind): OpResult<Saved> {
  if (!isObject(args)) return badRequest('args');
  const fields = kind.read(args.fields);
  const isNew = args.id === null;
  if (fields === null) return badRequest('fields');
  if (isNew ? args.revision !== null : !isString(args.id) || !isRevision(args.revision)) {
    return badRequest('id and revision');
  }
  const spreadsheet = ctx.spreadsheet;
  const raw = collectRawMenuSheets(spreadsheet);
  const sheets = readMenuSheets(raw);
  const current = sheets[kind.key] as SheetRows<{ id: string; revision: number; name?: string }>;
  let id = args.id as string | null;
  let index = -1;
  if (id === null) {
    id = newId(kind.tab, new Set(current.rows.map((r) => r.id)));
  } else {
    const found = locateRow(
      kind.tab,
      current.rows.map((r) => r.id),
      current.rowNumbers,
      id,
    );
    if (found.type === 'invalid') return invalid(found.errors);
    index = found.index;
  }
  const existing = index >= 0 ? current.rows[index]! : null;
  const isItem = kind.key === 'items';
  const item = isItem
    ? itemToSave(existing as ItemSheetRow | null, fields as ItemDefinitionFields)
    : null;
  if (item !== null && item.fixed.length > 0) {
    return invalid(
      item.fixed.map((field) =>
        itemError(
          current.rowNumbers[index]!,
          id as string,
          String(existing!.name),
          field,
          `${headerOfField(MENU_TABS.items, field)}は変更できません`,
        ),
      ),
    );
  }
  const values: Record<string, unknown> = item?.row ?? fields;
  const row = { ...values, id, revision: existing?.revision ?? 0 };
  const rows = [...current.rows];
  const rowNumbers = [...current.rowNumbers];
  if (existing === null) {
    rows.push(row);
    rowNumbers.push(nextRowFromValues(raw[kind.key], kind.spec));
  } else rows[index] = row;
  const after = { ...sheets, [kind.key]: { rows, rowNumbers } } as MenuSheets;
  const targetId = id;
  const errors = validateMenu(after).filter(
    (e) => e.tab === kind.tab && e.places.some((p) => p.rowId === targetId),
  );
  const oldName = existing?.name === undefined ? '' : normalizeHeader(existing.name);
  const newName = normalizeHeader(String(fields.name));
  const renamed =
    isItem &&
    existing !== null &&
    oldName !== newName &&
    rewritesOthers(sheets.items, targetId, oldName);
  // グループの名前と同じ項目名にすると、誤りはほかの項目の行に出て公開が止まるので、ここで確認する
  if (
    isItem &&
    (existing === null || oldName !== newName) &&
    sheets.items.rows.some(
      (r) => r.id !== targetId && r.kind === SCALE && newName !== '' && same(r.group, newName),
    )
  ) {
    const at = rowNumbers[existing === null ? rowNumbers.length - 1 : index]!;
    errors.push(
      itemError(at, targetId, newName, 'name', `項目名『${newName}』が、グループの名前と同じです`),
    );
  }
  if (item?.repair) {
    const renamedAfter = renamed ? renamedReferences(after, oldName, newName) : after;
    errors.push(...addedReferenceErrors(sheets, renamedAfter));
  }
  if (errors.length > 0) return invalid(errors);
  // 自分の列を持つ項目の名前を、項目のない列と同じ名前に変えると、列が重なる。自分の列を持たない項目は、その列を使い回す
  const columnsNamed = (name: string) => sheets.options.filter((c) => same(c.item, name));
  const ownColumns = isItem && existing !== null ? columnsNamed(oldName).length : 0;
  if (ownColumns > 0 && oldName !== newName && columnsNamed(newName).length > 0) {
    return invalid([duplicatedColumnError(newName, columnsNamed(newName).length + ownColumns)]);
  }
  // 保存した後の種類が選択式で、その項目名の列がなければ列を作る（名前を変えるときは、列の名前も変わった後で見る）
  const addColumn =
    isItem &&
    needsOptionColumn(String(values.kind)) &&
    columnsNamed(newName).length + (renamed ? columnsNamed(oldName).length : 0) === 0;

  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Saved> => {
    if (existing === null) {
      const data = appendRowLocked(spreadsheet, kind.spec, targetId, (sheet, at, headers, own) => {
        writeFields(kind.tab, sheet, at, headers, { ...row, id: own, revision: 1 }, false);
        if (addColumn) addOptionColumnLocked(spreadsheet, String(fields.name));
      });
      return { ok: true, data: { ...data, rewrittenTabs: addColumn ? [MENU_TABS.options] : [] } };
    }
    let tabs: ValidatedTab[] = [];
    const res = updateRowLocked(
      spreadsheet,
      kind.spec,
      targetId,
      args.revision as number,
      (sheet, at, headers, revision) => {
        const plan = renamed ? planItemRename(spreadsheet, oldName, String(fields.name)) : null;
        writeFields(kind.tab, sheet, at, headers, { ...row, revision }, true);
        plan?.apply();
        if (addColumn) addOptionColumnLocked(spreadsheet, String(fields.name));
        tabs = addColumn ? [MENU_TABS.options, ...(plan?.tabs ?? [])] : (plan?.tabs ?? []);
      },
    );
    return res.ok ? { ok: true, data: { ...res.data, rewrittenTabs: tabs } } : res;
  });
  return locked.ok ? locked.value : busy();
}

export const saveItem = (ctx: ModuleContext, args: unknown): OpResult<Data<'saveItem'>> =>
  saveRow(ctx, args, ITEM_KIND);
export const saveBand = (ctx: ModuleContext, args: unknown): OpResult<Data<'saveBand'>> =>
  saveRow(ctx, args, BAND_KIND);
export const saveFilter = (ctx: ModuleContext, args: unknown): OpResult<Data<'saveFilter'>> =>
  saveRow(ctx, args, FILTER_KIND);
export const saveSort = (ctx: ModuleContext, args: unknown): OpResult<Data<'saveSort'>> =>
  saveRow(ctx, args, SORT_KIND);

export function deleteItem(ctx: ModuleContext, args: unknown): OpResult<Data<'deleteItem'>> {
  if (!isObject(args) || !isString(args.id) || !isRevision(args.revision)) {
    return badRequest('id and revision');
  }
  const { id, revision } = args;
  const spreadsheet = ctx.spreadsheet;
  const locate = (items: SheetRows<ItemSheetRow>) =>
    locateRow(
      ITEM_KIND.tab,
      items.rows.map((r) => r.id),
      items.rowNumbers,
      id,
    );
  const first = locate(readMenuSheets(collectRawMenuSheets(spreadsheet)).items);
  if (first.type === 'invalid') return invalid(first.errors);

  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Data<'deleteItem'>> => {
    const fresh = readMenuSheets(collectRawMenuSheets(spreadsheet));
    const found = locate(fresh.items);
    if (found.type === 'invalid') return invalid(found.errors);
    const item = fresh.items.rows[found.index]!;
    if (item.revision !== revision) return conflict({ [id]: item.revision });
    const plan = planItemDeletion(fresh, found.index);
    if (plan.type === 'inUse') {
      return invalid([
        {
          tab: MENU_TABS.items,
          places: [{ row: found.row, rowId: id }],
          column: null,
          message: `${rowHead(MENU_TABS.items, found.row, item.name)}は、${plan.content}`,
          target: rowTarget(MENU_TABS.items, item.name, null),
          content: plan.content,
        },
      ]);
    }
    // 途中で失敗しても参照だけが残らないように、参照を先に消し、項目の行を最後に消す
    const rewrittenTabs: ValidatedTab[] = [];
    const steps: (() => void)[] = [];
    for (const [tab, rows] of [
      [MENU_TABS.sorts, plan.sorts],
      [MENU_TABS.filters, plan.filters],
      [MENU_TABS.bands, plan.bands],
    ] as const) {
      if (rows.length === 0) continue;
      const sheet = getSheet(spreadsheet, tab);
      rewrittenTabs.unshift(tab);
      steps.push(() => deleteSheetRows(sheet, rows));
    }
    if (plan.columns.length > 0) {
      const sheet = getSheet(spreadsheet, MENU_TABS.options);
      rewrittenTabs.unshift(MENU_TABS.options);
      steps.push(() => {
        for (const col of [...plan.columns].sort((a, b) => b - a)) {
          // タブの列が1列だけのときは消せない可能性があるので、先に列を足す（未確認）
          if (sheet.getMaxColumns() === 1) sheet.insertColumnsAfter(1, 1);
          sheet.deleteColumn(col);
        }
      });
    }
    const itemSheet = getSheet(spreadsheet, MENU_TABS.items);
    steps.push(() => deleteSheetRows(itemSheet, [found.row]));
    steps.forEach((s) => s());
    return { ok: true, data: { id, rewrittenTabs } };
  });
  return locked.ok ? locked.value : busy();
}

export function deleteBand(ctx: ModuleContext, args: unknown): OpResult<Data<'deleteBand'>> {
  if (!isObject(args) || !isString(args.id) || !isRevision(args.revision)) {
    return badRequest('id and revision');
  }
  const spreadsheet = ctx.spreadsheet;
  const { bands } = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const found = locateRow(
    BAND_KIND.tab,
    bands.rows.map((r) => r.id),
    bands.rowNumbers,
    args.id,
  );
  if (found.type === 'invalid') return invalid(found.errors);
  const id = args.id;
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () =>
    updateRowLocked(spreadsheet, BAND_KIND.spec, id, args.revision as number, (sheet, at) => {
      sheet.deleteRow(at);
    }),
  );
  if (!locked.ok) return busy();
  return locked.value.ok ? { ok: true, data: { id } } : locked.value;
}

// ---------------------------------------------------------------------------
// renameGroup
// ---------------------------------------------------------------------------

function readTargets(v: unknown): RowTarget[] | null {
  if (!Array.isArray(v)) return null;
  const out: RowTarget[] = [];
  for (const t of v) {
    if (!isObject(t) || !isString(t.id) || !isRevision(t.revision)) return null;
    out.push({ id: t.id, revision: t.revision });
  }
  return out;
}

export function renameGroup(ctx: ModuleContext, args: unknown): OpResult<Data<'renameGroup'>> {
  const items = isObject(args) ? readTargets(args.items) : null;
  if (!isObject(args) || !isString(args.from) || !isString(args.to) || items === null) {
    return badRequest('from, to and items');
  }
  const { from, to } = args;
  if (normalizeHeader(to) === '') return badRequest('to');
  const spreadsheet = ctx.spreadsheet;
  const sheets = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const ids = new Set(items.map((t) => t.id));
  const renamedItems = {
    rows: sheets.items.rows.map((r) => (same(r.group, from) ? { ...r, group: to } : r)),
    rowNumbers: [...sheets.items.rowNumbers],
  };
  const errors = validateMenu({ ...sheets, items: renamedItems }).filter(
    (e) => e.tab === MENU_TABS.items && e.places.some((p) => ids.has(p.rowId ?? '')),
  );
  if (errors.length > 0) return invalid(errors);

  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Data<'renameGroup'>> => {
    const fresh = readMenuSheets(collectRawMenuSheets(spreadsheet));
    const targets = groupRenameTargets(fresh.items, fresh.filters, from);
    const groupRows = withRevisions(fresh.items, targets.items);
    const idOf = (row: number) => fresh.items.rows[fresh.items.rowNumbers.indexOf(row)]!.id;
    const currentRevisions: Record<string, number> = {};
    for (const g of groupRows) setOwn(currentRevisions, idOf(g.row), g.revision);
    const sameSet =
      groupRows.length === items.length &&
      items.every((t) => hasOwn(currentRevisions, t.id) && currentRevisions[t.id] === t.revision);
    if (!sameSet) return conflict(currentRevisions);
    const writeItems = planRewriteColumn(spreadsheet, MENU_TABS.items, 'group', groupRows, to);
    const filterRows = withRevisions(fresh.filters, targets.filters);
    const writeFilters =
      filterRows.length > 0
        ? planRewriteColumn(spreadsheet, MENU_TABS.filters, 'target', filterRows, to)
        : null;
    writeItems();
    writeFilters?.();
    const revisions: Record<string, number> = {};
    for (const g of groupRows) setOwn(revisions, idOf(g.row), g.revision + 1);
    return {
      ok: true,
      data: {
        revisions,
        rewrittenTabs:
          writeFilters === null ? [MENU_TABS.items] : [MENU_TABS.items, MENU_TABS.filters],
      },
    };
  });
  return locked.ok ? locked.value : busy();
}

// ---------------------------------------------------------------------------
// saveOptions
// ---------------------------------------------------------------------------

type OptionArg = { name: string; previousName: string | null };

function readOptionArgs(v: unknown): OptionArg[] | null {
  if (!Array.isArray(v)) return null;
  const out: OptionArg[] = [];
  for (const o of v) {
    if (
      !isObject(o) ||
      !isString(o.name) ||
      !(o.previousName === null || isString(o.previousName))
    ) {
      return null;
    }
    out.push({ name: o.name, previousName: o.previousName });
  }
  return out;
}

/** 選択肢タブの1行目に同じ項目名が2列以上あるときの誤り（validation.md §2.5、§3） */
function duplicatedColumnError(item: string, columns: number): ValidationError {
  return targetError(
    MENU_TABS.options,
    Array.from({ length: columns }, () => ({ row: 1, rowId: null })),
    '項目名',
    `保存できませんでした。${MENU_TABS.options} 1行目の項目名『${item}』が重なっています。${duplicateResolution(MENU_TABS.options, '列')}`,
  );
}

/** 選択肢の列を項目名で探す。見つからないか2列以上あるときは invalid */
function locateColumn(options: MenuSheets['options'], item: string) {
  const found = options.filter((c) => same(c.item, item));
  if (found.length === 1) return { type: 'found' as const, column: found[0]! };
  const errors =
    found.length === 0
      ? [notFoundError(MENU_TABS.options)]
      : [duplicatedColumnError(item, found.length)];
  return { type: 'invalid' as const, errors };
}

export function saveOptions(ctx: ModuleContext, args: unknown): OpResult<Data<'saveOptions'>> {
  const options = isObject(args) ? readOptionArgs(args.options) : null;
  if (!isObject(args) || !isString(args.item) || !isRevision(args.revision) || options === null) {
    return badRequest('item, revision and options');
  }
  const item = normalizeHeader(args.item);
  const spreadsheet = ctx.spreadsheet;
  const sheets = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const located = locateColumn(sheets.options, item);
  if (located.type === 'invalid') return invalid(located.errors);
  const diff = diffOptions(
    located.column.options.map((o) => o.value),
    options,
  );
  const rewrites = diff.renames.length > 0 || diff.removed.length > 0;
  const afterOptions = sheets.options.map((c) =>
    c === located.column
      ? { ...c, options: options.map((o, i) => ({ value: normalizeHeader(o.name), row: i + 3 })) }
      : c,
  );
  // 豆の項目の値が JSON として読めない豆は、書き換えられないので、保存を止める
  const brokenBeans = rewrites
    ? sheets.products.rowNumbers.filter(
        (_, i) => !parseItemValues(sheets.products.rows[i]!.valuesText).ok,
      )
    : [];
  const valuesHeader = headerOfField(MENU_TABS.products, 'values');
  const errors = validateMenu({ ...sheets, options: afterOptions }).filter(
    (e) =>
      (e.tab === MENU_TABS.options && e.column === item) ||
      (e.tab === MENU_TABS.products &&
        e.column === valuesHeader &&
        e.places.some((p) => brokenBeans.includes(p.row))),
  );
  if (errors.length > 0) return invalid(errors);

  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Data<'saveOptions'>> => {
    const fresh = readMenuSheets(collectRawMenuSheets(spreadsheet));
    const again = locateColumn(fresh.options, item);
    if (again.type === 'invalid') return invalid(again.errors);
    const column = again.column;
    if (column.revision !== args.revision) return conflict({ [item]: column.revision });
    const itemId = fresh.items.rows.find((r) => same(r.name, item))?.id ?? '';
    const beanSheet = getSheet(spreadsheet, MENU_TABS.products);
    const beanHeaders = headerRowOf(beanSheet);
    const valuesCol = columnOf(beanHeaders, valuesHeader, MENU_TABS.products);
    const revCol = columnOf(
      beanHeaders,
      tabSpec(MENU_TABS.products).revisionHeader,
      MENU_TABS.products,
    );
    const beanWrites =
      !rewrites || itemId === ''
        ? []
        : fresh.products.rows.flatMap((r, i) => {
            const parsed = parseItemValues(r.valuesText);
            const next = parsed.ok
              ? rewriteOptionValues(parsed.values, itemId, diff.renames, diff.removed)
              : null;
            return next === null
              ? []
              : [
                  {
                    row: fresh.products.rowNumbers[i]!,
                    revision: r.revision,
                    text: JSON.stringify(next),
                  },
                ];
          });
    const sheet = getSheet(spreadsheet, MENU_TABS.options);
    const lastRow = Math.max(2, ...column.options.map((o) => o.row));
    const count = Math.max(options.length, lastRow - 2);
    const cells = Array.from({ length: count }, (_, i) => [
      i < options.length ? inputText(options[i]!.name) : '',
    ]);
    if (count > 0) sheet.getRange(3, column.columnNumber, count, 1).setValues(cells);
    sheet.getRange(2, column.columnNumber).setValue(column.revision + 1);
    for (const b of beanWrites) {
      writeCells(beanSheet, b.row, [
        { col: valuesCol, value: inputText(b.text) },
        { col: revCol, value: b.revision + 1 },
      ]);
    }
    return {
      ok: true,
      data: {
        revision: column.revision + 1,
        rewrittenTabs: beanWrites.length > 0 ? [MENU_TABS.products] : [],
      },
    };
  });
  return locked.ok ? locked.value : busy();
}

// ---------------------------------------------------------------------------
// saveText
// ---------------------------------------------------------------------------

const TEXT_TAB = MENU_TABS.texts;
const TEXT_PLACE = headerOfField(TEXT_TAB, 'place');

export function saveText(ctx: ModuleContext, args: unknown): OpResult<Data<'saveText'>> {
  if (
    !isObject(args) ||
    !isString(args.place) ||
    !isRevision(args.revision) ||
    !isString(args.text)
  ) {
    return badRequest('place, revision and text');
  }
  const place = normalizeHeader(args.place);
  const spreadsheet = ctx.spreadsheet;
  const { texts } = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const first = locateRowByName(
    TEXT_TAB,
    TEXT_PLACE,
    texts.rows.map((r) => r.place),
    texts.rowNumbers,
    place,
  );
  if (first.type === 'invalid') return invalid(first.errors);
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Data<'saveText'>> => {
    const sheet = getSheet(spreadsheet, TEXT_TAB);
    const table = readTable(sheet);
    const placeKey = normalizeHeader(TEXT_PLACE);
    const revisionHeader = headerOfField(TEXT_TAB, 'revision');
    const found = locateRowByName(
      TEXT_TAB,
      TEXT_PLACE,
      table.rows.map((r) => normalizeHeader(r[placeKey] ?? '')),
      table.rowNumbers,
      place,
    );
    if (found.type === 'invalid') return invalid(found.errors);
    const now = parseRevision(table.rows[found.index]?.[normalizeHeader(revisionHeader)]);
    if (now !== args.revision) return conflict({ [place]: now });
    writeCells(sheet, found.row, [
      {
        col: columnOf(table.headers, headerOfField(TEXT_TAB, 'text'), TEXT_TAB),
        value: inputText(String(args.text)),
      },
      { col: columnOf(table.headers, revisionHeader, TEXT_TAB), value: now + 1 },
    ]);
    return { ok: true, data: { revision: now + 1 } };
  });
  return locked.ok ? locked.value : busy();
}
