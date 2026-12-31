// 受付の停止と再開、受付停止の文言、お知らせの操作（#273。docs/to-be/spec/admin-api.md §5.4）。
// 下書きの誤りや公開中のメニューの破損で停止できなくならないように、下書きの検証をせず、設定タブと D1 だけを扱う。
import type { ModuleContext } from '../../loader/contract';
import type { ModuleOpMap, ReceptionState } from '../../shared/admin-api';
import { withLock } from '../../shared/lock';
import {
  RECEPTION_FIELDS,
  receptionFits,
  receptionJson,
  receptionTooLongError,
} from '../../shared/reception';
import type { Reception } from '../../shared/types';
import {
  currentReception,
  putReceptionCache,
  readSheetReception,
  removeReceptionCache,
} from '../publish/reception';
import { readTable } from '../sheets/io';
import {
  MENU_TABS,
  PUBLISHED_DATA_CELLS,
  PUBLISHED_DATA_TAB,
  SETTING_ROWS,
  normalizeHeader,
} from '../sheets/schema';
import {
  LOCK_WAIT_MS,
  badRequest,
  busy,
  columnOf,
  conflict,
  getSheet,
  invalid,
  parseRevision,
  writeCells,
  type OpResult,
} from './base';
import { locateRowByName } from './rows';
import { NAME_HEADER, REVISION_HEADER, VALUE_HEADER, cellOf } from './settings';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;
type Data<Op extends keyof ModuleOpMap> = ModuleOpMap[Op]['data'];
type Args = ModuleOpMap['saveReception']['args'];
type PerField<T> = Record<keyof Reception, T>;

const TAB = MENU_TABS.settings;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isRevision = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

/** 引数の形を確かめ、文の前後の空白を、設定タブを読むときと同じに除く。形が違えば null */
function readArgs(args: unknown): Args | null {
  if (!isObject(args) || !isObject(args.values) || !isObject(args.revisions)) return null;
  const { accepting, closedMessage, notice } = args.values;
  const revisions = args.revisions;
  if (
    typeof accepting !== 'boolean' ||
    typeof closedMessage !== 'string' ||
    typeof notice !== 'string' ||
    !RECEPTION_FIELDS.every((field) => isRevision(revisions[field]))
  ) {
    return null;
  }
  return {
    values: {
      accepting,
      closedMessage: normalizeHeader(closedMessage),
      notice: normalizeHeader(notice),
    },
    revisions: revisions as PerField<number>,
  };
}

const isPublished = (sheet: GoogleAppsScript.Spreadsheet.Sheet): boolean =>
  String(sheet.getRange(PUBLISHED_DATA_CELLS.menu).getValue() ?? '') !== '';

/** 受付の画面に要る値。ロックを取らず、何も書かない。 */
export function getReception(ctx: ModuleContext): OpResult<Data<'getReception'>> {
  // 更新番号を先に読む。別の保存が間に入っても、古い値に新しい番号が付いて上書きすることを起こしにくい
  const sheet = readSheetReception(ctx.spreadsheet);
  const current = currentReception(ctx.spreadsheet);
  return {
    ok: true,
    data: {
      ...(current ?? sheet.values),
      published: current !== null,
      revisions: sheet.revisions,
    },
  };
}

/** ロックの中の処理。行と更新番号を確かめ、設定タブの3行、最後に D1 の順に書く */
function write(spreadsheet: Spreadsheet, { values, revisions }: Args): OpResult<ReceptionState> {
  const published = getSheet(spreadsheet, PUBLISHED_DATA_TAB);
  const sheet = getSheet(spreadsheet, TAB);
  const table = readTable(sheet);
  const nameKey = normalizeHeader(NAME_HEADER);
  const names = table.rows.map((r) => normalizeHeader(r[nameKey] ?? ''));
  const targets = RECEPTION_FIELDS.map((field) => {
    const def = SETTING_ROWS.find((s) => s.field === field)!;
    return {
      field,
      def,
      found: locateRowByName(TAB, NAME_HEADER, names, table.rowNumbers, def.name),
    };
  });
  const lost = targets.flatMap((t) => (t.found.type === 'invalid' ? t.found.errors : []));
  if (lost.length > 0) return invalid(lost);
  const now = targets.map((t) => {
    const found = t.found as { type: 'found'; index: number; row: number };
    const revision = parseRevision(table.rows[found.index]?.[normalizeHeader(REVISION_HEADER)]);
    return { ...t, row: found.row, revision };
  });
  if (!receptionFits(values)) {
    const rowOf = (field: keyof Reception) => now.find((t) => t.field === field)!.row;
    return invalid([receptionTooLongError(rowOf('closedMessage'), rowOf('notice'))]);
  }
  if (now.some((t) => t.revision !== revisions[t.field])) {
    return conflict(Object.fromEntries(now.map((t) => [t.field, t.revision])));
  }
  const valueCol = columnOf(table.headers, VALUE_HEADER, TAB);
  const revCol = columnOf(table.headers, REVISION_HEADER, TAB);
  const next = {} as PerField<number>;
  for (const t of now) {
    next[t.field] = t.revision + 1;
    writeCells(sheet, t.row, [
      { col: valueCol, value: cellOf(t.def, values[t.field]) },
      { col: revCol, value: next[t.field] },
    ]);
  }
  // D1 を書いた時点で反映が確定する。{ で始まるので、数式にならない
  const cell = published.getRange(PUBLISHED_DATA_CELLS.serverSettings);
  cell.setNumberFormat('@');
  cell.setValue(receptionJson(values));
  return { ok: true, data: { ...values, published: isPublished(published), revisions: next } };
}

/** 受付の値を、目的の状態で3つとも書く。公開はせず、メニュー（A列）とそのキャッシュに触らない。 */
export function saveReception(ctx: ModuleContext, args: unknown): OpResult<Data<'saveReception'>> {
  const parsed = readArgs(args);
  if (parsed === null) return badRequest('values, revisions');
  const locked = withLock(LockService.getScriptLock(), LOCK_WAIT_MS, () => {
    let result: OpResult<ReceptionState>;
    // 書き込みの失敗は flush で出ることもあるので、flush まで含めて受ける
    try {
      try {
        result = write(ctx.spreadsheet, parsed);
      } finally {
        SpreadsheetApp.flush();
      }
    } catch (error) {
      removeReceptionCache();
      throw error;
    }
    if (result.ok) putReceptionCache(parsed.values);
    return result;
  });
  return locked.ok ? locked.value : busy();
}
