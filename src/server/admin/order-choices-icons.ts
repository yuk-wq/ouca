// 注文時の選択肢と足したアイコンの操作（T4-13。#164。docs/to-be/spec/admin-api.md §5.12、validation.md §2.12、§3）。保存の土台は base.ts と rows.ts に置く。
// 注文時の選択肢は、名前1つ分の全候補と並びを1回で保存し（saveOrderChoices。#282）、名前1つ分の全行を1回で消す（deleteOrderChoices。#297）。
// 足したアイコンの名前を変えた保存は、同じロックの中で、その名前を使う豆とカテゴリの行（アイコンの列と更新番号）も書き換える（設計書 §2.0、§2.17）。
import type { ModuleContext } from '../../loader/contract';
import type {
  AdminRejection,
  ModuleOpMap,
  RowTarget,
  SaveOrderChoicesArgs,
} from '../../shared/admin-api';
import { withAddedIconPrefix } from '../../shared/added-icons';
import { inUseError, rowTarget } from '../../shared/menu/error-texts';
import { assignMissingIds } from '../../shared/menu/ids';
import { readMenuSheets } from '../../shared/menu/read';
import type { AddedIconSheetRow, MenuSheets, SheetRows } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { OrderChoiceRow, ValidationError } from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { ensureRows } from '../publish/publish';
import { MENU_TABS, TABS, normalizeHeader } from '../sheets/schema';
import {
  LOCK_WAIT_MS,
  appendRowLocked,
  nextRowFromValues,
  badRequest,
  busy,
  conflict,
  deleteSheetRows,
  fillEmptyIdsLocked,
  getSheet,
  invalid,
  moveRowContents,
  newId,
  readIdTable,
  tabSpec,
  updateRowLocked,
  type OpResult,
} from './base';
import { planRenameLocked, writeFields } from './categories';
import { writeLocked } from './locked-write';
import { duplicateIdErrors, locateRow } from './rows';

type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];
type UsingTab = typeof MENU_TABS.products | typeof MENU_TABS.categories;

const ICON_TAB = MENU_TABS.addedIcons;
const ICON_SPEC = tabSpec(ICON_TAB);

/** 豆とカテゴリのアイコンの列の見出し（誤りの column） */
const ICON_HEADER = Object.fromEntries(
  ([MENU_TABS.products, MENU_TABS.categories] as const).map((tab) => [
    tab,
    TABS.find((t) => t.name === tab)!.columns.find((c) => c.field === 'icon')!.header,
  ]),
) as Record<UsingTab, string>;

const lockOf = (): GoogleAppsScript.Lock.Lock => LockService.getScriptLock();
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isRevision = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

// ---------------------------------------------------------------------------
// 純粋関数
// ---------------------------------------------------------------------------

/** 削除を止める誤り。そのアイコンの名前を使う豆（表示と非表示の両方）とカテゴリの行ごとに1件（validation.md §3）。名前の前後の空白は読み取りと同じに無視する */
export function iconInUseErrors(
  sheets: Pick<MenuSheets, 'products' | 'categories'>,
  name: string,
): ValidationError[] {
  const wanted = normalizeHeader(name);
  if (wanted === '') return [];
  const uses = (tab: UsingTab, sheet: SheetRows<{ id: string; name: string; icon: string }>) =>
    sheet.rows.flatMap((r, i) =>
      normalizeHeader(r.icon) === wanted
        ? [
            inUseError({
              tab,
              row: sheet.rowNumbers[i]!,
              id: r.id,
              name: r.name,
              column: ICON_HEADER[tab],
              value: wanted,
            }),
          ]
        : [],
    );
  return [
    ...uses(MENU_TABS.products, sheets.products),
    ...uses(MENU_TABS.categories, sheets.categories),
  ];
}

/**
 * 名前の変更で、使う豆とカテゴリの参照を書き換えるか。元の名前が空、新しい名前と同じ、
 * またはアイコンタブのほかの行が同じ名前を持つ（豆はそちらを指し続ける）ときは書き換えない
 */
export function rewritesIconReferences(
  icons: SheetRows<AddedIconSheetRow>,
  index: number,
  newName: string,
): boolean {
  const old = icons.rows[index];
  if (old === undefined) return false;
  const from = normalizeHeader(old.name);
  return (
    from !== '' &&
    from !== normalizeHeader(newName) &&
    !icons.rows.some((r, i) => i !== index && normalizeHeader(r.name) === from)
  );
}

/** 保存を止める誤りに絞る（validation.md §3）。そのタブの誤りのうち、保存する行の ID が places にあるもの */
export function addedIconErrorsToStop(
  errors: readonly ValidationError[],
  id: string,
): ValidationError[] {
  return errors.filter((e) => e.tab === ICON_TAB && e.places.some((p) => p.rowId === id));
}

// ---------------------------------------------------------------------------
// 読み出し
// ---------------------------------------------------------------------------

/** 空の ID があれば、短いロックの中で振ってから返す */
function readFilled(ctx: ModuleContext): OpResult<MenuSheets> {
  const spreadsheet = ctx.spreadsheet;
  const sheets = readMenuSheets(collectRawMenuSheets(spreadsheet));
  if (assignMissingIds(sheets, Math.random).length === 0) return { ok: true, data: sheets };
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () => fillEmptyIdsLocked(spreadsheet));
  return locked.ok ? { ok: true, data: locked.value } : busy();
}

export function getOrderChoices(ctx: ModuleContext): OpResult<Data<'getOrderChoices'>> {
  const res = readFilled(ctx);
  if (!res.ok) return res;
  return {
    ok: true,
    data: {
      orderChoices: res.data.orderChoices.rows.map((r): OrderChoiceRow => ({
        ...r,
        fee: typeof r.fee === 'number' ? r.fee : null,
      })),
    },
  };
}

export function listAddedIcons(ctx: ModuleContext): OpResult<Data<'listAddedIcons'>> {
  const res = readFilled(ctx);
  if (!res.ok) return res;
  return { ok: true, data: { icons: res.data.addedIcons.rows.map((r) => ({ ...r })) } };
}

// ---------------------------------------------------------------------------
// saveAddedIcon
// ---------------------------------------------------------------------------

export function saveAddedIcon(ctx: ModuleContext, args: unknown): OpResult<Data<'saveAddedIcon'>> {
  if (!isObject(args)) return badRequest('args');
  const fields = args.fields;
  if (!isObject(fields) || typeof fields.name !== 'string' || typeof fields.image !== 'string') {
    return badRequest('fields');
  }
  const isNew = args.id === null;
  if (isNew ? args.revision !== null : typeof args.id !== 'string' || !isRevision(args.revision)) {
    return badRequest('id and revision');
  }
  const spreadsheet = ctx.spreadsheet;
  const raw = collectRawMenuSheets(spreadsheet);
  const sheets = readMenuSheets(raw);
  const icons = sheets.addedIcons;
  let id = args.id as string | null;
  let index = -1;
  if (id === null) {
    id = newId(ICON_TAB, new Set(icons.rows.map((r) => r.id)));
  } else {
    const found = locateRow(
      ICON_TAB,
      icons.rows.map((r) => r.id),
      icons.rowNumbers,
      id,
    );
    if (found.type === 'invalid') return invalid(found.errors);
    index = found.index;
  }
  const existing = index >= 0 ? icons.rows[index]! : null;
  const name = withAddedIconPrefix(fields.name);
  const row: AddedIconSheetRow = {
    id,
    name,
    image: fields.image,
    revision: existing?.revision ?? 0,
  };
  const rows = [...icons.rows];
  const rowNumbers = [...icons.rowNumbers];
  if (existing === null) {
    rows.push(row);
    rowNumbers.push(nextRowFromValues(raw.addedIcons, ICON_SPEC));
  } else rows[index] = row;

  // 保存を止めるのはアイコンタブの保存する行の誤りだけなので、豆とカテゴリの書き換えは検証の前に反映しない
  const renamed = existing !== null && rewritesIconReferences(icons, index, name);
  const after: MenuSheets = { ...sheets, addedIcons: { rows, rowNumbers } };
  const errors = addedIconErrorsToStop(validateMenu(after), id);
  if (errors.length > 0) return invalid(errors);

  const targetId = id;
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Data<'saveAddedIcon'>> => {
    if (existing === null) {
      return {
        ok: true,
        data: appendRowLocked(spreadsheet, ICON_SPEC, targetId, (sheet, at, headers, own) =>
          writeFields(ICON_TAB, sheet, at, headers, { ...row, id: own, revision: 1 }, false),
        ),
      };
    }
    const from = normalizeHeader(existing.name);
    const rewritten: UsingTab[] = [];
    const res = updateRowLocked(
      spreadsheet,
      ICON_SPEC,
      targetId,
      args.revision as number,
      (sheet, at, headers, revision) => {
        const plans = renamed
          ? ([MENU_TABS.products, MENU_TABS.categories] as const).map((tab) => ({
              tab,
              plan: planRenameLocked(spreadsheet, tab, 'icon', from, name),
            }))
          : [];
        writeFields(ICON_TAB, sheet, at, headers, { ...row, revision }, true);
        for (const { tab, plan } of plans) {
          plan.apply();
          if (plan.count > 0) rewritten.push(tab);
        }
      },
    );
    if (!res.ok) return res;
    return { ok: true, data: { ...res.data, rewrittenTabs: rewritten } };
  });
  return locked.ok ? locked.value : busy();
}

// ---------------------------------------------------------------------------
// deleteAddedIcon
// ---------------------------------------------------------------------------

export function deleteAddedIcon(
  ctx: ModuleContext,
  args: unknown,
): OpResult<Data<'deleteAddedIcon'>> {
  if (!isObject(args) || typeof args.id !== 'string' || !isRevision(args.revision)) {
    return badRequest('id and revision');
  }
  const spreadsheet = ctx.spreadsheet;
  const sheets = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const icons = sheets.addedIcons;
  const found = locateRow(
    ICON_TAB,
    icons.rows.map((r) => r.id),
    icons.rowNumbers,
    args.id,
  );
  if (found.type === 'invalid') return invalid(found.errors);
  const inUse = iconInUseErrors(sheets, icons.rows[found.index]!.name);
  if (inUse.length > 0) return invalid(inUse);
  const id = args.id;
  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () =>
    updateRowLocked(spreadsheet, ICON_SPEC, id, args.revision as number, (sheet, at) => {
      sheet.deleteRow(at);
    }),
  );
  if (!locked.ok) return busy();
  return locked.value.ok ? { ok: true, data: { id } } : locked.value;
}

// ---------------------------------------------------------------------------
// 注文時の選択肢の一括保存と削除
// ---------------------------------------------------------------------------

const CHOICE_TAB = MENU_TABS.orderChoices;
const CHOICE_SPEC = tabSpec(CHOICE_TAB);
const CHOICE_NAME_HEADER = TABS.find((t) => t.name === CHOICE_TAB)!.columns.find(
  (c) => c.field === 'name',
)!.header;

const isRowTarget = (t: unknown): boolean =>
  isObject(t) && typeof t.id === 'string' && isRevision(t.revision);

function readChoicesArgs(v: unknown): SaveOrderChoicesArgs | null {
  if (!isObject(v)) return null;
  const { previousName, name, before, values } = v;
  if (previousName !== null && typeof previousName !== 'string') return null;
  if (typeof name !== 'string' || !Array.isArray(before) || !Array.isArray(values)) return null;
  const targets = before.every(isRowTarget);
  const candidates = values.every(
    (c) =>
      isObject(c) &&
      (c.id === null || typeof c.id === 'string') &&
      typeof c.value === 'string' &&
      (c.fee === null || (typeof c.fee === 'number' && Number.isFinite(c.fee))) &&
      typeof c.enabled === 'boolean',
  );
  if (!targets || !candidates || values.length === 0) return null;
  // 新しい選択肢には読んだ行がなく、今ある選択肢には読んだ行がある
  if ((previousName === null) !== (before.length === 0)) return null;
  return v as SaveOrderChoicesArgs;
}

/** 読んだ候補が、1つずつすべて送られているか。候補は消せず、読んでいない行は書けない */
function coversRead({ before, values }: SaveOrderChoicesArgs): boolean {
  const read = new Set(before.map((t) => t.id));
  const sent = values.flatMap((c) => (c.id === null ? [] : [c.id]));
  return (
    read.size === before.length &&
    sent.length === read.size &&
    new Set(sent).size === sent.length &&
    sent.every((id) => read.has(id))
  );
}

/** 照合に使う今の行（空の行を除く、行の順） */
type ChoiceRow = { id: string; name: string; revision: number; row: number };

/** シートから読んだ注文時の選択肢の行を、照合に使う形にする */
const choiceRowsOf = ({ rows, rowNumbers }: MenuSheets['orderChoices']): ChoiceRow[] =>
  rows.map((r, i) => ({
    id: r.id,
    name: normalizeHeader(r.name),
    revision: r.revision,
    row: rowNumbers[i]!,
  }));

/** ロックの中で読み直した注文時の選択肢の行 */
function choiceRowsNow(sheet: GoogleAppsScript.Spreadsheet.Sheet) {
  const { values, table, ids, revisions } = readIdTable(sheet, CHOICE_SPEC);
  const nameKey = normalizeHeader(CHOICE_NAME_HEADER);
  const rows: ChoiceRow[] = table.rows.map((r, i) => ({
    id: ids[i]!,
    name: normalizeHeader(r[nameKey] ?? ''),
    revision: revisions[i]!,
    row: table.rowNumbers[i]!,
  }));
  return { values, headers: table.headers, ids, rows };
}

/** 読んだ行の ID が、タブの2行以上にある誤り */
function duplicatedRead(rows: readonly ChoiceRow[], before: readonly RowTarget[]) {
  const read = new Set(before.map((t) => t.id));
  return duplicateIdErrors(
    CHOICE_TAB,
    rows.map((r) => r.id),
    rows.map((r) => r.row),
  ).filter((e) => e.places.some((p) => p.rowId !== null && read.has(p.rowId)));
}

/** その名前の全行（行の順）が、読んだ行と、順、ID、更新番号まで一致すれば、その行を返す。name が null（新しい選択肢）は0行 */
function matchRead(
  rows: readonly ChoiceRow[],
  name: string | null,
  before: readonly RowTarget[],
): { ok: true; group: ChoiceRow[] } | AdminRejection {
  const wanted = name === null ? null : normalizeHeader(name);
  const group = wanted === null ? [] : rows.filter((r) => r.name === wanted);
  // 並び替えは更新番号を上げないので、行の順も比べる
  const unchanged =
    group.length === before.length &&
    group.every((r, i) => r.id === before[i]!.id && r.revision === before[i]!.revision);
  if (!unchanged) return conflict(Object.fromEntries(group.map((r) => [r.id, r.revision])));
  return { ok: true, group };
}

/** 今の行と照合する。保存してよければ、その選択肢の行（行の順）を返す */
function matchGroup(
  rows: readonly ChoiceRow[],
  args: SaveOrderChoicesArgs,
): { ok: true; group: ChoiceRow[] } | AdminRejection {
  const duplicated = duplicatedRead(rows, args.before);
  if (duplicated.length > 0) return invalid(duplicated);
  if (!coversRead(args)) return badRequest('before and values');
  return matchRead(rows, args.previousName, args.before);
}

/** ほかの選択肢が同じ名前を使っているか。同じ名前の行は1つの選択肢にまとまるので、2つが混ざる */
const nameTaken = (rows: readonly ChoiceRow[], group: readonly ChoiceRow[], name: string) => {
  const wanted = normalizeHeader(name);
  const own = new Set(group.map((r) => r.row));
  return wanted !== '' && rows.some((r) => r.name === wanted && !own.has(r.row));
};

function sameNameError(name: string, places: ValidationError['places']): ValidationError {
  const shown = normalizeHeader(name);
  const content = `${CHOICE_NAME_HEADER}『${shown}』が、ほかの${CHOICE_TAB}と重なっています`;
  return {
    tab: CHOICE_TAB,
    places,
    column: CHOICE_NAME_HEADER,
    message: `保存できませんでした。${content}。別の名前にしてください。`,
    target: rowTarget(CHOICE_TAB, shown, CHOICE_NAME_HEADER),
    content,
  };
}

export function saveOrderChoices(
  ctx: ModuleContext,
  input: unknown,
): OpResult<Data<'saveOrderChoices'>> {
  const args = readChoicesArgs(input);
  if (args === null) return badRequest('previousName, name, before and values');
  const spreadsheet = ctx.spreadsheet;
  const raw = collectRawMenuSheets(spreadsheet);
  const sheets = readMenuSheets(raw);
  const current = sheets.orderChoices;
  const rows = choiceRowsOf(current);
  const matched = matchGroup(rows, args);
  if (!matched.ok) return matched;

  // 保存した後のタブを作って検証する。新しい候補の ID は、ここで作る
  const taken = new Set(rows.map((r) => r.id));
  let next = nextRowFromValues(raw.orderChoices, CHOICE_SPEC);
  const planned = args.values.map((c) => {
    if (c.id !== null) return { row: matched.group.find((r) => r.id === c.id)!.row, rowId: c.id };
    const rowId = newId(CHOICE_TAB, taken);
    taken.add(rowId);
    return { row: next++, rowId };
  });
  if (nameTaken(rows, matched.group, args.name)) {
    return invalid([sameNameError(args.name, planned)]);
  }
  const after = { rows: [...current.rows], rowNumbers: [...current.rowNumbers] };
  args.values.forEach((c, i) => {
    const { row, rowId } = planned[i]!;
    const choice = { ...c, id: rowId, name: args.name, revision: 0 } as OrderChoiceRow;
    const at = after.rowNumbers.indexOf(row);
    if (at >= 0) after.rows[at] = choice;
    else {
      after.rows.push(choice);
      after.rowNumbers.push(row);
    }
  });
  const saved = new Set(planned.map((p) => p.rowId));
  const errors = validateMenu({ ...sheets, orderChoices: after }).filter(
    (e) => e.tab === CHOICE_TAB && e.places.some((p) => p.rowId !== null && saved.has(p.rowId)),
  );
  if (errors.length > 0) return invalid(errors);

  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () =>
    writeChoicesLocked(spreadsheet, args, planned),
  );
  return locked.ok ? locked.value : busy();
}

/** ロックの中で照合し直し、新しい候補を末尾に足し、今ある行を書き換えてから、その選択肢の行の中だけで並べ直す */
function writeChoicesLocked(
  spreadsheet: ModuleContext['spreadsheet'],
  args: SaveOrderChoicesArgs,
  planned: { row: number; rowId: string }[],
): OpResult<Data<'saveOrderChoices'>> {
  const sheet = getSheet(spreadsheet, CHOICE_TAB);
  const { values, headers, ids, rows } = choiceRowsNow(sheet);
  const matched = matchGroup(rows, args);
  if (!matched.ok) return matched;
  if (nameTaken(rows, matched.group, args.name)) {
    return invalid([sameNameError(args.name, planned)]);
  }

  const taken = new Set(ids);
  let next = nextRowFromValues(values, CHOICE_SPEC);
  const writes = args.values.map((c, i) => {
    if (c.id !== null) {
      const { row, revision } = matched.group.find((r) => r.id === c.id)!;
      return { id: c.id, row, revision: revision + 1, isNew: false };
    }
    const { rowId } = planned[i]!;
    const id = taken.has(rowId) ? newId(CHOICE_TAB, taken) : rowId;
    taken.add(id);
    return { id, row: next++, revision: 1, isNew: true };
  });
  ensureRows(sheet, next - 1);
  writes.forEach(({ id, row, revision, isNew }, i) => {
    const fields = { ...args.values[i]!, id, name: args.name, revision };
    writeFields(CHOICE_TAB, sheet, row, headers, fields, !isNew);
  });
  const order = writes.map((w) => w.row);
  const slots = [...order].sort((a, b) => a - b);
  if (order.some((row, i) => row !== slots[i])) {
    // 移し替えはシートを読み直すので、書いた値を先に反映する
    SpreadsheetApp.flush();
    moveRowContents(sheet, slots, order);
  }
  return { ok: true, data: { values: writes.map(({ id, revision }) => ({ id, revision })) } };
}

// ---------------------------------------------------------------------------
// deleteOrderChoices
// ---------------------------------------------------------------------------

type DeleteChoicesArgs = ModuleOpMap['deleteOrderChoices']['args'];

function readDeleteChoicesArgs(v: unknown): DeleteChoicesArgs | null {
  if (!isObject(v)) return null;
  const { name, before } = v;
  if (typeof name !== 'string' || normalizeHeader(name) === '') return null;
  if (!Array.isArray(before) || before.length === 0 || !before.every(isRowTarget)) return null;
  return v as DeleteChoicesArgs;
}

/**
 * 今の行と照合する。消してよければ、その選択肢の行を返す。before の ID の重なりは、タブの行の重複の確認の後に見る
 * （シートで行を複写すると、画面は同じ ID を2つ送る。形の誤りでなく、直し方を知らせる INVALID にする）
 */
function matchDeletion(
  rows: readonly ChoiceRow[],
  { name, before }: DeleteChoicesArgs,
): { ok: true; group: ChoiceRow[] } | AdminRejection {
  const duplicated = duplicatedRead(rows, before);
  if (duplicated.length > 0) return invalid(duplicated);
  if (new Set(before.map((t) => t.id)).size !== before.length) return badRequest('before');
  return matchRead(rows, name, before);
}

export function deleteOrderChoices(
  ctx: ModuleContext,
  input: unknown,
): OpResult<Data<'deleteOrderChoices'>> {
  const args = readDeleteChoicesArgs(input);
  if (args === null) return badRequest('name and before');
  const spreadsheet = ctx.spreadsheet;
  const sheets = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const matched = matchDeletion(choiceRowsOf(sheets.orderChoices), args);
  if (!matched.ok) return matched;

  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Data<'deleteOrderChoices'>> => {
    const sheet = getSheet(spreadsheet, CHOICE_TAB);
    const now = matchDeletion(choiceRowsNow(sheet).rows, args);
    if (!now.ok) return now;
    // 見出しのほかに1行を残す。固定行以外の全行を消せるかは、本物のシートで未確認（U-4（#73））なので、依らない作りにする
    ensureRows(sheet, now.group.length + 2);
    deleteSheetRows(
      sheet,
      now.group.map((r) => r.row),
    );
    return { ok: true, data: { ids: args.before.map((t) => t.id) } };
  });
  return locked.ok ? locked.value : busy();
}
