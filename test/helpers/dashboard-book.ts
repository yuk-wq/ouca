// ダッシュボード、名寄せ、調査用の書き出しのテスト（T4-6。#31）が共有する補助。テストダブルのスプレッドシートに、注文と明細、お客さん、豆、項目、設定を書く。ダミーデータだけを使う。
import { vi } from 'vitest';
import type { Gas } from '../fakes/gas';
import { emptySpreadsheet } from './sheet-book';
import { DASHBOARD, TABS } from '../../src/server/sheets/schema';

/** 2026-12-20（日曜）12:00 日本時間。今日を含む週の月曜は 2026-12-14 */
export const NOW = new Date('2026-12-20T03:00:00Z');
export const fixedNow = (): void => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
};

export const headersOf = (tab: string): string[] =>
  TABS.find((t) => t.name === tab)!.columns.map((c) => c.header);

/** 見出しをキーにした値から、そのタブの1行を作る。タブにない見出しは例外 */
export const rowOf = (tab: string, values: Record<string, unknown>): unknown[] => {
  const headers = headersOf(tab);
  for (const k of Object.keys(values))
    if (!headers.includes(k)) throw new Error(`${tab}に見出し『${k}』がない`);
  return headers.map((h) => values[h] ?? '');
};

/** 日本時間の日付の午前10時 */
export const at = (date: string, time = '10:00:00'): string => `${date}T${time}+09:00`;

export const order = (
  orderNo: string,
  name: string,
  date: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  状態: '新規',
  受付番号: orderNo,
  受付日時: at(date),
  名前: name,
  受け取り方法: '手渡し',
  豆代: 1000,
  送料: 0,
  合計: 1000,
  合計g: 200,
  明細: 'ケニア 200g',
  リクエストID: `req-${orderNo}`,
  端末ID: '',
  ...extra,
});

export const line = (
  orderNo: string,
  name: string,
  date: string,
  productId: string,
  grams: number,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  受付番号: orderNo,
  受付日時: at(date),
  名前: name,
  豆ID: productId,
  豆名: `注文時の名前-${productId}`,
  カテゴリ: 'STANDARD',
  量g: grams,
  '100g価格': 500,
  選択肢の料金: 0,
  小計: (500 * grams) / 100,
  項目の値: '{}',
  選択肢: '{}',
  ...extra,
});

export const customerRow = (
  orderName: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  注文の名前: orderName,
  集計に使う名前: orderName,
  確認: false,
  候補の理由: '',
  最初の注文: at('2026-11-01'),
  注文回数: 0,
  ...extra,
});

export const bean = (id: string, name: string): Record<string, unknown> => ({
  ID: id,
  表示: true,
  カテゴリ: 'STANDARD',
  名前: name,
  更新番号: 1,
});

export const scaleItem = (id: string, name: string): Record<string, unknown> => ({
  ID: id,
  項目名: name,
  種類: '段階評価',
  段階の数: 7,
  更新番号: 1,
});

export const choiceItem = (id: string, name: string): Record<string, unknown> => ({
  ID: id,
  項目名: name,
  種類: '選択式（複数選択）',
  更新番号: 1,
});

export type BookInput = {
  orders?: Record<string, unknown>[];
  lines?: Record<string, unknown>[];
  customers?: Record<string, unknown>[];
  beans?: Record<string, unknown>[];
  items?: Record<string, unknown>[];
  /** 設定タブの「集計の期間」。省略は全期間 */
  period?: string;
  /** 設定タブのそのほかの行（設定名と値） */
  settings?: [string, string][];
  /** ダッシュボードタブの初めの中身（行ごと）。省略は空のタブ */
  dashboard?: unknown[][];
};

/** 豆 b01 ケニア、b02 エチオピア。項目は段階評価の焙煎度、酸味と、選択式の味わい */
export const BEANS = [bean('b01', 'ケニア'), bean('b02', 'エチオピア')];
export const ITEMS = [
  scaleItem('i01', '焙煎度'),
  scaleItem('i02', '酸味'),
  choiceItem('i03', '味わい'),
];

/** テストダブルのスプレッドシート。記録は空にして返す */
export function dashboardBook(input: BookInput = {}): Gas {
  const gas = emptySpreadsheet();
  const settings: [string, string][] = [
    ['集計の期間', input.period ?? '全期間'],
    ...(input.settings ?? []),
  ];
  const tab = (name: string, rows: Record<string, unknown>[]) =>
    gas.addTab(name, [headersOf(name), ...rows.map((r) => rowOf(name, r))]);
  tab(
    '設定',
    settings.map(([設定名, 値]) => ({ 設定名, 値, 更新番号: 1 })),
  );
  tab('豆', input.beans ?? BEANS);
  tab('項目', input.items ?? ITEMS);
  tab('DB', input.orders ?? []);
  tab('注文明細', input.lines ?? []);
  tab('お客さん', input.customers ?? []);
  gas.addTab('ダッシュボード', input.dashboard ?? []);
  gas.resetRecords();
  return gas;
}

// ---------------------------------------------------------------------------
// ダッシュボードタブの読み取り（定義 DASHBOARD の並びの規則から、期待する位置を独立に計算する）
// ---------------------------------------------------------------------------

export type TableKey = 'beans' | 'weeks' | 'people';

/** 3つの表の、最初の列（1始まり）。人ごとの表の平均の列の数で、右端の人ごとの表だけが広がる */
export function tableColumns(
  scaleCount: number,
): Record<TableKey, { first: number; width: number }> {
  let next = DASHBOARD.firstTableColumn;
  const out = {} as Record<TableKey, { first: number; width: number }>;
  for (const t of DASHBOARD.tables) {
    const width = t.headers.length + (t.perItem ? scaleCount : 0);
    out[t.key] = { first: next, width };
    next += width + DASHBOARD.gapColumns;
  }
  return out;
}

/** 表の見出しと、見出しの下の行（最初の列が空になるまで）。値は表示の文字 */
export function readTable(
  gas: Gas,
  key: TableKey,
  scaleCount = 0,
): { headers: string[]; rows: string[][] } {
  const tab = gas.tab('ダッシュボード')!;
  const { first, width } = tableColumns(scaleCount)[key];
  const headers = tab.displayRow(DASHBOARD.headerRow, first + width - 1).slice(first - 1);
  const rows: string[][] = [];
  for (let r = DASHBOARD.headerRow + 1; tab.display(r, first) !== ''; r++) {
    rows.push(tab.displayRow(r, first + width - 1).slice(first - 1));
  }
  return { headers, rows };
}

/** 表の1行を、見出しをキーにした値にする */
export const asRecords = (t: { headers: string[]; rows: string[][] }): Record<string, string>[] =>
  t.rows.map((r) => Object.fromEntries(t.headers.map((h, i) => [h, r[i] ?? ''])));

/** ダッシュボードタブのセル（A1 形式の番地。例 A2）の表示の文字 */
export function cellAt(gas: Gas, a1: string): string {
  const m = /^([A-Z]+)(\d+)$/.exec(a1)!;
  const col = [...m[1]!].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  return gas.tab('ダッシュボード')!.display(Number(m[2]), col);
}

/** お客さんタブの行を、見出しをキーにした表示の文字で読む（2行目から） */
export function customerCells(gas: Gas): Record<string, string>[] {
  const tab = gas.tab('お客さん')!;
  const n = headersOf('お客さん').length;
  const headers = tab.displayRow(1, n);
  const rows: Record<string, string>[] = [];
  for (let r = 2; r <= tab.lastRow(); r++) {
    rows.push(Object.fromEntries(headers.map((h, i) => [h, tab.display(r, i + 1)])));
  }
  return rows;
}
