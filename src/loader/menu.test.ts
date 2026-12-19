// onOpen とメニュー OUCA の操作、時間主導のトリガーの入口（docs/to-be/spec/loader.md §7.6〜§7.8）。S4（メニュー）、S8、S9、D16、D17。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THROWING_CODE,
  installGas,
  moduleSource,
  rawModuleSource,
  type Gas,
} from '../../test/fakes/gas';
import {
  AUTH_FAILURES,
  MENU_FUNCTIONS,
  SETUP_STATES,
  setUpWith,
} from '../../test/fakes/loader-helpers';
import * as loader from './main';
import { LOADER_TEXTS } from './texts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** メニューは稼働バンドルの指定だけで判断する（保存した ID と openById は見ない）。 */
const MENU_STATES = SETUP_STATES.filter(
  (x) => !x.notSetUp || x.name.startsWith('稼働バンドルの指定'),
);
const run = (name: (typeof MENU_FUNCTIONS)[number]) => loader[name]();
const source = (gas: Gas) => gas.globals.SpreadsheetApp.getActive();

describe('S4 メニュー OUCA の5つの操作は、所有アカウント認証が通らないとき、シートに触れずに止まる', () => {
  for (const fn of MENU_FUNCTIONS) {
    for (const [name, config] of AUTH_FAILURES) {
      it(`S4 ${fn}: ${name}は、固定の文のダイアログ。シートに触れず、プロパティを書かず、モジュールを評価しない`, () => {
        const gas = installGas();
        setUpWith(gas, THROWING_CODE);
        gas.resetRecords();
        Object.assign(gas.config, config);
        expect(() => run(fn)).not.toThrow();
        expect(gas.alerts).toEqual([LOADER_TEXTS.menuNotOwner]);
        expect(gas.sheetTouches).toEqual([]);
        expect(gas.propertyWrites).toEqual([]);
        expect(gas.hook.evals).toBe(0);
      });
    }
  }

  for (const fn of MENU_FUNCTIONS) {
    it(`F8 ${fn}: getActive() が null のとき、「この操作は使えない」のダイアログを出し、シートに触れず、モジュールを評価しない`, () => {
      const gas = installGas({ hasActive: false });
      setUpWith(gas, THROWING_CODE);
      gas.resetRecords();
      expect(() => run(fn)).not.toThrow();
      expect(gas.alerts).toEqual([LOADER_TEXTS.menuNotOwner]);
      expect(gas.sheetTouches).toEqual([]);
      expect(gas.hook.evals).toBe(0);
    });
  }
});

describe('S9 シナリオ: シンプルトリガーは本物のシートのオブジェクトだけで動く', () => {
  const blob = { getName: () => 'a.png', getBytes: () => [1], getContentType: () => 'image/png' };
  const nothing: [string, (gas: Gas) => unknown][] = [
    ['e がない', () => undefined],
    ['e が null', () => null],
    ['値だけのオブジェクト { source: { getId: "x" } }', () => ({ source: { getId: 'x' } })],
    ['source がない', () => ({})],
    ['Blob の偽物', () => blob],
    ['Blob の偽物を source に持つ', () => ({ source: blob })],
    ['getId() が別の ID のオブジェクト', () => ({ source: { getId: () => 'other-id' } })],
    [
      'getId が例外を投げる',
      () => ({
        source: {
          getId() {
            throw new Error('boom');
          },
        },
      }),
    ],
  ];
  for (const [name, make] of nothing) {
    it(`S9 ${name}ときは、メニューを作らない（例外も投げない）`, () => {
      const gas = installGas();
      setUpWith(gas);
      gas.resetRecords();
      expect(() => loader.onOpen(make(gas))).not.toThrow();
      expect(gas.addedMenus()).toEqual([]);
    });
  }

  it('S9 e.range がなくても、本物の e.source ならメニューを作る', () => {
    const gas = installGas();
    setUpWith(gas);
    loader.onOpen({ source: source(gas) });
    expect(gas.addedMenus()).toHaveLength(1);
  });
});

describe('D16 onOpen のメニューの項目', () => {
  const open = (gas: Gas) => loader.onOpen({ source: source(gas) });
  const labels = (gas: Gas) =>
    gas.addedMenus()[0]!.items.map((i) => ('separator' in i ? '---' : `${i.label}:${i.fn}`));
  const FULL = [
    'メニューを公開:menuPublish_',
    'システムを更新:menuUpdate_',
    '前のバージョンに戻す:menuRollback_',
    '調査用に書き出す:menuExport_',
    '---',
    '初期設定:menuSetup_',
  ];

  it('D16 稼働バンドルの指定がない（プロパティがない）ときは「初期設定」だけ。メニューの名前は OUCA', () => {
    const gas = installGas();
    open(gas);
    expect(gas.addedMenus()).toHaveLength(1);
    expect(gas.addedMenus()[0]!.caption).toBe('OUCA');
    expect(labels(gas)).toEqual(['初期設定:menuSetup_']);
  });

  for (const { name, apply, notSetUp } of MENU_STATES) {
    it(`D16 初期設定が済んだ状態から、${name}と、${notSetUp ? '「初期設定」だけ' : '4つの項目、区切り、「初期設定」が並ぶ'}`, () => {
      const gas = installGas();
      setUpWith(gas);
      apply(gas);
      open(gas);
      expect(labels(gas)).toEqual(notSetUp ? ['初期設定:menuSetup_'] : FULL);
    });
  }

  it('D16 あるときは、4つの項目、区切り、「初期設定」の順で、各項目が入口の関数を指す', () => {
    const gas = installGas();
    setUpWith(gas);
    open(gas);
    expect(labels(gas)).toEqual(FULL);
  });

  it('D16 getProperties が例外なら、全部の項目を出す（例外を投げない）', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.config.getPropertiesThrows = true;
    expect(() => open(gas)).not.toThrow();
    expect(labels(gas)).toEqual(FULL);
  });

  it('D16 モジュールを評価しない。_コード タブにも触れない', () => {
    const gas = installGas();
    setUpWith(gas, THROWING_CODE);
    gas.resetRecords();
    open(gas);
    expect(gas.hook.evals).toBe(0);
    expect(gas.sheetTouches).toEqual([]);
    expect(gas.addedMenus()).toHaveLength(1);
  });

  it('D16 所有アカウント認証をしない（active が空でもメニューを作る）', () => {
    const gas = installGas({ activeEmail: '' });
    setUpWith(gas);
    open(gas);
    expect(labels(gas)).toEqual(FULL);
  });

  it('D16 1回呼ぶごとにプロパティを読むのは1回だけ', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.resetRecords();
    open(gas);
    expect(gas.getPropertiesCalls).toBe(1);
  });

  it('D16 項目が指す関数の名前は、入口の一覧にある', () => {
    const gas = installGas();
    setUpWith(gas);
    open(gas);
    const fns = gas.addedMenus()[0]!.items.flatMap((i) => ('fn' in i ? [i.fn] : []));
    for (const fn of fns)
      expect(typeof (loader as Record<string, unknown>)[fn], fn).toBe('function');
  });
});

describe('D17 メニュー OUCA の操作', () => {
  const fourOps = MENU_FUNCTIONS.filter((f) => f !== 'menuSetup_');
  for (const { name, apply, notSetUp } of MENU_STATES) {
    it(`D17 認証が通り、初期設定が済んだ状態から、${name}と、「初期設定」以外の4つは${notSetUp ? '「初期設定が済んでいない」のダイアログ。モジュールを評価しない' : '「初期設定が済んでいない」のダイアログを出さない'}`, () => {
      for (const fn of fourOps) {
        vi.unstubAllGlobals();
        const gas = installGas();
        setUpWith(gas);
        gas.resetRecords();
        apply(gas);
        expect(() => run(fn), fn).not.toThrow();
        if (notSetUp) {
          expect(gas.alerts, fn).toEqual([LOADER_TEXTS.menuNotSetUp]);
          expect(gas.hook.evals, fn).toBe(0);
        } else {
          expect(gas.alerts, fn).not.toContain(LOADER_TEXTS.menuNotSetUp);
        }
      }
    });
  }

  it('D17 menuPublish_ は menu(ctx, "publish")、menuExport_ は menu(ctx, "export") を呼ぶ。ctx.spreadsheet は getActive() のもの', () => {
    const gas = installGas();
    setUpWith(gas);
    run('menuPublish_');
    run('menuExport_');
    const calls = gas.moduleCalls('menu');
    expect(calls.map((c) => c.args[1])).toEqual(['publish', 'export']);
    expect((calls[0]!.args[0] as any).spreadsheet.via).toBe('getActive');
    expect(gas.alerts).toEqual([]);
  });

  it('D17 menu がない、menu が例外のときは「操作を完了できなかった」のダイアログ（例外を投げない）', () => {
    for (const code of [
      moduleSource({ doGet: '() => undefined' }),
      moduleSource({ menu: '() => { throw new Error("secret@example.com"); }' }),
      THROWING_CODE,
      rawModuleSource('null'),
    ]) {
      vi.unstubAllGlobals();
      const gas = installGas();
      setUpWith(gas, code);
      expect(() => run('menuPublish_')).not.toThrow();
      expect(() => run('menuExport_')).not.toThrow();
      expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed, LOADER_TEXTS.menuFailed]);
      expect(gas.alerts.join('')).not.toContain('@');
    }
  });

  it('D17 menuUpdate_、menuRollback_ は T4-7 の前なので、menuSetup_ は setup 欄がないモジュールなので、「操作を完了できなかった」（例外を投げない）', () => {
    for (const fn of ['menuUpdate_', 'menuRollback_', 'menuSetup_'] as const) {
      vi.unstubAllGlobals();
      const gas = installGas();
      setUpWith(gas);
      expect(() => run(fn), fn).not.toThrow();
      expect(gas.alerts, fn).toEqual([LOADER_TEXTS.menuFailed]);
    }
  });

  it('F9 menuSetup_ は、稼働バンドルの指定がなく、最新のリリースを取得できないとき、「操作を完了できなかった」だけを出す', () => {
    const gas = installGas();
    expect(() => run('menuSetup_')).not.toThrow();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
  });

  it('F9 menuSetup_ は、稼働バンドルの指定があっても、モジュールに setup 欄がなければ「操作を完了できなかった」だけを出す', () => {
    const gas = installGas();
    setUpWith(gas);
    expect(() => run('menuSetup_')).not.toThrow();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
  });
});

describe('S8 シナリオ: 時間主導トリガーの入口関数は triggerUid が違うと止まる', () => {
  const ready = (triggerIds = ['trigger-1']) => {
    const gas = installGas({ triggerIds });
    setUpWith(gas);
    gas.resetRecords();
    return gas;
  };
  const errorSpy = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

  const stops: [string, unknown][] = [
    ['triggerUid が一覧にない', { triggerUid: 'unknown' }],
    ['e がない', undefined],
    ['e が null', null],
    ['e が文字列', 'trigger-1'],
    ['triggerUid が数', { triggerUid: 1 }],
    ['triggerUid がない', {}],
  ];
  for (const [name, e] of stops) {
    it(`S8 ${name}ときは、モジュールの timer を呼ばない。console.error に入口の名前と理由の種類だけが出て、@ を含まない。例外を投げない`, () => {
      const gas = ready();
      const spy = errorSpy();
      expect(() => loader.onTimer_(e)).not.toThrow();
      expect(gas.moduleCalls('timer')).toHaveLength(0);
      expect(gas.hook.evals).toBe(0);
      expect(spy).toHaveBeenCalled();
      const logged = spy.mock.calls.flat().join(' ');
      expect(logged).toContain('onTimer_');
      expect(logged).not.toContain('@');
    });
  }

  for (const [name, config] of AUTH_FAILURES) {
    it(`S8 triggerUid が一致していても、${name}なら timer を呼ばない`, () => {
      const gas = ready();
      Object.assign(gas.config, config);
      const spy = errorSpy();
      expect(() => loader.onTimer_({ triggerUid: 'trigger-1' })).not.toThrow();
      expect(gas.moduleCalls('timer')).toHaveLength(0);
      expect(gas.sheetTouches).toEqual([]);
      expect(spy.mock.calls.flat().join(' ')).not.toContain('@');
    });
  }

  it('S8 一致して認証が通れば timer(ctx, e) が呼ばれ、ctx.spreadsheet は getActive() のもの', () => {
    const gas = ready(['other', 'trigger-1']);
    const e = { triggerUid: 'trigger-1' };
    loader.onTimer_(e);
    const [call] = gas.moduleCalls('timer');
    expect(call).toBeDefined();
    expect((call!.args[0] as any).spreadsheet.via).toBe('getActive');
    expect(call!.args[1]).toBe(e);
  });

  it('F8 getActive() が null のときは、timer を呼ばず、ログを出し、例外を投げない', () => {
    const gas = ready();
    gas.config.hasActive = false;
    const spy = errorSpy();
    expect(() => loader.onTimer_({ triggerUid: 'trigger-1' })).not.toThrow();
    expect(gas.moduleCalls('timer')).toHaveLength(0);
    expect(gas.hook.evals).toBe(0);
    expect(spy).toHaveBeenCalled();
    expect(spy.mock.calls.flat().join(' ')).not.toContain('@');
  });

  it('S8 稼働バンドルの指定がないときは、timer を呼ばずにログだけを書く', () => {
    const gas = installGas({ triggerIds: ['trigger-1'] });
    const spy = errorSpy();
    expect(() => loader.onTimer_({ triggerUid: 'trigger-1' })).not.toThrow();
    expect(gas.hook.evals).toBe(0);
    expect(spy).toHaveBeenCalled();
  });

  it('S8 timer が例外、timer がないときも、ログだけで例外を投げない。ログに例外の message を入れない', () => {
    for (const code of [
      moduleSource({ timer: '() => { throw new Error("secret@example.com"); }' }),
      moduleSource({ doGet: '() => undefined' }),
      THROWING_CODE,
    ]) {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      const gas = installGas({ triggerIds: ['trigger-1'] });
      setUpWith(gas, code);
      const spy = errorSpy();
      expect(() => loader.onTimer_({ triggerUid: 'trigger-1' })).not.toThrow();
      expect(spy).toHaveBeenCalled();
      expect(spy.mock.calls.flat().join(' ')).not.toContain('@');
    }
  });
});
