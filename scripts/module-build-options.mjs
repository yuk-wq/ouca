// モジュール（src/server/module.ts）の esbuild の設定と、関数の本体の文字列への包み方。
// scripts/build.mjs とテスト（test/helpers/real-module.ts）が同じものを使う（docs/to-be/spec/loader.md §2）。
import { resolve } from 'node:path';

export const MODULE_GLOBAL_NAME = '__ouca_module__';

export function moduleBuildOptions(root, { version, ...extra }) {
  return {
    entryPoints: [resolve(root, 'src/server/module.ts')],
    write: false,
    bundle: true,
    format: 'iife',
    globalName: MODULE_GLOBAL_NAME,
    target: 'es2020',
    platform: 'neutral',
    define: { __APP_VERSION__: JSON.stringify(version) },
    ...extra,
  };
}

/** 先頭に 'use strict';、末尾に return <名前>; を付けた、関数の本体の文字列。 */
export function wrapModuleSource(outputText) {
  return `'use strict';\n${outputText}\nreturn ${MODULE_GLOBAL_NAME};\n`;
}
