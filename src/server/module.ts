// モジュール（バンドルの Code）の入口。ローダーが `new Function` で評価して呼ぶ（docs/to-be/spec/loader.md §6.2）。
// export したものが、モジュールの欄になる。
import type { ModuleContext } from '../loader/contract';
import { formatVersionLabel } from '../shared/version';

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
