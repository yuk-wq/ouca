// 注文時の選択肢の読み出しと、足したアイコンの操作（T4-13。#164。docs/to-be/spec/admin-api.md §5.12、validation.md §2.12、§3）。
// 注文時の選択肢の保存（saveOrderChoice）は、受け取り方法と同じ流れなので categories.ts にある。保存の土台は base.ts と rows.ts に置く。
// 足したアイコンの名前を変えた保存は、同じロックの中で、その名前を使う豆とカテゴリの行（アイコンの列と更新番号）も書き換える（設計書 §2.0、§2.17）。
import type { ModuleContext } from '../../loader/contract';
import type { ModuleOpMap } from '../../shared/admin-api';
import { withAddedIconPrefix } from '../../shared/added-icons';
import { assignMissingIds } from '../../shared/menu/ids';
import { readMenuSheets } from '../../shared/menu/read';
import type { AddedIconSheetRow, MenuSheets, SheetRows } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { OrderChoiceRow, ValidationError } from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { MENU_TABS, TABS, normalizeHeader } from '../sheets/schema';
import {
  LOCK_WAIT_MS,
  appendRowLocked,
  badRequest,
  busy,
  fillEmptyIdsLocked,
  invalid,
  newId,
  tabSpec,
  updateRowLocked,
  type OpResult,
} from './base';
import { planRenameLocked, writeFields } from './categories';
import { writeLocked } from './locked-write';
import { locateRow } from './rows';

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

export type IconUse = { tab: UsingTab; row: number; id: string; discontinued: boolean };

/** そのアイコンの名前を使う豆とカテゴリの行（豆、カテゴリの順に、行の順）。名前の前後の空白は読み取りと同じに無視し、名前が空なら空 */
export function rowsUsingIcon(
  sheets: Pick<MenuSheets, 'products' | 'categories'>,
  name: string,
): IconUse[] {
  const wanted = normalizeHeader(name);
  if (wanted === '') return [];
  const uses = (
    tab: UsingTab,
    rows: SheetRows<{ id: string; icon: string; discontinued: boolean }>,
  ) =>
    rows.rows.flatMap((r, i) =>
      normalizeHeader(r.icon) === wanted
        ? [{ tab, row: rows.rowNumbers[i]!, id: r.id, discontinued: r.discontinued }]
        : [],
    );
  return [
    ...uses(MENU_TABS.products, sheets.products),
    ...uses(MENU_TABS.categories, sheets.categories),
  ];
}

/** 削除を止める誤り。取扱終了にしていない豆とカテゴリが使っているとき、使っている行ごとに1件（validation.md §3） */
export function iconInUseErrors(
  sheets: Pick<MenuSheets, 'products' | 'categories'>,
  name: string,
): ValidationError[] {
  const nameOf = (u: IconUse): string => {
    const rows = u.tab === MENU_TABS.products ? sheets.products : sheets.categories;
    return rows.rows[rows.rowNumbers.indexOf(u.row)]?.name ?? '';
  };
  return rowsUsingIcon(sheets, name)
    .filter((u) => !u.discontinued)
    .map((u) => ({
      tab: u.tab,
      places: [{ row: u.row, rowId: u.id }],
      column: ICON_HEADER[u.tab],
      message: `${u.tab} ${u.row}行目『${nameOf(u)}』がアイコン『${name}』を使っているので、消せません。${u.tab}のアイコンを変えてから、もう一度消してください`,
    }));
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

/** 名前の変更の後の豆とカテゴリ（検証用）。使う行のアイコンを新しい名前にする */
function renamedUses(sheets: MenuSheets, from: string, to: string): MenuSheets {
  const wanted = normalizeHeader(from);
  const rename = <R extends { icon: string }>(rows: SheetRows<R>): SheetRows<R> => ({
    rows: rows.rows.map((r) => (normalizeHeader(r.icon) === wanted ? { ...r, icon: to } : r)),
    rowNumbers: [...rows.rowNumbers],
  });
  return {
    ...sheets,
    products: rename(sheets.products),
    categories: rename(sheets.categories),
  };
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
    rowNumbers.push(raw.addedIcons.length + 1);
  } else rows[index] = row;

  // 名前を変えるときは、検証も、豆とカテゴリのアイコンを新しい名前にした後で行う
  const renamed = existing !== null && rewritesIconReferences(icons, index, name);
  const changed: MenuSheets = { ...sheets, addedIcons: { rows, rowNumbers } };
  const after = renamed ? renamedUses(changed, existing.name, name) : changed;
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
