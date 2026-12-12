// ローダー（dist/gas/Code.js）を作る。初期のコード（バンドルの JSON の文字列）を esbuild の define で埋め込む。
// footer は入口の一覧から作った一番外側の関数（makeEntryFooter）。build.mjs と push-test.mjs（--pad-index-kb）が使う。docs/to-be/spec/loader.md §2。
import { build as esbuild } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export async function buildLoader(root, bundleJson, footer) {
  const result = await esbuild({
    entryPoints: [resolve(root, 'src/loader/main.ts')],
    outfile: resolve(root, 'dist/gas/Code.js'),
    bundle: true,
    format: 'iife',
    globalName: 'OUCA_',
    target: 'es2020',
    platform: 'neutral',
    footer: { js: footer },
    define: { __OUCA_INITIAL_BUNDLE__: JSON.stringify(bundleJson) },
    metafile: true,
    logLevel: 'warning',
  });
  mkdirSync(resolve(root, 'dist/meta'), { recursive: true });
  writeFileSync(resolve(root, 'dist/meta/loader.json'), JSON.stringify(result.metafile));
}
