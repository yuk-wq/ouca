// T2-2（#13）公開履歴・送信失敗記録・_公開データ・タブ色/表示・ダッシュボード・個別列（schema.test.ts から分割）。
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  allKeys,
  expectFieldsMatch,
  getCol,
  getTab,
  headersOf,
  mkItem,
  nth,
  sorted,
} from '../../../test/helpers/schema-helpers';
import type { ItemRow, OrderRow, PublishHistoryEntry } from '../../shared/types';
import {
  COLOR_CODES,
  CONDITIONAL_FORMAT_COLORS,
  DASHBOARD,
  ERROR_LOG,
  PUBLISHED_DATA_CELLS,
  PUBLISH_HISTORY,
  TABS,
  TEXT_ROWS,
  dashboardTables,
  excessRowCount,
  historyHeaders,
  splitIntoCells,
} from './schema';

describe('T2-2 タブの性質・公開履歴・ダッシュボード・個別列', () => {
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
    it('5万字/9万字の境界と空文字、サロゲートペアの途中分割を行わない', () => {
      expect(splitIntoCells('a'.repeat(50000))).toEqual(['a'.repeat(50000)]);
      expect(splitIntoCells('a'.repeat(50001)).map((p) => p.length)).toEqual([45000, 5001]);
      expect(splitIntoCells('a'.repeat(90000)).map((p) => p.length)).toEqual([45000, 45000]);
      expect(splitIntoCells('a'.repeat(90001)).map((p) => p.length)).toEqual([45000, 45000, 1]);
      expect(splitIntoCells('')).toEqual(['']);
      const text = Array.from({ length: 60000 }, (_, i) =>
        String.fromCharCode(0x3042 + (i % 80)),
      ).join('');
      expect(splitIntoCells(text).join('')).toBe(text);
      const emoji = 'a'.repeat(44999) + '\u{1F600}' + 'b'.repeat(10000);
      const parts = splitIntoCells(emoji);
      expect(parts.length).toBeGreaterThan(1);
      for (const p of parts)
        expect(
          /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(p),
        ).toBe(false);
      expect(parts.join('')).toBe(emoji);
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
      expect(tables.find((t) => t.key === 'people')?.headers.slice(fixed)).toEqual([
        '焙煎度の平均',
      ]);
      expect(peopleOf([])?.headers).toEqual(people()?.headers);
      expect(peopleOf([mkItem({ name: '未設定', kind: '', levels: null })])?.headers).toEqual(
        people()?.headers,
      );
    });
    it('A列に件数、B列は空け、C列から表を並べ、表の間は1列以上空け、位置は項目数で動かない', () => {
      expect(DASHBOARD.firstTableColumn).toBeGreaterThanOrEqual(3);
      const t = dashboardTables([]);
      expect(nth(t, 0).firstColumn).toBe(DASHBOARD.firstTableColumn);
      for (let i = 1; i < t.length; i++) {
        const prev = nth(t, i - 1);
        expect(
          nth(t, i).firstColumn - (prev.firstColumn + prev.headers.length),
        ).toBeGreaterThanOrEqual(1);
      }
      const cols = (items: ItemRow[]) => dashboardTables(items).map((x) => x.firstColumn);
      expect(cols([mkItem(), mkItem(), mkItem()])).toEqual(cols([]));
    });
    it('最後に更新した日時は A列で件数の下にあり、グラフの範囲は列全体', () => {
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
      expect(new Set(TEXT_ROWS.map((r) => r.place)).size).toBe(TEXT_ROWS.length);
      for (const r of TEXT_ROWS) expect(r.defaultText, r.place).not.toBe('');
    });
  });

  describe('シナリオ: DB タブに、お気に入りの豆の ID の列がある', () => {
    it('右端に非表示の3列があり、区切り文字と OrderRow.favoriteIds が合う', () => {
      const cols = getTab('DB').columns;
      expect(cols.slice(-3).map((c) => c.header)).toEqual([
        'リクエストID',
        '端末ID',
        'お気に入りの豆の ID',
      ]);
      expect(cols.filter((c) => c.hidden)).toHaveLength(3);
      expect(getCol('DB', 'お気に入りの豆の ID').separator).toBe('\n');
      expect(getCol('DB', '明細').separator).toBe('、');
      expect(getCol('DB', 'お気に入り').separator).toBe('、');
      expectTypeOf<OrderRow>().toHaveProperty('favoriteIds');
      expectTypeOf<OrderRow['favoriteIds']>().toEqualTypeOf<string[]>();
    });
  });
});
