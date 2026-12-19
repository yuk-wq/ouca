// 本物のモジュール（src/server/module.ts）を、ビルドと同じ形（scripts/build.mjs の 2）でローダーに渡す補助。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { makeBundle, type Gas } from '../fakes/gas';

const NAME = '__ouca_module__';
let cached: string | undefined;

/** モジュールのコード（関数の本体の文字列）。1回だけビルドする。 */
export function realModuleSource(): string {
  if (cached === undefined) {
    // scripts/build.mjs の設定とずれたら落ちる
    const build = readFileSync(resolve(__dirname, '../../scripts/build.mjs'), 'utf8');
    for (const setting of [
      `const NAME = '${NAME}'`,
      'bundle: true',
      "format: 'iife'",
      'globalName: NAME',
      "target: 'es2020'",
      "platform: 'neutral'",
      "`'use strict';\\n${moduleResult.outputFiles[0].text}\\nreturn ${NAME};\\n`",
    ]) {
      if (!build.includes(setting)) throw new Error(`scripts/build.mjs と設定がずれた: ${setting}`);
    }
    const result = buildSync({
      entryPoints: [resolve(__dirname, '../../src/server/module.ts')],
      write: false,
      bundle: true,
      format: 'iife',
      globalName: NAME,
      target: 'es2020',
      platform: 'neutral',
      define: { __APP_VERSION__: JSON.stringify('0.0.0-test') },
      logLevel: 'silent',
    });
    cached = `'use strict';\n${result.outputFiles[0]!.text}\nreturn ${NAME};\n`;
  }
  return cached;
}

export const ADMIN_PAGE_HTML = '<p>admin-page-from-bundle</p>';

/** 本物のモジュールと、管理画面の HTML（admin）を持つバンドルで、初期設定の済んだ状態にする。 */
export function setUpWithRealModule(gas: Gas, version = '1.2.3'): void {
  gas.setUp(
    makeBundle({
      version,
      code: realModuleSource(),
      extraFiles: [{ name: 'admin', type: 'HTML', source: ADMIN_PAGE_HTML }],
    }),
  );
}
