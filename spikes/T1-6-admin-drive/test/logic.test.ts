// DESIGN.md §5.1 サーバーの純粋関数（gas/T16Logic.js）のテスト。判定の表（§2.2）と t16Summarize_ は対応させる。
// ログの行は9列の文字列の配列（日時、送り元、ビルド、vid、開き方、URL の形、事実、値、詳細）。
import { describe, expect, it } from 'vitest';
import { deviceKind } from '../../T1-7-pages-api/page/probe';
import { createWorld, plain } from './fakes';
import { designImpact, designScenarios, designVerdicts, verdictsOf } from './design-table';

/* eslint-disable @typescript-eslint/no-explicit-any */
const ctx: any = createWorld().load();
const f =
  (name: string) =>
  (...args: unknown[]) =>
    plain(ctx[name](...args));

const OWNER = 'owner.dummy@example.com';
const OTHER = 'other.dummy@example.com';
const VID = (n: number) => `vid-${String(n).padStart(12, '0')}`;
const BUILD = 'b1';
const DEP1 = 'aaaa1111';
const DEP2 = 'bbbb2222';
const DEP3 = 'cccc3333';
const SAFARI = 'ios-safari';
const CHROME = 'ios-chrome';
const LINE = 'ios-line';
const PC = 'pc-chrome';

// ---------------------------------------------------------------- 所有アカウント認証の区分

describe('t16OwnerVerdict_（判定の順は設計書 §3.3 と同じ）', () => {
  const v = (owner: unknown, active: unknown, effective: unknown) =>
    ctx.t16OwnerVerdict_(owner, active, effective);
  it('所有アカウントと active と effective が同じなら ok', () => {
    expect(v(OWNER, OWNER, OWNER)).toBe('ok');
  });
  it('所有アカウントが取れない（null、空）なら owner-unknown。active が空でも owner-unknown が先', () => {
    expect(v(null, OWNER, OWNER)).toBe('owner-unknown');
    expect(v('', OWNER, OWNER)).toBe('owner-unknown');
    expect(v(null, '', OWNER)).toBe('owner-unknown');
    expect(v(undefined, '', '')).toBe('owner-unknown');
  });
  it('active が空なら active-empty。effective が違っても active-empty が先', () => {
    expect(v(OWNER, '', OWNER)).toBe('active-empty');
    expect(v(OWNER, '', OTHER)).toBe('active-empty');
    expect(v(OWNER, null, OWNER)).toBe('active-empty');
  });
  it('active と effective が違えば active-not-effective。active が所有アカウントと違っても先に返す', () => {
    expect(v(OWNER, OWNER, OTHER)).toBe('active-not-effective');
    expect(v(OWNER, OTHER, OWNER)).toBe('active-not-effective');
  });
  it('active と effective が同じで、所有アカウントと違えば active-not-owner', () => {
    expect(v(OWNER, OTHER, OTHER)).toBe('active-not-owner');
  });
  it('大文字と小文字の違うメールアドレスは、違うものとして扱う', () => {
    expect(v(OWNER, OWNER.toUpperCase(), OWNER.toUpperCase())).toBe('active-not-owner');
  });
});

describe('t16ActiveKind_', () => {
  it('所有アカウントと同じなら owner、空なら empty、ほかは other', () => {
    expect(ctx.t16ActiveKind_(OWNER, OWNER)).toBe('owner');
    expect(ctx.t16ActiveKind_(OWNER, '')).toBe('empty');
    expect(ctx.t16ActiveKind_(OWNER, null)).toBe('empty');
    expect(ctx.t16ActiveKind_(OWNER, OTHER)).toBe('other');
  });
  it('所有アカウントが取れないときも、active が空なら empty、あれば other', () => {
    expect(ctx.t16ActiveKind_(null, '')).toBe('empty');
    expect(ctx.t16ActiveKind_(null, OTHER)).toBe('other');
  });
});

// ---------------------------------------------------------------- 端末の種類

describe('t16DeviceKind_（T1-7 の deviceKind と同じ結果）', () => {
  const UA = {
    iphoneSafari:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    iphoneChrome:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1',
    iphoneLine:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.9.0',
    pcChrome:
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    pcEdge:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
    ipad: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1',
  };
  it('6つの見本で、T1-7 の deviceKind と同じ', () => {
    for (const [k, ua] of Object.entries(UA))
      expect(ctx.t16DeviceKind_(ua), k).toBe(deviceKind(ua));
  });
  it('5種類の端末に分かれる', () => {
    expect(ctx.t16DeviceKind_(UA.iphoneSafari)).toBe(SAFARI);
    expect(ctx.t16DeviceKind_(UA.iphoneChrome)).toBe(CHROME);
    expect(ctx.t16DeviceKind_(UA.iphoneLine)).toBe(LINE);
    expect(ctx.t16DeviceKind_(UA.pcChrome)).toBe(PC);
    expect(ctx.t16DeviceKind_(UA.pcEdge)).toBe('other');
    expect(ctx.t16DeviceKind_(UA.ipad)).toBe('other');
  });
  it('文字列でない値は other', () => {
    expect(ctx.t16DeviceKind_(undefined)).toBe('other');
    expect(ctx.t16DeviceKind_(null)).toBe('other');
  });
});

// ---------------------------------------------------------------- URL

describe('t16UrlKind_ と t16ToU0_', () => {
  const ID = 'AKfycbDUMMYDEPLOY1234567890';
  const exec = `https://script.google.com/macros/s/${ID}/exec`;
  it('/exec は exec、/dev は dev、null と空は none', () => {
    expect(ctx.t16UrlKind_(exec)).toBe('exec');
    expect(ctx.t16UrlKind_(`https://script.google.com/macros/s/${ID}/dev`)).toBe('dev');
    expect(ctx.t16UrlKind_(null)).toBe('none');
    expect(ctx.t16UrlKind_('')).toBe('none');
    expect(ctx.t16UrlKind_(undefined)).toBe('none');
  });
  it('/macros/u/1/、ほかのホスト、http:、引数つき、ID のない形は other', () => {
    for (const u of [
      `https://script.google.com/macros/u/1/s/${ID}/exec`,
      `https://example.com/macros/s/${ID}/exec`,
      `http://script.google.com/macros/s/${ID}/exec`,
      `${exec}?x=1`,
      'https://script.google.com/macros/s//exec',
      'not a url',
    ]) {
      expect(ctx.t16UrlKind_(u), u).toBe('other');
    }
  });
  it('exec のときだけ /macros/u/0/s/<ID>/exec に直せる', () => {
    expect(ctx.t16ToU0_(exec)).toBe(`https://script.google.com/macros/u/0/s/${ID}/exec`);
    expect(ctx.t16ToU0_(`https://script.google.com/macros/s/${ID}/dev`)).toBeNull();
    expect(ctx.t16ToU0_(null)).toBeNull();
    expect(ctx.t16ToU0_(`https://script.google.com/macros/u/1/s/${ID}/exec`)).toBeNull();
  });
  it('t16DeploymentId_ は、exec と dev の URL からデプロイの ID を取り出す。ほかは null', () => {
    expect(ctx.t16DeploymentId_(exec)).toBe(ID);
    expect(ctx.t16DeploymentId_(`https://script.google.com/macros/s/${ID}/dev`)).toBe(ID);
    expect(ctx.t16DeploymentId_(null)).toBeNull();
    expect(ctx.t16DeploymentId_('https://example.com/')).toBeNull();
  });
});

describe('t16OpenUrls_（開き方ごとの URL）', () => {
  const ID = 'AKfycbDUMMYDEPLOY1234567890';
  const exec = `https://script.google.com/macros/s/${ID}/exec`;
  const urls = () => f('t16OpenUrls_')(exec) as { c: string; f: string; url: string }[];
  it('5つを、a の plain、a の u0、b、b-def、a-def の順に作る', () => {
    expect(urls().map((u) => [u.c, u.f])).toEqual([
      ['a', 'plain'],
      ['a', 'u0'],
      ['b', 'plain'],
      ['b-def', 'u0'],
      ['a-def', 'u0'],
    ]);
  });
  it('plain は /macros/s/…/exec、u0 は /macros/u/0/s/…/exec で、引数は t16=admin、login、f だけ', () => {
    for (const u of urls()) {
      const url = new URL(u.url);
      expect(url.origin).toBe('https://script.google.com');
      expect(url.pathname).toBe(u.f === 'u0' ? `/macros/u/0/s/${ID}/exec` : `/macros/s/${ID}/exec`);
      expect([...url.searchParams.keys()].sort()).toEqual(['f', 'login', 't16']);
      expect(url.searchParams.get('t16')).toBe('admin');
      expect(url.searchParams.get('login')).toBe(u.c);
      expect(url.searchParams.get('f')).toBe(u.f);
    }
  });
  it('GAS が予約している引数（c、sid）を使わない', () => {
    for (const u of urls()) {
      const keys = [...new URL(u.url).searchParams.keys()];
      expect(keys).not.toContain('c');
      expect(keys).not.toContain('sid');
    }
  });
  it('exec でない URL からは作らない', () => {
    expect(f('t16OpenUrls_')(`https://script.google.com/macros/s/${ID}/dev`)).toEqual([]);
    expect(f('t16OpenUrls_')(null)).toEqual([]);
  });
});

describe('t16ExtractFileId_', () => {
  const ID = 'DUMMYFILEID_abc-123';
  it('ドライブのファイルの URL（file、document、?id=）と ID そのものから ID を取り出す', () => {
    for (const t of [
      `https://drive.google.com/file/d/${ID}/view?usp=sharing`,
      `https://docs.google.com/document/d/${ID}/edit`,
      `https://drive.google.com/open?id=${ID}`,
      ID,
      `  ${ID}  `,
    ]) {
      expect(ctx.t16ExtractFileId_(t), t).toBe(ID);
    }
  });
  it('合わないものは null', () => {
    for (const t of ['', '   ', 'https://example.com/', 'a b c', '<script>', null, undefined, 12]) {
      expect(ctx.t16ExtractFileId_(t), String(t)).toBeNull();
    }
  });
});

// ---------------------------------------------------------------- 権限の例外

describe('t16ErrorKind_', () => {
  // 文言の見本。本物の文言は、開発者の確認（D4）で分かる
  const denied = [
    'Exception: No item with the given ID could be found, or you do not have permission to access it.',
    'GoogleJsonResponseException: API call to drive.files.get failed with error: File not found: abc',
    'Exception: Request had insufficient authentication scopes.',
    'Exception: Access denied: DriveApp.',
  ];
  const other = [
    'Exception: Service invoked too many times for one day: drive.',
    'TypeError: x is not a function',
    'Exception: 接続できません',
    '',
  ];
  it('権限がないことを表す例外は denied', () => {
    for (const m of denied) expect(ctx.t16ErrorKind_(m), m).toBe('denied');
  });
  it('Required permissions を含む例外（その方法そのものを呼ぶ許可がない）は error', () => {
    const m =
      'Exception: You do not have permission to call DriveApp.getFileById. Required permissions: https://www.googleapis.com/auth/drive';
    expect(ctx.t16ErrorKind_(m)).toBe('error');
  });
  it('ほかの例外は error', () => {
    for (const m of other) expect(ctx.t16ErrorKind_(m), m).toBe('error');
  });
});

// ---------------------------------------------------------------- 引数の検証

describe('t16ParseAdminArg_ と t16ParsePhotoArg_', () => {
  const admin = (body: unknown) =>
    f('t16ParseAdminArg_')(typeof body === 'string' ? body : JSON.stringify(body));
  const photo = (body: unknown) =>
    f('t16ParsePhotoArg_')(typeof body === 'string' ? body : JSON.stringify(body));
  it('vid が16字ちょうどなら受け付け、15字なら拒否する', () => {
    expect(admin({ vid: 'a'.repeat(16) })).toMatchObject({ ok: true, vid: 'a'.repeat(16) });
    expect(admin({ vid: 'a'.repeat(15) }).ok).toBe(false);
    expect(admin({ vid: 'a'.repeat(64) }).ok).toBe(true);
    expect(admin({ vid: 'a'.repeat(65) }).ok).toBe(false);
  });
  it('記号を含む vid、数値、vid なしを拒否する', () => {
    for (const vid of ['vid-000000000<1>', 'vid-0000000000 01', 'vid-000000000/01', 123, null]) {
      expect(admin({ vid }).ok, String(vid)).toBe(false);
    }
    expect(admin({}).ok).toBe(false);
  });
  it('JSON でない本文、配列、null、数値、文字列でない引数を拒否する', () => {
    for (const body of ['not json', '', '[1,2]', 'null', '12', '"x"']) {
      expect(admin(body).ok, body).toBe(false);
      expect(photo(body).ok, body).toBe(false);
    }
    for (const v of [undefined, null, 12, {}, ['x'], true]) {
      expect(f('t16ParseAdminArg_')(v).ok, String(v)).toBe(false);
      expect(f('t16ParsePhotoArg_')(v).ok, String(v)).toBe(false);
    }
  });
  it('__proto__ と constructor を拒否する', () => {
    for (const k of ['__proto__', 'constructor']) {
      expect(admin({ vid: k }).ok, k).toBe(false);
      expect(photo({ file: k }).ok, k).toBe(false);
    }
  });
  it('t16PhotoData の file は driveapp と advanced だけ', () => {
    expect(photo({ file: 'driveapp' })).toMatchObject({ ok: true, file: 'driveapp' });
    expect(photo({ file: 'advanced' })).toMatchObject({ ok: true, file: 'advanced' });
    for (const file of ['', 'other', 'toString', 'DriveApp', 1, null]) {
      expect(photo({ file }).ok, String(file)).toBe(false);
    }
    expect(photo({}).ok).toBe(false);
  });
});

describe('t16ParseReport_（画面の事実の検証）', () => {
  const fact = (over: Record<string, unknown> = {}) => ({
    fact: 'client',
    value: 'value',
    detail: '',
    ...over,
  });
  const body = (facts: unknown, over: Record<string, unknown> = {}) => ({
    vid: VID(1),
    build: BUILD,
    c: 'a',
    f: 'plain',
    facts,
    ...over,
  });
  const parse = (b: unknown) => f('t16ParseReport_')(typeof b === 'string' ? b : JSON.stringify(b));
  const photoFact = (over: Record<string, unknown> = {}) =>
    fact({
      fact: 'photo',
      value: 'load',
      detail: JSON.stringify({
        file: 'driveapp',
        method: 'lh3',
        referrer: 'default',
        width: 64,
        ...over,
      }),
    });

  it('正しい事実を、検証した記録にして返す。ua は端末の種類をサーバーが決める', () => {
    const ua =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
    const r = parse(
      body([
        fact({ fact: 'ua', value: '', detail: ua }),
        fact(),
        fact({ fact: 'guidance', value: 'shown' }),
        photoFact(),
      ]),
    );
    expect(r.ok).toBe(true);
    expect(r.records).toHaveLength(4);
    for (const rec of r.records) {
      expect(rec).toMatchObject({ vid: VID(1), build: BUILD, c: 'a', f: 'plain' });
    }
    expect(r.records[0]).toMatchObject({ fact: 'ua', value: SAFARI });
    expect(r.records.map((x: any) => x.fact)).toEqual(['ua', 'client', 'guidance', 'photo']);
  });
  it('一覧にない事実（__proto__ と constructor を含む）と、一覧にない値を拒否する', () => {
    for (const fc of ['unknown', '__proto__', 'constructor', 'doget', 'admincall', '']) {
      expect(parse(body([fact({ fact: fc })])).ok, fc).toBe(false);
    }
    expect(parse(body([fact({ value: 'ok' })])).ok).toBe(false);
    expect(parse(body([fact({ fact: 'guidance', value: 'yes' })])).ok).toBe(false);
    expect(parse(body([photoFact()])).ok).toBe(true);
    expect(parse(body([fact({ fact: 'photo', value: 'ok', detail: '{}' })])).ok).toBe(false);
  });
  it('photo の詳細は、file、method、referrer が一覧の中の JSON でなければ拒否する', () => {
    expect(parse(body([photoFact({ method: 'data' })])).ok).toBe(true);
    expect(parse(body([photoFact({ referrer: 'none' })])).ok).toBe(true);
    expect(parse(body([photoFact({ method: 'other' })])).ok).toBe(false);
    expect(parse(body([photoFact({ file: 'x' })])).ok).toBe(false);
    expect(parse(body([photoFact({ referrer: 'x' })])).ok).toBe(false);
    expect(parse(body([fact({ fact: 'photo', value: 'load', detail: 'not json' })])).ok).toBe(
      false,
    );
  });
  it('長すぎる値と詳細を拒否する（切らない）', () => {
    expect(parse(body([fact({ detail: 'x'.repeat(1000) })])).ok).toBe(true);
    expect(parse(body([fact({ detail: 'x'.repeat(1001) })])).ok).toBe(false);
    expect(parse(body([fact({ value: 'v'.repeat(201) })])).ok).toBe(false);
  });
  it('事実は40件ちょうどなら受け付け、41件なら拒否する', () => {
    expect(parse(body(Array.from({ length: 40 }, () => fact()))).ok).toBe(true);
    expect(parse(body(Array.from({ length: 41 }, () => fact()))).ok).toBe(false);
  });
  it('1つでも拒否するものがあれば、どの行も返さない', () => {
    const r = parse(body([fact(), fact(), fact({ fact: 'unknown' })]));
    expect(r.ok).toBe(false);
    expect(r.records ?? []).toEqual([]);
  });
  it('facts が配列でない、vid が短い、build が合わない、本文が JSON でないものを拒否する', () => {
    expect(parse(body({ fact: 'client' })).ok).toBe(false);
    expect(parse(body('x')).ok).toBe(false);
    expect(parse(body([fact()], { vid: 'short' })).ok).toBe(false);
    expect(parse(body([fact()], { build: 'b 1' })).ok).toBe(false);
    expect(parse(body([fact()], { build: '' })).ok).toBe(false);
    for (const raw of ['not json', '[]', 'null', '12']) expect(parse(raw).ok, raw).toBe(false);
    for (const v of [undefined, null, 12, {}, ['x']])
      expect(f('t16ParseReport_')(v).ok).toBe(false);
  });
  it('一覧にない開き方と URL の形は、none と plain にする', () => {
    const r = parse(body([fact()], { c: 'zzz', f: '../x' }));
    expect(r.ok).toBe(true);
    expect(r.records[0]).toMatchObject({ c: 'none', f: 'plain' });
  });
  it('詳細のメールアドレスを伏せ、URL をホスト名だけにする', () => {
    const r = parse(
      body([
        fact({ detail: 'failed for someone.dummy@example.com at https://a.example/p?q=secret' }),
      ]),
    );
    const d: string = r.records[0].detail;
    expect(d).not.toContain('someone.dummy');
    expect(d).not.toContain('@');
    expect(d).toContain('a.example');
    expect(d).not.toContain('secret');
  });
});

describe('t16Mask_', () => {
  it('メールアドレスを伏せる', () => {
    const out = ctx.t16Mask_('連絡先 someone.dummy@example.com まで');
    expect(out).not.toContain('someone.dummy');
    expect(out).not.toContain('@');
    expect(out).toContain('連絡先');
  });
  it('URL をホスト名だけにする（パスと引数を残さない）', () => {
    const out = ctx.t16Mask_('https://script.google.com/macros/s/AKfyDUMMY123/exec?x=secret#frag');
    expect(out).toContain('script.google.com');
    expect(out).not.toContain('macros');
    expect(out).not.toContain('AKfyDUMMY123');
    expect(out).not.toContain('secret');
  });
  it('JSON の中の URL とメールアドレスを伏せても、JSON として読め、ほかの値が残る', () => {
    const masked = ctx.t16Mask_(
      '{"n":1,"error":"see https://x.example/a?q=1 and a.b@example.com","file":"driveapp"}',
    );
    const parsed = JSON.parse(masked);
    expect(parsed.n).toBe(1);
    expect(parsed.file).toBe('driveapp');
    expect(parsed.error).toContain('x.example');
    expect(masked).not.toContain('/a?q=1');
    expect(masked).not.toContain('a.b@');
  });
  it('どちらもない文字列は、そのまま返す', () => {
    expect(ctx.t16Mask_('Mozilla/5.0 (iPhone)')).toBe('Mozilla/5.0 (iPhone)');
  });
});

// ---------------------------------------------------------------- t16Summarize_

type Row = string[];
const row = (
  source: 'server' | 'page',
  vid: string,
  c: string,
  fl: string,
  fact: string,
  value: string,
  detail: unknown = '',
  build = BUILD,
): Row => [
  '2026-01-01 09:00:00',
  source,
  build,
  vid,
  c,
  fl,
  fact,
  value,
  typeof detail === 'string' ? detail : JSON.stringify(detail),
];
const setupRow = (build = BUILD): Row => row('server', '', 'none', 'plain', 'setup', '', '', build);

interface V {
  n: number;
  c: string;
  f?: string;
  device: string;
  // 所有アカウント認証の区分。null なら admincall の行がない
  admin?: string | null;
  client?: string | null;
  guidance?: string | null;
  dep?: string;
  build?: string;
}
// 1回の開き方の行（doget、geturl（doget）、ua、admincall、client、guidance）
function visit(v: V): Row[] {
  const fl = v.f ?? 'plain';
  const b = v.build ?? BUILD;
  const admin = v.admin === undefined ? 'ok' : v.admin;
  const out: Row[] = [
    row(
      'server',
      VID(v.n),
      v.c,
      fl,
      'doget',
      admin ?? 'ok',
      { active: 'owner', effectiveIsOwner: true },
      b,
    ),
  ];
  if (v.dep) {
    out.push(
      row(
        'server',
        VID(v.n),
        v.c,
        fl,
        'geturl',
        'exec',
        { from: 'doget', dep: v.dep, u0: true },
        b,
      ),
    );
  }
  out.push(row('page', VID(v.n), v.c, fl, 'ua', v.device, 'Mozilla/5.0 (dummy)', b));
  if (admin !== null) {
    out.push(
      row(
        'server',
        VID(v.n),
        v.c,
        fl,
        'admincall',
        admin,
        { active: 'owner', effectiveIsOwner: true },
        b,
      ),
    );
  }
  const client =
    v.client === undefined
      ? admin === null
        ? 'failure'
        : admin === 'ok'
          ? 'value'
          : 'rejected'
      : v.client;
  if (client !== null) out.push(row('page', VID(v.n), v.c, fl, 'client', client, '', b));
  const guidance = v.guidance === undefined ? (admin === 'ok' ? 'none' : 'shown') : v.guidance;
  if (guidance !== null) out.push(row('page', VID(v.n), v.c, fl, 'guidance', guidance, '', b));
  return out;
}
const photoRow = (
  n: number,
  c: string,
  method: string,
  result: string,
  over: Record<string, unknown> = {},
): Row =>
  row('page', VID(n), c, 'plain', 'photo', result, {
    file: 'driveapp',
    method,
    referrer: 'default',
    width: 64,
    ...over,
  });
const driveRow = (fact: string, value: string, detail: Record<string, unknown>): Row =>
  row('server', '', 'none', 'plain', fact, value, detail);
const menuUrl = (kind: string, dep?: string, u0 = true): Row =>
  row('server', '', 'none', 'plain', 'geturl', kind, { from: 'menu', dep, u0 });

const summarize = (rows: Row[]) => f('t16Summarize_')(rows);
const seen = new Set<string>();
// 判定の名前は、DESIGN.md の表の、そのシナリオの n 番目（表に書いた順）を引く
const expectVerdict = (s: any, scenario: string, index: number) => {
  const verdict = verdictsOf(scenario)[index]!;
  expect(verdict, `${scenario} の ${index} 番目の判定が表にある`).toBeDefined();
  const r = s.results.find((x: any) => x.scenario === scenario);
  expect(r, scenario).toBeDefined();
  expect(r.verdict, scenario).toBe(verdict);
  expect(r.impact).toBe(designImpact(scenario, verdict));
  seen.add(`${scenario}/${verdict}`);
};
const expectUnknown = (s: any, scenario: string) => {
  const r = s.results.find((x: any) => x.scenario === scenario);
  expect(r, scenario).toBeDefined();
  expect(r.verdict, scenario).toBe('確認していない');
  expect(r.impact).toBe('');
  expect(r.basis, scenario).not.toBe('');
};
// 行の配列、または、訪問ごとの行の配列の配列を並べる
const withSetup = (...groups: (Row[] | Row[][])[]): Row[] => [
  setupRow(),
  ...groups.flatMap((g) => (Array.isArray(g[0]?.[0]) ? (g as Row[][]).flat() : (g as Row[]))),
];

describe('t16Summarize_ の全体', () => {
  it('行がないときは、すべてのシナリオが「確認していない」で、足りない事実を basis に出す', () => {
    const s = summarize([]);
    expect(s.build).toBe('');
    expect(s.droppedRows).toBe(0);
    expect(s.results.map((r: any) => r.scenario).sort()).toEqual([...designScenarios()].sort());
    for (const sc of designScenarios()) expectUnknown(s, sc);
  });
  it('判定を出すシナリオの一覧が、DESIGN.md の §2.2 の表のシナリオと同じ', () => {
    const s = summarize(withSetup(visit({ n: 1, c: 'a', device: SAFARI })));
    expect(s.results.map((r: any) => r.scenario).sort()).toEqual([...designScenarios()].sort());
  });
  it('最後の準備の後で、その行と同じビルドの行だけを使い、外した行の数を出す', () => {
    const oldVisit1 = visit({ n: 1, c: 'a', device: SAFARI, admin: 'active-empty', build: 'old1' });
    const oldVisit3 = visit({ n: 3, c: 'a', device: SAFARI, admin: 'active-empty', build: 'old1' });
    const rows = [
      setupRow('old1'),
      ...oldVisit1,
      setupRow('b2'),
      ...visit({ n: 2, c: 'a', device: SAFARI, admin: 'ok', build: 'b2' }),
      ...oldVisit3,
    ];
    const s = summarize(rows);
    expect(s.build).toBe('b2');
    // 外すのは、最後の準備より前の行（古い準備の行と訪問）と、あとから届いた別のビルドの行
    expect(s.droppedRows).toBe(1 + oldVisit1.length + oldVisit3.length);
    expectVerdict(s, 'A1', 0);
  });
  it('準備の行がないときは、すべての行を外し、すべて「確認していない」', () => {
    const rows = visit({ n: 1, c: 'a', device: SAFARI });
    const s = summarize(rows);
    expect(s.droppedRows).toBe(rows.length);
    expectUnknown(s, 'A1');
  });
  it('visits は vid を出さず、doget と admincall は区分を出す', () => {
    const s = summarize(withSetup(visit({ n: 1, c: 'b', device: PC, admin: 'active-empty' })));
    expect(s.visits).toHaveLength(1);
    const v = s.visits[0];
    expect(v).toMatchObject({
      c: 'b',
      f: 'plain',
      device: PC,
      admincall: 'active-empty',
      client: 'rejected',
      guidance: 'shown',
    });
    expect(JSON.stringify(s)).not.toContain(VID(1));
  });
  it('photos、drive、urls に、事実を並べる', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'b', device: PC }),
        [photoRow(1, 'b', 'lh3', 'load')],
        [driveRow('drive.create', 'ok', { method: 'driveapp' })],
        [driveRow('drive.other', 'denied', { target: 'manual', method: 'driveapp', error: 'x' })],
        [menuUrl('exec', DEP1)],
      ),
    );
    expect(s.photos[0]).toMatchObject({
      c: 'b',
      device: PC,
      file: 'driveapp',
      method: 'lh3',
      referrer: 'default',
      result: 'load',
      width: 64,
    });
    expect(s.drive.map((d: any) => d.fact)).toEqual(['drive.create', 'drive.other']);
    expect(s.drive[1]).toMatchObject({ target: 'manual', method: 'driveapp', value: 'denied' });
    expect(s.urls[0]).toMatchObject({ from: 'menu', kind: 'exec', dep: DEP1, u0: true });
  });
});

describe('A1 iPhone の Safari で全員のデプロイから認証が通る', () => {
  it('すべての訪問で admincall が ok なら 通る', () => {
    const s = summarize(
      withSetup(visit({ n: 1, c: 'a', device: SAFARI }), visit({ n: 2, c: 'a', device: SAFARI })),
    );
    expectVerdict(s, 'A1', 0);
  });
  it('すべての訪問で ok でないか呼べなかったなら 通らない', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'a', device: SAFARI, admin: 'active-empty' }),
        visit({ n: 2, c: 'a', device: SAFARI, admin: null, client: 'timeout' }),
      ),
    );
    expectVerdict(s, 'A1', 1);
  });
  it('ok とそれ以外が混ざれば 回によって違う', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'a', device: SAFARI }),
        visit({ n: 2, c: 'a', device: SAFARI, admin: 'active-empty' }),
      ),
    );
    expectVerdict(s, 'A1', 2);
  });
  it('plain 以外の訪問、Safari 以外の訪問は数えない。訪問がなければ確認していない', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'a', f: 'u0', device: SAFARI }),
        visit({ n: 2, c: 'a', device: CHROME }),
        visit({ n: 3, c: 'b', device: SAFARI, admin: 'active-empty' }),
      ),
    );
    expectUnknown(s, 'A1');
  });
  it('呼べなかった（client が failure でも admincall の行がある）訪問は、admincall の区分で数える', () => {
    const s = summarize(
      withSetup(visit({ n: 1, c: 'a', device: SAFARI, admin: 'ok', client: 'failure' })),
    );
    expectVerdict(s, 'A1', 0);
  });
});

describe('A1-u0 iPhone の Safari で /u/0/ の形の URL', () => {
  it('開けて、すべてで ok なら 開けて通る', () => {
    expectVerdict(
      summarize(withSetup(visit({ n: 1, c: 'a', f: 'u0', device: SAFARI }))),
      'A1-u0',
      0,
    );
  });
  it('開けたが ok でない回があれば 開けたが通らない', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'a', f: 'u0', device: SAFARI }),
        visit({ n: 2, c: 'a', f: 'u0', device: SAFARI, admin: 'active-not-effective' }),
      ),
    );
    expectVerdict(s, 'A1-u0', 1);
  });
  it('訪問がなければ確認していない', () => {
    expectUnknown(summarize(withSetup(visit({ n: 1, c: 'a', device: SAFARI }))), 'A1-u0');
  });
});

describe('A1-chrome iPhone の Chrome で全員のデプロイから認証が通る', () => {
  it('すべてで ok なら 通る', () => {
    expectVerdict(summarize(withSetup(visit({ n: 1, c: 'a', device: CHROME }))), 'A1-chrome', 0);
  });
  it('ok でない回があれば 通らない', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'a', device: CHROME }),
        visit({ n: 2, c: 'a', device: CHROME, admin: 'active-empty' }),
      ),
    );
    expectVerdict(s, 'A1-chrome', 1);
  });
  it('訪問がなければ確認していない', () => {
    expectUnknown(summarize(withSetup(visit({ n: 1, c: 'a', device: SAFARI }))), 'A1-chrome');
  });
});

describe('A2 A でないアカウントでは拒否される', () => {
  it('c が b の訪問のすべてで、admincall が ok でなく client が rejected なら 拒否される', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'b', device: PC, admin: 'active-empty' }),
        visit({ n: 2, c: 'b', device: PC, admin: 'active-not-owner' }),
      ),
    );
    expectVerdict(s, 'A2', 0);
  });
  it('c が b の訪問に ok の回があれば 通ってしまう', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'b', device: PC, admin: 'active-empty' }),
        visit({ n: 2, c: 'b', device: PC }),
      ),
    );
    expectVerdict(s, 'A2', 1);
  });
  it('ok でなくても client が rejected でない訪問があれば 確認していない', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'b', device: PC, admin: 'active-empty' }),
        visit({ n: 2, c: 'b', device: PC, admin: 'active-empty', client: 'failure' }),
      ),
    );
    expectUnknown(s, 'A2');
  });
  it('訪問がなければ確認していない', () => {
    expectUnknown(summarize(withSetup(visit({ n: 1, c: 'a', device: SAFARI }))), 'A2');
  });
});

describe('A3、A5 A が既定の複数ログイン（a-def、u0）', () => {
  it('A3: doget の行があれば 開ける', () => {
    expectVerdict(summarize(withSetup(visit({ n: 1, c: 'a-def', f: 'u0', device: PC }))), 'A3', 0);
  });
  it('A3: 訪問がなければ確認していない', () => {
    expectUnknown(summarize(withSetup(visit({ n: 1, c: 'a', device: SAFARI }))), 'A3');
  });
  it('A5: すべてで ok なら 通る', () => {
    expectVerdict(summarize(withSetup(visit({ n: 1, c: 'a-def', f: 'u0', device: PC }))), 'A5', 0);
  });
  it('A5: ok でない回があれば 通らない', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'a-def', f: 'u0', device: PC }),
        visit({ n: 2, c: 'a-def', f: 'u0', device: PC, admin: 'active-empty' }),
      ),
    );
    expectVerdict(s, 'A5', 1);
  });
  it('A5: 訪問がなければ確認していない', () => {
    expectUnknown(summarize(withSetup(visit({ n: 1, c: 'a', device: SAFARI }))), 'A5');
  });
});

describe('A4 B が既定の複数ログインで案内を出せる（b-def、u0）', () => {
  it('ok でなく、guidance が shown なら 案内を出せる', () => {
    const s = summarize(
      withSetup(visit({ n: 1, c: 'b-def', f: 'u0', device: PC, admin: 'active-not-owner' })),
    );
    expectVerdict(s, 'A4', 0);
  });
  it('ok の回があれば 通ってしまう', () => {
    expectVerdict(summarize(withSetup(visit({ n: 1, c: 'b-def', f: 'u0', device: PC }))), 'A4', 1);
  });
  it('ok でなくても guidance が shown でなければ 確認していない', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'b-def', f: 'u0', device: PC, admin: 'active-empty', guidance: 'none' }),
      ),
    );
    expectUnknown(s, 'A4');
  });
  it('訪問がなければ確認していない', () => {
    expectUnknown(summarize(withSetup(visit({ n: 1, c: 'a', device: SAFARI }))), 'A4');
  });
});

describe('A6 LINE の中のブラウザで開く', () => {
  it('ok でないか呼べなかった回で、guidance が shown なら 通らず、案内を出せる', () => {
    const s = summarize(
      withSetup(
        visit({ n: 1, c: 'none', device: LINE, admin: 'active-empty' }),
        visit({ n: 2, c: 'none', device: LINE, admin: null, client: 'failure' }),
      ),
    );
    expectVerdict(s, 'A6', 0);
  });
  it('すべての訪問で ok なら 通る', () => {
    expectVerdict(summarize(withSetup(visit({ n: 1, c: 'a', device: LINE }))), 'A6', 1);
  });
  it('訪問がなければ確認していない', () => {
    expectUnknown(summarize(withSetup(visit({ n: 1, c: 'a', device: SAFARI }))), 'A6');
  });
});

describe('G1 メニューから呼んだ getUrl', () => {
  const visits = () => [
    visit({ n: 1, c: 'a', device: SAFARI, dep: DEP1 }),
    visit({ n: 2, c: 'b', device: PC, dep: DEP1, admin: 'active-empty' }),
  ];
  it('exec で、デプロイの印が訪問の印と同じなら 使うデプロイの /exec', () => {
    expectVerdict(summarize(withSetup(visits(), [menuUrl('exec', DEP1)])), 'G1', 0);
  });
  it('exec で、デプロイの印が違えば 別のデプロイの /exec', () => {
    expectVerdict(summarize(withSetup(visits(), [menuUrl('exec', DEP2)])), 'G1', 1);
  });
  it('dev か none なら /dev か空', () => {
    expectVerdict(summarize(withSetup(visits(), [menuUrl('dev', DEP1)])), 'G1', 2);
    expectVerdict(summarize(withSetup(visits(), [menuUrl('none')])), 'G1', 2);
  });
  it('other ならほかの形', () => {
    expectVerdict(summarize(withSetup(visits(), [menuUrl('other', undefined, false)])), 'G1', 3);
  });
  it('最初の menu の geturl を使う（後の行は使わない）', () => {
    expectVerdict(summarize(withSetup(visits(), [menuUrl('exec', DEP1), menuUrl('dev')])), 'G1', 0);
  });
  it('menu の geturl の行がないか、比べる訪問の印がなければ確認していない', () => {
    expectUnknown(summarize(withSetup(visits())), 'G1');
    expectUnknown(summarize(withSetup([menuUrl('exec', DEP1)])), 'G1');
  });
});

describe('G2 デプロイが2つのときの getUrl', () => {
  const none = (dep: string) => visit({ n: 9, c: 'none', device: PC, dep, admin: 'active-empty' });
  it('その後の menu の印が1つ目と同じなら 1つ目を返す', () => {
    const s = summarize(withSetup([menuUrl('exec', DEP1)], none(DEP2), [menuUrl('exec', DEP1)]));
    expectVerdict(s, 'G2', 0);
  });
  it('その後の menu の印が none の訪問の印と同じなら 2つ目を返す', () => {
    const s = summarize(withSetup([menuUrl('exec', DEP1)], none(DEP2), [menuUrl('exec', DEP2)]));
    expectVerdict(s, 'G2', 1);
  });
  it('どちらとも違うか、exec でなければ ほかの値', () => {
    expectVerdict(
      summarize(withSetup([menuUrl('exec', DEP1)], none(DEP2), [menuUrl('exec', DEP3)])),
      'G2',
      2,
    );
    expectVerdict(
      summarize(withSetup([menuUrl('exec', DEP1)], none(DEP2), [menuUrl('dev', DEP1)])),
      'G2',
      2,
    );
  });
  it('1つ目と同じ印の none の訪問が先にあっても、印が違う最初の訪問を2つ目の訪問にして判定する', () => {
    const same = visit({ n: 8, c: 'none', device: PC, dep: DEP1, admin: 'active-empty' });
    const s = summarize(
      withSetup([menuUrl('exec', DEP1)], same, none(DEP2), [menuUrl('exec', DEP2)]),
    );
    expectVerdict(s, 'G2', 1);
  });
  it('none の訪問の前の menu の行は、「その後」に数えない。行がなければ確認していない', () => {
    expectUnknown(summarize(withSetup([menuUrl('exec', DEP1)], none(DEP2))), 'G2');
    expectUnknown(summarize(withSetup([menuUrl('exec', DEP1)])), 'G2');
  });
});

describe('D1、D2、D-share 作る、公開する', () => {
  const create = (method: string, value: string) =>
    driveRow('drive.create', value, {
      method,
      ...(value === 'error' ? { error: 'Exception: x' } : {}),
    });
  const share = (method: string, value: string) => driveRow('drive.share', value, { method });
  it('D1: driveapp の drive.create が ok なら 作れる、error なら 作れない', () => {
    expectVerdict(summarize(withSetup([create('driveapp', 'ok')])), 'D1', 0);
    expectVerdict(summarize(withSetup([create('driveapp', 'error')])), 'D1', 1);
    expectUnknown(summarize(withSetup([create('advanced', 'ok')])), 'D1');
  });
  it('D2: advanced の drive.create が ok なら 作れる、error なら 作れない', () => {
    expectVerdict(summarize(withSetup([create('advanced', 'ok')])), 'D2', 0);
    expectVerdict(summarize(withSetup([create('advanced', 'error')])), 'D2', 1);
    expectUnknown(summarize(withSetup([create('driveapp', 'ok')])), 'D2');
  });
  it('D-share: 作れた方法のどれかで ok なら 公開できる', () => {
    const s = summarize(
      withSetup([
        create('driveapp', 'ok'),
        create('advanced', 'ok'),
        share('driveapp', 'error'),
        share('advanced', 'ok'),
      ]),
    );
    expectVerdict(s, 'D-share', 0);
  });
  it('D-share: すべてで error なら 公開できない', () => {
    const s = summarize(withSetup([create('driveapp', 'ok'), share('driveapp', 'error')]));
    expectVerdict(s, 'D-share', 1);
  });
  it('D-share: drive.share の行がなければ確認していない', () => {
    expectUnknown(summarize(withSetup([create('driveapp', 'error')])), 'D-share');
  });
});

describe('D3 写真をアプリに出せる', () => {
  // 対象は、c が b の訪問、端末 ios-safari と ios-line の訪問。訪問ごとに、その方法の load が1つ以上あること
  const visits = () => [
    visit({ n: 1, c: 'b', device: PC, admin: 'active-empty' }),
    visit({ n: 2, c: 'a', device: SAFARI }),
    visit({ n: 3, c: 'none', device: LINE, admin: 'active-empty' }),
  ];
  const allLoad = (method: string) => [
    photoRow(1, 'b', method, 'load'),
    photoRow(2, 'a', method, 'load'),
    photoRow(3, 'none', method, 'load'),
  ];
  it('公開リンクの方法のどれかが、対象の訪問のすべてで load なら 公開リンクで出せる', () => {
    expectVerdict(summarize(withSetup(visits(), allLoad('thumbnail'))), 'D3', 0);
  });
  it('公開リンクの方法が1つでも対象の訪問で load でなければ、data が load なら API で返せば出せる', () => {
    const rows = [
      ...allLoad('data'),
      photoRow(1, 'b', 'lh3', 'load'),
      photoRow(2, 'a', 'lh3', 'load'),
      photoRow(3, 'none', 'lh3', 'error'),
      photoRow(1, 'b', 'uc', 'timeout'),
    ];
    expectVerdict(summarize(withSetup(visits(), rows)), 'D3', 1);
  });
  it('どちらでもなければ 出せない', () => {
    const rows = [
      photoRow(1, 'b', 'lh3', 'error'),
      photoRow(2, 'a', 'data', 'error'),
      photoRow(3, 'none', 'uc', 'timeout'),
    ];
    expectVerdict(summarize(withSetup(visits(), rows)), 'D3', 2);
  });
  it('参照元を送らない形でも、同じ方法として数える', () => {
    const rows = allLoad('uc').map((r) => [
      ...r.slice(0, 8),
      JSON.stringify({ ...JSON.parse(r[8]!), referrer: 'none' }),
    ]);
    expectVerdict(summarize(withSetup(visits(), rows)), 'D3', 0);
  });
  it('対象の訪問の3種類（b、ios-safari、ios-line）がそろっていなければ、photo の行がすべて load でも 確認していない', () => {
    const noLine = [
      visit({ n: 1, c: 'b', device: PC, admin: 'active-empty' }),
      visit({ n: 2, c: 'a', device: SAFARI }),
    ];
    const rows = [photoRow(1, 'b', 'lh3', 'load'), photoRow(2, 'a', 'lh3', 'load')];
    expectUnknown(summarize(withSetup(noLine, rows)), 'D3');
  });
  it('対象の訪問に photo の行がない訪問があれば 確認していない', () => {
    const rows = [photoRow(1, 'b', 'lh3', 'load'), photoRow(2, 'a', 'lh3', 'load')];
    expectUnknown(summarize(withSetup(visits(), rows)), 'D3');
  });
  it('photo の行がなければ確認していない', () => {
    expectUnknown(summarize(withSetup(visits())), 'D3');
  });
});

describe('D4 このシステムが作っていないファイルを読めない', () => {
  const other = (method: string, value: string, target = 'manual') =>
    driveRow('drive.other', value, { target, method, ...(value === 'ok' ? {} : { error: 'x' }) });
  it('manual が driveapp と advanced の両方で denied なら 読めない', () => {
    expectVerdict(
      summarize(withSetup([other('driveapp', 'denied'), other('advanced', 'denied')])),
      'D4',
      0,
    );
  });
  it('manual がどちらかで ok なら 読める', () => {
    expectVerdict(
      summarize(withSetup([other('driveapp', 'denied'), other('advanced', 'ok')])),
      'D4',
      1,
    );
  });
  it('container の行は判定に使わない。manual の行がなければ確認していない', () => {
    expectUnknown(
      summarize(
        withSetup([other('driveapp', 'ok', 'container'), other('advanced', 'ok', 'container')]),
      ),
      'D4',
    );
  });
  it('片方が denied でも、もう片方の行がなければ確認していない', () => {
    expectUnknown(summarize(withSetup([other('driveapp', 'denied')])), 'D4');
  });
  it('どちらかが error（denied でない）で、ok がなければ確認していない', () => {
    expectUnknown(
      summarize(withSetup([other('driveapp', 'denied'), other('advanced', 'error')])),
      'D4',
    );
  });
});

describe('判定の表との一致', () => {
  it('表の判定（確認していない以外）を、すべてテストで出している', () => {
    const all = designVerdicts().map((v) => `${v.scenario}/${v.verdict}`);
    expect([...seen].sort()).toEqual([...new Set(all)].sort());
  });
});
