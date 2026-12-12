// GAS の偽物の一式。ローダー（src/loader/）と、モジュール（src/server/）のテストが使う。
// 振る舞いは docs/to-be/spec/loader.md §11 の表に合わせる。本物にない便利な振る舞いは足さない。
//
// 使い方
//   import { installGas, makeBundle, moduleSource } from '../../test/fakes/gas';
//   afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
//   it('...', () => {
//     const gas = installGas();                       // vi.stubGlobal で GAS のグローバルを置く。テストごとに作り直す
//     gas.setUp(makeBundle({ code: moduleSource({ doGet: '() => HtmlService.createHtmlOutput("x")' }) }));
//     const out = loader.doGet({});                   // 入口を呼ぶ
//     expect(gas.sheetTouches).toEqual([]);           // 記録を見る
//   });
//
// 置くもの: Session、SpreadsheetApp、PropertiesService、CacheService、ScriptApp、HtmlService、
//   ContentService、LockService。vm の中で動かすときは gas.globals を vm.createContext に渡す
//   （dist/gas/Code.js のテスト）。
//
// 準備の補助（記録に残らない。テストの前提を置くだけ）
//   gas.putSlot('A', bundle, id)     保存場所の列に、バンドルを encodeSlot で書く（_コード タブがなければ作る）
//   gas.setPointer({ slot, id, prev }) スクリプトのプロパティ OUCA_L_ACTIVE_BUNDLE に稼働バンドルの指定を置く（null で消す）
//   gas.setUp(bundle, { id, slot })  保存場所に書き、稼働バンドルの指定を置く。初期設定の済んだ状態にする
//   gas.setColumn('A', cells)        _コード の列のセルを直接置く（壊れた保存場所を作る）
//   gas.removeCodeTab()              _コード タブを消す
//   gas.cacheRemove(key)             キャッシュの項目を消す（期限より先に消える本物を再現）
//   gas.setProperty(key, value) / gas.deleteProperty(key)
//   gas.config.*                     呼ぶたびに読む設定（active、effective、所有アカウント、getActive、openById（openable: true は開ける、false は例外、'null' は null を返す）、例外にする呼び出し、ロック、トリガーの ID）
//     例外にする呼び出し: activeUserThrows、effectiveUserThrows（Session の getEmail）、getOwnerThrows、getActiveThrows、getProjectTriggersThrows、getProperties、getSheetByName、範囲の特定の列（rangeThrowsColumn）、CacheService.getScriptCache、cache の get、getAll、put、putAll
//
// 記録（gas.resetRecords() で空にする）
//   openedIds           openById の引数
//   rangeReads          範囲の getValues、getValue で読んだ { row, col, numRows, numCols }
//   sheetTouches        シートの中に触れた呼び出し（getSheetByName、getSheets、insertSheet、範囲の読み書き）。getId、getOwner は残さない
//   propertyWrites      スクリプトのプロパティへの書き込み（setProperty、deleteProperty）
//   getPropertiesCalls  getProperties の呼び出しの回数（getPropertyCalls は getProperty、getUiCalls は SpreadsheetApp.getUi() の回数、sessionCalls は Session の getEmail、getActiveCalls は SpreadsheetApp.getActive() の回数）
//   cachePuts           put、putAll で置いた { key, value, seconds }
//   cacheGets           get、getAll で読んだ鍵
//   menus               createMenu で作ったメニュー { caption, items, added }
//   alerts              ui.alert の文
//   lockCalls           tryLock(ms)、releaseLock
//   hook                モジュールのコードが書く記録（evals: 評価の回数、calls: モジュールの関数の呼び出し）
//
// モジュールのコードの作り方
//   moduleSource({ api: '(ctx, body) => ({ got: body })', adminOps: '["getHome"]' })
//     関数の欄（doGet、api、admin、upload、menu、timer）は、呼ばれたことを hook.calls に残す。一覧の欄（adminOps、uploadOps）は式のまま。
//   rawModuleSource('1')            評価が返す値を式で直接決める（オブジェクトでない値、関数でない欄）
//   THROWING_CODE                   評価すると例外になる（hook.evals は増える）
import { vi } from 'vitest';
import {
  encodePointer,
  encodeSlot,
  type ActivePointer,
  type Bundle,
  type Slot,
} from '../../src/loader/codec';

export const CODE_TAB = '_コード';
export const SPREADSHEET_ID_PROPERTY = 'OUCA_L_SPREADSHEET_ID';
export const ACTIVE_BUNDLE_PROPERTY = 'OUCA_L_ACTIVE_BUNDLE';
export const OWNER_EMAIL = 'owner@example.com';
export const DEFAULT_SPREADSHEET_ID = 'ss-test-1';

type Config = {
  activeEmail: string;
  effectiveEmail: string;
  /** string は所有アカウントのメールアドレス（空の文字列もあり得る）、null は getOwner() が null */
  owner: string | null;
  /** getActive() がスプレッドシートを返すか（Web アプリの中では null になり得る） */
  hasActive: boolean;
  /** openById の結果。true は開ける、false は例外、'null' は例外の代わりに null を返す（本物がどちらかは未確認なので、どちらでも動くことを確かめる） */
  openable: boolean | 'null';
  /** Session.getActiveUser().getEmail() が例外になるか */
  activeUserThrows: boolean;
  /** Session.getEffectiveUser().getEmail() が例外になるか */
  effectiveUserThrows: boolean;
  /** スプレッドシートの getOwner() が例外になるか */
  getOwnerThrows: boolean;
  /** SpreadsheetApp.getActive() が例外になるか */
  getActiveThrows: boolean;
  /** ScriptApp.getProjectTriggers() が例外になるか */
  getProjectTriggersThrows: boolean;
  getPropertiesThrows: boolean;
  /** getSheetByName が例外になるか（シートを読む処理の失敗） */
  getSheetByNameThrows: boolean;
  cachePutThrows: boolean;
  cachePutAllThrows: boolean;
  /** CacheService.getScriptCache() が例外になるか */
  cacheServiceThrows: boolean;
  /** cache.get が例外になるか */
  cacheGetThrows: boolean;
  /** cache.getAll が例外になるか */
  cacheGetAllThrows: boolean;
  /** 範囲（getRange）の列がこの番号なら例外（特定の保存場所の読み取りだけを失敗させる。null は失敗させない） */
  rangeThrowsColumn: number | null;
  /** tryLock の結果 */
  lockAcquired: boolean;
  triggerIds: string[];
};

export type GasOptions = Partial<Config> & {
  spreadsheetId?: string;
  /** スクリプトのプロパティに OUCA_L_SPREADSHEET_ID を置くか。既定は置く */
  savedId?: boolean;
  /** 始めに置くスクリプトのプロパティ */
  properties?: Record<string, string>;
};

export type FakeMenu = {
  caption: string;
  items: ({ label: string; fn: string } | { separator: true })[];
  added: boolean;
};

export type HookCall = { name: string; args: unknown[] };

/** GAS の例外の形（name が Exception の Error）。 */
export function gasException(message: string): Error {
  const e = new Error(message);
  e.name = 'Exception';
  return e;
}

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

export function installGas(options: GasOptions = {}) {
  const spreadsheetId = options.spreadsheetId ?? DEFAULT_SPREADSHEET_ID;
  const config: Config = {
    activeEmail: OWNER_EMAIL,
    effectiveEmail: OWNER_EMAIL,
    owner: OWNER_EMAIL,
    hasActive: true,
    openable: true,
    activeUserThrows: false,
    effectiveUserThrows: false,
    getOwnerThrows: false,
    getActiveThrows: false,
    getProjectTriggersThrows: false,
    getPropertiesThrows: false,
    getSheetByNameThrows: false,
    cachePutThrows: false,
    cachePutAllThrows: false,
    cacheServiceThrows: false,
    cacheGetThrows: false,
    cacheGetAllThrows: false,
    rangeThrowsColumn: null,
    lockAcquired: true,
    triggerIds: [],
    ...pickConfig(options),
  };

  // ---- 記録 ----
  const openedIds: string[] = [];
  const sheetTouches: string[] = [];
  const rangeReads: { row: number; col: number; numRows: number; numCols: number }[] = [];
  const propertyWrites: { op: 'set' | 'delete'; key: string; value?: string }[] = [];
  const cachePuts: { key: string; value: string; seconds: number | undefined }[] = [];
  const cacheGets: string[] = [];
  const menus: FakeMenu[] = [];
  const alerts: string[] = [];
  const lockCalls: string[] = [];
  const hook: { evals: number; calls: HookCall[] } = { evals: 0, calls: [] };
  const counters = {
    getPropertiesCalls: 0,
    getPropertyCalls: 0,
    getUiCalls: 0,
    sessionCalls: 0,
    getActiveCalls: 0,
  };

  // ---- 状態 ----
  const props = new Map<string, string>(Object.entries(options.properties ?? {}));
  if (options.savedId !== false) props.set(SPREADSHEET_ID_PROPERTY, spreadsheetId);
  const cache = new Map<string, string>();
  const MAX_ROWS = 1000;
  const MAX_COLS = 26;
  const tabs = new Map<string, unknown[][]>(); // タブ名 → 行の配列（0 始まり）
  const cellOf = (grid: unknown[][], row: number, col: number): unknown =>
    grid[row - 1]?.[col - 1] ?? '';
  const writeCell = (grid: unknown[][], row: number, col: number, value: unknown) => {
    while (grid.length < row) grid.push([]);
    const r = grid[row - 1]!;
    while (r.length < col) r.push('');
    r[col - 1] = value;
  };
  const touch = (what: string) => sheetTouches.push(what);

  const makeRange = (grid: unknown[][], row: number, col: number, nr: number, nc: number) => {
    const checked = (what: string) => {
      touch(what);
    };
    return {
      getValues(): unknown[][] {
        checked('range.getValues');
        rangeReads.push({ row, col, numRows: nr, numCols: nc });
        return Array.from({ length: nr }, (_, i) =>
          Array.from({ length: nc }, (_, j) => cellOf(grid, row + i, col + j)),
        );
      },
      getValue(): unknown {
        checked('range.getValue');
        rangeReads.push({ row, col, numRows: nr, numCols: nc });
        return cellOf(grid, row, col);
      },
      setValues(values: unknown[][]) {
        checked('range.setValues');
        if (
          !Array.isArray(values) ||
          values.length !== nr ||
          values.some((r) => !Array.isArray(r) || r.length !== nc)
        ) {
          throw gasException(
            'The number of rows in the data does not match the number in the range.',
          );
        }
        values.forEach((r, i) => r.forEach((v, j) => writeCell(grid, row + i, col + j, v)));
        return this;
      },
      setValue(value: unknown) {
        checked('range.setValue');
        writeCell(grid, row, col, value);
        return this;
      },
      setNumberFormat(format: string) {
        checked('range.setNumberFormat');
        void format;
        return this;
      },
    };
  };
  const makeSheet = (name: string, grid: unknown[][]) => ({
    getName: () => name,
    getRange(row: number, col: number, numRows = 1, numCols = 1) {
      touch('sheet.getRange');
      if (
        !Number.isInteger(row) ||
        !Number.isInteger(col) ||
        row < 1 ||
        col < 1 ||
        numRows < 1 ||
        numCols < 1 ||
        row + numRows - 1 > MAX_ROWS ||
        col + numCols - 1 > MAX_COLS
      ) {
        throw gasException('The coordinates or dimensions of the range are invalid.');
      }
      if (config.rangeThrowsColumn === col) throw gasException('Service error: Spreadsheets');
      return makeRange(grid, row, col, numRows, numCols);
    },
  });
  const sheetObjects = new Map<string, ReturnType<typeof makeSheet>>();
  const sheetOf = (name: string) => {
    const grid = tabs.get(name);
    if (!grid) return null;
    let s = sheetObjects.get(name);
    if (!s) {
      s = makeSheet(name, grid);
      sheetObjects.set(name, s);
    }
    return s;
  };

  const makeSpreadsheet = (via: 'openById' | 'getActive') => ({
    /** どの呼び出しで得たか（ctx.spreadsheet の出どころをテストが見分けるための印。本物にはない） */
    via,
    getId: () => spreadsheetId,
    getOwner() {
      if (config.getOwnerThrows) throw gasException('Service error: Spreadsheets');
      return config.owner === null ? null : { getEmail: () => config.owner as string };
    },
    getSheetByName(name: string) {
      touch(`getSheetByName:${name}`);
      if (config.getSheetByNameThrows) throw gasException('Service error: Spreadsheets');
      return sheetOf(name);
    },
    getSheets() {
      touch('getSheets');
      return [...tabs.keys()].map((n) => sheetOf(n));
    },
    insertSheet(name: string) {
      touch(`insertSheet:${name}`);
      if (tabs.has(name)) throw gasException(`A sheet with the name "${name}" already exists.`);
      tabs.set(name, []);
      return sheetOf(name);
    },
  });

  // ---- GAS のグローバル ----
  const Session = {
    getActiveUser: () => ({
      getEmail() {
        counters.sessionCalls++;
        if (config.activeUserThrows) throw gasException('Service error: Session');
        return config.activeEmail;
      },
    }),
    getEffectiveUser: () => ({
      getEmail() {
        counters.sessionCalls++;
        if (config.effectiveUserThrows) throw gasException('Service error: Session');
        return config.effectiveEmail;
      },
    }),
  };
  const SpreadsheetApp = {
    openById(id: string) {
      openedIds.push(id);
      if (config.openable === 'null') return null;
      if (!config.openable || id !== spreadsheetId) {
        throw gasException(
          `Unexpected error while getting the method or property openById on object SpreadsheetApp.`,
        );
      }
      return makeSpreadsheet('openById');
    },
    getActive() {
      counters.getActiveCalls++;
      if (config.getActiveThrows) throw gasException('Service error: Spreadsheets');
      return config.hasActive ? makeSpreadsheet('getActive') : null;
    },
    getUi: () => {
      counters.getUiCalls++;
      return {
        createMenu(caption: string) {
          const menu: FakeMenu & Record<string, unknown> = { caption, items: [], added: false };
          menus.push(menu);
          const api = {
            addItem(label: string, fn: string) {
              menu.items.push({ label, fn });
              return api;
            },
            addSeparator() {
              menu.items.push({ separator: true });
              return api;
            },
            addToUi() {
              menu.added = true;
            },
          };
          return api;
        },
        alert(text: string) {
          alerts.push(text);
          return 'OK';
        },
      };
    },
  };
  const scriptProperties = {
    getProperties(): Record<string, string> {
      counters.getPropertiesCalls++;
      if (config.getPropertiesThrows) throw gasException('Service error: Properties');
      return Object.fromEntries(props);
    },
    getProperty(key: string) {
      counters.getPropertyCalls++;
      return props.get(key) ?? null;
    },
    setProperty(key: string, value: string) {
      propertyWrites.push({ op: 'set', key, value });
      props.set(key, value);
      return scriptProperties;
    },
    deleteProperty(key: string) {
      propertyWrites.push({ op: 'delete', key });
      props.delete(key);
      return scriptProperties;
    },
  };
  const checkCacheEntry = (key: string, value: string) => {
    if (key.length > 250) throw gasException('Argument too large: key');
    if (typeof value !== 'string' || utf8Bytes(value) > 100 * 1024) {
      throw gasException('Argument too large: value');
    }
  };
  const scriptCache = {
    get(key: string): string | null {
      if (config.cacheGetThrows) throw gasException('Service error: Cache');
      cacheGets.push(key);
      return cache.get(key) ?? null;
    },
    getAll(keys: string[]): Record<string, string> {
      if (config.cacheGetAllThrows) throw gasException('Service error: Cache');
      const out: Record<string, string> = {};
      for (const k of keys) {
        cacheGets.push(k);
        const v = cache.get(k);
        if (v !== undefined) out[k] = v;
      }
      return out;
    },
    put(key: string, value: string, seconds?: number) {
      if (config.cachePutThrows) throw gasException('Service error: Cache');
      checkCacheEntry(key, value);
      cachePuts.push({ key, value, seconds });
      cache.set(key, value);
    },
    putAll(values: Record<string, string>, seconds?: number) {
      if (config.cachePutAllThrows) throw gasException('Service error: Cache');
      for (const [k, v] of Object.entries(values)) checkCacheEntry(k, v);
      for (const [k, v] of Object.entries(values)) {
        cachePuts.push({ key: k, value: v, seconds });
        cache.set(k, v);
      }
    },
    remove(key: string) {
      cache.delete(key);
    },
  };
  const makeOutput = <T extends object>(base: T) => base;
  const HtmlService = {
    XFrameOptionsMode: { DEFAULT: 'DEFAULT', ALLOWALL: 'ALLOWALL' },
    createHtmlOutput(html = '') {
      let title = '';
      const xFrameModes: string[] = [];
      const out = makeOutput({
        xFrameModes,
        getContent: () => html,
        setTitle(t: string) {
          title = t;
          return out;
        },
        getTitle: () => title,
        setXFrameOptionsMode(mode: string) {
          xFrameModes.push(mode);
          return out;
        },
      });
      return out;
    },
  };
  const ContentService = {
    MimeType: { JSON: 'JSON', TEXT: 'TEXT' },
    createTextOutput(text = '') {
      let mime = 'TEXT';
      const out = makeOutput({
        getContent: () => text,
        setMimeType(m: string) {
          mime = m;
          return out;
        },
        getMimeType: () => mime,
      });
      return out;
    },
  };
  let held = false;
  const lock = {
    tryLock(ms: number) {
      lockCalls.push(`tryLock:${ms}`);
      held = config.lockAcquired;
      return config.lockAcquired;
    },
    releaseLock() {
      lockCalls.push('releaseLock');
      held = false;
    },
    hasLock: () => held,
  };
  const globals = {
    Session,
    SpreadsheetApp,
    PropertiesService: { getScriptProperties: () => scriptProperties },
    CacheService: {
      getScriptCache() {
        if (config.cacheServiceThrows) throw gasException('Service error: Cache');
        return scriptCache;
      },
    },
    ScriptApp: {
      getProjectTriggers() {
        if (config.getProjectTriggersThrows) throw gasException('Service error: Script');
        return config.triggerIds.map((id) => ({ getUniqueId: () => id }));
      },
    },
    HtmlService,
    ContentService,
    LockService: { getScriptLock: () => lock },
    __OUCA_HOOK__: hook,
  };
  for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);

  // ---- 準備の補助 ----
  const columnIndex = { A: 1, B: 2, C: 3 } as const;
  const ensureCodeTab = () => {
    if (!tabs.has(CODE_TAB)) tabs.set(CODE_TAB, []);
    return tabs.get(CODE_TAB)!;
  };
  const gas = {
    config,
    globals,
    openedIds,
    sheetTouches,
    rangeReads,
    propertyWrites,
    cachePuts,
    cacheGets,
    menus,
    alerts,
    lockCalls,
    hook,
    get getPropertiesCalls() {
      return counters.getPropertiesCalls;
    },
    get getPropertyCalls() {
      return counters.getPropertyCalls;
    },
    get getUiCalls() {
      return counters.getUiCalls;
    },
    get sessionCalls() {
      return counters.sessionCalls;
    },
    get getActiveCalls() {
      return counters.getActiveCalls;
    },
    spreadsheetId,
    /** 本物の menus のうち、addToUi まで呼ばれたもの */
    addedMenus: () => menus.filter((m) => m.added),
    /** モジュールのコードが hook.calls に残した呼び出し */
    moduleCalls: (name: string) => hook.calls.filter((c) => c.name === name),
    resetRecords() {
      openedIds.length = 0;
      sheetTouches.length = 0;
      rangeReads.length = 0;
      propertyWrites.length = 0;
      cachePuts.length = 0;
      cacheGets.length = 0;
      menus.length = 0;
      alerts.length = 0;
      lockCalls.length = 0;
      hook.evals = 0;
      hook.calls.length = 0;
      counters.getPropertiesCalls = 0;
      counters.getPropertyCalls = 0;
      counters.getUiCalls = 0;
      counters.sessionCalls = 0;
      counters.getActiveCalls = 0;
    },
    setColumn(col: 'A' | 'B' | 'C', cells: unknown[]) {
      const grid = ensureCodeTab();
      const c = columnIndex[col];
      for (let r = 1; r <= Math.max(grid.length, cells.length); r++) {
        writeCell(grid, r, c, r <= cells.length ? cells[r - 1] : '');
      }
    },
    /** _コード の列のセルを上から読む（記録に残らない） */
    readColumn(col: 'A' | 'B' | 'C'): unknown[] {
      const grid = tabs.get(CODE_TAB) ?? [];
      return grid.map((_, i) => cellOf(grid, i + 1, columnIndex[col]));
    },
    putSlot(slot: Slot, bundle: Bundle, id: string) {
      gas.setColumn(slot, encodeSlot(bundle, id));
    },
    setPointer(pointer: ActivePointer | null) {
      if (pointer === null) props.delete(ACTIVE_BUNDLE_PROPERTY);
      else props.set(ACTIVE_BUNDLE_PROPERTY, encodePointer(pointer));
    },
    /** 初期設定の済んだ状態にする（保存場所に書き、稼働バンドルの指定を置く） */
    setUp(bundle: Bundle, opts: { id?: string; slot?: Slot } = {}) {
      const id = opts.id ?? 'bundle-id-1';
      const slot = opts.slot ?? 'A';
      gas.putSlot(slot, bundle, id);
      gas.setPointer({ slot, id, prev: null });
      props.set(SPREADSHEET_ID_PROPERTY, spreadsheetId);
      return { id, slot };
    },
    removeCodeTab() {
      tabs.delete(CODE_TAB);
      sheetObjects.delete(CODE_TAB);
    },
    setProperty: (key: string, value: string) => void props.set(key, value),
    deleteProperty: (key: string) => void props.delete(key),
    cacheKeys: () => [...cache.keys()],
    cacheValue: (key: string) => cache.get(key),
    cacheRemove: (key: string) => void cache.delete(key),
    cacheSet: (key: string, value: string) => void cache.set(key, value),
  };
  return gas;
}

export type Gas = ReturnType<typeof installGas>;

function pickConfig(o: GasOptions): Partial<Config> {
  const { spreadsheetId: _s, savedId: _i, properties: _p, ...rest } = o;
  void _s;
  void _i;
  void _p;
  return rest;
}

// ---------------------------------------------------------------------------
// モジュールのコードとバンドルの作り方
// ---------------------------------------------------------------------------

const FUNCTION_FIELDS = ['doGet', 'api', 'admin', 'upload', 'menu', 'timer'];
const PRELUDE = `'use strict';\nconst hook = globalThis.__OUCA_HOOK__;\nhook.evals++;\n`;

/** 評価すると、評価の回数を数えて、指定した欄を持つオブジェクトを返すコード。値は式の文字列。 */
export function moduleSource(fields: Record<string, string> = {}): string {
  const parts = Object.entries(fields).map(([key, expr]) =>
    FUNCTION_FIELDS.includes(key)
      ? `${key}: function (...args) { hook.calls.push({ name: ${JSON.stringify(key)}, args }); return (${expr}).apply(this, args); }`
      : `${key}: ${expr}`,
  );
  return `${PRELUDE}return {\n${parts.join(',\n')}\n};\n`;
}

/** 評価が返す値を式で直接決めるコード（オブジェクトでない値、関数でない欄を作る）。 */
export function rawModuleSource(returnExpression: string): string {
  return `${PRELUDE}return ${returnExpression};\n`;
}

/** 評価すると例外になるコード。例外の文にメールアドレスを入れておく（detail とログに出ないことを確かめる）。 */
export const THROWING_CODE = `${PRELUDE}throw new TypeError('boom secret@example.com');\n`;

export function makeBundle(
  opts: {
    version?: string;
    code?: string;
    index?: string;
    notes?: string;
    /** Code、index のほかに足すファイル（例 管理画面の HTML の admin） */
    extraFiles?: Bundle['files'];
  } = {},
): Bundle {
  return {
    app: 'ouca',
    version: opts.version ?? '1.0.0',
    schemaVersion: 1,
    notes: opts.notes ?? '',
    files: [
      { name: 'Code', type: 'SERVER_JS', source: opts.code ?? moduleSource() },
      { name: 'index', type: 'HTML', source: opts.index ?? '<p>index</p>' },
      ...(opts.extraFiles ?? []),
    ],
  };
}

/** doPost、予備の経路に渡すイベント。 */
export const postEvent = (body: unknown) => ({
  postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) },
});
