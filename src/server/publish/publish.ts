// 公開の中心の処理（docs/to-be/design.md §2.14）。メニュー OUCA の「メニューを公開」と、管理画面の公開操作（T4-8）が同じものを呼ぶ。
// 準備（ロックの外。読む、検証、ID を振る、Catalog を作る）と書き込み（ロックの中）の2つに分ける。T4-8 は2つの間に下書きの照合を挟む。
import type { ModuleContext } from '../../loader/contract';
import { buildCatalog } from '../../shared/menu/catalog';
import { applyIds, assignMissingIds, type AssignedId, type RandomFn } from '../../shared/menu/ids';
import { readMenuSheets } from '../../shared/menu/read';
import type { RawMenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import { withLock, type LockLike, type LockResult } from '../../shared/lock';
import type {
  Catalog,
  IsoDateTime,
  PublishedServerSettings,
  ValidatedTab,
  ValidationError,
} from '../../shared/types';
import { createMissingTabs } from '../sheets/align';
import {
  ERROR_LOG,
  ERROR_LOG_TAB,
  MENU_TABS,
  PUBLISHED_DATA_TAB as PUBLISHED_DATA,
  PUBLISH_HISTORY,
  PUBLISH_HISTORY_TAB as HISTORY,
  TABS,
  excessRowCount,
  findHeaderIndex,
  historyHeaders,
  splitIntoCells,
} from '../sheets/schema';
import { putCatalogCache } from './cache';
import { collectRawMenuSheets } from './collect';
import { historyRow } from './history';
import { planNotes, withoutOucaNotes } from './notes';
import { PUBLISH_TEXTS } from './texts';
import { formatMenuVersion, formatPublishedAt, randomSuffix } from './version';

type Spreadsheet = GoogleAppsScript.Spreadsheet.Spreadsheet;

const LOCK_WAIT_MS = 10000;
const TEXT_FORMAT = '@';
/** `_公開の履歴` の見出しのうち、内容より左の列の数 */
const HISTORY_FIXED_COLUMNS = 3;

/** 公開の時刻と乱数。メニューのバージョンと公開日時と ID の元になるので、テストで固定できるように引数で受け取る。 */
export type PublishClock = { now: Date; suffix: string; random: RandomFn };

export type Prepared =
  | { type: 'invalid'; errors: ValidationError[]; raw: RawMenuSheets }
  | {
      type: 'ready';
      catalog: Catalog;
      serverSettings: PublishedServerSettings;
      /** 空の ID に振る ID。シートにはまだ書かない。 */
      assigned: AssignedId[];
    };

export type ReadyPublish = Extract<Prepared, { type: 'ready' }>;

export type CommitResult = {
  catalogVersion: string;
  publishedAt: IsoDateTime;
  /** 公開した豆の数（Catalog の products の数） */
  products: number;
};

/** 読む、検証する、誤りがなければ空の ID を振った内容から Catalog を作る。シートに書かない。 */
export function preparePublish(spreadsheet: Spreadsheet, clock: PublishClock): Prepared {
  const raw = collectRawMenuSheets(spreadsheet);
  const sheets = readMenuSheets(raw);
  const errors = validateMenu(sheets);
  if (errors.length > 0) return { type: 'invalid', errors, raw };
  const assigned = assignMissingIds(sheets, clock.random);
  const { catalog, serverSettings } = buildCatalog(applyIds(sheets, assigned), {
    version: formatMenuVersion(clock.now, clock.suffix),
    publishedAt: formatPublishedAt(clock.now),
  });
  return { type: 'ready', catalog, serverSettings, assigned };
}

/** タブごとに、ID の列の番号を見つける。 */
function idColumn(sheet: GoogleAppsScript.Spreadsheet.Sheet, tab: string): number {
  const header = TABS.find((t) => t.name === tab)?.columns.find((c) => c.field === 'id')?.header;
  const headers = sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0] ?? [];
  const index = header === undefined ? -1 : findHeaderIndex(headers, header);
  if (index < 0) throw new Error(`${tab}タブに ID の列がありません`);
  return index + 1;
}

function getSheet(spreadsheet: Spreadsheet, name: string): GoogleAppsScript.Spreadsheet.Sheet {
  const sheet = spreadsheet.getSheetByName(name);
  if (!sheet) throw new Error(`${name}タブがありません`);
  return sheet;
}

/** 振った ID を書く。書く前に、振る先のセルが空のままか読み直し、どれかが埋まっていたら何も書かずに例外にする。 */
function writeAssignedIds(spreadsheet: Spreadsheet, assigned: readonly AssignedId[]): void {
  const tabs = [...new Set(assigned.map((a) => a.tab))];
  const targets = tabs.map((tab) => {
    const sheet = getSheet(spreadsheet, tab);
    const column = idColumn(sheet, tab);
    const mine = assigned.filter((a) => a.tab === tab);
    const values = sheet
      .getRange(1, column, Math.max(...mine.map((a) => a.row)), 1)
      .getDisplayValues();
    if (mine.some((a) => (values[a.row - 1]?.[0] ?? '') !== '')) {
      throw new Error(`${tab}タブの ID が、公開の準備の後に別の操作で入力されました`);
    }
    return { sheet, column, mine };
  });
  for (const { sheet, column, mine } of targets) {
    for (const a of mine) sheet.getRange(a.row, column).setValue(a.id);
  }
}

/** `_公開データ` を書く。前回より少ない数のセルになったときは、余った下のセルを空にする。 */
function writePublishedData(
  spreadsheet: Spreadsheet,
  prepared: ReadyPublish,
  json: string,
  serverJson: string,
): void {
  const sheet = getSheet(spreadsheet, PUBLISHED_DATA);
  const parts = splitIntoCells(json);
  const { catalog } = prepared;
  const last = sheet.getLastRow();
  if (last > parts.length)
    sheet.getRange(parts.length + 1, 1, last - parts.length, 1).clearContent();
  sheet.getRange(1, 1, parts.length, 4).setNumberFormat(TEXT_FORMAT);
  sheet.getRange(1, 1, parts.length, 1).setValues(parts.map((p) => [p]));
  sheet.getRange(1, 2, 1, 3).setValues([[catalog.version, catalog.publishedAt, serverJson]]);
}

/** `_公開の履歴` に1行足し、50回を超えた古い行を消す。内容の列が足りなければ見出しを右へ足す。 */
function writeHistory(spreadsheet: Spreadsheet, catalog: Catalog, json: string): void {
  const sheet = getSheet(spreadsheet, HISTORY);
  const row = historyRow({
    publishedAt: catalog.publishedAt,
    schemaVersion: catalog.schemaVersion,
    catalogVersion: catalog.version,
    content: json,
  });
  const needed = row.length - HISTORY_FIXED_COLUMNS;
  const existing = Math.max(1, sheet.getLastColumn() - HISTORY_FIXED_COLUMNS);
  if (needed > existing) {
    sheet.getRange(1, 1, 1, HISTORY_FIXED_COLUMNS + needed).setValues([historyHeaders(needed)]);
  }
  const next = Math.max(sheet.getLastRow(), 1) + 1;
  const range = sheet.getRange(next, 1, 1, row.length);
  range.setNumberFormat(TEXT_FORMAT);
  range.setValues([row]);
  const excess = excessRowCount(next - 1, PUBLISH_HISTORY.keep);
  if (excess > 0) sheet.deleteRows(2, excess);
}

/** `_記録` の200行を超えた古い行を消す。 */
function trimErrorLog(spreadsheet: Spreadsheet): void {
  const sheet = getSheet(spreadsheet, ERROR_LOG_TAB);
  const excess = excessRowCount(sheet.getLastRow() - 1, ERROR_LOG.keep);
  if (excess > 0) sheet.deleteRows(2, excess);
}

/**
 * ロックを取り、振った ID、`_公開データ`、`_公開の履歴`、`_記録` を書き、flush し、キャッシュを置き直して、ロックを外す。
 * ロックが取れなければ何も書かずに BUSY。振る先の ID のセルが空でなくなっていたら、何も書かずに例外。
 */
export function commitPublish(
  spreadsheet: Spreadsheet,
  prepared: ReadyPublish,
  lock: LockLike,
): LockResult<CommitResult> {
  const { catalog, serverSettings, assigned } = prepared;
  const json = JSON.stringify(catalog);
  return withLock(lock, LOCK_WAIT_MS, () => {
    try {
      getSheet(spreadsheet, PUBLISHED_DATA);
      writeAssignedIds(spreadsheet, assigned);
      createMissingTabs(spreadsheet, [HISTORY, ERROR_LOG_TAB]);
      writePublishedData(spreadsheet, prepared, json, JSON.stringify(serverSettings));
      writeHistory(spreadsheet, catalog, json);
      trimErrorLog(spreadsheet);
    } finally {
      // 書く途中で例外になっても、ロックを外す前に確定させる（docs/to-be/spec/loader.md §9）
      SpreadsheetApp.flush();
    }
    try {
      putCatalogCache(CacheService.getScriptCache()!, json, catalog.version);
    } catch {
      // シートへの書き込みは済んでいるので、公開は成功として扱う。読む側はシートから読む
    }
    return {
      catalogVersion: catalog.version,
      publishedAt: catalog.publishedAt,
      products: catalog.products.length,
    };
  });
}

/** 前回の公開で付けたメモ（「OUCA:」で始まるものだけ）を、検証する12のタブから消す。 */
function clearOucaNotes(spreadsheet: Spreadsheet): void {
  for (const [key, name] of Object.entries(MENU_TABS)) {
    if (key === 'customers') continue;
    const sheet = spreadsheet.getSheetByName(name);
    const last = sheet ? sheet.getLastRow() : 0;
    if (!sheet || last < 1) continue;
    const range = sheet.getRange(1, 1, last, sheet.getMaxColumns());
    const next = withoutOucaNotes(range.getNotes());
    if (next) range.setNotes(next);
  }
}

/** 誤りのあるセルにメモを付ける。オーナー自身のメモがあるセルには付けない。 */
function markErrors(
  spreadsheet: Spreadsheet,
  errors: readonly ValidationError[],
  raw: RawMenuSheets,
): void {
  const headers: Partial<Record<ValidatedTab, string[]>> = {};
  for (const [key, name] of Object.entries(MENU_TABS)) {
    if (key === 'customers') continue;
    const first = raw[key as Exclude<keyof typeof MENU_TABS, 'customers'>][0] ?? [];
    headers[name as ValidatedTab] = first.map((h) => String(h ?? ''));
  }
  for (const cell of planNotes(errors, headers)) {
    const range = getSheet(spreadsheet, cell.tab).getRange(cell.row, cell.column);
    if ((range.getNotes()[0]?.[0] ?? '') === '') range.setNotes([[cell.note]]);
  }
}

const defaultClock = (): PublishClock => ({
  now: new Date(),
  suffix: randomSuffix(Math.random),
  random: Math.random,
});

/** メニュー OUCA の「メニューを公開」。誤りはダイアログとセルのメモ、成功はトースト。clock を省くと今の時刻と乱数を使う。 */
export function publishMenu(ctx: ModuleContext, clock: PublishClock = defaultClock()): void {
  const spreadsheet = ctx.spreadsheet;
  clearOucaNotes(spreadsheet);
  const prepared = preparePublish(spreadsheet, clock);
  if (prepared.type === 'invalid') {
    markErrors(spreadsheet, prepared.errors, prepared.raw);
    const heading = PUBLISH_TEXTS.invalidHeading(prepared.errors.length);
    SpreadsheetApp.getUi().alert(
      [heading, '', ...prepared.errors.map((e) => e.message)].join('\n'),
    );
    return;
  }
  const result = commitPublish(spreadsheet, prepared, LockService.getScriptLock());
  if (!result.ok) {
    SpreadsheetApp.getUi().alert(PUBLISH_TEXTS.busy);
    return;
  }
  spreadsheet.toast(
    PUBLISH_TEXTS.published(result.value.products, prepared.catalog.settings.accepting),
  );
}
