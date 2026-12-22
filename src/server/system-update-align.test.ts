// システムを更新の「列と行の追加」（モジュールの align。docs/to-be/spec/loader.md §15.5、設計書 §2.14）。GAS のテストダブルでテストする。
// 定義に合わせる処理そのもの（alignSheets）のテストは src/server/sheets/align*.test.ts にある。ここでは、システムを更新から呼ぶ入口（align）としての振る舞いを確かめる。
// 「新しい定義」は、できあがったシートから、定義にある列や行を消して、足りない状態にして作る。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../test/fakes/gas';
import { ctxOf, def, emptySpreadsheet, rowsOf, seedRandom } from '../../test/helpers/sheet-book';
import * as mod from './module';
import {
  COLOR_CODES,
  DASHBOARD,
  ORDER_STATES,
  SETTING_ROWS,
  TABS,
  TEXT_ROWS,
  type TabDef,
  type TabName,
} from './sheets/schema';
import { align } from './system-update';

beforeEach(() => seedRandom());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ss = () => SpreadsheetApp.getActive()!;
const sheet = (name: string) => ss().getSheetByName(name)!;
const columnOf = (tab: string, header: string) =>
  def(tab).columns.findIndex((c) => c.header === header) + 1;
const defined = TABS.filter((t) => t.name !== '_コード');

/** 初期設定が済んだスプレッドシート（モジュールの setup が作った状態）。呼び出しの記録は空 */
function ready(): Gas {
  const gas = emptySpreadsheet();
  mod.setup(ctxOf());
  gas.resetRecords();
  return gas;
}

describe('モジュールの欄', () => {
  it('align と republish が、関数として export されている（ローダーが呼ぶ欄。docs/to-be/spec/loader.md §6.2）', () => {
    const fields = mod as Record<string, unknown>;
    expect(typeof fields.align).toBe('function');
    expect(typeof fields.republish).toBe('function');
  });
});

describe('シナリオ: 切り替えの後に、定義と比べて足りない列が、既にある列の右に足される', () => {
  const NAME = 'シナリオ: 切り替えの後に、定義と比べて足りない列が、既にある列の右に足される';

  it(`${NAME}（カテゴリタブの新しい列がシートにないとき、既にある列の右に足され、既存の行の値は定義の既定値になる）`, () => {
    const gas = ready();
    const tab = 'カテゴリ';
    const header = '取扱終了';
    const before = rowsOf(gas, tab).map(({ [header]: _removed, ...rest }) => rest);
    sheet(tab).deleteColumn(columnOf(tab, header));
    const width = def(tab).columns.length - 1;
    expect(align(ctxOf())).toEqual({ type: 'done' });
    expect(gas.tab(tab)!.displayRow(1, width + 1)[width]).toBe(header);
    const after = rowsOf(gas, tab);
    expect(after.map((r) => r[header])).toEqual(after.map(() => 'FALSE'));
    expect(after.map(({ [header]: _added, ...rest }) => rest)).toEqual(before);
  });

  it(`${NAME}（既にある列は消えず、動かない。オーナーが足した列も残る）`, () => {
    const gas = ready();
    const tab = 'カテゴリ';
    const width = def(tab).columns.length;
    sheet(tab)
      .getRange(1, width + 1, 2, 1)
      .setValues([['メモ'], ['自分の列']]);
    sheet(tab).deleteColumn(columnOf(tab, '取扱終了'));
    align(ctxOf());
    const headers = gas.tab(tab)!.displayRow(1, width + 1);
    expect(headers).toContain('メモ');
    expect(headers).toContain('取扱終了');
    const memo = headers.indexOf('メモ') + 1;
    expect(gas.tab(tab)!.display(2, memo)).toBe('自分の列');
  });
});

describe('シナリオ: 足りない設定の行と文言の行が足される', () => {
  const NAME = 'シナリオ: 足りない設定の行と文言の行が足される';

  it(`${NAME}（設定タブの行が定義の既定値で、文言タブの行が空の文言ではなく定義の足すときの文言で足される。既にある行は消えず、動かず、値も変わらない）`, () => {
    const gas = ready();
    const last = SETTING_ROWS.at(-1)!;
    sheet('設定').deleteRow(1 + SETTING_ROWS.length);
    sheet('文言').deleteRow(2);
    const keptSettings = rowsOf(gas, '設定');
    const keptTexts = rowsOf(gas, '文言');
    align(ctxOf());
    const settings = rowsOf(gas, '設定');
    expect(settings.slice(0, keptSettings.length)).toEqual(keptSettings);
    expect(settings.at(-1)).toMatchObject({ 設定名: last.name });
    const texts = rowsOf(gas, '文言');
    expect(texts.slice(0, keptTexts.length)).toEqual(keptTexts);
    expect(texts.at(-1)).toMatchObject({ 場所: TEXT_ROWS[0]!.place });
  });
});

describe('シナリオ: 豆タブの項目の列と `_コード` タブは、列と行の追加の対象にしない', () => {
  const NAME = 'シナリオ: 豆タブの項目の列と `_コード` タブは、列と行の追加の対象にしない';

  it(`${NAME}（項目タブに項目があり、豆タブにその項目の列がなくても、豆タブに項目の列は足されない。豆タブの列は定義のまま）`, () => {
    const gas = ready();
    const widthBefore = gas
      .tab('豆')!
      .displayRow(1, 40)
      .filter((h) => h !== '').length;
    const items = sheet('項目');
    const row = gas.tab('項目')!.lastRow() + 1;
    const nameColumn = columnOf('項目', '項目名');
    items.getRange(row, nameColumn).setValue('ほろ苦さ');
    expect(widthBefore).toBe(def('豆').columns.length);
    align(ctxOf());
    const headers = gas
      .tab('豆')!
      .displayRow(1, 40)
      .filter((h) => h !== '');
    expect(headers).toHaveLength(widthBefore);
    expect(headers).not.toContain('ほろ苦さ');
  });

  it(`${NAME}（_コード タブは変わらない。書き込みも、保護や色などの付け直しもしない）`, () => {
    const gas = ready();
    gas.addTab('_コード', [['|見出し', '|B', '|C'], ['|断片']]);
    const before = gas.snapshot();
    expect(align(ctxOf())).toEqual({ type: 'done' });
    expect(gas.snapshot()).toEqual(before);
    expect(gas.tab('_コード')!.displayRow(1, 3)).toEqual(['|見出し', '|B', '|C']);
    expect(gas.tab('_コード')!.hidden).toBe(false);
  });
});

describe('シナリオ: `_公開の履歴` と `_記録` のタブがなければ、列と行の追加の工程で作られる', () => {
  const NAME = 'シナリオ: `_公開の履歴` と `_記録` のタブがなければ、列と行の追加の工程で作られる';

  it(`${NAME}（2つのタブが、非表示、青、保護で作られる。ほかのタブとセルは変わらない）`, () => {
    const gas = ready();
    gas.removeTab('_公開の履歴');
    gas.removeTab('_記録');
    const before = gas.snapshot();
    align(ctxOf());
    expect(gas.tabNames().slice(-2).sort()).toEqual(['_公開の履歴', '_記録']);
    for (const name of ['_公開の履歴', '_記録']) {
      expect(gas.tab(name)!.hidden).toBe(true);
      expect(gas.tab(name)!.tabColor).toBe(COLOR_CODES.blue);
      expect(gas.tab(name)!.isProtected(1, 1)).toBe(true);
    }
    expect(gas.snapshot(['_公開の履歴', '_記録'])).toEqual(before);
  });
});

describe('シナリオ: 足りないものがなければ、列と行の追加は何も変えない', () => {
  const NAME = 'シナリオ: 足りないものがなければ、列と行の追加は何も変えない';

  it(`${NAME}（定義の列、設定の行、文言の行がすべてあるとき、2回動かしても、シートは変わらない）`, () => {
    const gas = ready();
    const first = gas.snapshot();
    expect(align(ctxOf())).toEqual({ type: 'done' });
    expect(gas.snapshot()).toEqual(first);
    expect(align(ctxOf())).toEqual({ type: 'done' });
    expect(gas.snapshot()).toEqual(first);
  });
});

describe('シナリオ: 何度行っても結果は同じ', () => {
  const NAME = 'シナリオ: 何度行っても結果は同じ';

  it(`${NAME}（足りない列、行、グラフがあるシートに2回続けて行うと、2回目は何も変えない）`, () => {
    const gas = ready();
    sheet('カテゴリ').deleteColumn(columnOf('カテゴリ', '取扱終了'));
    sheet('設定').deleteRow(2);
    const dashboard = sheet('ダッシュボード');
    dashboard.removeChart(dashboard.getCharts()[0]!);
    align(ctxOf());
    const afterFirst = gas.snapshot();
    align(ctxOf());
    expect(gas.snapshot()).toEqual(afterFirst);
  });
});

describe('シナリオ: 新しいバージョンの定義にある後のリリースで足したタブ、プルダウンの候補、グラフを足す', () => {
  const NAME =
    'シナリオ: 新しいバージョンの定義にある後のリリースで足したタブ、プルダウンの候補、グラフを足す';
  const LATE: TabDef = {
    ...TABS.find((t) => t.name === 'アイコン')!,
    name: '新しいタブ' as TabName,
    inSetupCheck: false,
  };
  const NEW_CHART = {
    title: '新しいグラフ',
    table: 'beans',
    type: 'bar',
    xHeader: '豆名',
    yHeader: '注文g',
  } as (typeof DASHBOARD.charts)[number];
  /** 新しいバージョンの定義: 後のリリースのタブ、DB タブの状態の候補「入金済み」 */
  const newDefs: readonly TabDef[] = [
    ...TABS.map((t) =>
      t.name === 'DB'
        ? {
            ...t,
            columns: t.columns.map((c) =>
              c.field === 'status'
                ? {
                    ...c,
                    validation: {
                      type: 'dropdown' as const,
                      source: { kind: 'values' as const, values: [...ORDER_STATES, '入金済み'] },
                    },
                  }
                : c,
            ),
          }
        : t,
    ),
    LATE,
  ];
  afterEach(() => {
    const at = DASHBOARD.charts.indexOf(NEW_CHART);
    if (at >= 0) DASHBOARD.charts.splice(at, 1);
  });

  it(`${NAME}（そのタブが作られ、状態の列のプルダウンに「入金済み」が入り、グラフが作られる。既にあるセルの値は変わらず、行と列は動かない）`, () => {
    const gas = ready();
    DASHBOARD.charts.push(NEW_CHART);
    const before = Object.fromEntries(defined.map((d) => [d.name, rowsOf(gas, d.name)]));
    const dimensions = Object.fromEntries(defined.map((d) => [d.name, gas.tab(d.name)!.lastRow()]));
    const status = columnOf('DB', '状態');
    expect(gas.tab('DB')!.validation(2, status)!.values).not.toContain('入金済み');
    expect(align(ctxOf(), { defs: newDefs })).toEqual({ type: 'done' });
    expect(gas.tabNames().at(-1)).toBe('新しいタブ');
    expect(gas.tab('DB')!.validation(2, status)!.values).toContain('入金済み');
    expect(gas.tab('ダッシュボード')!.charts.map((c) => c.title)).toContain('新しいグラフ');
    for (const d of defined) {
      expect(rowsOf(gas, d.name), d.name).toEqual(before[d.name]);
      expect(gas.tab(d.name)!.lastRow(), d.name).toBe(dimensions[d.name]);
    }
  });
});

describe('シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める（モジュールの align）', () => {
  const NAME = 'シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める';

  it(`${NAME}（DB タブがないとき、何も作らずに止まり、足りないタブとして DB を返す）`, () => {
    const gas = ready();
    gas.removeTab('DB');
    gas.resetRecords();
    const before = gas.snapshot();
    expect(align(ctxOf())).toEqual({ type: 'stopped', missing: ['DB'] });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.snapshot()).toEqual(before);
  });

  it(`${NAME}（判定に含むタブが1つもないときは、空のスプレッドシートとして作らずに、判定に含むタブのすべてを返して止まる）`, () => {
    const gas = emptySpreadsheet();
    gas.resetRecords();
    const result = align(ctxOf());
    expect(result).toEqual({
      type: 'stopped',
      missing: TABS.filter((t) => t.inSetupCheck).map((t) => t.name),
    });
    expect(gas.tabNames()).toEqual(['シート1']);
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: 定義から外れたタブと列は残す（モジュールの align）', () => {
  const NAME = 'シナリオ: 定義から外れたタブと列は残す';

  it(`${NAME}（取り込んだ定義から外れた列とタブは、消えず、動かず、値も変わらない。オーナーが付けた定義の外のタブの条件付き書式も残る）`, () => {
    const gas = ready();
    const width = def('受け取り方法').columns.length;
    sheet('受け取り方法')
      .getRange(1, width + 1, 2, 1)
      .setValues([['メモ'], ['自分の列']]);
    gas.addTab('自分のタブ', [['あ', 'い'], ['う']]);
    const own = sheet('自分のタブ');
    own.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule()
        .whenCellEmpty()
        .setBackground('#00FF00')
        .setRanges([own.getRange('A2:A10')])
        .build(),
    ]);
    const keep = () => [
      gas.tab('受け取り方法')!.display(1, width + 1),
      gas.tab('受け取り方法')!.display(2, width + 1),
      gas.tab('自分のタブ')?.displayRow(1, 2),
      gas.tab('自分のタブ')?.display(2, 1),
      gas.tab('自分のタブ')?.rules.length,
      gas.tabNames().indexOf('自分のタブ'),
    ];
    const before = keep();
    align(ctxOf());
    expect(keep()).toEqual(before);
  });

  it(`${NAME}（定義のタブの条件付き書式は、定義の規則で置き換える。オーナーが自分で付けた規則は残らない）`, () => {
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
    align(ctxOf());
    expect(gas.tab('受け取り方法')!.rules).toHaveLength(reference);
  });
});

describe('列と行の追加の途中で例外になったとき', () => {
  const NAME = 'シナリオ: 切り替えの後に、定義と比べて足りない列が、既にある列の右に足される';

  it(`${NAME}（その実行で作ったタブだけを消してから例外を投げ直す。足した列は残る。ロックは使わない）`, () => {
    const gas = ready();
    sheet('カテゴリ').deleteColumn(columnOf('カテゴリ', '取扱終了'));
    const LATE: TabDef = {
      ...TABS.find((t) => t.name === 'アイコン')!,
      name: '新しいタブ' as TabName,
      inSetupCheck: false,
    };
    vi.spyOn(sheet('お客さん'), 'setConditionalFormatRules').mockImplementation(() => {
      throw new Error('boom');
    });
    const before = gas.tabNames();
    expect(() => align(ctxOf(), { defs: [...TABS, LATE] })).toThrow('boom');
    expect(gas.tabNames()).toEqual(before);
    expect(gas.tab('カテゴリ')!.displayRow(1, def('カテゴリ').columns.length)).toContain(
      '取扱終了',
    );
    expect(gas.lockCalls).toEqual([]);
  });
});
