// T2-2（#13）スプレッドシート構成の定義。src/server/sheets/schema.ts のテスト。
// 期待する値（タブの名前、列の名前と順、色など）は、設計書（docs/to-be/design.md §2、§5.2）から書き写した。
// 定義から作った値どうしは比べない。テストの名前に、Issue #13 の要件のシナリオの名前を入れる。
// GAS の上でしか確かめられないこと（保護の警告が実際に出る、色が付くなど）は、ここでは確かめない。
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type {
  BandRow,
  CategoryRow,
  CustomerRow,
  DeliveryRow,
  FilterRow,
  ItemRow,
  OrderLineRow,
  OrderRow,
  ProductRow,
  PublishHistoryEntry,
  SettingsRow,
  SortRow,
  TextRow,
} from '../../shared/types';
import * as schema from './schema';
import {
  CELL_LIMITS,
  COLOR_CODES,
  CONDITIONAL_FORMAT_COLORS,
  DASHBOARD,
  ERROR_LOG,
  FILTER_BUILTIN_TARGETS,
  ID_FORMAT,
  ID_PREFIXES,
  INITIAL_ROWS,
  LISTS,
  OPTIONS_TAB,
  PROTECTION_STYLE,
  PUBLISHED_DATA_CELLS,
  PUBLISH_HISTORY,
  SETTING_ROWS,
  SORT_BUILTIN_TARGETS,
  TABS,
  TEXT_ROWS,
  beanItemColumns,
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
const managedHeaders = (name: string): string[] =>
  getTab(name)
    .columns.filter((c) => c.managed)
    .map((c) => c.header);

// 型の欄を、型チェックで漏れなく並べるための関数。型に欄を足す、外すと、型チェックで落ちる。
const allKeys = <T>(o: { [K in keyof T]-?: true }): string[] => Object.keys(o);

// ---------------------------------------------------------------------------
// 設計書から書き写した、列の一覧（見出し、types.ts の欄名）。設計書 §2.1〜§2.12
// ---------------------------------------------------------------------------

type Cols = [header: string, field: string][];

const EXPECTED_COLUMNS: Record<string, Cols> = {
  設定: [
    ['設定名', 'name'],
    ['値', 'value'],
    ['説明', 'description'],
    ['更新番号', 'revision'],
  ],
  カテゴリ: [
    ['ID', 'id'],
    ['名前', 'name'],
    ['100g価格', 'price100g'],
    ['デカフェ', 'decaf'],
    ['アイコン', 'icon'],
    ['説明', 'description'],
    ['取扱終了', 'discontinued'],
    ['更新番号', 'revision'],
  ],
  受け取り方法: [
    ['ID', 'id'],
    ['名前', 'name'],
    ['料金', 'fee'],
    ['説明', 'description'],
    ['有効', 'enabled'],
    ['更新番号', 'revision'],
  ],
  豆: [
    ['ID', 'id'],
    ['更新番号', 'revision'],
    ['表示', 'visible'],
    ['取扱終了', 'discontinued'],
    ['売り切れ', 'soldOut'],
    ['NEW', 'isNew'],
    ['カテゴリ', 'category'],
    ['名前', 'name'],
    ['アイコン', 'icon'],
    ['絵文字', 'emoji'],
    ['タグ', 'tags'],
    ['説明', 'description'],
    ['100g価格', 'price100g'],
  ],
  項目: [
    ['ID', 'id'],
    ['項目名', 'name'],
    ['種類', 'kind'],
    ['段階の数', 'levels'],
    ['小さい側の名前', 'endLow'],
    ['大きい側の名前', 'endHigh'],
    ['表示のしかた', 'display'],
    ['グループ', 'group'],
    ['カードに出す', 'onCard'],
    ['詳細に出す', 'onDetail'],
    ['更新番号', 'revision'],
  ],
  区分け: [
    ['ID', 'id'],
    ['項目', 'item'],
    ['区分けの名前', 'name'],
    ['から', 'from'],
    ['まで', 'to'],
    ['更新番号', 'revision'],
  ],
  絞り込み: [
    ['ID', 'id'],
    ['名前', 'label'],
    ['対象', 'target'],
    ['使う', 'enabled'],
    ['更新番号', 'revision'],
  ],
  並べ替え: [
    ['ID', 'id'],
    ['名前', 'label'],
    ['対象', 'target'],
    ['向き', 'direction'],
    ['使う', 'enabled'],
    ['更新番号', 'revision'],
  ],
  文言: [
    ['場所', 'place'],
    ['文言', 'text'],
    ['更新番号', 'revision'],
  ],
  DB: [
    ['状態', 'status'],
    ['受付番号', 'orderNo'],
    ['受付日時', 'receivedAt'],
    ['名前', 'name'],
    ['受け取り方法', 'delivery'],
    ['豆代', 'subtotal'],
    ['送料', 'shipping'],
    ['合計', 'total'],
    ['合計g', 'grams'],
    ['明細', 'summary'],
    ['お気に入り', 'favoriteNames'],
    ['備考', 'note'],
    ['リクエストID', 'requestId'],
    ['端末ID', 'deviceId'],
    ['お気に入りの豆の ID', 'favoriteIds'],
  ],
  注文明細: [
    ['受付番号', 'orderNo'],
    ['受付日時', 'receivedAt'],
    ['名前', 'name'],
    ['豆ID', 'productId'],
    ['豆名', 'productName'],
    ['量g', 'grams'],
    ['100g価格', 'price100g'],
    ['小計', 'lineTotal'],
    ['項目の値', 'values'],
  ],
  お客さん: [
    ['注文の名前', 'orderName'],
    ['集計に使う名前', 'mergedName'],
    ['確認', 'confirmed'],
    ['候補の理由', 'reason'],
    ['最初の注文', 'firstOrderedAt'],
    ['注文回数', 'orderCount'],
  ],
  _公開の履歴: [
    ['公開日時', 'publishedAt'],
    ['形式のバージョン', 'schemaVersion'],
    ['メニューのバージョン', 'catalogVersion'],
    ['内容1', 'content'],
  ],
  _記録: [
    ['日時', 'at'],
    ['種類', 'kind'],
    ['受付番号', 'orderNo'],
    ['内容', 'content'],
  ],
};

const TABLE_TABS = [
  '設定',
  'カテゴリ',
  '受け取り方法',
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
const NON_TABLE_TABS = ['_公開データ', '_コード', '_リスト', 'ダッシュボード'];

describe('T2-2 スプレッドシート構成の定義', () => {
  describe('シナリオアウトライン: 設計書のタブが定義にある', () => {
    const NAMES = [
      '豆',
      'ダッシュボード',
      'DB',
      '設定',
      'カテゴリ',
      '受け取り方法',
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
    ];
    it.each(NAMES)('定義にタブ「%s」がある', (name) => {
      expect(TABS.map((t) => t.name)).toContain(name);
    });
    it('設計書 §2.13 の _コード もある', () => {
      expect(TABS.map((t) => t.name)).toContain('_コード');
    });
    it('タブの名前に重なりがない', () => {
      const names = TABS.map((t) => t.name);
      expect(names.length).toBeGreaterThan(0);
      expect(new Set(names).size).toBe(names.length);
    });
  });

  describe('シナリオ: 管理タブがない', () => {
    it('管理タブがなく、ボタン、状態の表示、毎週の設定、スマホ用のチェックボックスの定義がない', () => {
      expect(TABS.length).toBeGreaterThan(0);
      expect(TABS.some((t) => t.name.includes('管理'))).toBe(false);
      const exported = Object.keys(schema).join(' ');
      expect(exported).not.toMatch(/button|ボタン|status|weekly|mobile|checkbox/i);
      // 設定タブの行に、管理タブの上の段の設定（毎週の設定）が混ざらない
      expect(SETTING_ROWS.length).toBeGreaterThan(0);
    });
  });

  describe('シナリオ: 行を表として持つタブの見出しは1行目にあり、表でないタブは見出しの行を持たない', () => {
    it.each(TABLE_TABS)('表のタブ「%s」の見出しは1行目', (name) => {
      expect(getTab(name).headerRow).toBe(1);
    });
    it('表として持つタブは15', () => {
      expect(TABS.filter((t) => t.headerRow === 1)).toHaveLength(15);
    });
    it.each(NON_TABLE_TABS)('表でないタブ「%s」は見出しの行を持たない', (name) => {
      expect(getTab(name).headerRow).toBeNull();
    });
    it('見出しの行は保護する', () => {
      for (const name of TABLE_TABS) expect(getTab(name).headerProtected).toBe(true);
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
    const ID_TABS = ['カテゴリ', '受け取り方法', '項目', '区分け', '絞り込み', '並べ替え'];
    it.each(ID_TABS)('「%s」は先頭の列が ID で、保護して灰色にする', (name) => {
      const first = nth(getTab(name).columns, 0);
      expect(first.header).toBe('ID');
      expect(first.field).toBe('id');
      expect(first.managed).toBe(true);
    });
    it('ID の先頭の英字は、豆が b で、ほかの6つは1文字の英小文字で、すべて違う', () => {
      expect(ID_PREFIXES['豆']).toBe('b');
      const all = Object.values(ID_PREFIXES);
      expect(all).toHaveLength(7);
      for (const p of all) expect(p).toMatch(/^[a-z]$/);
      expect(new Set(all).size).toBe(7);
    });
    it('ID の形式は豆に合わせ、先頭の英字の後ろは英小文字と数字の8文字', () => {
      expect(ID_FORMAT.bodyLength).toBe(8);
      expect(ID_FORMAT.bodyChars).toBe('0-9a-z');
    });
  });

  describe('シナリオ: 文言、設定、選択肢のタブには、ID の列がない', () => {
    it.each(['文言', '設定', '選択肢'])('「%s」に ID の列がない', (name) => {
      expect(getTab(name).columns.some((c) => c.header === 'ID' || c.field === 'id')).toBe(false);
    });
  });

  describe('シナリオ: 豆タブの ID は先頭の列で、更新番号は ID の隣にある', () => {
    it('ID が先頭、更新番号がその隣で、どちらも保護して灰色にする', () => {
      const id = nth(getTab('豆').columns, 0);
      const rev = nth(getTab('豆').columns, 1);
      expect(id.header).toBe('ID');
      expect(rev.header).toBe('更新番号');
      expect(id.managed).toBe(true);
      expect(rev.managed).toBe(true);
    });
  });

  describe('シナリオ: 設定タブは、設定名、値、説明、更新番号の列を持ち、更新番号は行ごとにある', () => {
    it('列は、設定名、値、説明、更新番号の順で、項目の列はない', () => {
      expect(headersOf('設定')).toEqual(['設定名', '値', '説明', '更新番号']);
      expect(headersOf('設定')).not.toContain('項目');
    });
    it('設定名、説明、更新番号は保護する（値は保護しない）', () => {
      expect(managedHeaders('設定')).toEqual(['設定名', '説明', '更新番号']);
    });
    it('SettingsRow の更新番号は、設定ごとに持つ形になる（仮の案 revisions。types.ts を直す）', () => {
      expectTypeOf<SettingsRow>().toHaveProperty('revisions');
    });
  });

  describe('シナリオ: 設定タブに、受付中、受付停止の文言、お知らせがある', () => {
    const NAMES = [
      '受付中',
      '受付停止の文言',
      'お知らせ',
      '案内文',
      '種類数の上限',
      '合計の上限g',
      '1種類の最小g',
      '1種類の上限g',
      '刻みg',
      '1杯あたりg',
      'お気に入りを使う',
      '集計の期間',
      '通知先メール',
    ];
    it('設定の行は13で、この順', () => {
      expect(SETTING_ROWS.map((r) => r.name)).toEqual(NAMES);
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
      expect(SETTING_ROWS.map((r) => r.field).sort()).toEqual([...keys].sort());
    });
    it('値の入力（設計書 §2.1）', () => {
      const inputs = Object.fromEntries(SETTING_ROWS.map((r) => [r.name, r.input]));
      expect(inputs).toEqual({
        受付中: 'checkbox',
        受付停止の文言: 'multilineText',
        お知らせ: 'multilineText',
        案内文: 'multilineText',
        種類数の上限: 'integer',
        合計の上限g: 'integer',
        '1種類の最小g': 'integer',
        '1種類の上限g': 'integer',
        刻みg: 'integer',
        '1杯あたりg': 'integer',
        お気に入りを使う: 'checkbox',
        集計の期間: 'dropdown',
        通知先メール: 'email',
      });
      expect(SETTING_ROWS.find((r) => r.name === '集計の期間')?.options).toEqual([
        '全期間',
        '直近4週',
        '直近12週',
        '直近52週',
      ]);
    });
  });

  describe('シナリオ: 選択肢タブは、1行目が項目名、2行目が更新番号、3行目から下が候補である', () => {
    it('1行目が項目名、2行目が更新番号、候補は3行目から下で、列の数に上限はない', () => {
      expect(OPTIONS_TAB).toEqual({
        headerRow: 1,
        revisionRow: 2,
        firstOptionRow: 3,
        maxColumns: null,
        revisionRowManaged: true,
      });
    });
  });

  describe('シナリオ: ほかのタブの更新番号は、定義の最後の列にある', () => {
    it.each(['カテゴリ', '受け取り方法', '項目', '区分け', '絞り込み', '並べ替え', '文言'])(
      '「%s」は更新番号が最後の列で、保護して灰色にする',
      (name) => {
        const cols = getTab(name).columns;
        const last = nth(cols, cols.length - 1);
        expect(last.header).toBe('更新番号');
        expect(last.managed).toBe(true);
      },
    );
  });

  describe('シナリオ: 注文の状態と名寄せの確定は更新番号の対象にしない', () => {
    it.each(['DB', 'お客さん'])('「%s」に更新番号の列がない', (name) => {
      expect(getTab(name).columns.length).toBeGreaterThan(0);
      expect(headersOf(name)).not.toContain('更新番号');
      expect(getTab(name).columns.some((c) => c.field === 'revision')).toBe(false);
    });
  });

  describe('シナリオ: 複数選択の項目の列に、プルダウンの入力規則がない', () => {
    const ITEMS: ItemRow[] = [
      {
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
      },
      {
        id: 'i1',
        name: '味わい',
        kind: '選択式（複数選択）',
        levels: null,
        endLow: '',
        endHigh: '',
        display: 'チップ',
        group: '',
        onCard: false,
        onDetail: true,
        revision: 1,
      },
      {
        id: 'i2',
        name: '産地',
        kind: '選択式（単一選択）',
        levels: null,
        endLow: '',
        endHigh: '',
        display: 'チップ',
        group: '',
        onCard: false,
        onDetail: true,
        revision: 1,
      },
      {
        id: 'i3',
        name: 'デカフェ風',
        kind: '有無',
        levels: null,
        endLow: '',
        endHigh: '',
        display: 'チップ',
        group: '',
        onCard: false,
        onDetail: true,
        revision: 1,
      },
    ];
    // 選択肢タブの1行目。産地は2列目
    const OPTION_HEADERS = ['味わい', '産地'];

    it('項目の行と同じ数、同じ順の列ができる（見出しは項目名）', () => {
      expect(beanItemColumns(ITEMS, OPTION_HEADERS).map((c) => c.header)).toEqual([
        '焙煎度',
        '味わい',
        '産地',
        'デカフェ風',
      ]);
    });
    it('項目の列の欄名は、{ field: values, item: 項目名 } の形', () => {
      const cols = beanItemColumns(ITEMS, OPTION_HEADERS);
      expect(cols.map((c) => c.field)).toEqual([
        { field: 'values', item: '焙煎度' },
        { field: 'values', item: '味わい' },
        { field: 'values', item: '産地' },
        { field: 'values', item: 'デカフェ風' },
      ]);
    });
    it('単一選択で、選択肢タブに列がないときは、入力規則なし', () => {
      const c = nth(beanItemColumns(ITEMS, ['味わい']), 2);
      expect(c.validation).toEqual({ type: 'none' });
    });
    it('段階の数が null の段階評価は、入力規則なし', () => {
      const c = nth(beanItemColumns([{ ...nth(ITEMS, 0), levels: null }], []), 0);
      expect(c.validation).toEqual({ type: 'none' });
    });
    it('複数選択の列は、プルダウンがなく、値は改行で区切った文字', () => {
      const c = nth(beanItemColumns(ITEMS, OPTION_HEADERS), 1);
      expect(c.validation).toEqual({ type: 'none' });
      expect(c.separator).toBe('\n');
    });
    it('単一選択の列は、選択肢タブの候補（3行目から下）を範囲にしたプルダウン', () => {
      const c = nth(beanItemColumns(ITEMS, OPTION_HEADERS), 2);
      expect(c.validation).toEqual({
        type: 'dropdown',
        source: { kind: 'optionsColumn', item: '産地', column: 2, firstRow: 3 },
      });
    });
    it('段階評価の列は、1から段階の数までの数のプルダウン', () => {
      const c = nth(beanItemColumns(ITEMS, OPTION_HEADERS), 0);
      expect(c.validation).toEqual({
        type: 'dropdown',
        source: { kind: 'integers', from: 1, to: 7 },
      });
      expect(c.valueType).toBe('integer');
    });
    it('段階の数が下限の3と上限の10でも、その数までのプルダウンになる', () => {
      const low = beanItemColumns([{ ...nth(ITEMS, 0), levels: 3 }], []);
      const high = beanItemColumns([{ ...nth(ITEMS, 0), levels: 10 }], []);
      expect(nth(low, 0).validation).toEqual({
        type: 'dropdown',
        source: { kind: 'integers', from: 1, to: 3 },
      });
      expect(nth(high, 0).validation).toEqual({
        type: 'dropdown',
        source: { kind: 'integers', from: 1, to: 10 },
      });
    });
    it('有無の列は、チェックボックス', () => {
      const c = nth(beanItemColumns(ITEMS, OPTION_HEADERS), 3);
      expect(c.validation).toEqual({ type: 'checkbox' });
      expect(c.valueType).toBe('boolean');
    });
    it('項目が0件なら、列も0件', () => {
      expect(beanItemColumns([], [])).toEqual([]);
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
    it('categories の候補は、カテゴリタブの名前から、取扱終了のカテゴリを除く', () => {
      expect(getList('categories')).toMatchObject({
        builtins: [],
        sources: [
          { tab: 'カテゴリ', header: '名前', where: { header: '取扱終了', equals: false } },
        ],
      });
    });
    it('icons は、タブから集めず、組み込みもない（公開のときに一覧を書く）', () => {
      expect(getList('icons')).toMatchObject({ builtins: [], sources: [] });
    });
    it('scaleItems は、項目タブの種類が段階評価の行の項目名だけ', () => {
      expect(getList('scaleItems')).toMatchObject({
        builtins: [],
        sources: [{ tab: '項目', header: '項目名', where: { header: '種類', equals: '段階評価' } }],
      });
    });
    it('filterTargets は、組み込み（カテゴリ、デカフェ、お気に入り）に、すべての項目名とグループの名前を足す', () => {
      const l = getList('filterTargets');
      expect(l.builtins).toEqual(['カテゴリ', 'デカフェ', 'お気に入り']);
      expect(l.sources).toEqual([
        { tab: '項目', header: '項目名' },
        { tab: '項目', header: 'グループ' },
      ]);
    });
    it('sortTargets は、組み込み（おすすめ順、価格、新着）に、段階評価の項目名を足す', () => {
      const l = getList('sortTargets');
      expect(l.builtins).toEqual(['おすすめ順', '価格', '新着']);
      expect(l.sources).toEqual([
        { tab: '項目', header: '項目名', where: { header: '種類', equals: '段階評価' } },
      ]);
    });
    it('組み込みの候補の文字は定数にあり、_リスト の組み込みと同じ', () => {
      expect([...FILTER_BUILTIN_TARGETS]).toEqual(['カテゴリ', 'デカフェ', 'お気に入り']);
      expect([...SORT_BUILTIN_TARGETS]).toEqual(['おすすめ順', '価格', '新着']);
      expect(getList('filterTargets').builtins).toEqual([...FILTER_BUILTIN_TARGETS]);
      expect(getList('sortTargets').builtins).toEqual([...SORT_BUILTIN_TARGETS]);
    });
    it('_リスト の列は、リストごとに違う', () => {
      expect(LISTS.length).toBe(5);
      expect(new Set(LISTS.map((l) => l.column)).size).toBe(LISTS.length);
    });
    it('元のタブと列の見出しは、定義にあるタブの列を指す', () => {
      for (const l of LISTS)
        for (const src of l.sources) {
          expect(headersOf(src.tab), `${l.name}`).toContain(src.header);
          if (src.where) expect(headersOf(src.tab), `${l.name} の条件`).toContain(src.where.header);
        }
    });
    it('列のプルダウンが指す _リスト の名前は、すべて定義にある', () => {
      const names = new Set(LISTS.map((l) => l.name));
      expect(names.size).toBeGreaterThan(0);
      for (const t of TABS)
        for (const c of t.columns)
          if (c.validation.type === 'dropdown' && c.validation.source.kind === 'list')
            expect(names).toContain(c.validation.source.list);
    });
  });

  describe('シナリオ: 公開の履歴と送信失敗の記録のタブがあり、色は青で、隠れている', () => {
    it.each(['_公開の履歴', '_記録'])('「%s」は非表示、青、保護する', (name) => {
      const t = getTab(name);
      expect(t.hidden).toBe(true);
      expect(t.color).toBe('blue');
      expect(t.protection).toBe('sheet');
    });
    it('_公開の履歴の列は、公開日時、形式のバージョン、メニューのバージョン、内容1', () => {
      expect(headersOf('_公開の履歴')).toEqual([
        '公開日時',
        '形式のバージョン',
        'メニューのバージョン',
        '内容1',
      ]);
    });
    it('_記録の列は、日時、種類、受付番号、内容', () => {
      expect(headersOf('_記録')).toEqual(['日時', '種類', '受付番号', '内容']);
    });
    it('_公開の履歴の欄は PublishHistoryEntry と対応する', () => {
      const keys = allKeys<PublishHistoryEntry>({
        publishedAt: true,
        schemaVersion: true,
        catalogVersion: true,
        content: true,
      });
      expect(
        getTab('_公開の履歴')
          .columns.map((c) => c.field)
          .sort(),
      ).toEqual([...keys].sort());
    });
  });

  describe('シナリオ: 公開の履歴は、内容が5万字を超えたら右の列に分け、直近50回だけ残す', () => {
    it('1つのセルは5万字まで、分けるときは4万5千字ずつ', () => {
      expect(CELL_LIMITS).toEqual({ maxChars: 50000, chunkChars: 45000 });
    });
    it('残す回数は直近50回', () => {
      expect(PUBLISH_HISTORY.keep).toBe(50);
    });
    it('見出しは、内容1、内容2、…と右に足す', () => {
      expect(historyHeaders(1)).toEqual([
        '公開日時',
        '形式のバージョン',
        'メニューのバージョン',
        '内容1',
      ]);
      expect(historyHeaders(3)).toEqual([
        '公開日時',
        '形式のバージョン',
        'メニューのバージョン',
        '内容1',
        '内容2',
        '内容3',
      ]);
    });
    it('50回までは消さず、51回目で古い1行を消す', () => {
      expect(excessRowCount(0, 50)).toBe(0);
      expect(excessRowCount(50, 50)).toBe(0);
      expect(excessRowCount(51, 50)).toBe(1);
      expect(excessRowCount(53, 50)).toBe(3);
    });
  });

  describe('シナリオ: 送信失敗の記録は200行までで、メールアドレスと例外の文を書かない', () => {
    it('残す行数は200行', () => {
      expect(ERROR_LOG.keep).toBe(200);
      expect(excessRowCount(200, ERROR_LOG.keep)).toBe(0);
      expect(excessRowCount(201, ERROR_LOG.keep)).toBe(1);
    });
    it('種類は今は「通知メール」だけで、内容にメールアドレスと例外の文を書かない', () => {
      expect(ERROR_LOG.kinds).toEqual(['通知メール']);
      expect([...ERROR_LOG.contentExcludes].sort()).toEqual(['emailAddress', 'exceptionMessage']);
    });
  });

  describe('シナリオ: _公開データ に、メニュー、バージョン、公開日時、公開中のサーバー用の設定を置く', () => {
    it('A1 がメニュー、B1 がバージョン、C1 が公開日時、D1 がサーバー用の設定で、あふれた分は A2 から下', () => {
      expect(PUBLISHED_DATA_CELLS).toEqual({
        menu: 'A1',
        version: 'B1',
        publishedAt: 'C1',
        serverSettings: 'D1',
        menuOverflowStart: 'A2',
      });
    });
    it('5万字ちょうどは、分けない', () => {
      expect(splitIntoCells('a'.repeat(50000))).toEqual(['a'.repeat(50000)]);
    });
    it('5万1字は、4万5千字と5001字に分ける', () => {
      const parts = splitIntoCells('a'.repeat(50001));
      expect(parts.map((p) => p.length)).toEqual([45000, 5001]);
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
      expect(TABS.length).toBeGreaterThan(0);
      expect(
        TABS.filter((t) => !t.hidden)
          .map((t) => t.name)
          .sort(),
      ).toEqual(['DB', 'ダッシュボード', '豆'].sort());
    });
  });

  describe('シナリオ: タブの色が種類で分かれている', () => {
    const BROWN = ['豆', 'ダッシュボード', 'DB'];
    const GRAY = [
      '設定',
      'カテゴリ',
      '受け取り方法',
      '項目',
      '選択肢',
      '区分け',
      '絞り込み',
      '並べ替え',
      '文言',
      'お客さん',
    ];
    const BLUE = ['注文明細', '_公開データ', '_公開の履歴', '_記録', '_リスト', '_コード'];
    it.each(BROWN)('「%s」は茶', (n) => expect(getTab(n).color).toBe('brown'));
    it.each(GRAY)('「%s」は灰', (n) => expect(getTab(n).color).toBe('gray'));
    it.each(BLUE)('「%s」は青', (n) => expect(getTab(n).color).toBe('blue'));
    it('アイコン一覧がタブにあるなら青（定義は T7-3 まで決まらない）', () => {
      const t = TABS.find((x) => x.name === 'アイコン一覧');
      if (t) expect(t.color).toBe('blue');
      expect(TABS.length).toBeGreaterThan(0);
    });
    it('種類は、色と合う', () => {
      expect(TABS.length).toBeGreaterThan(0);
      const kindOf = { brown: 'visible', gray: 'ownerInput', blue: 'scriptWritten' } as const;
      for (const t of TABS) expect(t.kind).toBe(kindOf[t.color]);
    });
  });

  describe('シナリオ: _コード、_公開の履歴、_記録 は、タブがそろっているかの判定に含めない', () => {
    it('3つは対象に含めず、ほかのタブは対象に含める', () => {
      expect(TABS.length).toBeGreaterThan(0);
      const out = ['_コード', '_公開の履歴', '_記録'];
      for (const t of TABS) expect(t.inSetupCheck).toBe(!out.includes(t.name));
    });
  });

  describe('シナリオ: ダッシュボードタブに、名寄せの確認待ちの件数と3つの集計の表が定義されている', () => {
    it('確認待ちの件数は A列で、3つの表は豆ごと、週ごと、人ごとの順（人ごとが右端）', () => {
      expect(DASHBOARD.pendingCountColumn).toBe('A');
      expect(DASHBOARD.tables.map((t) => t.key)).toEqual(['beans', 'weeks', 'people']);
    });
    it('豆ごとの表の列', () => {
      expect(DASHBOARD.tables.find((t) => t.key === 'beans')?.headers).toEqual([
        '豆名',
        '注文g',
        '注文した人数',
        '2回以上買った人数',
        'ハートの数',
      ]);
    });
    it('週ごとの表の列', () => {
      expect(DASHBOARD.tables.find((t) => t.key === 'weeks')?.headers).toEqual([
        '週の初日',
        '注文件数',
        '合計金額',
        '合計g',
      ]);
    });
    it('人ごとの表の列と、項目ごとに増える列', () => {
      const t = DASHBOARD.tables.find((x) => x.key === 'people');
      expect(t?.headers).toEqual([
        '名前',
        '注文回数',
        '最終注文日',
        '合計g',
        'よく買う豆',
        'お気に入り',
      ]);
      expect(t?.perItem).toBe(true);
      expect(DASHBOARD.tables.filter((x) => x.perItem).length).toBe(1);
    });
    it('項目ごとの列の見出しは、項目名から作る（段階評価は「の平均」、選択式は「の上位」、有無は列なし）', () => {
      const mk = (name: string, kind: ItemRow['kind']): ItemRow => ({
        id: 'i0',
        name,
        kind,
        levels: kind === '段階評価' ? 5 : null,
        endLow: '',
        endHigh: '',
        display: 'チップ',
        group: '',
        onCard: false,
        onDetail: true,
        revision: 1,
      });
      const tables = dashboardTables([
        mk('焙煎度', '段階評価'),
        mk('味わい', '選択式（複数選択）'),
        mk('産地', '選択式（単一選択）'),
        mk('デカフェ風', '有無'),
      ]);
      const people = tables.find((t) => t.key === 'people');
      expect(people?.headers.slice(6)).toEqual(['焙煎度の平均', '味わいの上位', '産地の上位']);
      expect(people?.headers.length).toBe(9);
    });
    it('項目が0件なら、人ごとの表は固定の列だけ', () => {
      const people = dashboardTables([]).find((t) => t.key === 'people');
      expect(people?.headers.length).toBe(6);
    });
    it('A列に件数、B列は空け、C列から豆ごとの表。表の間は1列空ける', () => {
      const t = dashboardTables([]);
      expect(DASHBOARD.firstTableColumn).toBe(3);
      expect(t.map((x) => [x.key, x.firstColumn])).toEqual([
        ['beans', 3],
        ['weeks', 9],
        ['people', 14],
      ]);
    });
    it('項目が増えても、豆ごとと週ごとの表の位置は動かない', () => {
      const item: ItemRow = {
        id: 'i0',
        name: '焙煎度',
        kind: '段階評価',
        levels: 7,
        endLow: '',
        endHigh: '',
        display: 'ドット',
        group: '',
        onCard: true,
        onDetail: true,
        revision: 1,
      };
      const t = dashboardTables([item, item, item]);
      expect(t.map((x) => x.firstColumn)).toEqual([3, 9, 14]);
    });
    it('種類が空欄の項目は、人ごとの表に列を作らない', () => {
      const item: ItemRow = {
        id: 'i1',
        name: '未設定',
        kind: '',
        levels: null,
        endLow: '',
        endHigh: '',
        display: 'ドット',
        group: '',
        onCard: true,
        onDetail: true,
        revision: 1,
      };
      const people = dashboardTables([item]).find((t) => t.key === 'people');
      expect(people?.headers.some((h) => h.startsWith('未設定'))).toBe(false);
    });
    it('グラフの範囲は列全体', () => {
      expect(DASHBOARD.chartRange).toBe('wholeColumn');
    });
    it('ダッシュボードは見出しの行を持たない', () => {
      expect(getTab('ダッシュボード').headerRow).toBeNull();
    });
  });

  describe('シナリオ: 項目タブの列名は「グループ」で、名前のほかに情報を持たない', () => {
    it('列に「グループ」があり、「まとめ」の列はない', () => {
      expect(headersOf('項目')).toContain('グループ');
      expect(headersOf('項目')).not.toContain('まとめ');
    });
    it('グループのためのタブはない', () => {
      expect(TABS.length).toBeGreaterThan(0);
      expect(TABS.some((t) => t.name.includes('グループ'))).toBe(false);
    });
  });

  describe('シナリオ: お客さんタブの列名は「集計に使う名前」である', () => {
    it('列は、注文の名前、集計に使う名前、確認、候補の理由、最初の注文、注文回数', () => {
      expect(headersOf('お客さん')).toEqual([
        '注文の名前',
        '集計に使う名前',
        '確認',
        '候補の理由',
        '最初の注文',
        '注文回数',
      ]);
      expect(headersOf('お客さん')).not.toContain('まとめる名前');
    });
  });

  describe('シナリオ: 文言タブに「既定」の列がない', () => {
    it('列は、場所、文言、更新番号で、「既定」の列はない', () => {
      expect(headersOf('文言')).toEqual(['場所', '文言', '更新番号']);
      expect(headersOf('文言')).not.toContain('既定');
    });
    it('場所の列は保護する', () => {
      expect(getCol('文言', '場所').managed).toBe(true);
    });
    it('仮: 文言の行は設計書 §2.9 の5行', () => {
      expect(TEXT_ROWS).toEqual([
        { place: '見出し', defaultText: 'COFFEE MENU' },
        { place: 'タグライン', defaultText: '丁寧に焙煎した、豆のある暮らし' },
        { place: '注文フォームの見出し', defaultText: 'ご注文はこちら' },
        { place: '注文ボタン', defaultText: 'この内容で注文する' },
        { place: '完了の文', defaultText: '内容を確認したら、LINEで連絡します。' },
      ]);
    });
  });

  describe('シナリオ: DB タブに、お気に入りの豆の ID の列がある', () => {
    it('右端に、リクエストID、端末ID、お気に入りの豆の ID の列があり、非表示', () => {
      const cols = getTab('DB').columns;
      const tail = cols.slice(-3);
      expect(tail.map((c) => c.header)).toEqual(['リクエストID', '端末ID', 'お気に入りの豆の ID']);
      for (const c of tail) expect(c.hidden).toBe(true);
      expect(cols.slice(0, -3).some((c) => c.hidden)).toBe(false);
    });
    it('お気に入りの豆の ID は改行で区切り、明細とお気に入り（豆名）は「、」で区切る', () => {
      expect(getCol('DB', 'お気に入りの豆の ID').separator).toBe('\n');
      expect(getCol('DB', '明細').separator).toBe('、');
      expect(getCol('DB', 'お気に入り').separator).toBe('、');
    });
    it('状態は、新規、確認済み、渡し済み、キャンセルのプルダウン', () => {
      expect(getCol('DB', '状態').validation).toEqual({
        type: 'dropdown',
        source: { kind: 'values', values: ['新規', '確認済み', '渡し済み', 'キャンセル'] },
      });
    });
    it('OrderRow に、お気に入りの豆の ID の欄（favoriteIds）を足す（types.ts を直す）', () => {
      expectTypeOf<OrderRow>().toHaveProperty('favoriteIds');
      expectTypeOf<OrderRow['favoriteIds']>().toEqualTypeOf<string[]>();
    });
  });

  describe('シナリオ: 列と設定の行と文言の行に、「列と行の追加」用の既定値がある', () => {
    it('固定の列は、すべて既定値を持つ', () => {
      expect(TABS.length).toBeGreaterThan(0);
      for (const t of TABS)
        for (const c of t.columns)
          expect(c.defaultValue, `${t.name}の${c.header}`).not.toBeUndefined();
    });
    it('_コード タブは列を持たない', () => {
      expect(getTab('_コード').columns).toEqual([]);
    });
    it('設定の行の既定値は、設計書 §2.1 の例の値', () => {
      const d = Object.fromEntries(SETTING_ROWS.map((r) => [r.name, r.defaultValue]));
      expect(d).toMatchObject({
        受付中: true,
        お知らせ: '',
        種類数の上限: 3,
        合計の上限g: 450,
        '1種類の最小g': 100,
        '1種類の上限g': 300,
        刻みg: 50,
        '1杯あたりg': 15,
        お気に入りを使う: true,
        集計の期間: '全期間',
        通知先メール: '',
      });
      // 仮: 受付停止の文言と案内文は、設計書の例が説明の文なので、文字であることだけを確かめる
      expect(typeof d['受付停止の文言']).toBe('string');
      expect(typeof d['案内文']).toBe('string');
    });
    it('文言の行の既定値は、すべて文字', () => {
      expect(TEXT_ROWS.length).toBeGreaterThan(0);
      for (const r of TEXT_ROWS) expect(typeof r.defaultText).toBe('string');
    });
    it('豆タブの「表示」の既定値はオフ', () => {
      expect(getCol('豆', '表示').defaultValue).toBe(false);
    });
    it('チェックボックスの既定値は、列ごとに意味で決める', () => {
      const on: [string, string][] = [
        ['受け取り方法', '有効'],
        ['絞り込み', '使う'],
        ['並べ替え', '使う'],
        ['項目', 'カードに出す'],
        ['項目', '詳細に出す'],
      ];
      const off: [string, string][] = [
        ['豆', '表示'],
        ['豆', '売り切れ'],
        ['豆', 'NEW'],
        ['豆', '取扱終了'],
        ['カテゴリ', 'デカフェ'],
        ['カテゴリ', '取扱終了'],
        ['お客さん', '確認'],
      ];
      for (const [t, h] of on) expect(getCol(t, h).defaultValue, `${t}の${h}`).toBe(true);
      for (const [t, h] of off) expect(getCol(t, h).defaultValue, `${t}の${h}`).toBe(false);
      // 上に挙げ漏れたチェックボックスの列がない
      const listed = new Set([...on, ...off].map(([t, h]) => `${t}/${h}`));
      for (const t of TABS)
        for (const c of t.columns)
          if (c.validation.type === 'checkbox')
            expect(listed, `${t.name}の${c.header}`).toContain(`${t.name}/${c.header}`);
    });
    it('更新番号は 0、ID は空の文字、文字の列は空の文字', () => {
      expect(TABS.length).toBeGreaterThan(0);
      let revisions = 0;
      let ids = 0;
      let texts = 0;
      for (const t of TABS)
        for (const c of t.columns) {
          if (c.field === 'revision') {
            expect(c.defaultValue, `${t.name}の更新番号`).toBe(0);
            revisions += 1;
          } else if (c.field === 'id') {
            expect(c.defaultValue, `${t.name}の ID`).toBe('');
            ids += 1;
          } else if (c.valueType === 'text') {
            expect(c.defaultValue, `${t.name}の${c.header}`).toBe('');
            texts += 1;
          }
        }
      expect(revisions).toBe(9);
      expect(ids).toBe(7);
      expect(texts).toBeGreaterThan(0);
    });
    it('設定の「受付中」の説明に、公開を押すとアプリに出ることを書く', () => {
      const r = SETTING_ROWS.find((x) => x.name === '受付中');
      expect(r?.description).toContain('公開');
    });
  });

  describe('シナリオ: タブの列が設計書と一致する', () => {
    it.each(Object.keys(EXPECTED_COLUMNS))('「%s」の列の名前と順、欄名', (name) => {
      const cols = getTab(name).columns;
      expect(cols.map((c) => [c.header, c.field])).toEqual(EXPECTED_COLUMNS[name]);
    });

    it('列の欄名が、行の型の欄と対応する（行の型の欄がすべて列にあり、列にない欄がない）', () => {
      const fieldsOf = (name: string) =>
        getTab(name)
          .columns.map((c) => c.field)
          .sort();
      const sorted = (a: string[]) => [...a].sort();
      expect(fieldsOf('カテゴリ')).toEqual(
        sorted(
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
        ),
      );
      expect(fieldsOf('受け取り方法')).toEqual(
        sorted(
          allKeys<DeliveryRow>({
            id: true,
            name: true,
            fee: true,
            description: true,
            enabled: true,
            revision: true,
          }),
        ),
      );
      expect(fieldsOf('項目')).toEqual(
        sorted(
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
        ),
      );
      expect(fieldsOf('区分け')).toEqual(
        sorted(
          allKeys<BandRow>({
            id: true,
            item: true,
            name: true,
            from: true,
            to: true,
            revision: true,
          }),
        ),
      );
      expect(fieldsOf('絞り込み')).toEqual(
        sorted(
          allKeys<FilterRow>({
            id: true,
            label: true,
            target: true,
            enabled: true,
            revision: true,
          }),
        ),
      );
      expect(fieldsOf('並べ替え')).toEqual(
        sorted(
          allKeys<SortRow>({
            id: true,
            label: true,
            target: true,
            direction: true,
            enabled: true,
            revision: true,
          }),
        ),
      );
      expect(fieldsOf('文言')).toEqual(
        sorted(allKeys<TextRow>({ place: true, text: true, revision: true })),
      );
      // 豆の項目の値（values）は、項目の行から作る列なので、固定の列に含めない
      expect(fieldsOf('豆')).toEqual(
        sorted(
          allKeys<Omit<ProductRow, 'values'>>({
            id: true,
            revision: true,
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
        ),
      );
      expect(fieldsOf('DB')).toEqual(
        sorted(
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
        ),
      );
      expect(fieldsOf('注文明細')).toEqual(
        sorted(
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
          }),
        ),
      );
      expect(fieldsOf('お客さん')).toEqual(
        sorted(
          allKeys<CustomerRow>({
            orderName: true,
            mergedName: true,
            confirmed: true,
            reason: true,
            firstOrderedAt: true,
            orderCount: true,
          }),
        ),
      );
    });

    it('値の型（設計書の整数、チェックボックス、日時）', () => {
      const vt = (tab: string, h: string) => getCol(tab, h).valueType;
      expect(vt('カテゴリ', '100g価格')).toBe('integer');
      expect(vt('カテゴリ', 'デカフェ')).toBe('boolean');
      expect(vt('受け取り方法', '料金')).toBe('integer');
      expect(vt('受け取り方法', '有効')).toBe('boolean');
      expect(vt('豆', '100g価格')).toBe('integer');
      expect(vt('豆', '更新番号')).toBe('integer');
      expect(vt('豆', '名前')).toBe('text');
      expect(vt('項目', '段階の数')).toBe('integer');
      expect(vt('区分け', 'から')).toBe('integer');
      expect(vt('絞り込み', '使う')).toBe('boolean');
      expect(vt('DB', '受付日時')).toBe('datetime');
      expect(vt('DB', '合計')).toBe('integer');
      expect(vt('お客さん', '確認')).toBe('boolean');
      expect(vt('お客さん', '注文回数')).toBe('integer');
      expect(vt('_公開の履歴', '公開日時')).toBe('datetime');
    });

    it('入力規則（チェックボックスとプルダウン）', () => {
      const v = (tab: string, h: string) => getCol(tab, h).validation;
      const checkbox = { type: 'checkbox' };
      expect(v('カテゴリ', 'デカフェ')).toEqual(checkbox);
      expect(v('受け取り方法', '有効')).toEqual(checkbox);
      expect(v('豆', '表示')).toEqual(checkbox);
      expect(v('豆', '売り切れ')).toEqual(checkbox);
      expect(v('豆', 'NEW')).toEqual(checkbox);
      expect(v('項目', 'カードに出す')).toEqual(checkbox);
      expect(v('項目', '詳細に出す')).toEqual(checkbox);
      expect(v('絞り込み', '使う')).toEqual(checkbox);
      expect(v('並べ替え', '使う')).toEqual(checkbox);
      expect(v('お客さん', '確認')).toEqual(checkbox);
      expect(v('項目', '種類')).toEqual({
        type: 'dropdown',
        source: {
          kind: 'values',
          values: ['段階評価', '選択式（単一選択）', '選択式（複数選択）', '有無'],
        },
      });
      expect(v('項目', '段階の数')).toEqual({
        type: 'dropdown',
        source: { kind: 'integers', from: 3, to: 10 },
      });
      expect(v('項目', '表示のしかた')).toEqual({
        type: 'dropdown',
        source: { kind: 'values', values: ['ドット', '豆アイコン', 'バー', 'チップ'] },
      });
      expect(v('並べ替え', '向き')).toEqual({
        type: 'dropdown',
        source: { kind: 'values', values: ['小さい順', '大きい順'] },
      });
      // 候補の出どころが _リスト のプルダウン（アイコン、区分けの項目、絞り込みと並べ替えの対象）
      for (const [tab, h] of [
        ['豆', 'アイコン'],
        ['カテゴリ', 'アイコン'],
        ['区分け', '項目'],
        ['絞り込み', '対象'],
        ['並べ替え', '対象'],
      ] as const) {
        const val = v(tab, h);
        expect(val.type, `${tab}の${h}`).toBe('dropdown');
        if (val.type === 'dropdown') expect(val.source.kind, `${tab}の${h}`).toBe('list');
      }
    });
  });

  describe('シナリオ: 見出しとスクリプトが管理する列は保護されている', () => {
    it('警告つきの保護で、灰色に塗る', () => {
      expect(PROTECTION_STYLE).toEqual({ warningOnly: true, fill: 'gray' });
    });
    it('スクリプトが管理する列（設計書 §2.0〜§2.11）', () => {
      expect(managedHeaders('豆')).toEqual(['ID', '更新番号']);
      expect(managedHeaders('カテゴリ')).toEqual(['ID', '更新番号']);
      expect(managedHeaders('受け取り方法')).toEqual(['ID', '更新番号']);
      expect(managedHeaders('区分け')).toEqual(['ID', '更新番号']);
      expect(managedHeaders('絞り込み')).toEqual(['ID', '更新番号']);
      expect(managedHeaders('並べ替え')).toEqual(['ID', '更新番号']);
      expect(managedHeaders('項目')).toEqual(['ID', '項目名', '更新番号']);
      expect(managedHeaders('文言')).toEqual(['場所', '更新番号']);
      expect(managedHeaders('お客さん')).toEqual([
        '注文の名前',
        '候補の理由',
        '最初の注文',
        '注文回数',
      ]);
      expect(getCol('お客さん', '集計に使う名前').managed).toBe(false);
      expect(getCol('お客さん', '確認').managed).toBe(false);
    });
    it('スクリプトだけが書く隠すタブは、タブ全体を保護する', () => {
      for (const n of ['_公開データ', '_公開の履歴', '_記録', '_リスト', '_コード'])
        expect(getTab(n).protection, n).toBe('sheet');
    });
    it('注文明細はタブ全体を保護する', () => {
      expect(getTab('注文明細').protection).toBe('sheet');
    });
    it('見出しを保護するのは表のタブだけで、表でないタブは見出しの保護を持たない', () => {
      for (const n of TABLE_TABS) expect(getTab(n).headerProtected, n).toBe(true);
      for (const n of NON_TABLE_TABS) expect(getTab(n).headerProtected, n).toBe(false);
    });
    it('設定、選択肢、お客さん、DB は、見出しの行と管理する列だけを保護する', () => {
      for (const n of ['設定', '選択肢', 'お客さん', 'DB'])
        expect(getTab(n).protection, n).toBe('headerAndManagedColumns');
    });
    it('ダッシュボードは保護しない', () => {
      expect(getTab('ダッシュボード').protection).toBe('none');
    });
    it('設定タブは、設定名、説明、更新番号を管理する列にし、値は直せる', () => {
      expect(managedHeaders('設定')).toEqual(['設定名', '説明', '更新番号']);
      expect(getCol('設定', '値').managed).toBe(false);
    });
    it('選択肢タブの2行目（更新番号）を保護して灰色にする', () => {
      expect(OPTIONS_TAB.revisionRow).toBe(2);
      expect(OPTIONS_TAB.revisionRowManaged).toBe(true);
    });
    it('DB は、状態以外の列をスクリプトが管理する列にする', () => {
      const cols = getTab('DB').columns;
      expect(cols.length).toBe(15);
      for (const c of cols) expect(c.managed, c.header).toBe(c.header !== '状態');
    });
    it('オーナーが入力する表のタブは、見出しの行と管理する列だけを保護する', () => {
      for (const n of [
        'カテゴリ',
        '受け取り方法',
        '項目',
        '区分け',
        '絞り込み',
        '並べ替え',
        '文言',
        '豆',
      ])
        expect(getTab(n).protection, n).toBe('headerAndManagedColumns');
    });
  });

  describe('シナリオ: 必須の空欄と使わない欄の条件付き書式がある', () => {
    it('必須の空欄は薄い赤、使わない欄は灰色', () => {
      expect(CONDITIONAL_FORMAT_COLORS).toEqual({ requiredBlank: 'lightRed', unused: 'gray' });
    });
    it('豆の名前は必須', () => {
      expect(getCol('豆', '名前').required).toBe(true);
    });
    it('項目の段階の数と両端の名前は、種類が段階評価のときだけ使う', () => {
      for (const h of ['段階の数', '小さい側の名前', '大きい側の名前'])
        expect(getCol('項目', h).unusedWhen, h).toEqual({
          field: 'kind',
          notEqualTo: ['段階評価'],
        });
    });
  });

  describe('シナリオ: 初期設定と公開時の検証が同じ定義を使う', () => {
    // src/server と src/shared の、schema.ts と テスト以外のファイルに、タブの名前の文字列がない
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    const src = resolve(__dirname, '../..');
    const files = [...walk(join(src, 'server')), ...walk(join(src, 'shared'))].filter(
      (p) => p.endsWith('.ts') && !p.endsWith('.test.ts') && !p.endsWith('sheets/schema.ts'),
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
    it('6項目が、設計書の種類、段階の数、両端の名前、表示のしかた、グループで入っている', () => {
      const scale = (
        name: string,
        levels: number,
        endLow: string,
        endHigh: string,
        display: ItemRow['display'],
        group: string,
        onCard: boolean,
      ) => ({
        name,
        kind: '段階評価',
        levels,
        endLow,
        endHigh,
        display,
        group,
        onCard,
        onDetail: true,
      });
      expect(INITIAL_ROWS.items).toEqual([
        scale('焙煎度', 7, '浅', '深', 'ドット', '', true),
        scale('甘味', 5, '弱', '強', '豆アイコン', '味のバランス', false),
        scale('酸味', 5, '弱', '強', '豆アイコン', '味のバランス', false),
        scale('コク', 5, '弱', '強', '豆アイコン', '味のバランス', false),
        scale('香り', 5, '弱', '強', '豆アイコン', '味のバランス', false),
        {
          name: '味わい',
          kind: '選択式（複数選択）',
          levels: null,
          endLow: '',
          endHigh: '',
          display: 'チップ',
          group: '',
          onCard: false,
          onDetail: true,
        },
      ]);
    });
    it('区分け、絞り込み、並べ替え', () => {
      expect(INITIAL_ROWS.bands).toEqual([
        { item: '焙煎度', name: '浅め', from: 1, to: 2 },
        { item: '焙煎度', name: '中', from: 3, to: 4 },
        { item: '焙煎度', name: '深め', from: 5, to: 7 },
      ]);
      expect(INITIAL_ROWS.filters).toEqual([
        { label: 'デカフェのみ', target: 'デカフェ', enabled: true },
        { label: 'お気に入り', target: 'お気に入り', enabled: true },
        { label: '焙煎度', target: '焙煎度', enabled: true },
        { label: '味のバランス', target: '味のバランス', enabled: true },
        { label: '味わい', target: '味わい', enabled: true },
        { label: 'カテゴリ', target: 'カテゴリ', enabled: false },
      ]);
      expect(INITIAL_ROWS.sorts).toEqual([
        { label: 'おすすめ順', target: 'おすすめ順', direction: '', enabled: true },
        { label: '浅煎りから', target: '焙煎度', direction: '小さい順', enabled: true },
        { label: '深煎りから', target: '焙煎度', direction: '大きい順', enabled: true },
        { label: '酸味が強い順', target: '酸味', direction: '大きい順', enabled: false },
        { label: '価格が安い順', target: '価格', direction: '小さい順', enabled: false },
        { label: 'NEW を先に', target: '新着', direction: '大きい順', enabled: false },
      ]);
    });
    it('カテゴリと受け取り方法', () => {
      expect(INITIAL_ROWS.categories).toEqual([
        {
          name: 'STANDARD',
          price100g: 500,
          decaf: false,
          icon: '',
          description: '',
          discontinued: false,
        },
        {
          name: 'SPECIAL',
          price100g: 600,
          decaf: false,
          icon: '',
          description: '',
          discontinued: false,
        },
        {
          name: 'DECAF カフェインレス',
          price100g: 650,
          decaf: true,
          icon: '',
          description: '',
          discontinued: false,
        },
      ]);
      expect(INITIAL_ROWS.deliveries).toEqual([
        { name: '手渡し', fee: 0, description: '', enabled: true },
        { name: '郵送', fee: 300, description: '住所はLINEで伺います', enabled: true },
      ]);
    });
    it('豆の初期データは置かない', () => {
      expect(Object.keys(INITIAL_ROWS).sort()).toEqual([
        'bands',
        'categories',
        'deliveries',
        'filters',
        'items',
        'options',
        'sorts',
      ]);
    });
    it('選択肢タブの初期の列は、味わいだけで、候補は空（オーナーが入れる）', () => {
      expect(INITIAL_ROWS.options).toEqual([{ item: '味わい', options: [] }]);
    });
  });

  describe('シナリオ: 管理画面で足した豆の初期の表示はオフで保存する', () => {
    it('表示の列の既定値はオフ（豆の行を足すときの値の元）', () => {
      expect(getCol('豆', '表示').defaultValue).toBe(false);
      expect(getCol('豆', '表示').validation).toEqual({ type: 'checkbox' });
    });
  });

  describe('決定: 必須の列（空欄を薄い赤にする）', () => {
    const REQUIRED: Record<string, string[]> = {
      豆: ['カテゴリ', '名前'],
      カテゴリ: ['名前', '100g価格'],
      受け取り方法: ['名前', '料金'],
      項目: ['項目名', '種類'],
      区分け: ['項目', '区分けの名前', 'から', 'まで'],
      絞り込み: ['名前', '対象'],
      並べ替え: ['名前', '対象'],
    };
    it.each(Object.keys(REQUIRED))('「%s」の必須の列', (name) => {
      const req = getTab(name)
        .columns.filter((c) => c.required)
        .map((c) => c.header);
      expect(req).toEqual(REQUIRED[name]);
    });
    it.each(['設定', 'DB', '注文明細', 'お客さん', '文言', '_公開の履歴', '_記録'])(
      '「%s」に必須の列はない',
      (name) => {
        expect(getTab(name).columns.length).toBeGreaterThan(0);
        expect(getTab(name).columns.some((c) => c.required)).toBe(false);
      },
    );
    it('豆の項目の列は、段階評価だけ必須で、選択式と有無は必須にしない', () => {
      const mk = (name: string, kind: ItemRow['kind']): ItemRow => ({
        id: 'x',
        name,
        kind,
        levels: kind === '段階評価' ? 5 : null,
        endLow: '',
        endHigh: '',
        display: '',
        group: '',
        onCard: false,
        onDetail: false,
        revision: 1,
      });
      const cols = beanItemColumns(
        [
          mk('a', '段階評価'),
          mk('b', '選択式（単一選択）'),
          mk('c', '選択式（複数選択）'),
          mk('d', '有無'),
        ],
        ['b', 'c'],
      );
      expect(cols.map((c) => c.required)).toEqual([true, false, false, false]);
    });
  });

  describe('決定: 区分けの「から」「まで」は1〜10の整数のプルダウン', () => {
    it.each(['から', 'まで'])('「%s」', (h) => {
      expect(getCol('区分け', h).validation).toEqual({
        type: 'dropdown',
        source: { kind: 'integers', from: 1, to: 10 },
      });
    });
  });

  describe('決定: 色の名前から色のコードへの対応は1か所にある', () => {
    it('4つの名前が、重ならない # 付きの16進の色になる', () => {
      expect(Object.keys(COLOR_CODES).sort()).toEqual(['blue', 'brown', 'gray', 'lightRed']);
      const codes = Object.values(COLOR_CODES);
      for (const c of codes) expect(c).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(new Set(codes).size).toBe(4);
    });
  });

  describe('決定: ダッシュボードの置き方', () => {
    it('表の見出しは1行目、表と表の間は1列空ける。件数は A1 に見出し、A2 に値', () => {
      expect(DASHBOARD.headerRow).toBe(1);
      expect(DASHBOARD.gapColumns).toBe(1);
      expect(DASHBOARD.pendingCount).toEqual({
        label: '名寄せの確認待ち',
        labelCell: 'A1',
        valueCell: 'A2',
      });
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
    it('types.ts のコメントに、古い名前と「T2-2 で決める」が残らない', () => {
      const text = readFileSync(resolve(__dirname, '../../shared/types.ts'), 'utf8');
      expect(/まとめの名前|まとめる名前|T2-2 で決める|2行目から下の候補/.test(text)).toBe(false);
    });
    it('revision のコメントは、0 以上（保存した行は 1 以上）の意味', () => {
      const text = readFileSync(resolve(__dirname, '../../shared/types.ts'), 'utf8');
      expect(text).not.toContain('1から始まり');
      expect(text).toContain('0 以上');
    });
  });
});
