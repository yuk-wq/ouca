// 失敗の扱い（docs/to-be/spec/loader.md §5 の 3、4、§6.1、§8.1）。レビューで決めた分かれ道のテスト。
// F10 失敗の detail の形、F11 失敗のログ、F12 拒否はログを書かない、F14 シートを読む処理の例外、
// F15 キャッシュの例外、F16 1回の実行の中の読み直し、F18 種類を調べる処理の例外、
// F20 認証の途中の例外、F21 getActive の例外、F22 unknown、F23 describeError、F24 応答の文字列化は1回。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THROWING_CODE,
  installGas,
  makeBundle,
  moduleSource,
  rawModuleSource,
  postEvent,
  type Gas,
} from '../../test/fakes/gas';
import {
  FULL_MODULE,
  MENU_FUNCTIONS,
  V,
  adminJson,
  parse,
  parseOutput,
  setUpWith,
} from '../../test/fakes/loader-helpers';
import { describeError } from './codec';
import * as loader from './main';
import { LOADER_TEXTS } from './texts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const TRIGGER = 'trigger-1';
const THROW_TYPE_ERROR = '() => { throw new TypeError("secret@example.com"); }';
// name を読むと例外になる Error（例外の種類を調べる処理が例外になる）
const THROW_NASTY =
  '() => { const e = new Error("secret@example.com"); Object.defineProperty(e, "name", { get() { throw new RangeError("x@example.com"); } }); throw e; }';

const errorSpy = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
const logged = (spy: ReturnType<typeof errorSpy>) => spy.mock.calls.map((c) => c.join(' '));
const gasWith = (code: string, version: string = V) => {
  const gas = installGas({ triggerIds: [TRIGGER] });
  setUpWith(gas, code, version);
  gas.resetRecords();
  return gas;
};
const page = (e: unknown = {}) => loader.doGet(e) as { getContent(): string };

describe('F10 モジュールの例外のとき、detail は failed: <止まった所> <例外の種類> の形', () => {
  const code = moduleSource({
    doGet: THROW_TYPE_ERROR,
    api: THROW_TYPE_ERROR,
    adminOps: '["getHome"]',
    admin: THROW_TYPE_ERROR,
    uploadOps: '["uploadPhoto"]',
    upload: THROW_TYPE_ERROR,
    menu: THROW_TYPE_ERROR,
    timer: THROW_TYPE_ERROR,
  });

  it('F10 doPost、getCatalog、placeOrder: api の例外は failed: module.api TypeError。ログは <入口の名前>: <detail>', () => {
    const spy = errorSpy();
    gasWith(code);
    const viaPost = parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })));
    expect(viaPost).toMatchObject({
      ok: false,
      code: 'FAILED',
      detail: 'failed: module.api TypeError',
    });
    expect(parse(loader.getCatalog())).toMatchObject({ detail: 'failed: module.api TypeError' });
    expect(parse(loader.placeOrder('{"op":"placeOrder"}'))).toMatchObject({
      detail: 'failed: module.api TypeError',
    });
    expect(logged(spy)).toEqual([
      'doPost: failed: module.api TypeError',
      'getCatalog: failed: module.api TypeError',
      'placeOrder: failed: module.api TypeError',
    ]);
  });

  it('F10 adminCall: admin の例外は failed: module.admin TypeError', () => {
    const spy = errorSpy();
    gasWith(code);
    expect(parse(loader.adminCall(adminJson('getHome')))).toEqual({
      ok: false,
      code: 'FAILED',
      detail: 'failed: module.admin TypeError',
    });
    expect(logged(spy)).toEqual(['adminCall: failed: module.admin TypeError']);
  });

  it('F10 adminUpload: upload の例外は failed: module.upload TypeError', () => {
    const spy = errorSpy();
    gasWith(code);
    expect(parse(loader.adminUpload({ op: 'uploadPhoto', systemVersion: V }))).toEqual({
      ok: false,
      code: 'FAILED',
      detail: 'failed: module.upload TypeError',
    });
    expect(logged(spy)).toEqual(['adminUpload: failed: module.upload TypeError']);
  });

  it('F10 doGet: doGet の例外は「ページを表示できない」で、ログは doGet: failed: module.doGet TypeError', () => {
    const spy = errorSpy();
    gasWith(code);
    expect(page().getContent()).toContain(LOADER_TEXTS.pageUnavailable);
    expect(logged(spy)).toEqual(['doGet: failed: module.doGet TypeError']);
  });

  it('F10 メニュー: menu の例外は「操作を完了できなかった」で、ログは <入口の名前>: failed: module.menu TypeError', () => {
    const spy = errorSpy();
    const gas = gasWith(code);
    loader.menuPublish_();
    loader.menuExport_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed, LOADER_TEXTS.menuFailed]);
    expect(logged(spy)).toEqual([
      'menuPublish_: failed: module.menu TypeError',
      'menuExport_: failed: module.menu TypeError',
    ]);
  });

  it('F10 onTimer_: timer の例外のログは onTimer_: failed: module.timer TypeError（止まった所を含む）', () => {
    const spy = errorSpy();
    gasWith(code);
    loader.onTimer_({ triggerUid: TRIGGER });
    expect(logged(spy)).toEqual(['onTimer_: failed: module.timer TypeError']);
  });

  it('F10 detail とログに、例外の文（secret、メールアドレス）が入らない', () => {
    const spy = errorSpy();
    gasWith(code);
    const out = [
      (loader.doPost(postEvent({ op: 'getCatalog' })) as any).getContent(),
      loader.adminCall(adminJson('getHome')),
      ...logged(spy),
    ].join('\n');
    expect(out).not.toContain('secret');
    expect(out).not.toContain('@');
  });
});

describe('F11 入口の失敗は console.error にちょうど1行 <入口の名前>: failed: … を書く', () => {
  const runs: [string, (gas: Gas) => void][] = [
    ['doGet', () => void loader.doGet({})],
    ['doPost', () => void loader.doPost(postEvent({ op: 'getCatalog' }))],
    ['getCatalog', () => void loader.getCatalog()],
    ['placeOrder', () => void loader.placeOrder('{"op":"placeOrder"}')],
    ['adminCall', () => void loader.adminCall(adminJson('getHome'))],
    ['adminUpload', () => void loader.adminUpload({ op: 'uploadPhoto', systemVersion: V })],
    ['menuPublish_', () => loader.menuPublish_()],
    ['menuUpdate_', () => loader.menuUpdate_()],
    ['menuRollback_', () => loader.menuRollback_()],
    ['menuExport_', () => loader.menuExport_()],
    ['menuSetup_', () => loader.menuSetup_()],
    ['onTimer_', () => loader.onTimer_({ triggerUid: TRIGGER })],
  ];
  // 「システムを更新」「前のバージョンに戻す」は、確認の前にモジュールを評価しない（T4-7。#32）。ログの形は F19 と update-menu.test.ts が確かめる
  const evaluating = runs.filter(([n]) => n !== 'menuUpdate_' && n !== 'menuRollback_');
  for (const [name, run] of evaluating) {
    it(`F11 ${name}: モジュールの評価が例外のとき、1行だけで、メールアドレスと例外の文を含まない`, () => {
      const spy = errorSpy();
      const gas = gasWith(THROWING_CODE);
      run(gas);
      const lines = logged(spy);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(new RegExp(`^${name}: failed: [A-Za-z.]+ [A-Za-z]+$`));
      expect(lines[0]).not.toContain('@');
      expect(lines[0]).not.toContain('boom');
    });
  }

  for (const [name, run] of runs.filter(([n]) => n !== 'menuSetup_')) {
    it(`F11 ${name}: getProperties が例外のときも、1行だけ書く`, () => {
      const spy = errorSpy();
      const gas = gasWith(FULL_MODULE);
      gas.config.getPropertiesThrows = true;
      run(gas);
      const lines = logged(spy);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(new RegExp(`^${name}: failed: [A-Za-z.]+ [A-Za-z]+$`));
    });
  }
});

describe('F12 拒否では console.error を書かない', () => {
  const NOT_OWNER = { activeEmail: '' };
  const cases: [string, Partial<Gas['config']>, boolean, (gas: Gas) => void][] = [
    ['doGet（初期設定が済んでいない）', {}, false, () => void loader.doGet({})],
    ['doPost NOT_SET_UP', {}, false, () => void loader.doPost(postEvent({ op: 'getCatalog' }))],
    ['doPost BAD_REQUEST', {}, true, () => void loader.doPost(postEvent('{'))],
    ['doPost UNKNOWN_OP', {}, true, () => void loader.doPost(postEvent({ op: 'getHome' }))],
    ['getCatalog BAD_REQUEST', {}, true, () => void loader.getCatalog('{')],
    ['placeOrder BAD_REQUEST', {}, true, () => void loader.placeOrder()],
    ['adminCall NOT_OWNER', NOT_OWNER, true, () => void loader.adminCall(adminJson('getHome'))],
    ['adminCall NOT_SET_UP', {}, false, () => void loader.adminCall(adminJson('getHome'))],
    ['adminCall BAD_REQUEST', {}, true, () => void loader.adminCall('{')],
    ['adminCall UNKNOWN_OP', {}, true, () => void loader.adminCall(adminJson('saveProduct'))],
    [
      'adminCall OUTDATED',
      {},
      true,
      () => void loader.adminCall(adminJson('getHome', {}, '0.0.1')),
    ],
    [
      'adminUpload NOT_OWNER',
      NOT_OWNER,
      true,
      () => void loader.adminUpload({ op: 'x', systemVersion: V }),
    ],
    [
      'adminUpload NOT_SET_UP',
      {},
      false,
      () => void loader.adminUpload({ op: 'x', systemVersion: V }),
    ],
    ['adminUpload BAD_REQUEST', {}, true, () => void loader.adminUpload({})],
    [
      'adminUpload UNKNOWN_OP',
      {},
      true,
      () => void loader.adminUpload({ op: 'x', systemVersion: V }),
    ],
    [
      'adminUpload OUTDATED',
      {},
      true,
      () => void loader.adminUpload({ op: 'x', systemVersion: '0.0.1' }),
    ],
    ...MENU_FUNCTIONS.map((fn): [string, Partial<Gas['config']>, boolean, (gas: Gas) => void] => [
      `${fn} この操作は使えない`,
      NOT_OWNER,
      true,
      () => loader[fn](),
    ]),
    ...MENU_FUNCTIONS.filter((f) => f !== 'menuSetup_').map(
      (fn): [string, Partial<Gas['config']>, boolean, (gas: Gas) => void] => [
        `${fn} 初期設定が済んでいない`,
        {},
        false,
        () => loader[fn](),
      ],
    ),
  ];
  for (const [name, config, setUp, run] of cases) {
    it(`F12 ${name}`, () => {
      const spy = errorSpy();
      const gas = installGas({ triggerIds: [TRIGGER] });
      if (setUp) setUpWith(gas);
      Object.assign(gas.config, config);
      run(gas);
      expect(spy).not.toHaveBeenCalled();
    });
  }
});

describe('F14 シートを読む処理が例外のときは、CodeUnreadable にせず失敗にする（§5 の 4）', () => {
  const broken = () => {
    const spy = errorSpy();
    const gas = gasWith(FULL_MODULE);
    gas.config.getSheetByNameThrows = true;
    return { gas, spy };
  };

  it('F14 doGet は「ページを表示できない」。「システムを読み込めない」の文にしない', () => {
    const { gas } = broken();
    const out = page().getContent();
    expect(out).toContain(LOADER_TEXTS.pageUnavailable);
    expect(out).not.toContain(LOADER_TEXTS.pageCodeUnreadable);
    expect(gas.hook.evals).toBe(0);
  });

  it('F14 doPost、getCatalog、placeOrder は FAILED で、systemVersion は null', () => {
    broken();
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toMatchObject({
      ok: false,
      code: 'FAILED',
      systemVersion: null,
    });
    expect(parse(loader.getCatalog())).toMatchObject({ code: 'FAILED', systemVersion: null });
    expect(parse(loader.placeOrder('{"op":"placeOrder"}'))).toMatchObject({
      code: 'FAILED',
      systemVersion: null,
    });
  });

  it('F14 adminCall は FAILED（getSystemVersion を含む）、adminUpload も FAILED', () => {
    broken();
    expect(parse(loader.adminCall(adminJson('getSystemVersion', {}, null)))).toMatchObject({
      ok: false,
      code: 'FAILED',
    });
    expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({ code: 'FAILED' });
    expect(parse(loader.adminUpload({ op: 'uploadPhoto', systemVersion: V }))).toMatchObject({
      code: 'FAILED',
    });
  });

  it('F14 メニューは「操作を完了できなかった」（「システムを読み込めなかった」にしない）。menu を呼ばない', () => {
    const { gas } = broken();
    loader.menuPublish_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(gas.moduleCalls('menu')).toHaveLength(0);
  });

  it('F14 onTimer_ は timer を呼ばない', () => {
    const { gas } = broken();
    loader.onTimer_({ triggerUid: TRIGGER });
    expect(gas.moduleCalls('timer')).toHaveLength(0);
    expect(gas.hook.evals).toBe(0);
  });

  it('F14 稼働中の保存場所の列を読む処理（getRange）だけが例外のときも、CodeUnreadable にせず FAILED（failed: bundle <種類>）', () => {
    const spy = errorSpy();
    const gas = gasWith(FULL_MODULE);
    gas.config.rangeThrowsColumn = 1; // 保存場所 A（稼働中）の読み取りだけが例外
    expect(parse(loader.adminCall(adminJson('getSystemVersion', {}, null)))).toEqual({
      ok: false,
      code: 'FAILED',
      detail: 'failed: bundle Exception',
    });
    expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({
      detail: 'failed: bundle Exception',
    });
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toMatchObject({
      ok: false,
      code: 'FAILED',
      systemVersion: null,
      detail: 'failed: bundle Exception',
    });
    const out = page().getContent();
    expect(out).toContain(LOADER_TEXTS.pageUnavailable);
    expect(out).not.toContain(LOADER_TEXTS.pageCodeUnreadable);
    expect(gas.hook.evals).toBe(0);
    expect(logged(spy).every((l) => l.endsWith('failed: bundle Exception'))).toBe(true);
  });

  it('F14 見出しは読めて、prev の見出しを読む処理だけが例外のとき、canRollback は偽で、ほかは動く', () => {
    const gas = installGas();
    gas.putSlot('A', makeBundle({ version: V, code: FULL_MODULE }), 'id-a');
    gas.putSlot('B', makeBundle({ version: '0.9.0', code: FULL_MODULE }), 'id-b');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    gas.config.rangeThrowsColumn = 2; // 保存場所 B の読み取りだけが例外
    expect(parse(loader.adminCall(adminJson('getSystemVersion', {}, null)))).toMatchObject({
      ok: true,
      data: { systemVersion: V, canRollback: false, previousVersion: null, activeSlot: 'A' },
    });
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toMatchObject({
      ok: true,
      systemVersion: V,
    });
  });
});

describe('F15 キャッシュの例外は、キャッシュにない場合として扱い、シートから読む（CodeUnreadable にならない）', () => {
  const READ = moduleSource({
    api: '(ctx) => ({ index: ctx.readFile("index") })',
  });
  const expectFromSheet = (gas: Gas) => {
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toEqual({
      ok: true,
      systemVersion: V,
      data: { index: '<p>index</p>' },
    });
    expect(parse(loader.adminCall(adminJson('getSystemVersion', {}, null))).data).toMatchObject({
      systemVersion: V,
    });
    expect(gas.sheetTouches.length).toBeGreaterThan(0);
  };

  it('F15 CacheService.getScriptCache() が例外', () => {
    const gas = gasWith(READ);
    gas.config.cacheServiceThrows = true;
    expectFromSheet(gas);
  });

  it('F15 cache.get が例外', () => {
    const gas = gasWith(READ);
    gas.config.cacheGetThrows = true;
    expectFromSheet(gas);
  });

  it('F15 cache.getAll が例外（キャッシュに置いた後）', () => {
    const gas = gasWith(READ);
    loader.doPost(postEvent({ op: 'getCatalog' })); // キャッシュに置く
    gas.resetRecords();
    gas.config.cacheGetAllThrows = true;
    expectFromSheet(gas);
  });
});

describe('F16 1回の実行の中では、同じものを読み直さない', () => {
  const rereading = moduleSource({
    api: '(ctx) => ({ a: ctx.readFile("index"), b: ctx.readFile("index"), c: ctx.readFile("index") })',
    doGet:
      '(ctx) => { ctx.readFile("index"); ctx.readFile("index"); return HtmlService.createHtmlOutput(ctx.readFile("index")); }',
  });
  const once = moduleSource({
    api: '(ctx) => ({ a: ctx.readFile("index") })',
    doGet: '(ctx) => HtmlService.createHtmlOutput(ctx.readFile("index"))',
  });
  // キャッシュに置けない状態にして、キャッシュが読み直しを隠さないようにする
  const reads = (code: string, run: () => unknown) => {
    const gas = installGas();
    setUpWith(gas, code);
    gas.config.cachePutThrows = true;
    gas.config.cachePutAllThrows = true;
    gas.resetRecords();
    run();
    return gas.rangeReads;
  };

  it('F16 同じファイルを3回読んでも、シートの範囲は1回読んだときと同じ（api）', () => {
    const many = reads(rereading, () => loader.doPost(postEvent({ op: 'getCatalog' })));
    const one = reads(once, () => loader.doPost(postEvent({ op: 'getCatalog' })));
    expect(many).toEqual(one);
  });

  it('F16 同じファイルを3回読んでも、シートの範囲は1回読んだときと同じ（doGet）', () => {
    const many = reads(rereading, () => loader.doGet({}));
    const one = reads(once, () => loader.doGet({}));
    expect(many).toEqual(one);
  });

  it('F16 稼働中のバンドルの見出し（1行目）は1回だけ読む', () => {
    const rows = reads(rereading, () => loader.doPost(postEvent({ op: 'getCatalog' })));
    expect(rows.filter((r) => r.row === 1 && r.col === 1)).toHaveLength(1);
  });
});

describe('F18 例外の種類を調べる処理が例外になるときも、入口は例外を投げず、種類は Error', () => {
  const code = moduleSource({
    doGet: THROW_NASTY,
    api: THROW_NASTY,
    adminOps: '["getHome"]',
    admin: THROW_NASTY,
    uploadOps: '["uploadPhoto"]',
    upload: THROW_NASTY,
    menu: THROW_NASTY,
    timer: THROW_NASTY,
  });

  it('F18 getCatalog、placeOrder は FAILED の応答を返す（detail は failed: module.api Error）', () => {
    errorSpy();
    gasWith(code);
    for (const result of [
      () => parse(loader.getCatalog()),
      () => parse(loader.placeOrder('{"op":"placeOrder"}')),
    ]) {
      let r: Record<string, any> = {};
      expect(() => (r = result())).not.toThrow();
      expect(r).toMatchObject({ ok: false, code: 'FAILED', detail: 'failed: module.api Error' });
      expect(JSON.stringify(r)).not.toContain('@');
    }
  });

  it('F18 doPost は例外を投げず、FAILED の応答を返す', () => {
    errorSpy();
    gasWith(code);
    let out: unknown;
    expect(() => (out = loader.doPost(postEvent({ op: 'getCatalog' })))).not.toThrow();
    expect(parseOutput(out)).toMatchObject({ code: 'FAILED', detail: 'failed: module.api Error' });
  });

  it('F18 adminCall、adminUpload は例外を投げず、FAILED を返す', () => {
    errorSpy();
    gasWith(code);
    let a: unknown;
    let u: unknown;
    expect(() => (a = loader.adminCall(adminJson('getHome')))).not.toThrow();
    expect(() => (u = loader.adminUpload({ op: 'uploadPhoto', systemVersion: V }))).not.toThrow();
    expect(parse(a)).toMatchObject({ code: 'FAILED', detail: 'failed: module.admin Error' });
    expect(parse(u)).toMatchObject({
      code: 'FAILED',
      detail: 'failed: module.upload Error',
    });
  });

  it('F18 doGet、メニュー、onTimer_ は例外を投げず、固定の文かログだけ', () => {
    const spy = errorSpy();
    const gas = gasWith(code);
    expect(() => page()).not.toThrow();
    expect(page().getContent()).toContain(LOADER_TEXTS.pageUnavailable);
    expect(() => loader.menuPublish_()).not.toThrow();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(() => loader.onTimer_({ triggerUid: TRIGGER })).not.toThrow();
    expect(logged(spy).join('\n')).not.toContain('@');
  });
});

describe('F19 止まった所の表（§8.1）', () => {
  const only = (fields: Record<string, string>) => moduleSource(fields);
  const API_BODY = { op: 'getCatalog' };

  it('F19 メニューの「システムを更新」「前のバージョンに戻す」は loader.update、loader.rollback。「初期設定」は、setup 欄がないモジュールなので module.eval', () => {
    const spy = errorSpy();
    const gas = gasWith(FULL_MODULE);
    // 更新: 最新のリリースが取れ、判定に含むタブを読む処理が例外
    gas.config.fetchResponse = {
      code: 200,
      body: JSON.stringify(makeBundle({ version: '2.0.0' })),
    };
    const real = SpreadsheetApp.getActive.bind(SpreadsheetApp);
    const getActive = vi.spyOn(SpreadsheetApp, 'getActive').mockImplementation(() => {
      const spreadsheet = real()!;
      spreadsheet.getSheets = () => {
        throw new Error('boom secret@example.com');
      };
      return spreadsheet;
    });
    loader.menuUpdate_();
    getActive.mockRestore();
    // 戻し: 戻す先があり、ロックを取る処理が例外
    gas.putSlot('B', makeBundle({ version: '0.9.0' }), 'id-b');
    gas.setPointer({ slot: 'A', id: 'bundle-id-1', prev: { slot: 'B', id: 'id-b' } });
    vi.stubGlobal('LockService', {
      getScriptLock: () => {
        throw new Error('boom secret@example.com');
      },
    });
    loader.menuRollback_();
    loader.menuSetup_();
    expect(gas.alerts.filter((text) => text === LOADER_TEXTS.menuFailed)).toHaveLength(3);
    expect(spy.mock.calls.map((c) => c.join(' '))).toEqual([
      'menuUpdate_: failed: loader.update Error',
      'menuRollback_: failed: loader.rollback Error',
      'menuSetup_: failed: module.eval Error',
    ]);
  });

  it('F19 adminCall のローダーの操作が例外のときは failed: loader.<op> Error', () => {
    const spy = errorSpy();
    const gas = gasWith(FULL_MODULE);
    // 更新の確認: 最新のリリースが取れ、判定に含むタブを読む処理が例外
    gas.config.fetchResponse = {
      code: 200,
      body: JSON.stringify(makeBundle({ version: '2.0.0' })),
    };
    const real = SpreadsheetApp.openById.bind(SpreadsheetApp);
    const openById = vi.spyOn(SpreadsheetApp, 'openById').mockImplementation((id: string) => {
      const spreadsheet = real(id);
      spreadsheet.getSheets = () => {
        throw new Error('boom');
      };
      return spreadsheet;
    });
    expect(parse(loader.adminCall(adminJson('checkSystemUpdate', {}, null)))).toEqual({
      ok: false,
      code: 'FAILED',
      detail: 'failed: loader.checkSystemUpdate Error',
    });
    openById.mockRestore();
    // 戻し: ロックの中の flush が例外
    vi.spyOn(SpreadsheetApp, 'flush').mockImplementation(() => {
      throw new Error('boom');
    });
    expect(parse(loader.adminCall(adminJson('rollbackSystem', {}, null)))).toEqual({
      ok: false,
      code: 'FAILED',
      detail: 'failed: loader.rollbackSystem Error',
    });
    expect(logged(spy)).toEqual([
      'adminCall: failed: loader.checkSystemUpdate Error',
      'adminCall: failed: loader.rollbackSystem Error',
    ]);
  });

  it('F19 adminCall、adminUpload で Session の呼び出しが例外のときは failed: auth <種類>（FAILED）', () => {
    const spy = errorSpy();
    gasWith(FULL_MODULE);
    vi.stubGlobal('Session', {
      getActiveUser: () => {
        throw new TypeError('secret@example.com');
      },
      getEffectiveUser: () => ({ getEmail: () => 'owner@example.com' }),
    });
    expect(parse(loader.adminCall(adminJson('getHome')))).toEqual({
      ok: false,
      code: 'FAILED',
      detail: 'failed: auth TypeError',
    });
    expect(parse(loader.adminUpload({ op: 'uploadPhoto', systemVersion: V }))).toEqual({
      ok: false,
      code: 'FAILED',
      detail: 'failed: auth TypeError',
    });
    expect(logged(spy)).toEqual([
      'adminCall: failed: auth TypeError',
      'adminUpload: failed: auth TypeError',
    ]);
  });

  it('F19 getProperties が例外のときは failed: props、シートを読む処理が例外のときは failed: bundle', () => {
    errorSpy();
    const gas = gasWith(FULL_MODULE);
    gas.config.getPropertiesThrows = true;
    expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({
      detail: 'failed: props Exception',
    });
    gas.config.getPropertiesThrows = false;
    gas.config.getSheetByNameThrows = true;
    expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({
      detail: 'failed: bundle Exception',
    });
  });

  describe('モジュールの欄がない、関数でない、返った値の形が違うときは module.eval', () => {
    const run = (
      name: string,
      code: string,
      call: () => unknown,
      line: string,
      detail?: string,
    ) => {
      it(`F19 ${name}`, () => {
        const spy = errorSpy();
        gasWith(code);
        const result = call();
        if (detail !== undefined) expect(JSON.stringify(result)).toContain(detail);
        expect(logged(spy)).toEqual([line]);
      });
    };
    const api = (call: () => unknown) => () => {
      const r = call();
      return typeof r === 'string' ? parse(r) : parseOutput(r);
    };
    const E = 'failed: module.eval Error';
    for (const [label, code] of [
      ['api がない', only({ doGet: '() => 1' })],
      ['api が関数でない', rawModuleSource('{ api: 1 }')],
    ] as const) {
      run(
        `doPost: ${label}`,
        code,
        api(() => loader.doPost(postEvent(API_BODY))),
        `doPost: ${E}`,
        E,
      );
      run(
        `getCatalog: ${label}`,
        code,
        api(() => loader.getCatalog()),
        `getCatalog: ${E}`,
        E,
      );
      run(
        `placeOrder: ${label}`,
        code,
        api(() => loader.placeOrder('{"op":"placeOrder"}')),
        `placeOrder: ${E}`,
        E,
      );
    }
    run('doGet: doGet がない', only({ api: '() => 1' }), () => loader.doGet({}), `doGet: ${E}`);
    run(
      'doGet: 評価の結果がオブジェクトでない',
      'return 5;',
      () => loader.doGet({}),
      `doGet: ${E}`,
    );
    run(
      'adminCall: admin がない',
      only({ adminOps: '["getHome"]' }),
      api(() => loader.adminCall(adminJson('getHome'))),
      `adminCall: ${E}`,
      E,
    );
    run(
      'adminCall: adminOps が配列でない',
      only({ adminOps: '"getHome"', admin: '() => ({ ok: true })' }),
      api(() => loader.adminCall(adminJson('getHome'))),
      `adminCall: ${E}`,
      E,
    );
    run(
      'adminCall: admin の返り値が形違いのときは、評価の結果ではないので module.admin',
      only({ adminOps: '["getHome"]', admin: '() => "ok"' }),
      api(() => loader.adminCall(adminJson('getHome'))),
      'adminCall: failed: module.admin TypeError',
      'failed: module.admin TypeError',
    );
    run(
      'adminUpload: upload がない',
      only({ uploadOps: '["uploadPhoto"]' }),
      api(() => loader.adminUpload({ op: 'uploadPhoto', systemVersion: V })),
      `adminUpload: ${E}`,
      E,
    );
    run(
      'adminUpload: uploadOps がない',
      only({ upload: '() => ({ ok: true })' }),
      api(() => loader.adminUpload({ op: 'uploadPhoto', systemVersion: V })),
      `adminUpload: ${E}`,
      E,
    );
    run(
      'menuPublish_: menu がない',
      only({ doGet: '() => 1' }),
      () => loader.menuPublish_(),
      `menuPublish_: ${E}`,
    );
    run(
      'menuExport_: menu が関数でない',
      rawModuleSource('{ menu: 1 }'),
      () => loader.menuExport_(),
      `menuExport_: ${E}`,
    );
    run(
      'onTimer_: timer がない',
      only({ doGet: '() => 1' }),
      () => loader.onTimer_({ triggerUid: TRIGGER }),
      `onTimer_: ${E}`,
    );
  });
});

describe('F20 所有アカウント認証の途中の例外は、拒否でなく失敗（failed: auth <種類>。§8.1、§12）', () => {
  const causes: [string, 'activeUserThrows' | 'effectiveUserThrows' | 'getOwnerThrows'][] = [
    ['Session.getActiveUser().getEmail() の例外', 'activeUserThrows'],
    ['Session.getEffectiveUser().getEmail() の例外', 'effectiveUserThrows'],
    ['getOwner() の例外', 'getOwnerThrows'],
  ];

  for (const fn of MENU_FUNCTIONS) {
    for (const [name, key] of causes) {
      it(`F20 ${fn}: ${name}は、「操作を完了できなかった」のダイアログと ${fn}: failed: auth の1行。「この操作は使えない」にしない。シートに触れない`, () => {
        const spy = errorSpy();
        const gas = gasWith(FULL_MODULE);
        gas.config[key] = true;
        expect(() => loader[fn]()).not.toThrow();
        expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
        expect(logged(spy)).toEqual([`${fn}: failed: auth Exception`]);
        expect(gas.sheetTouches).toEqual([]);
        expect(gas.hook.evals).toBe(0);
      });
    }
  }

  for (const [name, key] of [
    ...causes,
    ['ScriptApp.getProjectTriggers() の例外', 'getProjectTriggersThrows'],
  ] as const) {
    it(`F20 onTimer_: ${name}は、onTimer_: failed: auth の1行で、timer を呼ばない`, () => {
      const spy = errorSpy();
      const gas = gasWith(FULL_MODULE);
      gas.config[key] = true;
      expect(() => loader.onTimer_({ triggerUid: TRIGGER })).not.toThrow();
      expect(logged(spy)).toEqual(['onTimer_: failed: auth Exception']);
      expect(gas.moduleCalls('timer')).toHaveLength(0);
      expect(gas.hook.evals).toBe(0);
    });
  }

  it('F20 adminCall、adminUpload: getOwner() の例外は FAILED（detail は failed: auth <種類>）。NOT_OWNER にしない', () => {
    const spy = errorSpy();
    const gas = gasWith(FULL_MODULE);
    gas.config.getOwnerThrows = true;
    expect(parse(loader.adminCall(adminJson('getHome')))).toEqual({
      ok: false,
      code: 'FAILED',
      detail: 'failed: auth Exception',
    });
    expect(parse(loader.adminUpload({ op: 'uploadPhoto', systemVersion: V }))).toEqual({
      ok: false,
      code: 'FAILED',
      detail: 'failed: auth Exception',
    });
    expect(logged(spy)).toEqual([
      'adminCall: failed: auth Exception',
      'adminUpload: failed: auth Exception',
    ]);
    expect(gas.hook.evals).toBe(0);
  });
});

describe('F21 開いているスプレッドシートを取り出す getActive() の例外は failed: open <種類>', () => {
  for (const fn of MENU_FUNCTIONS) {
    it(`F21 ${fn}: 「操作を完了できなかった」のダイアログと ${fn}: failed: open の1行`, () => {
      const spy = errorSpy();
      const gas = gasWith(FULL_MODULE);
      gas.config.getActiveThrows = true;
      expect(() => loader[fn]()).not.toThrow();
      expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
      expect(logged(spy)).toEqual([`${fn}: failed: open Exception`]);
      expect(gas.hook.evals).toBe(0);
    });
  }

  it('F21 onTimer_: onTimer_: failed: open の1行で、timer を呼ばない', () => {
    const spy = errorSpy();
    const gas = gasWith(FULL_MODULE);
    gas.config.getActiveThrows = true;
    expect(() => loader.onTimer_({ triggerUid: TRIGGER })).not.toThrow();
    expect(logged(spy)).toEqual(['onTimer_: failed: open Exception']);
    expect(gas.moduleCalls('timer')).toHaveLength(0);
  });
});

describe('F22 止まった所のない例外は failed: unknown <種類>（ローダーの不具合の印）', () => {
  it('F22 onTimer_: e.triggerUid を読むと例外になるときも、例外を投げず、onTimer_: failed: unknown TypeError の1行', () => {
    const spy = errorSpy();
    const gas = gasWith(FULL_MODULE);
    const e = {
      get triggerUid(): string {
        throw new TypeError('secret@example.com');
      },
    };
    expect(() => loader.onTimer_(e)).not.toThrow();
    expect(logged(spy)).toEqual(['onTimer_: failed: unknown TypeError']);
    expect(gas.moduleCalls('timer')).toHaveLength(0);
  });

  it('F22 adminUpload: form の欄を読むと例外になるときも、FAILED（failed: unknown TypeError）。例外を投げない', () => {
    const spy = errorSpy();
    gasWith(FULL_MODULE);
    const form = {
      get op(): string {
        throw new TypeError('secret@example.com');
      },
    };
    let out: unknown;
    expect(() => (out = loader.adminUpload(form))).not.toThrow();
    expect(parse(out)).toEqual({ ok: false, code: 'FAILED', detail: 'failed: unknown TypeError' });
    expect(logged(spy)).toEqual(['adminUpload: failed: unknown TypeError']);
  });

  it('F22 doPost: e.postData を読むと例外になるときも、例外を投げず、FAILED の応答（failed: unknown TypeError）を返す', () => {
    const spy = errorSpy();
    gasWith(FULL_MODULE);
    const e = {
      get postData(): unknown {
        throw new TypeError('secret@example.com');
      },
    };
    let out: unknown;
    expect(() => (out = loader.doPost(e))).not.toThrow();
    expect(parseOutput(out)).toMatchObject({ ok: false, code: 'FAILED' });
    expect(JSON.stringify(parseOutput(out))).not.toContain('@');
    expect(logged(spy)).toEqual(['doPost: failed: unknown TypeError']);
  });
});

describe('F23 describeError は、name が何であっても、英字だけの 40 字以下の文字列を返す（例外を投げない）', () => {
  const KIND = /^[A-Za-z]{1,40}$/;
  const withName = (name: () => unknown): Error => {
    const e = new Error('secret@example.com');
    Object.defineProperty(e, 'name', { get: name });
    return e;
  };
  // 1回目は種類として正しい値、2回目からは英字だけでない値を返す（確かめた値と返す値が別になる）
  const flipping = () => {
    let n = 0;
    return withName(() => (++n === 1 ? 'TypeError' : 'secret@example.com'));
  };
  // toString が1回目は英字だけ、2回目以降は例外を投げるオブジェクト（文字列かどうかを確かめずに使うと、返した後で例外になる）
  const fooThenThrow = () => {
    let n = 0;
    const o = {
      toString: () => {
        if (++n > 1) throw new RangeError('x@example.com');
        return 'Foo';
      },
    };
    return withName(() => o);
  };
  const objects: [string, Error][] = [
    [
      'name が英字だけの toString を持つオブジェクト（文字列でない）',
      withName(() => ({ toString: () => 'Foo' })),
    ],
    [
      'name が toString を持つオブジェクト（文字列でない）',
      withName(() => ({ toString: () => 'x@example.com' })),
    ],
    [
      'name の toString が例外を投げるオブジェクト',
      withName(() => ({
        toString: () => {
          throw new RangeError('x@example.com');
        },
      })),
    ],
    ['name が呼ぶたびに違う値を返す', flipping()],
  ];

  it('F23 name が文字列でない（toString が英字だけを返すオブジェクト）ときは、文字列の Error を返す', () => {
    expect(describeError(withName(() => ({ toString: () => 'Foo' })))).toBe('Error');
  });

  for (const [name, error] of objects) {
    it(`F23 ${name}ときは、英字だけの種類を返し、メールアドレスや例外の文を含まない`, () => {
      const kind = describeError(error);
      expect(kind).toMatch(KIND);
      expect(kind).not.toContain('@');
    });
  }

  for (const [name, make] of [
    ['toString を持つオブジェクト', () => withName(() => ({ toString: () => 'x@example.com' }))],
    [
      'toString が例外を投げるオブジェクト',
      () =>
        withName(() => ({
          toString: () => {
            throw new RangeError('x@example.com');
          },
        })),
    ],
    ['呼ぶたびに違う値', flipping],
    ['toString が1回目は英字だけ、2回目以降は例外のオブジェクト', fooThenThrow],
  ] as [string, () => Error][]) {
    it(`F23 入口: モジュールが name が${name}の例外を投げても、入口は例外を投げず、detail とログに @ が出ない`, () => {
      const spy = errorSpy();
      const gas = gasWith(FULL_MODULE);
      (globalThis as Record<string, unknown>).__NASTY__ = make;
      const nasty = moduleSource({
        api: '() => { throw globalThis.__NASTY__(); }',
        adminOps: '["getHome"]',
        admin: '() => { throw globalThis.__NASTY__(); }',
      });
      gas.setUp(makeBundle({ code: nasty }));
      let a: unknown;
      let c: unknown;
      expect(() => (a = loader.adminCall(adminJson('getHome')))).not.toThrow();
      expect(() => (c = loader.getCatalog())).not.toThrow();
      for (const out of [a, c]) {
        expect(parse(out)).toMatchObject({ ok: false, code: 'FAILED' });
        expect(String(out)).not.toContain('@');
        expect(String(out)).toMatch(/failed: module\.(api|admin) [A-Za-z]{1,40}/);
      }
      expect(logged(spy).join('\n')).not.toContain('@');
      delete (globalThis as Record<string, unknown>).__NASTY__;
    });
  }
});

describe('F24 応答を文字列にするのは1回だけで、その結果を返す（api の data の toJSON は1回だけ呼ばれる）', () => {
  const TO_JSON = `(ctx, body) => ({
    toJSON() {
      hook.calls.push({ name: 'toJSON', args: [] });
      if (hook.calls.filter((c) => c.name === 'toJSON').length > 1) throw new TypeError('second@example.com');
      return { a: 1 };
    },
  })`;
  const toJsonCalls = (gas: Gas) => gas.moduleCalls('toJSON').length;
  const outcomes: [string, (gas: Gas) => Record<string, any>][] = [
    ['doPost', () => parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))],
    ['getCatalog', () => parse(loader.getCatalog())],
    ['placeOrder', () => parse(loader.placeOrder('{"op":"placeOrder"}'))],
  ];
  for (const [name, call] of outcomes) {
    it(`F24 ${name}: toJSON が2回目に例外を投げても、入口は例外を投げず、toJSON は1回だけ呼ばれ、ok の応答を返す`, () => {
      errorSpy();
      const gas = gasWith(moduleSource({ api: TO_JSON }));
      let result: Record<string, any> = {};
      expect(() => (result = call(gas))).not.toThrow();
      expect(toJsonCalls(gas)).toBe(1);
      expect(result).toMatchObject({ ok: true, systemVersion: V, data: { a: 1 } });
      expect(JSON.stringify(result)).not.toContain('@');
    });

    it(`F24 ${name}: toJSON が1回目に例外を投げるときは FAILED（failed: module.api TypeError）。例外を投げず、@ を含まない`, () => {
      const spy = errorSpy();
      const gas = gasWith(
        moduleSource({
          api: `() => ({ toJSON() { hook.calls.push({ name: 'toJSON', args: [] }); throw new TypeError('first@example.com'); } })`,
        }),
      );
      let result: Record<string, any> = {};
      expect(() => (result = call(gas))).not.toThrow();
      expect(result).toMatchObject({
        ok: false,
        code: 'FAILED',
        detail: 'failed: module.api TypeError',
      });
      expect(JSON.stringify(result)).not.toContain('@');
      expect(logged(spy).join('\n')).not.toContain('@');
    });
  }
});

describe('F25 モジュールの評価は、1回の入口の呼び出しで1回だけ', () => {
  const runs: [string, () => unknown][] = [
    [
      'adminCall のモジュールの操作（list と method の両方を通る）',
      () => loader.adminCall(adminJson('getHome')),
    ],
    ['adminUpload', () => loader.adminUpload({ op: 'uploadPhoto', systemVersion: V })],
    ['doGet', () => loader.doGet({})],
    ['doPost', () => loader.doPost(postEvent({ op: 'getCatalog' }))],
    ['メニューの publish', () => loader.menuPublish_()],
  ];
  for (const [name, run] of runs) {
    it(`F25 ${name}で、評価の回数は1回`, () => {
      errorSpy();
      const gas = gasWith(FULL_MODULE);
      run();
      expect(gas.hook.evals).toBe(1);
    });
  }
});

describe('F26 onTimer_ は、トリガーの確認（§7.8 の 1）を、所有アカウント認証より先に行う', () => {
  it('F26 triggerUid が一覧になく、所有アカウントでもないときは、ログは onTimer_: unknown trigger だけで、Session と getActive を呼ばない', () => {
    const spy = errorSpy();
    const gas = gasWith(FULL_MODULE);
    gas.config.activeEmail = '';
    expect(() => loader.onTimer_({ triggerUid: 'other-trigger' })).not.toThrow();
    expect(logged(spy)).toEqual(['onTimer_: unknown trigger']);
    expect(gas.sessionCalls).toBe(0);
    expect(gas.getActiveCalls).toBe(0);
    expect(gas.moduleCalls('timer')).toHaveLength(0);
  });
});
