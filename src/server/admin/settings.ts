// 設定の操作（T4-10。#161。docs/to-be/spec/admin-api.md §5.4、validation.md §2.11、§3）。保存の土台は base.ts と rows.ts に置く。
// 設定タブは ID を持たず設定名で探し、更新番号は行ごとに持つ。検証はロックの外、ロックを持つのは書き込みの間だけ。
import type { ModuleContext } from '../../loader/contract';
import type { ModuleOpMap, SettingName } from '../../shared/admin-api';
import { isMailAddressValid } from '../../shared/mail-address';
import { rowHead, rowTarget } from '../../shared/menu/error-texts';
import { assignMissingIds } from '../../shared/menu/ids';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets, SettingSheetRow, SheetRows } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import { isReceptionField } from '../../shared/reception';
import type { AggregationPeriod, CategoryRow, DeliveryRow, SettingsRow } from '../../shared/types';
import type { ValidationError } from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { inputText, readTable } from '../sheets/io';
import {
  MENU_TABS,
  SETTING_ROWS,
  TABS,
  normalizeHeader,
  type SettingRowDef,
} from '../sheets/schema';
import {
  LOCK_WAIT_MS,
  badRequest,
  busy,
  columnOf,
  conflict,
  fillEmptyIdsLocked,
  getSheet,
  invalid,
  parseRevision,
  writeCells,
  type OpResult,
} from './base';
import { writeLocked } from './locked-write';
import { locateRowByName } from './rows';

type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];

const TAB = MENU_TABS.settings;
const COLUMNS = TABS.find((t) => t.name === TAB)?.columns ?? [];
const header = (field: string): string => {
  const h = COLUMNS.find((c) => c.field === field)?.header;
  if (h === undefined) throw new Error(`${TAB}タブの定義に ${field} の列がありません`);
  return h;
};
export const NAME_HEADER = header('name');
export const VALUE_HEADER = header('value');
export const REVISION_HEADER = header('revision');

const lockOf = (): GoogleAppsScript.Lock.Lock => LockService.getScriptLock();

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isRevision = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

// ---------------------------------------------------------------------------
// 純粋関数
// ---------------------------------------------------------------------------

/** 今の設定に、送った値（設定の欄名ごと）を重ねる。元の配列は変えない */
export function mergeSettings(
  settings: SheetRows<SettingSheetRow>,
  values: Readonly<Record<string, SettingSheetRow['value']>>,
): SheetRows<SettingSheetRow> {
  return {
    rows: settings.rows.map((r) => {
      const def = SETTING_ROWS.find((s) => s.name === r.name);
      return def !== undefined && Object.prototype.hasOwnProperty.call(values, def.field)
        ? { ...r, value: values[def.field] as SettingSheetRow['value'] }
        : r;
    }),
    rowNumbers: [...settings.rowNumbers],
  };
}

/**
 * 保存を止める誤りに絞る（validation.md §3）。設定タブの誤りのうち、column か places の行の設定名が、保存する設定名と同じもの。
 * タブ全体の誤り（places が空）と、保存しない設定の誤りは止めない。
 */
export function settingErrorsToStop(
  errors: readonly ValidationError[],
  settings: SheetRows<SettingSheetRow>,
  names: readonly string[],
): ValidationError[] {
  const nameAt = (row: number): string | undefined =>
    settings.rows[settings.rowNumbers.indexOf(row)]?.name;
  return errors.filter(
    (e) =>
      e.tab === TAB &&
      e.places.length > 0 &&
      e.places.some((p) => names.includes(nameAt(p.row) ?? '')),
  );
}

/** 通知先メールの形式の誤り（validation.md §3）。公開の検証には入れず、保存の前だけに見る。文言に、入力した値を含めない */
export function notifyEmailErrors(value: string, row: number): ValidationError[] {
  if (value.trim() === '' || isMailAddressValid(value)) return [];
  const name = SETTING_ROWS.find((s) => s.field === 'notifyEmail')!.name;
  const content =
    'メールアドレスの形が正しくありません。「name@example.com」のように入力してください。複数のときは、コンマで区切ってください';
  return [
    {
      tab: TAB,
      places: [{ row, rowId: null }],
      column: name,
      setting: 'notifyEmail',
      message: `${rowHead(TAB, row, name)}${content}`,
      target: rowTarget(TAB, name, name),
      content,
    },
  ];
}

// ---------------------------------------------------------------------------
// getSettings
// ---------------------------------------------------------------------------

const num = (v: unknown): number | null => (typeof v === 'number' ? v : null);

function toSettingsRow(settings: SheetRows<SettingSheetRow>): SettingsRow {
  const out: Record<string, unknown> = {};
  const revisions: Record<string, number> = {};
  for (const def of SETTING_ROWS) {
    const row = settings.rows.find((r) => r.name === def.name);
    const v = row?.value;
    out[def.field] =
      def.input === 'checkbox'
        ? v === true
        : def.input === 'integer'
          ? num(v)
          : def.field === 'aggregationPeriod'
            ? (def.options ?? []).includes(String(v))
              ? (v as AggregationPeriod)
              : ''
            : typeof v === 'string'
              ? v
              : '';
    revisions[def.field] = row?.revision ?? 0;
  }
  return { ...out, revisions } as unknown as SettingsRow;
}

/** 設定の画面に要るものを1回で返す。空の ID があれば、短いロックの中で振ってから返す */
export function getSettings(ctx: ModuleContext): OpResult<Data<'getSettings'>> {
  const spreadsheet = ctx.spreadsheet;
  let sheets: MenuSheets = readMenuSheets(collectRawMenuSheets(spreadsheet));
  if (assignMissingIds(sheets, Math.random).length > 0) {
    const locked = writeLocked(lockOf(), LOCK_WAIT_MS, () => fillEmptyIdsLocked(spreadsheet));
    if (!locked.ok) return busy();
    sheets = locked.value;
  }
  return {
    ok: true,
    data: {
      settings: toSettingsRow(sheets.settings),
      categories: sheets.categories.rows.map((r): CategoryRow => ({
        ...r,
        price100g: num(r.price100g),
      })),
      deliveries: sheets.deliveries.rows.map((r): DeliveryRow => ({
        ...r,
        fee: num(r.fee),
        freeShippingFrom: num(r.freeShippingFrom),
      })),
    },
  };
}

// ---------------------------------------------------------------------------
// saveSettings
// ---------------------------------------------------------------------------

type Change = { def: SettingRowDef; value: SettingSheetRow['value']; revision: number };

function validValue(def: SettingRowDef, v: unknown): boolean {
  if (def.input === 'checkbox') return typeof v === 'boolean';
  if (def.input === 'integer') return v === null || (typeof v === 'number' && Number.isFinite(v));
  return typeof v === 'string';
}

function readChanges(args: unknown): Change[] | null {
  if (!isObject(args) || !isObject(args.changes)) return null;
  const changes: Change[] = [];
  for (const key of Object.keys(args.changes)) {
    // 受付の値は saveReception で変える。知らない鍵と同じに扱う
    const def = isReceptionField(key) ? undefined : SETTING_ROWS.find((s) => s.field === key);
    const c = (args.changes as Record<string, unknown>)[key];
    if (def === undefined || !isObject(c) || !validValue(def, c.value) || !isRevision(c.revision)) {
      return null;
    }
    changes.push({ def, value: c.value as SettingSheetRow['value'], revision: c.revision });
  }
  return changes.length === 0 ? null : changes;
}

export function cellOf(def: SettingRowDef, value: SettingSheetRow['value']): unknown {
  if (def.input === 'checkbox') return value === true;
  if (def.input === 'integer') return typeof value === 'number' ? value : '';
  return inputText(String(value ?? ''));
}

export function saveSettings(ctx: ModuleContext, args: unknown): OpResult<Data<'saveSettings'>> {
  const changes = readChanges(args);
  if (changes === null) return badRequest('changes');
  const spreadsheet = ctx.spreadsheet;
  const sheets = readMenuSheets(collectRawMenuSheets(spreadsheet));
  const names = changes.map((c) => c.def.name);

  const located = changes.map((c) =>
    locateRowByName(
      TAB,
      NAME_HEADER,
      sheets.settings.rows.map((r) => r.name),
      sheets.settings.rowNumbers,
      c.def.name,
    ),
  );
  const notFound = located.flatMap((l) => (l.type === 'invalid' ? l.errors : []));
  if (notFound.length > 0) return invalid(notFound);

  const merged = mergeSettings(
    sheets.settings,
    Object.fromEntries(changes.map((c) => [c.def.field, c.value])),
  );
  const errors = [
    ...settingErrorsToStop(validateMenu({ ...sheets, settings: merged }), merged, names),
    ...changes.flatMap((c, i) => {
      const found = located[i];
      return c.def.field === 'notifyEmail' && found?.type === 'found'
        ? notifyEmailErrors(String(c.value), found.row)
        : [];
    }),
  ];
  if (errors.length > 0) return invalid(errors);

  const locked = writeLocked(lockOf(), LOCK_WAIT_MS, (): OpResult<Data<'saveSettings'>> => {
    const sheet = getSheet(spreadsheet, TAB);
    const table = readTable(sheet);
    const nameKey = normalizeHeader(NAME_HEADER);
    const revKey = normalizeHeader(REVISION_HEADER);
    const tableNames = table.rows.map((r) => normalizeHeader(r[nameKey] ?? ''));
    const targets = changes.map((c) => ({
      change: c,
      found: locateRowByName(TAB, NAME_HEADER, tableNames, table.rowNumbers, c.def.name),
    }));
    const lost = targets.flatMap((t) => (t.found.type === 'invalid' ? t.found.errors : []));
    if (lost.length > 0) return invalid(lost);
    const now = targets.map((t) => {
      const found = t.found as { type: 'found'; index: number; row: number };
      return {
        ...t,
        found,
        revision: parseRevision(table.rows[found.index]?.[revKey]),
      };
    });
    if (now.some((t) => t.revision !== t.change.revision)) {
      return conflict(Object.fromEntries(now.map((t) => [t.change.def.field, t.revision])));
    }
    const valueCol = columnOf(table.headers, VALUE_HEADER, TAB);
    const revCol = columnOf(table.headers, REVISION_HEADER, TAB);
    const revisions: Partial<Record<SettingName, number>> = {};
    for (const t of now) {
      const next = t.revision + 1;
      writeCells(sheet, t.found.row, [
        { col: valueCol, value: cellOf(t.change.def, t.change.value) },
        { col: revCol, value: next },
      ]);
      revisions[t.change.def.field as SettingName] = next;
    }
    return { ok: true, data: { revisions } };
  });
  return locked.ok ? locked.value : busy();
}
