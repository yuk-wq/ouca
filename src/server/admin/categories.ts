// カテゴリと受け取り方法の操作（T4-10。#161。docs/to-be/spec/admin-api.md §5.4、validation.md §3）。保存の土台は base.ts と rows.ts に置く。
// カテゴリの名前を変えた保存は、同じロックの中で、その名前を使う豆の行（カテゴリの列と更新番号）も書き換える（設計書 §2.0）。
import type { ModuleContext } from '../../loader/contract';
import type { ModuleOpMap } from '../../shared/admin-api';
import { inUseError } from '../../shared/menu/error-texts';
import { readMenuSheets } from '../../shared/menu/read';
import type {
  CategorySheetRow,
  DeliverySheetRow,
  MenuSheets,
  ProductSheetRow,
  SheetRows,
} from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { ValidationError } from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { inputText, readTable } from '../sheets/io';
import { MENU_TABS, TABS, normalizeHeader, type ColumnDef } from '../sheets/schema';
import {
  LOCK_WAIT_MS,
  appendRowLocked,
  nextRowFromValues,
  badRequest,
  busy,
  columnOf,
  deleteRowsLocked,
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
import { writeLocked } from './locked-write';
import { locateRow } from './rows';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];

const lockOf = (): GoogleAppsScript.Lock.Lock => LockService.getScriptLock();
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isRevision = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isNumberOrNull = (v: unknown): boolean =>
  v === null || (typeof v === 'number' && Number.isFinite(v));

// ---------------------------------------------------------------------------
// 純粋関数
// ---------------------------------------------------------------------------

/** そのカテゴリの名前を使う豆の、シートの行の番号（行の順）。名前の前後の空白は、読み取りと同じに無視する */
export function rowsUsingCategory(products: SheetRows<ProductSheetRow>, name: string): number[] {
  const wanted = normalizeHeader(name);
  return products.rowNumbers.filter(
    (_, i) => normalizeHeader(products.rows[i]!.category) === wanted,
  );
}

/** カテゴリの名前を変えたあとの豆（検証用）。使う豆のカテゴリを新しい名前にする */
function renamedProducts(
  products: SheetRows<ProductSheetRow>,
  from: string,
  to: string,
): SheetRows<ProductSheetRow> {
  const using = new Set(rowsUsingCategory(products, from));
  return {
    rows: products.rows.map((r, i) =>
      using.has(products.rowNumbers[i]!) ? { ...r, category: to } : r,
    ),
    rowNumbers: [...products.rowNumbers],
  };
}

/** 豆タブのカテゴリの列の見出し */
const CATEGORY_HEADER = TABS.find((t) => t.name === MENU_TABS.products)!.columns.find(
  (c) => c.field === 'category',
)!.header;

/** 削除を止める誤り。そのカテゴリの名前を使う豆（表示と非表示の両方）ごとに1件（validation.md §3）。名前が空なら、使っている豆はない */
export function categoryInUseErrors(
  products: SheetRows<ProductSheetRow>,
  name: string,
): ValidationError[] {
  if (normalizeHeader(name) === '') return [];
  return rowsUsingCategory(products, name).map((row) => {
    const bean = products.rows[products.rowNumbers.indexOf(row)]!;
    return inUseError({
      tab: MENU_TABS.products,
      row,
      id: bean.id,
      name: bean.name,
      column: CATEGORY_HEADER,
      value: name,
    });
  });
}

// ---------------------------------------------------------------------------
// 行の書き方
// ---------------------------------------------------------------------------

/** 書き込む欄のセルの値。文字は先頭に ' を付け、数と真偽はそのまま書く。数の欄の null は空のセル（0 とは別） */
function cellFor(c: ColumnDef, v: unknown): unknown {
  if (c.field === 'id') {
    const id = String(v);
    return /^[0-9a-z]*$/i.test(id) ? id : inputText(id);
  }
  if (c.valueType === 'boolean') return v === true;
  if (c.valueType === 'integer') return typeof v === 'number' ? v : '';
  return inputText(String(v ?? ''));
}

export function writeFields(
  tab: string,
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  at: number,
  headers: readonly string[],
  row: Record<string, unknown>,
  skipId: boolean,
): void {
  const columns = TABS.find((t) => t.name === tab)?.columns ?? [];
  writeCells(
    sheet,
    at,
    columns
      .filter((c) => !(skipId && c.field === 'id'))
      .map((c) => ({ col: columnOf(headers, c.header, tab), value: cellFor(c, row[c.field]) })),
  );
}

// ---------------------------------------------------------------------------
// 引数の形（外から届く値。型の確認は信用しない）
// ---------------------------------------------------------------------------

type Kind = {
  tab: typeof MENU_TABS.categories | typeof MENU_TABS.deliveries | typeof MENU_TABS.orderChoices;
  key: 'categories' | 'deliveries' | 'orderChoices';
  spec: TabSpec;
  read: (v: unknown) => Record<string, unknown> | null;
};

const CATEGORY_KIND: Kind = {
  tab: MENU_TABS.categories,
  key: 'categories',
  spec: tabSpec(MENU_TABS.categories),
  read: (v) => {
    if (!isObject(v)) return null;
    const ok =
      ['name', 'icon', 'description'].every((k) => typeof v[k] === 'string') &&
      isNumberOrNull(v.price100g) &&
      typeof v.decaf === 'boolean';
    return ok ? v : null;
  },
};

const DELIVERY_KIND: Kind = {
  tab: MENU_TABS.deliveries,
  key: 'deliveries',
  spec: tabSpec(MENU_TABS.deliveries),
  read: (v) => {
    if (!isObject(v)) return null;
    const ok =
      ['name', 'description'].every((k) => typeof v[k] === 'string') &&
      isNumberOrNull(v.fee) &&
      isNumberOrNull(v.freeShippingFrom) &&
      typeof v.enabled === 'boolean';
    return ok ? v : null;
  },
};

/** 注文時の選択肢（T4-13）。保存の流れは受け取り方法と同じ（名前の変更で書き換えるものはない） */
const ORDER_CHOICE_KIND: Kind = {
  tab: MENU_TABS.orderChoices,
  key: 'orderChoices',
  spec: tabSpec(MENU_TABS.orderChoices),
  read: (v) => {
    if (!isObject(v)) return null;
    const ok =
      ['name', 'value'].every((k) => typeof v[k] === 'string') &&
      isNumberOrNull(v.fee) &&
      typeof v.enabled === 'boolean';
    return ok ? v : null;
  },
};

// ---------------------------------------------------------------------------
// 豆の行の書き換え（名前の変更。ロックの中で呼ぶ）
// ---------------------------------------------------------------------------

/**
 * タブをロックの中で読み直し、欄（field）が旧い値（from。正規化済み）の行の書き換えを用意する（列がなければ、何も書く前に例外）。
 * apply で、その行の欄を新しい値にして、更新番号を1上げる。count は書き換える行の数。
 * カテゴリの名前の変更（豆のカテゴリの列）と、足したアイコンの名前の変更（豆とカテゴリのアイコンの列）が使う
 */
export function planRenameLocked(
  spreadsheet: Spreadsheet,
  tab: string,
  field: string,
  from: string,
  to: string,
) {
  const headerOf = (f: string) =>
    TABS.find((t) => t.name === tab)!.columns.find((c) => c.field === f)!.header;
  const sheet = getSheet(spreadsheet, tab);
  const table = readTable(sheet);
  const fieldKey = normalizeHeader(headerOf(field));
  const revKey = normalizeHeader(headerOf('revision'));
  const fieldCol = columnOf(table.headers, headerOf(field), tab);
  const revCol = columnOf(table.headers, headerOf('revision'), tab);
  const hits = table.rows.flatMap((r, i) =>
    normalizeHeader(r[fieldKey] ?? '') === from
      ? [{ row: table.rowNumbers[i]!, revision: parseRevision(r[revKey]) }]
      : [],
  );
  return {
    count: hits.length,
    apply: () => {
      for (const h of hits) {
        writeCells(sheet, h.row, [
          { col: fieldCol, value: inputText(to) },
          { col: revCol, value: h.revision + 1 },
        ]);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// 保存
// ---------------------------------------------------------------------------

function saveRow(ctx: ModuleContext, args: unknown, kind: Kind): OpResult<Data<'saveCategory'>> {
  if (!isObject(args)) return badRequest('args');
  const fields = kind.read(args.fields);
  const isNew = args.id === null;
  if (fields === null) return badRequest('fields');
  if (isNew ? args.revision !== null : typeof args.id !== 'string' || !isRevision(args.revision)) {
    return badRequest('id and revision');
  }
  const spreadsheet = ctx.spreadsheet;
  const raw = collectRawMenuSheets(spreadsheet);
  const sheets: MenuSheets = readMenuSheets(raw);
  const current = sheets[kind.key] as unknown as SheetRows<CategorySheetRow & DeliverySheetRow>;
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
  const row = { ...fields, id, revision: existing?.revision ?? 0 } as unknown as CategorySheetRow &
    DeliverySheetRow;
  const rows = [...current.rows];
  const rowNumbers = [...current.rowNumbers];
  if (existing === null) {
    rows.push(row);
    rowNumbers.push(nextRowFromValues(raw[kind.key], kind.spec));
  } else rows[index] = row;

  // カテゴリの名前を変えるときは、検証も、豆のカテゴリを新しい名前にした後で行う
  const isCategory = kind.key === 'categories';
  const oldName = existing === null ? '' : normalizeHeader(existing.name);
  const newName = normalizeHeader(String(fields.name));
  // 元の名前をほかのカテゴリも使っているときは、豆はそちらを指し続けるので、豆は書き換えない
  const sharedName = current.rows.some(
    (r, i) => i !== index && normalizeHeader(r.name) === oldName,
  );
  const renamed =
    isCategory && existing !== null && oldName !== '' && oldName !== newName && !sharedName;
  const after: MenuSheets = {
    ...sheets,
    [kind.key]: { rows, rowNumbers },
    products: renamed ? renamedProducts(sheets.products, oldName, newName) : sheets.products,
  };
  // 保存を止めるのは、保存する行の ID が places にある誤りだけ（validation.md §3）
  const errors = validateMenu(after).filter(
    (e) => e.tab === kind.tab && e.places.some((p) => p.rowId === id),
  );
  if (errors.length > 0) return invalid(errors);

  const targetId = id;
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Data<'saveCategory'>> => {
    if (existing === null) {
      return {
        ok: true,
        data: appendRowLocked(spreadsheet, kind.spec, targetId, (sheet, at, headers, own) =>
          writeFields(kind.tab, sheet, at, headers, { ...row, id: own, revision: 1 }, false),
        ),
      };
    }
    let rewritten = 0;
    const res = updateRowLocked(
      spreadsheet,
      kind.spec,
      targetId,
      args.revision as number,
      (sheet, at, headers, revision) => {
        const plan = renamed
          ? planRenameLocked(spreadsheet, MENU_TABS.products, 'category', oldName, newName)
          : null;
        writeFields(kind.tab, sheet, at, headers, { ...row, revision }, true);
        plan?.apply();
        rewritten = plan?.count ?? 0;
      },
    );
    if (!res.ok) return res;
    return {
      ok: true,
      data: { ...res.data, rewrittenTabs: rewritten > 0 ? [MENU_TABS.products] : [] },
    };
  });
  return locked.ok ? locked.value : busy();
}

export const saveCategory = (ctx: ModuleContext, args: unknown): OpResult<Data<'saveCategory'>> =>
  saveRow(ctx, args, CATEGORY_KIND);

export const saveDelivery = (ctx: ModuleContext, args: unknown): OpResult<Data<'saveDelivery'>> =>
  saveRow(ctx, args, DELIVERY_KIND);

export const saveOrderChoice = (
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'saveOrderChoice'>> => saveRow(ctx, args, ORDER_CHOICE_KIND);

/** カテゴリ1行の削除。豆が使っていれば消さない。同じ名前のカテゴリの行がほかにもあれば、豆の参照はそちらに残るので消す */
export function deleteCategory(
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'deleteCategory'>> {
  if (!isObject(args) || typeof args.id !== 'string' || !isRevision(args.revision)) {
    return badRequest('id and revision');
  }
  const { id, revision } = args;
  const spreadsheet = ctx.spreadsheet;
  const { categories, products } = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const found = locateRow(
    CATEGORY_KIND.tab,
    categories.rows.map((r) => r.id),
    categories.rowNumbers,
    id,
  );
  if (found.type === 'invalid') return invalid(found.errors);
  const name = normalizeHeader(categories.rows[found.index]!.name);
  const shared = categories.rows.some(
    (r, i) => i !== found.index && normalizeHeader(r.name) === name,
  );
  const inUse = shared ? [] : categoryInUseErrors(products, name);
  if (inUse.length > 0) return invalid(inUse);
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () =>
    deleteRowsLocked(spreadsheet, CATEGORY_KIND.spec, [{ id, revision }]),
  );
  if (!locked.ok) return busy();
  return locked.value.ok ? { ok: true, data: { id } } : locked.value;
}
