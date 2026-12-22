// main.ts を動かすための GAS のテストダブル（SpreadsheetApp、CacheService、Utilities）と、時間を進められるテストダブルの Date.now。
// テストダブルの Cache は test/fakes.ts の makeFakeCache を元にする。
//
// 本物と違い得る点
// - Sheet: 新しいタブの行数は 1000 行（本物の既定）。範囲が行数を超えれば例外にする。セルの字数の上限はテストダブルに持たせない（本物が 50,000 字を超えて例外にするかは未確認。Drive の資料は Excel から変換するときの目安だけ）。
//   行数の例外は本物の動作を写したもの。書く処理の例外が要るテストは failSetValues か failSetValuesAt で明示的に起こす
// - Sheet: 書式が「書式なしテキスト」でないセルに数式や数値に見える文字列を書いても、テストダブルは文字列のまま保存する。
//   本物は数式や数値に変えてしまう（これが V1b の確かめたいこと）。テストダブルでその壊れ方を再現するときは、tamper で書き込み後の値を差し替える
// - Sheet: getNumberFormats の既定の値は 'General' とした。本物の自動の書式がどう返るかは未確認
// - Sheet: setValues が時間を使う（遅い）ことは、onSetValues で Date.now を進めて表す。本物の時間とは関係がない
// - Cache: 期限、1つの値の大きさの上限、全体の上限はない。本物は期限より先に項目が消え得る。
//   壊れた Cache（置いても消える、置くと先の項目が消える）は、その本物の振る舞いの一部を単純にしたもの
// - Utilities.getUuid: 通し番号から作る。本物は UUID
// - Date.now: 手で進める。main.ts の `new Date()`（ログの時刻）は偽にしない
import { vi } from 'vitest';
import { makeFakeCache } from './fakes';

// ---- 時間 ----

export type Clock = { now(): number; advance(ms: number): void; set(t: number): void };

/** Date.now を偽にする。afterEach で vi.restoreAllMocks() を呼ぶこと。 */
export function installClock(start = Date.now()): Clock {
  let t = start;
  vi.spyOn(Date, 'now').mockImplementation(() => t);
  return { now: () => t, advance: (ms) => void (t += ms), set: (v) => void (t = v) };
}

// ---- Sheet ----

/** __T40_CODE_SOURCE__ のテストダブル。本物は dist/bundle/ouca-bundle.json の Code（末尾が return <名前>;）。 */
export const CODE_SOURCE = 'var t40Value = 1;\nreturn t40Value;';
const SHEET_DEFAULT_ROWS = 1000;

export type FakeTab = {
  name: string;
  getMaxRows(): number;
  getLastRow(): number;
  insertRowsAfter(after: number, n: number): void;
  clear(): void;
  getRange(row: number, column: number, numRows?: number, numColumns?: number): FakeRange;
  /** テスト用: 値を直接読む・差し替える（書式は変えない）。 */
  peek(row: number, column: number): unknown;
  poke(row: number, column: number, value: unknown): void;
  formatOf(row: number, column: number): string;
  presetFormat(column: number, format: string): void;
  /** getValues が呼ばれた回数（読み直しがシートを読んだかを見る）。 */
  readCalls: number;
  /** setValues の書き込みごとに呼ばれる（Date.now を進める、値を差し替えるなど）。 */
  onSetValues: ((row: number, column: number, values: unknown[][]) => void) | null;
  /** setValues が書いた直後の値を差し替える（本物が数式や数値に変えてしまう壊れ方を表す）。 */
  tamper: ((row: number, column: number, value: unknown) => unknown) | null;
  /** setValues を例外にする。 */
  failSetValues: Error | null;
  /** setValues の書き込み先（開始の行と列）ごとに、例外にするものを返す（行ごとに例外を起こす）。 */
  failSetValuesAt: ((row: number, column: number) => Error | null) | null;
};

type FakeRange = {
  getValues(): unknown[][];
  setValues(values: unknown[][]): void;
  getNumberFormats(): string[][];
  setNumberFormat(format: string): void;
  clearContent(): void;
};

function makeTab(name: string): FakeTab {
  const cells = new Map<string, unknown>();
  const formats = new Map<string, string>();
  const columnFormat = new Map<number, string>();
  let maxRows = SHEET_DEFAULT_ROWS;
  const key = (r: number, c: number) => `${r},${c}`;
  const checkRange = (row: number, numRows: number) => {
    if (row < 1 || row + numRows - 1 > maxRows) {
      throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
    }
  };
  const tab: FakeTab = {
    name,
    readCalls: 0,
    onSetValues: null,
    tamper: null,
    failSetValues: null,
    failSetValuesAt: null,
    getMaxRows: () => maxRows,
    getLastRow: () => {
      let last = 0;
      for (const [k, v] of cells) {
        if (v !== '' && v !== undefined) last = Math.max(last, Number(k.split(',')[0]));
      }
      return last;
    },
    insertRowsAfter: (_after, n) => {
      maxRows += n;
    },
    clear: () => {
      cells.clear();
      formats.clear();
    },
    peek: (r, c) => cells.get(key(r, c)),
    poke: (r, c, v) => void cells.set(key(r, c), v),
    formatOf: (r, c) => formats.get(key(r, c)) ?? columnFormat.get(c) ?? 'General',
    presetFormat: (c, f) => void columnFormat.set(c, f),
    getRange: (row, column, numRows = 1, numColumns = 1) => {
      checkRange(row, numRows);
      const each = (fn: (r: number, c: number) => void) => {
        for (let r = row; r < row + numRows; r++)
          for (let c = column; c < column + numColumns; c++) fn(r, c);
      };
      return {
        getValues: () => {
          tab.readCalls++;
          return Array.from({ length: numRows }, (_, i) =>
            Array.from({ length: numColumns }, (_, j) => cells.get(key(row + i, column + j)) ?? ''),
          );
        },
        setValues: (values) => {
          if (tab.failSetValues) throw tab.failSetValues;
          const failure = tab.failSetValuesAt?.(row, column);
          if (failure) throw failure;
          tab.onSetValues?.(row, column, values);
          values.forEach((rowValues, i) =>
            rowValues.forEach((v, j) => {
              const r = row + i;
              const c = column + j;
              cells.set(key(r, c), tab.tamper ? tab.tamper(r, c, v) : v);
            }),
          );
        },
        getNumberFormats: () =>
          Array.from({ length: numRows }, (_, i) =>
            Array.from({ length: numColumns }, (_, j) => tab.formatOf(row + i, column + j)),
          ),
        setNumberFormat: (format) => each((r, c) => void formats.set(key(r, c), format)),
        clearContent: () => each((r, c) => void cells.delete(key(r, c))),
      };
    },
  };
  return tab;
}

// ---- Cache ----

/** normal: 置いたものが読める。vanish: 置く処理は成功するが、何も残らない。keepLastPut: 置くたびに、それまでの項目がすべて消える。 */
export type CacheMode = 'normal' | 'vanish' | 'keepLastPut';
export type CacheCall = { op: 'put' | 'putAll' | 'remove' | 'removeAll'; keys: string[] };

export type ScriptCache = ReturnType<typeof makeScriptCache>;

export function makeScriptCache(mode: CacheMode = 'normal') {
  const base = makeFakeCache();
  const calls: CacheCall[] = [];
  const store = (values: Record<string, string>, seconds?: number) => {
    if (mode === 'vanish') return;
    if (mode === 'keepLastPut') base.store.clear();
    base.putAll(values, seconds);
  };
  return {
    mode,
    store: base.store,
    calls,
    get: (key: string) => base.get(key),
    getAll: (keys: string[]) => base.getAll(keys),
    put(key: string, value: string, seconds?: number) {
      calls.push({ op: 'put', keys: [key] });
      store({ [key]: value }, seconds);
    },
    putAll(values: Record<string, string>, seconds?: number) {
      calls.push({ op: 'putAll', keys: Object.keys(values) });
      store(values, seconds);
    },
    remove(key: string) {
      calls.push({ op: 'remove', keys: [key] });
      base.removeAll([key]);
    },
    removeAll(keys: string[]) {
      calls.push({ op: 'removeAll', keys: [...keys] });
      base.removeAll(keys);
    },
  };
}

// ---- 全体 ----

export type Env = {
  tabs: Map<string, FakeTab>;
  cache: ScriptCache;
  toasts: string[];
  menu: { name: string; items: { label: string; fn: string }[] }[];
  tab(name: string): FakeTab;
  /** 指定のタブがなければ作る（保存の前に書式などを決めたいとき）。 */
  ensureTab(name: string): FakeTab;
};

/** SpreadsheetApp、CacheService、Utilities を vi.stubGlobal で置く。afterEach で vi.unstubAllGlobals() を呼ぶこと。 */
export function installGas(opts: { cacheMode?: CacheMode } = {}): Env {
  const tabs = new Map<string, FakeTab>();
  const cache = makeScriptCache(opts.cacheMode ?? 'normal');
  const toasts: string[] = [];
  const menu: Env['menu'] = [];
  let uuid = 0;
  const spreadsheet = {
    getSheetByName: (name: string) => tabs.get(name) ?? null,
    insertSheet: (name: string) => {
      const t = makeTab(name);
      tabs.set(name, t);
      return t;
    },
    toast: (message: string) => void toasts.push(message),
  };
  vi.stubGlobal('SpreadsheetApp', {
    getActiveSpreadsheet: () => spreadsheet,
    flush: () => undefined,
    getUi: () => ({
      createMenu: (name: string) => {
        const entry = { name, items: [] as { label: string; fn: string }[] };
        menu.push(entry);
        const builder = {
          addItem: (label: string, fn: string) => {
            entry.items.push({ label, fn });
            return builder;
          },
          addToUi: () => undefined,
        };
        return builder;
      },
    }),
  });
  vi.stubGlobal('CacheService', { getScriptCache: () => cache });
  vi.stubGlobal('Utilities', { getUuid: () => `uuid-${++uuid}` });
  vi.stubGlobal('__T40_CODE_SOURCE__', CODE_SOURCE);
  return {
    tabs,
    cache,
    toasts,
    menu,
    tab: (name) => {
      const t = tabs.get(name);
      if (!t) throw new Error(`タブがない: ${name}`);
      return t;
    },
    ensureTab: (name) => tabs.get(name) ?? spreadsheet.insertSheet(name),
  };
}

// ---- ログを事実として読む ----

export type LoggedFact = {
  item: string;
  target: string;
  name: string;
  run: number | '';
  value: unknown;
};

export function loggedFacts(env: Env): LoggedFact[] {
  const log = env.tabs.get('T4-0 ログ');
  if (!log) return [];
  const last = log.getLastRow();
  const out: LoggedFact[] = [];
  for (let r = 2; r <= last; r++) {
    const [, item, target, name, run, value] = log.getRange(r, 1, 1, 6).getValues()[0]!;
    out.push({ item, target, name, run, value } as LoggedFact);
  }
  return out;
}

/** 同じ事実が複数あれば、後に書いたものを返す（DESIGN.md §4）。 */
export function fact(
  env: Env,
  item: string,
  target: string,
  where: { name?: string; run?: number } = {},
): unknown {
  const hits = loggedFacts(env).filter(
    (f) =>
      f.item === item &&
      f.target === target &&
      f.name === (where.name ?? '') &&
      f.run === (where.run ?? ''),
  );
  return hits.length === 0 ? undefined : hits[hits.length - 1]!.value;
}

export function hasFact(env: Env, item: string, target?: string): boolean {
  return loggedFacts(env).some(
    (f) => f.item === item && (target === undefined || f.target === target),
  );
}

/** まとめのタブの、確認ごとの判定（'V1' → 'match' など）。 */
export function summaryVerdicts(env: Env): Record<string, string> {
  const sheet = env.tab('T4-0 まとめ');
  const values = sheet.getRange(1, 1, sheet.getLastRow(), 6).getValues();
  return Object.fromEntries(values.slice(1).map((r) => [String(r[0]), String(r[1])]));
}
