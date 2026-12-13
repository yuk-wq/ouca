// ローダー（dist/gas/Code.js）を作る。バンドルは埋め込まない（docs/to-be/spec/loader.md §2）。
// footer は入口の一覧から作った一番外側の関数（makeEntryFooter）。
import { build as esbuild } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export async function buildLoader(root, footer) {
  const result = await esbuild({
    entryPoints: [resolve(root, 'src/loader/main.ts')],
    outfile: resolve(root, 'dist/gas/Code.js'),
    bundle: true,
    format: 'iife',
    globalName: 'OUCA_',
    target: 'es2020',
    platform: 'neutral',
    footer: { js: footer },
    metafile: true,
    logLevel: 'warning',
  });
  mkdirSync(resolve(root, 'dist/meta'), { recursive: true });
  writeFileSync(resolve(root, 'dist/meta/loader.json'), JSON.stringify(result.metafile));
}
