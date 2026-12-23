// #71 U-2 の build.mjs の出力と、README の文言のテスト。
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error .mjs には型がない
import { checkOuterNames, makeGasFiles, outerNames, OUTER_NAMES } from '../build.mjs';
import { LOADER_TEXTS } from '../../../src/loader/texts';
import { PUBLISH_TEXTS } from '../../../src/server/publish/texts';
import { MENU_ITEMS, MENU_NAME, TOASTS } from '../src/texts';

const root = resolve(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

const DESIGN_NAMES = [
  'u2Prepare',
  'u2OnOpen_',
  'u2CheckAll_',
  'u2PublishClosed_',
  'u2PublishFresh_',
  'u2CheckOrders_',
  'u2GrowHistory_',
  'u2CleanUp_',
];

let files: Record<string, string> = {};
beforeAll(async () => {
  execFileSync(process.execPath, [resolve(root, 'scripts/build.mjs')], { stdio: 'pipe' });
  files = await makeGasFiles();
}, 120_000);

describe('build.mjs の出力', () => {
  it('4つのファイルで、Code.js と appsscript.json は dist/gas/ と同じ', () => {
    expect(Object.keys(files).sort()).toEqual([
      'Code.js',
      'TestBundle.js',
      'U2.js',
      'appsscript.json',
    ]);
    expect(files['Code.js']).toBe(read('dist/gas/Code.js'));
    expect(files['appsscript.json']).toBe(read('dist/gas/appsscript.json'));
    expect(files['TestBundle.js']).toContain('function installTestBundle');
  });
  it('U2.js の一番外側の名前は、DESIGN.md §2 の関数と IIFE の名前だけ', () => {
    expect(OUTER_NAMES).toEqual(DESIGN_NAMES);
    expect(outerNames(files['U2.js']).sort()).toEqual([...DESIGN_NAMES, 'U2_'].sort());
    expect(checkOuterNames(files['U2.js'])).toBeNull();
  });
  it('一番外側の名前が、Code.js と TestBundle.js の名前と重ならない', () => {
    const others = [...outerNames(files['Code.js']), ...outerNames(files['TestBundle.js'])];
    expect(others.length).toBeGreaterThan(10);
    expect(outerNames(files['U2.js']).filter((n: string) => others.includes(n))).toEqual([]);
  });
  it('ビルドで置き換える定数が残らない', () => {
    expect(files['U2.js']).not.toContain('__APP_VERSION__');
  });
});

describe('README の手順の文言', () => {
  const readme = () => read('spikes/U-2-app-write/README.md');
  it('メニュー名とトーストがコードと同じ', () => {
    for (const item of MENU_ITEMS) expect(readme()).toContain(item.label);
    expect(readme()).toContain(MENU_NAME);
    expect(readme()).toContain(TOASTS.checkFinished);
    for (const text of Object.values(TOASTS)) expect(readme()).toContain(text);
  });
  it('ダイアログとトーストの文が、ローダーとモジュールの文言と同じ', () => {
    for (const text of [
      LOADER_TEXTS.setupPromptTitle,
      LOADER_TEXTS.setupNoDeploy,
      LOADER_TEXTS.setupBadUrl,
      LOADER_TEXTS.setupLinksTitle,
      LOADER_TEXTS.setupLinksNote,
      LOADER_TEXTS.pageUnavailable,
      LOADER_TEXTS.recoveryNotOwnerHeading,
      PUBLISH_TEXTS.published(8, true),
      PUBLISH_TEXTS.published(8, false),
      PUBLISH_TEXTS.invalidHeading(1),
    ]) {
      expect(readme()).toContain(text);
    }
  });
  it('URL の ID とメールアドレスを書かない', () => {
    expect(readme()).not.toMatch(/macros\/s\/AKfy/);
    expect(readme()).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]+/);
  });
});
