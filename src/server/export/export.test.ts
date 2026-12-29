// T4-6（#31）。調査用の書き出し（メニュー OUCA の menu(ctx, 'export')）。テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブル（test/fakes/book.ts、gas.ts）の SpreadsheetApp.create、Sheet.copyTo、Sheet.setName、getUrl の、本物と同じにした点と違い得る点は、book.ts と gas.ts の先頭に書いた
// （資料 spreadsheetapp-create、資料 sheet-copyto。コピーが写す範囲、「Copy of 」の名前、最初のタブの名前は未確認。U-4（#73）で確かめる）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_FAILURES, adminJson, parse, V } from '../../../test/fakes/loader-helpers';
import type { Gas } from '../../../test/fakes/gas';
import {
  at,
  customerRow,
  dashboardBook,
  headersOf,
  line,
  rowOf,
  order,
  tableColumns,
} from '../../../test/helpers/dashboard-book';
import { setUpWithRealModule } from '../../../test/helpers/real-module';
import { ctxOf } from '../../../test/helpers/sheet-book';
import * as loader from '../../loader/main';
import { LOADER_TEXTS } from '../../loader/texts';
import { inputText } from '../sheets/io';
import { DASHBOARD, TABS } from '../sheets/schema';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** 2026-12-20（日曜）12:00 日本時間 */
const fixedNow = (): void => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-20T03:00:00Z'));
};

const SECRET_MAIL = 'owner-secret@example.com';
const PERSONAL = [
  '岡本',
  '佐藤',
  '午前着希望',
  '玄関に置いてください',
  'dev-AAA',
  'dev-BBB',
  SECRET_MAIL,
];
const CODE_TEXT = 'SECRET-BUNDLE-CODE';

/** 人ごとの表と豆ごとの表を置いたダッシュボードタブの中身（定義の並びから作る） */
function dashboardRows(): unknown[][] {
  const cols = tableColumns(2);
  const width = cols.people.first + cols.people.width - 1;
  const grid = Array.from({ length: 3 }, () => Array<unknown>(width).fill(''));
  const put = (r: number, first: number, values: unknown[]) =>
    values.forEach((v, i) => (grid[r]![first - 1 + i] = v));
  grid[0]![0] = DASHBOARD.pendingCount.label;
  grid[1]![0] = 2;
  put(0, cols.beans.first, DASHBOARD.tables[0]!.headers);
  put(1, cols.beans.first, ['ケニア', 400, 1, 1, 1]);
  put(0, cols.people.first, [
    ...DASHBOARD.tables[2]!.headers,
    `焙煎度${DASHBOARD.itemHeaderSuffix.scale}`,
    `酸味${DASHBOARD.itemHeaderSuffix.scale}`,
  ]);
  put(1, cols.people.first, ['岡本', 2, '2026-12-15', 500, 'ケニア', 'ケニア', 3.6, 2]);
  put(2, cols.people.first, ['佐藤', 1, '2026-12-16', 100, 'ケニア', '', '', '']);
  return grid;
}

/** 名前、備考、端末ID、通知先メールの入った、書き出しの元のスプレッドシート。_コード、_公開データも置く。記録は空にして返す */
function sourceBook(): Gas {
  const gas = dashboardBook({
    settings: [['通知先メール', SECRET_MAIL]],
    orders: [
      order('261201-01', '岡本', '2026-12-01', {
        状態: '確認済み',
        備考: '午前着希望',
        端末ID: 'dev-AAA',
        合計: 1200,
        合計g: 300,
      }),
      order('261203-01', '岡本太郎', '2026-12-03', { 端末ID: 'dev-AAA', 合計: 900 }),
      order('261205-01', '佐藤', '2026-12-05', {
        状態: '渡し済み',
        備考: '玄関に置いてください',
        端末ID: 'dev-BBB',
      }),
      order('261207-01', '岡本', '2026-12-07', { 端末ID: '', 備考: '' }),
    ],
    lines: [
      line('261201-01', '岡本', '2026-12-01', 'b01', 300, { 項目の値: '{"焙煎度":4}' }),
      line('261203-01', '岡本太郎', '2026-12-03', 'b01', 200),
      line('261205-01', '佐藤', '2026-12-05', 'b02', 100),
      line('261207-01', '岡本', '2026-12-07', 'b02', 100),
    ],
    customers: [
      customerRow('岡本', {
        確認: true,
        候補の理由: '「岡本太郎」と名前の始まりが同じ',
        最初の注文: at('2026-12-01'),
        注文回数: 2,
      }),
      customerRow('岡本太郎', {
        集計に使う名前: '岡本',
        候補の理由: '同じ端末から「岡本」の注文あり',
        最初の注文: at('2026-12-03'),
        注文回数: 1,
      }),
      customerRow('佐藤', { 最初の注文: at('2026-12-05'), 注文回数: 1 }),
    ],
    dashboard: dashboardRows(),
  });
  gas.addTab('_公開データ', [
    [
      '{"settings":{"accepting":true}}',
      '20261219-093015-ab12',
      '2026-12-19T09:30:15+09:00',
      `{"notifyEmail":"${SECRET_MAIL}"}`,
    ],
  ]);
  gas.addTab('_コード', [[CODE_TEXT]]);
  gas.addTab('_記録', [
    headersOf('_記録'),
    ['2026-12-19T10:00:00+09:00', '通知メール', '261201-01', '宛先の形式の誤り'],
  ]);
  gas.resetRecords();
  return gas;
}

const exportNow = (): void => {
  fixedNow();
  mod.menu(ctxOf(V), 'export');
};

/** 書き出したスプレッドシートのタブを、見出しをキーにした行で読む（2行目から） */
function copyRecords(gas: Gas, tab: string, width = 26): Record<string, string>[] {
  const t = gas.created()[0]!.tab(tab)!;
  const headers = t.displayRow(1, width);
  const rows: Record<string, string>[] = [];
  for (let r = 2; r <= t.lastRow(); r++) {
    const cells = t.displayRow(r, width);
    rows.push(
      Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? '']).filter(([h]) => h !== '')),
    );
  }
  return rows;
}
const allCopiedCells = (gas: Gas): string[] => {
  const copy = gas.created()[0]!;
  return copy.tabNames().flatMap((name) => {
    const t = copy.tab(name)!;
    return Array.from({ length: t.lastRow() }, (_, i) => t.displayRow(i + 1, 26)).flat();
  });
};
const sourceRecords = (gas: Gas, tab: string): Record<string, string>[] => {
  const t = gas.tab(tab)!;
  const headers = t.displayRow(1, 26);
  return Array.from({ length: t.lastRow() - 1 }, (_, i) => {
    const cells = t.displayRow(i + 2, 26);
    return Object.fromEntries(headers.map((h, j) => [h, cells[j] ?? '']).filter(([h]) => h !== ''));
  });
};

const ALIAS_NAME = /^お客さん\d+$/;
const ALIAS_DEVICE = /^端末\d+$/;

describe('シナリオ: 調査用に書き出すと、名前、備考、端末ID が伏せられる', () => {
  it('新しいスプレッドシートが1つ作られ、定義（TABS）にあるタブのうち _コード のほかの全部が、元と同じ名前と並びで入る（最初の空のタブは残らない）', () => {
    const gas = sourceBook();
    const defined = TABS.map((t) => t.name as string);
    const sourceTabs = gas.tabNames();
    exportNow();
    expect(gas.created()).toHaveLength(1);
    expect(gas.created()[0]!.tabNames()).toEqual(
      sourceTabs.filter((n) => n !== '_コード' && defined.includes(n)),
    );
    expect(gas.created()[0]!.tabNames().length).toBeGreaterThan(8);
    expect(allCopiedCells(gas)).not.toContain(CODE_TEXT);
  });

  it('DB: 名前は「お客さん1」…、端末ID は「端末1」…に置き換わり、同じ名前と同じ端末ID は同じ別名。端末ID が空の注文は空のまま。備考は空でなければ「（伏せた）」', () => {
    const gas = sourceBook();
    exportNow();
    const rows = copyRecords(gas, 'DB');
    expect(rows).toHaveLength(4);
    for (const r of rows) expect(r['名前']).toMatch(ALIAS_NAME);
    // 岡本（1件目と4件目）は同じ別名、岡本太郎と佐藤は別の別名
    expect(rows[0]!['名前']).toBe(rows[3]!['名前']);
    expect(new Set(rows.map((r) => r['名前'])).size).toBe(3);
    // 端末ID: dev-AAA（1件目と2件目）は同じ別名、dev-BBB は別、空は空
    expect(rows[0]!['端末ID']).toMatch(ALIAS_DEVICE);
    expect(rows[0]!['端末ID']).toBe(rows[1]!['端末ID']);
    expect(rows[2]!['端末ID']).toMatch(ALIAS_DEVICE);
    expect(rows[2]!['端末ID']).not.toBe(rows[0]!['端末ID']);
    expect(rows[3]!['端末ID']).toBe('');
    expect(rows.map((r) => r['備考'])).toEqual(['（伏せた）', '', '（伏せた）', '']);
  });

  it('豆、量、金額、状態は元のまま残る（DB、注文明細、ダッシュボード、お客さんの注文回数と最初の注文）', () => {
    const gas = sourceBook();
    const keep = {
      DB: [
        '状態',
        '受付番号',
        '受付日時',
        '受け取り方法',
        '豆代',
        '送料',
        '合計',
        '合計g',
        '明細',
        'リクエストID',
      ],
      注文明細: [
        '受付番号',
        '受付日時',
        '豆ID',
        '豆名',
        'カテゴリ',
        '量g',
        '100g価格',
        '選択肢の料金',
        '小計',
        '項目の値',
        '選択肢',
      ],
      お客さん: ['確認', '最初の注文', '注文回数'],
    };
    const before = Object.fromEntries(
      Object.entries(keep).map(([tab, cols]) => [
        tab,
        sourceRecords(gas, tab).map((r) => cols.map((c) => r[c])),
      ]),
    );
    exportNow();
    for (const [tab, cols] of Object.entries(keep)) {
      expect(
        copyRecords(gas, tab).map((r) => cols.map((c) => r[c])),
        tab,
      ).toEqual(before[tab]);
    }
    const cols = tableColumns(2);
    const row2 = gas
      .created()[0]!
      .tab('ダッシュボード')!
      .displayRow(2, cols.people.first + cols.people.width - 1);
    expect(row2.slice(cols.beans.first - 1, cols.beans.first + 4)).toEqual([
      'ケニア',
      '400',
      '1',
      '1',
      '1',
    ]);
    expect(row2.slice(cols.people.first, cols.people.first + 7)).toEqual([
      '2',
      '2026-12-15',
      '500',
      'ケニア',
      'ケニア',
      '3.6',
      '2',
    ]);
  });

  it('注文明細、お客さん（注文の名前と集計に使う名前）、ダッシュボードの人ごとの表の名前は、DB と同じ別名になる（同じ人のつながりと名寄せの結果が残る）', () => {
    const gas = sourceBook();
    exportNow();
    const db = copyRecords(gas, 'DB');
    const alias = { 岡本: db[0]!['名前']!, 岡本太郎: db[1]!['名前']!, 佐藤: db[2]!['名前']! };
    expect(copyRecords(gas, '注文明細').map((r) => r['名前'])).toEqual([
      alias.岡本,
      alias.岡本太郎,
      alias.佐藤,
      alias.岡本,
    ]);
    const customers = copyRecords(gas, 'お客さん');
    expect(customers.map((r) => [r['注文の名前'], r['集計に使う名前'], r['確認']])).toEqual([
      [alias.岡本, alias.岡本, 'TRUE'],
      [alias.岡本太郎, alias.岡本, 'FALSE'],
      [alias.佐藤, alias.佐藤, 'FALSE'],
    ]);
    const cols = tableColumns(2).people;
    const tab = gas.created()[0]!.tab('ダッシュボード')!;
    expect([tab.display(2, cols.first), tab.display(3, cols.first)]).toEqual([
      alias.岡本,
      alias.佐藤,
    ]);
  });

  it('候補の理由の文の中の名前も、同じ別名に置き換わる。「岡本太郎」の中の「岡本」を別の名前として置き換えない', () => {
    const gas = sourceBook();
    exportNow();
    const db = copyRecords(gas, 'DB');
    const [a岡本, a岡本太郎] = [db[0]!['名前'], db[1]!['名前']];
    const customers = copyRecords(gas, 'お客さん');
    expect(customers[0]!['候補の理由']).toBe(`「${a岡本太郎}」と名前の始まりが同じ`);
    expect(customers[1]!['候補の理由']).toBe(`同じ端末から「${a岡本}」の注文あり`);
    expect(customers[2]!['候補の理由']).toBe('');
  });

  it('設定タブの通知先メールは「（伏せた）」になり、ほかの設定は元のまま', () => {
    const gas = sourceBook();
    exportNow();
    const copy = Object.fromEntries(copyRecords(gas, '設定').map((r) => [r['設定名'], r['値']]));
    const source = Object.fromEntries(
      sourceRecords(gas, '設定').map((r) => [r['設定名'], r['値']]),
    );
    expect(copy['通知先メール']).toBe('（伏せた）');
    expect({ ...copy, 通知先メール: '' }).toEqual({ ...source, 通知先メール: '' });
  });

  it('_公開データ の公開中のサーバー用の設定（D1 の JSON）の通知先メールは「（伏せた）」になり、JSON のほかの値と、ほかのセルは元のまま。通知先メールが空なら空のまま', () => {
    const gas = sourceBook();
    exportNow();
    const tab = gas.created()[0]!.tab('_公開データ')!;
    expect(JSON.parse(tab.display(1, 4))).toEqual({ notifyEmail: '（伏せた）' });
    expect([tab.display(1, 1), tab.display(1, 2), tab.display(1, 3)]).toEqual([
      '{"settings":{"accepting":true}}',
      '20261219-093015-ab12',
      '2026-12-19T09:30:15+09:00',
    ]);
    expect(gas.tab('_公開データ')!.display(1, 4)).toContain(SECRET_MAIL);
  });

  it('_公開データ の通知先メールが空なら、空のまま（「（伏せた）」にしない）', () => {
    const gas = sourceBook();
    const sheet = SpreadsheetApp.getActive()!.getSheetByName('_公開データ')!;
    sheet.getRange(1, 4).setValue('{"notifyEmail":""}');
    exportNow();
    expect(JSON.parse(gas.created()[0]!.tab('_公開データ')!.display(1, 4))).toEqual({
      notifyEmail: '',
    });
  });

  it('書き出したコピーのどのタブのどのセルにも、元の名前、備考、端末ID、通知先メールの文字がない（公開データの設定にある通知先メールを含む）', () => {
    const gas = sourceBook();
    exportNow();
    const cells = allCopiedCells(gas).join('\n');
    for (const secret of PERSONAL) expect(cells, secret).not.toContain(secret);
  });

  it('名前が空のセル（集計に使う名前が空欄の行など）は、空のまま', () => {
    const gas = dashboardBook({
      orders: [order('261201-01', '岡本', '2026-12-01')],
      customers: [customerRow('岡本', { 集計に使う名前: '', 確認: true })],
    });
    gas.resetRecords();
    exportNow();
    expect(copyRecords(gas, 'お客さん')[0]!['集計に使う名前']).toBe('');
  });

  it('元のシートは変わらない（値も書き込みも）', () => {
    const gas = sourceBook();
    const before = gas.snapshot();
    exportNow();
    expect(gas.snapshot()).toEqual(before);
    expect(gas.sheetWrites).toEqual([]);
  });

  it('オーナーが自分で足したタブ（定義にないタブ。「シート1」を含む）は入れない。中身の名前も出ない', () => {
    const gas = sourceBook();
    gas.addTab('メモ帳', [['岡本さんの電話は 090-0000-0000'], ['dev-AAA']]);
    exportNow();
    const names = gas.created()[0]!.tabNames();
    expect(names).not.toContain('メモ帳');
    expect(names).not.toContain('シート1');
    expect(allCopiedCells(gas).join('\n')).not.toContain('090-0000-0000');
  });
});

describe('調査用の書き出しの、名前、ダイアログ、失敗', () => {
  const html = (gas: Gas): string => gas.dialogs.map((d) => d.html).join('\n');

  it('書き出したスプレッドシートの URL を、HtmlService のダイアログの押せるリンクで1回出し、中身を確認してから開発者に共有するよう案内する。元の名前などは出さない', () => {
    const gas = sourceBook();
    exportNow();
    const url = gas.created()[0]!.url;
    expect(gas.dialogs).toHaveLength(1);
    expect(gas.alerts).toEqual([]);
    const text = html(gas);
    expect(text).toContain(`<a href="${url}"`);
    expect(text).toMatch(/target="_blank"/);
    expect(text).toContain('確認');
    expect(text).toContain('共有');
    expect(text).toContain('共有の画面で、開発者を『閲覧者』にして共有してください。');
    expect(text).not.toContain('共有はオーナーが行');
    expect(text).toContain('自分で足したタブは入れていません');
    expect(text).toMatch(/メニューの設定のタブのメモは伏せて/);
    for (const secret of PERSONAL) expect(text, secret).not.toContain(secret);
  });

  it('URL の中の記号（& < > " など）は、HTML としてエスケープして出す', () => {
    const gas = sourceBook();
    gas.config.createdUrlSuffix = '?a=1&b=<x>"y';
    exportNow();
    const text = html(gas);
    expect(text).toContain('?a=1&amp;b=&lt;x&gt;&quot;y');
    expect(text).not.toContain('<x>');
  });

  it('作るときの名前は「作成中」で共有しないものと分かる名前にし、全部のタブを直し終えてから、調査用の書き出しの名前と日時（日本時間）に変える。名前の変更はコピーの最後の書き込み', () => {
    const gas = sourceBook();
    exportNow();
    const { names, writes } = gas.created()[0]!;
    expect(names).toHaveLength(2);
    expect(names[0]).toContain('作成中');
    expect(names[0]).toContain('共有しない');
    expect(names[1]).toContain('調査用');
    expect(names[1]).not.toContain('作成中');
    expect(names[1]).toMatch(/2026[-/]?12[-/]?20/);
    expect(names[1]).toMatch(/12[:時]?00/);
    expect(writes.at(-1)).toBe('spreadsheet.rename');
    expect(writes.filter((w) => w === 'spreadsheet.rename')).toHaveLength(1);
  });

  it('スプレッドシートを作れなかったとき、例外で知らせ（ローダーが固定の文にする）、ダイアログを出さず、元のシートは変わらない', () => {
    const gas = sourceBook();
    const before = gas.snapshot();
    gas.config.createThrows = true;
    expect(exportNow).toThrow();
    expect(gas.alerts).toEqual([]);
    expect(gas.dialogs).toEqual([]);
    expect(gas.snapshot()).toEqual(before);
  });

  it('タブを入れている途中で失敗したとき、例外で知らせ、URL を出さず、元のシートは変わらず、名前は作成中のまま残る。作りかけのコピーに、伏せる前の値は一度も入っていない', () => {
    const gas = sourceBook();
    const before = gas.snapshot();
    gas.config.copyToThrowsOn = '_記録';
    expect(exportNow).toThrow();
    expect(gas.alerts).toEqual([]);
    expect(gas.dialogs).toEqual([]);
    expect(gas.snapshot()).toEqual(before);
    const copy = gas.created()[0]!;
    expect(copy.names).toHaveLength(1);
    expect(copy.name).toContain('作成中');
    expect(copy.tabNames().length).toBeGreaterThan(1);
    const cells = allCopiedCells(gas).join('\n');
    for (const secret of PERSONAL) expect(cells, secret).not.toContain(secret);
    const written = JSON.stringify(copy.writtenValues);
    for (const secret of PERSONAL) expect(written, secret).not.toContain(secret);
  });
});

describe('調査用の書き出しの、作る前の確認と、個人情報を持つタブの入れ方', () => {
  const header = (tab: string, text: string): number => headersOf(tab).indexOf(text) + 1;

  // 個人情報のマークのある列と、設定の値を行ごとに決めるための設定名の列の見出し（設計書 §2.14）
  const PERSONAL_HEADERS: [string, string][] = TABS.filter((t) => t.personal).flatMap((t) => {
    const byRow = t.columns.some((c) => c.personal === 'settingValue');
    return t.columns
      .filter((c) => c.personal !== 'none' || (byRow && c.field === 'name'))
      .map((c): [string, string] => [t.name, c.header]);
  });
  it.each(PERSONAL_HEADERS)(
    '元の %s の「%s」の見出しが見つからないとき、例外にせず、スプレッドシートを作らず、どのタブのどの見出しかと案内をダイアログに出す',
    (tab, text) => {
      const gas = sourceBook();
      SpreadsheetApp.getActive()!
        .getSheetByName(tab)!
        .getRange(1, header(tab, text))
        .setValue('変えた見出し');
      gas.resetRecords();
      expect(exportNow).not.toThrow();
      expect(gas.created()).toEqual([]);
      expect(gas.events.some((e) => e.startsWith('create:'))).toBe(false);
      expect(gas.alerts).toEqual([
        `${tab} タブの見出し『${text}』が見つからないので、書き出しませんでした。見出しを元に戻してから、もう一度押してください。`,
      ]);
      expect(gas.dialogs).toEqual([]);
      expect(gas.sheetWrites).toEqual([]);
    },
  );

  it('見出しがすべてあるときは作る（見出しの前後の空白は無視して探す）', () => {
    const gas = sourceBook();
    SpreadsheetApp.getActive()!
      .getSheetByName('DB')!
      .getRange(1, header('DB', '名前'))
      .setValue(' 名前　');
    exportNow();
    expect(gas.created()).toHaveLength(1);
  });

  it('個人情報を持つタブ（DB、注文明細、お客さん、ダッシュボード、設定、_公開データ）は元のタブを写さず、ほかのタブ（豆など）は写す', () => {
    const gas = sourceBook();
    exportNow();
    const copied = gas.created()[0]!.writes.filter((w) => w.startsWith('copySheet:'));
    for (const tab of ['DB', '注文明細', 'お客さん', 'ダッシュボード', '設定', '_公開データ']) {
      expect(copied, tab).not.toContain(`copySheet:Copy of ${tab}`);
    }
    for (const tab of ['豆', '項目', '_記録'])
      expect(copied, tab).toContain(`copySheet:Copy of ${tab}`);
  });

  it('伏せる前の値は、作ったスプレッドシートへの書き込みの記録に、一度も出ない（名前、備考、端末ID、通知先メール）', () => {
    const gas = sourceBook();
    exportNow();
    const written = JSON.stringify(gas.created()[0]!.writtenValues);
    expect(written.length).toBeGreaterThan(100);
    for (const secret of PERSONAL) expect(written, secret).not.toContain(secret);
  });

  it('DB、注文明細、お客さんは、定義にある列だけを書く。オーナーが足した列は入れない', () => {
    const gas = sourceBook();
    const book = SpreadsheetApp.getActive()!;
    for (const tab of ['DB', '注文明細', 'お客さん']) {
      const sheet = book.getSheetByName(tab)!;
      const n = headersOf(tab).length;
      sheet.getRange(1, n + 1).setValue('オーナーの足した列');
      sheet.getRange(2, n + 1).setValue('足した列の中身-岡本');
    }
    exportNow();
    for (const tab of ['DB', '注文明細', 'お客さん']) {
      const t = gas.created()[0]!.tab(tab)!;
      const n = headersOf(tab).length;
      expect(t.displayRow(1, n + 3)).toEqual([...headersOf(tab), '', '', '']);
      expect(t.displayColumn(n + 1, 5)).toEqual(['', '', '', '', '']);
    }
    expect(allCopiedCells(gas).join('\n')).not.toContain('足した列の中身');
  });

  it('入れた値は、数式にも日付にもならない（日時は文字、数は数、確認は真偽）', () => {
    const gas = sourceBook();
    exportNow();
    const db = gas.created()[0]!.tab('DB')!;
    expect(db.value(2, header('DB', '受付日時'))).toBe(at('2026-12-01'));
    expect(db.value(2, header('DB', '合計'))).toBe(1200);
    expect(db.formula(2, header('DB', '名前'))).toBe('');
    const customers = gas.created()[0]!.tab('お客さん')!;
    expect(customers.value(2, header('お客さん', '確認'))).toBe(true);
    expect(customers.value(3, header('お客さん', '確認'))).toBe(false);
  });

  it('元の名前が = で始まっても、コピーの名前は別名で、数式にならない', () => {
    const gas = dashboardBook({
      orders: [order('261201-01', '=1+1', '2026-12-01')],
    });
    gas.resetRecords();
    exportNow();
    const db = gas.created()[0]!.tab('DB')!;
    expect(db.display(2, header('DB', '名前'))).toMatch(ALIAS_NAME);
    expect(db.formula(2, header('DB', '名前'))).toBe('');
  });
});

describe('調査用の書き出しの、値だけを書くタブの書き込み', () => {
  const colOf = (tab: string, text: string): number => headersOf(tab).indexOf(text) + 1;

  it('伏せない文字の列（DB の明細、注文明細の豆名、ダッシュボードの豆名）が = で始まっても、コピーで数式にならず、文字のまま残る', () => {
    const gas = sourceBook();
    const book = SpreadsheetApp.getActive()!;
    book.getSheetByName('DB')!.getRange(2, colOf('DB', '明細')).setValue("'=1+1");
    book.getSheetByName('注文明細')!.getRange(2, colOf('注文明細', '豆名')).setValue("'=1+1");
    const cols = tableColumns(2);
    book.getSheetByName('ダッシュボード')!.getRange(2, cols.beans.first).setValue("'=1+1");
    exportNow();
    const copy = gas.created()[0]!;
    for (const [tab, row, col] of [
      ['DB', 2, colOf('DB', '明細')],
      ['注文明細', 2, colOf('注文明細', '豆名')],
      ['ダッシュボード', 2, cols.beans.first],
    ] as const) {
      expect(copy.tab(tab)!.formula(row, col), tab).toBe('');
      expect(copy.tab(tab)!.display(row, col), tab).toBe('=1+1');
    }
  });

  it('1000行を超える注文でも、行を足して、すべての行を入れる', () => {
    const gas = dashboardBook();
    const db = SpreadsheetApp.getActive()!.getSheetByName('DB')!;
    db.insertRowsAfter(1000, 100);
    const rows = Array.from({ length: 1050 }, (_, i) =>
      rowOf('DB', order(`2612${String(i).padStart(4, '0')}-01`, `客${i % 7}`, '2026-12-01')),
    );
    db.getRange(2, 1, rows.length, headersOf('DB').length).setValues(rows);
    gas.resetRecords();
    exportNow();
    const copy = gas.created()[0]!;
    expect(copy.writes).toContain('sheet.insertRowsAfter');
    expect(copy.tab('DB')!.lastRow()).toBe(1051);
    expect(copy.tab('DB')!.display(1051, colOf('DB', '受付番号'))).toBe('2612' + '1049' + '-01');
  });

  it('26列を超えるダッシュボードでも、列を足して、すべての列を入れる', () => {
    const gas = dashboardBook();
    const dash = SpreadsheetApp.getActive()!.getSheetByName('ダッシュボード')!;
    dash.insertColumnsAfter(26, 6);
    const wide = Array.from({ length: 3 }, (_, r) =>
      Array.from({ length: 30 }, (_, c) => (r === 0 ? `見出し${c + 1}` : r * 100 + c)),
    );
    dash.getRange(1, 1, 3, 30).setValues(wide);
    gas.resetRecords();
    exportNow();
    const copy = gas.created()[0]!;
    expect(copy.writes).toContain('sheet.insertColumnsAfter');
    expect(copy.tab('ダッシュボード')!.display(1, 30)).toBe('見出し30');
    expect(copy.tab('ダッシュボード')!.display(3, 30)).toBe('229');
  });

  // #232
  it("_公開データ は、公開と同じく、書式を文字（@）にしてから、先頭に ' を付けて値を書く", () => {
    const gas = sourceBook();
    exportNow();
    const copy = gas.created()[0]!;
    const tab = copy.tab('_公開データ')!;
    for (let c = 1; c <= 4; c++) expect(tab.numberFormat(1, c), `列${c}`).toBe('@');
    const written = copy.writtenValues
      .filter((w) => w.tab === '_公開データ')
      .flatMap((w) => w.values.flat())
      .filter((v) => v !== '');
    expect(written.length).toBeGreaterThan(0);
    // 期待を変えた理由: 書式 @ だけでは、先頭が = や + のセルが数式になる（U-2 の A7。#232）ので、先頭に ' を付けて書く
    for (const v of written) expect(String(v).startsWith("'")).toBe(true);
    expect(JSON.parse(tab.display(1, 4))).toEqual({ notifyEmail: '（伏せた）' });
  });

  // #232
  it('シナリオアウトライン: 分かれたセルが数式になり得る文字で始まっても、公開した内容が変わらない（= で、調査用に書き出す）', () => {
    const gas = sourceBook();
    const parts = ['{"a":"x', '=SUM(1)', '+1', '"}'];
    const sheet = SpreadsheetApp.getActive()!.getSheetByName('_公開データ')!;
    sheet.getRange(1, 1, parts.length, 1).setValues(parts.map((p) => [inputText(p)]));
    exportNow();
    const tab = gas.created()[0]!.tab('_公開データ')!;
    for (let r = 1; r <= parts.length; r++) expect(tab.formula(r, 1), `A${r}`).toBe('');
    expect(parts.map((_, i) => tab.display(i + 1, 1)).join('')).toBe(parts.join(''));
    expect(tab.display(2, 1)).toBe('=SUM(1)');
  });

  // #232
  it("_公開データ は getDisplayValues に頼らずに読む（' を付けて書いたセルの表示に ' が付いても、書き出す内容が元と同じ）", () => {
    const gas = sourceBook();
    const parts = ['{"a":"x', '=SUM(1)', '"}'];
    const sheet = SpreadsheetApp.getActive()!.getSheetByName('_公開データ')!;
    sheet.getRange(1, 1, parts.length, 1).setValues(parts.map((p) => [inputText(p)]));
    // 本物の表示の文字が未確認なので、表示に ' が付く場合を作る（getValues は ' のない文字のまま。U-2 の A9）
    const getRange = sheet.getRange.bind(sheet);
    sheet.getRange = ((...args: Parameters<typeof sheet.getRange>) => {
      const range = getRange(...args);
      const display = range.getDisplayValues.bind(range);
      range.getDisplayValues = () => display().map((r) => r.map((v) => (v === '' ? v : `'${v}`)));
      return range;
    }) as typeof sheet.getRange;
    exportNow();
    const tab = gas.created()[0]!.tab('_公開データ')!;
    expect(parts.map((_, i) => tab.display(i + 1, 1)).join('')).toBe(parts.join(''));
  });

  // #234
  it('お客さんタブに 1000 行目まで確認のチェックボックスがあっても、空の行は書き出さない', () => {
    const gas = sourceBook();
    const customers = SpreadsheetApp.getActive()!.getSheetByName('お客さん')!;
    const rule = SpreadsheetApp.newDataValidation()
      .requireCheckbox()
      .setAllowInvalid(false)
      .build();
    customers.getRange(2, colOf('お客さん', '確認'), 999, 1).setDataValidation(rule);
    expect(customers.getLastRow()).toBe(1000);
    exportNow();
    const copy = gas.created()[0]!;
    // 見出し 1 行 + お客さん 3 件 = 4 行
    expect(copy.tab('お客さん')!.lastRow()).toBe(4);
  });
});

describe('シナリオ: メニュー OUCA の「調査用に書き出す」が、書き出しの関数を呼ぶ', () => {
  it('menuExport_ を押すと、所有アカウント認証と初期設定の確認の後に menu(ctx, "export") が呼ばれ、書き出しが動いて URL が出る（本物のモジュールで）', () => {
    const gas = sourceBook();
    gas.removeTab('_コード');
    setUpWithRealModule(gas, V);
    gas.resetRecords();
    loader.menuExport_();
    expect(gas.created()).toHaveLength(1);
    expect(gas.created()[0]!.tabNames()).not.toContain('_コード');
    expect(gas.dialogs.map((d) => d.html).join('\n')).toContain(gas.created()[0]!.url);
  });

  it('管理画面の操作の一覧に、調査用の書き出しはない（adminOps と、ローダーの adminCall のどちらからも呼べない）', () => {
    expect(mod.adminOps.some((op) => /export|書き出/i.test(op))).toBe(false);
    const gas = sourceBook();
    gas.removeTab('_コード');
    setUpWithRealModule(gas, V);
    for (const op of ['export', 'exportForInvestigation', 'menuExport']) {
      expect(parse(loader.adminCall(adminJson(op))), op).toMatchObject({ ok: false });
    }
    expect(gas.created()).toEqual([]);
  });
});

describe('シナリオ: 所有アカウント認証が通らないとき、集計も書き出しも実行されない', () => {
  const setUp = (): Gas => {
    const gas = sourceBook();
    gas.removeTab('_コード');
    setUpWithRealModule(gas, V);
    gas.resetRecords();
    return gas;
  };

  for (const [name, config] of AUTH_FAILURES) {
    for (const [op, args] of [
      ['getDashboard', {}],
      ['refreshDashboard', {}],
      ['listCustomers', {}],
      ['confirmCustomer', { orderName: '岡本太郎', mergedName: '岡本', confirmed: true }],
    ] as const) {
      it(`adminCall ${op}: ${name}は NOT_OWNER。シートに触れず、書かず、ロックを取らない`, () => {
        const gas = setUp();
        Object.assign(gas.config, config);
        expect(parse(loader.adminCall(adminJson(op, args)))).toMatchObject({
          ok: false,
          code: 'NOT_OWNER',
        });
        expect(gas.sheetTouches).toEqual([]);
        expect(gas.sheetWrites).toEqual([]);
        expect(gas.lockCalls).toEqual([]);
      });
    }

    it(`menuExport_: ${name}は、書き出さない（スプレッドシートを作らず、元のシートに触れず、ダイアログは所有アカウントでないという案内）`, () => {
      const gas = setUp();
      Object.assign(gas.config, config);
      loader.menuExport_();
      expect(gas.created()).toEqual([]);
      expect(gas.events.some((e) => e.startsWith('create:'))).toBe(false);
      expect(gas.sheetTouches).toEqual([]);
      expect(gas.alerts).toEqual([LOADER_TEXTS.menuNotOwner]);
    });
  }
});
