// ローダーとモジュールの取り決めの型（docs/to-be/spec/loader.md §6）。
// モジュール（src/server/）は import type だけで参照し、ローダーのコードを取り込まない。
import type { AdminRejection, RepublishResult } from '../shared/admin-api';

/** ローダーがモジュールの関数の第1引数に渡す。凍結されている。 */
export type ModuleContext = Readonly<{
  /** ローダーが開いたスプレッドシート。Web アプリの経路は保存した ID で開いたもの、メニューと時間主導のトリガーは getActive()。 */
  spreadsheet: GoogleAppsScript.Spreadsheet.Spreadsheet;
  /** 稼働中のシステムのバージョン。 */
  systemVersion: string;
  /** 稼働中のバンドルのファイルを文字列で返す。見出しにない名前は null。あるのに読めないときは例外。 */
  readFile(name: string): string | null;
}>;

export type ModuleAdminResponse = { ok: true; data: unknown } | AdminRejection;

/** モジュールの評価が返すオブジェクト。入口が呼ぶ欄が関数（一覧は配列）でなければ、ローダーは失敗として扱う。 */
export type OucaModule = {
  doGet?: (ctx: ModuleContext, e: unknown) => GoogleAppsScript.HTML.HtmlOutput;
  api?: (ctx: ModuleContext, body: Record<string, unknown>) => unknown;
  adminOps?: readonly string[];
  admin?: (ctx: ModuleContext, request: Record<string, unknown>) => ModuleAdminResponse;
  uploadOps?: readonly string[];
  upload?: (ctx: ModuleContext, op: string, form: unknown) => ModuleAdminResponse;
  menu?: (ctx: ModuleContext, action: 'publish' | 'export') => void;
  timer?: (ctx: ModuleContext, e: unknown) => void;
  /** 初期設定の、定義に合わせる処理（docs/to-be/spec/loader.md §14.6）。 */
  setup?: (ctx: ModuleContext) => void;
  /** システムを更新の「列と行の追加」（docs/to-be/spec/loader.md §15.5）。 */
  align?: (ctx: ModuleContext) => AlignOutcome;
  /** システムを更新の「メニューの公開のやり直し」と、前のバージョンに戻した後（§15.5）。 */
  republish?: (ctx: ModuleContext) => RepublishOutcome;
};

export type AlignOutcome = { type: 'done' } | { type: 'stopped'; missing: string[] };
export type RepublishOutcome = RepublishResult;
