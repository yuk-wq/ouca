// モジュール（バンドルの Code）の入口。ローダーが `new Function` で評価して呼ぶ（docs/to-be/spec/loader.md §6.2）。
// export したものが、モジュールの欄になる。1回目の依頼では形だけ。中身は2回目に実装する。
import type { ModuleContext } from '../loader/contract';

export function doGet(ctx: ModuleContext, e?: unknown): GoogleAppsScript.HTML.HtmlOutput {
  void ctx;
  void e;
  throw new Error('未実装');
}

// TODO(論点): 形だけ。実装では空の配列にする
export const adminOps: readonly string[] = ['未実装'];
export const uploadOps: readonly string[] = ['未実装'];
