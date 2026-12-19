// モジュール（バンドルの Code）の入口。ローダーが `new Function` で評価して呼ぶ（docs/to-be/spec/loader.md §6.2）。
// export したものが、モジュールの欄になる。
import type { ModuleContext } from '../loader/contract';
import { formatVersionLabel } from '../shared/version';
import { publishMenu } from './publish/publish';
import { alignSheets } from './sheets/align';

export function doGet(ctx: ModuleContext, e?: unknown): GoogleAppsScript.HTML.HtmlOutput {
  void e;
  // createTemplateFromFile は使わない（docs/to-be/design.md §4.2）
  const html = ctx.readFile('index');
  if (html === null) throw new Error('index is missing');
  return HtmlService.createHtmlOutput(html).setTitle(
    `OUCA ${formatVersionLabel(ctx.systemVersion)}`,
  );
}

export const adminOps: readonly string[] = [];
export const uploadOps: readonly string[] = [];

/** 初期設定のモジュールの部分（docs/to-be/spec/loader.md §14.6）。定義に合わせる。判定に含むタブが欠けているときは、何も変えずに例外にする */
export function setup(ctx: ModuleContext): void {
  const result = alignSheets(ctx.spreadsheet, { random: Math.random });
  if (result.type === 'stopped') {
    throw new Error(`tabs are missing: ${result.missing.join(', ')}`);
  }
}

/** メニュー OUCA の操作（docs/to-be/spec/loader.md §6.2）。`export` は T4-6 が作るまで、知らない action と同じく例外にする */
export function menu(ctx: ModuleContext, action: 'publish' | 'export'): void {
  if (action === 'publish') {
    publishMenu(ctx);
    return;
  }
  throw new Error(`unsupported menu action: ${String(action)}`);
}
