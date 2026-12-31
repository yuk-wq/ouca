// #234 チェックボックスの列があるタブで、管理画面から足した行とダッシュボードの更新で足すお客さんの行が、データの最後の行のすぐ下に入ることを確認するテスト。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import { ctxOf, def, emptySpreadsheet, seedRandom } from '../../../test/helpers/sheet-book';
import type { OrderChoiceRow } from '../../shared/types';
import { INITIAL_BEANS } from '../sheets/initial-beans';
import { INITIAL_ROWS, ORDERS_TAB, TABS, type TabName } from '../sheets/schema';
import * as mod from '../module';

beforeEach(() => seedRandom());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
const ss = () => SpreadsheetApp.getActive()!;
const sheet = (name: TabName) => ss().getSheetByName(name)!;
const call = (op: string, args: unknown = {}) =>
  mod.admin(ctxOf(V), { op, systemVersion: V, args });
const colOf = (tab: TabName, field: string) =>
  def(tab).columns.findIndex((c) => c.field === field) + 1;

/** 新しい候補（料金 0、有効） */
const choiceValue = (value: string) => ({ id: null, value, fee: 0, enabled: true });

/** 選択肢「挽き方」に候補を1つ足す一括保存。行がなければ、新しい選択肢にする */
function addChoice(value: string) {
  const res = call('getOrderChoices');
  if (!res.ok) throw new Error(`getOrderChoices: ${res.code}`);
  const rows = (res as { data: { orderChoices: OrderChoiceRow[] } }).data.orderChoices;
  return call('saveOrderChoices', {
    previousName: rows.length > 0 ? '挽き方' : null,
    name: '挽き方',
    before: rows.map(({ id, revision }) => ({ id, revision })),
    values: [
      ...rows.map(({ id, value: v, fee, enabled }) => ({ id, value: v, fee, enabled })),
      choiceValue(value),
    ],
  });
}

/** 初期設定が済んだスプレッドシート（チェックボックスの列は 2〜1000 行目に入力規則が付く） */
function ready(): Gas {
  const gas = emptySpreadsheet();
  mod.setup(ctxOf(V));
  gas.resetRecords();
  return gas;
}

describe('シナリオアウトライン: 空の行にチェックボックスがあっても、足した行がデータのすぐ下に入る', () => {
  type Case = {
    tab: TabName;
    op: string;
    existingCount: number;
    prepare?: () => void;
    fields?: (gas: Gas) => Record<string, unknown>;
    /** 行を1つ足す形が { id, revision, fields } でない操作の、引数と、足した行の ID */
    args?: () => unknown;
    newId?: (data: unknown) => string;
    verifyField: string;
    verifyValue: string;
  };

  const scaleValues = () => {
    const items = sheet('項目');
    const idCol = colOf('項目', 'id');
    const kindCol = colOf('項目', 'kind');
    const out: Record<string, number> = {};
    for (let r = 2; r <= 1 + INITIAL_ROWS.items.length; r++) {
      if (items.getRange(r, kindCol).getDisplayValue() === '段階評価') {
        out[items.getRange(r, idCol).getDisplayValue()] = 3;
      }
    }
    return out;
  };

  const cases: Case[] = [
    {
      tab: '豆',
      op: 'saveProduct',
      existingCount: INITIAL_BEANS.length,
      fields: () => ({
        visible: true,
        soldOut: false,
        isNew: false,
        category: 'STANDARD',
        name: 'コスタリカ',
        icon: '',
        description: '',
        price100g: null,
        values: scaleValues(),
      }),
      verifyField: 'name',
      verifyValue: 'コスタリカ',
    },
    {
      tab: 'カテゴリ',
      op: 'saveCategory',
      existingCount: INITIAL_ROWS.categories.length,
      fields: () => ({
        name: 'PREMIUM',
        price100g: 750,
        decaf: false,
        icon: '',
        description: '',
      }),
      verifyField: 'name',
      verifyValue: 'PREMIUM',
    },
    {
      tab: '受け取り方法',
      op: 'saveDelivery',
      existingCount: INITIAL_ROWS.deliveries.length,
      fields: () => ({
        name: '店舗受取',
        fee: 0,
        freeShippingFrom: null,
        description: '',
        enabled: true,
      }),
      verifyField: 'name',
      verifyValue: '店舗受取',
    },
    {
      tab: '注文時の選択肢',
      op: 'saveOrderChoices',
      existingCount: 1,
      prepare: () => {
        const s = sheet('注文時の選択肢');
        s.getRange(2, 1, 1, def('注文時の選択肢').columns.length).setValues([
          ['oexist001', '挽き方', '豆のまま', 0, true, 1],
        ]);
      },
      args: () => ({
        previousName: '挽き方',
        name: '挽き方',
        before: [{ id: 'oexist001', revision: 1 }],
        values: [
          { id: 'oexist001', value: '豆のまま', fee: 0, enabled: true },
          choiceValue('中挽き'),
        ],
      }),
      newId: (data) => (data as { values: { id: string }[] }).values[1]!.id,
      verifyField: 'value',
      verifyValue: '中挽き',
    },
    {
      tab: '項目',
      op: 'saveItem',
      existingCount: INITIAL_ROWS.items.length,
      fields: () => ({
        name: '余韻',
        kind: '段階評価',
        levels: 5,
        endLow: '短い',
        endHigh: '長い',
        display: 'ドット',
        group: '',
        onCard: false,
        onDetail: true,
      }),
      verifyField: 'name',
      verifyValue: '余韻',
    },
    {
      tab: '絞り込み',
      op: 'saveFilter',
      existingCount: INITIAL_ROWS.filters.length,
      fields: () => ({
        label: '焙煎度で絞る',
        target: '焙煎度',
        enabled: true,
      }),
      verifyField: 'label',
      verifyValue: '焙煎度で絞る',
    },
    {
      tab: '並べ替え',
      op: 'saveSort',
      existingCount: INITIAL_ROWS.sorts.length,
      fields: () => ({
        label: '甘い順',
        target: '甘味',
        direction: '大きい順',
        enabled: true,
      }),
      verifyField: 'label',
      verifyValue: '甘い順',
    },
  ];

  for (const c of cases) {
    it(`${c.tab}タブで 1000 行目までチェックボックスがあっても、足した行が ${c.existingCount + 2} 行目に入る`, () => {
      const gas = ready();
      c.prepare?.();
      const target = sheet(c.tab);
      expect(target.getLastRow()).toBe(1000);
      const args = c.args?.() ?? { id: null, revision: null, fields: c.fields!(gas) };
      const res = call(c.op, args);
      expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
      const expectedRow = c.existingCount + 2;
      const tabView = gas.tab(c.tab)!;
      expect(tabView.display(expectedRow, colOf(c.tab, c.verifyField))).toBe(c.verifyValue);
      const { data } = res as { ok: true; data: unknown };
      expect(tabView.display(expectedRow, colOf(c.tab, 'id'))).toBe(
        c.newId?.(data) ?? (data as { id: string }).id,
      );
      expect(target.getMaxRows()).toBe(1000);
    });
  }

  it('データのないタブ（注文時の選択肢）で 1000 行目までチェックボックスがあっても、最初の1件が 2 行目に入る', () => {
    const gas = ready();
    const target = sheet('注文時の選択肢');
    expect(target.getLastRow()).toBe(1000);
    const res = addChoice('豆のまま');
    expect(res.ok).toBe(true);
    expect(gas.tab('注文時の選択肢')!.display(2, colOf('注文時の選択肢', 'value'))).toBe(
      '豆のまま',
    );
    expect(target.getMaxRows()).toBe(1000);
  });

  it('途中に空の行があっても、データの最後の行のすぐ下の行に入る', () => {
    const gas = ready();
    const target = sheet('注文時の選択肢');
    const width = def('注文時の選択肢').columns.length;
    target.getRange(2, 1, 1, width).setValues([['ofirst001', '挽き方', '豆のまま', 0, true, 1]]);
    // 3 行目は空のまま、4 行目にデータを入れる
    target.getRange(4, 1, 1, width).setValues([['osecond01', '挽き方', '粗挽き', 0, true, 1]]);
    expect(target.getLastRow()).toBe(1000);
    const res = addChoice('細挽き');
    expect(res.ok).toBe(true);
    expect(gas.tab('注文時の選択肢')!.display(5, colOf('注文時の選択肢', 'value'))).toBe('細挽き');
    expect(gas.tab('注文時の選択肢')!.display(3, colOf('注文時の選択肢', 'value'))).toBe('');
  });

  it('シートの最後の行（1000 行目）までデータがあるときは、行を足して 1001 行目に入る', () => {
    const gas = ready();
    const target = sheet('注文時の選択肢');
    const width = def('注文時の選択肢').columns.length;
    target.getRange(1000, 1, 1, width).setValues([['olast0001', '挽き方', '豆のまま', 0, true, 1]]);
    const res = addChoice('中挽き');
    expect(res.ok).toBe(true);
    expect(target.getMaxRows()).toBe(1001);
    expect(gas.tab('注文時の選択肢')!.display(1001, colOf('注文時の選択肢', 'value'))).toBe(
      '中挽き',
    );
  });

  it('オーナーが足したメモの列（見出しあり・見出しなし）だけに値がある行には重ねず、そのすぐ下の行に入り、検証の誤りの行番号も一致する', () => {
    const gas = ready();
    const target = sheet('注文時の選択肢');
    const width = def('注文時の選択肢').columns.length;
    target.getRange(2, 1, 1, width).setValues([['ofirst001', '挽き方', '豆のまま', 0, true, 1]]);
    // 見出しありのメモ列を右端に足し、3 行目にだけメモを書く
    target.getRange(1, width + 1).setValue('メモ');
    target.getRange(3, width + 1).setValue('オーナーのメモ');
    // 検証エラー（候補が空）の行番号も 4 行目になる
    const invalidRes = addChoice('');
    expect(invalidRes).toMatchObject({ ok: false, code: 'INVALID' });
    const invalidErrors = (invalidRes as { ok: false; errors: { places: { row: number }[] }[] })
      .errors;
    expect(invalidErrors[0]!.places.map((p) => p.row)).toEqual([4]);

    // 正常に足すと 4 行目に入り、3 行目のメモはそのまま残る
    const okRes = addChoice('細挽き');
    expect(okRes.ok).toBe(true);
    const view = gas.tab('注文時の選択肢')!;
    expect(view.display(3, colOf('注文時の選択肢', 'value'))).toBe('');
    expect(view.display(3, width + 1)).toBe('オーナーのメモ');
    expect(view.display(4, colOf('注文時の選択肢', 'value'))).toBe('細挽き');

    // 見出しのない列の 5 行目にメモがある場合も 6 行目に入る
    target.getRange(5, width + 2).setValue('見出しなしのメモ');
    const okRes2 = addChoice('粗挽き');
    expect(okRes2.ok).toBe(true);
    expect(view.display(5, colOf('注文時の選択肢', 'value'))).toBe('');
    expect(view.display(5, width + 2)).toBe('見出しなしのメモ');
    expect(view.display(6, colOf('注文時の選択肢', 'value'))).toBe('粗挽き');
  });

  it('新しい行の保存前検証が誤りを返すとき、豆・カテゴリ・表示設定・アイコンのどれでも誤りの行番号が実際に書く行と一致する', () => {
    ready();
    // 豆（products.ts）
    const productRes = call('saveProduct', {
      id: null,
      revision: null,
      fields: {
        visible: true,
        soldOut: false,
        isNew: false,
        category: 'STANDARD',
        name: '',
        icon: '',
        description: '',
        price100g: null,
        values: {},
      },
    });
    expect(productRes).toMatchObject({ ok: false, code: 'INVALID' });
    const productErrors = (productRes as { ok: false; errors: { places: { row: number }[] }[] })
      .errors;
    expect(productErrors.length).toBeGreaterThan(0);
    for (const e of productErrors) {
      expect(e.places.map((p) => p.row)).toEqual([INITIAL_BEANS.length + 2]);
    }

    // カテゴリ（categories.ts）
    const categoryRes = call('saveCategory', {
      id: null,
      revision: null,
      fields: {
        name: '',
        price100g: 500,
        decaf: false,
        icon: '',
        description: '',
      },
    });
    expect(categoryRes).toMatchObject({ ok: false, code: 'INVALID' });
    const categoryErrors = (categoryRes as { ok: false; errors: { places: { row: number }[] }[] })
      .errors;
    expect(categoryErrors[0]!.places.map((p) => p.row)).toEqual([
      INITIAL_ROWS.categories.length + 2,
    ]);

    // 絞り込み（display.ts）
    const filterRes = call('saveFilter', {
      id: null,
      revision: null,
      fields: { label: '甘味で絞る', target: '甘味', enabled: true },
    });
    expect(filterRes).toMatchObject({ ok: false, code: 'INVALID' });
    const filterErrors = (filterRes as { ok: false; errors: { places: { row: number }[] }[] })
      .errors;
    expect(filterErrors[0]!.places.map((p) => p.row)).toEqual([INITIAL_ROWS.filters.length + 2]);

    // アイコン（order-choices-icons.ts）: 末尾に全角空白だけの行があるとき 3 行目ではなく 2 行目を指す
    const icons = sheet('アイコン');
    icons.getRange(2, 1).setValue('　');
    const iconRes = call('saveAddedIcon', {
      id: null,
      revision: null,
      fields: { name: '', image: 'data:image/png;base64,AAAA' },
    });
    expect(iconRes).toMatchObject({ ok: false, code: 'INVALID' });
    const iconErrors = (iconRes as { ok: false; errors: { places: { row: number }[] }[] }).errors;
    expect(iconErrors[0]!.places.map((p) => p.row)).toEqual([2]);
  });
});

describe('シナリオ: 集計で足すお客さんの行も、データのすぐ下に入る', () => {
  const addOrder = (orderNo: string, name: string, receivedAt: string) => {
    const db = sheet(ORDERS_TAB);
    const cols = TABS.find((t) => t.name === ORDERS_TAB)!.columns;
    const values: Record<string, unknown> = {
      status: '新規',
      orderNo,
      receivedAt,
      name,
      delivery: '手渡し',
      subtotal: 500,
      shipping: 0,
      total: 500,
      grams: 100,
      summary: 'エチオピア 100g',
      favoriteNames: '',
      note: '',
      requestId: `req-${orderNo}`,
      deviceId: `dev-${name}`,
      favoriteIds: '',
    };
    // DB タブは「入金確認」の入力規則で getLastRow が 1000 になるので、受付番号の列で次の行を決める
    const orderNoCol = colOf(ORDERS_TAB, 'orderNo');
    const row =
      db
        .getRange(1, orderNoCol, 999, 1)
        .getDisplayValues()
        .findIndex((r) => r[0] === '') + 1;
    db.getRange(row, 1, 1, cols.length).setValues([cols.map((c) => values[c.field] ?? '')]);
  };

  it('お客さんタブに既存の行と 1000 行目までのチェックボックスがあるとき、ダッシュボードの更新で足すお客さんがデータのすぐ下の行に入る', () => {
    const gas = ready();
    const customers = sheet('お客さん');
    expect(customers.getLastRow()).toBe(1000);
    customers.getRange(2, 1, 2, def('お客さん').columns.length).setValues([
      ['佐藤', '佐藤', true, '', '2026-12-01T10:00:00+09:00', 1],
      ['鈴木', '鈴木', false, '', '2026-12-02T10:00:00+09:00', 1],
    ]);
    addOrder('261210-01', '佐藤', '2026-12-10T10:00:00+09:00');
    addOrder('261210-02', '山田', '2026-12-10T11:00:00+09:00');

    const res = call('refreshDashboard');
    expect(res.ok).toBe(true);
    const view = gas.tab('お客さん')!;
    expect(view.display(4, colOf('お客さん', 'orderName'))).toBe('山田');
    expect(view.display(4, colOf('お客さん', 'mergedName'))).toBe('山田');
    expect(customers.getMaxRows()).toBe(1000);
  });

  it('お客さんタブにデータがなく 1000 行目までチェックボックスがあるとき、最初のお客さんが 2 行目に入る', () => {
    const gas = ready();
    const customers = sheet('お客さん');
    expect(customers.getLastRow()).toBe(1000);
    addOrder('261210-01', '山田', '2026-12-10T10:00:00+09:00');

    const res = call('refreshDashboard');
    expect(res.ok).toBe(true);
    expect(gas.tab('お客さん')!.display(2, colOf('お客さん', 'orderName'))).toBe('山田');
    expect(customers.getMaxRows()).toBe(1000);
  });

  it('注文の名前が空でも、ほかの欄や見出しのないメモ列に値が入っている行は上書きせず、そのすぐ下の行に入る', () => {
    const gas = ready();
    const customers = sheet('お客さん');
    const width = def('お客さん').columns.length;
    customers
      .getRange(2, 1, 1, width)
      .setValues([['佐藤', '佐藤', true, '', '2026-12-01T10:00:00+09:00', 1]]);
    customers.getRange(3, colOf('お客さん', 'mergedName')).setValue('メモの行');
    customers.getRange(4, width + 1).setValue('見出しなしのメモ');
    addOrder('261210-01', '山田', '2026-12-10T10:00:00+09:00');

    const res = call('refreshDashboard');
    expect(res.ok).toBe(true);
    const view = gas.tab('お客さん')!;
    expect(view.display(3, colOf('お客さん', 'mergedName'))).toBe('メモの行');
    expect(view.display(4, width + 1)).toBe('見出しなしのメモ');
    expect(view.display(5, colOf('お客さん', 'orderName'))).toBe('山田');
  });
});
