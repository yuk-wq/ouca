// T4-0 の保存とキャッシュと読む時間の検証（spikes/T4-0-storage/DESIGN.md）。
// 一番外側の名前は、build.mjs が作る onOpen とメニューの関数だけ。ここの export はその中身。
// 保存形式とキャッシュの読み書きは、ローダーのコード（src/loader/）をそのまま使う。
// ログとまとめに、本文、例外の文、メールアドレスを書かない（例外は種類だけ）。
import {
  CACHE_CHUNK_CHARS,
  describeError,
  encodeSlot,
  parseSlotHeader,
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
import { bundleCacheBatches, collectCacheKeys } from './cache-plan';
import { compareCells, describeFormats } from './compare';
import { judge } from './judge';
import { factsFromLogRows, LOG_HEADER, logRowFromFact, summaryRows } from './log';
import { makeAsciiText, makeEmojiText, makeMixedText, makeThreeByteText } from './text';
import { measureOnce, restoredFiles, verifyFromCache } from './verify';

const LOG_TAB = 'T4-0 ログ';
const SUMMARY_TAB = 'T4-0 まとめ';
/** 1つの操作は 6 分に収める。これを超えそうなら、次の段に進まず、どこまで進んだかを記録して止まる。 */
const SOFT_LIMIT_MS = 270_000;
/** キャッシュの検証用の値の字数（loader.md §3.6 の1つの値の字数）。 */
const CACHE_CHARS = CACHE_CHUNK_CHARS;

/** 列 A〜D と、書く先（DESIGN.md §2）。 */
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

/** 列を保存する操作の項目（stoppedAt の target）。 */
const SAVE_ITEM: Record<ColumnName, string> = { A: '1a', B: '1b', C: '2a', D: '2b' };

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
  operationStart = Date.now();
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

// ---- 保存と読み直し（項目 1a〜2b） ----

function codeSheet(column: ColumnName): GoogleAppsScript.Spreadsheet.Sheet {
  return tab(COLUMNS[column].tab);
}

/** 1つの操作の始まりの時刻。6 分の目安は、ここから数える。 */
let operationStart = Date.now();
const overLimit = (): boolean => Date.now() - operationStart > SOFT_LIMIT_MS;

function saveAndVerify(column: ColumnName): void {
  const c = COLUMNS[column];
  const bundle = makeVerifyBundle(c.size, __T40_CODE_SOURCE__);
  const id = Utilities.getUuid();
  const cells = encodeSlot(bundle, id);
  const sheet = codeSheet(column);
  if (sheet.getMaxRows() < cells.length) {
    sheet.insertRowsAfter(sheet.getMaxRows(), cells.length - sheet.getMaxRows());
  }
  sheet.getRange(1, c.sheetColumn, sheet.getMaxRows(), 1).clearContent();
  const range = sheet.getRange(1, c.sheetColumn, cells.length, 1);
  const maxCellChars = cells.reduce((m, v) => Math.max(m, v.length), 0);
  const facts: FactInput[] = [
    { item: 'rows', target: column, value: cells.length },
    { item: 'maxCellChars', target: column, value: maxCellChars },
  ];
  if (!c.formatText) {
    // 書式を変えずに書く列は、書く前の書式の種類を記録する
    facts.push({
      item: 'preWriteFormat',
      target: column,
      value: describeFormats(range.getNumberFormats()),
    });
  }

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
  // 書いた直後に記録する。6 分で打ち切られても、書く処理の事実が残る
  logFacts(facts);
  facts.length = 0;
  if (overLimit()) {
    logFacts([{ item: 'stoppedAt', target: SAVE_ITEM[column], name: 'reread', value: 'time' }]);
    return;
  }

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
  const results = restoredFiles(bundle.files, (name) =>
    header ? readSlotFile(sheet as SheetLike, NO_CACHE, c.slot, header, name) : null,
  );
  for (const r of results) {
    facts.push({ item: 'fileRestored', target: column, name: r.name, value: r.restored });
    if (r.errorType)
      facts.push({ item: 'readError', target: column, name: r.name, value: r.errorType });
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

// ---- 5万字のセル（項目 1c） ----

const WIDE_TAB = '_T4-0検証3';
const WIDE_CELLS = ['cell1', 'cell2', 'cell3'] as const;
/** 1行目: 英数字だけ 50,000 字、2行目: 日本語と絵文字 50,000 字、3行目: 英数字だけ 50,001 字（記録だけ）。 */
const wideTexts = (): string[] => [
  makeAsciiText(50000),
  makeMixedText(50000),
  makeAsciiText(50001),
];

function saveWide(): void {
  const sheet = tab(WIDE_TAB);
  const texts = wideTexts();
  if (sheet.getMaxRows() < texts.length) {
    sheet.insertRowsAfter(sheet.getMaxRows(), texts.length - sheet.getMaxRows());
  }
  sheet.getRange(1, 1, sheet.getMaxRows(), 1).clearContent();
  sheet.getRange(1, 1, texts.length, 1).setNumberFormat('@');
  texts.forEach((text, i) => {
    const target = WIDE_CELLS[i]!;
    const range = sheet.getRange(i + 1, 1, 1, 1);
    try {
      range.setValues([[text]]);
      SpreadsheetApp.flush();
    } catch (error) {
      logFacts([{ item: 'wideWriteError', target, value: describeError(error) }]);
      return;
    }
    const actual = range.getValues()[0]?.[0];
    logFacts([
      { item: 'wideWriteError', target, value: '' },
      { item: 'wideMatched', target, value: actual === text },
      { item: 'wideChars', target, value: typeof actual === 'string' ? actual.length : 0 },
    ]);
  });
}

export function t40SaveWide(): void {
  guarded('1c. 5万字のセル', saveWide);
}

/** 1行目と2行目を、別の実行で読み直して元の文字と比べる。タブがなければ事実を残さない（まとめが未確定にする）。 */
function rereadWide(): void {
  const sheet = ss().getSheetByName(WIDE_TAB);
  if (!sheet) return;
  const texts = wideTexts();
  logFacts(
    ([0, 1] as const).map((i) => ({
      item: 'wideRereadMatched',
      target: WIDE_CELLS[i]!,
      value: sheet.getRange(i + 1, 1, 1, 1).getValues()[0]?.[0] === texts[i],
    })),
  );
}

// ---- 別の実行での読み直しとキャッシュ（項目 3） ----

function headerOf(column: ColumnName): SlotHeader | null {
  const c = COLUMNS[column];
  const cell = codeSheet(column).getRange(1, c.sheetColumn, 1, 1).getValues()[0]?.[0];
  return parseSlotHeader(cell);
}

/** バンドルを、ローダーと同じ項目と putAll で置き、ローダーの読む関数で読み直す。 */
function cacheBundle(column: 'A' | 'C', target: 'bundle' | 'bundleLarge'): void {
  const c = COLUMNS[column];
  const header = headerOf(column);
  if (!header) {
    logFacts([{ item: 'noHeader', target: column, value: true }]);
    return;
  }
  const cache = CacheService.getScriptCache();
  const bundle = makeVerifyBundle(c.size, __T40_CODE_SOURCE__);
  cache.removeAll(collectCacheKeys(c.slot, header.id, bundle.files));
  let putError = '';
  const putStart = Date.now();
  try {
    for (const batch of bundleCacheBatches(c.slot, header, bundle.files)) {
      cache.putAll(batch, CACHE_SECONDS);
    }
  } catch (error) {
    putError = describeError(error);
  }
  const putMs = Date.now() - putStart;
  const getStart = Date.now();
  const verified = verifyFromCache({
    sheet: codeSheet(column) as SheetLike,
    cache: cache as CacheLike,
    slot: c.slot,
    id: header.id,
    files: bundle.files,
  });
  logFacts([
    { item: 'cachePutError', target, value: putError },
    { item: 'cachePutMs', target, value: putMs },
    { item: 'cacheRestored', target, value: verified.restored },
    { item: 'cacheSheetTouched', target, value: verified.sheetTouched },
    { item: 'cacheGetMs', target, value: Date.now() - getStart },
  ]);
}

function cacheValues(): void {
  const cache = CacheService.getScriptCache();
  const values = {
    threeByte: makeThreeByteText(CACHE_CHARS),
    emoji: makeEmojiText(CACHE_CHARS),
  };
  for (const [target, value] of Object.entries(values)) {
    const key = `OUCA_T40.${target}`;
    cache.removeAll([key]);
    let error = '';
    const start = Date.now();
    try {
      cache.putAll({ [key]: value }, CACHE_SECONDS);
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
    logFacts([
      { item: 'cachePutError', target, value: error },
      { item: 'cachePutMs', target, value: putMs },
      { item: 'cacheRestored', target, value: ok },
      { item: 'cacheGetMs', target, value: Date.now() - readStart },
    ]);
  }
}

/** 列の全ファイルを、キャッシュを使わずにローダーの読む関数で読み直す（書いた実行と別の実行）。 */
function rereadColumns(columns: ColumnName[], operation: '3a' | '3b'): void {
  const bundles: Record<VerifySize, ReturnType<typeof makeVerifyBundle> | null> = {
    expected: null,
    large: null,
  };
  for (const column of columns) {
    if (overLimit()) {
      logFacts([{ item: 'stoppedAt', target: operation, name: column, value: 'time' }]);
      return;
    }
    const c = COLUMNS[column];
    const header = headerOf(column);
    if (!header) {
      logFacts([{ item: 'noHeader', target: column, value: true }]);
      continue;
    }
    const bundle = (bundles[c.size] ??= makeVerifyBundle(c.size, __T40_CODE_SOURCE__));
    const sheet = codeSheet(column) as SheetLike;
    const results = restoredFiles(bundle.files, (name) =>
      readSlotFile(sheet, NO_CACHE, c.slot, header, name),
    );
    logFacts(
      results.flatMap((r): FactInput[] => [
        { item: 'rereadRestored', target: column, name: r.name, value: r.restored },
        ...(r.errorType
          ? [{ item: 'rereadError', target: column, name: r.name, value: r.errorType }]
          : []),
      ]),
    );
  }
}

/** 見込みと大きいのバンドルと、30,000 字の2つの値を、ローダーと同じ項目と putAll で置いて読む。 */
function cacheAll(): void {
  // 多くを置くと期限の前に消え得る（資料 cache-expiration-hint。どの項目から消えるかは資料に書かれていない。未確認）ので、4a で使う見込みは最後に置く。消えたときは、V3 のキャッシュからの行が「未確定」になり、押し直す項目に出る
  cacheBundle('C', 'bundleLarge');
  if (overLimit()) {
    logFacts([{ item: 'stoppedAt', target: '3c', name: 'values', value: 'time' }]);
    return;
  }
  cacheValues();
  if (overLimit()) {
    logFacts([{ item: 'stoppedAt', target: '3c', name: 'bundle', value: 'time' }]);
    return;
  }
  cacheBundle('A', 'bundle');
}

export function t40RereadExpected(): void {
  guarded('3a. 別の実行での読み直し（見込み）', () => {
    rereadColumns(['A', 'B'], '3a');
    if (overLimit()) {
      logFacts([{ item: 'stoppedAt', target: '3a', name: 'wide', value: 'time' }]);
      return;
    }
    rereadWide();
  });
}

export function t40RereadLarge(): void {
  guarded('3b. 別の実行での読み直し（大きい）', () => rereadColumns(['C', 'D'], '3b'));
}

export function t40Cache(): void {
  guarded('3c. キャッシュ', cacheAll);
}

// ---- 読む時間（項目 4a、4b） ----

const RUNS = 5;

function measureRuns(column: ColumnName, kind: 'cache' | 'sheet', target: string): void {
  const c = COLUMNS[column];
  const header = headerOf(column);
  if (!header) {
    logFacts([{ item: 'noHeader', target: column, value: true }]);
    return;
  }
  const bundle = makeVerifyBundle(c.size, __T40_CODE_SOURCE__);
  const keys = collectCacheKeys(c.slot, header.id, bundle.files);
  const env = {
    now: () => Date.now(),
    getCache: () =>
      CacheService.getScriptCache() as CacheLike & { removeAll(keys: string[]): void },
    findSheet: () => ss().getSheetByName(c.tab) as SheetLike | null,
    evaluate: (source: string) => {
      new Function(source)();
    },
  };
  for (let run = 0; run < RUNS; run++) {
    if (overLimit()) {
      logFacts([{ item: 'stoppedAt', target, run, value: 'time' }]);
      return;
    }
    const r = measureOnce(env, {
      slot: c.slot,
      id: header.id,
      kind,
      run,
      startedAt: operationStart,
      keys,
    });
    logFacts([
      { item: 'readMs', target, run, value: r.readMs },
      { item: 'evalMs', target, run, value: r.evalMs },
      { item: 'readFrom', target, run, value: r.readFrom },
      { item: 'evalError', target, run, value: r.evalError },
      { item: 'evaluated', target, run, value: r.evaluated },
      ...(r.readError ? [{ item: 'readError', target, run, value: r.readError }] : []),
      { item: 'totalMs', target, run, value: r.totalMs },
    ]);
  }
}

export function t40TimeExpected(): void {
  guarded('4a. 読む時間（見込み）', () => {
    measureRuns('A', 'cache', 'cache');
    measureRuns('A', 'sheet', 'sheet');
  });
}

export function t40TimeLarge(): void {
  guarded('4b. 読む時間（大きい）', () => {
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
    .addItem('1c. 5万字のセル', 't40SaveWide')
    .addItem('2a. 保存と読み直し（大きい、C 列）', 't40SaveLargeC')
    .addItem('2b. 保存と読み直し（大きい、D 列）', 't40SaveLargeD')
    .addItem('3a. 別の実行での読み直し（見込み）', 't40RereadExpected')
    .addItem('3b. 別の実行での読み直し（大きい）', 't40RereadLarge')
    .addItem('3c. キャッシュ', 't40Cache')
    .addItem('4a. 読む時間（見込み）', 't40TimeExpected')
    .addItem('4b. 読む時間（大きい）', 't40TimeLarge')
    .addItem('5. まとめを作る', 't40Summary')
    .addToUi();
}
