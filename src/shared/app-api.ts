// アプリの API（doPost と予備の経路 getCatalog、placeOrder）の本文と応答の型。画面とローダーが同じ型を前提にする。
// 形は docs/to-be/spec/loader.md §7.2、§7.3。

/** 受け付ける操作の名前。管理画面の操作の名前は含めない（adminCall からだけ呼べる）。 */
export const APP_API_OPS = ['getCatalog', 'placeOrder'] as const;
export type AppApiOp = (typeof APP_API_OPS)[number];

/** 本文。op 以外の欄の形は、モジュールと画面の取り決めで、ローダーは見ない。 */
export type AppApiRequest = { op: AppApiOp; [key: string]: unknown };

/** 拒否する理由。 */
export const APP_API_REJECTION_CODES = [
  'BAD_REQUEST',
  'UNKNOWN_OP',
  'NOT_SET_UP',
  'FAILED',
] as const;
export type AppApiRejectionCode = (typeof APP_API_REJECTION_CODES)[number];

/** 応答。systemVersion は稼働中のシステムのバージョン。NOT_SET_UP と、稼働中のバンドルを決める前の失敗のときだけ null。 */
export type AppApiResponse<T> =
  | { ok: true; systemVersion: string; data: T }
  | { ok: false; systemVersion: string | null; code: AppApiRejectionCode; detail: string };

/** doGet のアプリの経路のページが出すリンク先（Cloudflare Pages）。変えるときは「システムを更新」で届く。 */
export const APP_ENTRY_URL = 'https://ouca-coffee.pages.dev/';
