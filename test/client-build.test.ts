// #33 お客さんの画面のビルド結果と、管理画面を含まないことの確認テスト。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { validateBundle } from '../src/loader/codec';
import { formatVersionLabel } from '../src/shared/version';
import { installGas } from './fakes/gas';

const root = resolve(import.meta.dirname, '..');
const dist = resolve(root, 'dist');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { version: string };
const versionDir = formatVersionLabel(pkg.version);

describe('ビルド結果（お客さんの画面）', () => {
  it('シナリオ: アプリの HTML は管理画面の HTML を含まない', () => {
    const entryHtml = readFileSync(resolve(dist, 'client/index.html'), 'utf8');
    const appJsPath = resolve(dist, 'client', versionDir, 'app.js');
    expect(existsSync(appJsPath)).toBe(true);
    const appJs = readFileSync(appJsPath, 'utf8');

    // GAS の予備の経路（doGet({})）の HTML
    const bundle = validateBundle(
      JSON.parse(readFileSync(resolve(dist, 'bundle/ouca-bundle.json'), 'utf8')),
    )!;
    const gas = installGas();
    gas.setUp(bundle);
    const context = vm.createContext({ ...gas.globals, console });
    vm.runInContext(readFileSync(resolve(dist, 'gas/Code.js'), 'utf8'), context, {
      filename: 'Code.js',
    });
    const fallbackHtml = (
      vm.runInContext('doGet({})', context) as { getContent(): string }
    ).getContent();

    const entryAssets = readdirSync(resolve(dist, 'client/assets'))
      .filter((file) => file.endsWith('.js'))
      .map(
        (file) =>
          [
            `Cloudflare Pages の入口 JS (${file})`,
            readFileSync(resolve(dist, 'client/assets', file), 'utf8'),
          ] as const,
      );

    for (const [label, content] of [
      ['Cloudflare Pages の入口 HTML', entryHtml],
      ...entryAssets,
      ['バージョンごとの app.js', appJs],
      ['GAS 予備の経路の HTML', fallbackHtml],
    ] as const) {
      expect(content.includes('adminCall'), `${label}: adminCall`).toBe(false);
      expect(content.includes('adminUpload'), `${label}: adminUpload`).toBe(false);
      expect(content.includes('page=admin'), `${label}: page=admin`).toBe(false);
      expect(content.includes('管理画面'), `${label}: 管理画面`).toBe(false);
    }
  });

  it('お客さんの画面は通常の Vite 出力で、vite-plugin-singlefile を使っていない', () => {
    const viteConfig = readFileSync(resolve(root, 'vite.config.ts'), 'utf8');
    const buildScript = readFileSync(resolve(root, 'scripts/build.mjs'), 'utf8');
    expect(viteConfig.includes('vite-plugin-singlefile')).toBe(false);
    expect(buildScript.includes('vite-plugin-singlefile')).toBe(false);

    const entryHtml = readFileSync(resolve(dist, 'client/index.html'), 'utf8');
    expect(entryHtml).toMatch(/<script[^>]+type="module"[^>]+src=/);
    expect(readdirSync(resolve(dist, 'client', versionDir)).sort()).toContain('app.js');
    expect(readdirSync(resolve(dist, 'client', versionDir)).sort()).toContain('app.css');

    // 本番の入口バンドルにモックのメニューデータ、注文送信、端末保存のキーが混入していないこと
    const assetsDir = resolve(dist, 'client/assets');
    for (const file of readdirSync(assetsDir)) {
      if (!file.endsWith('.js')) continue;
      const content = readFileSync(resolve(assetsDir, file), 'utf8');
      expect(content.includes('エチオピア イルガチェフェ'), file).toBe(false);
      for (const forbidden of ['placeOrder', 'ouca:lastName', 'ouca:deviceId', 'ouca:favorites']) {
        expect(content.includes(forbidden), `${file}: ${forbidden}`).toBe(false);
      }
    }
    for (const forbidden of ['placeOrder', 'ouca:lastName', 'ouca:deviceId', 'ouca:favorites']) {
      expect(entryHtml.includes(forbidden), `index.html: ${forbidden}`).toBe(false);
    }
  });
});
