// DESIGN.md §5.4 つながりのテスト。関数名の綴りの誤り、入口の一覧とのずれ、画面とサーバーの一覧のずれを防ぐ。
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LISTS } from '../page/probe';
import { createWorld, MENU_NAME, plain } from './fakes';

/* eslint-disable @typescript-eslint/no-explicit-any */
const ROOT = resolve(import.meta.dirname, '..');
const read = (f: string) => readFileSync(resolve(ROOT, f), 'utf8');
const w = createWorld();
const ctx: any = w.load();
const all = (re: RegExp, text: string) => [...text.matchAll(re)].map((m) => m[1]!);
const outerNames = Object.getOwnPropertyNames(ctx).filter(
  (n) => !Object.keys(w.injected).includes(n),
);

describe('入口の一覧', () => {
  const readme = (() => {
    try {
      return read('README.md');
    } catch {
      return '';
    }
  })();
  const start = readme.indexOf('入口の一覧');
  const section = start < 0 ? '' : readme.slice(start).split(/\n#{1,3} /)[0]!;
  const listed = all(/^\|\s*`(\w+)`/gm, section);

  it('README に「入口の一覧」の表がある', () => {
    expect(section).not.toBe('');
    expect(listed.length).toBeGreaterThanOrEqual(3);
  });
  it('README の表は、末尾 _ でない一番外側の関数とメニューの項目の関数を合わせたものと同じ', () => {
    ctx.onOpen({});
    const menu = w.menus.find((m: any) => m.name === MENU_NAME);
    const fromMenu = menu!.items.map(([, fn]: [string, string]) => fn);
    const outer = outerNames.filter((n) => !n.endsWith('_'));
    expect([...new Set([...outer, ...fromMenu])].sort()).toEqual([...listed].sort());
    expect(outer.sort()).toEqual(['doPost', 'onOpen']);
  });
  it('そのほかの一番外側の名前は、t17 で始まり末尾が _', () => {
    const rest = outerNames.filter((n) => n !== 'doPost' && n !== 'onOpen');
    expect(rest.length).toBeGreaterThan(0);
    for (const n of rest) expect(n, n).toMatch(/^t17\w*_$/);
  });
  it('一番外側に、関数でない値を出していない', () => {
    expect(outerNames.length).toBeGreaterThanOrEqual(5);
    for (const n of outerNames) expect(typeof ctx[n], n).toBe('function');
  });
});

describe('gas/ のファイル', () => {
  it('ファイル名が T17 で始まる（appsscript.json を除く）', () => {
    const names = readdirSync(resolve(ROOT, 'gas')).filter((n) => n !== 'appsscript.json');
    expect(names.length).toBeGreaterThanOrEqual(3);
    for (const n of names) expect(n, n).toMatch(/^T17/);
  });
  it('onOpen は T17Menu.js にだけある', () => {
    const files = readdirSync(resolve(ROOT, 'gas')).filter((n) => n.endsWith('.js'));
    const has = files.filter((n) => /function\s+onOpen\b/.test(read(`gas/${n}`)));
    expect(has).toEqual(['T17Menu.js']);
  });
});

describe('メニュー', () => {
  it('onOpen がメニュー「T1-7 検証」を作り、項目の関数が一番外側の関数として存在する', () => {
    ctx.onOpen({});
    const menu = w.menus.find((m: any) => m.name === MENU_NAME);
    expect(menu).toBeDefined();
    expect(menu!.items.length).toBeGreaterThanOrEqual(1);
    for (const [, fn] of menu!.items) expect(typeof ctx[fn], fn).toBe('function');
  });
  it('t17AddMenuItems_(menu) だけで「準備」が足せる（T1-6 の onOpen から呼べる）', () => {
    const items: [string, string][] = [];
    const menu: any = {
      addItem: (label: string, fn: string) => {
        items.push([label, fn]);
        return menu;
      },
      addSeparator: () => menu,
    };
    ctx.t17AddMenuItems_(menu);
    expect(items.map(([label]) => label)).toContain('準備');
  });
});

describe('画面とサーバーの一覧', () => {
  const lists = () => plain(ctx.t17Lists_());
  it('操作の一覧が同じ', () => {
    expect([...LISTS.ops].sort()).toEqual([...lists().ops].sort());
    expect(LISTS.ops).toHaveLength(7);
  });
  it('事実の一覧が同じ', () => {
    expect([...LISTS.facts].sort()).toEqual([...lists().facts].sort());
  });
  it('端末の種類の一覧が同じ', () => {
    expect([...LISTS.devices].sort()).toEqual([...lists().devices].sort());
  });
  it('call の値の一覧が同じ', () => {
    expect([...LISTS.callValues].sort()).toEqual([...lists().callValues].sort());
  });
});

describe('appsscript.json', () => {
  const manifest = () => JSON.parse(read('gas/appsscript.json'));
  it('webapp の設定が USER_DEPLOYING、ANYONE_ANONYMOUS', () => {
    expect(manifest().webapp).toEqual({ executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' });
  });
  it('権限の範囲は、スプレッドシートとメニューだけ', () => {
    const scopes: string[] = manifest().oauthScopes;
    expect(scopes).toEqual(
      expect.arrayContaining(['https://www.googleapis.com/auth/spreadsheets']),
    );
    const allowed = [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/script.container.ui',
    ];
    for (const s of scopes) expect(allowed, s).toContain(s);
  });
});

describe('画面の通信の形（設計書 §3.3）', () => {
  const stripComments = (t: string) =>
    t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  it('page/tsconfig.json がある', () => {
    expect(JSON.parse(read('page/tsconfig.json')).extends).toBeDefined();
  });
  it('fetch は POST で、本文の Content-Type は text/plain。独自のヘッダーを付けない', () => {
    const main = stripComments(read('page/main.ts'));
    expect(main).toMatch(/method:\s*'POST'/);
    expect(main).toContain('text/plain');
    const blocks = all(/headers:\s*\{([^}]*)\}/g, main);
    expect(blocks.length).toBeGreaterThanOrEqual(1);
    for (const b of blocks) {
      for (const k of all(/['"]?([A-Za-z-]+)['"]?\s*:/g, b))
        expect(k.toLowerCase()).toBe('content-type');
    }
    expect(main).not.toMatch(/\b(Authorization|X-[A-Za-z-]+)\b/);
  });
  it('report は no-cors で送る', () => {
    expect(stripComments(read('page/main.ts'))).toMatch(/mode:\s*'no-cors'/);
  });
  it('入口のページ（entry.ts）は version を呼び、versionScriptPath で決めたパスだけを読み込む', () => {
    const entry = stripComments(read('page/entry.ts'));
    expect(entry).toContain('versionScriptPath(');
    expect(entry).toContain("'version'");
  });
});
