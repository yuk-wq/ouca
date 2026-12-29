// 「定義に合わせる」処理（alignSheets）を、できあがったスプレッドシートに行う（docs/to-be/spec/loader.md §14.6、設計書 §2.14「列と行の追加の中身」）。
// 初期設定のモジュールの部分（setup）と「システムを更新」（T4-7）が、同じ処理を使う。GAS のテストダブルでテストする。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  columnNumber,
  ctxOf,
  def,
  emptySpreadsheet,
  rowsOf,
  seedRandom,
  show,
} from '../../../test/helpers/sheet-book';
import type { Gas } from '../../../test/fakes/gas';
import { setup } from '../module';
import { alignSheets } from './align';
import {
  COLOR_CODES,
  DASHBOARD,
  LISTS,
  SETTING_ROWS,
  TABS,
  TEXT_ROWS,
  type TabDef,
  type TabName,
} from './schema';

beforeEach(() => seedRandom());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const LATE: TabDef = {
  ...TABS.find((t) => t.name === 'アイコン')!,
  name: '新しいタブ' as TabName,
  inSetupCheck: false,
};
const ss = () => SpreadsheetApp.getActive()!;
const sheet = (name: string) => ss().getSheetByName(name)!;
const defined = TABS.filter((t) => t.name !== '_コード');

/** 初期設定が済んだスプレッドシート */
function ready(): Gas {
  const gas = emptySpreadsheet();
  setup(ctxOf());
  gas.resetRecords();
  return gas;
}
const columnOf = (tab: string, header: string) =>
  def(tab).columns.findIndex((c) => c.header === header) + 1;

describe('シナリオ: 後のリリースで足したタブを作り、既にある列の入力規則と条件付き書式を付け直す', () => {
  const NAME =
    'シナリオ: 後のリリースで足したタブを作り、既にある列の入力規則と条件付き書式を付け直す';
  const defs = [...TABS, LATE];

  it(`${NAME}（判定に含まない足りないタブが、一番後ろに、見出し、保護、色、非表示つきで作られる）`, () => {
    const gas = ready();
    expect(alignSheets(ss(), { defs })).toEqual({ type: 'done' });
    expect(gas.tabNames().at(-1)).toBe('新しいタブ');
    const tab = gas.tab('新しいタブ')!;
    expect(tab.hidden).toBe(LATE.hidden);
    expect(tab.tabColor).toBe(COLOR_CODES[LATE.color]);
    expect(tab.displayRow(1, LATE.columns.length)).toEqual(LATE.columns.map((c) => c.header));
    LATE.columns.forEach((c, i) => {
      expect(tab.isProtected(1, i + 1), `${c.header} の見出し`).toBe(true);
      expect(tab.isProtected(2, i + 1), `${c.header} のデータ行`).toBe(c.managed);
    });
  });

  it(`${NAME}（受け取り方法タブの有効の列の入力規則が消えていれば、定義の入力規則が付き直る）`, () => {
    const gas = ready();
    const col = columnOf('受け取り方法', '有効');
    sheet('受け取り方法').getRange(2, col, 999, 1).clearDataValidations();
    expect(gas.tab('受け取り方法')!.validation(2, col)).toBeNull();
    alignSheets(ss(), { defs });
    expect(gas.tab('受け取り方法')!.validation(2, col)).toMatchObject({
      type: 'CHECKBOX',
      allowInvalid: false,
    });
    expect(gas.tab('受け取り方法')!.validation(1000, col)).not.toBeNull();
  });

  it(`${NAME}（_リスト の数式が、定義に合わせて書き直される）`, () => {
    const gas = ready();
    const reference = gas.snapshot();
    sheet('_リスト').getRange(1, 1, 5, 5).clearContent();
    for (const l of LISTS) expect(gas.tab('_リスト')!.formula(1, columnNumber(l.column))).toBe('');
    alignSheets(ss(), { defs });
    expect(gas.snapshot(['新しいタブ'])).toEqual(reference);
  });

  it(`${NAME}（ほかのセルの値は変わらず、行と列は動かない）`, () => {
    const gas = ready();
    const before = Object.fromEntries(defined.map((d) => [d.name, rowsOf(gas, d.name)]));
    const dimensions = Object.fromEntries(defined.map((d) => [d.name, gas.tab(d.name)!.lastRow()]));
    alignSheets(ss(), { defs });
    for (const d of defined) {
      expect(rowsOf(gas, d.name), d.name).toEqual(before[d.name]);
      expect(gas.tab(d.name)!.lastRow(), d.name).toBe(dimensions[d.name]);
    }
  });

  it(`${NAME}（入力規則と条件付き書式を付け直しても、オーナーが入れた値と、条件付き書式の数は定義のとおり。オーナーが付けた規則は、タブの規則の置き換えで消える）`, () => {
    const gas = ready();
    const reference = gas.tab('受け取り方法')!.rules.length;
    const target = sheet('受け取り方法');
    target.setConditionalFormatRules([
      ...target.getConditionalFormatRules(),
      SpreadsheetApp.newConditionalFormatRule()
        .whenCellEmpty()
        .setBackground('#00FF00')
        .setRanges([target.getRange('A2:A1000')])
        .build(),
    ]);
    expect(gas.tab('受け取り方法')!.rules).toHaveLength(reference + 1);
    alignSheets(ss(), { defs });
    expect(gas.tab('受け取り方法')!.rules).toHaveLength(reference);
    expect(gas.tab('受け取り方法')!.rules.map((r) => r.background)).not.toContain('#00FF00');
  });
});

describe('シナリオ: 空のスプレッドシートでは、判定に含むタブも作る', () => {
  const NAME = 'シナリオ: 空のスプレッドシートでは、判定に含むタブも作る';

  it(`${NAME}（判定に含むタブと含まないタブが、すべて作られる）`, () => {
    const gas = emptySpreadsheet();
    expect(alignSheets(ss())).toEqual({ type: 'done' });
    const names = gas.tabNames();
    for (const d of defined) expect(names, d.name).toContain(d.name);
    expect(defined.filter((d) => !d.inSetupCheck).length).toBeGreaterThan(0);
  });

  it(`${NAME}（初期の行も入る。alignSheets の結果は、モジュールの setup と同じ）`, () => {
    seedRandom();
    const viaAlign = emptySpreadsheet();
    alignSheets(ss());
    expect(rowsOf(viaAlign, '項目')).toHaveLength(6);
    const first = viaAlign.snapshot();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    seedRandom();
    const viaSetup = emptySpreadsheet();
    setup(ctxOf());
    expect(viaSetup.snapshot()).toEqual(first);
  });
});

describe('シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める', () => {
  const NAME = 'シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める';

  it(`${NAME}（DB タブがなく、後のリリースで足したタブもない。何も作らずに止まり、足りないタブとして DB を知らせる）`, () => {
    const gas = ready();
    gas.removeTab('DB');
    gas.resetRecords();
    const before = gas.snapshot();
    expect(alignSheets(ss(), { defs: [...TABS, LATE] })).toEqual({
      type: 'stopped',
      missing: ['DB'],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.snapshot()).toEqual(before);
    expect(gas.tabNames()).not.toContain('新しいタブ');
  });

  it(`${NAME}（モジュールの setup は、止めるときは例外にし、足りないタブの名前を文に含める。何も書かない）`, () => {
    const gas = ready();
    gas.removeTab('DB');
    gas.resetRecords();
    expect(() => setup(ctxOf())).toThrow(/DB/);
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: 既にあるタブの保護、非表示、色は付け直さない', () => {
  const NAME = 'シナリオ: 既にあるタブの保護、非表示、色は付け直さない';

  it(`${NAME}（色を変えたタブ、隠さなくしたタブ、保護を外したタブは、そのまま）`, () => {
    const gas = ready();
    sheet('豆').setTabColor('#123456');
    sheet('設定').showSheet();
    for (const type of [SpreadsheetApp.ProtectionType.RANGE, SpreadsheetApp.ProtectionType.SHEET]) {
      for (const p of sheet('受け取り方法').getProtections(type)) p.remove();
    }
    const before = ['豆', '設定', '受け取り方法'].map((n) => {
      const t = gas.tab(n)!;
      return [t.tabColor, t.hidden, t.protections];
    });
    alignSheets(ss());
    const after = ['豆', '設定', '受け取り方法'].map((n) => {
      const t = gas.tab(n)!;
      return [t.tabColor, t.hidden, t.protections];
    });
    expect(after).toEqual(before);
    expect(gas.tab('豆')!.tabColor).toBe('#123456');
    expect(gas.tab('設定')!.hidden).toBe(false);
    expect(gas.tab('受け取り方法')!.protections).toEqual([]);
  });
});

describe('シナリオ: 定義にあってダッシュボードにないグラフを作る', () => {
  const NAME = 'シナリオ: 定義にあってダッシュボードにないグラフを作る';
  const titles = (gas: Gas) => gas.tab('ダッシュボード')!.charts.map((c) => c.title);

  it(`${NAME}（グラフが1つ消えているとき、消えたグラフだけが作られる。残っているグラフは作り直さない）`, () => {
    const gas = ready();
    const dashboard = sheet('ダッシュボード');
    const gone = DASHBOARD.charts[1]!.title;
    dashboard.removeChart(dashboard.getCharts().find((c) => c.getOptions().get('title') === gone)!);
    const kept = gas.tab('ダッシュボード')!.charts.map((c) => c.id);
    expect(titles(gas)).toHaveLength(2);
    alignSheets(ss());
    expect([...titles(gas)].sort()).toEqual(DASHBOARD.charts.map((c) => c.title).sort());
    for (const id of kept) expect(gas.tab('ダッシュボード')!.charts.map((c) => c.id)).toContain(id);
  });

  it(`${NAME}（全部消えていても、定義の題名で作り直し、人ごとの表の右に2列空けた同じ列から縦に並べる）`, () => {
    const gas = ready();
    const anchor = gas.tab('ダッシュボード')!.charts.map((c) => c.position);
    const dashboard = sheet('ダッシュボード');
    for (const c of dashboard.getCharts()) dashboard.removeChart(c);
    alignSheets(ss());
    expect(titles(gas)).toEqual(DASHBOARD.charts.map((c) => c.title));
    expect(gas.tab('ダッシュボード')!.charts.map((c) => c.position)).toEqual(anchor);
  });

  it(`${NAME}（グラフが全部あれば、増やさない。何度動かしても3つ）`, () => {
    const gas = ready();
    alignSheets(ss());
    alignSheets(ss());
    expect(titles(gas)).toHaveLength(DASHBOARD.charts.length);
  });

  it(`${NAME}（定義にない題名のグラフ（オーナーが作ったもの）は、消さず、増やさない）`, () => {
    const gas = ready();
    const dashboard = sheet('ダッシュボード');
    dashboard.insertChart(
      dashboard
        .newChart()
        .setChartType(Charts.ChartType.COLUMN)
        .addRange(dashboard.getRange('C:C'))
        .setPosition(30, 3, 0, 0)
        .setOption('title', '自分のグラフ')
        .build(),
    );
    alignSheets(ss());
    expect(titles(gas)).toContain('自分のグラフ');
    expect(titles(gas)).toHaveLength(DASHBOARD.charts.length + 1);
  });
});

describe('シナリオ: 定義から外れたタブと列は残す', () => {
  it('シナリオ: 定義から外れたタブと列は残す（定義にない列とタブが、消えず、動かず、値も変わらない）', () => {
    const gas = ready();
    const width = def('受け取り方法').columns.length;
    sheet('受け取り方法')
      .getRange(1, width + 1, 2, 1)
      .setValues([['メモ'], ['自分の列']]);
    gas.addTab('自分のタブ', [['あ', 'い'], ['う']]);
    const keep = () => [
      gas.tab('受け取り方法')!.display(1, width + 1),
      gas.tab('受け取り方法')!.display(2, width + 1),
      gas.tab('自分のタブ')?.displayRow(1, 2),
      gas.tab('自分のタブ')?.display(2, 1),
      gas.tabNames().indexOf('自分のタブ'),
    ];
    const before = keep();
    alignSheets(ss());
    expect(keep()).toEqual(before);
    expect(gas.tab('受け取り方法')!.display(1, width + 1)).toBe('メモ');
  });
});

describe('シナリオ: 2回動かしても結果は同じ', () => {
  const NAME = 'シナリオ: 2回動かしても結果は同じ';

  it(`${NAME}（できあがった状態で動かしても、2回目は何も変わらない）`, () => {
    const gas = ready();
    const first = gas.snapshot();
    alignSheets(ss());
    expect(gas.snapshot()).toEqual(first);
    alignSheets(ss());
    expect(gas.snapshot()).toEqual(first);
  });

  it(`${NAME}（足りない列、行、グラフ、入力規則を直した後の2回目も、何も変わらない）`, () => {
    const gas = ready();
    sheet('受け取り方法').deleteColumn(columnOf('受け取り方法', '送料無料になる豆代'));
    sheet('設定').deleteRow(2);
    const dashboard = sheet('ダッシュボード');
    dashboard.removeChart(dashboard.getCharts()[0]!);
    alignSheets(ss());
    const afterFirst = gas.snapshot();
    alignSheets(ss());
    expect(gas.snapshot()).toEqual(afterFirst);
  });

  it(`${NAME}（モジュールの setup を2回押しても、2回目はタブもセルも変わらない。ID も振り直さない）`, () => {
    const gas = ready();
    const first = gas.snapshot();
    setup(ctxOf());
    expect(gas.snapshot()).toEqual(first);
    expect(gas.sheetWrites.filter((w) => /^(insertSheet|deleteSheet)/.test(w))).toEqual([]);
  });
});

describe('途中で例外になったとき（空でない形）', () => {
  const NAME =
    'シナリオ: 後のリリースで足したタブを作り、既にある列の入力規則と条件付き書式を付け直す';
  const defs = [...TABS, LATE];

  /** 受け取り方法の列を欠かし、後のリリースのタブもない状態で、お客さんタブの条件付き書式の付け直しが例外になる */
  function failing(): Gas {
    const gas = ready();
    sheet('受け取り方法').deleteColumn(columnOf('受け取り方法', '送料無料になる豆代'));
    vi.spyOn(sheet('お客さん'), 'setConditionalFormatRules').mockImplementation(() => {
      throw new Error('boom');
    });
    return gas;
  }

  it(`${NAME}（空でない形で途中で例外になると、その実行で作ったタブは消え、例外が投げ直される。元からあるタブは消えない）`, () => {
    const gas = failing();
    const before = gas.tabNames();
    expect(() => alignSheets(ss(), { defs })).toThrow('boom');
    expect(gas.tabNames()).toEqual(before);
    expect(gas.tabNames()).not.toContain('新しいタブ');
  });

  it(`${NAME}（空でない形で途中で例外になっても、足した列は残る）`, () => {
    const gas = failing();
    const width = def('受け取り方法').columns.length;
    expect(() => alignSheets(ss(), { defs })).toThrow('boom');
    expect(gas.tab('受け取り方法')!.displayRow(1, width)).toContain('送料無料になる豆代');
  });

  it(`${NAME}（新しいタブは、一番後ろの位置に作られる）`, () => {
    const gas = ready();
    alignSheets(ss(), { defs });
    expect(gas.tabNames().at(-1)).toBe('新しいタブ');
  });
});

describe('足りない列と行を足す', () => {
  const NAME =
    'シナリオ: 後のリリースで足したタブを作り、既にある列の入力規則と条件付き書式を付け直す';

  it(`${NAME}（足りない列を、既にある列の右に足す。見出し、既にある行への既定値、入力規則が付く。既にある列の値は動かない）`, () => {
    const gas = ready();
    const tab = '受け取り方法';
    const missing = '送料無料になる豆代';
    const before = rowsOf(gas, tab).map((r) => {
      const { [missing]: _removed, ...rest } = r;
      void _removed;
      return rest;
    });
    sheet(tab).deleteColumn(columnOf(tab, missing));
    const width = def(tab).columns.length - 1;
    alignSheets(ss());
    const headers = gas.tab(tab)!.displayRow(1, width + 1);
    expect(headers.slice(0, width)).toEqual(
      def(tab)
        .columns.filter((c) => c.header !== missing)
        .map((c) => c.header),
    );
    expect(headers[width]).toBe(missing);
    const after = rowsOf(gas, tab).map((r) => {
      const { [missing]: value, ...rest } = r;
      expect(value).toBe('');
      return rest;
    });
    expect(after).toEqual(before);
  });

  it(`${NAME}（足した列の既定値は、列ごとの意味で決まる。更新番号は 0、チェックボックスはオフ。チェックボックスの入力規則と、管理する列の保護と灰色が付く）`, () => {
    const gas = ready();
    const tab = 'カテゴリ';
    sheet(tab).deleteColumn(columnOf(tab, '更新番号'));
    sheet(tab).deleteColumn(columnOf(tab, '取扱終了'));
    const width = def(tab).columns.length - 2;
    alignSheets(ss());
    const headers = gas.tab(tab)!.displayRow(1, width + 2);
    expect(headers.slice(width)).toEqual(['取扱終了', '更新番号']);
    const rows = rowsOf(gas, tab);
    expect(rows.map((r) => r['取扱終了'])).toEqual(rows.map(() => show(false)));
    expect(rows.map((r) => r['更新番号'])).toEqual(rows.map(() => '0'));
    expect(gas.tab(tab)!.validation(2, width + 1)).toMatchObject({
      type: 'CHECKBOX',
      allowInvalid: false,
    });
    expect(gas.tab(tab)!.isProtected(2, width + 2)).toBe(true);
    expect(gas.tab(tab)!.background(2, width + 2)).toBe(COLOR_CODES.gray);
    expect(gas.tab(tab)!.isProtected(1, width + 1)).toBe(true);
  });

  it(`${NAME}（足りない設定の行と文言の行を足す。設定は定義の既定値と説明、更新番号 0。文言は定義の足すときの文言。既にある行は動かない）`, () => {
    const gas = ready();
    const last = SETTING_ROWS.at(-1)!;
    sheet('設定').deleteRow(1 + SETTING_ROWS.length);
    sheet('文言').deleteRow(2);
    const keptSettings = rowsOf(gas, '設定');
    const keptTexts = rowsOf(gas, '文言');
    alignSheets(ss());
    const settings = rowsOf(gas, '設定');
    expect(settings.slice(0, keptSettings.length)).toEqual(keptSettings);
    expect(settings.at(-1)).toEqual({
      設定名: last.name,
      値: show(last.defaultValue),
      説明: last.description,
      更新番号: '0',
    });
    const texts = rowsOf(gas, '文言');
    expect(texts.slice(0, keptTexts.length)).toEqual(keptTexts);
    expect(texts.at(-1)).toEqual({
      場所: TEXT_ROWS[0]!.place,
      文言: TEXT_ROWS[0]!.defaultText,
      更新番号: '0',
    });
  });

  it(`${NAME}（足りない行があっても、足りない列の値は、その列の既定値を、既にある全部の行に入れる）`, () => {
    const gas = ready();
    sheet('項目').deleteColumn(columnOf('項目', 'カードに出す'));
    alignSheets(ss());
    const rows = rowsOf(gas, '項目');
    expect(rows.map((r) => r['カードに出す'])).toEqual(rows.map(() => 'TRUE'));
  });

  // #234
  it('チェックボックスの列が 1000 行目まであるタブに列を足しても、データの最後の行より下の空の行には既定値を書かない', () => {
    const gas = ready();
    sheet('項目').deleteColumn(columnOf('項目', 'カードに出す'));
    sheet('カテゴリ').deleteColumn(columnOf('カテゴリ', '更新番号'));
    sheet('注文時の選択肢').deleteColumn(columnOf('注文時の選択肢', '有効'));
    alignSheets(ss());
    const itemsTab = gas.tab('項目')!;
    const cardCol = def('項目').columns.length;
    expect(itemsTab.display(7, cardCol)).toBe('TRUE');
    expect(itemsTab.display(8, cardCol)).toBe('FALSE');
    expect(itemsTab.display(1000, cardCol)).toBe('FALSE');

    const catTab = gas.tab('カテゴリ')!;
    const revCol = def('カテゴリ').columns.length;
    expect(catTab.display(4, revCol)).toBe('0');
    expect(catTab.display(5, revCol)).toBe('');
    expect(catTab.display(1000, revCol)).toBe('');

    const choiceTab = gas.tab('注文時の選択肢')!;
    const enabledCol = def('注文時の選択肢').columns.length;
    expect(choiceTab.display(2, enabledCol)).toBe('FALSE');
    expect(choiceTab.display(1000, enabledCol)).toBe('FALSE');
  });
});

describe('シナリオ: テンプレートのコピーでは、稼働バンドルの指定だけが作られる（モジュールの部分）', () => {
  const NAME = 'シナリオ: テンプレートのコピーでは、稼働バンドルの指定だけが作られる';

  it(`${NAME}（コピーの直後で欠けた _公開の履歴と _記録 だけが作られ、ほかのタブとセルは変わらない）`, () => {
    const gas = ready();
    gas.removeTab('_公開の履歴');
    gas.removeTab('_記録');
    const before = gas.snapshot();
    setup(ctxOf());
    expect(gas.tabNames().slice(-2).sort()).toEqual(['_公開の履歴', '_記録']);
    expect(gas.snapshot(['_公開の履歴', '_記録'])).toEqual(before);
    for (const name of ['_公開の履歴', '_記録']) {
      expect(gas.tab(name)!.hidden).toBe(true);
      expect(gas.tab(name)!.tabColor).toBe(COLOR_CODES.blue);
      expect(gas.tab(name)!.isProtected(1, 1)).toBe(true);
    }
  });
});
