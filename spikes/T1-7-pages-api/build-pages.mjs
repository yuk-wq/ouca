// 画面のファイルを作る。使い方:
//   T17_API_URL=<テスト用のデプロイの /exec の URL> T17_BUILD=<ビルドの ID> \
//   node spikes/T1-7-pages-api/build-pages.mjs --out <フォルダ> --versions v1,v2
// API の URL はログに出さない。
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as esbuild } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');

// https://script.google.com/macros/s/<ID>/exec の形だけを受け付ける
export function checkApiUrl(url) {
  return (
    typeof url === 'string' &&
    /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)
  );
}

const VERSION = /^v[1-9][0-9]?$/;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function parseArgs(argv) {
  const get = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return { out: get('--out'), versions: get('--versions') };
}

const page = (script, extra = '') => `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>T1-7 検証</title>
</head>
<body>
<div id="app"></div>
${script}${extra}
</body>
</html>
`;

async function main() {
  const { out, versions } = parseArgs(process.argv.slice(2));
  const apiUrl = process.env.T17_API_URL;
  const buildId = process.env.T17_BUILD ?? '';
  if (!out || !versions) fail('使い方: --out <フォルダ> --versions v1,v2');
  if (!checkApiUrl(apiUrl)) {
    fail(
      'T17_API_URL が https://script.google.com/macros/s/<ID>/exec の形ではありません（値は出しません）。',
    );
  }
  if (!/^[A-Za-z0-9]{1,64}$/.test(buildId)) fail('T17_BUILD は英数字だけで指定してください。');
  const list = versions.split(',');
  for (const v of list) if (!VERSION.test(v)) fail(`バージョンの形が違います: ${v}`);

  // 先に型を検査する
  const tsc = spawnSync('npx', ['tsc', '-p', resolve(here, 'page'), '--noEmit'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (tsc.status !== 0) fail('page/ の型の検査に失敗しました。');

  const outDir = resolve(out);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  const define = (version) => ({
    __T17_API_URL__: JSON.stringify(apiUrl),
    __T17_BUILD__: JSON.stringify(buildId),
    __T17_VERSION__: JSON.stringify(version),
  });
  const common = {
    bundle: true,
    format: 'iife',
    target: 'es2020',
    minify: false,
    logLevel: 'warning',
  };

  await esbuild({
    ...common,
    entryPoints: [resolve(here, 'page/entry.ts')],
    outfile: resolve(outDir, 'entry.js'),
    define: define(''),
  });
  writeFileSync(resolve(outDir, 'index.html'), page('<script src="/entry.js"></script>'));

  for (const v of list) {
    mkdirSync(resolve(outDir, v), { recursive: true });
    await esbuild({
      ...common,
      entryPoints: [resolve(here, 'page/main.ts')],
      outfile: resolve(outDir, v, 'probe.js'),
      define: define(v),
    });
    writeFileSync(
      resolve(outDir, v, 'index.html'),
      page('<script type="module" src="./probe.js"></script>', `<!-- ${v} -->`),
    );
  }
  console.log(`built: ${outDir} (${list.join(', ')})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
