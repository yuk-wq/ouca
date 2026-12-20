// T4-7 の検証コードを gas/Code.js と gas/appsscript.json に出す。使い方: node spikes/T4-7-lock/build.mjs
// gas/ はビルドの出力なのでコミットしない。
import { build as esbuild } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** 一番外側に出す名前（onOpen、メニューの関数、doGet）。 */
export const OUTER_NAMES = [
  'onOpen',
  't47Prepare',
  't47HoldMenu',
  't47TryMenu',
  't47Judge',
  'doGet',
];
const GLOBAL_NAME = 'T47_';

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

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1] === fileURLToPath(import.meta.url)
) {
  const footer = OUTER_NAMES.map(
    (n) => `function ${n}() { return ${GLOBAL_NAME}.${n}.apply(this, arguments); }`,
  ).join('\n');
  const outFile = resolve(here, 'gas/Code.js');
  mkdirSync(resolve(here, 'gas'), { recursive: true });
  await esbuild({
    entryPoints: [resolve(here, 'src/main.ts')],
    outfile: outFile,
    bundle: true,
    format: 'iife',
    globalName: GLOBAL_NAME,
    target: 'es2020',
    platform: 'neutral',
    footer: { js: footer },
    logLevel: 'warning',
  });
  const out = readFileSync(outFile, 'utf8');
  const problem = checkOuterNames(out);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  // 権限の範囲は、スプレッドシートの読み書きとメニュー（ダイアログ）だけ。ロックは範囲を要しない。Web アプリはテスト用のデプロイ（/dev）で、自分だけが開く
  writeFileSync(
    resolve(here, 'gas/appsscript.json'),
    JSON.stringify(
      {
        timeZone: 'Asia/Tokyo',
        runtimeVersion: 'V8',
        exceptionLogging: 'STACKDRIVER',
        webapp: { executeAs: 'USER_ACCESSING', access: 'MYSELF' },
        oauthScopes: [
          'https://www.googleapis.com/auth/spreadsheets',
          'https://www.googleapis.com/auth/script.container.ui',
        ],
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`built: spikes/T4-7-lock/gas/Code.js (${out.length} 字), gas/appsscript.json`);
}
