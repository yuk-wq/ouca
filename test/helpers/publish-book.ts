// 「メニューを公開」のテストが共有する補助（T4-2。#27）。検証の入力 MenuSheets を、テストダブルのスプレッドシートのタブに書く。ダミーデータだけを使う。
import { installGas, type Gas } from '../fakes/gas';
import { MENU_TABS, historyHeaders, type TabName } from '../../src/server/sheets/schema';
import type { MenuSheets } from '../../src/shared/menu/types';
import type { PublishClock } from '../../src/server/publish/publish';
import { baseSheets, toRaw } from './menu-fixtures';

export const PUBLISHED_DATA = '_公開データ' satisfies TabName;
export const HISTORY = '_公開の履歴' satisfies TabName;
export const ERROR_LOG_TAB = '_記録' satisfies TabName;

/** 9字の ID（先頭の英字 b、残りの8字は 0 を詰めた番号）。 */
export const beanId = (n: number): string => `b${String(n).padStart(8, '0')}`;

/**
 * 表示中の豆が8行ある、誤りのない入力。豆は 2〜9 行目で、5行目が「ケニア」。
 * 豆の項目の値は基準と同じ（焙煎度 4、酸味 3）で、カテゴリは STANDARD。
 */
export function eightBeans(): MenuSheets {
  const sheets = baseSheets();
  const names = [
    'エチオピア',
    'ブラジル',
    'コロンビア',
    'ケニア',
    'グアテマラ',
    'ルワンダ',
    'ペルー',
    'タンザニア',
  ];
  const template = sheets.products.rows[0]!;
  sheets.products = {
    rows: names.map((name, i) => ({ ...template, id: beanId(i + 1), name })),
    rowNumbers: names.map((_, i) => i + 2),
  };
  return sheets;
}

/** テストダブルの乱数（ID の採番用）。同じ種なら同じ並び。 */
export function lcg(seed = 7): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/** 2026-12-19 09:30:15（日本時間）に公開する。 */
export const CLOCK: PublishClock = {
  now: new Date('2026-12-19T00:30:15Z'),
  suffix: 'ab12',
  random: lcg(),
};
export const CLOCK_PUBLISHED_AT = '2026-12-19T09:30:15+09:00';
export const CLOCK_VERSION = '20261219-093015-ab12';

/** 2回目の公開（1時間後、別の乱数）。 */
export const CLOCK_LATER: PublishClock = {
  now: new Date('2026-12-19T01:30:15Z'),
  suffix: 'cd34',
  random: lcg(11),
};

export type BookOptions = {
  /** `_リスト` タブのアイコンの列（B列）に置く、アイコンセットの名前。 */
  icons?: string[];
  /** `_公開の履歴` の既存の行（見出しの下）。null ならタブを作らない。既定は見出しだけ。 */
  history?: string[][] | null;
  /** `_記録` の既存の行（見出しの下）。null ならタブを作らない。既定は見出しだけ。 */
  errorLog?: string[][] | null;
  /** `_公開データ` に前回の公開で置いたセル（行ごと）。 */
  published?: unknown[][];
};

/** 検証する12のタブと、`_公開データ`、`_公開の履歴`、`_記録`、`_リスト` を置いたテストダブルのスプレッドシート。 */
export function bookWith(sheets: MenuSheets, options: BookOptions = {}): Gas {
  const gas = installGas();
  const raw = toRaw(sheets);
  gas.addTab('シート1');
  for (const key of Object.keys(MENU_TABS) as (keyof typeof MENU_TABS)[]) {
    if (key === 'customers') continue;
    gas.addTab(MENU_TABS[key], raw[key] as unknown[][]);
  }
  gas.addTab(PUBLISHED_DATA, options.published ?? []);
  if (options.history !== null)
    gas.addTab(HISTORY, [historyHeaders(1), ...(options.history ?? [])]);
  if (options.errorLog !== null)
    gas.addTab(ERROR_LOG_TAB, [['日時', '種類', '受付番号', '内容'], ...(options.errorLog ?? [])]);
  gas.addTab(
    '_リスト',
    (options.icons ?? []).map((name) => ['', name]),
  );
  return gas;
}

/** セルの表示の文字（テストダブルの取り出し口）。 */
export const cellOf = (gas: Gas, tab: string, row: number, col: number): string =>
  gas.tab(tab)?.display(row, col) ?? '';

/** 1列目から数えた列の番号を、そのタブの1行目の見出しで探す。 */
export function columnOfHeader(gas: Gas, tab: string, header: string, width = 26): number {
  const headers = gas.tab(tab)!.displayRow(1, width);
  const at = headers.indexOf(header);
  if (at < 0) throw new Error(`${tab}に見出し『${header}』がない`);
  return at + 1;
}

/** `_公開データ` の A1 から A 列を下へ、空のセルの手前までをつないだ文字。 */
export function publishedMenuJson(gas: Gas): string {
  const tab = gas.tab(PUBLISHED_DATA)!;
  let out = '';
  for (let r = 1; tab.display(r, 1) !== ''; r++) out += tab.display(r, 1);
  return out;
}

/** `_公開の履歴` の row 行目の「内容1」から右へ、空のセルの手前までをつないだ文字。 */
export function historyContentJson(gas: Gas, row: number): string {
  const tab = gas.tab(HISTORY)!;
  let out = '';
  for (let c = 4; tab.display(row, c) !== ''; c++) out += tab.display(row, c);
  return out;
}
