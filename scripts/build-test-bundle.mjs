// テスト用スクリプトにだけ送る TestBundle.js を作る（docs/to-be/spec/loader.md §14.8）。dist/gas/ には含めない。
import { build as esbuild } from 'esbuild';
import { resolve } from 'node:path';

/** src/loader/test-install.ts を、別の IIFE（OUCA_TEST_）にまとめた JavaScript */
export async function buildInstallerJs(root) {
  const result = await esbuild({
    entryPoints: [resolve(root, 'src/loader/test-install.ts')],
    write: false,
    bundle: true,
    format: 'iife',
    globalName: 'OUCA_TEST_',
    target: 'es2020',
    platform: 'neutral',
    logLevel: 'warning',
  });
  return result.outputFiles[0].text;
}

/** バンドルの JSON と、一番外側の関数 installTestBundle を持つファイルの中身 */
export function makeTestBundleSource({ bundleJson, installerJs }) {
  return `${installerJs}\nvar OUCA_TEST_BUNDLE_JSON_ = ${JSON.stringify(bundleJson)};\nfunction installTestBundle() {\n  return OUCA_TEST_.installTestBundle(OUCA_TEST_BUNDLE_JSON_);\n}\n`;
}
