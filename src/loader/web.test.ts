// Web アプリの経路の入口: doGet、doPost、予備の経路 getCatalog と placeOrder（docs/to-be/spec/loader.md §7.1〜§7.3）。D10、D11、D12。
// 「doGet は、引数がないときにリンクだけのページを返す」（設計書 §3.3）は T4-3（#28）の範囲なので、ここでは確かめない。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THROWING_CODE,
  installGas,
  moduleSource,
  postEvent,
  rawModuleSource,
} from '../../test/fakes/gas';
import {
  FULL_MODULE,
  SETUP_STATES,
  V,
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

type Page = {
  getContent(): string;
  getTitle(): string;
  xFrameModes: string[];
};
const doGet = (e?: unknown) => loader.doGet(e) as Page;
const post = (body: unknown) => parseOutput(loader.doPost(postEvent(body)));

describe('D10 doGet', () => {
  for (const { name, apply, notSetUp } of SETUP_STATES) {
    it(`D10 初期設定が済んだ状態から、${name}と、${notSetUp ? '「初期設定が済んでいない」固定の文のページを返し、シートに触れない' : '「初期設定が済んでいない」にならず、モジュールの doGet に渡る'}`, () => {
      const gas = installGas();
      setUpWith(gas);
      gas.resetRecords();
      apply(gas);
      const page = doGet({});
      if (notSetUp) {
        expect(page.getContent()).toContain(LOADER_TEXTS.pageNotSetUp);
        expect(page.getTitle()).toBe('OUCA');
        expect(page.xFrameModes.at(-1)).toBe(gas.globals.HtmlService.XFrameOptionsMode.DEFAULT);
        expect(gas.sheetTouches).toEqual([]);
        expect(gas.hook.evals).toBe(0);
      } else {
        expect(page.getContent()).not.toContain(LOADER_TEXTS.pageNotSetUp);
        expect(page.getContent()).toContain('<p>module</p>');
      }
    });
  }

  it('D10 稼働バンドルの指定が読めない保存場所を指すときは、「システムを読み込めない」固定の文のページ。モジュールの doGet に渡さない', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const gas = installGas();
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    const page = doGet({});
    expect(page.getContent()).toContain(LOADER_TEXTS.pageCodeUnreadable);
    expect(page.getContent()).not.toContain(LOADER_TEXTS.pageUnavailable);
    expect(gas.hook.evals).toBe(0);
  });

  const failures: [string, string][] = [
    [
      'モジュールの doGet が例外',
      moduleSource({ doGet: '() => { throw new Error("secret@example.com"); }' }),
    ],
    ['HtmlOutput でない値（オブジェクト）を返す', moduleSource({ doGet: '() => ({})' })],
    ['HtmlOutput でない値（文字列）を返す', moduleSource({ doGet: '() => "<p>x</p>"' })],
    ['undefined を返す', moduleSource({ doGet: '() => undefined' })],
    ['doGet がない', moduleSource({ api: '() => 1' })],
    ['モジュールの評価が例外', THROWING_CODE],
    ['評価の結果がオブジェクトでない', rawModuleSource('1')],
  ];
  for (const [name, code] of failures) {
    it(`D10 ${name}ときは、「ページを表示できない」固定の文のページ（DEFAULT、題名 OUCA）。@ を含まない`, () => {
      const gas = installGas();
      setUpWith(gas, code);
      const page = doGet({});
      expect(page.getContent()).toContain(LOADER_TEXTS.pageUnavailable);
      expect(page.getContent()).not.toContain('@');
      expect(page.getTitle()).toBe('OUCA');
      expect(page.xFrameModes.at(-1)).toBe('DEFAULT');
    });
  }

  it('D10 正常なときは、モジュールの HtmlOutput を返し、最後に setXFrameOptionsMode(DEFAULT) が呼ばれている', () => {
    const gas = installGas();
    setUpWith(gas);
    const page = doGet({});
    expect(page.getContent()).toBe('<p>module</p>');
    expect(page.xFrameModes.at(-1)).toBe('DEFAULT');
  });

  it('D10 モジュールが ALLOWALL を設定しても、DEFAULT に戻る', () => {
    const gas = installGas();
    setUpWith(
      gas,
      moduleSource({
        doGet:
          '() => HtmlService.createHtmlOutput("x").setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)',
      }),
    );
    const page = doGet({});
    expect(page.xFrameModes).toContain('ALLOWALL');
    expect(page.xFrameModes.at(-1)).toBe('DEFAULT');
  });

  it('D10 モジュールの doGet に (ctx, e) が渡り、ctx.spreadsheet は openById のもの', () => {
    const gas = installGas();
    setUpWith(gas);
    const e = { parameter: { page: 'x' } };
    doGet(e);
    const [call] = gas.moduleCalls('doGet');
    expect(call!.args[1]).toBe(e);
    expect((call!.args[0] as any).spreadsheet.via).toBe('openById');
    expect(gas.openedIds).toEqual([gas.spreadsheetId]);
  });

  it('D10 e がなくても動く（例外を投げない）', () => {
    const gas = installGas();
    setUpWith(gas);
    expect(() => loader.doGet()).not.toThrow();
    expect(doGet().xFrameModes.at(-1)).toBe('DEFAULT');
  });

  it('D10 getProperties が例外のときは、「ページを表示できない」固定の文のページ（DEFAULT、題名 OUCA）', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.config.getPropertiesThrows = true;
    const page = doGet({});
    expect(page.getContent()).toContain(LOADER_TEXTS.pageUnavailable);
    expect(page.getTitle()).toBe('OUCA');
    expect(page.xFrameModes.at(-1)).toBe('DEFAULT');
  });
});

describe('D11 doPost', () => {
  const ready = (code: string = FULL_MODULE) => {
    const gas = installGas();
    setUpWith(gas, code);
    gas.resetRecords();
    return gas;
  };

  for (const op of ['getCatalog', 'placeOrder']) {
    it(`D11(a) ${op} の本文の全体（op 以外の欄を含む）が api(ctx, body) に渡り、応答は { ok: true, systemVersion, data } の JSON`, () => {
      const gas = ready();
      const body = {
        op,
        order: { requestId: 'r1', systemVersion: V, lines: [{ n: 1 }] },
        extra: [1, 2],
      };
      const output = loader.doPost(postEvent(body)) as any;
      expect(output.getMimeType()).toBe(gas.globals.ContentService.MimeType.JSON);
      expect(JSON.parse(output.getContent())).toEqual({
        ok: true,
        systemVersion: V,
        data: { got: body },
      });
      const [call] = gas.moduleCalls('api');
      expect(call!.args[1]).toEqual(body);
      expect((call!.args[0] as any).spreadsheet.via).toBe('openById');
    });
  }

  const badBodies: [string, unknown][] = [
    ['JSON として読めない本文', '{'],
    ['配列の本文', '[]'],
    ['null の本文', 'null'],
    ['op がない', '{"x":1}'],
    ['op が数', '{"op":1}'],
    ['op が null', '{"op":null}'],
    ['文字列の本文', '"getCatalog"'],
  ];
  for (const [name, body] of badBodies) {
    it(`D11(b) ${name}は BAD_REQUEST（モジュールを評価しない）`, () => {
      const gas = ready(THROWING_CODE);
      const result = post(body);
      expect(result).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
      expect(typeof result.systemVersion).toBe('string');
      expect(gas.hook.evals).toBe(0);
    });
  }

  it('D11(b) e.postData がない、e がないときも BAD_REQUEST（例外を投げない）', () => {
    ready();
    expect(parseOutput(loader.doPost({}))).toMatchObject({ code: 'BAD_REQUEST' });
    expect(parseOutput(loader.doPost(undefined))).toMatchObject({ code: 'BAD_REQUEST' });
    expect(parseOutput(loader.doPost({ postData: { contents: 5 } }))).toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(parseOutput(loader.doPost({ postData: {} }))).toMatchObject({ code: 'BAD_REQUEST' });
  });

  for (const op of [
    'getHome',
    'saveProduct',
    'getSystemVersion',
    'toString',
    '__proto__',
    'length',
    '0',
    'constructor',
  ]) {
    it(`D11(c) op が ${op} のときは UNKNOWN_OP（モジュールを評価しない）`, () => {
      const gas = ready(THROWING_CODE);
      const result = post({ op });
      expect(result).toMatchObject({ ok: false, code: 'UNKNOWN_OP' });
      expect(gas.hook.evals).toBe(0);
    });
  }

  for (const { name, apply, notSetUp } of SETUP_STATES) {
    it(`D11(d) 初期設定が済んだ状態から、${name}と、${notSetUp ? 'NOT_SET_UP で systemVersion は null。シートに触れない' : 'NOT_SET_UP にならず、モジュールの api の結果を返す'}`, () => {
      const gas = installGas();
      setUpWith(gas);
      gas.resetRecords();
      apply(gas);
      const result = post({ op: 'getCatalog' });
      if (notSetUp) {
        expect(result).toEqual({
          ok: false,
          systemVersion: null,
          code: 'NOT_SET_UP',
          detail: expect.any(String),
        });
        expect(gas.sheetTouches).toEqual([]);
        expect(gas.hook.evals).toBe(0);
      } else {
        expect(result).toMatchObject({ ok: true, systemVersion: V });
      }
    });
  }

  const failing: [string, string][] = [
    ['モジュールの評価が例外', THROWING_CODE],
    ['api が例外', moduleSource({ api: '() => { throw new Error("secret@example.com"); }' })],
    ['api が undefined を返す', moduleSource({ api: '() => undefined' })],
    [
      'api が循環するオブジェクトを返す（JSON の文字列にできない）',
      moduleSource({ api: '() => { const o = {}; o.self = o; return o; }' }),
    ],
    ['api が関数を返す（JSON の文字列にできない）', moduleSource({ api: '() => () => 1' })],
    ['api がない', moduleSource({ doGet: '() => 1' })],
    ['評価の結果がオブジェクトでない', rawModuleSource('7')],
  ];
  for (const [name, code] of failing) {
    it(`D11(e) ${name}ときは FAILED で、systemVersion は稼働中のバンドルの版。detail に例外の文が入らない`, () => {
      ready(code);
      const result = post({ op: 'getCatalog' });
      expect(result).toMatchObject({ ok: false, systemVersion: V, code: 'FAILED' });
      expect(JSON.stringify(result)).not.toContain('secret');
      expect(JSON.stringify(result)).not.toContain('@');
    });
  }

  it('D11(e) 稼働中のバンドルの見出しが読めないときは、systemVersion が null の FAILED（detail は failed: bundle CodeUnreadable）', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installGas().setPointer({ slot: 'A', id: 'id-a', prev: null });
    expect(post({ op: 'getCatalog' })).toEqual({
      ok: false,
      systemVersion: null,
      code: 'FAILED',
      detail: 'failed: bundle CodeUnreadable',
    });
  });

  it('D11(f) どの拒否にも systemVersion がある（NOT_SET_UP を除き文字列）', () => {
    ready();
    const rejected = [post('{'), post({ op: 1 }), post({ op: 'getHome' })];
    for (const r of rejected) {
      expect(r.ok).toBe(false);
      expect(typeof r.systemVersion).toBe('string');
    }
    vi.unstubAllGlobals();
    installGas();
    const notSetUp = post({ op: 'getCatalog' });
    expect(notSetUp.ok).toBe(false);
    expect('systemVersion' in notSetUp).toBe(true);
    expect(notSetUp.systemVersion).toBeNull();
  });

  it('D11(g) detail に例外の文（secret@example.com）が入らない', () => {
    ready(moduleSource({ api: '() => { throw new Error("secret@example.com"); }' }));
    const raw = (loader.doPost(postEvent({ op: 'getCatalog' })) as any).getContent() as string;
    expect(raw).not.toContain('secret@example.com');
    expect(raw).not.toContain('@');
  });

  it('D11(h) どの失敗でも例外を投げず、JSON の出力を返す', () => {
    const gas = ready(THROWING_CODE);
    const inputs: unknown[] = [
      undefined,
      null,
      {},
      postEvent('{'),
      postEvent({ op: 'getCatalog' }),
      { postData: null },
    ];
    for (const input of inputs) {
      let out: any;
      expect(() => (out = loader.doPost(input))).not.toThrow();
      expect(() => JSON.parse(out.getContent())).not.toThrow();
      expect(out.getMimeType()).toBe(gas.globals.ContentService.MimeType.JSON);
    }
  });
});

describe('D12 予備の経路 getCatalog と placeOrder', () => {
  const ready = () => {
    const gas = installGas();
    setUpWith(gas);
    gas.resetRecords();
    return gas;
  };

  it('D12 getCatalog()（引数なし）は {"op":"getCatalog"} とみなし、doPost と同じ応答の JSON の文字列を返す', () => {
    ready();
    const viaPost = post({ op: 'getCatalog' });
    const result = loader.getCatalog();
    expect(typeof result).toBe('string');
    expect(parse(result)).toEqual(viaPost);
    expect(parse(loader.getCatalog(undefined))).toEqual(viaPost);
  });

  it('D12 getCatalog(本文)、placeOrder(本文) は doPost と同じ応答の JSON の文字列を返し、本文の全体が api に渡る', () => {
    const gas = ready();
    const catalogBody = { op: 'getCatalog', future: { a: 1 } };
    const orderBody = { op: 'placeOrder', order: { requestId: 'r1', systemVersion: V } };
    expect(parse(loader.getCatalog(JSON.stringify(catalogBody)))).toEqual({
      ok: true,
      systemVersion: V,
      data: { got: catalogBody },
    });
    expect(parse(loader.placeOrder(JSON.stringify(orderBody)))).toEqual({
      ok: true,
      systemVersion: V,
      data: { got: orderBody },
    });
    expect(gas.moduleCalls('api').map((c) => c.args[1])).toEqual([catalogBody, orderBody]);
  });

  it('D12 引数が文字列でない（オブジェクト、数、null）ときは BAD_REQUEST', () => {
    ready();
    for (const arg of [{ op: 'placeOrder' }, 5, null]) {
      expect(parse(loader.placeOrder(arg)), String(arg)).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
      expect(parse(loader.getCatalog(arg)), String(arg)).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
  });

  it('D12 placeOrder() は（getCatalog と違い）引数がなければ BAD_REQUEST', () => {
    ready();
    expect(parse(loader.placeOrder())).toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('D12 本文の op が入口の名前と違うときは BAD_REQUEST（placeOrder に getCatalog の本文、getCatalog に placeOrder の本文）', () => {
    const gas = ready();
    expect(parse(loader.placeOrder('{"op":"getCatalog"}'))).toMatchObject({ code: 'BAD_REQUEST' });
    expect(parse(loader.getCatalog('{"op":"placeOrder"}'))).toMatchObject({ code: 'BAD_REQUEST' });
    expect(gas.moduleCalls('api')).toHaveLength(0);
  });

  it('D12 JSON として読めない本文と、入口と違う op（管理画面の操作の名前を含む）は BAD_REQUEST', () => {
    ready();
    expect(parse(loader.getCatalog('{'))).toMatchObject({ code: 'BAD_REQUEST' });
    expect(parse(loader.getCatalog('{"op":"getHome"}'))).toMatchObject({ code: 'BAD_REQUEST' });
  });

  for (const { name, apply, notSetUp } of SETUP_STATES) {
    it(`D12 初期設定が済んだ状態から、${name}と、${notSetUp ? 'getCatalog と placeOrder は NOT_SET_UP（systemVersion は null）。例外を投げず、シートに触れない' : 'getCatalog と placeOrder は NOT_SET_UP にならない'}`, () => {
      const gas = installGas();
      setUpWith(gas);
      gas.resetRecords();
      apply(gas);
      const results = [parse(loader.getCatalog()), parse(loader.placeOrder('{"op":"placeOrder"}'))];
      for (const result of results) {
        if (notSetUp) {
          expect(result).toMatchObject({ ok: false, code: 'NOT_SET_UP', systemVersion: null });
        } else {
          expect(result).toMatchObject({ ok: true, systemVersion: V });
        }
      }
      if (notSetUp) {
        expect(gas.sheetTouches).toEqual([]);
        expect(gas.hook.evals).toBe(0);
      }
    });
  }
});
