// 失敗の扱い（docs/to-be/spec/loader.md §5 の 3、4、§6.1、§8.1）。レビューで決めた分かれ道のテスト。
// F10 失敗の detail の形、F11 失敗のログ、F12 拒否はログを書かない、F14 シートを読む処理の例外、
// F15 キャッシュの例外、F16 1回の実行の中の読み直し、F17 初期のコードの readFile、F18 種類を調べる処理の例外。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THROWING_CODE,
  installGas,
  makeBundle,
  moduleSource,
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
import { readPointer, createRun } from './runtime';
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
  for (const [name, run] of runs) {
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

describe('F14 シートを読む処理が例外のときは、初期のコードに切り替えずに失敗にする（§5 の 4）', () => {
  const broken = () => {
    const spy = errorSpy();
    const gas = gasWith(FULL_MODULE);
    gas.config.getSheetByNameThrows = true;
    return { gas, spy };
  };

  it('F14 doGet は「ページを表示できない」。初期のコードの内容を返さない', () => {
    const { gas } = broken();
    const out = page().getContent();
    expect(out).toContain(LOADER_TEXTS.pageUnavailable);
    expect(out).not.toContain('initial-code');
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

  it('F14 メニューは「操作を完了できなかった」。menu を呼ばない', () => {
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

  it('F14 見出しは読めて、prev の見出しを読む処理だけが例外のとき、canRollback は偽で、ほかは動く', () => {
    const gas = installGas();
    gas.putSlot('A', makeBundle({ version: V, code: FULL_MODULE }), 'id-a');
    gas.putSlot('B', makeBundle({ version: '0.9.0', code: FULL_MODULE }), 'id-b');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    gas.config.rangeThrowsColumn = 2; // 保存場所 B の読み取りだけが例外
    expect(parse(loader.adminCall(adminJson('getSystemVersion', {}, null)))).toMatchObject({
      ok: true,
      data: { systemVersion: V, usingInitialCode: false, canRollback: false, activeSlot: 'A' },
    });
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toMatchObject({
      ok: true,
      systemVersion: V,
    });
  });
});

describe('F15 キャッシュの例外は、キャッシュにない場合として扱い、シートから読む（初期のコードにならない）', () => {
  const READ = moduleSource({
    api: '(ctx) => ({ index: ctx.readFile("index"), initial: ctx.usingInitialCode })',
  });
  const expectFromSheet = (gas: Gas) => {
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toEqual({
      ok: true,
      systemVersion: V,
      data: { index: '<p>index</p>', initial: false },
    });
    expect(parse(loader.adminCall(adminJson('getSystemVersion', {}, null))).data).toMatchObject({
      usingInitialCode: false,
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

describe('F17 初期のコードで動くときの readFile', () => {
  it('F17 バンドルにない名前は null（空の文字列ではない）。ある名前は中身', () => {
    const gas = installGas();
    const pointer = { slot: 'A', id: 'unreadable', prev: null } as const;
    gas.setPointer(pointer);
    const props = gas.globals.PropertiesService.getScriptProperties().getProperties();
    const spreadsheet = gas.globals.SpreadsheetApp.getActive() as never;
    expect(readPointer(props)).toEqual(pointer);
    const ctx = createRun(props, spreadsheet, pointer).ctx();
    expect(ctx.usingInitialCode).toBe(true);
    expect(ctx.readFile('nope')).toBeNull();
    expect(ctx.readFile('toString')).toBeNull();
    expect(ctx.readFile('index')).toContain('<p>initial</p>');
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

  it('F18 getCatalog、placeOrder は FAILED の封筒を返す（detail は failed: module.api Error）', () => {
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

  it('F18 doPost は例外を投げず、FAILED の封筒を返す', () => {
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
