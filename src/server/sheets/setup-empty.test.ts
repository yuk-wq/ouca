// 初期設定のうちモジュールに置く部分（モジュールの setup。docs/to-be/spec/loader.md §14.6）。空のスプレッドシートで、タブ、見出し、入力規則、保護、
// 条件付き書式、グラフ、初期データがそろうことを、GAS のテストダブルでテストする。定義の値は写さず、定義との対応と、Issue のシナリオが決めた値を確かめる。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  columnNumber,
  columnsOf,
  covers,
  ctxOf,
  def,
  emptySpreadsheet,
  rowsOf,
  seedRandom,
  show,
} from '../../../test/helpers/sheet-book';
import type { Gas } from '../../../test/fakes/gas';
import type { ItemRow } from '../../shared/types';
import { setup } from '../module';
import { INITIAL_BEANS } from './initial-beans';
import {
  COLOR_CODES,
  CONDITIONAL_FORMAT_COLORS,
  DASHBOARD,
  ID_FORMAT,
  ID_PREFIXES,
  INITIAL_ROWS,
  LISTS,
  OPTIONS_TAB,
  SETTING_ROWS,
  TABS,
  TEXT_ROWS,
  dashboardTables,
  type ColumnDef,
  type IdTab,
} from './schema';

beforeEach(() => seedRandom());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const run = () => {
  const gas = emptySpreadsheet();
  setup(ctxOf());
  return gas;
};
const defined = TABS.filter((t) => t.name !== '_コード');
const ID_PATTERN = (tab: IdTab) =>
  new RegExp(`^${ID_PREFIXES[tab]}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);
const items = INITIAL_ROWS.items.map((i) => ({
  ...i,
  id: '',
  revision: 0,
})) as unknown as ItemRow[];

describe('シナリオ: 空のスプレッドシートに初期設定でタブがそろう', () => {
  const NAME = 'シナリオ: 空のスプレッドシートに初期設定でタブがそろう';

  it(`${NAME}（定義のタブが、定義の並びですべてできる。既定のシート1は消え、アイコン一覧と _コード は作らない）`, () => {
    const gas = run();
    expect(gas.tabNames()).toEqual(defined.map((t) => t.name));
    expect(gas.tabNames()).not.toContain('アイコン一覧');
  });

  it(`${NAME}（表のタブの見出しの行は1行目にあり、定義の列の見出しが並ぶ）`, () => {
    const gas = run();
    for (const d of defined.filter((t) => t.headerRow === 1 && t.columns.length > 0)) {
      expect(gas.tab(d.name)!.displayRow(1, d.columns.length), d.name).toEqual(
        d.columns.map((c) => c.header),
      );
    }
  });

  it(`${NAME}（表でないタブ（_公開データ、_リスト）は、見出しの行を持たない）`, () => {
    const gas = run();
    expect(gas.tab('_公開データ')!.lastRow()).toBe(0);
  });

  it(`${NAME}（見出しの行は、保護（警告つき）で、灰色に塗られている。タブ全体を保護するタブも同じ）`, () => {
    const gas = run();
    for (const d of defined.filter((t) => t.headerRow === 1 && t.headerProtected)) {
      const width = Math.max(d.columns.length, 1);
      for (let c = 1; c <= width; c++) {
        expect(gas.tab(d.name)!.isProtected(1, c), `${d.name} 1行${c}列の保護`).toBe(true);
        expect(gas.tab(d.name)!.background(1, c), `${d.name} 1行${c}列の色`).toBe(COLOR_CODES.gray);
      }
    }
  });

  it(`${NAME}（スクリプトが管理する列は、保護（警告つき）で灰色。それ以外の列のデータ行は、保護しない）`, () => {
    const gas = run();
    for (const d of defined.filter((t) => t.protection === 'headerAndManagedColumns')) {
      d.columns.forEach((c, i) => {
        for (const row of [2, 500, 1000]) {
          expect(gas.tab(d.name)!.isProtected(row, i + 1), `${d.name} ${c.header} ${row}行`).toBe(
            c.managed,
          );
          if (c.managed) expect(gas.tab(d.name)!.background(row, i + 1)).toBe(COLOR_CODES.gray);
        }
      });
    }
  });

  it(`${NAME}（タブ全体を保護するタブは、どのセルも警告つきで保護されている。保護しないタブには保護がない）`, () => {
    const gas = run();
    for (const d of defined.filter((t) => t.protection === 'sheet')) {
      expect(gas.tab(d.name)!.isProtected(1, 1), d.name).toBe(true);
      expect(gas.tab(d.name)!.isProtected(300, 20), d.name).toBe(true);
    }
    for (const d of defined.filter((t) => t.protection === 'none')) {
      expect(gas.tab(d.name)!.protections, d.name).toEqual([]);
    }
  });

  it(`${NAME}（保護はすべて警告つき）`, () => {
    const gas = run();
    for (const d of defined) {
      for (const p of gas.tab(d.name)!.protections) expect(p.warningOnly, d.name).toBe(true);
    }
  });

  it(`${NAME}（_公開の履歴と _記録は、非表示、青、保護になっている）`, () => {
    const gas = run();
    for (const name of ['_公開の履歴', '_記録']) {
      const tab = gas.tab(name)!;
      expect(tab.hidden, name).toBe(true);
      expect(tab.tabColor, name).toBe(COLOR_CODES.blue);
      expect(tab.isProtected(1, 1) && tab.isProtected(50, 4), name).toBe(true);
    }
  });

  it(`${NAME}（項目タブに初期の6項目が入っている）`, () => {
    const gas = run();
    const rows = rowsOf(gas, '項目');
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => r['項目名'])).toEqual(INITIAL_ROWS.items.map((i) => i.name));
  });

  it(`${NAME}（非表示の列は、定義の hidden の列だけ）`, () => {
    const gas = run();
    for (const d of defined) {
      const expected = d.columns.flatMap((c, i) => (c.hidden ? [i + 1] : []));
      expect(gas.tab(d.name)!.hiddenColumns, d.name).toEqual(expected);
    }
  });
});

describe('シナリオ: 豆タブに、ID、更新番号の列ができる', () => {
  const NAME = 'シナリオ: 豆タブに、ID、更新番号の列ができる';
  it(`${NAME}（豆タブの先頭の列が ID で、末尾の列が更新番号）`, () => {
    const gas = run();
    const beans = gas.tab('豆')!.displayRow(1, def('豆').columns.length);
    expect(beans[0]).toBe('ID');
    expect(beans.at(-1)).toBe('更新番号');
  });
});

describe('シナリオ: 6つのタブに ID の列が先頭にでき、更新番号の列はタブごとの置き場にできる', () => {
  const NAME = 'シナリオ: 6つのタブに ID の列が先頭にでき、更新番号の列はタブごとの置き場にできる';
  it(`${NAME}（カテゴリ、受け取り方法、項目、区分け、絞り込み、並べ替えの先頭の列が ID）`, () => {
    const gas = run();
    for (const name of ['カテゴリ', '受け取り方法', '項目', '区分け', '絞り込み', '並べ替え']) {
      expect(gas.tab(name)!.display(1, 1), name).toBe('ID');
    }
  });

  it(`${NAME}（設定タブは「設定名」「値」「説明」「更新番号」の列で、行ごとに更新番号がある）`, () => {
    const gas = run();
    expect(gas.tab('設定')!.displayRow(1, 4)).toEqual(['設定名', '値', '説明', '更新番号']);
    expect(rowsOf(gas, '設定').map((r) => r['更新番号'])).toEqual(SETTING_ROWS.map(() => '0'));
  });

  it(`${NAME}（選択肢タブは、1行目が項目名、2行目が更新番号、3行目から下が候補。初期の候補が入る）`, () => {
    const gas = run();
    const tab = gas.tab('選択肢')!;
    INITIAL_ROWS.options.forEach((o, i) => {
      expect(tab.display(OPTIONS_TAB.headerRow, i + 1)).toBe(o.item);
      expect(tab.display(OPTIONS_TAB.revisionRow, i + 1)).toBe('0');
      expect(tab.display(OPTIONS_TAB.firstOptionRow, i + 1)).toBe(o.options[0]);
    });
    expect(tab.isProtected(OPTIONS_TAB.revisionRow, 1)).toBe(true);
    expect(tab.background(OPTIONS_TAB.revisionRow, 1)).toBe(COLOR_CODES.gray);
  });

  it(`${NAME}（文言タブに ID の列はなく、「既定」の列もない）`, () => {
    const gas = run();
    const headers = gas.tab('文言')!.displayRow(1, 6);
    expect(headers).not.toContain('ID');
    expect(headers).not.toContain('既定');
  });
});

describe('シナリオ: 普段見えるタブは豆、ダッシュボード、DB の3枚だけになる', () => {
  const NAME = 'シナリオ: 普段見えるタブは豆、ダッシュボード、DB の3枚だけになる';
  it(`${NAME}（豆、ダッシュボード、DB だけが見え、ほかのタブは隠れている）`, () => {
    const gas = run();
    const visible = gas.tabNames().filter((n) => !gas.tab(n)!.hidden);
    expect(visible).toEqual(['豆', 'ダッシュボード', 'DB']);
  });

  it(`${NAME}（普段見えるタブは茶、オーナーが入力する隠すタブは灰、スクリプトが書くタブは青）`, () => {
    const gas = run();
    const colorOf = {
      visible: COLOR_CODES.brown,
      ownerInput: COLOR_CODES.gray,
      scriptWritten: COLOR_CODES.blue,
    };
    for (const d of defined) expect(gas.tab(d.name)!.tabColor, d.name).toBe(colorOf[d.kind]);
  });
});

describe('シナリオ: ダッシュボードタブに、集計の表の見出しとグラフができる', () => {
  const NAME = 'シナリオ: ダッシュボードタブに、集計の表の見出しとグラフができる';
  const EXPECTED_CHARTS = [
    { title: '豆ごとの注文g', type: 'BAR', table: 'beans', headers: ['豆名', '注文g'] },
    {
      title: '週ごとの合計金額',
      type: 'COLUMN',
      table: 'weeks',
      headers: ['週の初日', '合計金額'],
    },
    { title: '人ごとの合計g', type: 'BAR', table: 'people', headers: ['名前', '合計g'] },
  ] as const;
  const tables = dashboardTables(items);

  it(`${NAME}（A列に、名寄せの確認待ちの件数、最後に更新した日時、集計の期間、受付日時を読めない注文の件数を書く場所の見出しができる）`, () => {
    const gas = run();
    const tab = gas.tab('ダッシュボード')!;
    expect(tab.display(1, 1)).toBe(DASHBOARD.pendingCount.label);
    expect(tab.display(4, 1)).toBe(DASHBOARD.updatedAt.label);
    expect(tab.display(7, 1)).toBe(DASHBOARD.period.label);
    expect(tab.display(10, 1)).toBe(DASHBOARD.undatedCount.label);
  });

  it(`${NAME}（豆ごと、週ごと、人ごとの表の見出しが、その右に横に並び、人ごとの表が右端にある）`, () => {
    const gas = run();
    const tab = gas.tab('ダッシュボード')!;
    for (const t of tables) {
      expect(
        tab
          .displayRow(DASHBOARD.headerRow, t.firstColumn + t.headers.length - 1)
          .slice(t.firstColumn - 1),
        t.key,
      ).toEqual(t.headers);
    }
    expect(tables.map((t) => t.key)).toEqual(['beans', 'weeks', 'people']);
    expect(tables.at(-1)!.firstColumn).toBeGreaterThan(tables[1]!.firstColumn);
  });

  it(`${NAME}（グラフが3つでき、題名と種類が決めたとおり。横棒は BAR、縦棒は COLUMN）`, () => {
    const gas = run();
    const charts = gas.tab('ダッシュボード')!.charts;
    expect(charts.map((c) => [c.title, c.type])).toEqual(
      EXPECTED_CHARTS.map((c) => [c.title, c.type]),
    );
  });

  it(`${NAME}（各グラフの範囲は、表の見出しの列の列全体。1行目から最後の行まで）`, () => {
    const gas = run();
    const charts = gas.tab('ダッシュボード')!.charts;
    EXPECTED_CHARTS.forEach((expected, i) => {
      const table = tables.find((t) => t.key === expected.table)!;
      const columns = expected.headers.map((h) => table.firstColumn + table.headers.indexOf(h));
      const areas = charts[i]!.areas;
      expect(areas.map((a) => a.col).sort((a, b) => a - b)).toEqual(
        [...columns].sort((a, b) => a - b),
      );
      for (const a of areas) {
        expect(a, expected.title).toMatchObject({
          sheet: 'ダッシュボード',
          row: 1,
          numCols: 1,
          wholeColumn: true,
        });
      }
    });
  });

  it(`${NAME}（グラフは、人ごとの表の右に2列空けた列から、縦に並び、重ならない）`, () => {
    const gas = run();
    const people = tables.find((t) => t.key === 'people')!;
    const anchorColumn = people.firstColumn + people.headers.length + 2;
    const positions = gas.tab('ダッシュボード')!.charts.map((c) => c.position!);
    expect(positions.map((p) => p.col)).toEqual([anchorColumn, anchorColumn, anchorColumn]);
    expect(positions[1]!.row).toBeGreaterThan(positions[0]!.row);
    expect(positions[2]!.row).toBeGreaterThan(positions[1]!.row);
  });
});

describe('シナリオ: 初期設定で現行のメニューが豆の表に入る', () => {
  const NAME = 'シナリオ: 初期設定で現行のメニューが豆の表に入る';
  it(`${NAME}（豆の表に現行の8種類が、現行の並びで入る。名前、カテゴリ、説明、NEW が同じで、表示はオン、売り切れはオフ、100g価格とアイコンは空）`, () => {
    const gas = run();
    const rows = rowsOf(gas, '豆');
    expect(rows).toHaveLength(INITIAL_BEANS.length);
    INITIAL_BEANS.forEach((bean, i) => {
      expect(rows[i], bean.name).toMatchObject({
        名前: bean.name,
        カテゴリ: bean.category,
        説明: bean.description,
        NEW: show(bean.isNew),
        表示: 'TRUE',
        売り切れ: 'FALSE',
        '100g価格': '',
        アイコン: '',
      });
    });
  });

  it(`${NAME}（各豆に豆の ID が振られて重ならず、更新番号は 0）`, () => {
    const gas = run();
    const rows = rowsOf(gas, '豆');
    const ids = rows.map((r) => r['ID']!);
    for (const id of ids) expect(id).toMatch(ID_PATTERN('豆'));
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of rows) expect(r['更新番号']).toBe('0');
  });

  it(`${NAME}（項目の値の列に、焙煎度、甘味、酸味、コク、香り、タグの値が、項目の ID をキーにして入る）`, () => {
    const gas = run();
    const idByName = Object.fromEntries(rowsOf(gas, '項目').map((r) => [r['項目名']!, r['ID']!]));
    const rows = rowsOf(gas, '豆');
    INITIAL_BEANS.forEach((bean, i) => {
      expect(JSON.parse(rows[i]!['項目の値']!), bean.name).toEqual({
        [idByName['焙煎度']!]: bean.scales.roast,
        [idByName['甘味']!]: bean.scales.sweet,
        [idByName['酸味']!]: bean.scales.acid,
        [idByName['コク']!]: bean.scales.body,
        [idByName['香り']!]: bean.scales.aroma,
        [idByName['タグ']!]: bean.tags,
      });
    });
  });

  it(`${NAME}（項目の値の列は、数式や文字の変換に影響されない JSON の文字として残る）`, () => {
    const gas = run();
    const col = def('豆').columns.findIndex((c) => c.header === '項目の値') + 1;
    expect(gas.tab('豆')!.formula(2, col)).toBe('');
    expect(gas.tab('豆')!.display(2, col).startsWith('{')).toBe(true);
  });
});

/** 初期の行を、定義の列に沿って確かめる。ID は先頭の英字と形式、更新番号は 0 */
function expectSeedRows(gas: Gas, tab: IdTab, seeds: readonly object[]) {
  const rows = rowsOf(gas, tab);
  expect(rows, tab).toHaveLength(seeds.length);
  const ids = new Set<string>();
  seeds.forEach((seed, i) => {
    for (const col of columnsOf(tab)) {
      const actual = rows[i]![col.header];
      if (col.field === 'id') {
        expect(actual, `${tab} ${i + 1}行目の ID`).toMatch(ID_PATTERN(tab));
        ids.add(actual!);
      } else if (col.field === 'revision') {
        expect(actual, `${tab} ${i + 1}行目の更新番号`).toBe('0');
      } else {
        expect(actual, `${tab} ${i + 1}行目の ${col.header}`).toBe(
          show((seed as Record<string, unknown>)[col.field]),
        );
      }
    }
  });
  expect(ids.size, `${tab} の ID が重ならない`).toBe(seeds.length);
}

describe('初期の行（定義の INITIAL_ROWS と同じ）', () => {
  it('シナリオ: 初期設定でカテゴリと受け取り方法の初期の行が入る（定義の初期の行が、列に沿って入り、各行に ID が振られ、更新番号は 0）', () => {
    const gas = run();
    expectSeedRows(gas, 'カテゴリ', INITIAL_ROWS.categories);
    expectSeedRows(gas, '受け取り方法', INITIAL_ROWS.deliveries);
  });

  it('シナリオ: 初期設定で区分けの初期の行が入る（定義の初期の行が、列に沿って入る）', () => {
    expectSeedRows(run(), '区分け', INITIAL_ROWS.bands);
  });

  it('シナリオ: 初期設定で絞り込みと並べ替えの初期の行が入る（定義の初期の行が入り、絞り込みは6行、並べ替えは6行で先頭が「おすすめ順」）', () => {
    const gas = run();
    expectSeedRows(gas, '絞り込み', INITIAL_ROWS.filters);
    expectSeedRows(gas, '並べ替え', INITIAL_ROWS.sorts);
    expect(rowsOf(gas, '絞り込み')).toHaveLength(6);
    expect(rowsOf(gas, '並べ替え')).toHaveLength(6);
    expect(rowsOf(gas, '並べ替え')[0]!['名前']).toBe('おすすめ順');
  });

  it('シナリオ: 初期設定で絞り込みと並べ替えの初期の行が入る（「使う」が ☐ になるのは、絞り込みの「カテゴリ」だけと、並べ替えの「おすすめ順」「浅煎りから」「深煎りから」以外）', () => {
    const gas = run();
    const off = (tab: string) =>
      rowsOf(gas, tab).flatMap((r) => (r['使う'] === 'FALSE' ? [r['名前']!] : []));
    expect(off('絞り込み')).toEqual(['カテゴリ']);
    const on = rowsOf(gas, '並べ替え').flatMap((r) => (r['使う'] === 'TRUE' ? [r['名前']!] : []));
    expect(on).toEqual(['おすすめ順', '浅煎りから', '深煎りから']);
  });

  it('シナリオ: 初期設定で文言タブに行ができる（文言タブに「場所」の行が定義の並びで並び、文言の列は空で、更新番号の列は 0。設定タブに設定名が固定の行が並ぶ）', () => {
    const gas = run();
    expect(rowsOf(gas, '文言')).toEqual(
      TEXT_ROWS.map((r) => ({ 場所: r.place, 文言: '', 更新番号: '0' })),
    );
    expect(rowsOf(gas, '設定')).toEqual(
      SETTING_ROWS.map((r) => ({
        設定名: r.name,
        値: show(r.defaultValue),
        説明: r.description,
        更新番号: '0',
      })),
    );
  });
});

describe('入力規則、条件付き書式、_リスト', () => {
  const NAME = 'シナリオ: 空のスプレッドシートに初期設定でタブがそろう';

  function expectValidation(gas: Gas, tab: string, row: number, col: number, c: ColumnDef) {
    const v = gas.tab(tab)!.validation(row, col);
    const where = `${tab} ${c.header} ${row}行`;
    if (c.validation.type === 'none') return expect(v, where).toBeNull();
    expect(v, where).not.toBeNull();
    expect(v!.allowInvalid, `${where} は入力を拒否`).toBe(false);
    if (c.validation.type === 'checkbox') return expect(v!.type, where).toBe('CHECKBOX');
    const src = c.validation.source;
    if (src.kind === 'values') {
      expect([v!.type, v!.values], where).toEqual(['VALUE_IN_LIST', [...src.values]]);
    } else if (src.kind === 'integers') {
      const list = Array.from({ length: src.to - src.from + 1 }, (_, i) => src.from + i);
      if (v!.type === 'NUMBER_BETWEEN') expect(v!.values, where).toEqual([src.from, src.to]);
      else expect([v!.type, v!.values.map(Number)], where).toEqual(['VALUE_IN_LIST', list]);
    } else {
      const list = LISTS.find((l) => l.name === src.list)!;
      expect([v!.type, v!.listColumn], where).toEqual([
        'VALUE_IN_RANGE',
        { sheet: '_リスト', column: columnNumber(list.column) },
      ]);
    }
  }

  it(`${NAME}（定義の入力規則が、各列のデータ行（2行目から最後の行）に付き、入力を拒否する。見出しの行には付かない）`, () => {
    const gas = run();
    for (const d of defined.filter((t) => t.headerRow === 1)) {
      d.columns.forEach((c, i) => {
        // 設定タブの値の列は、行ごとの入力に合わせる（次のテスト）
        if (d.name === '設定' && c.header === '値') return;
        for (const row of [2, 400, 1000]) expectValidation(gas, d.name, row, i + 1, c);
        expect(gas.tab(d.name)!.validation(1, i + 1), `${d.name} ${c.header} 見出し`).toBeNull();
      });
    }
  });

  it(`${NAME}（設定タブの値の列は、行ごとの入力に合わせて、チェックボックスとプルダウンが付く）`, () => {
    const gas = run();
    SETTING_ROWS.forEach((row, i) => {
      const v = gas.tab('設定')!.validation(2 + i, 2);
      if (row.input === 'checkbox') {
        expect(v?.type, row.name).toBe('CHECKBOX');
        expect(v?.allowInvalid, row.name).toBe(false);
      }
      if (row.input === 'dropdown') {
        expect([v?.type, v?.values], row.name).toEqual(['VALUE_IN_LIST', [...row.options!]]);
        expect(v?.allowInvalid, row.name).toBe(false);
      }
    });
  });

  it(`${NAME}（常に必須の列の空欄は薄い赤、使わない欄は灰色の条件付き書式が、その列のデータ行に付く）`, () => {
    const gas = run();
    for (const d of defined.filter((t) => t.headerRow === 1)) {
      const rules = gas.tab(d.name)!.rules;
      d.columns.forEach((c, i) => {
        const col = i + 1;
        const red = rules.filter(
          (r) =>
            r.background === COLOR_CODES[CONDITIONAL_FORMAT_COLORS.requiredBlank as 'lightRed'] &&
            covers(r.areas, col),
        );
        const gray = rules.filter(
          (r) =>
            r.background === COLOR_CODES[CONDITIONAL_FORMAT_COLORS.unused as 'gray'] &&
            covers(r.areas, col),
        );
        expect(red.length > 0, `${d.name} ${c.header} の薄い赤`).toBe(c.required);
        expect(gray.length > 0, `${d.name} ${c.header} の灰色`).toBe(c.unusedWhen !== undefined);
      });
    }
  });

  it(`${NAME}（_リスト に、定義の候補の列ごとに、元のタブを集める数式が入る）`, () => {
    const gas = run();
    for (const list of LISTS) {
      const col = columnNumber(list.column);
      const formulas = [1, 2, 3, 4, 5].map((r) => gas.tab('_リスト')!.formula(r, col)).join('\n');
      expect(formulas.length, list.name).toBeGreaterThan(0);
      for (const source of list.sources)
        expect(formulas, `${list.name} の ${source.tab}`).toContain(source.tab);
    }
  });
});

describe('シナリオ: 初期設定はトリガーを作らない（モジュールの部分）', () => {
  it('シナリオ: 初期設定はトリガーを作らない（モジュールの setup は、トリガーを作らず、ScriptApp.getService().getUrl() も呼ばない）', () => {
    const gas = run();
    expect(gas.newTriggerCalls).toEqual([]);
    expect(gas.getUrlCalls).toBe(0);
  });
});

describe('空のスプレッドシートの途中の失敗と、既定のタブ', () => {
  const NAME = 'シナリオ: 空のスプレッドシートに初期設定でタブがそろう';

  it(`${NAME}（途中で例外になったら、その実行で作ったタブを消してから、例外を投げ直す。元からあったタブ（シート1、定義にないタブ、_コード）は消さない）`, () => {
    for (const failing of ['豆', 'DB', 'ダッシュボード', '_リスト']) {
      vi.unstubAllGlobals();
      const gas = emptySpreadsheet();
      gas.addTab('メモ', [['大事なメモ']]);
      gas.addTab('_コード', [['|x']]);
      const before = gas.snapshot();
      gas.config.throwOnTab = failing;
      expect(() => setup(ctxOf()), failing).toThrow();
      expect(gas.tabNames(), failing).toEqual(['シート1', 'メモ', '_コード']);
      expect(gas.snapshot(), failing).toEqual(before);
    }
  });

  it(`${NAME}（失敗の後に押し直すと、空のスプレッドシートとしてやり直せる）`, () => {
    const gas = emptySpreadsheet();
    gas.config.throwOnTab = 'DB';
    expect(() => setup(ctxOf())).toThrow();
    gas.config.throwOnTab = null;
    setup(ctxOf());
    expect(gas.tabNames()).toEqual(defined.map((t) => t.name));
  });

  it(`${NAME}（最後に、定義にない空のタブ（既定のシート1）を消す。値のあるタブと、定義にないタブは消さない）`, () => {
    const gas = emptySpreadsheet();
    gas.addTab('メモ', [['大事なメモ']]);
    setup(ctxOf());
    expect(gas.tabNames()).not.toContain('シート1');
    expect(gas.tabNames()).toContain('メモ');
    expect(gas.tab('メモ')!.display(1, 1)).toBe('大事なメモ');
  });

  it(`${NAME}（グラフだけがある、定義にないタブは、消さない）`, () => {
    const gas = emptySpreadsheet();
    gas.addTab('グラフだけ');
    const only = SpreadsheetApp.getActive()!.getSheetByName('グラフだけ')!;
    only.insertChart(
      only
        .newChart()
        .setChartType(Charts.ChartType.BAR)
        .addRange(only.getRange('A:A'))
        .setPosition(1, 3, 0, 0)
        .setOption('title', 'オーナーのグラフ')
        .build(),
    );
    setup(ctxOf());
    expect(gas.tabNames()).toContain('グラフだけ');
    expect(gas.tabNames()).not.toContain('シート1');
    expect(gas.tab('グラフだけ')!.charts).toHaveLength(1);
  });

  it(`${NAME}（既定のシート1に値があるときは、消さない）`, () => {
    const gas = emptySpreadsheet();
    SpreadsheetApp.getActive()!.getSheetByName('シート1')!.getRange(1, 1).setValue('あ');
    setup(ctxOf());
    expect(gas.tabNames()).toContain('シート1');
  });

  it(`${NAME}（_コード がある空のスプレッドシートでも、_コード は変えず、_コード 以外の定義のタブを作る）`, () => {
    const gas = emptySpreadsheet();
    gas.addTab('_コード', [['|header']]);
    setup(ctxOf());
    expect(gas.tab('_コード')!.display(1, 1)).toBe('|header');
    expect(gas.tabNames()).toContain('豆');
  });
});

// #259
describe('シナリオ: 新しく作るシートに、選択式の項目「タグ」と7つの候補がある', () => {
  const NAME = 'シナリオ: 新しく作るシートに、選択式の項目「タグ」と7つの候補がある';
  const TAGS = ['ベリー', 'チョコ', 'ナッツ', 'はちみつ', 'やきいも', 'フローラル', 'バター'];

  it(`${NAME}（項目タブの「タグ」は、複数選択、チップで、カードと詳細に出す。「味わい」はない）`, () => {
    const gas = run();
    const items = rowsOf(gas, '項目');
    expect(items.map((r) => r['項目名'])).not.toContain('味わい');
    expect(items.find((r) => r['項目名'] === 'タグ')).toMatchObject({
      種類: '選択式（複数選択）',
      表示のしかた: 'チップ',
      カードに出す: 'TRUE',
      詳細に出す: 'TRUE',
    });
    expect(rowsOf(gas, '絞り込み').find((r) => r['対象'] === 'タグ')).toMatchObject({
      名前: 'タグ',
      使う: 'TRUE',
    });
  });

  it(`${NAME}（選択肢タブの1列目が「タグ」で、更新番号の下に7つの候補が、決めた順に並ぶ）`, () => {
    const tab = run().tab('選択肢')!;
    expect(tab.display(OPTIONS_TAB.headerRow, 1)).toBe('タグ');
    expect(tab.display(OPTIONS_TAB.headerRow, 2)).toBe('');
    const from = OPTIONS_TAB.firstOptionRow;
    expect(Array.from({ length: 8 }, (_, i) => tab.display(from + i, 1))).toEqual([...TAGS, '']);
  });

  it(`${NAME}（豆タブに「タグ」「絵文字」「取扱終了」の列がなく、カテゴリタブに「取扱終了」の列がない）`, () => {
    const gas = run();
    const beans = gas.tab('豆')!.displayRow(1, 30);
    for (const old of ['タグ', '絵文字', '取扱終了']) expect(beans).not.toContain(old);
    expect(gas.tab('カテゴリ')!.displayRow(1, 30)).not.toContain('取扱終了');
  });

  it(`${NAME}（初期の豆のタグが、項目「タグ」の ID をキーに「項目の値」に入り、そのままメニューに公開できる）`, () => {
    const gas = run();
    const id = rowsOf(gas, '項目').find((r) => r['項目名'] === 'タグ')!.ID!;
    const values = rowsOf(gas, '豆').map(
      (r) => (JSON.parse(r['項目の値']!) as Record<string, unknown>)[id],
    );
    expect(values).toEqual(INITIAL_BEANS.map((b) => b.tags));
    expect(values).toContainEqual(['ナッツ', 'やきいも']);
  });
});
