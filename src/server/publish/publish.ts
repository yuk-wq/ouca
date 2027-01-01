// 公開の中心の処理（docs/to-be/design.md §2.14）。メニュー OUCA の「メニューを公開」と、管理画面の公開操作（T4-8）が同じものを呼ぶ。
// 準備（ロックの外。読む、検証、ID を振る、Catalog を作る）と書き込み（ロックの中）の2つに分ける。T4-8 は2つの間に下書きの照合を挟む。
import type { ModuleContext } from '../../loader/contract';
import { buildCatalog } from '../../shared/menu/catalog';
import { applyIds, assignMissingIds, type AssignedId, type RandomFn } from '../../shared/menu/ids';
import { readMenuSheets } from '../../shared/menu/read';
import type { RawMenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import { withLock, type LockLike } from '../../shared/lock';
import { receptionJson } from '../../shared/reception';
import type {
  Catalog,
  IsoDateTime,
  Reception,
  ValidatedTab,
  ValidationError,
} from '../../shared/types';
import { createMissingTabs } from '../sheets/align';
import { inputText } from '../sheets/io';
import {
  ERROR_LOG,
  ERROR_LOG_TAB,
  MENU_TABS,
  type IdTab,
  PUBLISHED_DATA_TAB as PUBLISHED_DATA,
  PUBLISH_HISTORY,
  PUBLISH_HISTORY_TAB as HISTORY,
  TABS,
  excessRowCount,
  findHeaderIndex,
  historyHeaders,
  splitIntoCells,
} from '../sheets/schema';
import { NEEDS_REPUBLISH_PROPERTY } from '../../shared/needs-republish';
import { CATALOG_CACHE, putCatalogCache } from './cache';
import { collectRawMenuSheets } from './collect';
import { historyRow } from './history';
import { planNotes, withoutOucaNotes } from './notes';
import {
  currentReception,
  putReceptionCache,
  readSheetReception,
  removeReceptionCache,
  withReception,
} from './reception';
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
      /** 豆タブのすべての行（表示と非表示の両方）の ID。変更点が、非表示にした豆と削除した豆を見分けるために使う。 */
      productIds: ReadonlySet<string>;
      /** 空の ID に振る ID。シートにはまだ書かない。 */
      assigned: AssignedId[];
      /** 準備のときに読んだ、ID を振る行のセルの値（ID の列は空）。書く前に、シートが変わっていないかを比べる元。 */
      seen: { tab: IdTab; row: number; cells: string[] }[];
    };

export type ReadyPublish = Extract<Prepared, { type: 'ready' }>;

/** 書き込みの結果。BUSY はロックが取れなかった、CHANGED は準備の後にシートが変わった（どちらも何も書かない）。 */
export type CommitOutcome =
  { ok: true; value: CommitResult } | { ok: false; code: 'BUSY' | 'CHANGED' };

export type CommitResult = {
  catalogVersion: string;
  publishedAt: IsoDateTime;
  /** 公開した豆の数（Catalog の products の数） */
  products: number;
  /** 書いた受付中 */
  accepting: boolean;
};

/** 公開で書く受付の値の決め方。停止を取り消さないように、ロックの中で呼ぶ。 */
export type ReceptionSource = (spreadsheet: Spreadsheet) => Reception;

/** 今の受付の値を引き継ぐ（管理画面の公開）。初めての公開は設定タブの値。 */
export const inheritedReception: ReceptionSource = (spreadsheet) =>
  currentReception(spreadsheet) ?? readSheetReception(spreadsheet).values;

/** 設定タブの値を使う（メニュー OUCA の「メニューを公開」）。 */
export const settingTabReception: ReceptionSource = (spreadsheet) =>
  readSheetReception(spreadsheet).values;

/** 読む、検証する、誤りがなければ空の ID を振った内容から Catalog を作る。シートに書かない。 */
export function preparePublish(spreadsheet: Spreadsheet, clock: PublishClock): Prepared {
  const raw = collectRawMenuSheets(spreadsheet);
  const sheets = readMenuSheets(raw);
  const errors = validateMenu(sheets);
  if (errors.length > 0) return { type: 'invalid', errors, raw };
  const assigned = assignMissingIds(sheets, clock.random);
  const filled = applyIds(sheets, assigned);
  const catalog = buildCatalog(filled, {
    version: formatMenuVersion(clock.now, clock.suffix),
    publishedAt: formatPublishedAt(clock.now),
  });
  const seen = assigned.map((a) => {
    const key = (Object.keys(MENU_TABS) as (keyof typeof MENU_TABS)[]).find(
      (k) => MENU_TABS[k] === a.tab,
    ) as Exclude<keyof typeof MENU_TABS, 'customers'>;
    return {
      tab: a.tab,
      row: a.row,
      cells: (raw[key][a.row - 1] ?? []).map((c) => String(c ?? '')),
    };
  });
  const productIds = new Set(filled.products.rows.map((r) => r.id));
  return { type: 'ready', catalog, productIds, assigned, seen };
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

/** 行数が足りないときは、行を足す（行数が減らなくても、減っても、書ける）。 */
export function ensureRows(sheet: GoogleAppsScript.Spreadsheet.Sheet, needed: number): void {
  const max = sheet.getMaxRows();
  if (needed > max) sheet.insertRowsAfter(max, needed - max);
}

/**
 * 振った ID を書く。書く前に、振る先の行を読み直し、準備のときと違う（ID のセルが埋まった、ほかの値が変わった）ときは、何も書かずに false を返す。
 */
function writeAssignedIds(
  spreadsheet: Spreadsheet,
  assigned: readonly AssignedId[],
  seen: ReadyPublish['seen'],
): boolean {
  const tabs = [...new Set(assigned.map((a) => a.tab))];
  const targets = tabs.map((tab) => {
    const sheet = getSheet(spreadsheet, tab);
    const column = idColumn(sheet, tab);
    const mine = assigned.filter((a) => a.tab === tab);
    const values = sheet
      .getRange(1, 1, Math.max(...mine.map((a) => a.row)), sheet.getMaxColumns())
      .getDisplayValues();
    const same = seen
      .filter((r) => r.tab === tab)
      .every((r) => {
        const now = values[r.row - 1] ?? [];
        return now.length === r.cells.length && now.every((c, i) => c === r.cells[i]);
      });
    return { sheet, column, mine, same };
  });
  if (targets.some((t) => !t.same)) return false;
  for (const { sheet, column, mine } of targets) {
    for (const a of mine) sheet.getRange(a.row, column).setValue(a.id);
  }
  return true;
}

/**
 * `_公開データ` の A 列（公開した内容）を書く。前回と今回の多い方の行まで、余りを空の文字で埋めて1回で書く
 * （前回より少ない数のセルになったときは、余った下のセルが空になる）。公開と、システムを更新の republish が使う。
 */
export function writePublishedJson(sheet: GoogleAppsScript.Spreadsheet.Sheet, json: string): void {
  const parts = splitIntoCells(json);
  const rows = Math.max(parts.length, sheet.getLastRow());
  ensureRows(sheet, rows);
  sheet.getRange(1, 1, rows, 4).setNumberFormat(TEXT_FORMAT);
  // 書式 @ だけでは、先頭が = や + のセルが数式になる（U-2 の A7）ので、先頭に ' を付けて書く。読むときは ' のない文字になる
  sheet
    .getRange(1, 1, rows, 1)
    .setValues(Array.from({ length: rows }, (_, i) => [inputText(parts[i] ?? '')]));
}

/** `_公開データ` を書く。D1 は受付の値で、A列と同じ値にする。 */
function writePublishedData(spreadsheet: Spreadsheet, catalog: Catalog, json: string): void {
  const sheet = getSheet(spreadsheet, PUBLISHED_DATA);
  writePublishedJson(sheet, json);
  // D1 の JSON は { で始まるので、数式にならない
  sheet
    .getRange(1, 2, 1, 3)
    .setValues([[catalog.version, catalog.publishedAt, receptionJson(catalog.settings)]]);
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
  ensureRows(sheet, next);
  const range = sheet.getRange(next, 1, 1, row.length);
  range.setNumberFormat(TEXT_FORMAT);
  // 内容の列は、先頭が = や + の分けたセルが数式にならないように、先頭に ' を付けて書く
  range.setValues([row.map((cell, i) => (i < HISTORY_FIXED_COLUMNS ? cell : inputText(cell)))]);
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
  receptionOf: ReceptionSource,
): CommitOutcome {
  const { assigned, seen } = prepared;
  const locked = withLock(lock, LOCK_WAIT_MS, (): CommitResult | 'CHANGED' => {
    let catalog: Catalog;
    let json: string;
    // 書き込みの失敗は flush で出ることもあるので、flush まで含めて受ける
    try {
      try {
        getSheet(spreadsheet, PUBLISHED_DATA);
        if (!writeAssignedIds(spreadsheet, assigned, seen)) return 'CHANGED';
        createMissingTabs(spreadsheet, [HISTORY, ERROR_LOG_TAB]);
        const reception = receptionOf(spreadsheet);
        catalog = withReception(prepared.catalog, reception);
        json = JSON.stringify(catalog);
        writeHistory(spreadsheet, catalog, json);
        trimErrorLog(spreadsheet);
        // `_公開データ` を最後に書く。書いた時点で公開が確定する
        writePublishedData(spreadsheet, catalog, json);
      } finally {
        // 書く途中で例外になっても、ロックを外す前に確定させる（docs/to-be/spec/loader.md §9）
        SpreadsheetApp.flush();
      }
    } catch (error) {
      // 途中で失敗したときは、古いメニューのキャッシュを読まれないように、見出しを消す（消せなくても、元の例外を伝える）
      try {
        CacheService.getScriptCache()!.remove(CATALOG_CACHE.headKey);
      } catch {
        // 何もしない
      }
      removeReceptionCache();
      throw error;
    }
    try {
      PropertiesService.getScriptProperties().deleteProperty(NEEDS_REPUBLISH_PROPERTY);
    } catch {
      // 消せなくても、公開は成功として扱う
    }
    try {
      putCatalogCache(CacheService.getScriptCache()!, json, catalog.version);
    } catch {
      // シートへの書き込みは済んでいるので、公開は成功として扱う。読む側はシートから読む
    }
    const { accepting, closedMessage, notice } = catalog.settings;
    putReceptionCache({ accepting, closedMessage, notice });
    return {
      catalogVersion: catalog.version,
      publishedAt: catalog.publishedAt,
      products: catalog.products.length,
      accepting,
    };
  });
  if (!locked.ok) return locked;
  return locked.value === 'CHANGED'
    ? { ok: false, code: 'CHANGED' }
    : { ok: true, value: locked.value };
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
    // メモのないセルは、空の文字でも null でも、メモなしとして扱う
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
  const result = commitPublish(
    spreadsheet,
    prepared,
    LockService.getScriptLock(),
    settingTabReception,
  );
  if (!result.ok) {
    SpreadsheetApp.getUi().alert(
      result.code === 'BUSY' ? PUBLISH_TEXTS.busy : PUBLISH_TEXTS.changed,
    );
    return;
  }
  spreadsheet.toast(PUBLISH_TEXTS.published(result.value.products, result.value.accepting));
}
