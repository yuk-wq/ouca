// T4-0 の検証コードを gas/Code.js と gas/appsscript.json に出す。使い方: node spikes/T4-0-storage/build.mjs
// 先に npm run build で dist/bundle/ouca-bundle.json を作っておく。gas/ はビルドの出力なのでコミットしない。
import { build as esbuild } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const bundlePath = resolve(root, 'dist/bundle/ouca-bundle.json');

/** 一番外側に出す名前（onOpen とメニューの関数）。 */
export const OUTER_NAMES = [
  'onOpen',
  't40SaveExpectedA',
  't40SaveExpectedB',
  't40SaveWide',
  't40SaveLargeC',
  't40SaveLargeD',
  't40RereadExpected',
  't40RereadLarge',
  't40Cache',
  't40TimeExpected',
  't40TimeLarge',
  't40Summary',
];
const GLOBAL_NAME = 'T40_';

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
  if (!existsSync(bundlePath)) {
    console.error(
      'dist/bundle/ouca-bundle.json がありません。先に npm run build を実行してください。',
    );
    process.exit(1);
  }
  const bundle = JSON.parse(readFileSync(bundlePath, 'utf8'));
  const codeSource = bundle.files.find((f) => f.name === 'Code')?.source;
  if (typeof codeSource !== 'string') {
    console.error('バンドルに Code がありません。');
    process.exit(1);
  }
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
    define: { __T40_CODE_SOURCE__: JSON.stringify(codeSource) },
    logLevel: 'warning',
  });
  const out = readFileSync(outFile, 'utf8');
  const problem = checkOuterNames(out);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }
  // 権限の範囲は、スプレッドシートの読み書きとメニュー（ダイアログ）だけ。キャッシュは範囲を要しない。
  writeFileSync(
    resolve(here, 'gas/appsscript.json'),
    JSON.stringify(
      {
        timeZone: 'Asia/Tokyo',
        runtimeVersion: 'V8',
        exceptionLogging: 'STACKDRIVER',
        oauthScopes: [
          'https://www.googleapis.com/auth/spreadsheets',
          'https://www.googleapis.com/auth/script.container.ui',
        ],
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`built: spikes/T4-0-storage/gas/Code.js (${out.length} 字), gas/appsscript.json`);
}
