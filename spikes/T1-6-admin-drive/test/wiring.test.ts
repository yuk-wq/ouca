// DESIGN.md §5.3 つながりと一緒に送ることのテスト。関数名の綴りの誤り、入口の一覧とのずれ、T1-7 との重なりを防ぐ。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { constOf, createWorld, GAS_DIR, menuItems, T16_FILES, T17_DIR, T17_FILES } from './fakes';

/* eslint-disable @typescript-eslint/no-explicit-any */
const ROOT = resolve(import.meta.dirname, '..');
const REPO = resolve(ROOT, '../..');
const read = (f: string) => readFileSync(resolve(ROOT, f), 'utf8');
const all = (re: RegExp, text: string) => [...text.matchAll(re)].map((m) => m[1]!);
const readOr = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

const w = createWorld();
const ctx: any = w.load(true);
const outerNames = Object.getOwnPropertyNames(ctx).filter(
  (n) => !Object.keys(w.injected).includes(n),
);
// 一緒に送るファイル（T1-6 の gas/ と、push.json が足す T1-7 のファイル）
const sent = [
  ...T16_FILES.map((f) => ({ f, path: resolve(GAS_DIR, f) })),
  ...T17_FILES.map((f) => ({ f, path: resolve(T17_DIR, f) })),
];
// トップレベルの宣言（function、const、let、var）の名前を、ファイルの先頭の列から読む
const declsOf = (text: string): string[] => [
  ...all(/^(?:async\s+)?function\s*\*?\s*(\w+)/gm, text),
  ...all(/^(?:const|let|var)\s+(\w+)/gm, text),
];

describe('入口の一覧', () => {
  const readme = readOr(resolve(ROOT, 'README.md'));
  const start = readme.indexOf('入口の一覧');
  const section =
    start < 0
      ? ''
      : readme.slice(start).split(/\n#{1,3} /)[1] === undefined
        ? readme.slice(start)
        : readme.slice(start).split(/\n#{1,3} /)[0]!;
  const listed = all(/^\|\s*`(\w+)`/gm, section);
  const outer = outerNames.filter((n) => !n.endsWith('_'));

  it('README に「入口の一覧」の表がある', () => {
    expect(section).not.toBe('');
    expect(listed.length).toBeGreaterThanOrEqual(6);
  });
  it('README の表は、末尾 _ でない一番外側の関数とメニューの項目の関数を合わせたものと同じ', () => {
    ctx.onOpen({});
    const fromMenu = w.menus.flatMap((m) => menuItems(m).map(([, fn]) => fn));
    expect([...new Set([...outer, ...fromMenu])].sort()).toEqual([...listed].sort());
  });
  it('末尾 _ でない一番外側の関数は、doGet、doPost、onOpen と、画面から呼ぶ3つだけ', () => {
    expect([...outer].sort()).toEqual(
      ['doGet', 'doPost', 'onOpen', 't16AdminCall', 't16PhotoData', 't16Report'].sort(),
    );
  });
  it('ほかの一番外側の関数は、t16 か t17 で始まり末尾が _', () => {
    const rest = outerNames.filter((n) => !outer.includes(n));
    expect(rest.length).toBeGreaterThan(0);
    for (const n of rest) expect(n, n).toMatch(/^t1[67]\w*_$/);
  });
  it('T1-6 のファイルの一番外側の定数は、T16_ で始まる', () => {
    const consts = T16_FILES.flatMap((f) =>
      all(/^(?:const|let|var)\s+(\w+)/gm, readOr(resolve(GAS_DIR, f))),
    );
    expect(consts.length).toBeGreaterThan(0);
    for (const n of consts) expect(n, n).toMatch(/^T16_/);
  });
  it('T1-6 のファイルの一番外側の関数は、名前が t16 か T16 で始まるものだけ（入口の3つと doGet、onOpen を除く）', () => {
    const fns = T16_FILES.flatMap((f) =>
      all(/^(?:async\s+)?function\s*\*?\s*(\w+)/gm, readOr(resolve(GAS_DIR, f))),
    ).filter((n) => !['doGet', 'onOpen'].includes(n));
    expect(fns.length).toBeGreaterThan(0);
    for (const n of fns) expect(n, n).toMatch(/^t16\w*/);
  });
});

describe('gas/ のファイル', () => {
  it('ファイル名が T16 で始まる（appsscript.json を除く）', () => {
    const names = readdirSync(GAS_DIR).filter((n) => n !== 'appsscript.json');
    expect(names.length).toBeGreaterThanOrEqual(3);
    for (const n of names) expect(n, n).toMatch(/^T16/);
  });
  it('T1-6 のファイルに onOpen と doGet があり、T17Menu.js は送らない', () => {
    const files = readdirSync(GAS_DIR).filter((n) => n.endsWith('.js'));
    expect(
      files.filter((n) => /function\s+onOpen\b/.test(readOr(resolve(GAS_DIR, n)))),
    ).toHaveLength(1);
    expect(
      files.filter((n) => /function\s+doGet\b/.test(readOr(resolve(GAS_DIR, n)))),
    ).toHaveLength(1);
    expect(files.filter((n) => /function\s+doPost\b/.test(readOr(resolve(GAS_DIR, n))))).toEqual(
      [],
    );
  });
});

describe('T16Page.html', () => {
  const html = readOr(resolve(GAS_DIR, 'T16Page.html'));
  // 所有アカウント認証が通らないときの3つの案内。文言の正本は validation.md の表の「同じ画面の3つの案内」の行
  const guidance = (() => {
    const spec = readFileSync(resolve(REPO, 'docs/to-be/spec/validation.md'), 'utf8');
    const row = spec.split('\n').find((l) => l.startsWith('| 同じ画面の3つの案内')) ?? '';
    return all(/「([^」]+)」/g, row.split('|')[2] ?? '').slice(0, 3);
  })();

  it('google.script.run の関数名が、末尾 _ でない一番外側の関数として存在する', () => {
    expect(html).not.toBe('');
    const called = [...new Set(all(/\.(t16[A-Za-z0-9]*)\s*\(/g, html))];
    expect(called.length).toBeGreaterThanOrEqual(3);
    for (const n of called) {
      expect(n.endsWith('_'), n).toBe(false);
      expect(typeof ctx[n], n).toBe('function');
    }
    for (const n of ['t16AdminCall', 't16Report', 't16PhotoData']) expect(called).toContain(n);
  });
  it('validation.md の3つの案内の文が、そのまま入っている', () => {
    expect(guidance).toHaveLength(3);
    for (const g of guidance) expect(html, g).toContain(g);
  });
  it('画面にメールアドレスを埋め込む場所がない（テンプレートの出力は、vid、ビルド、ファイルの ID だけ）', () => {
    expect(html).not.toBe('');
    expect(html).not.toMatch(/getEmail|getActiveUser|getEffectiveUser/);
  });
});

describe('T16Page.html の失敗の表示と README の手順', () => {
  const html = readOr(resolve(GAS_DIR, 'T16Page.html'));
  const readme = readOr(resolve(ROOT, 'README.md'));
  it('google.script.run の失敗の文言を、textContent で画面に出す（開発者が控えられる）', () => {
    expect(html).toMatch(/id="errtext"/);
    expect(html).toMatch(/errtext'\)\.textContent\s*=\s*[^;]*message/);
    expect(html).toMatch(/String\(err\)/);
  });
  it('README は、ほかのファイルを開く手順を、URL を出す手順より前に置く（ダイアログを最後に開く）', () => {
    const open = readme.indexOf('ほかのファイルを開く');
    const urls = readme.indexOf('URL を出す');
    expect(open).toBeGreaterThanOrEqual(0);
    expect(urls).toBeGreaterThan(open);
  });
  it('README の「画面の文言を控える」手順の番号が、最後の手順の送る控えにすべて入っている', () => {
    const steps = [...readme.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => ({ n: m[1]!, t: m[2]! }));
    const noted = steps.filter((x) => x.t.includes('画面の文言を控える')).map((x) => x.n);
    expect(noted.length).toBeGreaterThanOrEqual(5);
    const last = steps[steps.length - 1 - 2]!; // 片付けの2手順の前
    const final = steps.find((x) => x.t.includes('済んだ') && x.t.includes('控え'))!;
    expect(final).toBeDefined();
    for (const n of noted) expect(final.t, n).toContain(n);
    expect(last).toBeDefined();
  });
});

describe('一緒に送るファイルを1つの文脈に読み込む', () => {
  it('例外にならない（同じ名前の const などがない）', () => {
    const c = vm.createContext({ ...w.injected });
    for (const { f, path } of sent) {
      expect(existsSync(path), f).toBe(true);
      expect(
        () => vm.runInContext(readFileSync(path, 'utf8'), c, { filename: f }),
        f,
      ).not.toThrow();
    }
  });
  it('一番外側の名前に重なりがない', () => {
    const names = sent.flatMap(({ path }) => declsOf(readOr(path)));
    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
  it('onOpen、doGet、doPost がちょうど1つずつある', () => {
    const names = sent.flatMap(({ path }) => declsOf(readOr(path)));
    for (const n of ['onOpen', 'doGet', 'doPost']) {
      expect(
        names.filter((x) => x === n),
        n,
      ).toHaveLength(1);
    }
  });
  it('ビルドの ID の定数 T16_BUILD がある', () => {
    expect(typeof constOf(ctx, 'T16_BUILD')).toBe('string');
  });
});

describe('push.json', () => {
  const cfg = () => JSON.parse(read('push.json'));
  it('足すのは T1-7 の T17Api.js と T17Logic.js だけ（T17Menu.js と appsscript.json を含まない）', () => {
    const inc = cfg().include;
    expect(inc).toHaveLength(1);
    expect(inc[0].from).toBe('spikes/T1-7-pages-api/gas');
    expect([...inc[0].files].sort()).toEqual(['T17Api.js', 'T17Logic.js']);
  });
  it('足すファイルが、T1-7 のフォルダにある', () => {
    for (const name of cfg().include[0].files) {
      expect(existsSync(resolve(REPO, cfg().include[0].from, name)), name).toBe(true);
    }
  });
});

describe('メニュー', () => {
  it('メニューの項目の関数が、一緒に送るファイルの一番外側の関数として存在する', () => {
    const world = createWorld();
    const g = world.load(true);
    g.onOpen({});
    const items = world.menus.flatMap((m) => menuItems(m));
    expect(items.length).toBeGreaterThanOrEqual(4);
    for (const [, fn] of items) expect(typeof g[fn], fn).toBe('function');
  });
  it('T1-7 のサブメニューの項目が、送らない T17Menu.js の t17AddMenuItems_ が足す項目と同じ', () => {
    const world = createWorld();
    const g = world.load(true);
    g.onOpen({});
    const sub17 = world.menus[0]!.subs.find((s) => s.name === 'T1-7')!;
    // T17Menu.js だけを別の文脈に読み、記録するだけのメニューに項目を足させる
    const t17: any = {};
    vm.createContext(t17);
    vm.runInContext(readFileSync(resolve(T17_DIR, 'T17Menu.js'), 'utf8'), t17);
    const items: [string, string][] = [];
    const rec: any = {
      addItem: (label: string, fn: string) => {
        items.push([label, fn]);
        return rec;
      },
      addSeparator: () => rec,
    };
    t17.t17AddMenuItems_(rec);
    expect(items.length).toBeGreaterThan(0);
    expect(menuItems(sub17)).toEqual(items);
  });
});

describe('appsscript.json', () => {
  const manifest = (dir: string) =>
    JSON.parse(readFileSync(resolve(dir, 'appsscript.json'), 'utf8'));
  const T16 = () => manifest(GAS_DIR);
  const BASE = 'https://www.googleapis.com/auth/';
  it('権限の範囲が §4.1 の5つと同じ。ドライブは drive.file だけ', () => {
    const scopes: string[] = T16().oauthScopes;
    expect([...scopes].sort()).toEqual(
      ['spreadsheets', 'script.container.ui', 'userinfo.email', 'script.scriptapp', 'drive.file']
        .map((s) => BASE + s)
        .sort(),
    );
    const drive = scopes.filter((s) => /\/drive(\.|$)/.test(s));
    expect(drive).toEqual([BASE + 'drive.file']);
  });
  it('T1-7 の appsscript.json の権限の範囲をすべて含む。webapp の設定が T1-7 と同じ', () => {
    const t17 = manifest(T17_DIR);
    for (const s of t17.oauthScopes) expect(T16().oauthScopes, s).toContain(s);
    expect(T16().webapp).toEqual(t17.webapp);
  });
  it('高度なサービスは Drive の v3 だけ', () => {
    const adv = T16().dependencies?.enabledAdvancedServices;
    expect(adv).toHaveLength(1);
    expect(adv[0]).toMatchObject({ serviceId: 'drive', version: 'v3', userSymbol: 'Drive' });
  });
});

describe('送るファイルの文字', () => {
  it('U+2028 と U+2029 をそのまま書いていない（GAS の制限）', () => {
    const files = [
      ...readdirSync(GAS_DIR).map((n) => resolve(GAS_DIR, n)),
      ...T17_FILES.map((n) => resolve(T17_DIR, n)),
    ];
    for (const p of files) expect(/[\u2028\u2029]/.test(readFileSync(p, 'utf8')), p).toBe(false);
  });
});

describe('ダミーの PNG', () => {
  // 定数の名前は T16_PNG_BASE64（テストの段階で決めた。報告の「自分で決めたこと」）
  const png = () => Buffer.from(String(constOf(ctx, 'T16_PNG_BASE64')), 'base64');
  it('PNG の先頭の印を持ち、幅と高さが 64', () => {
    const b = png();
    expect([...b.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(b.readUInt32BE(16)).toBe(64);
    expect(b.readUInt32BE(20)).toBe(64);
  });
});
