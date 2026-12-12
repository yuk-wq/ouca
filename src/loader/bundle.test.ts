// 稼働中のバンドルを決める、キャッシュ、スクリプトのプロパティの読み方、モジュールに渡す ctx、モジュールの形
// （docs/to-be/spec/loader.md §3.5、§3.6、§4、§5、§6）。D5〜D9。入口（src/loader/main.ts の export）を通して確かめる。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THROWING_CODE,
  installGas,
  makeBundle,
  moduleSource,
  postEvent,
  rawModuleSource,
  type Gas,
} from '../../test/fakes/gas';
import {
  FULL_MODULE,
  V,
  adminJson,
  parse,
  parseOutput,
  setUpWith,
} from '../../test/fakes/loader-helpers';
import { fileCacheKey, headerCacheKey } from './codec';
import * as loader from './main';
import { LOADER_TEXTS } from './texts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const systemVersion = () => parse(loader.adminCall(adminJson('getSystemVersion', {}, null)));
const post = (body: unknown = { op: 'getCatalog' }) => parseOutput(loader.doPost(postEvent(body)));
/** index ファイルの本文をそのまま返す api */
const READ_INDEX = moduleSource({ api: '(ctx) => ({ index: ctx.readFile("index") })' });

describe('D5 稼働中のバンドルを決める', () => {
  it('D5(a) 見出しが読めれば、その保存場所の版で動く（usingInitialCode は偽）', () => {
    const gas = installGas();
    gas.putSlot('A', makeBundle({ version: '1.2.3' }), 'id-a');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    expect(systemVersion().data).toMatchObject({ systemVersion: '1.2.3', usingInitialCode: false });
  });

  const initial: [string, (gas: Gas) => void][] = [
    ['_コード タブがない', (gas) => gas.setPointer({ slot: 'A', id: 'id-a', prev: null })],
    [
      '見出しが壊れている',
      (gas) => {
        gas.setColumn('A', ['|{broken']);
        gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
      },
    ],
    [
      '見出しが | で始まらない',
      (gas) => {
        gas.setColumn('A', ['not a header']);
        gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
      },
    ],
    [
      '見出しの id が指定と違う',
      (gas) => {
        gas.putSlot('A', makeBundle({ version: '1.2.3' }), 'id-other');
        gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
      },
    ],
    [
      '指す保存場所が空',
      (gas) => {
        gas.putSlot('A', makeBundle({ version: '1.2.3' }), 'id-a');
        gas.setPointer({ slot: 'B', id: 'id-b', prev: null });
      },
    ],
  ];
  for (const [name, arrange] of initial) {
    it(`D5(b) ${name}ときは初期のコードで動く（usingInitialCode は真、版は 0.0.0-initial）`, () => {
      const gas = installGas();
      arrange(gas);
      expect(systemVersion().data).toMatchObject({
        systemVersion: '0.0.0-initial',
        usingInitialCode: true,
      });
      expect(post()).toMatchObject({
        ok: true,
        systemVersion: '0.0.0-initial',
        data: { from: 'initial-code' },
      });
    });
  }

  it('D5(b) シートを読む処理が例外のときは、初期のコードに切り替えずに失敗にする（§5 の 4）', () => {
    const gas = installGas();
    gas.putSlot('A', makeBundle({ version: '1.2.3' }), 'id-a');
    gas.putSlot('B', makeBundle({ version: '1.0.0' }), 'id-b');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    gas.config.getSheetByNameThrows = true;
    expect(parse(loader.adminCall(adminJson('getSystemVersion', {}, null)))).toMatchObject({
      ok: false,
      code: 'FAILED',
    });
    expect(post()).toMatchObject({ ok: false, code: 'FAILED', systemVersion: null });
    expect(gas.hook.evals).toBe(0);
  });

  it('D5(c) 見出しは読めるが Code の断片が壊れている（| で始まらない）ときは FAILED。初期のコードに切り替えない', () => {
    const gas = installGas();
    setUpWith(gas, moduleSource({ api: '() => 1' }));
    const column = gas.readColumn('A');
    column[1] = (column[1] as string).slice(1);
    gas.setColumn('A', column);
    expect(post()).toMatchObject({ ok: false, systemVersion: V, code: 'FAILED' });
    expect(systemVersion().data).toMatchObject({ systemVersion: V, usingInitialCode: false });
  });

  it('D5(c) Code の断片の字数が見出しの length と違うときも FAILED（初期のコードに切り替えない）', () => {
    const gas = installGas();
    setUpWith(gas, moduleSource({ api: '() => 1' }));
    const column = gas.readColumn('A');
    column[1] = (column[1] as string) + 'x';
    gas.setColumn('A', column);
    expect(post()).toMatchObject({ ok: false, code: 'FAILED', systemVersion: V });
  });

  it('D5(c) adminCall の getHome も FAILED（OUTDATED の比較は読めた版で行う）', () => {
    const gas = installGas();
    setUpWith(gas, moduleSource({ api: '() => 1' }));
    const column = gas.readColumn('A');
    column[1] = 'broken';
    gas.setColumn('A', column);
    expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({ code: 'FAILED' });
    expect(parse(loader.adminCall(adminJson('getHome', {}, '0.0.1')))).toMatchObject({
      code: 'OUTDATED',
    });
  });
});

describe('D6 キャッシュ', () => {
  const index = 'あ😀<p>'.repeat(12000); // 7.2万字（UTF-16）。キャッシュの1つの値の上限 30,000 字を超える
  const ID = 'id-a';
  const arrange = () => {
    const gas = installGas();
    gas.setUp(makeBundle({ code: READ_INDEX, index }), { id: ID });
    gas.resetRecords();
    return gas;
  };
  const readIndex = () => (post().data as { index: string }).index;

  it('D6(a) 1回目はシートから読み、見出しと各ファイルを OUCA_L.<保存場所>.<id>... の鍵で、21,600 秒で置く。値はどれも 30,000 字以下', () => {
    const gas = arrange();
    expect(readIndex()).toBe(index);
    expect(gas.sheetTouches.length).toBeGreaterThan(0);
    const keys = gas.cachePuts.map((p) => p.key);
    expect(keys).toContain(headerCacheKey('A', ID));
    expect(keys).toContain(fileCacheKey('A', ID, 'index', 'n'));
    expect(keys).toContain(fileCacheKey('A', ID, 'index', 0));
    expect(keys).toContain(fileCacheKey('A', ID, 'index', 1));
    for (const put of gas.cachePuts) {
      expect(put.key.startsWith(`OUCA_L.A.${ID}.`), put.key).toBe(true);
      expect(put.seconds).toBe(21600);
      expect(put.value.length).toBeLessThanOrEqual(30000);
    }
  });

  it('D6(b) 2回目はシートに触れずにキャッシュから読む', () => {
    const gas = arrange();
    readIndex();
    gas.resetRecords();
    expect(readIndex()).toBe(index);
    expect(gas.sheetTouches).toEqual([]);
    expect(gas.cachePuts).toEqual([]);
  });

  it('D6(c) 断片の1つを消すと、シートから読み直して置き直す', () => {
    const gas = arrange();
    readIndex();
    const key = fileCacheKey('A', ID, 'index', 1);
    gas.cacheRemove(key);
    gas.resetRecords();
    expect(readIndex()).toBe(index);
    expect(gas.sheetTouches.length).toBeGreaterThan(0);
    expect(gas.cacheKeys()).toContain(key);
  });

  it('D6(c) 見出しを消したときも、シートから読み直して置き直す', () => {
    const gas = arrange();
    readIndex();
    gas.cacheRemove(headerCacheKey('A', ID));
    gas.resetRecords();
    expect(readIndex()).toBe(index);
    expect(gas.sheetTouches.length).toBeGreaterThan(0);
    expect(gas.cacheKeys()).toContain(headerCacheKey('A', ID));
  });

  it('D6(d) つないだ字数が見出しと違う値がキャッシュにあると、シートから読む（古い値を返さない）', () => {
    const gas = arrange();
    readIndex();
    gas.cacheSet(fileCacheKey('A', ID, 'index', 0), 'short');
    gas.resetRecords();
    expect(readIndex()).toBe(index);
    expect(gas.sheetTouches.length).toBeGreaterThan(0);
  });

  it('D6(e) put、putAll が例外でも処理は続く', () => {
    const gas = arrange();
    gas.config.cachePutThrows = true;
    gas.config.cachePutAllThrows = true;
    expect(readIndex()).toBe(index);
  });

  it('D6(f) 稼働バンドルの指定を別の id に変えると、前の id のキャッシュを読まない', () => {
    const gas = arrange();
    readIndex();
    const index2 = 'new-index'.repeat(100);
    gas.putSlot('A', makeBundle({ version: '2.0.0', code: READ_INDEX, index: index2 }), 'id-b');
    gas.setPointer({ slot: 'A', id: 'id-b', prev: null });
    expect(readIndex()).toBe(index2);
    expect(post().systemVersion).toBe('2.0.0');
  });

  it('D6(f) 保存場所を B に切り替えても、A のキャッシュを読まない', () => {
    const gas = arrange();
    readIndex();
    gas.putSlot('B', makeBundle({ version: '2.0.0', code: READ_INDEX, index: 'b-index' }), 'id-b');
    gas.setPointer({ slot: 'B', id: 'id-b', prev: { slot: 'A', id: ID } });
    expect(readIndex()).toBe('b-index');
  });
});

describe('D7 スクリプトのプロパティの読み方', () => {
  it('D7 1回の入口の呼び出しで getProperties は1回だけ（adminCall、doPost、doGet）', () => {
    const gas = installGas();
    setUpWith(gas);
    for (const run of [
      () => loader.adminCall(adminJson('getHome')),
      () => loader.adminCall(adminJson('getSystemVersion', {}, null)),
      () => loader.doPost(postEvent({ op: 'getCatalog' })),
      () => loader.doGet({}),
      () => loader.getCatalog(),
    ]) {
      gas.resetRecords();
      run();
      expect(gas.getPropertiesCalls).toBe(1);
    }
  });

  it('D7 adminCall の getSystemVersion は、getProperties を1回だけ呼び、getProperty を1回も呼ばない（lastUpdatedAt と stoppedAt も getProperties の結果から読む）', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.setProperty('OUCA_L_LAST_UPDATED_AT', '2026-01-01T00:00:00+09:00');
    gas.setProperty('OUCA_L_STOPPED_AT', '2026-01-02T00:00:00+09:00');
    gas.resetRecords();
    const result = JSON.parse(loader.adminCall(adminJson('getSystemVersion', {}, null))) as {
      data: Record<string, unknown>;
    };
    expect(result.data).toMatchObject({
      lastUpdatedAt: '2026-01-01T00:00:00+09:00',
      stoppedAt: '2026-01-02T00:00:00+09:00',
    });
    expect(gas.getPropertiesCalls).toBe(1);
    expect(gas.getPropertyCalls).toBe(0);
  });

  it('D7 getProperties が例外なら、adminCall は FAILED', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.config.getPropertiesThrows = true;
    expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({
      ok: false,
      code: 'FAILED',
    });
  });

  it('D7 getProperties が例外なら、doPost は FAILED で systemVersion が null', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.config.getPropertiesThrows = true;
    expect(post()).toMatchObject({ ok: false, code: 'FAILED', systemVersion: null });
  });
});

describe('ローダーの状態は、1回の入口の呼び出しの中だけにする（呼び出しをまたいで覚えを残さない）', () => {
  it('前の呼び出しで読んだプロパティ、見出し、本文、モジュールを、次の呼び出しで使い回さない', () => {
    const gas = installGas();
    gas.setUp(makeBundle({ version: '1.0.0', code: READ_INDEX, index: 'first' }), { id: 'id-1' });
    expect(post()).toMatchObject({ systemVersion: '1.0.0', data: { index: 'first' } });
    expect(gas.hook.evals).toBe(1);

    gas.putSlot('A', makeBundle({ version: '2.0.0', code: READ_INDEX, index: 'second' }), 'id-2');
    gas.setPointer({ slot: 'A', id: 'id-2', prev: null });
    expect(post()).toMatchObject({ systemVersion: '2.0.0', data: { index: 'second' } });
    expect(gas.hook.evals).toBe(2);

    // 指定を消すと、前の呼び出しで読めたことを覚えていない
    gas.setPointer(null);
    expect(post()).toMatchObject({ ok: false, code: 'NOT_SET_UP' });
    // 保存した ID を消しても同じ
    gas.setPointer({ slot: 'A', id: 'id-2', prev: null });
    expect(post().ok).toBe(true);
    gas.deleteProperty('OUCA_L_SPREADSHEET_ID');
    expect(post()).toMatchObject({ ok: false, code: 'NOT_SET_UP' });
  });
});

describe('S3 読める保存場所で動くときは、初期のコードの文字列を読まない', () => {
  it('S3 doPost と adminCall の getHome で、__OUCA_INITIAL_BUNDLE__ を JSON.parse に渡さない', () => {
    const gas = installGas();
    setUpWith(gas);
    const spy = vi.spyOn(JSON, 'parse');
    post();
    loader.adminCall(adminJson('getHome'));
    loader.adminCall(adminJson('getSystemVersion', {}, null));
    expect(spy).toHaveBeenCalled(); // 呼び出しの JSON などは読む（確認の前提）
    for (const call of spy.mock.calls) expect(call[0]).not.toBe(__OUCA_INITIAL_BUNDLE__);
  });

  it('S3 前提の確認: 読めない保存場所のときは、初期のコードの文字列を読む', () => {
    const gas = installGas();
    gas.setPointer({ slot: 'A', id: 'unreadable', prev: null });
    const spy = vi.spyOn(JSON, 'parse');
    post();
    expect(spy.mock.calls.some((c) => c[0] === __OUCA_INITIAL_BUNDLE__)).toBe(true);
  });
});

describe('D8 ctx', () => {
  const CODE = moduleSource({
    api: '() => 1',
    menu: '() => 1',
    timer: '() => 1',
    admin: '() => ({ ok: true, data: 1 })',
    adminOps: '["getHome"]',
  });

  it('D8 凍結されている。spreadsheet は Web アプリの経路（doPost、adminCall）では openById のもの。systemVersion、usingInitialCode が正しい', () => {
    const gas = installGas();
    setUpWith(gas, CODE);
    post();
    loader.adminCall(adminJson('getHome'));
    const ctxs = [...gas.moduleCalls('api'), ...gas.moduleCalls('admin')].map(
      (c) => c.args[0] as any,
    );
    expect(ctxs).toHaveLength(2);
    for (const ctx of ctxs) {
      expect(Object.isFrozen(ctx)).toBe(true);
      expect(ctx.spreadsheet.via).toBe('openById');
      expect(ctx.systemVersion).toBe(V);
      expect(ctx.usingInitialCode).toBe(false);
      expect(typeof ctx.readFile).toBe('function');
    }
  });

  it('D8 メニューと時間主導のトリガーでは、spreadsheet は getActive() のもの', () => {
    const gas = installGas({ triggerIds: ['t'] });
    setUpWith(gas, CODE);
    loader.menuPublish_();
    loader.onTimer_({ triggerUid: 't' });
    const calls = [...gas.moduleCalls('menu'), ...gas.moduleCalls('timer')];
    expect(calls).toHaveLength(2);
    for (const c of calls) expect((c.args[0] as any).spreadsheet.via).toBe('getActive');
  });

  it('D8 初期のコードで動くとき、usingInitialCode は真、systemVersion は 0.0.0-initial', () => {
    const gas = installGas();
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    expect(post().data).toMatchObject({ usingInitialCode: true, systemVersion: '0.0.0-initial' });
  });

  const readFileCode = moduleSource({
    api: `(ctx, body) => {
      try { return { value: ctx.readFile(body.name) }; } catch (e) { return { threw: true }; }
    }`,
  });
  const adminFile = { name: 'admin', type: 'HTML' as const, source: '<p>admin</p>' };

  it('D8 readFile("index") が中身を返し、files にない名前は null', () => {
    const gas = installGas();
    gas.setUp(makeBundle({ code: readFileCode, index: '<p>hello</p>' }));
    expect(post({ op: 'getCatalog', name: 'index' }).data).toEqual({ value: '<p>hello</p>' });
    expect(post({ op: 'getCatalog', name: 'nope' }).data).toEqual({ value: null });
    expect(post({ op: 'getCatalog', name: 'toString' }).data).toEqual({ value: null });
  });

  it('D8 断片が壊れたファイルの readFile は例外。ほかのファイルは読める（ファイルごとに読む）', () => {
    const gas = installGas();
    gas.setUp(makeBundle({ code: readFileCode, index: '<p>hello</p>', extraFiles: [adminFile] }));
    const column = gas.readColumn('A');
    column[column.length - 1] = 'broken'; // admin の断片
    gas.setColumn('A', column);
    expect(post({ op: 'getCatalog', name: 'admin' }).data).toEqual({ threw: true });
    expect(post({ op: 'getCatalog', name: 'index' }).data).toEqual({ value: '<p>hello</p>' });
  });

  it('D8 アプリの経路で、管理画面の HTML の断片が壊れていても動く（1つのファイルだけを読む）', () => {
    const gas = installGas();
    gas.setUp(makeBundle({ code: FULL_MODULE, extraFiles: [adminFile] }));
    const column = gas.readColumn('A');
    column[column.length - 1] = 'broken';
    gas.setColumn('A', column);
    expect(post()).toMatchObject({ ok: true });
    expect((loader.doGet({}) as any).getContent()).toBe('<p>module</p>');
  });
});

describe('D9 モジュールの形', () => {
  const only = (fields: Record<string, string>) => moduleSource(fields);

  it('D9 doGet が関数でない（欄がない）ときは「ページを表示できない」', () => {
    const gas = installGas();
    setUpWith(gas, only({ api: '() => 1' }));
    expect((loader.doGet({}) as any).getContent()).toContain(LOADER_TEXTS.pageUnavailable);
  });

  it('D9 api が関数でない（欄がない、関数でない値）ときは FAILED', () => {
    for (const code of [only({ doGet: '() => 1' }), rawModuleSource('{ api: 1 }')]) {
      vi.unstubAllGlobals();
      const gas = installGas();
      setUpWith(gas, code);
      expect(post()).toMatchObject({ ok: false, code: 'FAILED', systemVersion: V });
    }
  });

  it('D9 admin がない、adminOps がない、adminOps が配列でない（文字列、配列風のオブジェクト）、admin が関数でないときは adminCall が FAILED', () => {
    for (const code of [
      only({ adminOps: '["getHome"]' }),
      only({ admin: '() => ({ ok: true, data: 1 })' }),
      only({ adminOps: '"getHome"', admin: '() => ({ ok: true, data: 1 })' }),
      only({ adminOps: '{ "0": "getHome", length: 1 }', admin: '() => ({ ok: true, data: 1 })' }),
      rawModuleSource('{ adminOps: ["getHome"], admin: "x" }'),
    ]) {
      vi.unstubAllGlobals();
      const gas = installGas();
      setUpWith(gas, code);
      expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({ code: 'FAILED' });
    }
  });

  it('D9 menu がないときは「操作を完了できなかった」、timer がないときはログだけ', () => {
    const gas = installGas({ triggerIds: ['t'] });
    setUpWith(gas, only({ api: '() => 1' }));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    loader.menuPublish_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(() => loader.onTimer_({ triggerUid: 't' })).not.toThrow();
    expect(spy).toHaveBeenCalled();
  });

  it('D9 モジュールの評価が例外のときは、どの入口も失敗として扱い、例外を投げない', () => {
    const gas = installGas({ triggerIds: ['t'] });
    setUpWith(gas, THROWING_CODE);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((loader.doGet({}) as any).getContent()).toContain(LOADER_TEXTS.pageUnavailable);
    expect(post()).toMatchObject({ code: 'FAILED' });
    expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({ code: 'FAILED' });
    loader.menuExport_();
    expect(gas.alerts).toEqual([LOADER_TEXTS.menuFailed]);
    expect(() => loader.onTimer_({ triggerUid: 't' })).not.toThrow();
  });

  for (const expr of ['1', 'null', '"text"', 'undefined', '[]']) {
    it(`D9 評価の結果が ${expr} のとき（オブジェクトでない、関数の欄がない）も同じ`, () => {
      const gas = installGas();
      setUpWith(gas, rawModuleSource(expr));
      expect((loader.doGet({}) as any).getContent()).toContain(LOADER_TEXTS.pageUnavailable);
      expect(post()).toMatchObject({ code: 'FAILED' });
      expect(parse(loader.adminCall(adminJson('getHome')))).toMatchObject({ code: 'FAILED' });
    });
  }

  it('D9 モジュールを評価しても、評価の回数は入口の1回の呼び出しで1回（同じ呼び出しの中で使い回す）', () => {
    const gas = installGas();
    setUpWith(gas, only({ api: '() => 1' }));
    gas.resetRecords();
    post();
    expect(gas.hook.evals).toBe(1);
  });
});
