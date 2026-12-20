// T2-2（#13）スプレッドシート構成の定義。src/server/sheets/schema.ts のテスト。
// 定義の値を写した確認は書かない。関数の振る舞い、定義の全体で成り立つ性質（定義どうし、行の型との照合）、
// 間違えるとオーナーやお客さんに見える少数の決定を確かめる。
// テストの名前に、Issue #13 の要件のシナリオの名前を入れる。
// GAS の上でしか確かめられないこと（保護の警告が実際に出る、色が付くなど）は、ここでは確かめない。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  AddedIconRow,
  BandRow,
  CategoryRow,
  CustomerRow,
  DeliveryRow,
  DisplayLabel,
  FilterRow,
  ItemKindLabel,
  ItemRow,
  OrderChoiceRow,
  OrderLineRow,
  OrderRow,
  OrderStatus,
  ProductRow,
  PublishHistoryEntry,
  SettingsRow,
  SortDirectionLabel,
  SortRow,
  TextRow,
  ValidatedTab,
} from '../../shared/types';
import * as schema from './schema';
import {
  COLOR_CODES,
  CONDITIONAL_FORMAT_COLORS,
  DASHBOARD,
  ERROR_LOG,
  ID_PREFIXES,
  INITIAL_ROWS,
  LISTS,
  OPTIONS_TAB,
  PROTECTION_STYLE,
  PUBLISHED_DATA_CELLS,
  PUBLISH_HISTORY,
  SETTING_ROWS,
  TABS,
  TEXT_ROWS,
  dashboardTables,
  excessRowCount,
  findHeaderIndex,
  historyHeaders,
  normalizeHeader,
  splitIntoCells,
  type ColumnDef,
  type ListDef,
  type TabDef,
} from './schema';

const nth = <T>(a: readonly T[], i: number): T => {
  const v = a[i];
  if (v === undefined) throw new Error(`${i} 番目がない`);
  return v;
};

const getTab = (name: string): TabDef => {
  const t = TABS.find((x) => x.name === name);
  if (!t) throw new Error(`定義にタブ「${name}」がない`);
  return t;
};
const headersOf = (name: string): string[] => getTab(name).columns.map((c) => c.header);
const getCol = (tab: string, header: string): ColumnDef => {
  const c = getTab(tab).columns.find((x) => x.header === header);
  if (!c) throw new Error(`タブ「${tab}」に列「${header}」がない`);
  return c;
};
const getList = (name: string): ListDef => {
  const l = LISTS.find((x) => x.name === name);
  if (!l) throw new Error(`_リスト に「${name}」がない`);
  return l;
};
const dropdownValues = (tab: string, header: string): string[] => {
  const v = getCol(tab, header).validation;
  if (v.type !== 'dropdown' || v.source.kind !== 'values')
    throw new Error(`「${tab}」の「${header}」は値のプルダウンでない`);
  return [...v.source.values];
};
const allColumns = (): { tab: TabDef; col: ColumnDef }[] =>
  TABS.flatMap((tab) => tab.columns.map((col) => ({ tab, col })));

// 型の欄を、型チェックで漏れなく並べるための関数。型に欄を足す、外すと、型チェックで落ちる。
const allKeys = <T>(o: { [K in keyof T]-?: true }): string[] => Object.keys(o);
/** allKeys と同じだが、T にない欄名を書くと型の誤りにする（T が {} のときも気づく）。 */
const exactKeys =
  <T>() =>
  <O extends { [K in keyof T]-?: true }>(
    o: O & Record<Exclude<keyof O, keyof T>, never>,
  ): string[] =>
    Object.keys(o);
const sorted = (a: readonly string[]): string[] => [...a].sort();

/** 定義のタブの列の欄名（行の型の欄名）が、行の型の欄と1対1になる。 */
const expectFieldsMatch = (tab: string, keys: string[]): void => {
  const fields = getTab(tab)
    .columns.map((c) => c.field)
    .sort();
  expect(fields, tab).toEqual(sorted(keys));
};

const mkItem = (over: Partial<ItemRow> = {}): ItemRow => ({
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

// _リスト の候補を、定義の元（タブ、列、条件）から作る。タブごとの行は、見出しの文字で値を引く。
// 値は前後の空白を取り除いて比べ、空白だけは除く。組み込みと同じ値は組み込みを優先する。
// equals が false の条件は、空のセルも false とみなす。
type HeaderRows = Record<string, Record<string, unknown>[]>;
const candidates = (list: ListDef, rows: HeaderRows): unknown[] => {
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
/** 行の型の欄名の行を、タブの定義を通して、見出しの文字の行にする。 */
const byHeader = (tab: string, seeds: object[]): Record<string, unknown>[] =>
  seeds.map((seed) =>
    Object.fromEntries(
      getTab(tab)
        .columns.filter((c) => c.field in seed)
        .map((c) => [c.header, (seed as Record<string, unknown>)[c.field]]),
    ),
  );
const initialRows: HeaderRows = {
  項目: byHeader('項目', INITIAL_ROWS.items),
  カテゴリ: byHeader('カテゴリ', INITIAL_ROWS.categories),
};

const TABLE_TABS = [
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

describe('T2-2 スプレッドシート構成の定義', () => {
  describe('シナリオアウトライン: 設計書のタブが定義にある', () => {
    it('設計書 §2 のタブと _コード が、定義にある', () => {
      expect(TABS.map((t) => t.name)).toEqual(
        expect.arrayContaining([
          '豆',
          'ダッシュボード',
          'DB',
          '設定',
          'カテゴリ',
          '受け取り方法',
          '注文時の選択肢',
          'アイコン',
          '項目',
          '選択肢',
          '区分け',
          '絞り込み',
          '並べ替え',
          '文言',
          'お客さん',
          '注文明細',
          '_公開データ',
          '_公開の履歴',
          '_記録',
          '_リスト',
          '_コード',
        ]),
      );
    });
    it('タブの名前に重なりがない', () => {
      const names = TABS.map((t) => t.name);
      expect(new Set(names).size).toBe(names.length);
    });
  });

  describe('シナリオ: 管理タブがない', () => {
    it('管理タブがなく、ボタン、状態の表示、毎週の設定、スマホ用のチェックボックスの定義がない', () => {
      expect(TABS.length).toBeGreaterThan(0);
      expect(TABS.some((t) => t.name.includes('管理'))).toBe(false);
      const exported = Object.keys(schema).join(' ');
      expect(exported).not.toMatch(/button|ボタン|status|weekly|mobile|checkbox/i);
    });
  });

  describe('シナリオ: 行を表として持つタブの見出しは1行目にあり、表でないタブは見出しの行を持たない', () => {
    it('見出しが1行目にあるのは表の17タブで、ほかは見出しの行も列も持たない', () => {
      expect(sorted(TABS.filter((t) => t.headerRow === 1).map((t) => t.name))).toEqual(
        sorted(TABLE_TABS),
      );
      for (const t of TABS.filter((x) => x.headerRow === null)) {
        expect(t.columns, t.name).toEqual([]);
      }
    });
    it('見出しの行は、表のタブだけが保護する', () => {
      for (const t of TABS) expect(t.headerProtected, t.name).toBe(t.headerRow === 1);
    });
  });

  describe('シナリオ: 見出しを探すとき、前後の空白を取り除く', () => {
    it('半角と全角の空白を、前後から取り除く', () => {
      expect(normalizeHeader(' 名前')).toBe('名前');
      expect(normalizeHeader('名前　')).toBe('名前');
      expect(normalizeHeader('　 名前 　')).toBe('名前');
    });
    it('見出しの中の空白は残す', () => {
      expect(normalizeHeader('100g 価格')).toBe('100g 価格');
    });
    it('空欄と空白だけは、空の文字になる', () => {
      expect(normalizeHeader('')).toBe('');
      expect(normalizeHeader(' 　 ')).toBe('');
    });
    it('見出しの文字で列を探す（前後の空白があっても見つかる）', () => {
      expect(findHeaderIndex(['ID', ' 名前', '価格　'], '名前')).toBe(1);
      expect(findHeaderIndex(['ID', ' 名前', '価格　'], '価格')).toBe(2);
    });
    it('ないときは -1、見つかったうち最初の列を返す', () => {
      expect(findHeaderIndex(['ID', '名前'], '説明')).toBe(-1);
      expect(findHeaderIndex([], '名前')).toBe(-1);
      expect(findHeaderIndex(['名前', '名前'], '名前')).toBe(0);
    });
  });

  describe('シナリオ: 6つのタブに、ID の列が先頭にある', () => {
    it('ID の列があるタブは ID_PREFIXES のタブと同じで、どのタブも ID が先頭の保護する列', () => {
      const withId = TABS.filter((t) =>
        t.columns.some((c) => c.header === 'ID' || c.field === 'id'),
      );
      expect(sorted(withId.map((t) => t.name))).toEqual(sorted(Object.keys(ID_PREFIXES)));
      for (const t of withId) {
        const first = nth(t.columns, 0);
        expect([first.header, first.field, first.managed], t.name).toEqual(['ID', 'id', true]);
      }
    });
    it('ID の先頭の英字は、豆が b で、ほかは1文字の英小文字で、すべて違う', () => {
      expect(ID_PREFIXES['豆']).toBe('b');
      const all = Object.values(ID_PREFIXES);
      for (const p of all) expect(p).toMatch(/^[a-z]$/);
      expect(new Set(all).size).toBe(all.length);
    });
  });

  describe('シナリオ: 文言、設定、選択肢のタブには、ID の列がない', () => {
    it('3つのタブに ID の列がない', () => {
      for (const name of ['文言', '設定', '選択肢'])
        expect(getTab(name).columns.some((c) => c.header === 'ID' || c.field === 'id')).toBe(false);
    });
  });

  describe('シナリオ: 豆タブの ID は先頭の列で、更新番号は最後の列にある', () => {
    it('更新番号の列があるのは11タブで、すべて保護する。位置は、すべて最後', () => {
      const withRevision = TABS.filter((t) => t.columns.some((c) => c.field === 'revision'));
      expect(sorted(withRevision.map((t) => t.name))).toEqual(
        sorted([
          '豆',
          '設定',
          'カテゴリ',
          '受け取り方法',
          '注文時の選択肢',
          'アイコン',
          '項目',
          '区分け',
          '絞り込み',
          '並べ替え',
          '文言',
        ]),
      );
      for (const t of withRevision) {
        const i = t.columns.findIndex((c) => c.field === 'revision');
        const c = nth(t.columns, i);
        expect([c.header, c.managed], t.name).toEqual(['更新番号', true]);
        expect(i, t.name).toBe(t.columns.length - 1);
      }
    });
  });

  describe('シナリオ: 設定タブは、設定名、値、説明、更新番号の列を持ち、更新番号は行ごとにある', () => {
    it('列は、設定名、値、説明、更新番号の順で、項目の列はない', () => {
      expect(headersOf('設定')).toEqual(['設定名', '値', '説明', '更新番号']);
    });
    it('SettingsRow の更新番号は、設定ごとに持つ形になる（仮の案 revisions。types.ts を直す）', () => {
      expectTypeOf<SettingsRow>().toHaveProperty('revisions');
    });
  });

  describe('シナリオ: 設定タブに、受付中、受付停止の文言、お知らせがある', () => {
    it('設定の行に、受付中、受付停止の文言、お知らせがあり、設定名が重ならない', () => {
      const names = SETTING_ROWS.map((r) => r.name);
      expect(names).toEqual(expect.arrayContaining(['受付中', '受付停止の文言', 'お知らせ']));
      expect(new Set(names).size).toBe(names.length);
    });
    it('設定の行の欄名は、SettingsRow の値の欄と1対1', () => {
      const keys = allKeys<Omit<SettingsRow, 'revision' | 'revisions'>>({
        accepting: true,
        closedMessage: true,
        notice: true,
        guide: true,
        maxTypes: true,
        maxTotalGrams: true,
        minGrams: true,
        maxGramsPerItem: true,
        stepGrams: true,
        gramsPerCup: true,
        favoritesEnabled: true,
        aggregationPeriod: true,
        notifyEmail: true,
      });
      expect(sorted(SETTING_ROWS.map((r) => r.field))).toEqual(sorted(keys));
    });
    it('入力の種類に合った既定値と説明がある（選択式は候補があり、既定値は候補の1つ）', () => {
      for (const r of SETTING_ROWS) {
        expect(r.description, r.name).not.toBe('');
        if (r.input === 'checkbox') expect(typeof r.defaultValue, r.name).toBe('boolean');
        else if (r.input === 'integer') expect(Number.isInteger(r.defaultValue), r.name).toBe(true);
        else expect(typeof r.defaultValue, r.name).toBe('string');
        if (r.input === 'dropdown') expect(r.options, r.name).toContain(r.defaultValue);
        else expect(r.options, r.name).toBeUndefined();
      }
    });
    it('量の既定値は、1種類の最小 ≦ 1種類の上限 ≦ 合計の上限で、刻みで割り切れる', () => {
      const d = Object.fromEntries(SETTING_ROWS.map((r) => [r.field, r.defaultValue])) as Record<
        string,
        number
      >;
      expect(d['minGrams']).toBeLessThanOrEqual(d['maxGramsPerItem'] as number);
      expect(d['maxGramsPerItem']).toBeLessThanOrEqual(d['maxTotalGrams'] as number);
      for (const k of ['minGrams', 'maxGramsPerItem', 'maxTotalGrams'])
        expect((d[k] as number) % (d['stepGrams'] as number), k).toBe(0);
    });
  });

  describe('シナリオ: 選択肢タブは、1行目が項目名、2行目が更新番号、3行目から下が候補である', () => {
    it('1行目、2行目、3行目の順で、候補は3行目から下。列の数に上限はない', () => {
      expect(OPTIONS_TAB.headerRow).toBe(1);
      expect(OPTIONS_TAB.revisionRow).toBe(2);
      expect(OPTIONS_TAB.firstOptionRow).toBe(3);
      expect(OPTIONS_TAB.maxColumns).toBeNull();
    });
  });

  describe('シナリオ: ほかのタブの更新番号は、定義の最後の列にある', () => {
    it('7つのタブの最後の列が更新番号', () => {
      for (const name of [
        'カテゴリ',
        '受け取り方法',
        '項目',
        '区分け',
        '絞り込み',
        '並べ替え',
        '文言',
      ]) {
        const last = nth(getTab(name).columns, getTab(name).columns.length - 1);
        expect(last.header, name).toBe('更新番号');
      }
    });
  });

  describe('シナリオ: 注文の状態と名寄せの確定は更新番号の対象にしない', () => {
    it.each(['DB', 'お客さん'])('「%s」に更新番号の列がない', (name) => {
      expect(getTab(name).columns.length).toBeGreaterThan(0);
      expect(getTab(name).columns.some((c) => c.field === 'revision')).toBe(false);
    });
  });

  describe('シナリオ: 豆タブの項目の値は、固定の列「項目の値」の1つのセルに JSON で持つ', () => {
    it('豆タブに、欄名 values、JSON の列「項目の値」があり、ほかの固定の列の後にある', () => {
      const t = getTab('豆');
      const i = t.columns.findIndex((c) => c.field === 'values');
      expect(i).toBeGreaterThanOrEqual(0);
      const c = nth(t.columns, i);
      expect(c.header).toBe('項目の値');
      expect(c.valueType).toBe('json');
      const others = t.columns.filter((x) => x.field !== 'values' && x.field !== 'revision');
      for (const o of others) expect(t.columns.indexOf(o), o.header).toBeLessThan(i);
    });
    it('項目の値の列は、入力規則がなく、必須でなく、スクリプトが管理しない', () => {
      const c = getCol('豆', '項目の値');
      expect(c.validation).toEqual({ type: 'none' });
      expect([c.required, c.managed]).toEqual([false, false]);
    });
    it('JSON の列は、すべて入力規則を持たない', () => {
      const jsonCols = allColumns().filter(({ col }) => col.valueType === 'json');
      expect(jsonCols.length).toBeGreaterThan(0);
      for (const { tab, col } of jsonCols)
        expect(col.validation, `${tab.name}の${col.header}`).toEqual({ type: 'none' });
    });
    it('行の型でオブジェクトの欄（values）を持つ列は、すべて valueType が json', () => {
      const objectFields = allColumns().filter(({ col }) => col.field === 'values');
      expect(objectFields.length).toBeGreaterThan(1);
      for (const { tab, col } of objectFields)
        expect(col.valueType, `${tab.name}の${col.header}`).toBe('json');
    });
  });

  describe('シナリオ: 豆とカテゴリに取扱終了の列がある', () => {
    it.each(['豆', 'カテゴリ'])('「%s」の取扱終了はチェックボックス', (name) => {
      const c = getCol(name, '取扱終了');
      expect(c.field).toBe('discontinued');
      expect(c.validation).toEqual({ type: 'checkbox' });
    });
  });

  describe('シナリオ: 豆タブのカテゴリのプルダウンの候補は、取扱終了のカテゴリを除く', () => {
    it('豆のカテゴリの列は、_リスト の categories のプルダウン', () => {
      expect(getCol('豆', 'カテゴリ').validation).toEqual({
        type: 'dropdown',
        source: { kind: 'list', list: 'categories' },
      });
    });
    it('categories の候補は、取扱終了でないカテゴリの名前だけ', () => {
      const rows: HeaderRows = {
        カテゴリ: byHeader('カテゴリ', [
          { name: 'A', discontinued: false },
          { name: 'B', discontinued: true },
          { name: 'C', discontinued: false },
        ]),
      };
      expect(candidates(getList('categories'), rows)).toEqual(['A', 'C']);
    });
    it('候補は、同じ値を最初の1つだけ残し、空欄を除く', () => {
      const rows: HeaderRows = {
        項目: byHeader('項目', [
          { name: 'x', kind: '段階評価', group: 'G' },
          { name: 'y', kind: '段階評価', group: 'G' },
          { name: 'z', kind: '段階評価', group: '' },
        ]),
      };
      expect(candidates(getList('filterTargets'), rows)).toEqual([
        ...getList('filterTargets').builtins,
        'x',
        'y',
        'z',
        'G',
      ]);
    });
    it('組み込みと同じ値は、集めた値から除き、組み込みの1つだけを残す', () => {
      const rows: HeaderRows = {
        項目: byHeader('項目', [
          { name: 'デカフェ', kind: '段階評価', group: '' },
          { name: 'x', kind: '段階評価', group: 'お気に入り' },
        ]),
      };
      expect(candidates(getList('filterTargets'), rows)).toEqual([
        ...getList('filterTargets').builtins,
        'x',
      ]);
    });
    it('equals が false の条件は、空のセルも false とみなして候補に入れる', () => {
      const rows: HeaderRows = {
        カテゴリ: [
          { 名前: 'A', 取扱終了: '' },
          { 名前: 'B' },
          { 名前: 'C', 取扱終了: true },
          { 名前: 'D', 取扱終了: false },
        ],
      };
      expect(candidates(getList('categories'), rows)).toEqual(['A', 'B', 'D']);
    });
    it('絞り込みの候補のグループの名前は、段階評価の項目の行からだけ取る（項目名は種類を問わない）', () => {
      const rows: HeaderRows = {
        項目: byHeader('項目', [
          { name: 'x', kind: '段階評価', group: 'G1' },
          { name: 'y', kind: '選択式（複数選択）', group: 'G2' },
          { name: 'z', kind: '有無', group: 'G3' },
        ]),
      };
      expect(candidates(getList('filterTargets'), rows)).toEqual([
        ...getList('filterTargets').builtins,
        'x',
        'y',
        'z',
        'G1',
      ]);
    });
    it('値は前後の空白（全角を含む）を取り除いて比べ、空白だけの値は候補に入れない', () => {
      const rows: HeaderRows = {
        カテゴリ: [
          { 名前: ' A　', 取扱終了: false },
          { 名前: 'A', 取扱終了: false },
          { 名前: '　 ', 取扱終了: false },
        ],
      };
      expect(candidates(getList('categories'), rows)).toEqual(['A']);
    });
    it('元のタブと列の見出しは、定義にあるタブの列を指す', () => {
      for (const l of LISTS)
        for (const src of l.sources) {
          expect(headersOf(src.tab), `${l.name}`).toContain(src.header);
          if (src.where) expect(headersOf(src.tab), `${l.name} の条件`).toContain(src.where.header);
        }
    });
    it('_リスト の列は、リストごとに違う', () => {
      expect(new Set(LISTS.map((l) => l.column)).size).toBe(LISTS.length);
    });
    it('列のプルダウンが指す _リスト の名前は、すべて定義にある', () => {
      const names = new Set(LISTS.map((l) => l.name));
      let used = 0;
      for (const { tab, col } of allColumns())
        if (col.validation.type === 'dropdown' && col.validation.source.kind === 'list') {
          expect(names, `${tab.name}の${col.header}`).toContain(col.validation.source.list);
          used += 1;
        }
      expect(used).toBeGreaterThan(0);
    });
    it('定義にある _リスト は、どれかの列のプルダウンに使われている（アイコンは公開のときに書く）', () => {
      const used = new Set(
        allColumns().flatMap(({ col }) =>
          col.validation.type === 'dropdown' && col.validation.source.kind === 'list'
            ? [col.validation.source.list]
            : [],
        ),
      );
      expect(sorted(LISTS.map((l) => l.name))).toEqual(sorted([...used]));
    });
  });

  describe('シナリオ: 公開の履歴と送信失敗の記録のタブがあり、色は青で、隠れている', () => {
    it.each(['_公開の履歴', '_記録'])('「%s」は非表示、青、保護する', (name) => {
      const t = getTab(name);
      expect(t.hidden).toBe(true);
      expect(t.color).toBe('blue');
      expect(t.protection).toBe('sheet');
    });
    it('_公開の履歴の欄は PublishHistoryEntry と対応する', () => {
      expectFieldsMatch(
        '_公開の履歴',
        allKeys<PublishHistoryEntry>({
          publishedAt: true,
          schemaVersion: true,
          catalogVersion: true,
          content: true,
        }),
      );
    });
    it('_公開の履歴の見出しは、historyHeaders(1) と同じ', () => {
      expect(headersOf('_公開の履歴')).toEqual(historyHeaders(1));
    });
  });

  describe('シナリオ: 公開の履歴は、内容が5万字を超えたら右の列に分け、直近50回だけ残す', () => {
    it('残す回数は直近50回', () => {
      expect(PUBLISH_HISTORY.keep).toBe(50);
    });
    it('見出しは、固定の3列の右に、内容1、内容2、…と足す', () => {
      const h = historyHeaders(3);
      expect(h.slice(0, 3)).toEqual(historyHeaders(1).slice(0, 3));
      expect(h.slice(3)).toEqual(['内容1', '内容2', '内容3']);
      expect(historyHeaders(0)).toEqual(historyHeaders(1));
    });
    it('50回までは消さず、51回目で古い1行を消す', () => {
      expect(excessRowCount(0, 50)).toBe(0);
      expect(excessRowCount(50, 50)).toBe(0);
      expect(excessRowCount(51, 50)).toBe(1);
      expect(excessRowCount(53, 50)).toBe(3);
    });
  });

  describe('シナリオ: 送信失敗の記録は200行までで、メールアドレスと例外の文を書かない', () => {
    it('残す行数は200行で、内容にメールアドレスと例外の文を書かない', () => {
      expect(ERROR_LOG.keep).toBe(200);
      expect(ERROR_LOG.contentExcludes).toEqual(
        expect.arrayContaining(['emailAddress', 'exceptionMessage']),
      );
    });
  });

  describe('シナリオ: `_公開データ` に、メニュー、バージョン、公開日時、公開中のサーバー用の設定を置く', () => {
    it('4つのセルは重ならず、あふれた分は、メニューのセルの下に続ける', () => {
      const { menu, version, publishedAt, serverSettings, menuOverflowStart } =
        PUBLISHED_DATA_CELLS;
      const four = [menu, version, publishedAt, serverSettings];
      for (const c of [...four, menuOverflowStart]) expect(c).toMatch(/^[A-Z]+[0-9]+$/);
      expect(new Set(four).size).toBe(4);
      const m = /^([A-Z]+)([0-9]+)$/.exec(menu);
      const o = /^([A-Z]+)([0-9]+)$/.exec(menuOverflowStart);
      expect(o?.[1]).toBe(m?.[1]);
      expect(Number(o?.[2])).toBeGreaterThan(Number(m?.[2]));
    });
    it('5万字ちょうどは、分けない', () => {
      expect(splitIntoCells('a'.repeat(50000))).toEqual(['a'.repeat(50000)]);
    });
    it('5万1字は、4万5千字と5001字に分ける', () => {
      expect(splitIntoCells('a'.repeat(50001)).map((p) => p.length)).toEqual([45000, 5001]);
    });
    it('9万字は2つ、9万1字は3つに分ける', () => {
      expect(splitIntoCells('a'.repeat(90000)).map((p) => p.length)).toEqual([45000, 45000]);
      expect(splitIntoCells('a'.repeat(90001)).map((p) => p.length)).toEqual([45000, 45000, 1]);
    });
    it('空の文字は、空の1つのセルになる', () => {
      expect(splitIntoCells('')).toEqual(['']);
    });
    it('分けた文字をつなぐと、元の文字に戻る', () => {
      const text = Array.from({ length: 60000 }, (_, i) =>
        String.fromCharCode(0x3042 + (i % 80)),
      ).join('');
      expect(splitIntoCells(text).join('')).toBe(text);
    });
    it('仮: サロゲートペア（絵文字など）の途中では切らない', () => {
      // 4万5千字目の境界が、サロゲートペアの途中に当たる文字
      const text = 'a'.repeat(44999) + '\u{1F600}' + 'b'.repeat(10000);
      const parts = splitIntoCells(text);
      expect(parts.length).toBeGreaterThan(1);
      for (const p of parts)
        expect(
          /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(p),
        ).toBe(false);
      expect(parts.join('')).toBe(text);
    });
  });

  describe('シナリオ: 普段見えるタブが決まっていて、ほかのタブは隠れている', () => {
    it('普段見えるタブは、豆、ダッシュボード、DB で、ほかは隠れている', () => {
      expect(sorted(TABS.filter((t) => !t.hidden).map((t) => t.name))).toEqual(
        sorted(['DB', 'ダッシュボード', '豆']),
      );
    });
  });

  describe('シナリオ: タブの色が種類で分かれている', () => {
    it('種類と色が対応し、隠れるのは普段見えるタブ以外', () => {
      const colorOf = { visible: 'brown', ownerInput: 'gray', scriptWritten: 'blue' } as const;
      for (const t of TABS) {
        expect(t.color, t.name).toBe(colorOf[t.kind]);
        expect(t.hidden, t.name).toBe(t.kind !== 'visible');
      }
    });
    it('オーナーが入力する隠すタブは12で、注文明細と _ で始まるタブは、スクリプトが書く', () => {
      expect(sorted(TABS.filter((t) => t.kind === 'ownerInput').map((t) => t.name))).toEqual(
        sorted([
          '設定',
          'カテゴリ',
          '受け取り方法',
          '注文時の選択肢',
          'アイコン',
          '項目',
          '選択肢',
          '区分け',
          '絞り込み',
          '並べ替え',
          '文言',
          'お客さん',
        ]),
      );
      for (const t of TABS.filter((x) => x.name === '注文明細' || x.name.startsWith('_')))
        expect(t.kind, t.name).toBe('scriptWritten');
    });
    it('色の名前は、すべて色のコードを持つ', () => {
      for (const t of TABS) expect(COLOR_CODES, t.name).toHaveProperty(t.color);
      for (const c of Object.values(CONDITIONAL_FORMAT_COLORS))
        if (c !== '') expect(COLOR_CODES).toHaveProperty(c);
      const codes = Object.values(COLOR_CODES);
      for (const c of codes) expect(c).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(new Set(codes).size).toBe(codes.length);
    });
  });

  describe('シナリオ: `_コード`、`_公開の履歴`、`_記録` は、タブがそろっているかの判定に含めない', () => {
    it('3つは対象に含めず、ほかのタブは対象に含める', () => {
      const out = ['_コード', '_公開の履歴', '_記録'];
      for (const t of TABS) expect(t.inSetupCheck, t.name).toBe(!out.includes(t.name));
    });
  });

  describe('シナリオ: ダッシュボードタブに、名寄せの確認待ちの件数と3つの集計の表が定義されている', () => {
    const people = () => DASHBOARD.tables.find((t) => t.key === 'people');
    const peopleOf = (items: ItemRow[]) => dashboardTables(items).find((t) => t.key === 'people');

    it('確認待ちの件数は A列で、3つの表は豆ごと、週ごと、人ごとの順（人ごとが右端）', () => {
      expect(DASHBOARD.pendingCountColumn).toBe('A');
      expect(DASHBOARD.tables.map((t) => t.key)).toEqual(['beans', 'weeks', 'people']);
      expect(DASHBOARD.tables.filter((t) => t.perItem).map((t) => t.key)).toEqual(['people']);
    });
    it('項目ごとの列の見出しは、項目名から作る（段階評価だけが「の平均」の列を持ち、選択式と有無は列なし）', () => {
      const fixed = people()?.headers.length ?? 0;
      const tables = dashboardTables([
        mkItem({ name: '焙煎度' }),
        mkItem({ name: '味わい', kind: '選択式（複数選択）', levels: null }),
        mkItem({ name: '産地', kind: '選択式（単一選択）', levels: null }),
        mkItem({ name: 'デカフェ風', kind: '有無', levels: null }),
      ]);
      const p = tables.find((t) => t.key === 'people');
      expect(p?.headers.slice(fixed)).toEqual(['焙煎度の平均']);
    });
    it('項目が0件なら、人ごとの表は固定の列だけ', () => {
      expect(peopleOf([])?.headers).toEqual(people()?.headers);
    });
    it('種類が空欄の項目は、人ごとの表に列を作らない', () => {
      expect(peopleOf([mkItem({ name: '未設定', kind: '', levels: null })])?.headers).toEqual(
        people()?.headers,
      );
    });
    it('A列に件数、B列は空け、C列から表を並べる。表の間は1列以上空ける', () => {
      expect(DASHBOARD.firstTableColumn).toBeGreaterThanOrEqual(3);
      const t = dashboardTables([]);
      expect(nth(t, 0).firstColumn).toBe(DASHBOARD.firstTableColumn);
      for (let i = 1; i < t.length; i++) {
        const prev = nth(t, i - 1);
        expect(
          nth(t, i).firstColumn - (prev.firstColumn + prev.headers.length),
        ).toBeGreaterThanOrEqual(1);
      }
    });
    it('項目が増えても、豆ごとと週ごとの表の位置は動かない', () => {
      const cols = (items: ItemRow[]) => dashboardTables(items).map((x) => x.firstColumn);
      expect(cols([mkItem(), mkItem(), mkItem()])).toEqual(cols([]));
    });
    it('最後に更新した日時は A列で、名寄せの確認待ちの件数の下にあり、ほかのセルと表に重ならない', () => {
      const parse = (cell: string): { col: string; row: number } => {
        const m = /^([A-Z]+)(\d+)$/.exec(cell);
        if (!m) throw new Error(`セルの形が違う: ${cell}`);
        return { col: m[1] ?? '', row: Number(m[2]) };
      };
      const { pendingCount, updatedAt } = DASHBOARD;
      const cells = [
        pendingCount.labelCell,
        pendingCount.valueCell,
        updatedAt.labelCell,
        updatedAt.valueCell,
      ];
      expect(new Set(cells).size).toBe(cells.length);
      for (const c of cells) expect(parse(c).col).toBe(DASHBOARD.pendingCountColumn);
      expect(parse(updatedAt.labelCell).row).toBeGreaterThan(parse(pendingCount.valueCell).row);
      expect(parse(updatedAt.valueCell).row).toBeGreaterThan(parse(updatedAt.labelCell).row);
      expect(updatedAt.label.length).toBeGreaterThan(0);
    });
    it('グラフの範囲は列全体', () => {
      expect(DASHBOARD.chartRange).toBe('wholeColumn');
    });
  });

  describe('シナリオ: 項目タブの列名は「グループ」で、名前のほかに情報を持たない', () => {
    it('列に「グループ」があり、「まとめ」の列はなく、グループのためのタブもない', () => {
      expect(headersOf('項目')).toContain('グループ');
      expect(headersOf('項目')).not.toContain('まとめ');
      expect(TABS.some((t) => t.name.includes('グループ'))).toBe(false);
    });
  });

  describe('シナリオ: お客さんタブの列名は「集計に使う名前」である', () => {
    it('「集計に使う名前」の列があり、「まとめる名前」の列はない', () => {
      expect(headersOf('お客さん')).toContain('集計に使う名前');
      expect(headersOf('お客さん')).not.toContain('まとめる名前');
    });
  });

  describe('シナリオ: 文言タブに「既定」の列がない', () => {
    it('列は、場所、文言、更新番号で、「既定」の列はない', () => {
      expect(headersOf('文言')).toEqual(['場所', '文言', '更新番号']);
    });
    it('文言の行は、場所が重ならず、既定の文言が空でない文字', () => {
      expect(new Set(TEXT_ROWS.map((r) => r.place)).size).toBe(TEXT_ROWS.length);
      for (const r of TEXT_ROWS) expect(r.defaultText, r.place).not.toBe('');
    });
  });

  describe('シナリオ: DB タブに、お気に入りの豆の ID の列がある', () => {
    it('右端に、リクエストID、端末ID、お気に入りの豆の ID の列があり、この3つだけが非表示', () => {
      const cols = getTab('DB').columns;
      expect(cols.slice(-3).map((c) => c.header)).toEqual([
        'リクエストID',
        '端末ID',
        'お気に入りの豆の ID',
      ]);
      expect(cols.filter((c) => c.hidden)).toHaveLength(3);
    });
    it('お気に入りの豆の ID は改行で区切り、明細とお気に入り（豆名）は「、」で区切る', () => {
      expect(getCol('DB', 'お気に入りの豆の ID').separator).toBe('\n');
      expect(getCol('DB', '明細').separator).toBe('、');
      expect(getCol('DB', 'お気に入り').separator).toBe('、');
    });
    it('OrderRow に、お気に入りの豆の ID の欄（favoriteIds）を足す（types.ts を直す）', () => {
      expectTypeOf<OrderRow>().toHaveProperty('favoriteIds');
      expectTypeOf<OrderRow['favoriteIds']>().toEqualTypeOf<string[]>();
    });
  });

  describe('シナリオ: 列と設定の行と文言の行に、「列と行の追加」用の既定値がある', () => {
    it('固定の列は、すべて既定値を持つ', () => {
      expect(allColumns().length).toBeGreaterThan(0);
      for (const { tab, col } of allColumns())
        expect(col.defaultValue, `${tab.name}の${col.header}`).not.toBeUndefined();
    });
    it('更新番号は 0、ID は空の文字、文字の列は空の文字', () => {
      for (const { tab, col } of allColumns()) {
        const at = `${tab.name}の${col.header}`;
        if (col.field === 'revision') expect(col.defaultValue, at).toBe(0);
        else if (col.field === 'id') expect(col.defaultValue, at).toBe('');
        else if (col.valueType === 'text') expect(col.defaultValue, at).toBe('');
      }
    });
    it('チェックボックスの既定値は、オンにする6列のほかは、すべてオフ', () => {
      const on = new Set([
        '受け取り方法/有効',
        '注文時の選択肢/有効',
        '絞り込み/使う',
        '並べ替え/使う',
        '項目/カードに出す',
        '項目/詳細に出す',
      ]);
      const seen = new Set<string>();
      for (const { tab, col } of allColumns())
        if (col.validation.type === 'checkbox') {
          const key = `${tab.name}/${col.header}`;
          seen.add(key);
          expect(col.defaultValue, key).toBe(on.has(key));
        }
      for (const k of on) expect(seen, k).toContain(k);
    });
  });

  describe('シナリオ: タブの列が設計書と一致する', () => {
    it('列の欄名が、行の型の欄と対応する（行の型の欄がすべて列にあり、列にない欄がない）', () => {
      expectFieldsMatch(
        'カテゴリ',
        allKeys<CategoryRow>({
          id: true,
          name: true,
          price100g: true,
          decaf: true,
          icon: true,
          description: true,
          discontinued: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        '受け取り方法',
        allKeys<DeliveryRow>({
          id: true,
          name: true,
          fee: true,
          freeShippingFrom: true,
          description: true,
          enabled: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        '項目',
        allKeys<ItemRow>({
          id: true,
          name: true,
          kind: true,
          levels: true,
          endLow: true,
          endHigh: true,
          display: true,
          group: true,
          onCard: true,
          onDetail: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        '区分け',
        allKeys<BandRow>({
          id: true,
          item: true,
          name: true,
          from: true,
          to: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        '絞り込み',
        allKeys<FilterRow>({ id: true, label: true, target: true, enabled: true, revision: true }),
      );
      expectFieldsMatch(
        '並べ替え',
        allKeys<SortRow>({
          id: true,
          label: true,
          target: true,
          direction: true,
          enabled: true,
          revision: true,
        }),
      );
      expectFieldsMatch('文言', allKeys<TextRow>({ place: true, text: true, revision: true }));
      expectFieldsMatch(
        '豆',
        allKeys<ProductRow>({
          id: true,
          revision: true,
          values: true,
          visible: true,
          discontinued: true,
          soldOut: true,
          isNew: true,
          category: true,
          name: true,
          icon: true,
          emoji: true,
          tags: true,
          description: true,
          price100g: true,
        }),
      );
      expectFieldsMatch(
        'DB',
        allKeys<OrderRow>({
          status: true,
          orderNo: true,
          receivedAt: true,
          name: true,
          delivery: true,
          subtotal: true,
          shipping: true,
          total: true,
          grams: true,
          summary: true,
          favoriteNames: true,
          favoriteIds: true,
          note: true,
          requestId: true,
          deviceId: true,
        }),
      );
      expectFieldsMatch(
        '注文明細',
        allKeys<OrderLineRow>({
          orderNo: true,
          receivedAt: true,
          name: true,
          productId: true,
          productName: true,
          grams: true,
          price100g: true,
          lineTotal: true,
          values: true,
          category: true,
          choices: true,
          choicesFee: true,
        }),
      );
      expectFieldsMatch(
        '注文時の選択肢',
        allKeys<OrderChoiceRow>({
          id: true,
          name: true,
          value: true,
          fee: true,
          enabled: true,
          revision: true,
        }),
      );
      expectFieldsMatch(
        'アイコン',
        allKeys<AddedIconRow>({ id: true, name: true, image: true, revision: true }),
      );
      expectFieldsMatch(
        'お客さん',
        allKeys<CustomerRow>({
          orderName: true,
          mergedName: true,
          confirmed: true,
          reason: true,
          firstOrderedAt: true,
          orderCount: true,
        }),
      );
    });
    it('1つのタブの中で、見出しも欄名も重ならない', () => {
      for (const t of TABS) {
        expect(new Set(t.columns.map((c) => c.header)).size, t.name).toBe(t.columns.length);
        expect(new Set(t.columns.map((c) => c.field)).size, t.name).toBe(t.columns.length);
      }
    });
    it('チェックボックスの列は真偽の列で、数のプルダウンの列は整数の列', () => {
      for (const { tab, col } of allColumns()) {
        const at = `${tab.name}の${col.header}`;
        expect(col.validation.type === 'checkbox', at).toBe(col.valueType === 'boolean');
        if (col.validation.type === 'dropdown' && col.validation.source.kind === 'integers')
          expect(col.valueType, at).toBe('integer');
      }
    });
    it('行の型で number か number | null の欄の列は整数、boolean の欄の列は真偽で、ほかの欄の列はどちらでもない', () => {
      type Ints<R> = { [K in keyof R as R[K] extends number | null ? K : never]-?: true };
      type Bools<R> = { [K in keyof R as R[K] extends boolean ? K : never]-?: true };
      const expectValueTypes = (tab: string, ints: string[], bools: string[]): void => {
        for (const c of getTab(tab).columns) {
          const expected = ints.includes(c.field)
            ? 'integer'
            : bools.includes(c.field)
              ? 'boolean'
              : undefined;
          const at = `${tab}の${c.header}`;
          if (expected) expect(c.valueType, at).toBe(expected);
          else expect(['integer', 'boolean'], at).not.toContain(c.valueType);
        }
      };
      expectValueTypes(
        'カテゴリ',
        exactKeys<Ints<CategoryRow>>()({ price100g: true, revision: true }),
        exactKeys<Bools<CategoryRow>>()({ decaf: true, discontinued: true }),
      );
      expectValueTypes(
        '受け取り方法',
        exactKeys<Ints<DeliveryRow>>()({ fee: true, freeShippingFrom: true, revision: true }),
        exactKeys<Bools<DeliveryRow>>()({ enabled: true }),
      );
      expectValueTypes(
        '豆',
        exactKeys<Ints<ProductRow>>()({ price100g: true, revision: true }),
        exactKeys<Bools<ProductRow>>()({
          visible: true,
          discontinued: true,
          soldOut: true,
          isNew: true,
        }),
      );
      expectValueTypes(
        '項目',
        exactKeys<Ints<ItemRow>>()({ levels: true, revision: true }),
        exactKeys<Bools<ItemRow>>()({ onCard: true, onDetail: true }),
      );
      expectValueTypes(
        '区分け',
        exactKeys<Ints<BandRow>>()({ from: true, to: true, revision: true }),
        exactKeys<Bools<BandRow>>()({}),
      );
      expectValueTypes(
        '絞り込み',
        exactKeys<Ints<FilterRow>>()({ revision: true }),
        exactKeys<Bools<FilterRow>>()({ enabled: true }),
      );
      expectValueTypes(
        '並べ替え',
        exactKeys<Ints<SortRow>>()({ revision: true }),
        exactKeys<Bools<SortRow>>()({ enabled: true }),
      );
      expectValueTypes(
        '文言',
        exactKeys<Ints<TextRow>>()({ revision: true }),
        exactKeys<Bools<TextRow>>()({}),
      );
      expectValueTypes(
        'DB',
        exactKeys<Ints<OrderRow>>()({ subtotal: true, shipping: true, total: true, grams: true }),
        exactKeys<Bools<OrderRow>>()({}),
      );
      expectValueTypes(
        '注文明細',
        exactKeys<Ints<Omit<OrderLineRow, 'values' | 'choices'>>>()({
          grams: true,
          price100g: true,
          lineTotal: true,
          choicesFee: true,
        }),
        exactKeys<Bools<Omit<OrderLineRow, 'values' | 'choices'>>>()({}),
      );
      expectValueTypes(
        '注文時の選択肢',
        exactKeys<Ints<OrderChoiceRow>>()({ fee: true, revision: true }),
        exactKeys<Bools<OrderChoiceRow>>()({ enabled: true }),
      );
      expectValueTypes(
        'アイコン',
        exactKeys<Ints<AddedIconRow>>()({ revision: true }),
        exactKeys<Bools<AddedIconRow>>()({}),
      );
      expectValueTypes(
        '_公開の履歴',
        exactKeys<Ints<PublishHistoryEntry>>()({ schemaVersion: true }),
        exactKeys<Bools<PublishHistoryEntry>>()({}),
      );
      expectValueTypes(
        'お客さん',
        exactKeys<Ints<CustomerRow>>()({ orderCount: true }),
        exactKeys<Bools<CustomerRow>>()({ confirmed: true }),
      );
    });
    it('値のプルダウンの候補は、行の型の選べる値と同じ（種類、表示のしかた、向き、状態）', () => {
      const kinds = allKeys<Record<ItemKindLabel, unknown>>({
        段階評価: true,
        '選択式（単一選択）': true,
        '選択式（複数選択）': true,
        有無: true,
      });
      const displays = allKeys<Record<DisplayLabel, unknown>>({
        ドット: true,
        豆アイコン: true,
        バー: true,
        チップ: true,
      });
      const directions = allKeys<Record<Exclude<SortDirectionLabel, ''>, unknown>>({
        小さい順: true,
        大きい順: true,
      });
      const statuses = allKeys<Record<OrderStatus, unknown>>({
        新規: true,
        確認済み: true,
        渡し済み: true,
        キャンセル: true,
      });
      expect(sorted(dropdownValues('項目', '種類'))).toEqual(sorted(kinds));
      expect(sorted(dropdownValues('項目', '表示のしかた'))).toEqual(sorted(displays));
      expect(sorted(dropdownValues('並べ替え', '向き'))).toEqual(sorted(directions));
      expect(sorted(dropdownValues('DB', '状態'))).toEqual(sorted(statuses));
    });
    it('段階の数と区分けの「から」「まで」は、数のプルダウンで、区分けは段階の数の上限まで選べる', () => {
      const range = (tab: string, h: string) => {
        const v = getCol(tab, h).validation;
        if (v.type !== 'dropdown' || v.source.kind !== 'integers') throw new Error(`${tab}/${h}`);
        return v.source;
      };
      const levels = range('項目', '段階の数');
      for (const h of ['から', 'まで']) expect(range('区分け', h).to, h).toBe(levels.to);
    });
  });

  describe('シナリオ: 見出しとスクリプトが管理する列は保護されている', () => {
    it('警告つきの保護で、灰色に塗る', () => {
      expect(PROTECTION_STYLE).toEqual({ warningOnly: true, fill: 'gray' });
    });
    it('スクリプトだけが書くタブは、タブ全体を保護する。ダッシュボードは保護せず、ほかは見出しと管理する列だけ', () => {
      for (const t of TABS) {
        const expected =
          t.kind === 'scriptWritten'
            ? 'sheet'
            : t.name === 'ダッシュボード'
              ? 'none'
              : 'headerAndManagedColumns';
        expect(t.protection, t.name).toBe(expected);
      }
    });
    it('ID と更新番号はスクリプトが管理する列で、項目名、場所、設定の名前と説明も管理する', () => {
      for (const { tab, col } of allColumns())
        if (col.field === 'id' || col.field === 'revision')
          expect(col.managed, `${tab.name}の${col.header}`).toBe(true);
      for (const [tab, h] of [
        ['項目', '項目名'],
        ['文言', '場所'],
        ['設定', '設定名'],
        ['設定', '説明'],
      ] as const)
        expect(getCol(tab, h).managed, `${tab}の${h}`).toBe(true);
    });
    it('オーナーが直す列は保護しない（設定の値、文言、お客さんの集計に使う名前と確認）', () => {
      for (const [tab, h] of [
        ['設定', '値'],
        ['文言', '文言'],
        ['お客さん', '集計に使う名前'],
        ['お客さん', '確認'],
      ] as const)
        expect(getCol(tab, h).managed, `${tab}の${h}`).toBe(false);
    });
    it('DB は、状態以外の列をスクリプトが管理する列にする', () => {
      for (const c of getTab('DB').columns) expect(c.managed, c.header).toBe(c.header !== '状態');
    });
    it('選択肢タブの2行目（更新番号）を保護して灰色にする', () => {
      expect(OPTIONS_TAB.revisionRowManaged).toBe(true);
    });
  });

  describe('シナリオ: 必須の空欄と使わない欄の条件付き書式がある', () => {
    it('必須の空欄は薄い赤、使わない欄は灰色', () => {
      expect(CONDITIONAL_FORMAT_COLORS).toEqual({ requiredBlank: 'lightRed', unused: 'gray' });
    });
    it('豆の名前は必須で、ID と更新番号は必須にしない', () => {
      expect(getCol('豆', '名前').required).toBe(true);
      for (const { tab, col } of allColumns())
        if (col.field === 'id' || col.field === 'revision')
          expect(col.required, `${tab.name}の${col.header}`).toBe(false);
    });
    it('使わない欄の条件が見る欄は、同じタブにある。項目の段階の数と両端の名前は、段階評価のときだけ使う', () => {
      for (const { tab, col } of allColumns())
        if (col.unusedWhen)
          expect(
            tab.columns.map((c) => c.field),
            `${tab.name}の${col.header}`,
          ).toContain(col.unusedWhen.field);
      for (const h of ['段階の数', '小さい側の名前', '大きい側の名前'])
        expect(getCol('項目', h).unusedWhen, h).toEqual({
          field: 'kind',
          notEqualTo: ['段階評価'],
        });
    });
    it('項目のグループは、段階評価でないときだけ使わない欄になる（グループは段階評価の項目にだけ付ける）', () => {
      const { unusedWhen } = getCol('項目', 'グループ');
      expect(unusedWhen?.field).toBe('kind');
      const kinds = dropdownValues('項目', '種類');
      const used = kinds.filter((k) => unusedWhen?.notEqualTo.includes(k));
      expect(used).toEqual(['段階評価']);
    });
    it('使わない欄の条件に書いた値は、見る欄のプルダウンの候補にある', () => {
      for (const { tab, col } of allColumns()) {
        if (!col.unusedWhen) continue;
        const ref = tab.columns.find((c) => c.field === col.unusedWhen?.field);
        const v = ref?.validation;
        const label = `${tab.name}の${col.header}`;
        expect(v?.type === 'dropdown' && v.source.kind === 'values', label).toBe(true);
        if (v?.type !== 'dropdown' || v.source.kind !== 'values') continue;
        for (const value of col.unusedWhen.notEqualTo)
          expect(v.source.values, `${label}: ${value}`).toContain(value);
      }
    });
    it('項目の表示のしかたは、有無の項目では使わない（段階評価と選択式では使う）', () => {
      const { unusedWhen } = getCol('項目', '表示のしかた');
      expect(unusedWhen?.field).toBe('kind');
      const kinds = dropdownValues('項目', '種類');
      const used = kinds.filter((k) => unusedWhen?.notEqualTo.includes(k));
      expect(sorted(used)).toEqual(sorted(kinds.filter((k) => k !== '有無')));
    });
  });

  describe('シナリオ: 初期設定と公開時の検証が同じ定義を使う', () => {
    // src/server と src/shared の、schema.ts と テスト以外のファイルに、タブの名前の文字列がない。
    // 調査用の書き出しの文言のファイル（server/export/texts.ts）は、タブを指さず、別名の頭に付ける語（お客さん）をタブの名前と同じ文字で持つので除く
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    const src = resolve(__dirname, '../..');
    const files = [...walk(join(src, 'server')), ...walk(join(src, 'shared'))].filter(
      (p) =>
        p.endsWith('.ts') &&
        !p.endsWith('.test.ts') &&
        !p.endsWith('sheets/schema.ts') &&
        !p.endsWith('server/export/texts.ts'),
    );
    it('タブの名前を、schema.ts のほかに文字列として持たない', () => {
      expect(TABS.length).toBeGreaterThan(0);
      expect(files.length).toBeGreaterThan(0);
      for (const f of files) {
        // コメントの中の名前は、文字列として持つことにならない
        const text = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        for (const t of TABS) {
          for (const q of ["'", '"', '`'])
            expect(text.includes(`${q}${t.name}${q}`), `${f} に ${q}${t.name}${q}`).toBe(false);
        }
      }
    });
  });

  describe('シナリオ: 初期の行が現行の設定を再現する', () => {
    const items = INITIAL_ROWS.items;
    const itemNames = items.map((i) => i.name);
    const scaleItems = items.filter((i) => i.kind === '段階評価');

    it('初期の項目は6つで、項目名が重ならず、種類と表示のしかたと段階の数が列の入力規則に合う', () => {
      expect(items).toHaveLength(6);
      expect(new Set(itemNames).size).toBe(items.length);
      const lv = getCol('項目', '段階の数').validation;
      if (lv.type !== 'dropdown' || lv.source.kind !== 'integers') throw new Error('段階の数');
      for (const i of items) {
        expect(dropdownValues('項目', '種類'), i.name).toContain(i.kind);
        expect(dropdownValues('項目', '表示のしかた'), i.name).toContain(i.display);
        if (i.kind === '段階評価') {
          expect(i.levels, i.name).toBeGreaterThanOrEqual(lv.source.from);
          expect(i.levels, i.name).toBeLessThanOrEqual(lv.source.to);
        } else expect(i.levels, i.name).toBeNull();
      }
    });
    it('初期の行の欄名は、対応するタブの列にある（ID と更新番号は、スクリプトが振る）', () => {
      const check = (tab: string, seeds: object[]) => {
        const fields = getTab(tab)
          .columns.map((c) => c.field)
          .filter((f) => f !== 'id' && f !== 'revision');
        for (const s of seeds)
          expect(sorted(Object.keys(s)), tab).toEqual(sorted(fields as string[]));
      };
      check('カテゴリ', INITIAL_ROWS.categories);
      check('受け取り方法', INITIAL_ROWS.deliveries);
      check('項目', INITIAL_ROWS.items);
      check('区分け', INITIAL_ROWS.bands);
      check('絞り込み', INITIAL_ROWS.filters);
      check('並べ替え', INITIAL_ROWS.sorts);
    });
    it('区分けは、段階評価の項目について、1から段階の数までを、重ならず隙間なく分ける', () => {
      const allowed = candidates(getList('scaleItems'), initialRows);
      for (const b of INITIAL_ROWS.bands) expect(allowed, b.name).toContain(b.item);
      for (const item of scaleItems) {
        const bands = INITIAL_ROWS.bands
          .filter((b) => b.item === item.name)
          .sort((a, b) => (a.from ?? 0) - (b.from ?? 0));
        if (bands.length === 0) continue;
        expect(nth(bands, 0).from, item.name).toBe(1);
        expect(nth(bands, bands.length - 1).to, item.name).toBe(item.levels);
        for (let i = 1; i < bands.length; i++)
          expect(nth(bands, i).from, item.name).toBe((nth(bands, i - 1).to ?? 0) + 1);
        for (const b of bands) expect(b.from ?? 0, b.name).toBeLessThanOrEqual(b.to ?? 0);
      }
    });
    it('絞り込みと並べ替えの対象は、_リスト の候補にある。並べ替えの向きは、列の候補にある', () => {
      const filterTargets = candidates(getList('filterTargets'), initialRows);
      for (const f of INITIAL_ROWS.filters) expect(filterTargets, f.label).toContain(f.target);
      const sortTargets = candidates(getList('sortTargets'), initialRows);
      for (const s of INITIAL_ROWS.sorts) {
        expect(sortTargets, s.label).toContain(s.target);
        if (s.direction !== '')
          expect(dropdownValues('並べ替え', '向き'), s.label).toContain(s.direction);
      }
    });
    it('選択肢タブの初期の列は、選択式の項目と同じで、候補は空（オーナーが入れる）', () => {
      const choice = items.filter((i) => i.kind.startsWith('選択式')).map((i) => i.name);
      expect(INITIAL_ROWS.options.map((o) => o.item)).toEqual(choice);
      for (const o of INITIAL_ROWS.options) expect(o.options, o.item).toEqual([]);
    });
    it('名前が重ならず、料金が0以上。デカフェのカテゴリがある', () => {
      for (const rows of [
        INITIAL_ROWS.categories.map((c) => c.name),
        INITIAL_ROWS.deliveries.map((d) => d.name),
        INITIAL_ROWS.filters.map((f) => f.label),
        INITIAL_ROWS.sorts.map((s) => s.label),
      ])
        expect(new Set(rows).size).toBe(rows.length);
      for (const c of INITIAL_ROWS.categories) expect(c.price100g, c.name).toBeGreaterThan(0);
      for (const d of INITIAL_ROWS.deliveries) expect(d.fee, d.name).toBeGreaterThanOrEqual(0);
      expect(INITIAL_ROWS.categories.some((c) => c.decaf)).toBe(true);
    });
    it('豆の初期データは置かない', () => {
      expect(Object.keys(INITIAL_ROWS)).not.toContain('products');
    });
  });

  describe('シナリオ: 管理画面で足した豆の初期の表示はオフで保存する', () => {
    it('表示の列の既定値はオフ（豆の行を足すときの値の元）', () => {
      expect(getCol('豆', '表示').defaultValue).toBe(false);
      expect(getCol('豆', '表示').validation).toEqual({ type: 'checkbox' });
    });
  });

  describe('types.ts の変更（data-model.md §8。型チェックで確認する）', () => {
    it('6つのタブの行の型に id がある', () => {
      expectTypeOf<CategoryRow>().toHaveProperty('id');
      expectTypeOf<DeliveryRow>().toHaveProperty('id');
      expectTypeOf<ItemRow>().toHaveProperty('id');
      expectTypeOf<BandRow>().toHaveProperty('id');
      expectTypeOf<FilterRow>().toHaveProperty('id');
      expectTypeOf<SortRow>().toHaveProperty('id');
    });
  });

  describe('T3-3（#18）検証するタブの一覧と、コードがタブを指すためのキー', () => {
    const tabNames = TABS.map((t) => t.name);

    it('VALIDATED_TABS は TABS の順に並び、重ならない', () => {
      const indexes = schema.VALIDATED_TABS.map((n) => tabNames.indexOf(n));
      expect(indexes.every((i) => i >= 0)).toBe(true);
      expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
      expect(new Set(indexes).size).toBe(indexes.length);
    });

    it('VALIDATED_TABS は、豆と、オーナーが入力するタブ（設定、選択肢、文言、お客さんを含む）である', () => {
      const expected = TABS.filter(
        (t) => t.name === schema.MENU_TABS.products || t.kind === 'ownerInput',
      ).map((t) => t.name);
      expect([...schema.VALIDATED_TABS]).toEqual(expected);
    });

    it('MENU_TABS の名前はすべて TABS にあり、VALIDATED_TABS と同じ集合である', () => {
      const names = Object.values(schema.MENU_TABS);
      for (const n of names) expect(tabNames, n).toContain(n);
      expect(new Set(names)).toEqual(new Set(schema.VALIDATED_TABS));
    });

    it('ValidatedTab は VALIDATED_TABS の要素の型で、TabName に含まれる（型チェックで確認する）', () => {
      expectTypeOf<ValidatedTab>().toEqualTypeOf<(typeof schema.VALIDATED_TABS)[number]>();
      expectTypeOf<ValidatedTab>().toExtend<schema.TabName>();
    });
  });
});

describe('T3-5（#110）注文時の選択肢、アイコン、送料無料になる豆代の定義', () => {
  const TAB_ORDER = TABS.map((t) => t.name as string);

  describe('シナリオ: 注文時の選択肢タブの初期の行は空である', () => {
    it('注文時の選択肢タブとアイコンタブは見出しの行だけを持ち、初期の行（INITIAL_ROWS）は持たない', () => {
      for (const name of ['注文時の選択肢', 'アイコン']) {
        const t = getTab(name);
        expect(t.headerRow, name).toBe(1);
        expect(t.columns.length, name).toBeGreaterThan(0);
      }
      const keys = Object.keys(INITIAL_ROWS);
      expect(keys).not.toContain('orderChoices');
      expect(keys).not.toContain('addedIcons');
    });
  });

  describe('タブの置き場と名前', () => {
    it('受け取り方法タブの次に、注文時の選択肢、アイコンの順に置く', () => {
      const i = TAB_ORDER.indexOf('受け取り方法');
      expect(TAB_ORDER.slice(i, i + 3)).toEqual(['受け取り方法', '注文時の選択肢', 'アイコン']);
    });

    it('コードがタブを指すキーは orderChoices、addedIcons で、OPTIONS_TAB（選択肢タブ）と Catalog の options と重ならない', () => {
      expect(schema.MENU_TABS.orderChoices).toBe('注文時の選択肢');
      expect(schema.MENU_TABS.addedIcons).toBe('アイコン');
      expect(schema.MENU_TABS.options).toBe('選択肢');
    });

    it('2つのタブは、オーナーが入力する隠すタブで、灰色。見出しの行とスクリプトが管理する列だけを保護する', () => {
      for (const name of ['注文時の選択肢', 'アイコン']) {
        const t = getTab(name);
        expect([t.kind, t.hidden, t.color, t.protection], name).toEqual([
          'ownerInput',
          true,
          'gray',
          'headerAndManagedColumns',
        ]);
      }
    });
  });

  describe('2つの新しいタブは、初期設定の「タブがそろっている」判定に含まれる', () => {
    it('2つのタブは、判定の対象（テンプレートを作った時点にあるタブ）', () => {
      expect(getTab('注文時の選択肢').inSetupCheck).toBe(true);
      expect(getTab('アイコン').inSetupCheck).toBe(true);
    });
  });

  describe('行の ID の先頭の英字', () => {
    it('注文時の選択肢は o、アイコンは a（項目が使う i と重ならない）', () => {
      expect(ID_PREFIXES['注文時の選択肢']).toBe('o');
      expect(ID_PREFIXES['アイコン']).toBe('a');
    });

    it('2つのタブも、ID の列が先頭の保護する列で、更新番号が最後の列にある', () => {
      for (const name of ['注文時の選択肢', 'アイコン']) {
        const cols = getTab(name).columns;
        expect([cols[0]?.header, cols[0]?.field, cols[0]?.managed], name).toEqual([
          'ID',
          'id',
          true,
        ]);
        expect(cols[cols.length - 1]?.header, name).toBe('更新番号');
      }
    });
  });

  describe('列の並びと必須', () => {
    it('注文時の選択肢の列は、ID、選択肢の名前、候補、料金、有効、更新番号の順', () => {
      expect(headersOf('注文時の選択肢')).toEqual([
        'ID',
        '選択肢の名前',
        '候補',
        '料金',
        '有効',
        '更新番号',
      ]);
    });

    it('アイコンの列は、ID、名前、画像、更新番号の順', () => {
      expect(headersOf('アイコン')).toEqual(['ID', '名前', '画像', '更新番号']);
    });

    it('必須は、注文時の選択肢の選択肢の名前と候補、アイコンの名前と画像。料金は必須にしない（空は無料）', () => {
      for (const [tab, h] of [
        ['注文時の選択肢', '選択肢の名前'],
        ['注文時の選択肢', '候補'],
        ['アイコン', '名前'],
        ['アイコン', '画像'],
      ] as const)
        expect(getCol(tab, h).required, `${tab}の${h}`).toBe(true);
      expect(getCol('注文時の選択肢', '料金').required).toBe(false);
    });

    it('有効の既定値はオン（行を足すのは使うため）', () => {
      expect(getCol('注文時の選択肢', '有効').defaultValue).toBe(true);
    });

    it('選択肢の名前、候補、名前、画像は、オーナーが直す列で、管理する列にしない', () => {
      for (const [tab, h] of [
        ['注文時の選択肢', '選択肢の名前'],
        ['注文時の選択肢', '候補'],
        ['注文時の選択肢', '料金'],
        ['アイコン', '名前'],
        ['アイコン', '画像'],
      ] as const)
        expect(getCol(tab, h).managed, `${tab}の${h}`).toBe(false);
    });
  });

  describe('受け取り方法の送料無料になる豆代', () => {
    it('料金の次の列にあり、整数の列で、必須にしない（空は条件なし）', () => {
      const headers = headersOf('受け取り方法');
      expect(headers.indexOf('送料無料になる豆代')).toBe(headers.indexOf('料金') + 1);
      const c = getCol('受け取り方法', '送料無料になる豆代');
      expect([c.field, c.valueType, c.required, c.managed]).toEqual([
        'freeShippingFrom',
        'integer',
        false,
        false,
      ]);
    });

    it('「列と行の追加」が足すときの既定値は空', () => {
      expect(getCol('受け取り方法', '送料無料になる豆代').defaultValue).toBe('');
    });

    it('初期の受け取り方法の2行（手渡し、郵送）は、送料無料になる豆代が空（null）', () => {
      expect(INITIAL_ROWS.deliveries).toHaveLength(2);
      for (const d of INITIAL_ROWS.deliveries) expect(d.freeShippingFrom, d.name).toBeNull();
    });
  });

  describe('シナリオ: 注文明細の行は、注文時点のカテゴリと選択肢と料金を持つ', () => {
    it('列は、豆名の次にカテゴリ、100g価格の次に選択肢の料金、項目の値の次に選択肢（非表示）', () => {
      const headers = headersOf('注文明細');
      expect(headers.indexOf('カテゴリ')).toBe(headers.indexOf('豆名') + 1);
      expect(headers.indexOf('選択肢の料金')).toBe(headers.indexOf('100g価格') + 1);
      expect(headers.indexOf('選択肢')).toBe(headers.indexOf('項目の値') + 1);
    });

    it('欄は category、choicesFee、choices に対応し、選択肢は JSON の列で非表示、選択肢の料金は整数の列', () => {
      expect(getCol('注文明細', 'カテゴリ').field).toBe('category');
      const fee = getCol('注文明細', '選択肢の料金');
      expect([fee.field, fee.valueType]).toEqual(['choicesFee', 'integer']);
      const choices = getCol('注文明細', '選択肢');
      expect([choices.field, choices.valueType, choices.hidden]).toEqual(['choices', 'json', true]);
      expect(choices.validation).toEqual({ type: 'none' });
    });

    it('足すときの既定値は、3つとも空', () => {
      for (const h of ['カテゴリ', '選択肢の料金', '選択肢'])
        expect(getCol('注文明細', h).defaultValue, h).toBe('');
    });

    it('OrderLineRow に category、choices、choicesFee がある（型チェックで確認する）', () => {
      expectTypeOf<OrderLineRow['category']>().toEqualTypeOf<string>();
      expectTypeOf<OrderLineRow['choices']>().toEqualTypeOf<Record<string, string>>();
      expectTypeOf<OrderLineRow['choicesFee']>().toEqualTypeOf<number>();
    });
  });

  describe('シナリオ: 豆とカテゴリのアイコンの候補に、足したアイコンが入る', () => {
    it('_リスト のアイコンの候補の元に、アイコンタブの名前の列がある', () => {
      expect(getList('icons').sources).toContainEqual(
        expect.objectContaining({ tab: 'アイコン', header: '名前' }),
      );
    });

    it('アイコンタブに 追加_ゲイシャ があるとき、候補に 追加_ゲイシャ が入る（アイコンセットの名前は、組み込みの候補の側にある）', () => {
      const rows: HeaderRows = {
        アイコン: byHeader('アイコン', [{ name: '追加_ゲイシャ' }]),
      };
      const list = getList('icons');
      expect(candidates(list, rows)).toEqual([...list.builtins, '追加_ゲイシャ']);
    });

    it('候補は、アイコンタブの行の順で、同じ名前は1つ、空欄は除く', () => {
      const rows: HeaderRows = {
        アイコン: byHeader('アイコン', [
          { name: '追加_季節' },
          { name: '追加_ゲイシャ' },
          { name: '追加_季節' },
          { name: '' },
        ]),
      };
      expect(candidates(getList('icons'), rows)).toEqual(['追加_季節', '追加_ゲイシャ']);
    });

    it('豆とカテゴリのアイコンの列は、この候補のプルダウン', () => {
      for (const tab of ['豆', 'カテゴリ'])
        expect(getCol(tab, 'アイコン').validation).toEqual({
          type: 'dropdown',
          source: { kind: 'list', list: 'icons' },
        });
    });
  });

  describe('types.ts の変更（型チェックで確認する）', () => {
    it('2つのタブの行の型に id と revision がある', () => {
      expectTypeOf<OrderChoiceRow>().toHaveProperty('id');
      expectTypeOf<OrderChoiceRow>().toHaveProperty('revision');
      expectTypeOf<AddedIconRow>().toHaveProperty('id');
      expectTypeOf<AddedIconRow>().toHaveProperty('revision');
    });

    it('候補の料金は空を表せる（number | null）。有効は真偽', () => {
      expectTypeOf<OrderChoiceRow['fee']>().toEqualTypeOf<number | null>();
      expectTypeOf<OrderChoiceRow['enabled']>().toEqualTypeOf<boolean>();
      expectTypeOf<DeliveryRow['freeShippingFrom']>().toEqualTypeOf<number | null>();
    });

    it('ValidatedTab に、注文時の選択肢とアイコンが入る', () => {
      expectTypeOf<'注文時の選択肢'>().toExtend<ValidatedTab>();
      expectTypeOf<'アイコン'>().toExtend<ValidatedTab>();
    });
  });
});
