// U-2 の確認でテスト用スクリプトに送る4つのファイルを gas/ に出す。使い方: node spikes/U-2-app-write/build.mjs
// gas/ はビルドの出力なのでコミットしない。
import { build as esbuild } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInstallerJs, makeTestBundleSource } from '../../scripts/build-test-bundle.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');

/** 一番外側に出す名前（DESIGN.md §2）。 */
export const OUTER_NAMES = [
  'u2Prepare',
  'u2OnOpen_',
  'u2CheckAll_',
  'u2PublishClosed_',
  'u2PublishFresh_',
  'u2CheckOrders_',
  'u2GrowHistory_',
  'u2CleanUp_',
];
const GLOBAL_NAME = 'U2_';

/** 出力の一番外側（行頭）の名前を取り出す。 */
export function outerNames(code) {
  return [...code.matchAll(/^(?:function|var|let|const|class)\s+([A-Za-z_$][\w$]*)/gm)].map(
    (m) => m[1],
  );
}

/** 一番外側の名前が、OUTER_NAMES と GLOBAL_NAME だけで、すべてあるか。違えば理由の文字列、よければ null。 */
export function checkOuterNames(code) {
  const names = outerNames(code);
  const allowed = new Set([...OUTER_NAMES, GLOBAL_NAME]);
  const extra = names.filter((n) => !allowed.has(n));
  if (extra.length > 0) return `決まりにない一番外側の名前があります: ${extra.join(', ')}`;
  const missing = [...OUTER_NAMES, GLOBAL_NAME].filter((n) => !names.includes(n));
  if (missing.length > 0) return `一番外側にない名前があります: ${missing.join(', ')}`;
  return null;
}

/** 確認のコード（src/main.ts）を1つの IIFE にまとめた U2.js */
export async function buildU2Js() {
  const footer = OUTER_NAMES.map(
    (n) => `function ${n}() { return ${GLOBAL_NAME}.${n}.apply(this, arguments); }`,
  ).join('\n');
  const result = await esbuild({
    entryPoints: [resolve(here, 'src/main.ts')],
    write: false,
    bundle: true,
    format: 'iife',
    globalName: GLOBAL_NAME,
    target: 'es2020',
    platform: 'neutral',
    footer: { js: footer },
    logLevel: 'warning',
  });
  return result.outputFiles[0].text;
}

/** 送る4つのファイルの中身。先に scripts/build.mjs で dist/ を作っておく */
export async function makeGasFiles() {
  const read = (path) => readFileSync(resolve(root, path), 'utf8');
  const u2 = await buildU2Js();
  const problem = checkOuterNames(u2);
  if (problem) throw new Error(problem);
  return {
    'Code.js': read('dist/gas/Code.js'),
    'TestBundle.js': makeTestBundleSource({
      bundleJson: read('dist/bundle/ouca-bundle.json'),
      installerJs: await buildInstallerJs(root),
    }),
    'U2.js': u2,
    'appsscript.json': read('dist/gas/appsscript.json'),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  execFileSync(process.execPath, [resolve(root, 'scripts/build.mjs')], {
    cwd: root,
    stdio: 'inherit',
  });
  const files = await makeGasFiles();
  const out = resolve(here, 'gas');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(resolve(out, name), content);
  console.log(`built: spikes/U-2-app-write/gas/ (${Object.keys(files).join(', ')})`);
}
