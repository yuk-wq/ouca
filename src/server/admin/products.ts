// 豆の操作（T4-8。#60。docs/to-be/spec/admin-api.md §5.3、§5.9、validation.md §3）。保存の土台は base.ts に置く。
// 判断と変換は純粋関数に分け、GAS の API を呼ぶ部分は薄くする。検証はロックの外、ロックを持つのは書き込みの間だけ。
import type { ModuleContext } from '../../loader/contract';
import type {
  ModuleOpMap,
  ProductFields,
  RowTarget,
  UnpublishedState,
} from '../../shared/admin-api';
import { assignMissingIds } from '../../shared/menu/ids';
import { parseItemValues } from '../../shared/menu/item-values';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets, ProductSheetRow } from '../../shared/menu/types';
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
import { inputText } from '../sheets/io';
import { MENU_TABS, TABS } from '../sheets/schema';
import {
  LOCK_WAIT_MS,
  appendRowLocked,
  nextRowFromValues,
  badRequest,
  busy,
  columnOf,
  deleteRowsLocked,
  fillEmptyIdsLocked,
  invalid,
  newId,
  reorderLocked,
  tabSpec,
  updateRowLocked,
  writeCells,
  type OpResult,
} from './base';
import { writeLocked } from './locked-write';
import { checkReorder, locateRow, mergeItemValues } from './rows';
import { draftOf, unpublishedStateOf } from './unpublished';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];

const TAB = MENU_TABS.products;
const SPEC = tabSpec(TAB);

// ---------------------------------------------------------------------------
// 引数の形（外から届く値。型の確認は信用しない）
// ---------------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isRevision = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

const FLAG_KEYS = ['visible', 'soldOut', 'isNew'] as const;
const BOOLEAN_FIELDS = ['visible', 'soldOut', 'isNew'] as const;
const TEXT_FIELDS = ['category', 'name', 'icon', 'description'] as const;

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
  return fields.map((f) => ({
    col: columnOf(headers, HEADER_OF[f], TAB),
    value: cellOf(row, f),
  }));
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

function listData(sheets: MenuSheets): Omit<Data<'listProducts'>, keyof UnpublishedState> {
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

/** 空の ID があれば、短いロックの中で振ってから、下書きのタブを返す。ロックが取れなければ null */
function readFilled(spreadsheet: Spreadsheet): MenuSheets | null {
  const { sheets } = read(spreadsheet);
  if (assignMissingIds(sheets, Math.random).length === 0) return sheets;
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () => fillEmptyIdsLocked(spreadsheet));
  return locked.ok ? locked.value : null;
}

/** 豆の一覧と編集に要るものと、未公開の変更の件数を1回で返す */
export function listProducts(ctx: ModuleContext): OpResult<Data<'listProducts'>> {
  const sheets = readFilled(ctx.spreadsheet);
  if (sheets === null) return busy();
  return {
    ok: true,
    data: { ...listData(sheets), ...unpublishedStateOf(ctx.spreadsheet, draftOf(sheets)) },
  };
}

/** 未公開の変更の有無と件数だけを返す */
export function getUnpublishedCount(ctx: ModuleContext): OpResult<Data<'getUnpublishedCount'>> {
  const sheets = readFilled(ctx.spreadsheet);
  if (sheets === null) return busy();
  return { ok: true, data: unpublishedStateOf(ctx.spreadsheet, draftOf(sheets)) };
}

// ---------------------------------------------------------------------------
// saveProduct、setProductFlags
// ---------------------------------------------------------------------------

/** 保存する豆の行を作る（existing が null なら新しい行）。項目の値は、送られたキーだけを合わせる */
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
    soldOut: fields.soldOut,
    isNew: fields.isNew,
    category: fields.category,
    name: fields.name,
    icon: fields.icon,
    description: fields.description,
    price100g: fields.price100g,
    valuesText,
    revision: existing?.revision ?? 0,
  };
}

/** 保存先の行を探す（ロックの外）。見つからないか2行以上なら invalid */
function findTarget(sheets: MenuSheets, id: string) {
  return locateRow(
    TAB,
    sheets.products.rows.map((r) => r.id),
    sheets.products.rowNumbers,
    id,
  );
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
  let id = args.id as string | null;
  let existing: ProductSheetRow | null = null;
  let index = -1;
  if (id === null) {
    id = newId(TAB, new Set(sheets.products.rows.map((r) => r.id)));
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
    rowNumbers.push(nextRowFromValues(raw.products, SPEC));
  } else rows[index] = row;
  const errors = errorsForRow(withProducts(sheets, rows, rowNumbers), id);
  if (errors.length > 0) return invalid(errors);

  const targetId = id;
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () =>
    existing !== null
      ? updateRowLocked(
          spreadsheet,
          SPEC,
          targetId,
          args.revision as number,
          (sheet, at, headers, revision) =>
            writeCells(sheet, at, cellsOf(headers, { ...row, revision }, UPDATE_FIELDS)),
        )
      : ({
          ok: true,
          data: appendRowLocked(spreadsheet, SPEC, targetId, (sheet, at, headers, own) =>
            writeCells(sheet, at, cellsOf(headers, { ...row, id: own, revision: 1 }, ALL_FIELDS)),
          ),
        } as const),
  );
  return locked.ok ? locked.value : busy();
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
  const changed = FLAG_KEYS.filter((k) => typeof flags[k] === 'boolean');
  if (changed.length === 0) return badRequest('flags is empty');
  const spreadsheet = ctx.spreadsheet;
  const { sheets } = read(spreadsheet);
  const found = findTarget(sheets, args.id);
  if (found.type === 'invalid') return invalid(found.errors);
  const row: ProductSheetRow = { ...(sheets.products.rows[found.index] as ProductSheetRow) };
  for (const k of changed) row[k] = flags[k] as boolean;
  const rows = [...sheets.products.rows];
  rows[found.index] = row;
  const errors = errorsForRow(withProducts(sheets, rows, [...sheets.products.rowNumbers]), args.id);
  if (errors.length > 0) return invalid(errors);
  const id = args.id;
  const revision = args.revision;
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () =>
    updateRowLocked(spreadsheet, SPEC, id, revision, (sheet, at, headers, next) =>
      writeCells(sheet, at, cellsOf(headers, { ...row, revision: next }, [...changed, 'revision'])),
    ),
  );
  return locked.ok ? locked.value : busy();
}

// ---------------------------------------------------------------------------
// deleteProducts
// ---------------------------------------------------------------------------

/** 選んだ豆の行をまとめて消す。消す行の誤りは確認しない（docs/to-be/spec/admin-api.md §2） */
export function deleteProducts(
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'deleteProducts'>> {
  const targets = isObject(args) ? readTargets(args.targets) : null;
  if (
    targets === null ||
    targets.length === 0 ||
    new Set(targets.map((t) => t.id)).size !== targets.length
  ) {
    return badRequest('targets');
  }
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () =>
    deleteRowsLocked(ctx.spreadsheet, SPEC, targets),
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

const REORDER_SPECS = [
  SPEC,
  tabSpec(MENU_TABS.categories),
  tabSpec(MENU_TABS.deliveries),
  tabSpec(MENU_TABS.items),
  tabSpec(MENU_TABS.bands),
  tabSpec(MENU_TABS.filters),
  tabSpec(MENU_TABS.sorts),
  tabSpec(MENU_TABS.orderChoices),
  tabSpec(MENU_TABS.addedIcons),
];

export function reorderRows(ctx: ModuleContext, args: unknown): OpResult<Data<'reorderRows'>> {
  // 並び替えの対象は、豆、カテゴリ、受け取り方法（T4-10 が足した）、項目、区分け、絞り込み、並べ替え（T4-5 が足した）、注文時の選択肢、アイコン（T4-13 が足した）
  const spec = REORDER_SPECS.find((s) => isObject(args) && s.tab === args.tab);
  if (!isObject(args) || spec === undefined) return badRequest('tab');
  const before = readTargets(args.before);
  const after =
    Array.isArray(args.after) && args.after.every((v) => typeof v === 'string')
      ? (args.after as string[])
      : null;
  if (before === null || after === null) return badRequest('before and after');
  // before に同じ ID が2つあるときは、シートの ID の重なりかもしれないので、ロックの中で判断する
  const duplicated = new Set(before.map((t) => t.id)).size !== before.length;
  if (!duplicated && checkReorder(before, before, after).type === 'bad') {
    return badRequest('after');
  }
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () =>
    reorderLocked(ctx.spreadsheet, spec, before, after),
  );
  return locked.ok ? locked.value : busy();
}
