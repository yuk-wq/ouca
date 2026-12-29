// 初期設定と「定義に合わせる」処理のテストが共有する補助（テストダブルのシートの読み取りと、期待する値の作り方）。
import { vi } from 'vitest';
import type { ModuleContext } from '../../src/loader/contract';
import { TABS, type ColumnDef, type TabDef } from '../../src/server/sheets/schema';
import { installGas, type Gas } from '../fakes/gas';

/** 乱数を決まった並びにする（ID の採番）。vi.restoreAllMocks で戻る */
export function seedRandom(seed = 1): void {
  let state = seed;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  });
}

/** 既定の「シート1」だけの、空のスプレッドシート */
export function emptySpreadsheet(): Gas {
  const gas = installGas();
  gas.addTab('シート1');
  return gas;
}

export const ctxOf = (version = '1.0.0'): ModuleContext =>
  Object.freeze({
    spreadsheet: SpreadsheetApp.getActive()!,
    systemVersion: version,
    readFile: () => null,
  });

export const def = (name: string): TabDef => {
  const found = TABS.find((t) => t.name === name);
  if (!found) throw new Error(`定義にないタブ: ${name}`);
  return found;
};

/** セルの表示の文字にしたときの、期待する値（真偽は TRUE、FALSE） */
export const show = (v: unknown): string =>
  v === null || v === undefined ? '' : v === true ? 'TRUE' : v === false ? 'FALSE' : String(v);

export const columnNumber = (letters: string): number =>
  [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);

/** 表のタブの行を、見出し（定義の列の数だけ）をキーにした表示の文字で読む。空の行（チェックボックスがオフでほかの列が空の行）を除く */
export function rowsOf(gas: Gas, name: string): Record<string, string>[] {
  const tab = gas.tab(name);
  if (!tab) throw new Error(`タブがない: ${name}`);
  const columns = def(name).columns;
  const n = columns.length;
  const headers = tab.displayRow(1, n);
  const last = tab.lastRow();
  const rows: Record<string, string>[] = [];
  for (let r = 2; r <= last; r++) {
    const entries = headers.map((h, i) => [h, tab.display(r, i + 1)] as const);
    const filled = entries.some(([h, v]) => {
      const col = columns.find((c) => c.header === h);
      return col?.valueType === 'boolean' ? v === 'TRUE' : v !== '';
    });
    if (filled) rows.push(Object.fromEntries(entries));
  }
  return rows;
}

/** 範囲のどれかが、行 from から to までと、列 col を覆うか */
export const covers = (
  areas: readonly { row: number; col: number; numRows: number; numCols: number }[],
  col: number,
  from = 2,
  to = 1000,
): boolean =>
  areas.some(
    (a) =>
      a.row <= from && a.row + a.numRows - 1 >= to && a.col <= col && a.col + a.numCols - 1 >= col,
  );

export const columnsOf = (name: string): ColumnDef[] => def(name).columns;
