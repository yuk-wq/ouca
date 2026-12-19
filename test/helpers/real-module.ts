// 本物のモジュール（src/server/module.ts）を、ビルドと同じ設定（scripts/module-build-options.mjs）でローダーに渡す補助。
import { resolve } from 'node:path';
import { buildSync } from 'esbuild';
// @ts-expect-error .mjs には型がない
import { moduleBuildOptions, wrapModuleSource } from '../../scripts/module-build-options.mjs';
import { makeBundle, type Gas } from '../fakes/gas';

let cached: string | undefined;

/** モジュールのコード（関数の本体の文字列）。1回だけビルドする。 */
export function realModuleSource(): string {
  if (cached === undefined) {
    const result = buildSync(
      moduleBuildOptions(resolve(__dirname, '../..'), {
        version: '0.0.0-test',
        logLevel: 'silent',
      }),
    );
    cached = wrapModuleSource(result.outputFiles[0]!.text) as string;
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
