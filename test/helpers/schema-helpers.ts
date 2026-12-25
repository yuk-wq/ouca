// schema 系のテスト（src/server/sheets/schema.test.ts ほか）で共有するヘルパー。
import { expect } from 'vitest';
import type { ItemRow } from '../../src/shared/types';
import {
  INITIAL_ROWS,
  LISTS,
  TABS,
  normalizeHeader,
  type ColumnDef,
  type DashboardTable,
  type ListDef,
  type TabDef,
} from '../../src/server/sheets/schema';

export const nth = <T>(a: readonly T[], i: number): T => {
  const v = a[i];
  if (v === undefined) throw new Error(`${i} 番目がない`);
  return v;
};

export const getTab = (name: string): TabDef => {
  const t = TABS.find((x) => x.name === name);
  if (!t) throw new Error(`定義にタブ「${name}」がない`);
  return t;
};
export const headersOf = (name: string): string[] => getTab(name).columns.map((c) => c.header);
export const getCol = (tab: string, header: string): ColumnDef => {
  const c = getTab(tab).columns.find((x) => x.header === header);
  if (!c) throw new Error(`タブ「${tab}」に列「${header}」がない`);
  return c;
};
export const getList = (name: string): ListDef => {
  const l = LISTS.find((x) => x.name === name);
  if (!l) throw new Error(`_リスト に「${name}」がない`);
  return l;
};
export const dropdownValues = (tab: string, header: string): string[] => {
  const v = getCol(tab, header).validation;
  if (v.type !== 'dropdown' || v.source.kind !== 'values')
    throw new Error(`「${tab}」の「${header}」は値のプルダウンでない`);
  return [...v.source.values];
};
export const allColumns = (): { tab: TabDef; col: ColumnDef }[] =>
  TABS.flatMap((tab) => tab.columns.map((col) => ({ tab, col })));

export const allKeys = <T>(o: { [K in keyof T]-?: true }): string[] => Object.keys(o);
export const exactKeys =
  <T>() =>
  <O extends { [K in keyof T]-?: true }>(
    o: O & Record<Exclude<keyof O, keyof T>, never>,
  ): string[] =>
    Object.keys(o);
export const sorted = (a: readonly string[]): string[] => [...a].sort();

/** 定義のタブの列の欄名（行の型の欄名）が、行の型の欄と1対1になる。 */
export const expectFieldsMatch = (tab: string, keys: string[]): void => {
  const fields = getTab(tab)
    .columns.map((c) => c.field)
    .sort();
  expect(fields, tab).toEqual(sorted(keys));
};

export const mkItem = (over: Partial<ItemRow> = {}): ItemRow => ({
  id: 'i0',
  name: '焙煎度',
  kind: '段階評価',
  levels: 7,
  endLow: '浅',
  endHigh: '深',
  display: 'ドット',
  group: '',
  onCard: true,
  onDetail: true,
  revision: 1,
  ...over,
});

export type HeaderRows = Record<string, Record<string, unknown>[]>;
export const candidates = (list: ListDef, rows: HeaderRows): unknown[] => {
  const trim = (v: unknown): unknown => (typeof v === 'string' ? normalizeHeader(v) : v);
  const out: unknown[] = [...list.builtins];
  for (const src of list.sources)
    for (const row of rows[src.tab] ?? []) {
      if (src.where) {
        const cell = trim(row[src.where.header]);
        const actual =
          src.where.equals === false && (cell === '' || cell === undefined) ? false : cell;
        if (actual !== src.where.equals) continue;
      }
      const v = trim(row[src.header]);
      if (v !== '' && v !== undefined && !out.includes(v)) out.push(v);
    }
  return out;
};

export const byHeader = (tab: string, seeds: object[]): Record<string, unknown>[] =>
  seeds.map((seed) =>
    Object.fromEntries(
      getTab(tab)
        .columns.filter((c) => c.field in seed)
        .map((c) => [c.header, (seed as Record<string, unknown>)[c.field]]),
    ),
  );
export const initialRows: HeaderRows = {
  項目: byHeader('項目', INITIAL_ROWS.items),
  カテゴリ: byHeader('カテゴリ', INITIAL_ROWS.categories),
};

export const TABLE_TABS = [
  '設定',
  'カテゴリ',
  '受け取り方法',
  '注文時の選択肢',
  'アイコン',
  '豆',
  '項目',
  '選択肢',
  '区分け',
  '絞り込み',
  '並べ替え',
  '文言',
  'DB',
  '注文明細',
  'お客さん',
  '_公開の履歴',
  '_記録',
];

/** 個人情報のマークの付け忘れと、付ける場所の誤りの一覧。個人情報を持つタブの列と、ダッシュボードの表の固定の見出しは、すべてマークを持つ */
export function personalMarkProblems(
  tabs: readonly TabDef[],
  tables: readonly DashboardTable[],
): string[] {
  const inTabs = tabs.flatMap((t) =>
    t.columns.flatMap((c) => {
      const where = `${t.name}の「${c.header}」`;
      if (t.personal) return c.personal === undefined ? [`${where}: マークが未設定`] : [];
      return c.personal === undefined || c.personal === 'none'
        ? []
        : [`${where}: 個人情報を持たないタブにマークがある`];
    }),
  );
  const inTables = tables.flatMap((t) =>
    t.headers
      .filter((h) => t.personal[h] === undefined)
      .map((h) => `ダッシュボードの ${t.key} の表の「${h}」: マークが未設定`),
  );
  return [...inTabs, ...inTables];
}
