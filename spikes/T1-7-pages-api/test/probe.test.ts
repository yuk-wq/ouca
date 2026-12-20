// DESIGN.md §5.2 画面の純粋関数（page/probe.ts）のテスト。DOM のテストダブルは、必要な形だけを持つ。
// 事実を作る関数は、作った事実を t17CheckFacts_ と t17Summarize_（gas/T17Logic.js）に渡して、判定まで確認する。
import { describe, expect, it } from 'vitest';
import {
  callFact,
  deviceKind,
  detectVisitKind,
  entryFact,
  hostOf,
  loadFact,
  newRid,
  saveFact,
  uaFact,
  versionScriptPath,
} from '../page/probe';
import { createWorld, plain } from './fakes';
import { designImpact } from './design-table';

/* eslint-disable @typescript-eslint/no-explicit-any */
const g: any = createWorld().load();

const UA = {
  iosSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  iosChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1',
  iosLine:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.9.0',
  pcChrome:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  pcEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
  ipadSafari:
    'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
};

describe('deviceKind', () => {
  it('iPhone の Safari、Chrome、LINE の中のブラウザ、PC の Chrome を見分ける', () => {
    expect(deviceKind(UA.iosSafari)).toBe('ios-safari');
    expect(deviceKind(UA.iosChrome)).toBe('ios-chrome');
    expect(deviceKind(UA.iosLine)).toBe('ios-line');
    expect(deviceKind(UA.pcChrome)).toBe('pc-chrome');
  });
  it('PC の Edge と iPad の Safari と空の文字列は other', () => {
    expect(deviceKind(UA.pcEdge)).toBe('other');
    expect(deviceKind(UA.ipadSafari)).toBe('other');
    expect(deviceKind('')).toBe('other');
  });
});

describe('hostOf', () => {
  it('パスと引数を含まないホスト名にする', () => {
    expect(hostOf('https://script.google.com/macros/s/AKfyDUMMY/exec?a=1#x')).toBe(
      'script.google.com',
    );
    expect(hostOf('https://script.googleusercontent.com/macros/echo?user_content_key=zz')).toBe(
      'script.googleusercontent.com',
    );
  });
  it('URL として読めない文字列は空にする', () => {
    expect(hostOf('')).toBe('');
    expect(hostOf('not a url')).toBe('');
  });
});

describe('callFact（call の値の決め方と、詳細の JSON）', () => {
  const base = { device: 'ios-safari', build: 'abc1234', rid: 'rid-000000000001' };
  const sent = 'こんにちは😀</script>\n ';
  const res = (over: Record<string, unknown> = {}) => ({
    status: 200,
    type: 'cors',
    redirected: true,
    url: 'https://script.googleusercontent.com/macros/echo?user_content_key=zz',
    contentType: 'application/json; charset=utf-8',
    ...over,
  });
  const make = (over: Record<string, unknown>) =>
    callFact({ ...base, op: 'ping', n: 2, ms: 120, sent, ...over } as any);
  const detail = (fact: any) => JSON.parse(fact.detail);

  it('事実の名前と、端末、ビルド、rid、操作を入れる', () => {
    const fact = make({ response: res(), bodyText: JSON.stringify({ ok: true, echo: sent }) });
    expect(fact).toMatchObject({ ...base, op: 'ping', fact: 'call', value: 'ok' });
  });
  it('fetch が例外になったら network-error（例外の名前と文言を error に入れる）', () => {
    const fact = make({ error: { name: 'TypeError', message: 'Load failed' } });
    expect(fact.value).toBe('network-error');
    expect(detail(fact).error).toContain('TypeError');
    expect(detail(fact).error).toContain('Load failed');
  });
  it('status が200番台でなければ http-error（本文の先頭を bodyHead に入れる）', () => {
    const fact = make({ response: res({ status: 500 }), bodyText: '<html>error</html>' });
    expect(fact.value).toBe('http-error');
    expect(detail(fact).status).toBe(500);
    expect(detail(fact).bodyHead).toBe('<html>error</html>');
  });
  it('本文が JSON でなければ not-json で、bodyHead は300字まで', () => {
    const fact = make({
      response: res({ contentType: 'text/html' }),
      bodyText: '<html>' + 'x'.repeat(1000),
    });
    expect(fact.value).toBe('not-json');
    expect(detail(fact).bodyHead).toHaveLength(300);
    expect(detail(fact).contentType).toBe('text/html');
  });
  it('ping で返った文字列が送った文字列と違えば echo-mismatch', () => {
    const fact = make({
      response: res(),
      bodyText: JSON.stringify({ ok: true, echo: sent.replace(' ', '') }),
    });
    expect(fact.value).toBe('echo-mismatch');
  });
  it('ping-json でも返った文字列を比べる', () => {
    const fact = make({
      op: 'ping-json',
      response: res(),
      bodyText: JSON.stringify({ ok: true, echo: 'x' }),
    });
    expect(fact.value).toBe('echo-mismatch');
  });
  it('caught と throw は返った文字列を比べない', () => {
    for (const op of ['caught', 'throw']) {
      const fact = make({
        op,
        sent: undefined,
        response: res(),
        bodyText: JSON.stringify({ ok: false, error: 'Error: x' }),
      });
      expect(fact.value, op).toBe('ok');
    }
  });
  it('詳細に n、ms、status、type、redirected、host、contentType、serverMs を入れる（URL は残さない）', () => {
    const fact = make({
      response: res(),
      bodyText: JSON.stringify({ ok: true, echo: sent, serverMs: 42 }),
    });
    expect(detail(fact)).toMatchObject({
      n: 2,
      ms: 120,
      status: 200,
      type: 'cors',
      redirected: true,
      host: 'script.googleusercontent.com',
      contentType: 'application/json; charset=utf-8',
      serverMs: 42,
    });
    expect(fact.detail).not.toContain('user_content_key');
  });
  it('詳細は t17CheckFacts_ の上限（1000字）に収まる', () => {
    const fact = make({
      response: res({ status: 500 }),
      bodyText: 'x'.repeat(5000),
      error: undefined,
    });
    expect(fact.detail.length).toBeLessThanOrEqual(1000);
  });
});

describe('検証の画面が送る文字列', () => {
  it('日本語、絵文字、</script>、改行、U+2028 を含む', async () => {
    const { PING_TEXT } = await import('../page/probe');
    for (const part of ['あ', '😀', '</script>', '\n', ' ']) {
      expect(PING_TEXT, JSON.stringify(part)).toContain(part);
    }
  });
});

describe('detectVisitKind（sessionStorage の印で、再読み込みか開き直しかを見分ける）', () => {
  const store = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
  };
  it('印がなければ reopen で、印を付ける', () => {
    const s = store();
    expect(detectVisitKind(() => s)).toBe('reopen');
  });
  it('印があれば reload', () => {
    const s = store();
    detectVisitKind(() => s);
    expect(detectVisitKind(() => s)).toBe('reload');
  });
  it('getItem、setItem が例外を出せば unknown', () => {
    expect(
      detectVisitKind(() => ({
        getItem: () => {
          throw new Error('denied');
        },
        setItem: () => {},
      })),
    ).toBe('unknown');
    expect(
      detectVisitKind(() => ({
        getItem: () => null,
        setItem: () => {
          throw new Error('quota');
        },
      })),
    ).toBe('unknown');
  });
  it('sessionStorage を取り出すだけで例外になっても、止まらずに unknown', () => {
    expect(
      detectVisitKind(() => {
        throw new Error('SecurityError: The operation is insecure.');
      }),
    ).toBe('unknown');
  });
});

describe('保存の読み書き（saveFact、loadFact）', () => {
  const ctx = { device: 'ios-safari', build: 'abc1234', rid: 'rid-000000000001' };
  const store = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
  };
  const named = (name: string) => Object.assign(new Error('x'), { name });
  const broken = {
    getItem: () => {
      throw named('SecurityError');
    },
    setItem: () => {
      throw named('QuotaExceededError');
    },
  };

  it('保存した値を、開き直しで読める（saved:<値> と found:<値>）', () => {
    const s = store();
    const saved = saveFact(ctx, () => s, 'tok123abc');
    expect(saved).toMatchObject({ ...ctx, fact: 'storage.save', value: 'saved:tok123abc' });
    const loaded = loadFact(ctx, () => s, 'reopen');
    expect(loaded).toMatchObject({
      fact: 'storage.load',
      value: 'found:tok123abc',
      detail: 'reopen',
    });
  });
  it('何も保存していなければ none。開き方を詳細に入れる', () => {
    expect(loadFact(ctx, () => store(), 'unknown')).toMatchObject({
      value: 'none',
      detail: 'unknown',
    });
  });
  it('例外を出す localStorage でも、unavailable:<例外の名前> を返して止まらない', () => {
    expect(saveFact(ctx, () => broken, 'tok').value).toBe('unavailable:QuotaExceededError');
    expect(loadFact(ctx, () => broken, 'reopen').value).toBe('unavailable:SecurityError');
  });
  it('window.localStorage を読むだけで例外になる場合も、止まらない', () => {
    const getter = () => {
      throw named('SecurityError');
    };
    expect(saveFact(ctx, getter, 'tok').value).toBe('unavailable:SecurityError');
    expect(loadFact(ctx, getter, 'reopen').value).toBe('unavailable:SecurityError');
  });
});

describe('newRid', () => {
  it('16字以上の英数字と - で、続けて作っても同じにならない', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const r = newRid();
      expect(r).toMatch(/^[A-Za-z0-9-]{16,64}$/);
      seen.add(r);
    }
    expect(seen.size).toBe(200);
  });
});

describe('versionScriptPath', () => {
  it('v1、v99 を受け付け、/<バージョン>/probe.js にする', () => {
    expect(versionScriptPath('v1')).toBe('/v1/probe.js');
    expect(versionScriptPath('v99')).toBe('/v99/probe.js');
    expect(versionScriptPath('v9')).toBe('/v9/probe.js');
  });
  it('v0、v100、../v1、v1/../x、URL、空、文字列でないものを拒否する', () => {
    for (const v of [
      'v0',
      'v100',
      '../v1',
      'v1/../x',
      'https://example.com/x.js',
      '',
      'V1',
      'v01',
    ]) {
      expect(versionScriptPath(v), v).toBeNull();
    }
    expect(versionScriptPath(undefined as any)).toBeNull();
    expect(versionScriptPath(null as any)).toBeNull();
  });
});

describe('事実の名前の一覧', () => {
  it('uaFact は端末の種類を値に、userAgent を200字までで詳細に入れる', () => {
    const fact = uaFact({
      build: 'abc1234',
      rid: 'rid-000000000001',
      ua: UA.iosSafari + ' '.repeat(300) + 'x',
    });
    expect(fact).toMatchObject({ fact: 'ua', op: '', value: 'ios-safari' });
    expect(fact.detail.length).toBeLessThanOrEqual(200);
    expect(fact.detail.startsWith('Mozilla/5.0 (iPhone')).toBe(true);
  });
});

// ---------------------------------------------------------------- つながり（画面の事実 → サーバーの検証 → 判定）

describe('つながり（事実を t17CheckFacts_ と t17Summarize_ に渡して、判定まで確認する）', () => {
  const ctx = { device: 'ios-safari', build: 'abc1234' };
  const rid = (n: number) => `rid-${String(n).padStart(12, '0')}`;
  const okBody = (sent: string) => JSON.stringify({ ok: true, echo: sent, serverMs: 30 });
  const okRes = {
    status: 200,
    type: 'cors',
    redirected: true,
    url: 'https://script.googleusercontent.com/macros/echo',
    contentType: 'application/json',
  };
  const call = (n: number, op: string, extra: Record<string, unknown> = {}) =>
    callFact({
      ...ctx,
      rid: rid(n),
      op,
      n: 2,
      ms: 100,
      sent: 'あ😀',
      response: okRes,
      bodyText: okBody('あ😀'),
      ...extra,
    } as any);
  const serverRow = (n: number, op: string) => [
    't',
    'server',
    '',
    '',
    rid(n),
    op,
    'received',
    '',
    'text/plain',
  ];
  // 画面の事実を検証して行にし、サーバーの行を足して、まとめを作る
  const run = (facts: any[], serverRows: string[][] = []) => {
    const checked = plain(g.t17CheckFacts_(facts, '2026-01-01 09:00:00'));
    expect(checked.ok, JSON.stringify(checked)).toBe(true);
    return plain(g.t17Summarize_([...checked.rows, ...serverRows]));
  };
  const verdictOf = (s: any, scenario: string, browser: string) => {
    const r = s.results.find((x: any) => x.scenario === scenario && x.browser === browser);
    return r;
  };
  const expectVerdict = (s: any, scenario: string, browser: string, verdict: string) => {
    const r = verdictOf(s, scenario, browser);
    expect(r?.verdict, scenario).toBe(verdict);
    expect(r.impact).toBe(designImpact(scenario, verdict));
  };

  it('P1、P2、P3、P3-throw: 画面が作った ping、caught、throw の事実から判定する', () => {
    const facts = [
      call(1, 'ping'),
      call(2, 'ping'),
      call(3, 'caught', { sent: undefined, bodyText: JSON.stringify({ ok: false, error: 'E' }) }),
      call(4, 'throw', {
        sent: undefined,
        response: { ...okRes, status: 200, contentType: 'text/html' },
        bodyText: '<html>',
      }),
    ];
    const s = run(facts, [
      serverRow(1, 'ping'),
      serverRow(2, 'ping'),
      serverRow(3, 'caught'),
      serverRow(4, 'throw'),
    ]);
    expectVerdict(s, 'P1', 'ios-safari', '読める');
    expectVerdict(s, 'P2', '', '1回だけ');
    expectVerdict(s, 'P3', 'ios-safari', 'JSON で読める');
    expectVerdict(s, 'P3-throw', 'ios-safari', 'HTML が返る');
  });
  it('P1-ctl、P2-err: application/json の通信が network-error になり、サーバーに届いていない', () => {
    const facts = [
      call(1, 'ping-json', {
        response: undefined,
        bodyText: undefined,
        error: { name: 'TypeError', message: 'Load failed' },
      }),
    ];
    const s = run(facts);
    expectVerdict(s, 'P1-ctl', 'ios-safari', '拒否される');
    expectVerdict(s, 'P2-err', '', '該当なし');
  });
  it('P2-err: network-error の通信がサーバーに届いていれば「doPost は動いた」', () => {
    const facts = [
      call(1, 'ping', {
        response: undefined,
        bodyText: undefined,
        error: { name: 'TypeError', message: 'x' },
      }),
    ];
    const s = run(facts, [serverRow(1, 'ping')]);
    expectVerdict(s, 'P2-err', '', 'doPost は動いた');
  });
  it('P4: 保存して、開き直して、読めた', () => {
    const m = new Map<string, string>();
    const st = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
    const facts = [
      saveFact({ ...ctx, rid: rid(1) }, () => st, 'tok123abc'),
      loadFact({ ...ctx, rid: rid(2) }, () => st, 'reopen'),
    ];
    expectVerdict(run(facts), 'P4', 'ios-safari', '残った');
  });
  it('P4: 保存が書けなかった', () => {
    const st = {
      getItem: () => null,
      setItem: () => {
        throw Object.assign(new Error('x'), { name: 'QuotaExceededError' });
      },
    };
    expectVerdict(
      run([saveFact({ ...ctx, rid: rid(1) }, () => st, 'tok')]),
      'P4',
      'ios-safari',
      '書けなかった',
    );
  });
  it('P5-entry、P5-entry-missing: 入口のページの読み込みの結果', () => {
    const facts = [
      entryFact({ ...ctx, rid: rid(1) }, { ok: true, path: '/v1/probe.js', withV: false }),
      entryFact(
        { device: 'pc-chrome', build: ctx.build, rid: rid(2) },
        { ok: false, path: '/v9/probe.js', withV: true },
      ),
    ];
    const s = run(facts);
    expectVerdict(s, 'P5-entry', 'ios-safari', '読み込める');
    expectVerdict(s, 'P5-entry-missing', '', '失敗を見分けられる');
  });
  it('P6: 入口のページの version の通信の時間（n が 1）が、1回目の時間になる', () => {
    const s = run([call(1, 'version', { n: 1, ms: 3000 })], [serverRow(1, 'version')]);
    expectVerdict(s, 'P6', 'ios-safari', '1回目が3秒以内');
    const slow = run([call(1, 'version', { n: 1, ms: 3001 })], [serverRow(1, 'version')]);
    expectVerdict(slow, 'P6', 'ios-safari', '1回目が3秒を超える');
  });
});
