// DESIGN.md §5.3 GAS を呼ぶ部分（gas/T17Api.js）のテスト。テストダブルは test/fakes.ts。
import { describe, expect, it } from 'vitest';
import { createWorld, LOG, SPREADSHEET_ID } from './fakes';

/* eslint-disable @typescript-eslint/no-explicit-any */

const RID = (n: number) => `rid-${String(n).padStart(12, '0')}`;

function setup(prepared = true) {
  const w = createWorld();
  const g = w.load();
  if (prepared) g.t17Setup_();
  w.calls.length = 0;
  // doPost を呼び、応答の JSON と MIME を返す。例外はそのまま出す
  const post = (body: unknown, type = 'text/plain') => {
    const contents = typeof body === 'string' ? body : JSON.stringify(body);
    const before = w.outputs.length;
    g.doPost({ postData: { contents, type } });
    expect(w.outputs.length, '応答を1つ返す').toBe(before + 1);
    const out = w.outputs[w.outputs.length - 1];
    return { json: JSON.parse(out.getContent()), mime: out.mime };
  };
  // 時刻と送り元以外の8列
  const rows = () => w.logRows().map((r: string[]) => r.slice(1));
  return { w, g, post, rows };
}
const isLogWrite = (c: string) => c.startsWith(`appendRow:${LOG}`) || c.startsWith(`write:${LOG}!`);

const pageFact = (over: Record<string, unknown> = {}) => ({
  device: 'ios-safari',
  build: 'abc1234',
  rid: RID(1),
  op: 'ping',
  fact: 'call',
  value: 'ok',
  detail: '{"n":2}',
  ...over,
});

describe('doPost の応答', () => {
  it('応答は ContentService の JSON（MIME が JSON）', () => {
    const { post } = setup();
    const r = post({ op: 'version', rid: RID(1) });
    expect(r.mime).toBe('JSON');
    expect(r.json.ok).toBe(true);
  });
  it('version は version と serverMs を返す。version はスクリプトのプロパティ T17_VERSION、なければ v1', () => {
    const { w, post } = setup();
    const r = post({ op: 'version', rid: RID(1) }).json;
    expect(r.version).toBe('v1');
    expect(typeof r.serverMs).toBe('number');
    w.props.set('T17_VERSION', 'v2');
    expect(post({ op: 'version', rid: RID(2) }).json.version).toBe('v2');
  });
  it('ping と ping-json は、受けた text をそのまま echo に入れて返す', () => {
    const { post } = setup();
    const text = 'あ😀</script>\n ';
    for (const op of ['ping', 'ping-json']) {
      const r = post({ op, rid: RID(1), text }).json;
      expect(r.ok, op).toBe(true);
      expect(r.echo, op).toBe(text);
      expect(typeof r.serverMs).toBe('number');
    }
  });
  it('caught は例外を出して自分で捕まえ、{ok: false, error, serverMs} を返す', () => {
    const { post } = setup();
    const r = post({ op: 'caught', rid: RID(1) }).json;
    expect(r.ok).toBe(false);
    expect(typeof r.error).toBe('string');
    expect(r.error).not.toBe('');
    expect(typeof r.serverMs).toBe('number');
  });
  it('throw は例外を出す（捕まえない）', () => {
    const { g } = setup();
    expect(() =>
      g.doPost({
        postData: { contents: JSON.stringify({ op: 'throw', rid: RID(1) }), type: 'text/plain' },
      }),
    ).toThrow();
  });
});

describe('received の行', () => {
  it('ping は received の行を1つ書く（送り元 server、rid、操作、本文の Content-Type）', () => {
    const { post, rows } = setup();
    post({ op: 'ping', rid: RID(1), text: 'a' });
    expect(rows()).toEqual([['server', '', '', RID(1), 'ping', 'received', '', 'text/plain']]);
  });
  it('本文の Content-Type（e.postData.type）を詳細に記録する', () => {
    const { post, rows } = setup();
    post({ op: 'ping-json', rid: RID(1), text: 'a' }, 'application/json');
    expect(rows()[0]![7]).toBe('application/json');
  });
  it('version、ping-json、caught、throw も received の行を1つ書く', () => {
    const { g, post, rows } = setup();
    post({ op: 'version', rid: RID(1) });
    post({ op: 'ping-json', rid: RID(2), text: 'a' });
    post({ op: 'caught', rid: RID(3) });
    try {
      g.doPost({
        postData: { contents: JSON.stringify({ op: 'throw', rid: RID(4) }), type: 'text/plain' },
      });
    } catch {
      // throw は例外を出す
    }
    expect(rows().map((r: string[]) => [r[3], r[4], r[5]])).toEqual([
      [RID(1), 'version', 'received'],
      [RID(2), 'ping-json', 'received'],
      [RID(3), 'caught', 'received'],
      [RID(4), 'throw', 'received'],
    ]);
  });
  it('throw は received の行を書いてから例外を出す', () => {
    const { g, rows } = setup();
    expect(() =>
      g.doPost({
        postData: { contents: JSON.stringify({ op: 'throw', rid: RID(1) }), type: 'text/plain' },
      }),
    ).toThrow();
    expect(rows()).toHaveLength(1);
  });
});

describe('report と summary', () => {
  it('report は検証した行を書く（送り元 page）', () => {
    const { post, rows } = setup();
    const r = post({ op: 'report', facts: [pageFact(), pageFact({ rid: RID(2) })] }).json;
    expect(r).toEqual({ ok: true, written: 2 });
    expect(rows()).toEqual([
      ['page', 'ios-safari', 'abc1234', RID(1), 'ping', 'call', 'ok', '{"n":2}'],
      ['page', 'ios-safari', 'abc1234', RID(2), 'ping', 'call', 'ok', '{"n":2}'],
    ]);
  });
  it('report に拒否するものが1つでもあれば、どの行も書かず {ok: false, error} を返す', () => {
    const { w, post, rows } = setup();
    const r = post({ op: 'report', facts: [pageFact(), pageFact({ fact: 'received' })] }).json;
    expect(r.ok).toBe(false);
    expect(typeof r.error).toBe('string');
    expect(rows()).toEqual([]);
    expect(w.calls.some(isLogWrite)).toBe(false);
  });
  it('report の詳細が = で始まっても数式にならない（列が書式なしテキスト）', () => {
    const { w, post, rows } = setup();
    post({ op: 'report', facts: [pageFact({ detail: '=HYPERLINK("dummy")' })] });
    expect(rows()[0]![7]).toBe('=HYPERLINK("dummy")');
    expect(w.formulaCells).toEqual([]);
  });
  it('summary は行を書かず、ログを読んで判定した結果を返す', () => {
    const { w, post, rows } = setup();
    post({ op: 'ping', rid: RID(1), text: 'a' });
    post({
      op: 'report',
      facts: [pageFact({ rid: RID(1), detail: JSON.stringify({ n: 2, ms: 100, status: 200 }) })],
    });
    const before = rows().length;
    w.calls.length = 0;
    const r = post({ op: 'summary' }).json;
    expect(r.ok).toBe(true);
    expect(r.summary.build).toBe('abc1234');
    const p1 = r.summary.results.find(
      (x: any) => x.scenario === 'P1' && x.browser === 'ios-safari',
    );
    expect(p1.verdict).toBe('読める');
    expect(rows()).toHaveLength(before);
    expect(w.calls.some(isLogWrite)).toBe(false);
  });
});

describe('拒否と準備の前', () => {
  const bad: [string, unknown][] = [
    ['JSON でない本文', 'not json'],
    ['配列', '[1]'],
    ['知らない操作', { op: 'unknown', rid: RID(1) }],
    ['__proto__', { op: '__proto__', rid: RID(1) }],
    ['constructor', { op: 'constructor', rid: RID(1) }],
    ['rid がない', { op: 'ping' }],
    ['短い rid', { op: 'ping', rid: 'short' }],
    ['記号を含む rid', { op: 'ping', rid: 'rid-00000000000<1>' }],
  ];
  it('決まりに合わない本文は、行を書かずに bad-request を返す', () => {
    for (const [name, body] of bad) {
      const { w, post, rows } = setup();
      const r = post(body).json;
      expect(r, name).toEqual({ ok: false, error: 'bad-request' });
      expect(rows(), name).toEqual([]);
      expect(w.calls.some(isLogWrite), name).toBe(false);
    }
  });
  it('本文がない呼び出し（postData がない）も、例外にせず bad-request を返す', () => {
    const { w, g } = setup();
    g.doPost({});
    expect(JSON.parse(w.outputs[0].getContent())).toEqual({ ok: false, error: 'bad-request' });
  });
  it('準備の前は、どの操作も not-setup を返し、例外にしない（throw も）', () => {
    for (const op of ['version', 'ping', 'ping-json', 'caught', 'throw', 'summary']) {
      const { w, post } = setup(false);
      const r = post({ op, rid: RID(1), text: 'a' }).json;
      expect(r, op).toEqual({ ok: false, error: 'not-setup' });
      expect(w.sheets.size, op).toBe(0);
    }
    const { post } = setup(false);
    expect(post({ op: 'report', facts: [pageFact()] }).json).toEqual({
      ok: false,
      error: 'not-setup',
    });
  });
});

describe('ロック', () => {
  it('行を書く前にロックを取り、書いた後に放す', () => {
    const { w, post } = setup();
    post({ op: 'ping', rid: RID(1), text: 'a' });
    const wait = w.calls.indexOf('lock.wait');
    const write = w.calls.findIndex(isLogWrite);
    const release = w.calls.indexOf('lock.release');
    expect(wait).toBeGreaterThanOrEqual(0);
    expect(write).toBeGreaterThan(wait);
    expect(release).toBeGreaterThan(write);
  });
  it('書く範囲を書式なしテキストにしてから書き、flush の後にロックを放す', () => {
    const { w, post } = setup();
    post({ op: 'ping', rid: RID(1), text: 'a' });
    const at = (pred: (c: string) => boolean) => w.calls.findIndex(pred);
    const wait = at((c: string) => c === 'lock.wait');
    const format = at((c: string) => c.startsWith(`format:${LOG}!`) && c.endsWith(':@'));
    const write = at(isLogWrite);
    const flush = at((c: string) => c === 'flush');
    const release = at((c: string) => c === 'lock.release');
    expect(wait).toBeGreaterThanOrEqual(0);
    expect(format).toBeGreaterThan(wait);
    expect(write).toBeGreaterThan(format);
    expect(flush).toBeGreaterThan(write);
    expect(release).toBeGreaterThan(flush);
  });
  it('report でも、ロックを取って放す', () => {
    const { w, post } = setup();
    post({ op: 'report', facts: [pageFact()] });
    expect(w.calls.filter((c: string) => c === 'lock.wait')).toHaveLength(1);
    expect(w.calls.filter((c: string) => c === 'lock.release')).toHaveLength(1);
  });
  it('throw のときも、例外を出す前にロックを放す', () => {
    const { w, g } = setup();
    expect(() =>
      g.doPost({
        postData: { contents: JSON.stringify({ op: 'throw', rid: RID(1) }), type: 'text/plain' },
      }),
    ).toThrow();
    const waits = w.calls.filter((c: string) => c === 'lock.wait').length;
    const releases = w.calls.filter((c: string) => c === 'lock.release').length;
    expect(waits).toBeGreaterThan(0);
    expect(releases).toBe(waits);
  });
  it('スプレッドシートは、保存した ID で開く（getActiveSpreadsheet に頼らない）', () => {
    const { w, post } = setup();
    w.setActiveNull(true);
    post({ op: 'ping', rid: RID(1), text: 'a' });
    expect(w.calls).toContain('openById');
    expect(w.logRows()).toHaveLength(1);
  });
});

describe('t17Setup_', () => {
  it('スプレッドシートの ID を保存し、ログのタブと見出しを作る', () => {
    const w = createWorld();
    const g = w.load();
    g.t17Setup_();
    expect([...w.props.values()]).toContain(SPREADSHEET_ID);
    const sh = w.sheetOf(LOG);
    expect(sh).toBeDefined();
    const header = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => String(sh.valueAt(1, c)));
    expect(header).toEqual([
      '日時',
      '送り元',
      '端末',
      'ビルド',
      'rid',
      '操作',
      '事実',
      '値',
      '詳細',
    ]);
    expect(w.logRows()).toEqual([]);
  });
  it('9列すべてを書式なしテキストにする', () => {
    const w = createWorld();
    w.load().t17Setup_();
    const sh = w.sheetOf(LOG);
    for (let c = 1; c <= 9; c++) expect(sh.textCols.has(c), `列${c}`).toBe(true);
  });
  it('2回押しても見出しが増えず、書いた行も消えない', () => {
    const w = createWorld();
    const g = w.load();
    g.t17Setup_();
    g.doPost({
      postData: {
        contents: JSON.stringify({ op: 'ping', rid: RID(1), text: 'a' }),
        type: 'text/plain',
      },
    });
    g.t17Setup_();
    const sh = w.sheetOf(LOG);
    expect(sh.getLastRow()).toBe(2);
    expect(String(sh.valueAt(1, 1))).toBe('日時');
    expect(w.logRows()).toHaveLength(1);
    expect(w.sheets.size).toBe(1);
  });
});
