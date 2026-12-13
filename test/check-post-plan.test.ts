// check:post の補助の純粋関数のテスト（docs/to-be/spec/loader.md §7.2、§10.3 の V4、V7）。
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  formatLine,
  judgeLoaderSize,
  judgeScene,
  makePostBodies,
  parsePostArgs,
  summarizeTimes,
  // @ts-expect-error .mjs には型がない
} from '../scripts/check-post-plan.mjs';

const ID = 'AKfycbxTESTDUMMYID123456789';
const URL_OK = `https://script.google.com/macros/s/${ID}/exec`;

describe('parsePostArgs', () => {
  it('URL だけなら回数は既定の 10', () => {
    expect(parsePostArgs([URL_OK])).toEqual({ url: URL_OK, count: 10 });
  });
  it('回数を読む', () => {
    expect(parsePostArgs([URL_OK, '3']).count).toBe(3);
  });
  for (const bad of [
    `http://script.google.com/macros/s/${ID}/exec`,
    `https://example.com/macros/s/${ID}/exec`,
    `https://script.google.com/macros/s/${ID}/dev`,
    `https://script.google.com/macros/s/${ID}/exec?x=1`,
    `https://script.google.com/a/macros/example.com/s/${ID}/exec`,
    'abc',
    '',
  ]) {
    it(`URL ${JSON.stringify(bad)} は URL に触れた理由を含む例外`, () => {
      expect(() => parsePostArgs([bad])).toThrow(/URL/);
    });
  }
  it('URL がなければ例外', () => {
    expect(() => parsePostArgs([])).toThrow(/URL/);
  });
  for (const bad of ['0', '-1', '1.5', 'abc', '', '1e2']) {
    it(`回数 ${JSON.stringify(bad)} は回数に触れた理由を含む例外`, () => {
      expect(() => parsePostArgs([URL_OK, bad])).toThrow(/回数/);
    });
  }
});

describe('makePostBodies', () => {
  let bodies: { label: string; body: string }[] = [];
  beforeAll(() => {
    bodies = makePostBodies(4);
  });
  it('getCatalog を回数だけ、続けて JSON でない本文と一覧にない操作を1回ずつ', () => {
    expect(bodies.map((b) => b.label)).toEqual([
      'getCatalog',
      'getCatalog',
      'getCatalog',
      'getCatalog',
      'notJson',
      'unknownOp',
    ]);
  });
  it('本文は文字列で、getCatalog と一覧にない操作は JSON、もう1つは JSON でない', () => {
    for (const b of bodies) expect(typeof b.body).toBe('string');
    expect(JSON.parse(bodies[0]!.body)).toEqual({ op: 'getCatalog' });
    expect(JSON.parse(bodies[5]!.body).op).toBe('getHome');
    expect(() => JSON.parse(bodies[4]!.body)).toThrow();
  });
});

const rej = (code: string, systemVersion: string | null, detail = 'x') => ({
  ok: false,
  systemVersion,
  code,
  detail,
});
const setupEntries = (r = rej('NOT_SET_UP', null)) => [
  { label: 'getCatalog', response: r },
  { label: 'notJson', response: r },
  { label: 'unknownOp', response: r },
];
// _コード が読めない形（loader.md §7.2: 稼働中のバンドルを本文の検証より先に決めるので、3つとも同じ失敗になる）
const UNREADABLE = 'failed: bundle CodeUnreadable';
const unreadableEntries = (r = rej('FAILED', null, UNREADABLE)) => [
  { label: 'getCatalog', response: r },
  { label: 'notJson', response: r },
  { label: 'unknownOp', response: r },
];

describe('judgeScene 初期設定の前', () => {
  it('3種類すべてが NOT_SET_UP（systemVersion は null）なら合格', () => {
    expect(judgeScene('before-setup', setupEntries()).pass).toBe(true);
  });
  it('NOT_SET_UP 以外の code は不合格', () => {
    const e = setupEntries();
    e[1] = { label: 'notJson', response: rej('BAD_REQUEST', null) };
    const r = judgeScene('before-setup', e);
    expect(r.pass).toBe(false);
    expect(r.problems.length).toBeGreaterThan(0);
  });
  it('NOT_SET_UP で systemVersion が文字列なら不合格', () => {
    expect(judgeScene('before-setup', setupEntries(rej('NOT_SET_UP', '1.0.0'))).pass).toBe(false);
  });
});

describe('judgeScene _コード が読めない', () => {
  it('3種類すべてが systemVersion が null の FAILED（detail は failed: bundle CodeUnreadable）なら合格', () => {
    expect(judgeScene('code-unreadable', unreadableEntries()).pass).toBe(true);
  });
  it('systemVersion が文字列なら不合格', () => {
    const r = judgeScene('code-unreadable', unreadableEntries(rej('FAILED', '1.0.0', UNREADABLE)));
    expect(r.pass).toBe(false);
    expect(r.problems.length).toBeGreaterThan(0);
  });
  it('detail が違えば不合格', () => {
    expect(
      judgeScene(
        'code-unreadable',
        unreadableEntries(rej('FAILED', null, 'failed: module.eval Error')),
      ).pass,
    ).toBe(false);
    expect(
      judgeScene('code-unreadable', unreadableEntries(rej('FAILED', null, 'failed'))).pass,
    ).toBe(false);
  });
  it('FAILED のほかの code（操作の検証が先に動いた形）は不合格', () => {
    const e = unreadableEntries();
    e[1] = { label: 'notJson', response: rej('BAD_REQUEST', null, UNREADABLE) };
    expect(judgeScene('code-unreadable', e).pass).toBe(false);
    e[1] = { label: 'notJson', response: rej('FAILED', null, UNREADABLE) };
    e[2] = { label: 'unknownOp', response: rej('UNKNOWN_OP', null, UNREADABLE) };
    expect(judgeScene('code-unreadable', e).pass).toBe(false);
  });
  it('NOT_SET_UP が返れば不合格', () => {
    expect(judgeScene('code-unreadable', setupEntries()).pass).toBe(false);
  });
  it('一覧にない場面（initial-code）は理由を含む例外', () => {
    expect(() => judgeScene('initial-code', unreadableEntries())).toThrow(/scene/);
  });
});

describe('judgeScene §7.2 の応答の形', () => {
  const bad: [string, unknown][] = [
    ['ok が true', { ok: true, systemVersion: null, code: 'FAILED', detail: UNREADABLE }],
    ['code が4つにない', rej('OTHER', null, UNREADABLE)],
    ['detail が文字列でない', { ok: false, systemVersion: null, code: 'FAILED', detail: 1 }],
    ['オブジェクトでない', 'text'],
    ['null', null],
    ['配列', []],
  ];
  for (const [name, response] of bad) {
    it(`${name}なら不合格`, () => {
      const e = unreadableEntries();
      e[0] = { label: 'getCatalog', response } as never;
      expect(judgeScene('code-unreadable', e).pass).toBe(false);
    });
  }
  it('応答が足りなければ不合格', () => {
    expect(judgeScene('code-unreadable', unreadableEntries().slice(0, 2)).pass).toBe(false);
  });
});

describe('summarizeTimes', () => {
  it('奇数個は真ん中', () => {
    expect(summarizeTimes([30, 10, 20])).toEqual({ median: 20, max: 30 });
  });
  it('偶数個は真ん中の2つの平均', () => {
    expect(summarizeTimes([40, 10, 20, 30])).toEqual({ median: 25, max: 40 });
  });
  it('1個', () => {
    expect(summarizeTimes([7])).toEqual({ median: 7, max: 7 });
  });
  it('元の配列を並べ替えない', () => {
    const t = [3, 1, 2];
    summarizeTimes(t);
    expect(t).toEqual([3, 1, 2]);
  });
  it('空なら例外', () => {
    expect(() => summarizeTimes([])).toThrow();
  });
});

describe('formatLine', () => {
  const entries = [
    {
      label: 'getCatalog',
      response: { ...rej('FAILED', '1.0.0', 'module failed'), data: { secret: 'SECRET-BODY' } },
    },
    { label: 'notJson', response: rej('BAD_REQUEST', '1.0.0', 'bad request') },
    { label: 'unknownOp', response: rej('UNKNOWN_OP', '1.0.0', 'unknown op') },
  ];
  const input = {
    url: URL_OK,
    scene: 'code-unreadable',
    times: [100, 200, 300],
    entries,
    result: { pass: true, problems: [] },
  };
  let line = '';
  beforeAll(() => {
    line = formatLine(input);
  });

  it('1行で、URL の ID を出さない', () => {
    expect(line).not.toContain('\n');
    expect(line).not.toContain(ID);
  });
  it('中央値と最大、code、systemVersion を含む', () => {
    for (const s of ['200', '300', 'FAILED', 'BAD_REQUEST', 'UNKNOWN_OP', '1.0.0']) {
      expect(line).toContain(s);
    }
  });
  it('detail 以外の本文を出さない', () => {
    expect(line).not.toContain('SECRET-BODY');
  });
  it('detail にメールアドレスや ID が混ざっても出さない', () => {
    const e = [
      { label: 'getCatalog', response: rej('FAILED', '1.0.0', `user a@example.com ${ID}`) },
    ];
    const l: string = formatLine({ ...input, entries: e, result: { pass: false, problems: [] } });
    expect(l).not.toContain('a@example.com');
    expect(l).not.toContain(ID);
    expect(l).not.toContain('\n');
  });
  it('detail に改行があっても1行', () => {
    const e = [{ label: 'getCatalog', response: rej('FAILED', '1.0.0', 'a\nb') }];
    expect(formatLine({ ...input, entries: e })).not.toContain('\n');
  });
});

describe('judgeLoaderSize（loader.md §10.3 の V4）', () => {
  // 3000KB を付けたもの（pad3000MedianMs）と付けないもの（base1MedianMs、base2MedianMs）の差を、ローダーの大きさ（loaderKb）に比例させる
  const input = (o: object = {}) => ({
    base1MedianMs: 300,
    base2MedianMs: 320,
    pad3000MedianMs: 600,
    loaderKb: 1500,
    v3CacheMaxMs: 50,
    ...o,
  });
  it('ファイルの大きさの分は、3000 の中央値から付けないもの2回の小さいほうを引いた差を、ローダーの大きさ ÷ 3000 倍したもの。足す時間はそれと V3 のキャッシュから読む最大の和', () => {
    // (600 - 300) × 1500 ÷ 3000 = 150、足す 50
    expect(judgeLoaderSize(input()).addedMs).toBe(200);
  });
  it('ローダーの大きさが 3000KB なら、差をそのまま足す', () => {
    expect(judgeLoaderSize(input({ loaderKb: 3000 })).addedMs).toBe(350);
  });
  it('ローダーの大きさが 0KB なら、V3 のキャッシュから読む最大だけ', () => {
    expect(judgeLoaderSize(input({ loaderKb: 0 })).addedMs).toBe(50);
  });
  it('付けないものの2回目のほうが小さければ、2回目を引く', () => {
    // (600 - 280) × 1500 ÷ 3000 = 160、足す 50
    expect(judgeLoaderSize(input({ base1MedianMs: 350, base2MedianMs: 280 })).addedMs).toBe(210);
  });
  it('250 ms ちょうどは「keep」、超えれば「over」', () => {
    const r = judgeLoaderSize(input({ v3CacheMaxMs: 100 }));
    expect(r.addedMs).toBe(250);
    expect(r.verdict).toBe('keep');
    expect(judgeLoaderSize(input({ v3CacheMaxMs: 101 })).verdict).toBe('over');
  });
  it('差が負なら 0 として足す', () => {
    const r = judgeLoaderSize(
      input({ base1MedianMs: 700, base2MedianMs: 800, pad3000MedianMs: 600, v3CacheMaxMs: 30 }),
    );
    expect(r.addedMs).toBe(30);
    expect(r.verdict).toBe('keep');
    expect(
      judgeLoaderSize(
        input({ base1MedianMs: 700, base2MedianMs: 800, pad3000MedianMs: 600, v3CacheMaxMs: 251 }),
      ).verdict,
    ).toBe('over');
  });
  it('ローダーの大きさが 3000KB で差が大きければ、差と V3 の和で over', () => {
    // (1600 - 400) × 3000 ÷ 3000 = 1200、足す 125
    expect(
      judgeLoaderSize({
        base1MedianMs: 400,
        base2MedianMs: 430,
        pad3000MedianMs: 1600,
        loaderKb: 3000,
        v3CacheMaxMs: 125,
      }),
    ).toEqual({ addedMs: 1325, verdict: 'over' });
  });
  const keys = ['base1MedianMs', 'base2MedianMs', 'pad3000MedianMs', 'loaderKb', 'v3CacheMaxMs'];
  for (const key of keys) {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, '10', null, undefined]) {
      it(`${key} が ${String(bad)} なら、${key} に触れた理由を含む例外`, () => {
        expect(() => judgeLoaderSize(input({ [key]: bad }))).toThrow(new RegExp(key));
      });
    }
    it(`${key} が負の数なら、${key} に触れた理由を含む例外`, () => {
      expect(() => judgeLoaderSize(input({ [key]: -1 }))).toThrow(new RegExp(key));
    });
    it(`${key} が 0 なら受け付ける`, () => {
      expect(() => judgeLoaderSize(input({ [key]: 0 }))).not.toThrow();
    });
  }
});

describe('check:post の --judge-size（コマンドの入口）', () => {
  const run = (value: string) =>
    spawnSync(process.execPath, ['scripts/check-post.mjs', `--judge-size=${value}`], {
      cwd: resolve(import.meta.dirname, '..'),
      encoding: 'utf8',
    });
  it('5つの値は、付けないもの1回目、2回目、3000 のもの、ローダーの大きさ（KB）、V3 の最大の順', () => {
    // (600 - 300) × 1500 ÷ 3000 = 150、足す 50 = 200
    const r = run('300,320,600,1500,50');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('addedMs=200');
    expect(r.stdout).toContain('verdict=keep');
  });
  it('超えれば over を出す', () => {
    const r = run('300,320,1600,3000,50');
    expect(r.stdout).toContain('verdict=over');
  });
  it('負の数を含むと受け付けず、判定を出さずに終わる', () => {
    for (const value of [
      '-1,100,100,1500,10',
      '300,-300,400,1500,10',
      '300,300,-400,1500,10',
      '300,300,400,-1500,10',
      '300,300,300,1500,-5',
    ]) {
      const r = run(value);
      expect(r.status, value).not.toBe(0);
      expect(r.stdout, value).not.toContain('verdict=');
      expect(r.stderr, value).not.toBe('');
    }
  });
  it('値の数が5つでないと（前の4つの形を含む）受け付けず、判定を出さずに終わる', () => {
    for (const value of ['300,320,400,50', '300,320,600,1500', '300,320,600,1500,50,1', '']) {
      const r = run(value);
      expect(r.status, value).not.toBe(0);
      expect(r.stdout, value).not.toContain('verdict=');
      expect(r.stderr, value).not.toBe('');
    }
  });
});
