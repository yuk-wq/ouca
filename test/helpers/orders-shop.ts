// 初期設定が済んだスプレッドシート（DB タブの「入金確認」に、定義どおり列全体のチェックボックスの入力規則が付く）の上で、注文の操作を動かす補助（#279）。
// テストダブルの違い得る点: チェックボックスを置いた空の行を getLastRow が数える動きと、空のセルを FALSE と読む動きは、本物のシートでは未確認（U-4（#73）で確認する）。
import type { Gas } from '../fakes/gas';
import * as mod from '../../src/server/module';
import { TABS, splitIntoCells } from '../../src/server/sheets/schema';
import { SERVER_VERSION, orderCatalog } from './order-book';
import { ctxOf, emptySpreadsheet, seedRandom } from './sheet-book';

export const DB_HEADERS = TABS.find((t) => t.name === 'DB')!.columns.map((c) => c.header);

/** 1始まりの列の番号（今のシートの見出しで探す） */
export function dbColumn(gas: Gas, header: string): number {
  const view = gas.tab('DB')!;
  for (let c = 1; c <= 30; c++) if (view.display(1, c) === header) return c;
  throw new Error(`DB に見出し『${header}』がない`);
}

/** 初期設定が済み、公開中のメニューがあるスプレッドシート。記録は空にして返す */
export function shop(): Gas {
  seedRandom();
  const gas = emptySpreadsheet();
  mod.setup(ctxOf(SERVER_VERSION));
  const catalog = orderCatalog();
  const published = SpreadsheetApp.getActive()!.getSheetByName('_公開データ')!;
  splitIntoCells(JSON.stringify(catalog)).forEach((part, i) =>
    published.getRange(i + 1, 1).setValue(part),
  );
  published.getRange(1, 2, 1, 2).setValues([[catalog.version, catalog.publishedAt]]);
  gas.resetRecords();
  return gas;
}

/** DB タブの1行の値。書かなかった列は空（入金確認はオフ） */
export const order = (
  orderNo: string,
  receivedAt: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  状態: '新規',
  受付番号: orderNo,
  受付日時: receivedAt,
  名前: 'テスト太郎',
  受け取り方法: '手渡し',
  豆代: 1000,
  送料: 0,
  合計: 1000,
  合計g: 200,
  明細: 'ケニア 200g',
  入金確認: false,
  ...extra,
});

/** DB タブの fromRow 行目から、注文を順に書く。シートにない列の値は書かない */
export function writeOrders(
  gas: Gas,
  orders: readonly Record<string, unknown>[],
  fromRow = 2,
): void {
  const sheet = SpreadsheetApp.getActive()!.getSheetByName('DB')!;
  orders.forEach((o, i) => {
    for (const [header, value] of Object.entries(o)) {
      if (sheet.getRange(1, 1, 1, sheet.getMaxColumns()).getDisplayValues()[0]!.includes(header)) {
        sheet.getRange(fromRow + i, dbColumn(gas, header)).setValue(value);
      }
    }
  });
  gas.resetRecords();
}

/** 連番の注文。i が大きいほど新しい（2026-12-01 の 0:00 から1分ずつ） */
export const nth = (i: number, extra: Record<string, unknown> = {}) =>
  order(
    `261201-${String(i).padStart(3, '0')}`,
    `2026-12-01T${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}:00+09:00`,
    extra,
  );

export function call(op: string, args: unknown = {}) {
  return mod.admin(ctxOf(SERVER_VERSION), { op, systemVersion: SERVER_VERSION, args });
}

export function ok<T>(op: string, args: unknown = {}): T {
  const res = call(op, args);
  if (!res.ok) throw new Error(`拒否された: ${res.code} ${res.detail}`);
  return res.data as T;
}

export type Listed = {
  orders: { orderNo: string; status: string; receivedAt: string; paymentConfirmed: boolean }[];
  truncated: boolean;
  matchedCount: number;
  unconfirmedPaymentCount: number | null;
};

/** 全期間の一覧（画面の「新規」が使う形。開始日なし、終了日は今日） */
export const listAll = (status: string | null = null) =>
  ok<Listed>('listOrders', { from: null, to: '2026-12-31', status });
