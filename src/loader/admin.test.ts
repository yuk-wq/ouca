// adminCall と adminUpload（docs/to-be/spec/loader.md §7.4、§7.5）。S4〜S7、D13〜D15。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  THROWING_CODE,
  installGas,
  makeBundle,
  moduleSource,
  rawModuleSource,
  type Gas,
} from '../../test/fakes/gas';
import {
  AUTH_FAILURES,
  FULL_MODULE,
  SETUP_STATES,
  V,
  adminJson,
  parse,
  setUpWith,
} from '../../test/fakes/loader-helpers';
import * as loader from './main';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const form = (op: string, systemVersion: string = V) => ({ op, systemVersion });
const adminCall = (json: unknown) => parse(loader.adminCall(json));
const adminUpload = (f: unknown) => parse(loader.adminUpload(f));
const noTouch = (gas: Gas) => {
  expect(gas.sheetTouches).toEqual([]);
  expect(gas.propertyWrites).toEqual([]);
  expect(gas.hook.evals).toBe(0);
};

describe('S4 シナリオ: 所有アカウント認証が通らないとき、シートに触れずに止まる', () => {
  for (const [name, config] of AUTH_FAILURES) {
    it(`S4 adminCall: ${name}は NOT_OWNER。シートに触れず、プロパティを書かず、モジュールを評価しない`, () => {
      const gas = installGas();
      setUpWith(gas, THROWING_CODE);
      gas.resetRecords();
      Object.assign(gas.config, config);
      const result = adminCall(adminJson('getHome'));
      expect(result).toMatchObject({ ok: false, code: 'NOT_OWNER' });
      noTouch(gas);
    });

    it(`S4 adminUpload: ${name}は NOT_OWNER。シートに触れず、プロパティを書かず、モジュールを評価しない`, () => {
      const gas = installGas();
      setUpWith(gas, THROWING_CODE);
      gas.resetRecords();
      Object.assign(gas.config, config);
      const result = adminUpload(form('uploadPhoto'));
      expect(result).toMatchObject({ ok: false, code: 'NOT_OWNER' });
      noTouch(gas);
    });
  }

  it('S4 NOT_OWNER の応答に、メールアドレス（@）を含まない', () => {
    const gas = installGas();
    setUpWith(gas);
    for (const [, config] of AUTH_FAILURES) {
      Object.assign(
        gas.config,
        {
          activeEmail: 'owner@example.com',
          effectiveEmail: 'owner@example.com',
          owner: 'owner@example.com',
        },
        config,
      );
      expect(loader.adminCall(adminJson('getHome'))).not.toContain('@');
      expect(loader.adminUpload(form('uploadPhoto'))).not.toContain('@');
    }
  });
});

describe('S5 シナリオ: adminCall が引数と操作の名前を検証する', () => {
  const ready = () => {
    const gas = installGas();
    setUpWith(gas);
    gas.resetRecords();
    return gas;
  };

  const badArgs: [string, unknown][] = [
    ['オブジェクト', { op: 'getHome', systemVersion: V, args: {} }],
    ['数', 5],
    // 文字列にすると正しい JSON になる値（JSON.parse は引数を文字列にしてから読むので、文字列かの確認がないと通ってしまう）
    [
      '正しい JSON の文字列を1つだけ入れた配列',
      [JSON.stringify({ op: 'getHome', systemVersion: V, args: {} })],
    ],
    [
      '正しい JSON を返す toString を持つオブジェクト',
      { toString: () => JSON.stringify({ op: 'getHome', systemVersion: V, args: {} }) },
    ],
    ['undefined', undefined],
    ['null', null],
    ['JSON として読めない {', '{'],
    ['配列の JSON', '[]'],
    ['null の JSON', 'null'],
    ['数の JSON', '5'],
    ['op が数', JSON.stringify({ op: 1, systemVersion: V, args: {} })],
    ['op が null', JSON.stringify({ op: null, systemVersion: V, args: {} })],
    ['op がない', JSON.stringify({ systemVersion: V, args: {} })],
  ];
  for (const [name, arg] of badArgs) {
    it(`S5 引数が ${name} のときは BAD_REQUEST（メールアドレスを含まない）`, () => {
      const gas = ready();
      const raw = loader.adminCall(arg);
      expect(parse(raw)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
      expect(raw as string).not.toContain('@');
      expect(gas.hook.evals).toBe(0);
    });
  }

  for (const op of [
    'toString',
    'length',
    '0',
    '__proto__',
    'constructor',
    'hasOwnProperty',
    'deleteEverything',
  ]) {
    it(`S5 op が ${op} のときは UNKNOWN_OP（systemVersion が一致していても）`, () => {
      ready();
      const raw = loader.adminCall(adminJson(op));
      expect(parse(raw)).toMatchObject({ ok: false, code: 'UNKNOWN_OP' });
      expect(raw as string).not.toContain('@');
    });
  }
});

describe('S6 シナリオ: ローダーの処理はモジュールを読み込む前に振り分ける', () => {
  it('S6 モジュールの評価が例外になる Code でも、getSystemVersion は { ok: true } を返す', () => {
    const gas = installGas();
    setUpWith(gas, THROWING_CODE);
    gas.resetRecords();
    expect(adminCall(adminJson('getSystemVersion', {}, null))).toMatchObject({ ok: true });
    expect(gas.hook.evals).toBe(0);
  });

  // T4-7（#32）で中身ができた。取得先に何も置いていないテストなので、取得で止まった結果が返る（FAILED でなく ok: true）
  const stillToDo: [string, unknown][] = [
    ['checkSystemUpdate', {}],
    ['applySystemUpdate', { expectedVersion: '1.0.1' }],
    ['rollbackSystem', {}],
  ];
  for (const [op, args] of stillToDo) {
    it(`S6 ${op} は、モジュールを評価せず、評価の例外の種類を応答に出さない`, () => {
      const gas = installGas();
      setUpWith(gas, THROWING_CODE);
      gas.resetRecords();
      const result = adminCall(adminJson(op, args, null));
      expect(result.ok).toBe(true);
      expect(JSON.stringify(result)).not.toContain('TypeError');
      expect(JSON.stringify(result)).not.toContain('@');
      expect(gas.hook.evals).toBe(0);
    });
  }

  for (const op of [
    'getSystemVersion',
    'checkSystemUpdate',
    'applySystemUpdate',
    'rollbackSystem',
  ]) {
    it(`S6 所有アカウント認証が通らなければ、${op} も NOT_OWNER（振り分けの前に認証する）`, () => {
      const gas = installGas();
      setUpWith(gas, THROWING_CODE);
      Object.assign(gas.config, {
        activeEmail: 'editor@example.com',
        effectiveEmail: 'editor@example.com',
      });
      expect(adminCall(adminJson(op, {}, null))).toMatchObject({ code: 'NOT_OWNER' });
    });
  }
});

describe('S7 シナリオ: 画面のバージョンの確認はモジュールの操作だけに行う', () => {
  it('S7 systemVersion が古いとき、ローダーの4つの処理は OUTDATED にならない', () => {
    const gas = installGas();
    setUpWith(gas);
    for (const [op, args] of [
      ['getSystemVersion', {}],
      ['checkSystemUpdate', {}],
      ['applySystemUpdate', { expectedVersion: '1.0.1' }],
      ['rollbackSystem', {}],
    ] as const) {
      const result = adminCall(JSON.stringify({ op, systemVersion: '0.0.1', args }));
      expect(result.code, op).not.toBe('OUTDATED');
    }
    expect(
      adminCall(JSON.stringify({ op: 'getSystemVersion', systemVersion: '0.0.1', args: {} })),
    ).toMatchObject({ ok: true });
  });

  it('S7 systemVersion が古いとき、モジュールの操作（getHome）は OUTDATED', () => {
    const gas = installGas();
    setUpWith(gas);
    expect(adminCall(adminJson('getHome', {}, '0.0.1'))).toMatchObject({
      ok: false,
      code: 'OUTDATED',
    });
  });
});

describe('D13 adminCall の順序', () => {
  it('D13(a) active が空なら、保存した ID がなくても NOT_OWNER。openById を呼ばない', () => {
    const gas = installGas({ savedId: false, activeEmail: '' });
    expect(adminCall(adminJson('getHome'))).toMatchObject({ code: 'NOT_OWNER' });
    expect(gas.openedIds).toEqual([]);
  });

  it('D13(a) active と effective が違うときも、openById を呼ばずに NOT_OWNER', () => {
    const gas = installGas({ effectiveEmail: 'other@example.com' });
    expect(adminCall(adminJson('getHome'))).toMatchObject({ code: 'NOT_OWNER' });
    expect(gas.openedIds).toEqual([]);
  });

  for (const { name, apply, notSetUp } of SETUP_STATES) {
    it(`D13(b)(d) D15 初期設定が済んだ状態から、${name}と、${notSetUp ? 'adminCall、adminUpload とも NOT_SET_UP。シートに触れず、モジュールを評価しない' : 'adminCall、adminUpload とも NOT_SET_UP にならない'}`, () => {
      const gas = installGas();
      setUpWith(gas);
      gas.resetRecords();
      apply(gas);
      const results = [
        adminCall(adminJson('getHome')),
        adminCall(adminJson('getSystemVersion', {}, null)),
        adminUpload(form('uploadPhoto')),
      ];
      for (const result of results) {
        if (notSetUp) expect(result).toMatchObject({ ok: false, code: 'NOT_SET_UP' });
        else expect(result).not.toMatchObject({ code: 'NOT_SET_UP' });
      }
      if (notSetUp) {
        expect(gas.sheetTouches).toEqual([]);
        expect(gas.hook.evals).toBe(0);
      } else {
        expect(results[0]).toMatchObject({ ok: true });
        expect(results[2]).toMatchObject({ ok: true });
      }
    });
  }

  it('D13(c) 開けたが所有アカウントと違えば NOT_OWNER（NOT_SET_UP より認証が先）', () => {
    const gas = installGas({
      activeEmail: 'editor@example.com',
      effectiveEmail: 'editor@example.com',
    });
    expect(adminCall(adminJson('getHome'))).toMatchObject({ code: 'NOT_OWNER' });
    // 稼働バンドルの指定がなくても NOT_SET_UP を返さない
    expect(gas.sheetTouches).toEqual([]);
  });

  describe('D13(e) モジュールの操作の形', () => {
    const cases: [string, unknown][] = [
      ['systemVersion がない', JSON.stringify({ op: 'getHome', args: {} })],
      ['systemVersion が数', JSON.stringify({ op: 'getHome', systemVersion: 1, args: {} })],
      ['args がない', JSON.stringify({ op: 'getHome', systemVersion: V })],
      ['args が配列', JSON.stringify({ op: 'getHome', systemVersion: V, args: [] })],
      ['args が null', JSON.stringify({ op: 'getHome', systemVersion: V, args: null })],
    ];
    for (const [name, json] of cases) {
      it(`D13(e) ${name}は BAD_REQUEST`, () => {
        const gas = installGas();
        setUpWith(gas);
        gas.resetRecords();
        expect(adminCall(json)).toMatchObject({ code: 'BAD_REQUEST' });
        expect(gas.hook.evals).toBe(0);
      });
    }
  });

  it('D13(f) systemVersion が古く、Code の評価が例外になるとき、OUTDATED（評価の前に比べる）', () => {
    const gas = installGas();
    setUpWith(gas, THROWING_CODE);
    gas.resetRecords();
    expect(adminCall(adminJson('getHome', {}, '0.9.0'))).toMatchObject({ code: 'OUTDATED' });
    expect(gas.hook.evals).toBe(0);
  });

  it('D13(f) systemVersion が合っていて Code の評価が例外なら FAILED', () => {
    const gas = installGas();
    setUpWith(gas, THROWING_CODE);
    const result = adminCall(adminJson('getHome'));
    expect(result).toMatchObject({ code: 'FAILED' });
    expect(JSON.stringify(result)).not.toContain('@');
  });

  it('D13(g) adminOps にない MODULE_OPS の操作は UNKNOWN_OP', () => {
    const gas = installGas();
    setUpWith(gas);
    expect(adminCall(adminJson('listProducts'))).toMatchObject({ code: 'UNKNOWN_OP' });
    expect(gas.moduleCalls('admin')).toHaveLength(0);
  });

  it('D13(h) adminOps にある操作は admin(ctx, request) を呼び、request は呼び出しの JSON を読んだオブジェクト。返り値がそのまま返る', () => {
    const gas = installGas();
    setUpWith(gas);
    const args = { a: 1, nested: { b: [1, 2] } };
    const raw = loader.adminCall(adminJson('getHome', args));
    const [call] = gas.moduleCalls('admin');
    expect(call!.args[1]).toEqual({ op: 'getHome', systemVersion: V, args });
    expect(parse(raw)).toEqual({
      ok: true,
      data: { echoed: { op: 'getHome', systemVersion: V, args } },
    });
  });

  it('D13(h) admin の拒否の返り値もそのまま JSON の文字列で返る', () => {
    const gas = installGas();
    const rejection = { ok: false, code: 'INVALID', detail: 'validation errors', errors: [] };
    setUpWith(
      gas,
      moduleSource({ adminOps: '["getHome"]', admin: `() => (${JSON.stringify(rejection)})` }),
    );
    expect(adminCall(adminJson('getHome'))).toEqual(rejection);
  });

  it('D13(h) モジュールの操作では、args の余分な欄をそのまま渡す（無視して実行する）', () => {
    const gas = installGas();
    setUpWith(gas);
    expect(adminCall(adminJson('getHome', { extra: true }))).toMatchObject({ ok: true });
  });

  describe('D13(i) モジュールの失敗は FAILED', () => {
    const bads: [string, string][] = [
      [
        'admin が例外',
        moduleSource({
          adminOps: '["getHome"]',
          admin: '() => { throw new Error("secret@example.com"); }',
        }),
      ],
      [
        'admin が循環するオブジェクトを返す（JSON の文字列にできない）',
        moduleSource({
          adminOps: '["getHome"]',
          admin: '() => { const o = { ok: true }; o.self = o; return o; }',
        }),
      ],
      [
        'admin が undefined を返す',
        moduleSource({ adminOps: '["getHome"]', admin: '() => undefined' }),
      ],
      ['admin が文字列を返す', moduleSource({ adminOps: '["getHome"]', admin: '() => "ok"' })],
      [
        'ok が真偽の値でない',
        moduleSource({ adminOps: '["getHome"]', admin: '() => ({ ok: "yes" })' }),
      ],
      ['admin がない', moduleSource({ adminOps: '["getHome"]' })],
      [
        'adminOps が配列でない',
        moduleSource({ adminOps: '"getHome"', admin: '() => ({ ok: true, data: 1 })' }),
      ],
      ['adminOps がない', moduleSource({ admin: '() => ({ ok: true, data: 1 })' })],
      ['評価の結果がオブジェクトでない', rawModuleSource('5')],
      ['評価の結果が null', rawModuleSource('null')],
    ];
    for (const [name, code] of bads) {
      it(`D13(i) ${name}`, () => {
        const gas = installGas();
        setUpWith(gas, code);
        const raw = loader.adminCall(adminJson('getHome'));
        expect(parse(raw)).toMatchObject({ ok: false, code: 'FAILED' });
        expect(raw as string).not.toContain('@');
      });
    }
  });

  describe('D13(j) ローダーの処理の args', () => {
    for (const [name, json] of [
      ['args がない', JSON.stringify({ op: 'getSystemVersion' })],
      ['args が配列', JSON.stringify({ op: 'getSystemVersion', args: [] })],
      ['args が null', JSON.stringify({ op: 'getSystemVersion', args: null })],
    ] as const) {
      it(`D13(j) ${name}は BAD_REQUEST`, () => {
        const gas = installGas();
        setUpWith(gas);
        expect(adminCall(json)).toMatchObject({ code: 'BAD_REQUEST' });
      });
    }

    it('D13(j) 余分な欄 systemVersion は無視する（古い値でも実行する）', () => {
      const gas = installGas();
      setUpWith(gas);
      expect(
        adminCall(JSON.stringify({ op: 'getSystemVersion', systemVersion: 5, args: {} })),
      ).toMatchObject({ ok: true });
    });
  });
});

describe('F6 手順の順序の境目（adminCall）', () => {
  it('F6 active が空で、引数が 5 なら NOT_OWNER（引数の形より認証が先）', () => {
    const gas = installGas({ activeEmail: '' });
    setUpWith(gas);
    expect(adminCall(5)).toMatchObject({ code: 'NOT_OWNER' });
  });

  it('F6 稼働バンドルの指定がなく、引数が { なら NOT_SET_UP（引数の形より初期設定が先）', () => {
    installGas();
    expect(adminCall('{')).toMatchObject({ code: 'NOT_SET_UP' });
  });

  it('F6 args が null で systemVersion が古ければ BAD_REQUEST（OUTDATED ではない）', () => {
    const gas = installGas();
    setUpWith(gas);
    expect(
      adminCall(JSON.stringify({ op: 'getHome', systemVersion: '0.0.1', args: null })),
    ).toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('F6 手順の順序の境目（adminUpload）', () => {
  it('F6 稼働バンドルの指定がなく、form が不正なら NOT_SET_UP', () => {
    installGas();
    expect(adminUpload(5)).toMatchObject({ code: 'NOT_SET_UP' });
    expect(adminUpload({ op: 1 })).toMatchObject({ code: 'NOT_SET_UP' });
  });

  const failing: [string, string][] = [
    [
      'uploadOps が配列でない',
      moduleSource({ uploadOps: '"uploadPhoto"', upload: '() => ({ ok: true, data: 1 })' }),
    ],
    ['uploadOps がない', moduleSource({ upload: '() => ({ ok: true, data: 1 })' })],
    ['upload がない', moduleSource({ uploadOps: '["uploadPhoto"]' })],
    [
      'upload の返り値がオブジェクトでない',
      moduleSource({ uploadOps: '["uploadPhoto"]', upload: '() => "ok"' }),
    ],
    [
      'upload の返り値の ok が真偽の値でない',
      moduleSource({ uploadOps: '["uploadPhoto"]', upload: '() => ({ ok: 1 })' }),
    ],
  ];
  for (const [name, code] of failing) {
    it(`F6 ${name}ときは FAILED`, () => {
      const gas = installGas();
      setUpWith(gas, code);
      expect(adminUpload(form('uploadPhoto'))).toMatchObject({ ok: false, code: 'FAILED' });
    });
  }
});

describe('D14 getSystemVersion の返り値', () => {
  const data = (json = adminJson('getSystemVersion', {}, null)) => {
    const r = adminCall(json);
    expect(r.ok).toBe(true);
    return r.data as Record<string, any>;
  };
  const bundleOf = (version: string) => makeBundle({ version, code: FULL_MODULE });

  it('D14 稼働中の保存場所の版と activeSlot を返す', () => {
    const gas = installGas();
    gas.putSlot('B', bundleOf('2.0.0'), 'id-b');
    gas.setPointer({ slot: 'B', id: 'id-b', prev: null });
    expect(data()).toMatchObject({ systemVersion: '2.0.0', activeSlot: 'B' });
  });

  // #61
  it('D14 data の欄は、仕様 §7.4 の6つ（systemVersion、activeSlot、canRollback、previousVersion、lastUpdatedAt、stoppedAt）とちょうど等しい', () => {
    const gas = installGas();
    gas.setUp(bundleOf('2.0.0'));
    const fields = [
      'activeSlot',
      'canRollback',
      'lastUpdatedAt',
      'previousVersion',
      'stoppedAt',
      'systemVersion',
    ];
    expect(Object.keys(data()).sort()).toEqual(fields);
    const broken = installGas();
    broken.setPointer({ slot: 'B', id: 'id-b', prev: null });
    expect(Object.keys(data()).sort()).toEqual(fields);
  });

  // #61
  it('D14 prev が null なら canRollback は偽、previousVersion は null', () => {
    const gas = installGas();
    gas.putSlot('A', bundleOf('2.0.0'), 'id-a');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: null });
    expect(data()).toMatchObject({ canRollback: false, previousVersion: null });
  });

  // #61
  it('D14 prev の保存場所の見出しが読めて id が同じなら canRollback は真、previousVersion は戻す先のバージョン', () => {
    const gas = installGas();
    gas.putSlot('A', bundleOf('2.0.0'), 'id-a');
    gas.putSlot('B', bundleOf('1.0.0'), 'id-b');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    expect(data()).toMatchObject({ canRollback: true, previousVersion: '1.0.0' });
  });

  // #61
  it('D14 prev の id が違えば canRollback は偽、previousVersion は null', () => {
    const gas = installGas();
    gas.putSlot('A', bundleOf('2.0.0'), 'id-a');
    gas.putSlot('B', bundleOf('1.0.0'), 'id-other');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    expect(data()).toMatchObject({ canRollback: false, previousVersion: null });
  });

  // #61
  it('D14 prev の保存場所が壊れていれば（見出しが読めない、空）canRollback は偽、previousVersion は null', () => {
    const gas = installGas();
    gas.putSlot('A', bundleOf('2.0.0'), 'id-a');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    expect(data()).toMatchObject({ canRollback: false, previousVersion: null });
    gas.setColumn('B', ['|{broken']);
    expect(data()).toMatchObject({ canRollback: false, previousVersion: null });
  });

  // #61
  it('D14 稼働中の保存場所が読めなくても、prev の見出しが読めれば previousVersion が返る', () => {
    const gas = installGas();
    gas.putSlot('B', bundleOf('1.0.0'), 'id-b');
    gas.setPointer({ slot: 'A', id: 'id-a', prev: { slot: 'B', id: 'id-b' } });
    expect(data()).toMatchObject({
      systemVersion: null,
      activeSlot: 'A',
      canRollback: true,
      previousVersion: '1.0.0',
    });
  });

  it('D14 保存場所が読めないとき（CodeUnreadable）は、ok が真で、systemVersion は null、activeSlot は指定の保存場所', () => {
    const gas = installGas();
    gas.setPointer({ slot: 'B', id: 'id-b', prev: null });
    expect(data()).toMatchObject({ systemVersion: null, activeSlot: 'B', canRollback: false });
  });

  it('D14 lastUpdatedAt は OUCA_L_LAST_UPDATED_AT の値。ないか、+09:00 の ISO 8601 の形でなければ null', () => {
    const gas = installGas();
    gas.setUp(bundleOf('2.0.0'));
    expect(data().lastUpdatedAt).toBeNull();
    gas.setProperty('OUCA_L_LAST_UPDATED_AT', '2026-12-11T10:00:00+09:00');
    expect(data().lastUpdatedAt).toBe('2026-12-11T10:00:00+09:00');
    for (const bad of [
      'yesterday',
      '2026-12-11T01:00:00Z',
      '2026-12-11',
      '',
      '2026-12-11T10:00:00.000+09:00',
    ]) {
      gas.setProperty('OUCA_L_LAST_UPDATED_AT', bad);
      expect(data().lastUpdatedAt, bad).toBeNull();
    }
  });

  it('D14 stoppedAt は OUCA_L_STOPPED_AT の値。ないか、空の文字列なら null', () => {
    const gas = installGas();
    gas.setUp(bundleOf('2.0.0'));
    expect(data().stoppedAt).toBeNull();
    gas.setProperty('OUCA_L_STOPPED_AT', '');
    expect(data().stoppedAt).toBeNull();
    gas.setProperty('OUCA_L_STOPPED_AT', 'verify');
    expect(data().stoppedAt).toBe('verify');
  });
});

describe('D15 adminUpload', () => {
  it('D15 form がない、オブジェクトでない（文字列、配列、null）は BAD_REQUEST', () => {
    const gas = installGas();
    setUpWith(gas);
    for (const f of [undefined, null, 'x', 5, []]) {
      expect(adminUpload(f), String(f)).toMatchObject({ code: 'BAD_REQUEST' });
    }
  });

  it('D15 op か systemVersion が文字列でないときは BAD_REQUEST', () => {
    const gas = installGas();
    setUpWith(gas);
    expect(adminUpload({ systemVersion: V })).toMatchObject({ code: 'BAD_REQUEST' });
    expect(adminUpload({ op: 'uploadPhoto' })).toMatchObject({ code: 'BAD_REQUEST' });
    expect(adminUpload({ op: 1, systemVersion: V })).toMatchObject({ code: 'BAD_REQUEST' });
    expect(adminUpload({ op: 'uploadPhoto', systemVersion: null })).toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('D15 op が空の文字列（systemVersion が一致）は UNKNOWN_OP', () => {
    const gas = installGas();
    setUpWith(gas);
    expect(adminUpload(form(''))).toMatchObject({ code: 'UNKNOWN_OP' });
  });

  it('D15 uploadOps にない名前（ローダーの処理の名前も）は UNKNOWN_OP', () => {
    const gas = installGas();
    setUpWith(gas);
    for (const op of ['toString', '__proto__', 'getSystemVersion', 'getHome']) {
      expect(adminUpload(form(op)), op).toMatchObject({ code: 'UNKNOWN_OP' });
    }
  });

  it('D15 uploadOps にある操作は upload(ctx, op, form) が呼ばれ、返り値が JSON の文字列で返る', () => {
    const gas = installGas();
    setUpWith(gas);
    const f = { ...form('uploadPhoto'), file: { fake: 'blob' } };
    expect(adminUpload(f)).toEqual({ ok: true, data: { op: 'uploadPhoto' } });
    const [call] = gas.moduleCalls('upload');
    expect(call!.args[1]).toBe('uploadPhoto');
    expect(call!.args[2]).toEqual(f);
  });

  it('D15 systemVersion が古ければ OUTDATED（評価の前）', () => {
    const gas = installGas();
    setUpWith(gas, THROWING_CODE);
    gas.resetRecords();
    expect(adminUpload(form('uploadPhoto', '0.0.1'))).toMatchObject({ code: 'OUTDATED' });
    expect(gas.hook.evals).toBe(0);
  });

  it('D15 認証は NOT_SET_UP より先（adminCall と同じ順）。保存した ID がなくても、active が空なら NOT_OWNER', () => {
    installGas({ savedId: false, activeEmail: '' });
    expect(adminUpload(form('uploadPhoto'))).toMatchObject({ code: 'NOT_OWNER' });
  });

  it('D15 upload が例外、評価が例外のときは FAILED（例外を投げない、@ を含まない）', () => {
    const gas = installGas();
    setUpWith(
      gas,
      moduleSource({
        uploadOps: '["uploadPhoto"]',
        upload: '() => { throw new Error("secret@example.com"); }',
      }),
    );
    const raw = loader.adminUpload(form('uploadPhoto'));
    expect(parse(raw)).toMatchObject({ code: 'FAILED' });
    expect(raw as string).not.toContain('@');
  });
});
