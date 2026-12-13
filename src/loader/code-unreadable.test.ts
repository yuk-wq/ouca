// 稼働中のバンドルが読めないとき（CodeUnreadable。docs/to-be/spec/loader.md §5、§7、§8）。
// ローダーはバンドルを持たないので、読めないときは「システムを更新」を押すよう案内する（#70）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  installGas,
  makeBundle,
  moduleSource,
  postEvent,
  THROWING_CODE,
} from '../../test/fakes/gas';
import {
  FULL_MODULE,
  UNREADABLE_BUNDLE_STATES,
  V,
  adminJson,
  parse,
  parseOutput,
  setUpWith,
} from '../../test/fakes/loader-helpers';
import * as loader from './main';
import { LOADER_TEXTS } from './texts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const TRIGGER = 'trigger-1';
const DETAIL = 'failed: bundle CodeUnreadable';
const errorSpy = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
const logged = (spy: ReturnType<typeof errorSpy>) => spy.mock.calls.map((c) => c.join(' '));
const page = () =>
  loader.doGet({}) as { getContent(): string; getTitle(): string; xFrameModes: string[] };

describe('シナリオ: `_コード` が読めないときは、「システムを更新」を押すよう案内する（見出しが読めない）', () => {
  for (const { name, apply } of UNREADABLE_BUNDLE_STATES) {
    describe(name, () => {
      const arrange = () => {
        const spy = errorSpy();
        const gas = installGas({ triggerIds: [TRIGGER] });
        apply(gas);
        gas.resetRecords();
        return { gas, spy };
      };

      it('doPost は systemVersion が null の FAILED（detail は failed: bundle CodeUnreadable）。ログは1行', () => {
        const { gas, spy } = arrange();
        expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toEqual({
          ok: false,
          systemVersion: null,
          code: 'FAILED',
          detail: DETAIL,
        });
        expect(logged(spy)).toEqual([`doPost: ${DETAIL}`]);
        expect(gas.hook.evals).toBe(0);
      });

      it('予備の経路（getCatalog、placeOrder）も同じ応答と1行のログ', () => {
        const { spy } = arrange();
        const expected = { ok: false, systemVersion: null, code: 'FAILED', detail: DETAIL };
        expect(parse(loader.getCatalog())).toEqual(expected);
        expect(parse(loader.placeOrder('{"op":"placeOrder"}'))).toEqual(expected);
        expect(logged(spy)).toEqual([`getCatalog: ${DETAIL}`, `placeOrder: ${DETAIL}`]);
      });

      it('doGet は専用の固定の文のページ（ほかの失敗の文ではない）。題名 OUCA、DEFAULT。ログは1行', () => {
        const { gas, spy } = arrange();
        const out = page();
        expect(out.getContent()).toContain(LOADER_TEXTS.pageCodeUnreadable);
        expect(out.getContent()).not.toContain(LOADER_TEXTS.pageUnavailable);
        expect(out.getContent()).not.toContain(LOADER_TEXTS.pageNotSetUp);
        expect(out.getTitle()).toBe('OUCA');
        expect(out.xFrameModes.at(-1)).toBe(gas.globals.HtmlService.XFrameOptionsMode.DEFAULT);
        expect(logged(spy)).toEqual([`doGet: ${DETAIL}`]);
      });

      it('メニューを公開、調査用に書き出すは、専用の固定の文のダイアログ。ログは1行ずつ', () => {
        const { gas, spy } = arrange();
        loader.menuPublish_();
        loader.menuExport_();
        expect(gas.alerts).toEqual([
          LOADER_TEXTS.menuCodeUnreadable,
          LOADER_TEXTS.menuCodeUnreadable,
        ]);
        expect(logged(spy)).toEqual([`menuPublish_: ${DETAIL}`, `menuExport_: ${DETAIL}`]);
      });

      it('adminCall の getSystemVersion は失敗にせず、systemVersion が null。ログを書かない', () => {
        const { spy } = arrange();
        const result = parse(loader.adminCall(adminJson('getSystemVersion', {}, null)));
        expect(result.ok).toBe(true);
        expect(result.data.systemVersion).toBeNull();
        expect(result.data).toHaveProperty('activeSlot');
        expect(result.data).toHaveProperty('canRollback');
        expect(spy).not.toHaveBeenCalled();
      });

      it('adminCall のモジュールの操作と adminUpload は FAILED。ログは <入口の名前>: failed: bundle CodeUnreadable', () => {
        const { gas, spy } = arrange();
        expect(parse(loader.adminCall(adminJson('getHome')))).toEqual({
          ok: false,
          code: 'FAILED',
          detail: DETAIL,
        });
        expect(parse(loader.adminUpload({ op: 'uploadPhoto', systemVersion: V }))).toEqual({
          ok: false,
          code: 'FAILED',
          detail: DETAIL,
        });
        expect(logged(spy)).toEqual([`adminCall: ${DETAIL}`, `adminUpload: ${DETAIL}`]);
        expect(gas.hook.evals).toBe(0);
      });

      it('onTimer_ はログだけで、例外を投げない。timer を呼ばない', () => {
        const { gas, spy } = arrange();
        expect(() => loader.onTimer_({ triggerUid: TRIGGER })).not.toThrow();
        expect(logged(spy)).toEqual([`onTimer_: ${DETAIL}`]);
        expect(gas.moduleCalls('timer')).toHaveLength(0);
      });
    });
  }

  it('見出しが読めない状態でも、activeSlot は指定の保存場所で、canRollback は戻す先の見出しが読めれば真', () => {
    const gas = installGas();
    gas.putSlot('B', makeBundle({ version: '0.9.0', code: FULL_MODULE }), 'id-b');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    const result = parse(loader.adminCall(adminJson('getSystemVersion', {}, null)));
    expect(result.data).toMatchObject({ systemVersion: null, activeSlot: 'A', canRollback: true });
  });

  it('見出しが読めない状態でも、lastUpdatedAt と stoppedAt は今までどおり返す', () => {
    const gas = installGas();
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    gas.setProperty('OUCA_L_LAST_UPDATED_AT', '2026-12-11T10:00:00+09:00');
    gas.setProperty('OUCA_L_STOPPED_AT', 'fetch');
    const result = parse(loader.adminCall(adminJson('getSystemVersion', {}, null)));
    expect(result.data).toMatchObject({
      systemVersion: null,
      lastUpdatedAt: '2026-12-11T10:00:00+09:00',
      stoppedAt: 'fetch',
    });
  });
});

describe('シナリオ: `_コード` が読めないときは、「システムを更新」を押すよう案内する（見出しは読めて、本文のファイルが読めない）', () => {
  // 列: 0 行目が見出し、1 行目が Code の断片、2 行目が index の断片
  const READING = moduleSource({
    doGet: '(ctx) => HtmlService.createHtmlOutput(ctx.readFile("index"))',
    api: '(ctx) => ({ index: ctx.readFile("index") })',
    menu: '(ctx) => { ctx.readFile("index"); }',
    adminOps: '["getHome"]',
    admin: '(ctx) => ({ ok: true, data: ctx.readFile("index") })',
  });
  const breakRow = (row: number, code: string = READING) => {
    const spy = errorSpy();
    const gas = installGas({ triggerIds: [TRIGGER] });
    setUpWith(gas, code);
    const column = gas.readColumn('A');
    column[row] = 'broken';
    gas.setColumn('A', column);
    gas.resetRecords();
    return { gas, spy };
  };

  it('Code が読めないとき、doPost は systemVersion にバージョンが入った FAILED。止まった所は module.eval、種類は CodeUnreadable', () => {
    const { spy } = breakRow(1);
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toEqual({
      ok: false,
      systemVersion: V,
      code: 'FAILED',
      detail: 'failed: module.eval CodeUnreadable',
    });
    expect(logged(spy)).toEqual(['doPost: failed: module.eval CodeUnreadable']);
  });

  it('Code が読めないとき、doGet とメニューは専用の固定の文', () => {
    const { gas } = breakRow(1);
    expect(page().getContent()).toContain(LOADER_TEXTS.pageCodeUnreadable);
    loader.menuPublish_();
    loader.menuExport_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuCodeUnreadable, LOADER_TEXTS.menuCodeUnreadable]);
  });

  it('Code が読めないとき、adminCall のモジュールの操作は FAILED、getSystemVersion は読めたバージョンを返す', () => {
    breakRow(1);
    expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({
      ok: false,
      code: 'FAILED',
      detail: 'failed: module.eval CodeUnreadable',
    });
    expect(parse(loader.adminCall(adminJson('getSystemVersion', {}, null)))).toMatchObject({
      ok: true,
      data: { systemVersion: V },
    });
  });

  it('Code が読めないとき、onTimer_ はログだけで例外を投げない', () => {
    const { spy } = breakRow(1);
    expect(() => loader.onTimer_({ triggerUid: TRIGGER })).not.toThrow();
    expect(logged(spy)).toEqual(['onTimer_: failed: module.eval CodeUnreadable']);
  });

  it('モジュールが index を読んで読めないとき（Code は読める）、種類は CodeUnreadable で、止まった所はその欄。doGet とメニューは専用の固定の文', () => {
    const { gas, spy } = breakRow(2);
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toEqual({
      ok: false,
      systemVersion: V,
      code: 'FAILED',
      detail: 'failed: module.api CodeUnreadable',
    });
    expect(page().getContent()).toContain(LOADER_TEXTS.pageCodeUnreadable);
    loader.menuPublish_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuCodeUnreadable]);
    expect(logged(spy)).toEqual([
      'doPost: failed: module.api CodeUnreadable',
      'doGet: failed: module.doGet CodeUnreadable',
      'menuPublish_: failed: module.menu CodeUnreadable',
    ]);
  });

  it('index が読めなくても、読まない入口は動く（1つのファイルだけを読む）', () => {
    breakRow(2, FULL_MODULE);
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toMatchObject({ ok: true });
  });
});

describe('シナリオ: `_コード` が読めないときは、「システムを更新」を押すよう案内する（見出しを読んだ後にタブが消えた）', () => {
  it('見出しと Code がキャッシュにあり、index を読むときに `_コード` タブがなければ、止まった所はその欄で、専用の固定の文', () => {
    const spy = errorSpy();
    const gas = installGas({ triggerIds: [TRIGGER] });
    setUpWith(
      gas,
      moduleSource({
        doGet: '(ctx) => HtmlService.createHtmlOutput(ctx.readFile("index"))',
        api: '(ctx, body) => ({ got: body })',
        menu: '(ctx) => { ctx.readFile("index"); }',
      }),
    );
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toMatchObject({ ok: true });
    gas.removeCodeTab();
    gas.resetRecords();
    expect(page().getContent()).toContain(LOADER_TEXTS.pageCodeUnreadable);
    loader.menuPublish_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuCodeUnreadable]);
    expect(logged(spy)).toEqual([
      'doGet: failed: module.doGet CodeUnreadable',
      'menuPublish_: failed: module.menu CodeUnreadable',
    ]);
  });
});

describe('シナリオ: `_コード` が読めないときは、「システムを更新」を押すよう案内する（モジュール自身の例外は案内しない）', () => {
  it('モジュールが name を CodeUnreadable にした例外を投げても、doGet は pageUnavailable、メニューは menuFailed', () => {
    const spy = errorSpy();
    const gas = installGas({ triggerIds: [TRIGGER] });
    const thrower = '() => { const e = new Error("own"); e.name = "CodeUnreadable"; throw e; }';
    setUpWith(gas, moduleSource({ doGet: thrower, menu: thrower }));
    gas.resetRecords();
    const out = page().getContent();
    expect(out).toContain(LOADER_TEXTS.pageUnavailable);
    expect(out).not.toContain(LOADER_TEXTS.pageCodeUnreadable);
    loader.menuPublish_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(logged(spy)).toContain('doGet: failed: module.doGet CodeUnreadable');
  });
});

describe('シナリオ: `_コード` が読めないときは、「システムを更新」を押すよう案内する（一時的な失敗は案内しない）', () => {
  const broken = (arrange: (gas: ReturnType<typeof installGas>) => void) => {
    errorSpy();
    const gas = installGas({ triggerIds: [TRIGGER] });
    setUpWith(gas, FULL_MODULE);
    arrange(gas);
    gas.resetRecords();
    return gas;
  };
  const transient: [string, (gas: ReturnType<typeof installGas>) => void][] = [
    [
      'getSheetByName が例外',
      (gas) => {
        gas.config.getSheetByNameThrows = true;
      },
    ],
    [
      '稼働中の保存場所の列を読む処理が例外',
      (gas) => {
        gas.config.rangeThrowsColumn = 1;
      },
    ],
  ];
  for (const [name, arrange] of transient) {
    it(`シートを読む処理の例外（${name}）は、今までの文のまま。getSystemVersion は FAILED。CodeUnreadable にならない`, () => {
      const gas = broken(arrange);
      const out = page().getContent();
      expect(out).toContain(LOADER_TEXTS.pageUnavailable);
      expect(out).not.toContain(LOADER_TEXTS.pageCodeUnreadable);
      loader.menuPublish_();
      expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
      const post = parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })));
      expect(post).toMatchObject({ ok: false, code: 'FAILED', systemVersion: null });
      expect(post.detail).not.toContain('CodeUnreadable');
      expect(parse(loader.adminCall(adminJson('getSystemVersion', {}, null)))).toMatchObject({
        ok: false,
        code: 'FAILED',
      });
    });
  }

  it('モジュールの評価の例外は、CodeUnreadable にならず、今までの文のまま', () => {
    const gas = installGas({ triggerIds: [TRIGGER] });
    setUpWith(gas, THROWING_CODE);
    errorSpy();
    const out = page().getContent();
    expect(out).toContain(LOADER_TEXTS.pageUnavailable);
    expect(out).not.toContain(LOADER_TEXTS.pageCodeUnreadable);
    loader.menuPublish_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(parseOutput(loader.doPost(postEvent({ op: 'getCatalog' })))).toEqual({
      ok: false,
      systemVersion: V,
      code: 'FAILED',
      detail: 'failed: module.eval TypeError',
    });
  });
});
