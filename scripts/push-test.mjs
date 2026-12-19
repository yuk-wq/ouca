// テスト用スクリプトにだけ送る。既定の .clasp.json は使わない（間違った先に送らないため）。
// .clasp.test.json から scriptId だけを読み、rootDir を dist/gas（--pad-loader-kb のときは dist/gas-padded）にした一時の設定で送る（docs/to-be/spec/loader.md §2）。
// --with-bundle: dist/gas/ の2つに TestBundle.js（手元のバンドルと関数 installTestBundle）を足した dist/gas-test/ を送る（--pad-loader-kb とは同時に使えない）。
// --pad-loader-kb=<数>: dist/gas/Code.js の末尾にコメントを足したローダーを dist/gas-padded/ に作って送る（検証用。dist/gas/ は変えない）。
// 送る前に、dist/gas/Code.js の大きさを loaderKb=<KB> の1行で出す（V4 の判定の入力）。
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTestScriptId } from './test-script-id.mjs';
import {
  checkPushTestOptions,
  formatLoaderKbLine,
  makeTestClaspConfig,
  padLoaderJs,
  parsePadLoaderKb,
  parseWithBundle,
} from './test-push-plan.mjs';
import { buildInstallerJs, makeTestBundleSource } from './build-test-bundle.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmpConfig = resolve(root, '.clasp.test-tmp.json');

let padKb;
let withBundle;
try {
  padKb = parsePadLoaderKb(process.argv.slice(2));
  withBundle = parseWithBundle(process.argv.slice(2));
  checkPushTestOptions({ padKb, withBundle });
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const scriptId = readTestScriptId(root);

const build = spawnSync(process.execPath, [resolve(root, 'scripts/build.mjs')], {
  cwd: root,
  stdio: 'inherit',
});
if (build.status !== 0) process.exit(1);

const loaderJs = readFileSync(resolve(root, 'dist/gas/Code.js'), 'utf8');
console.log(formatLoaderKbLine(Buffer.byteLength(loaderJs)));

let rootDir = 'dist/gas';
if (padKb !== null) {
  rootDir = 'dist/gas-padded';
  rmSync(resolve(root, rootDir), { recursive: true, force: true });
  mkdirSync(resolve(root, rootDir), { recursive: true });
  writeFileSync(resolve(root, rootDir, 'Code.js'), padLoaderJs(loaderJs, padKb));
  copyFileSync(
    resolve(root, 'dist/gas/appsscript.json'),
    resolve(root, rootDir, 'appsscript.json'),
  );
  console.log(`ローダーの末尾に ${padKb}KB のコメントを足したものを ${rootDir}/ に作りました`);
}

if (withBundle) {
  // dist/gas/ の2つに TestBundle.js を足したフォルダを送る（dist/gas/ は変えない）
  rootDir = 'dist/gas-test';
  rmSync(resolve(root, rootDir), { recursive: true, force: true });
  mkdirSync(resolve(root, rootDir), { recursive: true });
  for (const name of ['Code.js', 'appsscript.json']) {
    copyFileSync(resolve(root, 'dist/gas', name), resolve(root, rootDir, name));
  }
  const bundleJson = readFileSync(resolve(root, 'dist/bundle/ouca-bundle.json'), 'utf8');
  const installerJs = await buildInstallerJs(root);
  writeFileSync(
    resolve(root, rootDir, 'TestBundle.js'),
    makeTestBundleSource({ bundleJson, installerJs }),
  );
  console.log(`手元のバンドルを入れる TestBundle.js を足したものを ${rootDir}/ に作りました`);
}

try {
  // .clasp*.json は .gitignore 済み。rootDir は設定ファイルのあるフォルダからの相対
  writeFileSync(tmpConfig, JSON.stringify(makeTestClaspConfig(scriptId, rootDir)));
  // --force: マニフェストの上書きを確かめる問いを出さない（リポジトリの appsscript.json を正とする）
  const push = spawnSync('npx', ['clasp', '-P', tmpConfig, 'push', '--force'], {
    cwd: root,
    stdio: 'inherit',
  });
  process.exitCode = push.status ?? 1;
} finally {
  rmSync(tmpConfig, { force: true });
}
