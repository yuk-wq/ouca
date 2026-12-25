// #175。個人情報のマーク（schema.ts の列、設定の行、ダッシュボードの表の見出し）と、調査用の書き出しのマスク。テストダブルの上で動かす。ダミーデータだけを使う。
// マスクを確認する列は、定義のマークから集める（テストに列の一覧を持たない）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { V } from '../../../test/fakes/loader-helpers';
import type { Gas } from '../../../test/fakes/gas';
import {
  dashboardBook,
  headersOf,
  order,
  tableColumns,
} from '../../../test/helpers/dashboard-book';
import { personalMarkProblems } from '../../../test/helpers/schema-helpers';
import { ctxOf } from '../../../test/helpers/sheet-book';
import * as mod from '../module';
import {
  CODE_TAB,
  DASHBOARD,
  DASHBOARD_TAB,
  MENU_TABS,
  ORDERS_TAB,
  PUBLISHED_DATA_TAB,
  SETTING_ROWS,
  TABS,
  type ColumnDef,
  type PersonalMark,
  type TabDef,
  type TabName,
} from '../sheets/schema';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const MASKED = '（伏せた）';
/** dashboardBook の段階評価の項目の数（ダッシュボードの人ごとの表の増える列） */
const SCALES = 2;

const sheetFor = (gas: Gas, tab: string): GoogleAppsScript.Spreadsheet.Sheet => {
  if (!gas.tab(tab)) gas.addTab(tab, [headersOf(tab)]);
  return SpreadsheetApp.getActive()!.getSheetByName(tab)!;
};

const exportCopy = (gas: Gas) => {
  gas.resetRecords();
  mod.menu(ctxOf(V), 'export');
  expect(gas.alerts).toEqual([]);
  expect(gas.created()).toHaveLength(1);
  return gas.created()[0]!;
};

type Book = Pick<Gas, 'tab' | 'tabNames'>;
const allCells = (book: Book): string =>
  book
    .tabNames()
    .flatMap((name) => {
      const t = book.tab(name)!;
      return Array.from({ length: t.lastRow() }, (_, i) => t.displayRow(i + 1, 60)).flat();
    })
    .join('\n');

type Marked = Exclude<PersonalMark, 'none'>;
const isMarked = (mark: PersonalMark | undefined): mark is Marked =>
  mark !== undefined && mark !== 'none';
/** マークごとの、目印を含むセルの値。マークを足したら、ここに値の形を足す */
const VALUE_FOR: Record<Marked, (mark: string) => string> = {
  name: (m) => m,
  nameInText: (m) => `「${m}」と名前の始まりが同じ`,
  deviceId: (m) => m,
  freeText: (m) => m,
  settingValue: (m) => m,
};

/** 定義のマークのある列、設定の行、ダッシュボードの見出し、公開中のサーバー用の設定のすべてに、違う目印を置く */
function markedBook(): { gas: Gas; secrets: string[] } {
  const secrets: string[] = [];
  const secret = (where: string): string => {
    const text = `@@${where}@@`;
    secrets.push(text);
    return text;
  };

  const cols = tableColumns(SCALES);
  const grid = Array.from({ length: 2 }, () =>
    Array<unknown>(cols.people.first + cols.people.width - 1).fill(''),
  );
  for (const table of DASHBOARD.tables) {
    table.headers.forEach((header, i) => {
      const c = cols[table.key].first - 1 + i;
      grid[0]![c] = header;
      const mark = table.personal[header];
      if (isMarked(mark)) grid[1]![c] = VALUE_FOR[mark](secret(`ダッシュボード/${header}`));
    });
  }

  const personalSettings = SETTING_ROWS.filter((s) => s.personal);
  const gas = dashboardBook({
    settings: personalSettings.map((s) => [s.name, secret(`設定/${s.name}`)]),
    dashboard: grid,
  });
  for (const tab of TABS.filter((t) => t.personal)) {
    tab.columns.forEach((column, i) => {
      const mark = column.personal;
      // 設定の値は行ごとに決まるので、上の設定の行に置いた
      if (!isMarked(mark) || mark === 'settingValue') return;
      const value = VALUE_FOR[mark](secret(`${tab.name}/${column.header}`));
      sheetFor(gas, tab.name)
        .getRange(2, i + 1)
        .setValue(value);
    });
  }
  const serverSettings = Object.fromEntries(
    personalSettings.map((s) => [s.field, secret(`公開データ/${s.field}`)]),
  );
  gas.addTab(PUBLISHED_DATA_TAB, [['{}', 'v1', '', JSON.stringify(serverSettings)]]);
  return { gas, secrets };
}

describe('シナリオ: 印のある列は、書き出したコピーですべてマスクされる', () => {
  it('定義のマークがある列、設定の行、ダッシュボードの表、公開データの設定に置いた値が、コピーのどのセルにも書き込みの記録にもない', () => {
    const { gas, secrets } = markedBook();
    expect(secrets.length).toBeGreaterThan(0);
    const source = allCells(gas);
    for (const s of secrets) expect(source, s).toContain(s);

    const copy = exportCopy(gas);

    // 行ごと落として目印がないのではないことを確かめる
    const personalTables = TABS.filter((t) => t.personal && t.columns.length > 0);
    expect(personalTables.length).toBeGreaterThan(0);
    for (const t of personalTables)
      expect(copy.tab(t.name)!.lastRow(), t.name).toBeGreaterThanOrEqual(2);
    expect(copy.tab(DASHBOARD_TAB)!.lastRow()).toBe(2);
    expect(copy.tab(PUBLISHED_DATA_TAB)!.lastRow()).toBe(1);

    const cells = allCells(copy);
    const written = JSON.stringify(copy.writtenValues);
    for (const s of secrets) {
      expect(cells, s).not.toContain(s);
      expect(written, s).not.toContain(s);
    }
  });

  it('設定名の前後に空白がある通知先メールと、定義にない設定名の行の値は、空でなければ「（伏せた）」にする。定義にある個人情報でない設定は元のまま', () => {
    const mail = SETTING_ROWS.find((s) => s.field === 'notifyEmail')!.name;
    const gas = dashboardBook({
      settings: [
        [` ${mail}　`, 'owner-secret@example.com'],
        ['昔の設定', 'old-secret@example.com'],
        ['名前を変えた設定', ''],
        [' お知らせ ', '臨時休業です'],
      ],
    });
    const copy = exportCopy(gas);
    const tab = copy.tab(MENU_TABS.settings)!;
    const valueColumn = headersOf(MENU_TABS.settings).indexOf('値') + 1;
    expect(tab.displayColumn(valueColumn, 6)).toEqual([
      '値',
      '全期間',
      MASKED,
      MASKED,
      '',
      '臨時休業です',
    ]);
    expect(JSON.stringify(copy.writtenValues)).not.toContain('secret@example.com');
  });

  it('公開中のサーバー用の設定の個人情報は、文字でない値でもマスクする', () => {
    const { field } = SETTING_ROWS.find((s) => s.personal)!;
    const gas = dashboardBook();
    gas.addTab(PUBLISHED_DATA_TAB, [['{}', 'v1', '', JSON.stringify({ [field]: 9012345678 })]]);
    const copy = exportCopy(gas);
    expect(JSON.parse(copy.tab(PUBLISHED_DATA_TAB)!.display(1, 4))).toEqual({ [field]: MASKED });
  });

  it('ダッシュボードの人ごとの表にだけある名前も、ほかのタブの名前に続く番号の別名にする', () => {
    const { first } = tableColumns(SCALES).people;
    const row = (value: string) => [...Array<string>(first - 1).fill(''), value];
    const copy = exportCopy(
      dashboardBook({
        orders: [order('261201-01', '岡本', '2026-12-01')],
        dashboard: [row('名前'), row('佐藤'), row('岡本')],
      }),
    );
    expect(copy.tab(DASHBOARD_TAB)!.displayColumn(first, 3)).toEqual([
      '名前',
      'お客さん2',
      'お客さん1',
    ]);
  });
});

describe('シナリオ: マークを付けずに個人情報列を足すと、チェックが検出する', () => {
  const plain = (header: string, personal?: PersonalMark): ColumnDef => ({
    header,
    field: 'added',
    valueType: 'text',
    validation: { type: 'none' },
    required: false,
    managed: false,
    ...(personal === undefined ? {} : { personal }),
  });
  const withColumn = (name: TabName, column: ColumnDef): TabDef[] =>
    TABS.map((t) => (t.name === name ? { ...t, columns: [...t.columns, column] } : t));

  it('今の定義は、個人情報を持つタブの列と、ダッシュボードの表の見出しのすべてにマークがある', () => {
    expect(TABS.filter((t) => t.personal).length).toBeGreaterThan(0);
    expect(personalMarkProblems(TABS, DASHBOARD.tables)).toEqual([]);
  });

  it('個人情報を持つタブに、マークのない列を足すと、未設定の列として検出する', () => {
    expect(
      personalMarkProblems(withColumn(ORDERS_TAB, plain('電話番号')), DASHBOARD.tables),
    ).toEqual([`${ORDERS_TAB}の「電話番号」: マークが未設定`]);
  });

  it('ダッシュボードの表に、マークのない見出しを足すと、検出する', () => {
    const tables = DASHBOARD.tables.map((t) =>
      t.key === 'people' ? { ...t, headers: [...t.headers, '電話番号'] } : t,
    );
    expect(personalMarkProblems(TABS, tables)).toEqual([
      'ダッシュボードの people の表の「電話番号」: マークが未設定',
    ]);
  });

  it('個人情報を持たないタブの列に、個人情報のマークがあると、検出する', () => {
    const tabs = withColumn(MENU_TABS.categories, plain('担当者', 'name'));
    expect(personalMarkProblems(tabs, DASHBOARD.tables)).toEqual([
      `${MENU_TABS.categories}の「担当者」: 個人情報を持たないタブにマークがある`,
    ]);
  });

  it('マークのない列を足したまま書き出しても、その列の値は空でなければ「（伏せた）」になる', () => {
    const columns = TABS.find((t) => t.name === ORDERS_TAB)!.columns;
    columns.push(plain('電話番号'));
    try {
      const gas = dashboardBook({
        orders: [
          order('261201-01', '岡本', '2026-12-01', { 電話番号: '090-0000-0000' }),
          order('261202-01', '佐藤', '2026-12-02'),
        ],
      });
      const copy = exportCopy(gas);
      const column = headersOf(ORDERS_TAB).indexOf('電話番号') + 1;
      expect(copy.tab(ORDERS_TAB)!.displayColumn(column, 3)).toEqual(['電話番号', MASKED, '']);
      expect(JSON.stringify(copy.writtenValues)).not.toContain('090-0000-0000');
    } finally {
      columns.pop();
    }
  });

  it('マークのない列の見出しが元のタブにないと、スプレッドシートを作らず、その見出しを知らせる', () => {
    const gas = dashboardBook();
    const columns = TABS.find((t) => t.name === ORDERS_TAB)!.columns;
    columns.push(plain('電話番号'));
    try {
      mod.menu(ctxOf(V), 'export');
      expect(gas.created()).toEqual([]);
      expect(gas.alerts).toHaveLength(1);
      expect(JSON.stringify(gas.alerts)).toContain('電話番号');
    } finally {
      columns.pop();
    }
  });

  it('ダッシュボードの表の見出しのマークがないまま書き出しても、その列の値は「（伏せた）」になる', () => {
    const marks = DASHBOARD.tables.find((t) => t.key === 'beans')!.personal as Record<
      string,
      PersonalMark
    >;
    const saved = marks['豆名']!;
    delete marks['豆名'];
    try {
      const { first } = tableColumns(SCALES).beans;
      const row = (value: string) => [...Array<string>(first - 1).fill(''), value];
      const copy = exportCopy(dashboardBook({ dashboard: [row('豆名'), row('ケニア')] }));
      expect(copy.tab(DASHBOARD_TAB)!.display(2, first)).toBe(MASKED);
    } finally {
      marks['豆名'] = saved;
    }
  });
});

describe('シナリオ: マスクしない文字の列は、コピーで数式にならない', () => {
  const FORMULA = '=1+1';

  it('書き出しに入るすべてのタブの、マスクしない text と json の列（ダッシュボードの表の列を含む）の「=1+1」が、コピーでも文字のまま残る', () => {
    const publicSettings = SETTING_ROWS.filter((s) => !s.personal);
    const gas = dashboardBook({ settings: publicSettings.map((s) => [s.name, '']) });
    const placed: { tab: string; row: number; col: number }[] = [];
    const put = (tab: string, row: number, col: number): void => {
      sheetFor(gas, tab).getRange(row, col).setValue(`'${FORMULA}`);
      placed.push({ tab, row, col });
    };

    for (const tab of TABS.filter((t) => t.name !== CODE_TAB)) {
      tab.columns.forEach((column, i) => {
        if (column.valueType !== 'text' && column.valueType !== 'json') return;
        if (tab.personal && column.personal !== 'none') return;
        put(tab.name, 2, i + 1);
      });
    }
    // 設定の値は、個人情報でない設定の行に置く（2行目は集計の期間の行、3行目からが publicSettings）
    const valueColumn = headersOf(MENU_TABS.settings).indexOf('値') + 1;
    publicSettings.forEach((_, i) => put(MENU_TABS.settings, 3 + i, valueColumn));
    const cols = tableColumns(SCALES);
    for (const table of DASHBOARD.tables) {
      table.headers.forEach((header, i) => {
        if (table.personal[header] === 'none') put(DASHBOARD_TAB, 2, cols[table.key].first + i);
      });
    }

    // 値だけを書くタブと、copyTo で写すタブの両方に置いた
    const personalTabs = new Set<string>(TABS.filter((t) => t.personal).map((t) => t.name));
    expect(placed.some((p) => personalTabs.has(p.tab))).toBe(true);
    expect(placed.some((p) => !personalTabs.has(p.tab))).toBe(true);
    expect(placed.some((p) => p.tab === DASHBOARD_TAB)).toBe(true);

    const copy = exportCopy(gas);
    for (const { tab, row, col } of placed) {
      const where = `${tab} ${row}行目 ${col}列目`;
      expect(copy.tab(tab)!.formula(row, col), where).toBe('');
      expect(copy.tab(tab)!.display(row, col), where).toBe(FORMULA);
    }
  });
});
