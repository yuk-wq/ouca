// T4-0 の保存とキャッシュと読む時間の検証（spikes/T4-0-storage/DESIGN.md）。
// 一番外側の名前は、build.mjs が作る onOpen とメニューの関数だけ。ここの export はその中身。
// 保存形式とキャッシュの読み書きは、ローダーのコード（src/loader/）をそのまま使う。
// ログとまとめに、本文、例外の文、メールアドレスを書かない（例外は種類だけ）。
import {
  CACHE_CHUNK_CHARS,
  describeError,
  encodeSlot,
  fileCacheKey,
  headerCacheKey,
  parseSlotHeader,
  splitText,
  type Slot,
  type SlotHeader,
} from '../../../src/loader/codec';
import {
  CACHE_SECONDS,
  readSlotFile,
  readSlotHeader,
  type CacheLike,
  type SheetLike,
} from '../../../src/loader/storage';
import { makeVerifyBundle, type VerifySize } from './bundle';
import { compareCells } from './compare';
import { judge } from './judge';
import { factsFromLogRows, LOG_HEADER, logRowFromFact, summaryRows } from './log';
import { makeEmojiText, makeThreeByteText } from './text';

const LOG_TAB = 'T4-0 ログ';
const SUMMARY_TAB = 'T4-0 まとめ';
/** 1つの操作は 6 分に収める。これを超えそうなら、次の段に進まず、どこまで進んだかを記録して止まる。 */
const SOFT_LIMIT_MS = 270_000;

/** 列 A〜D と、書く先（DESIGN.md §2）。tabIndex 1 は見込み、2 は大きい。 */
const COLUMNS = {
  A: { tab: '_T4-0検証1', sheetColumn: 1, slot: 'A', size: 'expected', formatText: true },
  B: { tab: '_T4-0検証1', sheetColumn: 2, slot: 'B', size: 'expected', formatText: false },
  C: { tab: '_T4-0検証2', sheetColumn: 1, slot: 'A', size: 'large', formatText: true },
  D: { tab: '_T4-0検証2', sheetColumn: 2, slot: 'B', size: 'large', formatText: false },
} as const satisfies Record<
  string,
  { tab: string; sheetColumn: number; slot: Slot; size: VerifySize; formatText: boolean }
>;
type ColumnName = keyof typeof COLUMNS;

const NO_CACHE: CacheLike = {
  get: () => null,
  getAll: () => ({}),
  put: () => undefined,
  putAll: () => undefined,
};

type FactInput = {
  item: string;
  target: string;
  name?: string;
  run?: number;
  value: number | boolean | string;
};

// ---- ログ ----

function ss(): GoogleAppsScript.Spreadsheet.Spreadsheet {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function tab(name: string): GoogleAppsScript.Spreadsheet.Sheet {
  const s = ss();
  return s.getSheetByName(name) ?? s.insertSheet(name);
}

function logFacts(facts: FactInput[]): void {
  if (facts.length === 0) return;
  const sheet = tab(LOG_TAB);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, LOG_HEADER.length).setValues([LOG_HEADER]);
  }
  const start = sheet.getLastRow() + 1;
  const at = new Date();
  const rows = facts.map((f) => logRowFromFact(at, f));
  sheet.getRange(start, 1, rows.length, 1).setNumberFormat('@');
  sheet.getRange(start, 1, rows.length, LOG_HEADER.length).setValues(rows);
  SpreadsheetApp.flush();
}

/** 操作を囲む。例外は種類だけ記録する。 */
function guarded(operation: string, body: () => void): void {
  try {
    body();
    ss().toast(`${operation}: 終わりました`, 'T4-0 検証', 5);
  } catch (error) {
    logFacts([{ item: 'operationError', target: operation, value: describeError(error) }]);
    ss().toast(
      `${operation}: 例外（${describeError(error)}）。ログを見てください`,
      'T4-0 検証',
      10,
    );
  }
}

// ---- 保存と読み直し（項目 1、2） ----

function codeSheet(column: ColumnName): GoogleAppsScript.Spreadsheet.Sheet {
  return tab(COLUMNS[column].tab);
}

function saveAndVerify(column: ColumnName): void {
  const c = COLUMNS[column];
  const bundle = makeVerifyBundle(c.size, __T40_CODE_SOURCE__);
  const id = Utilities.getUuid();
  const cells = encodeSlot(bundle, id);
  const sheet = codeSheet(column);
  if (sheet.getMaxRows() < cells.length)
    sheet.insertRowsAfter(sheet.getMaxRows(), cells.length - sheet.getMaxRows());
  sheet.getRange(1, c.sheetColumn, sheet.getMaxRows(), 1).clearContent();
  const range = sheet.getRange(1, c.sheetColumn, cells.length, 1);
  const maxCellChars = cells.reduce((m, v) => Math.max(m, v.length), 0);
  const facts: FactInput[] = [
    { item: 'rows', target: column, value: cells.length },
    { item: 'maxCellChars', target: column, value: maxCellChars },
  ];

  const writeStart = Date.now();
  try {
    if (c.formatText) range.setNumberFormat('@');
    range.setValues(cells.map((v) => [v]));
    SpreadsheetApp.flush();
    facts.push({ item: 'writeError', target: column, value: '' });
  } catch (error) {
    facts.push({ item: 'writeError', target: column, value: describeError(error) });
    logFacts(facts);
    return;
  }
  facts.push({ item: 'writeMs', target: column, value: Date.now() - writeStart });

  const readStart = Date.now();
  const actual = range.getValues();
  facts.push({ item: 'readMs', target: column, value: Date.now() - readStart });
  const cmp = compareCells(cells, actual);
  facts.push({ item: 'matchedCells', target: column, value: cmp.matched });
  if (cmp.first) {
    facts.push(
      { item: 'firstMismatchRow', target: column, value: cmp.first.row },
      { item: 'firstMismatchLengthDiff', target: column, value: cmp.first.lengthDiff ?? 'none' },
      { item: 'firstMismatchType', target: column, value: cmp.first.type },
    );
  }

  // ファイルごとに、ローダーの読む関数（キャッシュなし）で元の本文に戻るか
  const header = readSlotHeader(sheet as SheetLike, NO_CACHE, c.slot, id);
  for (const f of bundle.files) {
    let restored = false;
    let errorType = '';
    try {
      restored =
        header !== null &&
        readSlotFile(sheet as SheetLike, NO_CACHE, c.slot, header, f.name) === f.source;
    } catch (error) {
      errorType = describeError(error);
    }
    facts.push({ item: 'fileRestored', target: column, name: f.name, value: restored });
    if (errorType)
      facts.push({ item: 'readError', target: column, name: f.name, value: errorType });
  }
  logFacts(facts);
}

export function t40SaveExpectedA(): void {
  guarded('1a. 保存と読み直し（見込み、A 列）', () => saveAndVerify('A'));
}

export function t40SaveExpectedB(): void {
  guarded('1b. 保存と読み直し（見込み、B 列）', () => saveAndVerify('B'));
}

export function t40SaveLargeC(): void {
  guarded('2a. 保存と読み直し（大きい、C 列）', () => saveAndVerify('C'));
}

export function t40SaveLargeD(): void {
  guarded('2b. 保存と読み直し（大きい、D 列）', () => saveAndVerify('D'));
}

// ---- キャッシュ（項目 3） ----

function headerOf(column: ColumnName): SlotHeader | null {
  const c = COLUMNS[column];
  const cell = codeSheet(column).getRange(1, c.sheetColumn, 1, 1).getValues()[0]?.[0];
  return parseSlotHeader(cell);
}

/** その保存場所のキャッシュの鍵（見出しと、各ファイルの断片の数と断片）。 */
function slotCacheKeys(slot: Slot, header: SlotHeader): string[] {
  const keys = [headerCacheKey(slot, header.id)];
  for (const f of header.files) {
    keys.push(fileCacheKey(slot, header.id, f.name, 'n'));
    const chunks = Math.ceil(f.length / CACHE_CHUNK_CHARS) + 1;
    for (let i = 0; i < chunks; i++) keys.push(fileCacheKey(slot, header.id, f.name, i));
  }
  return keys;
}

function cacheCheck(): void {
  const cache = CacheService.getScriptCache();
  const sheet = codeSheet('A');
  const header = headerOf('A');
  if (!header) {
    logFacts([{ item: 'cachePutError', target: 'bundle', value: 'NoHeader' }]);
    return;
  }
  const slot = COLUMNS.A.slot;
  const bundle = makeVerifyBundle('expected', __T40_CODE_SOURCE__);
  cache.removeAll(slotCacheKeys(slot, header));
  const facts: FactInput[] = [];

  // バンドル: ローダーと同じ鍵と値で、見出しとファイルごとに置く（期限 21,600 秒）
  let bundleError = '';
  const putStart = Date.now();
  try {
    cache.putAll({ [headerCacheKey(slot, header.id)]: JSON.stringify(header) }, CACHE_SECONDS);
    for (const f of bundle.files) {
      const chunks = splitText(f.source, CACHE_CHUNK_CHARS);
      const entries: Record<string, string> = {
        [fileCacheKey(slot, header.id, f.name, 'n')]: String(chunks.length),
      };
      chunks.forEach((chunk, i) => {
        entries[fileCacheKey(slot, header.id, f.name, i)] = chunk;
      });
      cache.putAll(entries, CACHE_SECONDS);
    }
  } catch (error) {
    bundleError = describeError(error);
  }
  facts.push(
    { item: 'cachePutError', target: 'bundle', value: bundleError },
    { item: 'cachePutMs', target: 'bundle', value: Date.now() - putStart },
  );

  // 読み直し: ローダーの読む関数。シートに触れたら、キャッシュから読めていない
  let sheetTouched = false;
  const lazy = (): SheetLike => {
    sheetTouched = true;
    return sheet as SheetLike;
  };
  const getStart = Date.now();
  let restored = false;
  try {
    const h = readSlotHeader(lazy, cache, slot, header.id);
    restored =
      h !== null &&
      bundle.files.every((f) => readSlotFile(lazy, cache, slot, h, f.name) === f.source) &&
      !sheetTouched;
  } catch {
    restored = false;
  }
  facts.push(
    { item: 'cacheRestored', target: 'bundle', value: restored },
    { item: 'cacheGetMs', target: 'bundle', value: Date.now() - getStart },
  );

  // 30,000 字の値を2つ
  const values = {
    threeByte: makeThreeByteText(CACHE_CHUNK_CHARS),
    emoji: makeEmojiText(CACHE_CHUNK_CHARS),
  };
  for (const [target, value] of Object.entries(values)) {
    const key = `OUCA_T40.${target}`;
    let error = '';
    const start = Date.now();
    try {
      cache.put(key, value, CACHE_SECONDS);
    } catch (e) {
      error = describeError(e);
    }
    const putMs = Date.now() - start;
    const readStart = Date.now();
    let ok = false;
    try {
      ok = cache.get(key) === value;
    } catch {
      ok = false;
    }
    facts.push(
      { item: 'cachePutError', target, value: error },
      { item: 'cachePutMs', target, value: putMs },
      { item: 'cacheRestored', target, value: ok },
      { item: 'cacheGetMs', target, value: Date.now() - readStart },
    );
  }
  logFacts(facts);
}

export function t40Cache(): void {
  guarded('3. キャッシュ', cacheCheck);
}

// ---- 読む時間（項目 4） ----

const RUNS = 5;

function measureRuns(column: ColumnName, kind: 'cache' | 'sheet', target: string): void {
  const cache = CacheService.getScriptCache();
  const sheet = codeSheet(column);
  const header = headerOf(column);
  if (!header) {
    logFacts([{ item: 'stopped', target, value: 'NoHeader' }]);
    return;
  }
  const slot = COLUMNS[column].slot;
  const started = Date.now();
  for (let run = 0; run < RUNS; run++) {
    if (Date.now() - started > SOFT_LIMIT_MS) {
      logFacts([{ item: 'stopped', target, run, value: 'time' }]);
      return;
    }
    if (kind === 'sheet') cache.removeAll(slotCacheKeys(slot, header));
    const complete = isCacheComplete(cache, slot, header);
    let sheetTouched = false;
    const lazy = (): SheetLike => {
      sheetTouched = true;
      return sheet as SheetLike;
    };
    const t0 = Date.now();
    const h = readSlotHeader(lazy, cache, slot, header.id);
    const source = h ? readSlotFile(lazy, cache, slot, h, 'Code') : null;
    const t1 = Date.now();
    let evalError = '';
    try {
      if (source !== null) new Function(source)();
    } catch (error) {
      evalError = describeError(error);
    }
    const t2 = Date.now();
    logFacts([
      { item: 'cacheComplete', target, run, value: complete },
      { item: 'readMs', target, run, value: t1 - t0 },
      { item: 'evalMs', target, run, value: t2 - t1 },
      { item: 'readFrom', target, run, value: sheetTouched ? 'sheet' : 'cache' },
      ...(evalError ? [{ item: 'evalError', target, run, value: evalError }] : []),
      { item: 'totalMs', target, run, value: t2 - t0 },
    ]);
  }
}

/** 読む前に、キャッシュに見出しと Code の断片がすべてあるか。 */
function isCacheComplete(
  cache: GoogleAppsScript.Cache.Cache,
  slot: Slot,
  header: SlotHeader,
): boolean {
  if (cache.get(headerCacheKey(slot, header.id)) === null) return false;
  const n = cache.get(fileCacheKey(slot, header.id, 'Code', 'n'));
  if (n === null || !/^\d+$/.test(n)) return false;
  const keys = Array.from({ length: Number(n) }, (_, i) =>
    fileCacheKey(slot, header.id, 'Code', i),
  );
  const all = cache.getAll(keys);
  return keys.every((k) => typeof all[k] === 'string');
}

export function t40TimeExpected(): void {
  guarded('4a. 読む時間（見込み）', () => {
    measureRuns('A', 'cache', 'cache');
    measureRuns('A', 'sheet', 'sheet');
  });
}

export function t40TimeLarge(): void {
  guarded('4b. 読む時間（大きい）', () => {
    // キャッシュから測る前に、ローダーの読む関数で一度読んで、キャッシュに置く
    const header = headerOf('C');
    if (header) {
      const sheet = codeSheet('C');
      const cache = CacheService.getScriptCache();
      cache.removeAll(slotCacheKeys(COLUMNS.C.slot, header));
      for (const f of header.files) {
        readSlotFile(sheet as SheetLike, cache, COLUMNS.C.slot, header, f.name);
      }
      readSlotHeader(sheet as SheetLike, cache, COLUMNS.C.slot, header.id);
    }
    measureRuns('C', 'cache', 'cacheLarge');
    measureRuns('C', 'sheet', 'sheetLarge');
  });
}

// ---- まとめ（項目 5） ----

export function t40Summary(): void {
  guarded('5. まとめを作る', () => {
    const log = tab(LOG_TAB);
    const last = log.getLastRow();
    const rows = last > 1 ? log.getRange(2, 1, last - 1, LOG_HEADER.length).getValues() : [];
    const out = summaryRows(judge(factsFromLogRows(rows)));
    const sheet = tab(SUMMARY_TAB);
    sheet.clear();
    const range = sheet.getRange(1, 1, out.length, out[0]!.length);
    range.setNumberFormat('@');
    range.setValues(out);
  });
}

export function onOpen(): void {
  SpreadsheetApp.getUi()
    .createMenu('T4-0 検証')
    .addItem('1a. 保存と読み直し（見込み、A 列）', 't40SaveExpectedA')
    .addItem('1b. 保存と読み直し（見込み、B 列）', 't40SaveExpectedB')
    .addItem('2a. 保存と読み直し（大きい、C 列）', 't40SaveLargeC')
    .addItem('2b. 保存と読み直し（大きい、D 列）', 't40SaveLargeD')
    .addItem('3. キャッシュ', 't40Cache')
    .addItem('4a. 読む時間（見込み）', 't40TimeExpected')
    .addItem('4b. 読む時間（大きい）', 't40TimeLarge')
    .addItem('5. まとめを作る', 't40Summary')
    .addToUi();
}
