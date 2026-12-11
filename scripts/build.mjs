// 画面（Vite）、モジュール（esbuild）、バンドル、ローダーをビルドして dist/ に出す（docs/to-be/spec/loader.md §2）。
import { build as viteBuild } from 'vite';
import { build as esbuild } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLoader } from './build-loader.mjs';
import { GAS_ENTRIES } from './gas-globals.mjs';
import { checkEntries, makeEntryFooter } from './gas-entries.mjs';

process.env.NODE_ENV = 'production';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const schemaMatch = /export const SCHEMA_VERSION = (\d+)/.exec(
  readFileSync(resolve(root, 'src/shared/types.ts'), 'utf8'),
);
if (!schemaMatch) throw new Error('src/shared/types.ts に SCHEMA_VERSION がありません');

// 0. 入口の一覧の決まりを確かめる
checkEntries(GAS_ENTRIES);

rmSync(dist, { recursive: true, force: true });

// 1. 画面（dist/client/index.html）
await viteBuild({ configFile: resolve(root, 'vite.config.ts'), logLevel: 'warn' });

// 2. モジュール。関数の本体の文字列にする（先頭に 'use strict';、末尾に return <名前>;）
const NAME = '__ouca_module__';
const moduleResult = await esbuild({
  entryPoints: [resolve(root, 'src/server/module.ts')],
  write: false,
  bundle: true,
  format: 'iife',
  globalName: NAME,
  target: 'es2020',
  platform: 'neutral',
  define: { __APP_VERSION__: JSON.stringify(version) },
  metafile: true,
  logLevel: 'warning',
});
const moduleSource = `'use strict';\n${moduleResult.outputFiles[0].text}\nreturn ${NAME};\n`;
mkdirSync(resolve(dist, 'meta'), { recursive: true });
writeFileSync(resolve(dist, 'meta/module.json'), JSON.stringify(moduleResult.metafile));

// 3. バンドル
const bundle = {
  app: 'ouca',
  version,
  schemaVersion: Number(schemaMatch[1]),
  notes: '',
  files: [
    { name: 'Code', type: 'SERVER_JS', source: moduleSource },
    {
      name: 'index',
      type: 'HTML',
      source: readFileSync(resolve(dist, 'client/index.html'), 'utf8'),
    },
  ],
};
const bundleJson = JSON.stringify(bundle);
mkdirSync(resolve(dist, 'bundle'), { recursive: true });
writeFileSync(resolve(dist, 'bundle/ouca-bundle.json'), bundleJson);

// 4. ローダーとマニフェスト
await buildLoader(root, bundleJson, makeEntryFooter(GAS_ENTRIES));
copyFileSync(resolve(root, 'appsscript.json'), resolve(dist, 'gas/appsscript.json'));
console.log('built: dist/gas/Code.js, dist/gas/appsscript.json, dist/bundle/ouca-bundle.json');
