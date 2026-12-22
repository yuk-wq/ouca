// DESIGN.md §5.2 GAS を呼ぶ部分（gas/T16Main.js）のテスト。テストダブルは test/fakes.ts。
// ログの行は9列（日時、送り元、ビルド、vid、開き方、URL の形、事実、値、詳細）。
import { describe, expect, it } from 'vitest';
import {
  constOf,
  createWorld,
  DEPLOY_ID_1,
  depMark,
  EXEC_URL,
  FOREIGN_ID,
  FOREIGN_NAME,
  LOG,
  menuItems,
  OTHER,
  OWNER,
  SPREADSHEET_ID,
  type Opts,
} from './fakes';

/* eslint-disable @typescript-eslint/no-explicit-any */

const VID = (n: number) => `vid-${String(n).padStart(12, '0')}`;
const COL = { source: 1, build: 2, vid: 3, c: 4, f: 5, fact: 6, value: 7, detail: 8 };
const IOS_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

// 準備を済ませた世界を作る。Web アプリの中を再現するため、準備の後は getActiveSpreadsheet を null にする
function setup(opts: Opts = {}, prepared = true) {
  const w = createWorld(opts);
  const g = w.load(true);
  if (prepared) g.t16Setup_();
  w.setActiveNull(true);
  w.calls.length = 0;
  const rows = () => w.logRows();
  const facts = (name: string) => rows().filter((r) => r[COL.fact] === name);
  const get = (params: Record<string, string> = {}) => g.doGet({ parameter: params });
  // 引数を渡さない呼び方（既定の正しい引数）と、undefined を渡す呼び方を分ける
  const admin = (...args: unknown[]) =>
    g.t16AdminCall(...(args.length ? args : [JSON.stringify({ vid: VID(1) })]));
  const report = (arg: unknown) => g.t16Report(arg);
  const lastTemplate = () => w.templates[w.templates.length - 1]!;
  return { w, g, rows, facts, get, admin, report, lastTemplate };
}
const isLogWrite = (c: string) => c.startsWith(`appendRow:${LOG}`) || c.startsWith(`write:${LOG}!`);
const rowsText = (rows: string[][]) => rows.map((r) => r.join('\t')).join('\n');
// テストダブルのすべてのファイルの ID と名前
const fileSecrets = (w: any): string[] => [...w.files.values()].flatMap((x: any) => [x.id, x.name]);

// ---------------------------------------------------------------- doGet

describe('doGet', () => {
  it('開き方の引数（login、f）を、doget の行の開き方と URL の形に書く', () => {
    const { get, facts } = setup();
    get({ t16: 'admin', login: 'b-def', f: 'u0' });
    const r = facts('doget');
    expect(r).toHaveLength(1);
    expect(r[0]![COL.source]).toBe('server');
    expect(r[0]![COL.c]).toBe('b-def');
    expect(r[0]![COL.f]).toBe('u0');
  });
  it('予約された引数 c は、開き方として読まない（GAS は c と sid を予約している）', () => {
    const { get, facts } = setup();
    get({ t16: 'admin', c: 'b', f: 'plain' });
    expect(facts('doget')[0]![COL.c]).toBe('none');
  });
  it('一覧にない引数や、引数なしは、none と plain にする。e がなくても例外にならない', () => {
    const { g, get, facts } = setup();
    get({ login: 'zzz', f: '../x' });
    get({});
    expect(() => g.doGet()).not.toThrow();
    for (const r of facts('doget')) {
      expect(r[COL.c]).toBe('none');
      expect(r[COL.f]).toBe('plain');
    }
    expect(facts('doget')).toHaveLength(3);
  });
  it('doget の行は、所有アカウント認証の区分と、active の種類と effectiveIsOwner を書く', () => {
    const { get, facts } = setup({ active: OTHER, effective: OTHER });
    get({ login: 'b' });
    const r = facts('doget')[0]!;
    expect(r[COL.value]).toBe('active-not-owner');
    expect(JSON.parse(r[COL.detail]!)).toEqual({ active: 'other', effectiveIsOwner: false });
  });
  it('geturl の行（送り元 doget）に、種類と、デプロイの印と、/u/0/ に直せたかを書く', () => {
    const { get, facts } = setup();
    get({ login: 'a' });
    const r = facts('geturl')[0]!;
    expect(r[COL.value]).toBe('exec');
    const d = JSON.parse(r[COL.detail]!);
    expect(d.from).toBe('doget');
    expect(d.dep).toBe(depMark(DEPLOY_ID_1));
    expect(d.dep).toMatch(/^[0-9a-f]{8}$/);
    expect(d.u0).toBe(true);
  });
  it('doget と geturl の行は同じ vid。vid は16字以上64字までの英数字と - で、開くたびに変わる', () => {
    const { get, rows } = setup();
    get({ login: 'a' });
    get({ login: 'a' });
    const vids = rows()
      .filter((r) => r[COL.fact] === 'doget')
      .map((r) => r[COL.vid]!);
    expect(new Set(vids).size).toBe(2);
    for (const v of vids) expect(v).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    for (const v of vids) {
      expect(rows().filter((r) => r[COL.vid] === v && r[COL.fact] === 'geturl')).toHaveLength(1);
    }
  });
  it('すべての行に、同じビルドの ID を書く', () => {
    const { g, get, rows } = setup();
    get({ login: 'a' });
    const build = constOf(g, 'T16_BUILD');
    expect(typeof build).toBe('string');
    expect(build).not.toBe('');
    for (const r of rows()) expect(r[COL.build]).toBe(build);
  });
  it('vid とビルドの ID と公開できたファイルの ID を、テンプレートに渡す', () => {
    const { g, w, get, facts, lastTemplate } = setup();
    get({ login: 'a' });
    const vid = facts('doget')[0]![COL.vid]!;
    const dump = JSON.stringify(lastTemplate().tpl);
    expect(dump).toContain(vid);
    expect(dump).toContain(constOf(g, 'T16_BUILD'));
    const shared = [...w.files.values()].filter((x: any) => x.shared);
    expect(shared.length).toBeGreaterThan(0);
    for (const x of shared) expect(dump).toContain((x as any).id);
  });
  it('公開できなかったファイルの ID は、テンプレートに渡さない', () => {
    const { w, get, lastTemplate } = setup({ shareFails: ['driveapp'] });
    get({ login: 'a' });
    const dump = JSON.stringify(lastTemplate().tpl);
    const notShared = [...w.files.values()].filter((x: any) => !x.shared);
    expect(notShared.length).toBeGreaterThan(0);
    for (const x of notShared) expect(dump).not.toContain((x as any).id);
  });
  it('viewport を付け、ALLOWALL を使わない', () => {
    const { get, lastTemplate } = setup();
    const out = get({ login: 'a' });
    const t = lastTemplate();
    expect(t.out.metaTags).toContainEqual(['viewport', 'width=device-width, initial-scale=1']);
    expect(t.out.xFrame).not.toBe('ALLOWALL');
    expect(out).toBe(t.out);
  });
  it('t16=summary は、行を書かずに JSON を返す', () => {
    const { w, get, rows } = setup();
    get({ login: 'a' });
    const before = rows().length;
    const calls = w.calls.length;
    const out = get({ t16: 'summary' });
    expect(rows()).toHaveLength(before);
    expect(w.calls.slice(calls).filter(isLogWrite)).toEqual([]);
    expect(out.mime).toBe('JSON');
    const s = JSON.parse(out.getContent());
    expect(Object.keys(s).sort()).toEqual(
      ['build', 'droppedRows', 'drive', 'photos', 'results', 'urls', 'visits'].sort(),
    );
  });
  it('まとめにも、メールアドレス、デプロイの ID、ファイルの ID と名前を出さない', () => {
    const { w, get } = setup();
    get({ login: 'a' });
    const text = get({ t16: 'summary' }).getContent();
    for (const secret of [OWNER, DEPLOY_ID_1, SPREADSHEET_ID, ...fileSecrets(w)]) {
      expect(text, secret).not.toContain(secret);
    }
  });
  it('準備の前は、例外にならず、何かを返す（行は書かない）', () => {
    const { g, w } = setup({}, false);
    expect(() => g.doGet({ parameter: { login: 'a' } })).not.toThrow();
    expect(g.doGet({ parameter: { login: 'a' } })).toBeTruthy();
    expect(() => g.doGet({ parameter: { t16: 'summary' } })).not.toThrow();
    expect(w.sheetOf(LOG)).toBeUndefined();
  });
  it('行を書くとき、ロックを取り、flush の後に放す', () => {
    const { w, get } = setup();
    get({ login: 'a' });
    const wait = w.calls.indexOf('lock.wait');
    const firstWrite = w.calls.findIndex(isLogWrite);
    const flush = w.calls.lastIndexOf('flush');
    const release = w.calls.lastIndexOf('lock.release');
    expect(wait).toBeGreaterThanOrEqual(0);
    expect(wait).toBeLessThan(firstWrite);
    expect(flush).toBeGreaterThan(firstWrite);
    expect(release).toBeGreaterThan(flush);
  });
  it('メールアドレス、デプロイの ID、ファイルの ID と名前を、行に書かない', () => {
    const { w, get, rows } = setup({ active: OTHER });
    get({ login: 'b' });
    const text = rowsText(rows());
    for (const secret of [OWNER, OTHER, DEPLOY_ID_1, ...fileSecrets(w)]) {
      expect(text, secret).not.toContain(secret);
    }
  });
  it('書式なしテキストにしてから書く（数式にならない）', () => {
    const { w, get } = setup();
    get({ login: '=1+1', f: '=2' });
    expect(w.formulaCells).toEqual([]);
  });
});

// ---------------------------------------------------------------- t16AdminCall

describe('t16AdminCall（所有アカウント認証）', () => {
  const parse = (r: unknown) => JSON.parse(String(r));
  it('所有アカウントのときだけ、値を返す', () => {
    const { admin, facts } = setup();
    const r = parse(admin());
    expect(r.ok).toBe(true);
    expect(typeof r.value).toBe('string');
    expect(r.value).not.toBe('');
    expect(facts('admincall').map((x) => x[COL.value])).toEqual(['ok']);
  });
  const denied: [string, Opts, string][] = [
    ['active が空', { active: '' }, 'active-empty'],
    ['active と effective が違う', { active: OWNER, effective: OTHER }, 'active-not-effective'],
    ['active が所有アカウントと違う', { active: OTHER, effective: OTHER }, 'active-not-owner'],
    ['所有アカウントが取れない', { owner: null }, 'owner-unknown'],
  ];
  for (const [label, opts, verdict] of denied) {
    it(`${label}なら forbidden を返す。応答にメールアドレスも区分も入らず、admincall の行を1つ書く`, () => {
      const { admin, facts } = setup(opts);
      const raw = String(admin());
      expect(parse(raw)).toEqual({ ok: false, error: 'forbidden' });
      for (const secret of [OWNER, OTHER, verdict, 'active', 'owner']) {
        expect(raw, secret).not.toContain(secret);
      }
      const r = facts('admincall');
      expect(r).toHaveLength(1);
      expect(r[0]![COL.value]).toBe(verdict);
      expect(r[0]![COL.source]).toBe('server');
      expect(r[0]![COL.vid]).toBe(VID(1));
    });
  }
  it('行にメールアドレスを書かず、詳細に active の種類と effectiveIsOwner を書く', () => {
    const { admin, facts } = setup({ active: OTHER, effective: OTHER });
    admin();
    const r = facts('admincall')[0]!;
    expect(rowsText([r])).not.toContain(OTHER);
    expect(rowsText([r])).not.toContain(OWNER);
    expect(JSON.parse(r[COL.detail]!)).toEqual({ active: 'other', effectiveIsOwner: false });
  });
  it('文字列でない引数と、決まりに合わない vid は、行を書かずに拒否する', () => {
    const { admin, rows } = setup();
    const before = rows().length;
    for (const arg of [
      undefined,
      null,
      12,
      {},
      ['x'],
      'not json',
      '[]',
      JSON.stringify({ vid: 'short' }),
      JSON.stringify({ vid: '<script>aaaaaaaaaaaa' }),
    ]) {
      const r = parse(admin(arg));
      expect(r.ok, String(arg)).toBe(false);
      expect(r).not.toHaveProperty('value');
    }
    expect(rows()).toHaveLength(before);
  });
  it('Web アプリの中（getActiveSpreadsheet が null）でも、準備で保存した ID で行を書く', () => {
    const { w, admin, facts } = setup();
    expect(w.injected.SpreadsheetApp.getActiveSpreadsheet()).toBeNull();
    admin();
    expect(facts('admincall')).toHaveLength(1);
  });
});

// ---------------------------------------------------------------- t16Report

describe('t16Report', () => {
  const body = (facts: unknown[], over: Record<string, unknown> = {}) =>
    JSON.stringify({ vid: VID(2), build: 'b1', c: 'a', f: 'plain', facts, ...over });
  const f = (fact: string, value: string, detail = '') => ({ fact, value, detail });

  it('検証した事実を、送り元 page の行に書く。端末の種類はサーバーが決める', () => {
    const { report, rows } = setup();
    report(
      body([
        f('ua', '', IOS_SAFARI_UA),
        f('client', 'value'),
        f('guidance', 'none'),
        f(
          'photo',
          'load',
          JSON.stringify({ file: 'driveapp', method: 'lh3', referrer: 'default', width: 64 }),
        ),
      ]),
    );
    const r = rows().filter((x) => x[COL.vid] === VID(2));
    expect(r.map((x) => x[COL.fact])).toEqual(['ua', 'client', 'guidance', 'photo']);
    for (const x of r) {
      expect(x[COL.source]).toBe('page');
      expect(x[COL.build]).toBe('b1');
      expect(x[COL.c]).toBe('a');
      expect(x[COL.f]).toBe('plain');
    }
    expect(r[0]![COL.value]).toBe('ios-safari');
    expect(r[0]![COL.detail]).toBe(IOS_SAFARI_UA);
  });
  it('1つでも拒否するものがあれば、どの行も書かない', () => {
    const { w, report, rows } = setup();
    const before = rows().length;
    report(body([f('client', 'value'), f('unknown', 'x')]));
    expect(rows()).toHaveLength(before);
    expect(w.calls.filter(isLogWrite)).toEqual([]);
  });
  it('文字列でない引数、JSON でない本文、41件の事実を、行を書かずに拒否する', () => {
    const { report, rows } = setup();
    const before = rows().length;
    for (const arg of [
      undefined,
      null,
      5,
      {},
      ['x'],
      'not json',
      body(Array.from({ length: 41 }, () => f('client', 'value'))),
    ]) {
      expect(() => report(arg), String(arg)).not.toThrow();
    }
    expect(rows()).toHaveLength(before);
  });
  it('事実が40件ちょうどなら、40行を書く', () => {
    const { report, rows } = setup();
    const before = rows().length;
    report(body(Array.from({ length: 40 }, () => f('client', 'value'))));
    expect(rows()).toHaveLength(before + 40);
  });
  it('詳細のメールアドレスを伏せ、URL をホスト名だけにして書く', () => {
    const { report, rows } = setup();
    report(
      body([f('client', 'failure', 'x someone.dummy@example.com https://a.example/p?q=secret')]),
    );
    const text = rowsText(rows());
    expect(text).not.toContain('someone.dummy');
    expect(text).not.toContain('secret');
    expect(text).toContain('a.example');
  });
  it('列全体の書式が新しい行に効かなくても、数式になる値を書式なしテキストのセルとして書く', () => {
    const { w, report, rows } = setup();
    // 準備の列全体の書式を外し、書く範囲そのものの書式で数式にならないことを確かめる
    w.sheetOf(LOG).textCols.clear();
    report(body([f('client', 'failure', '=1+1')]));
    expect(rows().some((r) => r[COL.detail] === '=1+1')).toBe(true);
    expect(w.formulaCells).toEqual([]);
  });
  it('ロックを取り、flush の後に放す', () => {
    const { w, report } = setup();
    report(body([f('client', 'value')]));
    const firstWrite = w.calls.findIndex(isLogWrite);
    expect(w.calls.indexOf('lock.wait')).toBeLessThan(firstWrite);
    expect(w.calls.lastIndexOf('flush')).toBeGreaterThan(firstWrite);
    expect(w.calls.lastIndexOf('lock.release')).toBeGreaterThan(w.calls.lastIndexOf('flush'));
  });
});

// ---------------------------------------------------------------- t16PhotoData

describe('t16PhotoData', () => {
  const photo = (g: any, file: unknown) => String(g.t16PhotoData(JSON.stringify({ file })));
  const PREFIX = 'data:image/png;base64,';
  it('作れたファイルを、data:image/png;base64, で返す。中身は PNG', () => {
    const { g } = setup();
    for (const file of ['driveapp', 'advanced']) {
      const r = photo(g, file);
      const i = r.indexOf(PREFIX);
      expect(i, file).toBeGreaterThanOrEqual(0);
      const b64 = r.slice(i + PREFIX.length).match(/^[A-Za-z0-9+/=]+/)![0];
      expect([...Buffer.from(b64, 'base64').subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }
  });
  it('作れたファイルなら、公開できなくても返す', () => {
    const { g } = setup({ shareFails: ['driveapp', 'advanced'] });
    expect(photo(g, 'driveapp')).toContain(PREFIX);
    expect(photo(g, 'advanced')).toContain(PREFIX);
  });
  it('作れなかったファイル、準備の前、決まりに合わない引数でも、返さずに例外にならない', () => {
    const failing = setup({ createFails: ['advanced'] });
    expect(photo(failing.g, 'advanced')).not.toContain('data:');
    const before = setup({}, false);
    expect(photo(before.g, 'driveapp')).not.toContain('data:');
    const { g } = setup();
    for (const arg of [
      undefined,
      null,
      5,
      {},
      'not json',
      JSON.stringify({ file: 'other' }),
      JSON.stringify({ file: '__proto__' }),
    ]) {
      expect(String(g.t16PhotoData(arg)), String(arg)).not.toContain('data:');
    }
  });
});

// ---------------------------------------------------------------- t16Setup_

describe('t16Setup_', () => {
  it('スプレッドシートの ID を保存する。ID は値だけを見る（保存先の名前は決めない）', () => {
    const { w } = setup();
    expect([...w.props.values()]).toContain(SPREADSHEET_ID);
  });
  it('ログのタブと見出しを作り、列を書式なしテキストにしてから書く。数式のセルはない', () => {
    const { w } = setup({}, false);
    const g = w.load(true);
    w.setActiveNull(false); // メニューから呼ぶ準備では、getActiveSpreadsheet は null にならない
    g.t16Setup_();
    const sheet = w.sheetOf(LOG);
    expect(sheet).toBeDefined();
    const head = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => String(sheet.valueAt(1, c)));
    expect(head.every((h) => h !== '')).toBe(true);
    expect(new Set(head).size).toBe(9);
    const firstWrite = w.calls.findIndex(isLogWrite);
    const firstFormat = w.calls.findIndex(
      (c) => c.startsWith(`format:${LOG}!`) && c.endsWith(':@'),
    );
    expect(firstFormat).toBeGreaterThanOrEqual(0);
    expect(firstFormat).toBeLessThan(firstWrite);
    expect(w.formulaCells).toEqual([]);
  });
  it('2回押しても、見出しは増えない。setup の行は2つになる', () => {
    const { w, g, facts, rows } = setup();
    w.setActiveNull(false); // メニューから呼ぶ準備では、getActiveSpreadsheet は null にならない
    g.t16Setup_();
    const head = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((c) => String(w.sheetOf(LOG).valueAt(1, c)));
    expect(facts('setup')).toHaveLength(2);
    expect(rows().filter((r) => r.join('\t') === head.join('\t'))).toEqual([]);
    expect(rows()[0]![COL.fact]).toBe('setup');
  });
  it('方法ごとに、drive.create、drive.share、drive.read の行を書く。読めた大きさは bytes に書く', () => {
    const { facts } = setup();
    for (const fact of ['drive.create', 'drive.share', 'drive.read']) {
      const r = facts(fact);
      expect(r.map((x) => JSON.parse(x[COL.detail]!).method).sort(), fact).toEqual([
        'advanced',
        'driveapp',
      ]);
      for (const x of r) expect(x[COL.value], fact).toBe('ok');
    }
    for (const x of facts('drive.read'))
      expect(JSON.parse(x[COL.detail]!).bytes).toBeGreaterThan(0);
  });
  it('drive.read の詳細に、読んだ中身の先頭が PNG の印と一致したかを書く', () => {
    const { facts } = setup();
    for (const x of facts('drive.read')) expect(JSON.parse(x[COL.detail]!).png).toBe(true);
    const w = createWorld();
    const orig = w.injected.Drive.Files.get;
    w.injected.Drive.Files.get = (id: string, params: any) =>
      params && params.alt === 'media'
        ? { getBytes: () => [1, 2, 3, 4, 5, 6, 7, 8] }
        : orig(id, params);
    w.load(true).t16Setup_();
    const read = w.logRows().filter((r) => r[COL.fact] === 'drive.read');
    const adv = read.find((r) => JSON.parse(r[COL.detail]!).method === 'advanced')!;
    expect(adv[COL.value]).toBe('ok');
    expect(JSON.parse(adv[COL.detail]!).png).toBe(false);
  });
  it('作ったファイルは、ルートに、T1-6 検証で始まる名前の PNG。ダミーの画像を持つ', () => {
    const { w } = setup();
    expect(w.files.size).toBe(2);
    for (const x of w.files.values()) {
      expect((x as any).name.startsWith('T1-6 検証 ')).toBe(true);
      expect((x as any).name.endsWith('.png')).toBe(true);
      expect((x as any).bytes.length).toBeGreaterThan(8);
    }
  });
  it('drive.other（対象 container）を、方法ごとに書く。drive.file だけなら denied', () => {
    const { facts } = setup();
    const r = facts('drive.other').filter((x) => JSON.parse(x[COL.detail]!).target === 'container');
    expect(r.map((x) => JSON.parse(x[COL.detail]!).method).sort()).toEqual([
      'advanced',
      'driveapp',
    ]);
    for (const x of r) expect(x[COL.value]).toBe('denied');
  });
  it('DriveApp が例外を出しても、高度なサービスの Drive と D4 まで進み、driveapp の error の行を書く', () => {
    const { facts, w } = setup({ createFails: ['driveapp'] });
    const created = facts('drive.create');
    const byMethod = (m: string) => created.find((x) => JSON.parse(x[COL.detail]!).method === m)!;
    expect(byMethod('driveapp')[COL.value]).toBe('error');
    expect(JSON.parse(byMethod('driveapp')[COL.detail]!).error).toContain('Access denied');
    expect(byMethod('advanced')[COL.value]).toBe('ok');
    expect(facts('drive.share').map((x) => JSON.parse(x[COL.detail]!).method)).toEqual([
      'advanced',
    ]);
    expect(facts('drive.other').length).toBeGreaterThan(0);
    expect(w.files.size).toBe(1);
  });
  it('高度なサービスの Drive が例外を出しても、DriveApp の処理と D4 まで進み、advanced の error の行を書く', () => {
    const { facts } = setup({ createFails: ['advanced'] });
    const created = facts('drive.create');
    const byMethod = (m: string) => created.find((x) => JSON.parse(x[COL.detail]!).method === m)!;
    expect(byMethod('advanced')[COL.value]).toBe('error');
    expect(byMethod('driveapp')[COL.value]).toBe('ok');
    expect(facts('drive.share').map((x) => JSON.parse(x[COL.detail]!).method)).toEqual([
      'driveapp',
    ]);
    expect(facts('drive.other').length).toBeGreaterThan(0);
  });
  it('公開に失敗した方法は、drive.share に error を書く', () => {
    const { facts } = setup({ shareFails: ['driveapp'] });
    const share = facts('drive.share');
    const driveapp = share.find((x) => JSON.parse(x[COL.detail]!).method === 'driveapp')!;
    expect(driveapp[COL.value]).toBe('error');
  });
  it('公開できたファイルの ID を、プロパティに保存する', () => {
    const { w } = setup();
    const values = [...w.props.values()].join('\n');
    const shared = [...w.files.values()].filter((x: any) => x.shared);
    expect(shared).toHaveLength(2);
    for (const x of shared) expect(values).toContain((x as any).id);
  });
  it('メールアドレス、ファイルの ID と名前、スプレッドシートの ID を、行に書かない', () => {
    const { w, rows } = setup();
    const text = rowsText(rows());
    for (const secret of [OWNER, SPREADSHEET_ID, ...fileSecrets(w)]) {
      expect(text, secret).not.toContain(secret);
    }
    expect(text).not.toContain('.png');
  });
  it('例外の文言のメールアドレスと URL を伏せる', () => {
    const w = createWorld();
    w.injected.DriveApp.createFile = () => {
      throw new Error(
        'Exception: denied for someone.dummy@example.com at https://a.example/x?q=secret',
      );
    };
    const g = w.load(true);
    g.t16Setup_();
    const text = rowsText(w.logRows());
    expect(text).not.toContain('someone.dummy');
    expect(text).not.toContain('secret');
  });
  it('行を書くとき、ロックを取り、flush の後に放す', () => {
    const w = createWorld();
    const g = w.load(true);
    g.t16Setup_();
    const firstWrite = w.calls.findIndex(isLogWrite);
    expect(w.calls.indexOf('lock.wait')).toBeLessThan(firstWrite);
    expect(w.calls.lastIndexOf('lock.release')).toBeGreaterThan(w.calls.lastIndexOf('flush'));
    expect(w.calls.filter((c) => c === 'lock.wait')).toHaveLength(
      w.calls.filter((c) => c === 'lock.release').length,
    );
  });
});

// ---------------------------------------------------------------- t16ShowUrls_

describe('t16ShowUrls_', () => {
  const urlsIn = (dialogs: string[]) =>
    [
      ...dialogs
        .join('\n')
        .replaceAll('&amp;', '&')
        .matchAll(/https:\/\/script\.google\.com[^\s"'<>]+/g),
    ].map((m) => m[0]);
  it('getUrl が /exec なら、5つの URL を、決めた順でダイアログに出す', () => {
    const { w, g } = setup();
    g.t16ShowUrls_();
    const urls = urlsIn(w.dialogs).map((u) => new URL(u));
    expect(urls).toHaveLength(5);
    expect(urls.map((u) => [u.searchParams.get('login'), u.searchParams.get('f')])).toEqual([
      ['a', 'plain'],
      ['a', 'u0'],
      ['b', 'plain'],
      ['b-def', 'u0'],
      ['a-def', 'u0'],
    ]);
    for (const u of urls) {
      expect(
        u.pathname.startsWith(u.searchParams.get('f') === 'u0' ? '/macros/u/0/s/' : '/macros/s/'),
      ).toBe(true);
      expect(u.searchParams.get('t16')).toBe('admin');
    }
    expect(w.prompts).toEqual([]);
  });
  it('geturl の行（送り元 menu）に、種類とデプロイの印を書き、デプロイの ID を書かない', () => {
    const { w, g, facts, rows } = setup();
    g.t16ShowUrls_();
    const r = facts('geturl');
    expect(r).toHaveLength(1);
    expect(r[0]![COL.value]).toBe('exec');
    const d = JSON.parse(r[0]![COL.detail]!);
    expect(d).toMatchObject({ from: 'menu', dep: depMark(DEPLOY_ID_1), u0: true });
    expect(rowsText(rows())).not.toContain(DEPLOY_ID_1);
    expect(w.dialogs.join('\n')).toContain(DEPLOY_ID_1);
  });
  it('getUrl が /dev か null なら、URL を貼る欄を出し、貼られた URL から5つを作る。貼られた URL は geturl に数えない', () => {
    for (const [url, kind] of [
      [`https://script.google.com/macros/s/${DEPLOY_ID_1}/dev`, 'dev'],
      [null, 'none'],
    ] as const) {
      const { w, g, facts } = setup({ url });
      w.setPromptReply(EXEC_URL);
      g.t16ShowUrls_();
      expect(w.prompts.length, kind).toBeGreaterThan(0);
      expect(urlsIn(w.dialogs), kind).toHaveLength(5);
      const r = facts('geturl');
      expect(r, kind).toHaveLength(1);
      expect(r[0]![COL.value]).toBe(kind);
    }
  });
  it('貼る欄をキャンセルしても、例外にならず、URL を出さない', () => {
    const { w, g } = setup({ url: null });
    w.setPromptReply(null);
    expect(() => g.t16ShowUrls_()).not.toThrow();
    expect(urlsIn(w.dialogs)).toEqual([]);
  });
  it('貼られた文字列が /exec の URL でなければ、URL を出さずに例外にならない', () => {
    const { w, g } = setup({ url: null });
    w.setPromptReply('https://example.com/');
    expect(() => g.t16ShowUrls_()).not.toThrow();
    expect(urlsIn(w.dialogs)).toEqual([]);
  });
});

// ---------------------------------------------------------------- t16OpenOther_

describe('t16OpenOther_', () => {
  const paste = `https://docs.google.com/document/d/${FOREIGN_ID}/edit`;
  it('作っていないファイルが読めないとき、drive.other（対象 manual）を、方法ごとに denied で書く', () => {
    const { w, g, facts } = setup();
    w.setPromptReply(paste);
    g.t16OpenOther_();
    const r = facts('drive.other').filter((x) => JSON.parse(x[COL.detail]!).target === 'manual');
    expect(r.map((x) => JSON.parse(x[COL.detail]!).method).sort()).toEqual([
      'advanced',
      'driveapp',
    ]);
    for (const x of r) expect(x[COL.value]).toBe('denied');
  });
  it('読めるときは ok を書く。ファイルの ID と名前を行に書かない', () => {
    const { w, g, facts, rows } = setup({ foreignReadable: true });
    w.setPromptReply(paste);
    g.t16OpenOther_();
    const r = facts('drive.other').filter((x) => JSON.parse(x[COL.detail]!).target === 'manual');
    expect(r).toHaveLength(2);
    for (const x of r) expect(x[COL.value]).toBe('ok');
    const text = rowsText(rows());
    expect(text).not.toContain(FOREIGN_ID);
    expect(text).not.toContain(FOREIGN_NAME);
  });
  it('例外の文言にファイルの ID が入っていても、行に書かない', () => {
    const { w, g, rows } = setup();
    w.setPromptReply(paste);
    g.t16OpenOther_();
    expect(rowsText(rows())).not.toContain(FOREIGN_ID);
  });
  it('権限と関係ない例外は error として書く', () => {
    const { w, g, facts } = setup();
    w.injected.DriveApp.getFileById = () => {
      throw new Error('Exception: Service invoked too many times for one day: drive.');
    };
    w.setPromptReply(paste);
    g.t16OpenOther_();
    const r = facts('drive.other').find(
      (x) =>
        JSON.parse(x[COL.detail]!).target === 'manual' &&
        JSON.parse(x[COL.detail]!).method === 'driveapp',
    )!;
    expect(r[COL.value]).toBe('error');
  });
  it('貼る欄のキャンセルと、ID を取り出せない文字列では、行を書かず、例外にならない', () => {
    const { w, g, facts } = setup();
    const before = facts('drive.other').length;
    w.setPromptReply(null);
    expect(() => g.t16OpenOther_()).not.toThrow();
    w.setPromptReply('これはファイルではない');
    expect(() => g.t16OpenOther_()).not.toThrow();
    expect(facts('drive.other')).toHaveLength(before);
  });
});

// ---------------------------------------------------------------- onOpen

describe('onOpen', () => {
  it('メニュー「検証」を作り、サブメニュー T1-6 と T1-7 を足す。項目の関数が一番外側に存在する', () => {
    const w = createWorld();
    const g = w.load(true);
    g.onOpen({});
    expect(w.menus).toHaveLength(1);
    const menu = w.menus[0]!;
    expect(menu.name).toBe('検証');
    expect(menu.subs.map((s) => s.name).sort()).toEqual(['T1-6', 'T1-7']);
    for (const [, fn] of menuItems(menu)) expect(typeof g[fn], fn).toBe('function');
  });
  it('T1-6 のサブメニューは準備、URL を出す、ほかのファイルを開くの関数を持ち、T1-7 のサブメニューは T1-7 の準備の関数を持つ', () => {
    const w = createWorld();
    const g = w.load(true);
    g.onOpen({});
    const sub = (name: string) =>
      menuItems(w.menus[0]!.subs.find((s) => s.name === name)!).map(([, fn]) => fn);
    expect(sub('T1-6').sort()).toEqual(['t16OpenOther_', 't16Setup_', 't16ShowUrls_']);
    expect(sub('T1-7')).toContain('t17Setup_');
  });
});
