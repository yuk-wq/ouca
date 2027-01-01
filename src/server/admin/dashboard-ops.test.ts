// T4-6（#31）。管理画面の操作 getDashboard、refreshDashboard。モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// 集計と名寄せの計算（src/shared/dashboard/）は T3-4 のテストが確かめる。ここは、行の読み書きとシートへの出力を確かめる。
// テストダブルの違い得る点: 日付と日時のセルを、テストダブルは書いた文字のまま表示する（本物のシートは日付の値に変え得る。書式を文字にして書くかは実装が決め、U-4（#73）で確かめる）。
//   getValues は数式のセルに '#FORMULA' を返す。チェックボックスは TRUE、FALSE の表示。SpreadsheetApp.flush は呼んだ記録だけ。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  asRecords,
  at,
  cellAt,
  customerCells,
  customerRow,
  dashboardBook,
  fixedNow,
  headersOf,
  line,
  order,
  readTable,
  rowOf,
  scaleItem,
  tableColumns,
  bean,
} from '../../../test/helpers/dashboard-book';
import type { Gas } from '../../../test/fakes/gas';
import { ctxOf } from '../../../test/helpers/sheet-book';
import { MODULE_OPS, type DashboardData } from '../../shared/admin-api';
import { DASHBOARD } from '../sheets/schema';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const V = '1.0.0';
const call = (op: string, args: unknown = {}) =>
  mod.admin(ctxOf(V), { op, systemVersion: V, args });
const dash = (op: 'getDashboard' | 'refreshDashboard'): DashboardData => {
  const res = call(op);
  if (!res.ok) throw new Error(`拒否された: ${res.code} ${res.detail}`);
  return res.data as DashboardData;
};
const append = (tab: string, row: Record<string, unknown>): void => {
  const sheet = SpreadsheetApp.getActive()!.getSheetByName(tab)!;
  const cells = rowOf(tab, row);
  sheet.getRange(sheet.getLastRow() + 1, 1, 1, cells.length).setValues([cells]);
};
const setStatus = (orderNoRow: number, status: string): void => {
  SpreadsheetApp.getActive()!.getSheetByName('DB')!.getRange(orderNoRow, 1).setValue(status);
};
const people = (gas: Gas, scaleCount = 2) => asRecords(readTable(gas, 'people', scaleCount));

/** 3人分の注文。岡本は2回、佐藤は1回。焙煎度の平均は 3.6、酸味は 2（岡本） */
const basic = () => ({
  orders: [
    order('261207-01', '岡本', '2026-12-07', {
      合計: 1500,
      合計g: 300,
      明細: 'ケニア 200g、エチオピア 100g',
      お気に入り: '存在しない豆',
      'お気に入りの豆の ID': 'b01',
    }),
    order('261215-01', '岡本', '2026-12-15', {
      合計: 1000,
      合計g: 200,
      'お気に入りの豆の ID': 'b01\nb02',
    }),
    order('261216-01', '佐藤', '2026-12-16', { 合計: 500, 合計g: 100 }),
  ],
  lines: [
    line('261207-01', '岡本', '2026-12-07', 'b01', 200, {
      項目の値: '{"焙煎度":4,"酸味":2,"タグ":["ナッツ"]}',
    }),
    line('261207-01', '岡本', '2026-12-07', 'b02', 100, { 項目の値: '{"焙煎度":2}' }),
    line('261215-01', '岡本', '2026-12-15', 'b01', 200, { 項目の値: '{"焙煎度":4}' }),
    line('261216-01', '佐藤', '2026-12-16', 'b02', 100),
  ],
});

const UPDATED_AT = '2026-12-20T12:00:00+09:00';

describe('ダッシュボードと名寄せの操作は、モジュールの adminOps にあり、admin から呼べる', () => {
  const OPS = ['getDashboard', 'refreshDashboard', 'listCustomers', 'confirmCustomer'];

  it('adminOps に4つの操作があり、どれも admin-api.md の操作の一覧 MODULE_OPS にある', () => {
    for (const op of OPS) {
      expect(mod.adminOps).toContain(op);
      expect(MODULE_OPS as readonly string[]).toContain(op);
    }
  });

  it('返り値は成功も拒否も JSON にできる', () => {
    fixedNow();
    dashboardBook(basic());
    const results = [call('refreshDashboard'), call('getDashboard'), call('listCustomers')];
    for (const r of results) expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  });
});

describe('シナリオ: 「ダッシュボードを更新」で、豆ごと、週ごと、人ごとの表が書き直される', () => {
  it('豆ごとの表は1種類1行で、注文g、注文した人数、2回以上買った人数、ハートの数。注文gの多い順', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    dash('refreshDashboard');
    expect(readTable(gas, 'beans')).toEqual({
      headers: DASHBOARD.tables.find((t) => t.key === 'beans')!.headers,
      rows: [
        ['ケニア', '400', '1', '1', '1'],
        ['エチオピア', '200', '2', '0', '1'],
      ],
    });
  });

  it('お気に入りの豆の ID の列は改行で区切って読み、明細とお気に入り（豆名）の列は使わない', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    dash('refreshDashboard');
    // 岡本の最新の注文のお気に入りの豆の ID は b01 と b02。豆名の列にある「存在しない豆」は集計に出ない
    const beans = asRecords(readTable(gas, 'beans'));
    expect(beans.map((r) => r['豆名'])).toEqual(['ケニア', 'エチオピア']);
    expect(beans.map((r) => r['ハートの数'])).toEqual(['1', '1']);
  });

  it('週ごとの表は1週1行で、週の初日（月曜）、注文件数、合計金額、合計g。今日を含む週まで', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    dash('refreshDashboard');
    expect(readTable(gas, 'weeks').rows).toEqual([
      ['2026-12-07', '1', '1500', '300'],
      ['2026-12-14', '2', '1500', '300'],
    ]);
  });

  it('人ごとの表は1人1行で、注文回数、最終注文日、合計g、よく買う豆、お気に入り、段階評価の項目ごとの平均。選択式の項目の列はない', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    dash('refreshDashboard');
    const table = readTable(gas, 'people', 2);
    expect(table.headers).toEqual([
      ...DASHBOARD.tables.find((t) => t.key === 'people')!.headers,
      `焙煎度${DASHBOARD.itemHeaderSuffix.scale}`,
      `酸味${DASHBOARD.itemHeaderSuffix.scale}`,
    ]);
    expect(table.rows).toEqual([
      ['岡本', '2', '2026-12-15', '500', 'ケニア\nエチオピア', 'ケニア\nエチオピア', '3.6', '2'],
      ['佐藤', '1', '2026-12-16', '100', 'エチオピア', '', '', ''],
    ]);
  });

  it('返り値は getDashboard と同じ形で、更新した日時、平均の列の項目名の並び、確認待ちの件数を持つ', () => {
    fixedNow();
    dashboardBook(basic());
    const refreshed = dash('refreshDashboard');
    expect(refreshed).toEqual({
      updatedAt: UPDATED_AT,
      byProduct: [
        { productName: 'ケニア', grams: 400, buyers: 1, repeatBuyers: 1, hearts: 1 },
        { productName: 'エチオピア', grams: 200, buyers: 2, repeatBuyers: 0, hearts: 1 },
      ],
      byWeek: [
        { weekStartedOn: '2026-12-07', orderCount: 1, total: 1500, grams: 300 },
        { weekStartedOn: '2026-12-14', orderCount: 2, total: 1500, grams: 300 },
      ],
      byPerson: [
        {
          name: '岡本',
          orderCount: 2,
          lastOrderedOn: '2026-12-15',
          grams: 500,
          topProducts: ['ケニア', 'エチオピア'],
          favorites: ['ケニア', 'エチオピア'],
          scaleAverages: { 焙煎度: 3.6, 酸味: 2 },
        },
        {
          name: '佐藤',
          orderCount: 1,
          lastOrderedOn: '2026-12-16',
          grams: 100,
          topProducts: ['エチオピア'],
          favorites: [],
          scaleAverages: {},
        },
      ],
      scaleItems: ['焙煎度', '酸味'],
      scaleItemDetails: {
        焙煎度: { levels: 7, endLow: '', endHigh: '' },
        酸味: { levels: 7, endLow: '', endHigh: '' },
      },
      pendingMergeCount: 0,
      period: '全期間',
      undatedOrderCount: 0,
      periodSetting: { value: '全期間', revision: 1 },
    });
    expect(dash('getDashboard')).toEqual(refreshed);
  });

  it('最後に更新した日時を、定義のセル（A列）に、オーナーが読みやすい「YYYY/MM/DD HH:mm」（日本時間）で書き、getDashboard は日本時間の IsoDateTime に読み戻す', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T03:34:56Z'));
    const gas = dashboardBook(basic());
    const refreshed = dash('refreshDashboard');
    expect(cellAt(gas, DASHBOARD.updatedAt.valueCell)).toBe('2026/12/20 12:34');
    expect(refreshed.updatedAt).toBe('2026-12-20T12:34:00+09:00');
    expect(dash('getDashboard').updatedAt).toBe('2026-12-20T12:34:00+09:00');
    expect(cellAt(gas, DASHBOARD.updatedAt.labelCell)).toBe(DASHBOARD.updatedAt.label);
  });

  it('今日は日本時間で数える（UTC では日曜でも、日本時間で月曜になったら、今日を含む週は新しい週）', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T16:00:00Z')); // 日本時間 2026-12-21（月）01:00
    const gas = dashboardBook(basic());
    dash('refreshDashboard');
    const weeks = readTable(gas, 'weeks').rows.map((r) => r[0]);
    expect(weeks.at(-1)).toBe('2026-12-21');
  });

  it('項目の値の JSON が壊れた明細があっても止まらず、その明細の項目の値は平均に入れない', () => {
    fixedNow();
    const gas = dashboardBook({
      orders: [order('261215-01', '岡本', '2026-12-15', { 合計g: 300 })],
      lines: [
        line('261215-01', '岡本', '2026-12-15', 'b01', 100, { 項目の値: '{"焙煎度":4}' }),
        line('261215-01', '岡本', '2026-12-15', 'b02', 200, { 項目の値: '{壊れた' }),
      ],
    });
    expect(call('refreshDashboard')).toMatchObject({ ok: true });
    expect(people(gas)[0]).toMatchObject({ 合計g: '300', 焙煎度の平均: '4', 酸味の平均: '' });
  });

  it('お客さんが入力した名前が = で始まっても、ダッシュボードのセルは数式にならず、文字のまま残る', () => {
    fixedNow();
    const evil = '=HYPERLINK("http://example.com","x")';
    const gas = dashboardBook({
      orders: [order('261215-01', evil, '2026-12-15', { 合計g: 100 })],
      lines: [line('261215-01', evil, '2026-12-15', 'b01', 100)],
    });
    dash('refreshDashboard');
    const { first } = tableColumns(2).people;
    expect(gas.tab('ダッシュボード')!.formula(2, first)).toBe('');
    expect(gas.tab('ダッシュボード')!.display(2, first)).toBe(evil);
  });
});

describe('シナリオ: 表は横に並び、名寄せの確認待ちの件数は A列に出る', () => {
  const pendingBook = () =>
    dashboardBook({
      orders: [
        order('261201-01', '岡本太郎', '2026-12-01', { 端末ID: 'dev-1' }),
        order('261202-01', '岡本', '2026-12-02', { 端末ID: 'dev-1' }),
        order('261203-01', '山田', '2026-12-03', { 端末ID: 'dev-2' }),
      ],
      lines: [],
    });

  it('確認待ちの件数（確認が ☐ で候補の理由がある行の数）を、定義のセルに書く。候補の理由がない行は数えない', () => {
    fixedNow();
    const gas = pendingBook();
    const data = dash('refreshDashboard');
    expect(cellAt(gas, DASHBOARD.pendingCount.labelCell)).toBe(DASHBOARD.pendingCount.label);
    expect(cellAt(gas, DASHBOARD.pendingCount.valueCell)).toBe('2');
    expect(data.pendingMergeCount).toBe(2);
    expect(dash('getDashboard').pendingMergeCount).toBe(2);
  });

  it('3つの表は A列の右（C列から）に、豆ごと、週ごと、人ごとの順で横に並ぶ。間の列と、人ごとの表の右は空', () => {
    fixedNow();
    const items = [
      ...['焙煎度', '酸味', '甘み', 'コク', '香り'].map((n, i) => scaleItem(`i0${i}`, n)),
    ];
    const gas = dashboardBook({
      items,
      orders: [order('261201-01', '岡本', '2026-12-01')],
      lines: [line('261201-01', '岡本', '2026-12-01', 'b01', 100, { 項目の値: '{"香り":3}' })],
    });
    dash('refreshDashboard');
    const cols = tableColumns(5);
    const tab = gas.tab('ダッシュボード')!;
    const header = (key: 'beans' | 'weeks' | 'people') =>
      tab
        .displayRow(DASHBOARD.headerRow, cols[key].first + cols[key].width - 1)
        .slice(cols[key].first - 1);
    expect(header('beans')).toEqual(DASHBOARD.tables[0]!.headers);
    expect(header('weeks')).toEqual(DASHBOARD.tables[1]!.headers);
    const peopleHeader = header('people');
    expect(peopleHeader).toHaveLength(DASHBOARD.tables[2]!.headers.length + 5);
    expect(peopleHeader.slice(-5)).toEqual(
      ['焙煎度', '酸味', '甘み', 'コク', '香り'].map(
        (n) => `${n}${DASHBOARD.itemHeaderSuffix.scale}`,
      ),
    );
    // 表の間の列と、人ごとの表の右は、見出しの行に何もない
    const lastColumn = cols.people.first + cols.people.width - 1;
    const row = tab.displayRow(DASHBOARD.headerRow, lastColumn + 3);
    const used = (c: number) => row[c - 1] !== '';
    expect(used(2)).toBe(false); // B列
    expect(used(cols.beans.first - 1)).toBe(false);
    expect(used(cols.beans.first + cols.beans.width)).toBe(false);
    expect(used(cols.weeks.first + cols.weeks.width)).toBe(false);
    for (let c = lastColumn + 1; c <= lastColumn + 3; c++) expect(used(c)).toBe(false);
  });
});

describe('シナリオ: 豆ごとの表は、豆の ID で束ね、豆名は豆タブの今の名前を出す', () => {
  it('注文の後に豆タブの名前が「ケニア AA」に変わっても、豆 b01 は1行で、豆名は「ケニア AA」', () => {
    fixedNow();
    const gas = dashboardBook({
      beans: [bean('b01', 'ケニア AA'), bean('b02', 'エチオピア')],
      orders: [
        order('261201-01', '岡本', '2026-12-01', { 合計g: 100 }),
        order('261210-01', '佐藤', '2026-12-10', { 合計g: 100 }),
      ],
      lines: [
        line('261201-01', '岡本', '2026-12-01', 'b01', 100, { 豆名: 'ケニア' }),
        line('261210-01', '佐藤', '2026-12-10', 'b01', 100, { 豆名: 'ケニア（旧）' }),
      ],
    });
    dash('refreshDashboard');
    const beans = asRecords(readTable(gas, 'beans'));
    expect(beans).toHaveLength(1);
    expect(beans[0]).toMatchObject({ 豆名: 'ケニア AA', 注文g: '200', 注文した人数: '2' });
  });
});

describe('シナリオ: 行が増えても、グラフの範囲は作り直さない', () => {
  it('注文が増えて表の行が増えても、グラフを作り直さず（挿入も削除もせず）、グラフの中身も変わらない', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    const sheet = SpreadsheetApp.getActive()!.getSheetByName('ダッシュボード')!;
    for (const chart of DASHBOARD.charts) {
      sheet.insertChart(
        sheet
          .newChart()
          .setChartType(chart.type === 'bar' ? Charts.ChartType.BAR : Charts.ChartType.COLUMN)
          .addRange(sheet.getRange('N:N'))
          .setPosition(1, 1, 0, 0)
          .setOption('title', chart.title)
          .build(),
      );
    }
    dash('refreshDashboard');
    const before = JSON.stringify(gas.tab('ダッシュボード')!.charts);
    const rowsBefore = readTable(gas, 'people', 2).rows.length;
    append('DB', order('261218-01', '田中', '2026-12-18', { 合計g: 100 }));
    append('注文明細', line('261218-01', '田中', '2026-12-18', 'b01', 100));
    gas.resetRecords();
    dash('refreshDashboard');
    expect(readTable(gas, 'people', 2).rows.length).toBe(rowsBefore + 1);
    expect(JSON.stringify(gas.tab('ダッシュボード')!.charts)).toBe(before);
    expect(gas.sheetWrites).not.toContain('sheet.insertChart');
    expect(gas.sheetWrites).not.toContain('sheet.removeChart');
  });
});

describe('シナリオ: 更新を押すまで、集計の表は変わらない', () => {
  it('新しい注文が入っても、refreshDashboard を送るまで、ダッシュボードのタブも getDashboard の返り値も変わらない', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    const before = dash('refreshDashboard');
    const grid = (g: Gas) => g.tab('ダッシュボード')!.displayRow(2, 40);
    const cellsBefore = grid(gas);
    append('DB', order('261218-01', '田中', '2026-12-18', { 合計g: 100 }));
    append('注文明細', line('261218-01', '田中', '2026-12-18', 'b01', 100));
    expect(dash('getDashboard')).toEqual(before);
    expect(grid(gas)).toEqual(cellsBefore);
    expect(dash('refreshDashboard').byPerson.map((p) => p.name)).toContain('田中');
  });

  it('getDashboard は読むだけ。ロックを取らず、何も書かない', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    dash('refreshDashboard');
    gas.resetRecords();
    dash('getDashboard');
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('まだ更新していないとき、getDashboard は表が空で、更新した日時は null', () => {
    fixedNow();
    dashboardBook(basic());
    expect(dash('getDashboard')).toMatchObject({
      updatedAt: null,
      byProduct: [],
      byWeek: [],
      byPerson: [],
    });
  });
});

describe('シナリオ: もう一度更新すると、前回の内容は消えて作り直される', () => {
  it('注文が増え、別の注文がキャンセルされてから更新し直すと、表は今の注文の内容だけになり、古い行と列は残らない', () => {
    fixedNow();
    const base = basic();
    const gas = dashboardBook({
      orders: [...base.orders, order('261217-01', '山田', '2026-12-17', { 合計g: 100 })],
      lines: [
        ...base.lines,
        // 項目の名前を変える前の注文（今の項目にない「旧い項目」）
        line('261216-01', '佐藤', '2026-12-16', 'b02', 100, { 項目の値: '{"旧い項目":5}' }),
        line('261217-01', '山田', '2026-12-17', 'b01', 100),
      ],
    });
    const first = dash('refreshDashboard');
    expect(first.scaleItems).toEqual(['焙煎度', '酸味', '旧い項目']);
    expect(first.byPerson).toHaveLength(3);
    // 佐藤（DB の4行目）と山田（5行目）の注文をキャンセルし、田中の注文を足す
    setStatus(4, 'キャンセル');
    setStatus(5, 'キャンセル');
    append('DB', order('261218-01', '田中', '2026-12-18', { 合計g: 100 }));
    append('注文明細', line('261218-01', '田中', '2026-12-18', 'b01', 100));
    const second = dash('refreshDashboard');
    expect(second.byPerson.map((p) => p.name).sort()).toEqual(['岡本', '田中'].sort());
    expect(second.scaleItems).toEqual(['焙煎度', '酸味']);
    expect(
      people(gas)
        .map((r) => r['名前'])
        .sort(),
    ).toEqual(['岡本', '田中'].sort());
    // 前回より減った列（旧い項目の平均）と、前回より減った行（3人目）は、見出しもセルも空になる
    const old = tableColumns(3).people;
    const lastOld = old.first + old.width - 1;
    const tab = gas.tab('ダッシュボード')!;
    for (let r = DASHBOARD.headerRow; r <= 4; r++) expect(tab.display(r, lastOld)).toBe('');
    expect(tab.displayRow(4, lastOld).slice(old.first - 1)).toEqual(Array(old.width).fill(''));
    expect(dash('getDashboard')).toEqual(second);
  });
});

describe('シナリオ: キャンセルの注文は集計に入らない', () => {
  it('状態が「キャンセル」の注文は、注文回数にも合計gにも、豆ごとの表と週ごとの表にも、お客さんタブにも入らない', () => {
    fixedNow();
    const gas = dashboardBook({
      orders: [
        order('261215-01', '岡本', '2026-12-15', { 合計: 1000, 合計g: 200 }),
        order('261216-01', '山田', '2026-12-16', { 状態: 'キャンセル', 合計: 9999, 合計g: 900 }),
        order('261217-01', '岡本', '2026-12-17', { 状態: 'キャンセル', 合計: 8888, 合計g: 800 }),
      ],
      lines: [
        line('261215-01', '岡本', '2026-12-15', 'b01', 200),
        line('261216-01', '山田', '2026-12-16', 'b02', 900),
        line('261217-01', '岡本', '2026-12-17', 'b02', 800),
      ],
    });
    const data = dash('refreshDashboard');
    expect(data.byPerson).toHaveLength(1);
    expect(data.byPerson[0]).toMatchObject({ name: '岡本', orderCount: 1, grams: 200 });
    expect(data.byProduct.map((p) => p.productName)).toEqual(['ケニア']);
    expect(readTable(gas, 'weeks').rows).toEqual([['2026-12-14', '1', '1000', '200']]);
    expect(customerCells(gas).map((r) => r['注文の名前'])).toEqual(['岡本']);
  });
});

describe('シナリオ: お客さんタブに、まだ表にない注文の名前が足される', () => {
  it('「岡本」の行があり、注文に「岡本」と「岡本太郎」があると、「岡本太郎」の行が足され、「岡本」は重複しない。注文回数と最初の注文は数え直す', () => {
    fixedNow();
    const gas = dashboardBook({
      customers: [customerRow('岡本', { 注文回数: 99, 最初の注文: at('2026-01-01') })],
      orders: [
        order('261201-01', '岡本', '2026-12-01'),
        order('261203-01', '岡本太郎', '2026-12-03'),
        order('261205-01', '岡本', '2026-12-05'),
      ],
    });
    dash('refreshDashboard');
    const rows = customerCells(gas);
    expect(rows.map((r) => r['注文の名前'])).toEqual(['岡本', '岡本太郎']);
    expect(rows[0]).toMatchObject({ 注文回数: '2', 最初の注文: at('2026-12-01') });
    expect(rows[1]).toMatchObject({ 注文回数: '1', 最初の注文: at('2026-12-03'), 確認: 'FALSE' });
    dash('refreshDashboard');
    expect(customerCells(gas).map((r) => r['注文の名前'])).toEqual(['岡本', '岡本太郎']);
  });

  it('お客さんタブの行は、期間の設定で絞らない（直近4週の設定でも、5週間前の名前の行がある）', () => {
    fixedNow();
    const gas = dashboardBook({
      period: '直近4週',
      orders: [
        order('261115-01', '古い人', '2026-11-15'),
        order('261213-01', '新しい人', '2026-12-13'),
      ],
    });
    dash('refreshDashboard');
    expect(customerCells(gas).map((r) => r['注文の名前'])).toEqual(['古い人', '新しい人']);
  });

  it('名前が = で始まっても、お客さんタブのセルは数式にならず、文字のまま残る', () => {
    fixedNow();
    const evil = '=1+1';
    const gas = dashboardBook({ orders: [order('261201-01', evil, '2026-12-01')] });
    dash('refreshDashboard');
    const tab = gas.tab('お客さん')!;
    expect(tab.formula(2, 1)).toBe('');
    expect(tab.formula(2, 2)).toBe('');
    expect(tab.display(2, 1)).toBe(evil);
    expect(tab.display(2, 2)).toBe(evil);
  });
});

describe('シナリオ: 同じ端末からの別の名前は、候補の理由つきで「集計に使う名前」に入る', () => {
  it('同じ端末ID から「岡本」と「岡本太郎」の注文があり、「岡本」に ☑ が付いているとき、「岡本太郎」の集計に使う名前は「岡本」、理由は「同じ端末から「岡本」の注文あり」、確認は ☐ のまま', () => {
    fixedNow();
    const gas = dashboardBook({
      customers: [customerRow('岡本', { 確認: true })],
      orders: [
        order('261201-01', '岡本', '2026-12-01', { 端末ID: 'dev-1' }),
        order('261203-01', '岡本太郎', '2026-12-03', { 端末ID: 'dev-1' }),
      ],
    });
    dash('refreshDashboard');
    const rows = customerCells(gas);
    expect(rows.find((r) => r['注文の名前'] === '岡本太郎')).toMatchObject({
      集計に使う名前: '岡本',
      候補の理由: '同じ端末から「岡本」の注文あり',
      確認: 'FALSE',
    });
    expect(rows.find((r) => r['注文の名前'] === '岡本')).toMatchObject({
      集計に使う名前: '岡本',
      確認: 'TRUE',
    });
  });
});

describe('シナリオ: 候補が2つ以上あるときは、集計に使う名前を変えず、理由に候補をすべて書く', () => {
  it('「岡本」に対し、注文に「岡本太郎」と「岡本花子」もあるとき、「岡本」の集計に使う名前は変わらず、理由に2つとも書かれる', () => {
    fixedNow();
    const gas = dashboardBook({
      customers: [customerRow('岡本')],
      orders: [
        order('261201-01', '岡本', '2026-12-01'),
        order('261203-01', '岡本太郎', '2026-12-03'),
        order('261205-01', '岡本花子', '2026-12-05'),
      ],
    });
    dash('refreshDashboard');
    const row = customerCells(gas).find((r) => r['注文の名前'] === '岡本')!;
    expect(row['集計に使う名前']).toBe('岡本');
    expect(row['候補の理由']).toContain('「岡本太郎」');
    expect(row['候補の理由']).toContain('「岡本花子」');
  });
});

describe('シナリオ: 確認に ☑ が付いた行だけが、集計に使う名前で束ねられる', () => {
  it('☑ の「岡本太郎」（集計に使う名前は「岡本」）は人ごとの表で「岡本」の行にまとまり、☐ の「おかもと」は別の1人として載る', () => {
    fixedNow();
    const gas = dashboardBook({
      customers: [
        customerRow('岡本', { 確認: true }),
        customerRow('岡本太郎', { 集計に使う名前: '岡本', 確認: true }),
        customerRow('おかもと', { 集計に使う名前: 'おかもと', 確認: false }),
      ],
      orders: [
        order('261201-01', '岡本', '2026-12-01', { 合計g: 100 }),
        order('261203-01', '岡本太郎', '2026-12-03', { 合計g: 200 }),
        order('261205-01', 'おかもと', '2026-12-05', { 合計g: 300 }),
      ],
      lines: [
        line('261201-01', '岡本', '2026-12-01', 'b01', 100),
        line('261203-01', '岡本太郎', '2026-12-03', 'b01', 200),
        line('261205-01', 'おかもと', '2026-12-05', 'b02', 300),
      ],
    });
    dash('refreshDashboard');
    const byName = Object.fromEntries(people(gas).map((r) => [r['名前'], r]));
    expect(Object.keys(byName).sort()).toEqual(['おかもと', '岡本'].sort());
    expect(byName['岡本']).toMatchObject({ 注文回数: '2', 合計g: '300' });
    expect(byName['おかもと']).toMatchObject({ 注文回数: '1', 合計g: '300' });
  });

  it('集計に使う名前が空欄の ☑ の行は、注文の名前のまま1人として扱う', () => {
    fixedNow();
    const gas = dashboardBook({
      customers: [customerRow('岡本', { 集計に使う名前: '', 確認: true })],
      orders: [order('261201-01', '岡本', '2026-12-01', { 合計g: 100 })],
      lines: [line('261201-01', '岡本', '2026-12-01', 'b01', 100)],
    });
    dash('refreshDashboard');
    expect(people(gas).map((r) => r['名前'])).toEqual(['岡本']);
  });
});

describe('シナリオ: 集計の期間は設定タブで選べる', () => {
  const periodBook = (period: string) =>
    dashboardBook({
      period,
      orders: [
        order('261115-01', '古い人', '2026-11-15', { 合計: 700, 合計g: 100 }),
        order('261213-01', '新しい人', '2026-12-13', { 合計: 900, 合計g: 200 }),
      ],
      lines: [
        line('261115-01', '古い人', '2026-11-15', 'b01', 100),
        line('261213-01', '新しい人', '2026-12-13', 'b02', 200),
      ],
    });

  it('「直近4週」では、5週間前の注文は集計に入らず、1週間前の注文だけが入る。週ごとの表は期間の始まりの週（今週と前の3週）から4行', () => {
    fixedNow();
    const gas = periodBook('直近4週');
    const data = dash('refreshDashboard');
    expect(data.byPerson.map((p) => p.name)).toEqual(['新しい人']);
    expect(data.byProduct.map((p) => p.productName)).toEqual(['エチオピア']);
    expect(readTable(gas, 'weeks').rows).toEqual([
      ['2026-11-23', '0', '0', '0'],
      ['2026-11-30', '0', '0', '0'],
      ['2026-12-07', '1', '900', '200'],
      ['2026-12-14', '0', '0', '0'],
    ]);
  });

  it('期間の最初の日（今日を含む週の月曜から3週前の月曜）の注文は入り、その前日の注文は入らない', () => {
    fixedNow();
    dashboardBook({
      period: '直近4週',
      orders: [
        order('261122-01', '前日の人', '2026-11-22', { 合計g: 100 }),
        order('261123-01', '初日の人', '2026-11-23', { 合計g: 100 }),
      ],
    });
    expect(dash('refreshDashboard').byPerson.map((p) => p.name)).toEqual(['初日の人']);
  });

  it('設定タブの「集計の期間」が空欄や知らない値のときは、全期間として集計する', () => {
    fixedNow();
    dashboardBook({
      period: '',
      orders: [order('250106-01', '古い人', '2025-01-06', { 合計g: 100 })],
    });
    expect(dash('refreshDashboard').byPerson.map((p) => p.name)).toEqual(['古い人']);
  });
});

describe('シナリオ: 期間が「全期間」なら古い注文も入る', () => {
  it('設定タブの「集計の期間」が「全期間」のとき、すべての期間の注文が集計に入る。週ごとの表は最初の注文の週から', () => {
    fixedNow();
    const gas = dashboardBook({
      period: '全期間',
      orders: [
        order('250106-01', '古い人', '2025-01-06', { 合計: 700, 合計g: 100 }),
        order('261213-01', '新しい人', '2026-12-13', { 合計: 900, 合計g: 200 }),
      ],
      lines: [
        line('250106-01', '古い人', '2025-01-06', 'b01', 100),
        line('261213-01', '新しい人', '2026-12-13', 'b02', 200),
      ],
    });
    const data = dash('refreshDashboard');
    expect(data.byPerson.map((p) => p.name).sort()).toEqual(['古い人', '新しい人'].sort());
    expect(data.byProduct).toHaveLength(2);
    expect(readTable(gas, 'weeks').rows[0]).toEqual(['2025-01-06', '1', '700', '100']);
  });
});

describe('シナリオ: 注文が0件のときも集計が止まらない', () => {
  it('DB タブに注文が1件もないとき、豆ごと、週ごと、人ごとの表は見出しだけになり、件数は 0、平均の列は今の項目の分だけ', () => {
    fixedNow();
    const gas = dashboardBook();
    const data = dash('refreshDashboard');
    expect(data).toEqual({
      updatedAt: UPDATED_AT,
      byProduct: [],
      byWeek: [],
      byPerson: [],
      scaleItems: ['焙煎度', '酸味'],
      scaleItemDetails: {
        焙煎度: { levels: 7, endLow: '', endHigh: '' },
        酸味: { levels: 7, endLow: '', endHigh: '' },
      },
      pendingMergeCount: 0,
      period: '全期間',
      undatedOrderCount: 0,
      periodSetting: { value: '全期間', revision: 1 },
    });
    expect(readTable(gas, 'beans').rows).toEqual([]);
    expect(readTable(gas, 'weeks').rows).toEqual([]);
    const people = readTable(gas, 'people', 2);
    expect(people.rows).toEqual([]);
    expect(people.headers).toHaveLength(DASHBOARD.tables[2]!.headers.length + 2);
    expect(cellAt(gas, DASHBOARD.pendingCount.valueCell)).toBe('0');
  });

  it('期間の設定で注文がすべて外れるときも、表は見出しだけになる', () => {
    fixedNow();
    dashboardBook({
      period: '直近4週',
      orders: [order('250106-01', '古い人', '2025-01-06', { 合計g: 100 })],
    });
    const data = dash('refreshDashboard');
    expect([data.byProduct, data.byWeek, data.byPerson]).toEqual([[], [], []]);
  });
});

describe('更新の書き込みは、ロックの中で行い、取れなければ BUSY', () => {
  it('refreshDashboard は、ロックを取り、書いた後に flush してから外す', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    dash('refreshDashboard');
    expect(gas.lockCalls).toEqual(['tryLock:10000', 'releaseLock']);
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const flushAt = ev.indexOf('flush');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const writes = ev
      .map((e, i) => (/^sheet:(ダッシュボード|お客さん):(set|clear)/.test(e) ? i : -1))
      .filter((i) => i >= 0);
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
  });

  it('ロックが取れなければ、何も書かずに BUSY（表もお客さんタブも変わらない）', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    gas.config.lockAcquired = false;
    expect(call('refreshDashboard')).toMatchObject({ ok: false, code: 'BUSY' });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('ロックを取る前に何も書かない（読むだけの getDashboard は BUSY にならない）', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    dash('refreshDashboard');
    gas.config.lockAcquired = false;
    expect(call('getDashboard')).toMatchObject({ ok: true });
  });

  it('更新はオーナーの入力を書き換えない（豆、項目、設定、DB、注文明細のタブに書かない）', () => {
    fixedNow();
    const gas = dashboardBook(basic());
    const before = ['豆', '項目', '設定', 'DB', '注文明細'].map((t) =>
      gas.tab(t)!.displayRow(2, headersOf(t).length),
    );
    dash('refreshDashboard');
    const after = ['豆', '項目', '設定', 'DB', '注文明細'].map((t) =>
      gas.tab(t)!.displayRow(2, headersOf(t).length),
    );
    expect(after).toEqual(before);
    expect(gas.sheetWrites.some((w) => /^insertSheet|^deleteSheet/.test(w))).toBe(false);
  });
});

describe('豆タブの豆名が空の行', () => {
  it('名前が空の豆の行があっても、明細の豆名を使い、豆ごとの表のすべての行を getDashboard が返す', () => {
    fixedNow();
    dashboardBook({
      beans: [bean('b01', ''), bean('b02', 'エチオピア'), bean('b03', 'ブラジル')],
      orders: [order('261215-01', '岡本', '2026-12-15', { 合計g: 600 })],
      lines: [
        line('261215-01', '岡本', '2026-12-15', 'b01', 300, { 豆名: '注文時の名前A' }),
        line('261215-01', '岡本', '2026-12-15', 'b02', 200),
        line('261215-01', '岡本', '2026-12-15', 'b03', 100),
      ],
    });
    const refreshed = dash('refreshDashboard');
    expect(refreshed.byProduct.map((p) => p.productName)).toEqual([
      '注文時の名前A',
      'エチオピア',
      'ブラジル',
    ]);
    expect(dash('getDashboard').byProduct).toEqual(refreshed.byProduct);
  });
});

describe('表が今のシートの大きさを超えるとき', () => {
  const manyScaleItems = (n: number) =>
    Array.from({ length: n }, (_, i) => scaleItem(`i0${i}`, `項目${i + 1}`));

  it('人ごとの表が26列を超える（段階評価の項目が8つ）とき、列を足して、すべての列を書く。getDashboard も読み戻す', () => {
    fixedNow();
    const names = manyScaleItems(8).map((i) => String(i['項目名']));
    const gas = dashboardBook({
      items: manyScaleItems(8),
      orders: [order('261215-01', '岡本', '2026-12-15', { 合計g: 100 })],
      lines: [
        line('261215-01', '岡本', '2026-12-15', 'b01', 100, {
          項目の値: JSON.stringify(Object.fromEntries(names.map((n, i) => [n, i + 1]))),
        }),
      ],
    });
    gas.resetRecords();
    const data = dash('refreshDashboard');
    const cols = tableColumns(8).people;
    expect(cols.first + cols.width - 1).toBeGreaterThan(26);
    expect(gas.sheetWrites).toContain('sheet.insertColumnsAfter');
    const table = readTable(gas, 'people', 8);
    expect(table.headers.slice(-8)).toEqual(
      names.map((n) => `${n}${DASHBOARD.itemHeaderSuffix.scale}`),
    );
    expect(table.rows[0]!.slice(-8)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(data.scaleItems).toEqual(names);
    expect(dash('getDashboard')).toEqual(data);
  });

  it('ダッシュボードタブの行数が表の行より少ないとき、行を足して、すべての行を書く', () => {
    fixedNow();
    const people = Array.from({ length: 10 }, (_, i) => `客${i + 1}`);
    const gas = dashboardBook({
      orders: people.map((name, i) =>
        order(`2612${10 + i}-01`, name, '2026-12-15', { 合計g: 100 + i }),
      ),
    });
    SpreadsheetApp.getActive()!.getSheetByName('ダッシュボード')!.deleteRows(6, 995);
    gas.resetRecords();
    const data = dash('refreshDashboard');
    expect(data.byPerson).toHaveLength(10);
    expect(gas.sheetWrites).toContain('sheet.insertRowsAfter');
    expect(readTable(gas, 'people', 2).rows).toHaveLength(10);
    expect(dash('getDashboard').byPerson).toHaveLength(10);
  });

  it('お客さんタブの行数が、足す名前の行より少ないとき、行を足して、すべての名前を書く', () => {
    fixedNow();
    const people = Array.from({ length: 10 }, (_, i) => `客${i + 1}`);
    const gas = dashboardBook({
      orders: people.map((name, i) => order(`2612${10 + i}-01`, name, '2026-12-15')),
    });
    SpreadsheetApp.getActive()!.getSheetByName('お客さん')!.deleteRows(3, 997);
    gas.resetRecords();
    dash('refreshDashboard');
    expect(gas.sheetWrites).toContain('sheet.insertRowsAfter');
    expect(customerCells(gas).map((r) => r['注文の名前'])).toEqual(people);
  });
});

describe('お客さんタブへの書き込みは、☑ の行の入力を書き換えない', () => {
  it('☑ の行の「確認」「集計に使う名前」「候補の理由」のセルには書かない（オーナーが直した値が残る）。数え直す「最初の注文」と「注文回数」は書く', () => {
    fixedNow();
    const gas = dashboardBook({
      customers: [
        customerRow('岡本', {
          集計に使う名前: '手で直した名前',
          確認: true,
          候補の理由: '手で書いた理由',
          注文回数: 99,
        }),
        customerRow('佐藤'),
      ],
      orders: [
        order('261201-01', '岡本', '2026-12-01', { 端末ID: 'dev-1' }),
        order('261202-01', '佐藤', '2026-12-02', { 端末ID: 'dev-1' }),
        order('261203-01', '田中', '2026-12-03'),
      ],
    });
    gas.resetRecords();
    dash('refreshDashboard');
    const headers = headersOf('お客さん');
    const col = (h: string) => headers.indexOf(h) + 1;
    const wrote = (row: number, c: number) =>
      gas.writtenValues.some(
        (w) =>
          w.tab === 'お客さん' &&
          w.row <= row &&
          row < w.row + w.values.length &&
          w.col <= c &&
          c < w.col + (w.values[0]?.length ?? 0),
      );
    expect(customerCells(gas)[0]).toMatchObject({
      集計に使う名前: '手で直した名前',
      確認: 'TRUE',
      候補の理由: '手で書いた理由',
      注文回数: '1',
    });
    for (const h of ['集計に使う名前', '確認', '候補の理由'])
      expect(wrote(2, col(h)), h).toBe(false);
    expect(wrote(2, col('注文回数'))).toBe(true);
    // ☑ のない行（佐藤、足した田中）は、候補の更新を書く。確認は足した行にだけ書く
    expect(wrote(3, col('候補の理由'))).toBe(true);
    expect(wrote(3, col('確認'))).toBe(false);
    expect(wrote(4, col('確認'))).toBe(true);
    expect(customerCells(gas)[1]!['候補の理由']).toContain('同じ端末から「岡本」の注文あり');
  });
});

describe('お客さんタブの途中に空の行があるとき', () => {
  it('各行の値は、自分の行に書かれ、空の行には書かれない（足す名前は最後の行の下に足す）', () => {
    fixedNow();
    const gas = dashboardBook({
      customers: [customerRow('岡本'), {}, customerRow('佐藤')],
      orders: [
        order('261201-01', '岡本', '2026-12-01'),
        order('261202-01', '佐藤', '2026-12-02'),
        order('261202-02', '佐藤', '2026-12-02'),
        order('261203-01', '田中', '2026-12-03'),
      ],
    });
    dash('refreshDashboard');
    const tab = gas.tab('お客さん')!;
    const headers = headersOf('お客さん');
    const col = (h: string) => headers.indexOf(h) + 1;
    expect([2, 3, 4, 5].map((r) => tab.display(r, col('注文の名前')))).toEqual([
      '岡本',
      '',
      '佐藤',
      '田中',
    ]);
    expect([2, 3, 4, 5].map((r) => tab.display(r, col('注文回数')))).toEqual(['1', '', '2', '1']);
    expect(tab.display(3, col('集計に使う名前'))).toBe('');
  });
});

// #259
describe('シナリオ: 削除した豆を、ダッシュボードで最新の明細の名前で出す', () => {
  const NAME = 'シナリオ: 削除した豆を、ダッシュボードで最新の明細の名前で出す';
  const DELETED = 'b09';
  const book = (extra: Parameters<typeof dashboardBook>[0] = {}) =>
    dashboardBook({
      orders: [
        order('261207-01', '岡本', '2026-12-07', { 合計g: 200 }),
        order('261215-01', '岡本', '2026-12-15', {
          合計g: 300,
          'お気に入りの豆の ID': `${DELETED}\nb01`,
        }),
      ],
      lines: [
        line('261207-01', '岡本', '2026-12-07', DELETED, 200, { 豆名: '前の名前' }),
        line('261215-01', '岡本', '2026-12-15', DELETED, 100, { 豆名: 'ルワンダ' }),
        line('261215-01', '岡本', '2026-12-15', 'b01', 200),
      ],
      ...extra,
    });

  it(`${NAME}（豆ごとの表の量とハートの数、人ごとの表のよく買う豆とお気に入りに、最新の明細の豆名で出る）`, () => {
    fixedNow();
    book();
    const data = dash('refreshDashboard');
    expect(data.byProduct).toContainEqual({
      productName: 'ルワンダ',
      grams: 300,
      buyers: 1,
      repeatBuyers: 1,
      hearts: 1,
    });
    expect(data.byPerson[0]).toMatchObject({
      topProducts: ['ルワンダ', 'ケニア'],
      favorites: ['ルワンダ', 'ケニア'],
    });
    expect(JSON.stringify(data)).not.toContain('前の名前');
  });

  it(`${NAME}（お気に入りだけが期間の中にあり、明細が期間の外にあるときも、豆の ID でなく最新の明細の豆名で出る）`, () => {
    fixedNow();
    book({
      period: '直近4週',
      orders: [
        order('261001-01', '岡本', '2026-10-01', { 合計g: 200 }),
        order('261215-01', '岡本', '2026-12-15', {
          合計g: 200,
          'お気に入りの豆の ID': DELETED,
        }),
      ],
      lines: [
        line('261001-01', '岡本', '2026-10-01', DELETED, 200, { 豆名: 'ルワンダ' }),
        line('261215-01', '岡本', '2026-12-15', 'b01', 200),
      ],
    });
    const data = dash('refreshDashboard');
    expect(data.byProduct).toContainEqual({
      productName: 'ルワンダ',
      grams: 0,
      buyers: 0,
      repeatBuyers: 0,
      hearts: 1,
    });
    expect(data.byPerson[0]!.favorites).toEqual(['ルワンダ']);
  });
});
