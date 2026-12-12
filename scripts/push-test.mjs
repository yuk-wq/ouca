// テスト用スクリプトにだけ送る。既定の .clasp.json は使わない（間違った先に送らないため）。
// .clasp.test.json から scriptId だけを読み、rootDir を dist/gas にした一時の設定で送る（docs/to-be/spec/loader.md §2）。
// --pad-index-kb=<数>: 初期のコードの index の末尾に HTML のコメントを足したローダーを作って送る（検証用）。
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTestScriptId } from './test-script-id.mjs';
import { makeTestClaspConfig, padHtml, parsePadIndexKb } from './test-push-plan.mjs';
import { buildLoader } from './build-loader.mjs';
import { GAS_ENTRIES } from './gas-globals.mjs';
import { makeEntryFooter } from './gas-entries.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tmpConfig = resolve(root, '.clasp.test-tmp.json');

let padKb;
try {
  padKb = parsePadIndexKb(process.argv.slice(2));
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

if (padKb !== null) {
  const bundle = JSON.parse(readFileSync(resolve(root, 'dist/bundle/ouca-bundle.json'), 'utf8'));
  const index = bundle.files.find((f) => f.name === 'index');
  index.source = padHtml(index.source, padKb);
  await buildLoader(root, JSON.stringify(bundle), makeEntryFooter(GAS_ENTRIES));
  console.log(`初期のコードの index に ${padKb}KB を足したローダーを作りました`);
}

try {
  // .clasp*.json は .gitignore 済み。rootDir は設定ファイルのあるフォルダからの相対
  writeFileSync(tmpConfig, JSON.stringify(makeTestClaspConfig(scriptId)));
  // --force: マニフェストの上書きを確かめる問いを出さない（リポジトリの appsscript.json を正とする）
  const push = spawnSync('npx', ['clasp', '-P', tmpConfig, 'push', '--force'], {
    cwd: root,
    stdio: 'inherit',
  });
  process.exitCode = push.status ?? 1;
} finally {
  rmSync(tmpConfig, { force: true });
}
