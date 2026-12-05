// DESIGN.md §5.1 サーバーの純粋関数（gas/T17Logic.js）のテスト。判定の表（§2）と t17Summarize_ は対応させる。
// ログの行は9列の文字列の配列（日時、送り元、端末、ビルド、rid、操作、事実、値、詳細）。
import { describe, expect, it } from 'vitest';
import { createWorld, plain } from './fakes';
import { designImpact, designVerdicts, SERVER_SCENARIOS } from './design-table';

/* eslint-disable @typescript-eslint/no-explicit-any */
const ctx: any = createWorld().load();
const f =
  (name: string) =>
  (...args: unknown[]) =>
    plain(ctx[name](...args));

const RID = (n: number) => `rid-${String(n).padStart(12, '0')}`;
const SAFARI = 'ios-safari';
const CHROME = 'ios-chrome';

const page = (
  device: string,
  rid: string,
  op: string,
  fact: string,
  value: string,
  detail = '',
  build = 'b1',
): string[] => ['2026-01-01 09:00:00', 'page', device, build, rid, op, fact, value, detail];
const server = (rid: string, op = 'ping'): string[] => [
  '2026-01-01 09:00:00',
  'server',
  '',
  '',
  rid,
  op,
  'received',
  '',
  'text/plain',
];
const call = (
  device: string,
  rid: string,
  op: string,
  value: string,
  extra: Record<string, unknown> = {},
  build = 'b1',
) =>
  page(
    device,
    rid,
    op,
    'call',
    value,
    JSON.stringify({ n: 2, ms: 100, status: 200, serverMs: 50, ...extra }),
    build,
  );
// 画面の通信の行と、サーバーの行を1つずつ
const okCall = (device: string, n: number, op = 'ping', extra: Record<string, unknown> = {}) => [
  call(device, RID(n), op, 'ok', extra),
  server(RID(n), op),
];

const summarize = (rows: string[][]) => f('t17Summarize_')(rows);
const pick = (s: any, scenario: string, browser = '') =>
  s.results.find((r: any) => r.scenario === scenario && r.browser === browser);
const expectVerdict = (s: any, scenario: string, browser: string, verdict: string) => {
  const r = pick(s, scenario, browser);
  expect(r, `${scenario} ${browser}`).toBeDefined();
  expect(r.verdict).toBe(verdict);
  expect(r.impact).toBe(verdict === '確認していない' ? '' : designImpact(scenario, verdict));
};

// ---------------------------------------------------------------- t17ParseRequest_

describe('t17ParseRequest_', () => {
  const parse = (body: unknown) =>
    f('t17ParseRequest_')(typeof body === 'string' ? body : JSON.stringify(body));
  const OPS = ['version', 'ping', 'ping-json', 'caught', 'throw'];

  it('rid が要る5つの操作を受け付ける', () => {
    for (const op of OPS) {
      const r = parse({ op, rid: RID(1), text: 'あ' });
      expect(r.ok, op).toBe(true);
      expect(r.req.op).toBe(op);
      expect(r.req.rid).toBe(RID(1));
    }
  });
  it('report と summary は rid がなくても受け付ける', () => {
    expect(parse({ op: 'report', facts: [] }).ok).toBe(true);
    expect(parse({ op: 'summary' }).ok).toBe(true);
  });
  it('JSON でない本文、配列、null、数値を拒否する', () => {
    for (const body of ['not json', '', '[1,2]', 'null', '12', '"ping"']) {
      expect(parse(body).ok, body).toBe(false);
    }
  });
  it('知らない操作、__proto__、constructor、op がないものを拒否する', () => {
    for (const op of ['unknown', '__proto__', 'constructor', 'toString', 'hasOwnProperty', '']) {
      expect(parse({ op, rid: RID(1) }).ok, op).toBe(false);
    }
    expect(parse({ rid: RID(1) }).ok).toBe(false);
    expect(parse({ op: 5, rid: RID(1) }).ok).toBe(false);
  });
  it('rid がない、短い、記号を含む、長すぎるものを拒否する（report と summary 以外）', () => {
    expect(parse({ op: 'ping' }).ok).toBe(false);
    expect(parse({ op: 'ping', rid: 'short-1' }).ok).toBe(false);
    expect(parse({ op: 'ping', rid: 'rid-0000000000<1>' }).ok).toBe(false);
    expect(parse({ op: 'ping', rid: 'rid-0000000000 01' }).ok).toBe(false);
    expect(parse({ op: 'ping', rid: 'a'.repeat(65) }).ok).toBe(false);
    expect(parse({ op: 'ping', rid: 123 }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------- t17Mask_

describe('t17Mask_', () => {
  it('メールアドレスを伏せる', () => {
    const out = ctx.t17Mask_('連絡先 someone.dummy@example.com まで');
    expect(out).not.toContain('someone.dummy');
    expect(out).not.toContain('@');
    expect(out).toContain('連絡先');
  });
  it('URL をホスト名だけにする（パスと引数を残さない）', () => {
    const out = ctx.t17Mask_('https://script.google.com/macros/s/AKfyDUMMY123/exec?x=secret#frag');
    expect(out).toContain('script.google.com');
    expect(out).not.toContain('macros');
    expect(out).not.toContain('AKfyDUMMY123');
    expect(out).not.toContain('secret');
  });
  it('URL もメールアドレスもない文字列は、そのまま返す', () => {
    expect(ctx.t17Mask_('Mozilla/5.0 (iPhone)')).toBe('Mozilla/5.0 (iPhone)');
  });
});

describe('t17Mask_ と JSON', () => {
  it('JSON の中の URL を伏せても、JSON として読め、ほかの値が残る', () => {
    const detail = '{"n":1,"ms":500,"bodyHead":"see https://x.example/a?q=1"}';
    const masked = ctx.t17Mask_(detail);
    const parsed = JSON.parse(masked);
    expect(parsed.n).toBe(1);
    expect(parsed.ms).toBe(500);
    expect(parsed.bodyHead).toContain('x.example');
    expect(masked).not.toContain('/a?q=1');
    expect(JSON.parse(ctx.t17Mask_('{"u":"https://x.example/a","v":1}')).v).toBe(1);
  });
});

// ---------------------------------------------------------------- t17CheckFacts_

describe('t17CheckFacts_', () => {
  const fact = (over: Record<string, unknown> = {}) => ({
    device: SAFARI,
    build: 'abc1234',
    rid: RID(1),
    op: 'ping',
    fact: 'call',
    value: 'ok',
    detail: '{"n":2}',
    ...over,
  });
  const check = (facts: unknown[]) => f('t17CheckFacts_')(facts, '2026-01-01 09:00:00');

  it('検証した事実を、9列の行にする（送り元は page）', () => {
    const r = check([fact()]);
    expect(r.ok).toBe(true);
    expect(r.rows).toEqual([
      ['2026-01-01 09:00:00', 'page', SAFARI, 'abc1234', RID(1), 'ping', 'call', 'ok', '{"n":2}'],
    ]);
  });
  it('5つの事実（ua、call、storage.save、storage.load、entry.load）を受け付ける', () => {
    const r = check([
      fact({ op: '', fact: 'ua', value: SAFARI, detail: 'Mozilla/5.0' }),
      fact(),
      fact({ op: '', fact: 'storage.save', value: 'saved:abc', detail: '' }),
      fact({ op: '', fact: 'storage.load', value: 'found:abc', detail: 'reopen' }),
      fact({ op: '', fact: 'entry.load', value: 'ok', detail: '/v1/probe.js v=no' }),
    ]);
    expect(r.ok).toBe(true);
    expect(r.rows).toHaveLength(5);
  });
  it('一覧にない事実、端末、操作、送り元の置き換えを拒否する', () => {
    for (const over of [
      { fact: 'received' },
      { fact: 'other' },
      { device: 'ios-firefox' },
      { op: 'summary' },
      { op: '__proto__' },
      { fact: 'constructor' },
    ]) {
      expect(check([fact(over)]).ok, JSON.stringify(over)).toBe(false);
    }
  });
  it('ビルドは英数字だけ、rid は英数字と - の16字以上', () => {
    expect(check([fact({ build: 'ab-1' })]).ok).toBe(false);
    expect(check([fact({ build: '' })]).ok).toBe(false);
    expect(check([fact({ rid: 'short' })]).ok).toBe(false);
    expect(check([fact({ rid: 'rid-00000000000<' })]).ok).toBe(false);
  });
  it('長すぎる値を拒否する（切らない）。ちょうどの長さは受け付ける', () => {
    expect(check([fact({ value: 'v'.repeat(200) })]).ok).toBe(true);
    expect(check([fact({ value: 'v'.repeat(201) })]).ok).toBe(false);
    expect(check([fact({ detail: 'd'.repeat(1000) })]).ok).toBe(true);
    expect(check([fact({ detail: 'd'.repeat(1001) })]).ok).toBe(false);
    expect(check([fact({ build: 'b'.repeat(65) })]).ok).toBe(false);
    expect(check([fact({ rid: 'r'.repeat(65) })]).ok).toBe(false);
  });
  it('文字列でない値を拒否する', () => {
    expect(check([fact({ value: 5 })]).ok).toBe(false);
    expect(check([fact({ detail: null })]).ok).toBe(false);
    expect(check([null]).ok).toBe(false);
    expect(check([[]]).ok).toBe(false);
  });
  it('1つでも拒否すれば、どの行も返さない', () => {
    const r = check([fact(), fact({ fact: 'other' }), fact()]);
    expect(r.ok).toBe(false);
    expect(r.rows).toBeUndefined();
  });
  it('メールアドレスを伏せ、URL をホスト名だけにして行にする', () => {
    const r = check([
      fact({
        detail: 'x someone.dummy@example.com https://script.google.com/macros/s/AKfyDUMMY123/exec',
      }),
    ]);
    expect(r.ok).toBe(true);
    const detail = r.rows[0][8] as string;
    expect(detail).not.toContain('someone.dummy');
    expect(detail).not.toContain('AKfyDUMMY123');
    expect(detail).toContain('script.google.com');
  });
  it('事実は50件まで。51件は拒否する', () => {
    const many = (n: number) => Array.from({ length: n }, () => fact());
    expect(check(many(50)).ok).toBe(true);
    expect(check(many(51)).ok).toBe(false);
  });
  it('facts が配列でないときと、空の配列を拒否する', () => {
    expect(f('t17CheckFacts_')('x', 't').ok).toBe(false);
    expect(f('t17CheckFacts_')(undefined, 't').ok).toBe(false);
    expect(check([]).ok).toBe(false);
  });
});

// ---------------------------------------------------------------- t17Summarize_

describe('t17Summarize_ の全体', () => {
  it('行がないときは、すべて「確認していない」で、足りない事実を basis に出す', () => {
    const s = summarize([]);
    expect(s.build).toBe('');
    expect(s.droppedPageRows).toBe(0);
    // P2-err は、network-error の通信がなければ「該当なし」（表のとおり）
    for (const sc of SERVER_SCENARIOS.filter((x) => x !== 'P2-err')) {
      const r = s.results.filter((x: any) => x.scenario === sc);
      expect(r.length, sc).toBeGreaterThan(0);
      for (const x of r) {
        expect(x.verdict, sc).toBe('確認していない');
        expect(x.basis, sc).not.toBe('');
      }
    }
    expect(pick(s, 'P1', SAFARI).basis).toContain('ping');
    expect(pick(s, 'P4', SAFARI).basis).toContain('storage.save');
  });
  it('判定を出すシナリオの一覧が、DESIGN.md の表のシナリオ（デプロイの検証を除く）と同じ', () => {
    const inTable = [
      ...new Set(
        designVerdicts()
          .map((v) => v.scenario)
          .filter((x) => !['P5', 'P5-snap', 'P5-missing'].includes(x)),
      ),
    ];
    expect([...SERVER_SCENARIOS].sort()).toEqual(inTable.sort());
    const s = summarize([...okCall(SAFARI, 1)]);
    const names = new Set(s.results.map((r: any) => r.scenario));
    for (const sc of SERVER_SCENARIOS) expect(names.has(sc), sc).toBe(true);
  });
  it('最新のビルドの画面の行だけを使い、外した画面の行の数を出す', () => {
    const rows = [
      call(SAFARI, RID(1), 'ping', 'network-error', {}, 'old1'),
      call(SAFARI, RID(2), 'ping', 'network-error', {}, 'old1'),
      server(RID(1)),
      ...okCall(SAFARI, 3),
    ];
    const s = summarize(rows);
    expect(s.build).toBe('b1');
    expect(s.droppedPageRows).toBe(2);
    expectVerdict(s, 'P1', SAFARI, '読める');
  });
  it('端末ごとに判定する（iPhone の Safari と Chrome が別になる）', () => {
    const rows = [
      ...okCall(SAFARI, 1),
      call(CHROME, RID(2), 'ping', 'network-error'),
      call(CHROME, RID(3), 'ping', 'http-error'),
    ];
    const s = summarize(rows);
    expectVerdict(s, 'P1', SAFARI, '読める');
    expectVerdict(s, 'P1', CHROME, '読めない');
  });
});

describe('P1 応答を読める', () => {
  it('ping がすべて ok なら「読める」', () => {
    const rows = [1, 2, 3, 4, 5].flatMap((n) => okCall(SAFARI, n));
    expectVerdict(summarize(rows), 'P1', SAFARI, '読める');
  });
  it('ping がすべて network-error、not-json、http-error なら「読めない」', () => {
    const rows = [
      call(SAFARI, RID(1), 'ping', 'network-error'),
      call(SAFARI, RID(2), 'ping', 'not-json'),
      call(SAFARI, RID(3), 'ping', 'http-error'),
    ];
    expectVerdict(summarize(rows), 'P1', SAFARI, '読めない');
  });
  it('ok とそれ以外が混ざれば「回によって違う」', () => {
    const rows = [...okCall(SAFARI, 1), call(SAFARI, RID(2), 'ping', 'network-error')];
    expectVerdict(summarize(rows), 'P1', SAFARI, '回によって違う');
  });
  it('echo-mismatch が1つでもあれば「文字が変わる」', () => {
    const rows = [...okCall(SAFARI, 1), call(SAFARI, RID(2), 'ping', 'echo-mismatch')];
    expectVerdict(summarize(rows), 'P1', SAFARI, '文字が変わる');
  });
});

describe('P1-ctl application/json で送る', () => {
  it('ping-json が network-error なら「拒否される」', () => {
    const rows = [call(SAFARI, RID(1), 'ping-json', 'network-error')];
    expectVerdict(summarize(rows), 'P1-ctl', SAFARI, '拒否される');
  });
  it('ping-json が ok なら「読める」', () => {
    expectVerdict(summarize(okCall(SAFARI, 1, 'ping-json')), 'P1-ctl', SAFARI, '読める');
  });
});

describe('P2 doPost が1回だけ動く', () => {
  it('どの rid もサーバーの行が1つなら「1回だけ」', () => {
    const rows = [...okCall(SAFARI, 1), ...okCall(CHROME, 2)];
    expectVerdict(summarize(rows), 'P2', '', '1回だけ');
  });
  it('echo-mismatch、not-json、http-error の rid も数える', () => {
    const rows = [
      call(SAFARI, RID(1), 'ping', 'echo-mismatch'),
      server(RID(1)),
      server(RID(1)),
      ...okCall(SAFARI, 2),
    ];
    expectVerdict(summarize(rows), 'P2', '', '2回以上');
  });
  it('どれかの rid でサーバーの行が2つ以上なら「2回以上」', () => {
    const rows = [...okCall(SAFARI, 1), server(RID(1))];
    expectVerdict(summarize(rows), 'P2', '', '2回以上');
  });
  it('ok の rid にサーバーの行がなければ「サーバーに行がない」', () => {
    const rows = [call(SAFARI, RID(1), 'ping', 'ok'), ...okCall(SAFARI, 2)];
    expectVerdict(summarize(rows), 'P2', '', 'サーバーに行がない');
  });
  it('画面の通信の行がなければ「確認していない」', () => {
    expectVerdict(summarize([server(RID(1))]), 'P2', '', '確認していない');
  });
});

describe('P2-err 応答を読めなかった通信', () => {
  it('network-error の rid にサーバーの行があれば「doPost は動いた」', () => {
    const rows = [call(SAFARI, RID(1), 'ping', 'network-error'), server(RID(1))];
    expectVerdict(summarize(rows), 'P2-err', '', 'doPost は動いた');
  });
  it('サーバーの行がなければ「doPost は動かなかった」', () => {
    const rows = [call(SAFARI, RID(1), 'ping', 'network-error')];
    expectVerdict(summarize(rows), 'P2-err', '', 'doPost は動かなかった');
  });
  it('throw の network-error は、サーバーに行があっても数えず「該当なし」', () => {
    const rows = [call(SAFARI, RID(1), 'throw', 'network-error'), server(RID(1), 'throw')];
    expectVerdict(summarize(rows), 'P2-err', '', '該当なし');
  });
  it('ping-json の network-error は数えず、ほかになければ「該当なし」', () => {
    const rows = [call(SAFARI, RID(1), 'ping-json', 'network-error'), server(RID(1), 'ping-json')];
    expectVerdict(summarize(rows), 'P2-err', '', '該当なし');
    expectVerdict(summarize(okCall(SAFARI, 1)), 'P2-err', '', '該当なし');
  });
});

describe('P3 例外を捕まえて JSON で返す', () => {
  it('caught が ok なら「JSON で読める」', () => {
    expectVerdict(summarize(okCall(SAFARI, 1, 'caught')), 'P3', SAFARI, 'JSON で読める');
  });
  it('caught が ok でなければ「読めない」', () => {
    const rows = [call(SAFARI, RID(1), 'caught', 'network-error')];
    expectVerdict(summarize(rows), 'P3', SAFARI, '読めない');
  });
});

describe('P3-throw 例外を捕まえないときに返るもの', () => {
  it('throw が not-json か http-error なら「HTML が返る」', () => {
    for (const v of ['not-json', 'http-error']) {
      const rows = [call(SAFARI, RID(1), 'throw', v)];
      expectVerdict(summarize(rows), 'P3-throw', SAFARI, 'HTML が返る');
    }
  });
  it('throw が network-error なら「読めない」', () => {
    const rows = [call(SAFARI, RID(1), 'throw', 'network-error')];
    expectVerdict(summarize(rows), 'P3-throw', SAFARI, '読めない');
  });
  it('throw が ok なら「JSON が返る」', () => {
    expectVerdict(summarize(okCall(SAFARI, 1, 'throw')), 'P3-throw', SAFARI, 'JSON が返る');
  });
});

describe('P4 端末の保存が開き直した後も残る', () => {
  const save = (device: string, n: number, value = 'saved:tok1') =>
    page(device, RID(n), '', 'storage.save', value);
  const load = (device: string, n: number, value: string, detail: string) =>
    page(device, RID(n), '', 'storage.load', value, detail);

  it('保存の後の開き直しで、すべて見つかれば「残った」', () => {
    const rows = [
      load(SAFARI, 1, 'none', 'reopen'),
      save(SAFARI, 1),
      load(SAFARI, 2, 'found:tok1', 'reopen'),
      load(SAFARI, 3, 'found:tok1', 'reopen'),
    ];
    expectVerdict(summarize(rows), 'P4', SAFARI, '残った');
  });
  it('開き直しで、すべて見つからなければ「消えた」', () => {
    const rows = [save(SAFARI, 1), load(SAFARI, 2, 'none', 'reopen')];
    expectVerdict(summarize(rows), 'P4', SAFARI, '消えた');
  });
  it('見つかった回と見つからなかった回があれば「混ざった」', () => {
    const rows = [
      save(SAFARI, 1),
      load(SAFARI, 2, 'found:tok1', 'reopen'),
      load(SAFARI, 3, 'none', 'reopen'),
    ];
    expectVerdict(summarize(rows), 'P4', SAFARI, '混ざった');
  });
  it('save か load が unavailable なら「書けなかった」', () => {
    expectVerdict(
      summarize([save(SAFARI, 1, 'unavailable:SecurityError')]),
      'P4',
      SAFARI,
      '書けなかった',
    );
    const rows = [save(SAFARI, 1), load(SAFARI, 2, 'unavailable:SecurityError', 'reopen')];
    expectVerdict(summarize(rows), 'P4', SAFARI, '書けなかった');
  });
  it('reload の storage.load は数えない（開き直しがなければ「確認していない」）', () => {
    const rows = [save(SAFARI, 1), load(SAFARI, 2, 'found:tok1', 'reload')];
    expectVerdict(summarize(rows), 'P4', SAFARI, '確認していない');
    const withReopen = [...rows, load(SAFARI, 3, 'none', 'reopen')];
    expectVerdict(summarize(withReopen), 'P4', SAFARI, '消えた');
  });
});

describe('P5-entry 入口のページがバージョンの JS を読み込む', () => {
  const entry = (n: number, value: string, detail: string, device = SAFARI) =>
    page(device, RID(n), '', 'entry.load', value, detail);
  it('?v= なしで開いた回がすべて ok なら「読み込める」', () => {
    const rows = [entry(1, 'ok', '/v1/probe.js v=no'), entry(2, 'ok', '/v1/probe.js v=no')];
    expectVerdict(summarize(rows), 'P5-entry', SAFARI, '読み込める');
  });
  it('?v= なしで開いた回に error があれば「読み込めない」', () => {
    const rows = [entry(1, 'ok', '/v1/probe.js v=no'), entry(2, 'error', '/v1/probe.js v=no')];
    expectVerdict(summarize(rows), 'P5-entry', SAFARI, '読み込めない');
  });
  it('?v= を付けた回は P5-entry に数えない', () => {
    const rows = [entry(1, 'error', '/v9/probe.js v=yes', 'pc-chrome')];
    expectVerdict(summarize(rows), 'P5-entry', 'pc-chrome', '確認していない');
  });
});

describe('P5-entry-missing ないバージョンを読み込もうとしたとき', () => {
  const entry = (n: number, value: string, detail: string) =>
    page('pc-chrome', RID(n), '', 'entry.load', value, detail);
  it('?v= を付けた回が error なら「失敗を見分けられる」（端末の種類に関わらない）', () => {
    const rows = [entry(1, 'error', '/v9/probe.js v=yes')];
    expectVerdict(summarize(rows), 'P5-entry-missing', '', '失敗を見分けられる');
  });
  it('?v= を付けた回が ok なら「見分けられない」', () => {
    const rows = [entry(1, 'ok', '/v9/probe.js v=yes')];
    expectVerdict(summarize(rows), 'P5-entry-missing', '', '見分けられない');
  });
});

describe('P6 応答時間', () => {
  // 1回目の通信は n が 1（入口のページの version）。サーバーの処理時間は serverMs
  const first = (n: number, ms: number, device = SAFARI) =>
    call(device, RID(n), 'version', 'ok', { n: 1, ms, serverMs: 50 });
  const later = (n: number, ms: number, device = SAFARI) =>
    call(device, RID(n), 'ping', 'ok', { n: 2, ms, serverMs: 50 });

  it('1回目の最大が 3000 ミリ秒ちょうどなら「1回目が3秒以内」（境目）', () => {
    expectVerdict(summarize([first(1, 3000)]), 'P6', SAFARI, '1回目が3秒以内');
  });
  it('3001 ミリ秒なら「1回目が3秒を超える」', () => {
    expectVerdict(summarize([first(1, 3001)]), 'P6', SAFARI, '1回目が3秒を超える');
  });
  it('最大で判定する（中央値が3秒以内でも、最大が超えれば超える）', () => {
    const rows = [first(1, 1000), first(2, 2000), first(3, 4000)];
    expectVerdict(summarize(rows), 'P6', SAFARI, '1回目が3秒を超える');
  });
  it('端末の種類ごとの時間を timings に出す', () => {
    const rows = [
      first(1, 1000),
      first(2, 2000),
      first(3, 3000),
      ...[100, 200, 300, 400, 500].map((ms, i) => later(10 + i, ms)),
      first(20, 9000, CHROME),
    ];
    const t = summarize(rows).timings.find((x: any) => x.browser === SAFARI);
    expect(t.first).toEqual({ max: 3000, median: 2000 });
    expect(t.later).toEqual({ median: 300, max: 500 });
    expect(t.serverMsMedian).toBe(50);
    const c = summarize(rows).timings.find((x: any) => x.browser === CHROME);
    expect(c.first.max).toBe(9000);
  });
  it('1回目の通信がなければ「確認していない」', () => {
    expectVerdict(summarize([later(1, 100)]), 'P6', SAFARI, '確認していない');
  });
});

describe('failedCalls', () => {
  it('値が ok でない call と、throw の通信の詳細を出す', () => {
    const rows = [
      ...okCall(SAFARI, 1),
      call(SAFARI, RID(2), 'ping', 'http-error', { n: 3, status: 500, bodyHead: '<html>' }),
      call(SAFARI, RID(3), 'throw', 'ok', { n: 4, status: 200 }),
    ];
    const failed = summarize(rows).failedCalls;
    expect(failed).toHaveLength(2);
    expect(failed[0]).toMatchObject({ browser: SAFARI, op: 'ping', n: 3, value: 'http-error' });
    expect(failed[0].detail.status).toBe(500);
    expect(failed[0].detail.bodyHead).toBe('<html>');
    expect(failed[1]).toMatchObject({ op: 'throw', value: 'ok' });
  });
  it('失敗がなければ空の配列', () => {
    expect(summarize([...okCall(SAFARI, 1)]).failedCalls).toEqual([]);
    expect(summarize([]).failedCalls).toEqual([]);
  });
});
