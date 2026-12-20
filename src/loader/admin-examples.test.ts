// docs/to-be/spec/admin-api.md §6.5「入口の拒否」の表の各行と、§6.4 の最後の2行を、入口 adminCall、adminUpload を通して1つずつ確かめる。E1〜E26。
// 同じ内容の細かい分かれ道は admin.test.ts（S4〜S7、D13〜D15）にある。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THROWING_CODE, installGas, moduleSource } from '../../test/fakes/gas';
import { FULL_MODULE, V, adminJson, parse, setUpWith } from '../../test/fakes/loader-helpers';
import * as loader from './main';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const call = (json: unknown) => parse(loader.adminCall(json));
const upload = (form: unknown) => parse(loader.adminUpload(form));
const EDITOR = { activeEmail: 'editor@example.com', effectiveEmail: 'editor@example.com' };
const ready = (code: string = FULL_MODULE, options = {}) => {
  const gas = installGas(options);
  setUpWith(gas, code);
  return gas;
};

describe('admin-api.md §6.5 入口の拒否', () => {
  it('E1 所有アカウントでない人が getHome の呼び出しの JSON を送ると NOT_OWNER。detail にメールアドレスを含めない', () => {
    ready(FULL_MODULE, EDITOR);
    const raw = loader.adminCall(adminJson('getHome'));
    expect(parse(raw)).toMatchObject({ ok: false, code: 'NOT_OWNER' });
    expect(raw as string).not.toContain('@');
  });

  it('E2 所有アカウントでない人が、知らない操作の名前を送っても NOT_OWNER（認証が先）', () => {
    ready(FULL_MODULE, EDITOR);
    expect(call(adminJson('deleteEverything'))).toMatchObject({ code: 'NOT_OWNER' });
  });

  it('E3 ログインしていない人（active が空）が、初期設定の前のスクリプトに getHome を送ると NOT_OWNER（初期設定が済んでいるかを知らせない）', () => {
    installGas({ activeEmail: '', savedId: false });
    expect(call(adminJson('getHome'))).toMatchObject({ code: 'NOT_OWNER' });
  });

  it('E4 所有アカウントが、保存した ID がないスクリプトに getSystemVersion を送ると NOT_SET_UP', () => {
    const gas = installGas();
    setUpWith(gas);
    gas.deleteProperty('OUCA_L_SPREADSHEET_ID');
    expect(call(adminJson('getSystemVersion', {}, null))).toMatchObject({ code: 'NOT_SET_UP' });
  });

  it('E5 所有アカウントが、稼働バンドルの指定がないスクリプトに getHome を送ると NOT_SET_UP', () => {
    installGas();
    expect(call(adminJson('getHome'))).toMatchObject({ code: 'NOT_SET_UP' });
  });

  it('E6 引数が文字列でない（オブジェクトを直接渡す）と BAD_REQUEST', () => {
    ready();
    expect(call({ op: 'getHome', systemVersion: V, args: {} })).toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('E7 引数が { （JSON として読めない）と BAD_REQUEST', () => {
    ready();
    expect(call('{')).toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('E8 op が toString（継承した鍵）は UNKNOWN_OP', () => {
    ready();
    expect(call(adminJson('toString'))).toMatchObject({ code: 'UNKNOWN_OP' });
  });

  it('E9 op が length は UNKNOWN_OP（配列の鍵が通らない）', () => {
    ready();
    expect(call(adminJson('length'))).toMatchObject({ code: 'UNKNOWN_OP' });
  });

  it('E10 op が 0 は UNKNOWN_OP', () => {
    ready();
    expect(call(adminJson('0'))).toMatchObject({ code: 'UNKNOWN_OP' });
  });

  it('E11 op が __proto__ は UNKNOWN_OP', () => {
    ready();
    expect(call(adminJson('__proto__'))).toMatchObject({ code: 'UNKNOWN_OP' });
  });

  it('E12 op が数、または null は BAD_REQUEST', () => {
    ready();
    expect(call(JSON.stringify({ op: 1, systemVersion: V, args: {} }))).toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(call(JSON.stringify({ op: null, systemVersion: V, args: {} }))).toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('E13 op が deleteEverything は UNKNOWN_OP', () => {
    ready();
    expect(call(adminJson('deleteEverything'))).toMatchObject({ code: 'UNKNOWN_OP' });
  });

  it('E14 op が deleteEverything で、systemVersion がないと BAD_REQUEST（モジュールの操作の形を先に見る）', () => {
    ready();
    expect(call(adminJson('deleteEverything', {}, null))).toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('E15 op が deleteEverything で、systemVersion が古いと OUTDATED（画面のバージョンの確認を、一覧と照らす前に行う）', () => {
    ready();
    expect(call(adminJson('deleteEverything', {}, '0.0.1'))).toMatchObject({ code: 'OUTDATED' });
  });

  it('E16 MODULE_OPS にあるが、モジュールの adminOps にない操作は UNKNOWN_OP', () => {
    ready();
    expect(call(adminJson('saveProduct'))).toMatchObject({ code: 'UNKNOWN_OP' });
  });

  it('E17 モジュールの操作で systemVersion がないと BAD_REQUEST', () => {
    ready();
    expect(call(adminJson('getHome', {}, null))).toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('E18 ローダーの処理の呼び出しに、余分な欄 systemVersion があっても、無視して実行する', () => {
    ready();
    expect(
      call(JSON.stringify({ op: 'getSystemVersion', systemVersion: '0.0.1', args: {} })),
    ).toMatchObject({
      ok: true,
    });
  });

  it('E19 ローダーの処理の args がない、またはオブジェクトでないと BAD_REQUEST', () => {
    ready();
    expect(call(JSON.stringify({ op: 'getSystemVersion' }))).toMatchObject({ code: 'BAD_REQUEST' });
    expect(call(JSON.stringify({ op: 'getSystemVersion', args: 'x' }))).toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(call(JSON.stringify({ op: 'getSystemVersion', args: [] }))).toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('E20 モジュールの操作の args に、余分な欄があっても、無視して実行する', () => {
    ready();
    expect(call(adminJson('getHome', { surprise: 1 }))).toMatchObject({ ok: true });
  });

  it('E21 ローダーの処理が例外を出す、またはモジュールを読み込めないときは FAILED。例外を投げない', () => {
    ready(THROWING_CODE);
    // ローダーの処理の中の例外（ロックの中の flush が例外）。T4-7（#32）の後は、処理の中身ができたので、この形で再現する
    vi.spyOn(SpreadsheetApp, 'flush').mockImplementation(() => {
      throw new Error('boom');
    });
    expect(() => loader.adminCall(adminJson('rollbackSystem', {}, null))).not.toThrow();
    expect(call(adminJson('rollbackSystem', {}, null))).toMatchObject({ code: 'FAILED' });
    expect(call(adminJson('getHome'))).toMatchObject({ code: 'FAILED' });
  });

  it('E22 モジュールの読み込みが例外になるときに、getSystemVersion を呼ぶと動く（モジュールを読み込まない）', () => {
    const gas = ready(THROWING_CODE);
    gas.resetRecords();
    expect(call(adminJson('getSystemVersion', {}, null))).toMatchObject({ ok: true });
    expect(gas.hook.evals).toBe(0);
  });

  it('E23 adminUpload で、op が空の文字列（今は操作がない）は UNKNOWN_OP', () => {
    ready();
    expect(upload({ op: '', systemVersion: V })).toMatchObject({ code: 'UNKNOWN_OP' });
  });

  it('E24 adminUpload で、form に systemVersion がないと BAD_REQUEST', () => {
    ready();
    expect(upload({ op: 'uploadPhoto' })).toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('admin-api.md §6.4 システムの更新と戻し（画面のバージョンの確認）', () => {
  it('E25 getSystemVersion を、画面のシステムのバージョンが 1.2.0、サーバーが 1.3.0 で呼ぶと通る（ローダーの処理は確認しない）', () => {
    const gas = installGas();
    setUpWith(gas, moduleSource({}), '1.3.0');
    const result = call(
      JSON.stringify({ op: 'getSystemVersion', systemVersion: '1.2.0', args: {} }),
    );
    expect(result).toMatchObject({ ok: true, data: { systemVersion: '1.3.0' } });
  });

  it('E26 getHome を、画面のシステムのバージョンが 1.2.0、サーバーが 1.3.0 で呼ぶと OUTDATED', () => {
    const gas = installGas();
    setUpWith(gas, FULL_MODULE, '1.3.0');
    expect(call(adminJson('getHome', {}, '1.2.0'))).toMatchObject({ ok: false, code: 'OUTDATED' });
  });
});
