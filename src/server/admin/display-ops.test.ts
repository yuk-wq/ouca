// T4-5（#30）。表示設定の操作（getDisplaySettings、saveItem、saveOptions、renameGroup、saveBand、deleteBand、saveFilter、saveSort、saveText、
// reorderRows の tab が項目、区分け、絞り込み、並べ替え）。モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。テストダブルに insertColumnsAfter を足して使っている（選択肢タブの最後の列まで見出しが埋まっているとき、列を足す）。本物の確認は U-4（#73）で行う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  BAND,
  FILTER,
  ITEM,
  SORT,
  addRow,
  patch,
  removeRow,
} from '../../../test/helpers/menu-fixtures';
import {
  CLOCK,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
  publishedMenuJson,
} from '../../../test/helpers/publish-book';
import { ctxOf, def, seedRandom } from '../../../test/helpers/sheet-book';
import type { ModuleContext } from '../../loader/contract';
import type { RowTarget, SaveRowData } from '../../shared/admin-api';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { Catalog } from '../../shared/types';
import type {
  BandRow,
  FilterRow,
  ItemRow,
  OptionColumn,
  SortRow,
  TextRow,
} from '../../shared/types';
import * as mod from '../module';
import { collectRawMenuSheets } from '../publish/collect';
import { publishMenu } from '../publish/publish';
import { ID_FORMAT } from '../sheets/schema';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
const ITEM_TAB = '項目';
const OPTION_TAB = '選択肢';
const BAND_TAB = '区分け';
const FILTER_TAB = '絞り込み';
const SORT_TAB = '並べ替え';
const TEXT_TAB = '文言';
const BEAN_TAB = '豆';
const ID_PATTERN = (prefix: string) =>
  new RegExp(`^${prefix}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

type Call = ReturnType<typeof mod.admin>;
const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

// 追加の行の ID（ダミー）
const ITEM_X = { sweet: 'i7a8b9c1d', body: 'i8e9f1g2h', aroma: 'i9j1k2m3n' } as const;
const BAND_X = { weak: 'r3q4w5e6r', strong: 'r4t5y6u7i' } as const;
const FILTER_X = { acid: 'f3z4x5c6v', balance: 'f4b5n6m7a' } as const;
const SORT_X = { acid: 's4b5n6m7a' } as const;

const scaleRow = (
  id: string,
  name: string,
  group: string,
): MenuSheets['items']['rows'][number] => ({
  id,
  name,
  kind: '段階評価',
  levels: 5,
  endLow: '弱',
  endHigh: '強',
  display: '豆アイコン',
  group,
  onCard: false,
  onDetail: true,
  revision: 0,
});

/** 酸味を、区分け（5、6行目）、絞り込み（3行目）、並べ替え（5行目）でも使う入力。基準の項目は 2〜6 行目（焙煎度、酸味、味わい、産地、オーガニック） */
const acidUsedEverywhere = (s: MenuSheets) => {
  addRow(s.bands, 5, { id: BAND_X.weak, item: '酸味', name: '弱め', from: 1, to: 2, revision: 0 });
  addRow(s.bands, 6, {
    id: BAND_X.strong,
    item: '酸味',
    name: '強め',
    from: 4,
    to: 5,
    revision: 0,
  });
  addRow(s.filters, 3, {
    id: FILTER_X.acid,
    label: '酸味',
    target: '酸味',
    enabled: true,
    revision: 0,
  });
  addRow(s.sorts, 5, {
    id: SORT_X.acid,
    label: '酸味が強い順',
    target: '酸味',
    direction: '大きい順',
    enabled: true,
    revision: 0,
  });
};

/** 甘味、コク、香りを足し、酸味と合わせて 4 つの項目のグループを「味のバランス」にし、絞り込みの 3 行目の対象も「味のバランス」にする。項目は 7〜9 行目 */
const balanceGroup = (s: MenuSheets) => {
  addRow(s.items, 7, scaleRow(ITEM_X.sweet, '甘味', '味のバランス'));
  addRow(s.items, 8, scaleRow(ITEM_X.body, 'コク', '味のバランス'));
  addRow(s.items, 9, scaleRow(ITEM_X.aroma, '香り', '味のバランス'));
  s.products.rows.forEach((r) => {
    const current = JSON.parse(r.valuesText) as Record<string, unknown>;
    r.valuesText = JSON.stringify({
      ...current,
      [ITEM_X.sweet]: 3,
      [ITEM_X.body]: 3,
      [ITEM_X.aroma]: 3,
    });
  });
  addRow(s.filters, 3, {
    id: FILTER_X.balance,
    label: 'バランス',
    target: '味のバランス',
    enabled: true,
    revision: 0,
  });
};
const balanceIds: string[] = [ITEM.acid, ITEM_X.sweet, ITEM_X.body, ITEM_X.aroma];

/** 味わいの候補をナッツ、フルーティ、ビターにし、豆の2行目（ナッツ、ビター）、3行目（フルーティ）、4行目（ナッツ）に値を入れる。産地は、豆の5行目がブラジル */
const rowOfProduct = (s: MenuSheets, row: number) =>
  s.products.rows[s.products.rowNumbers.indexOf(row)]!;
const tasteOptions = (s: MenuSheets) => {
  s.options[0]!.options = [
    { value: 'ナッツ', row: 3 },
    { value: 'フルーティ', row: 4 },
    { value: 'ビター', row: 5 },
  ];
  const set = (row: number, values: Record<string, unknown>) => {
    const current = JSON.parse(rowOfProduct(s, row).valuesText) as Record<string, unknown>;
    patch(s.products, row, { valuesText: JSON.stringify({ ...current, ...values }) });
  };
  set(2, { [ITEM.taste]: ['ナッツ', 'ビター'] });
  set(3, { [ITEM.taste]: ['フルーティ'] });
  set(4, { [ITEM.taste]: ['ナッツ'] });
  set(5, { [ITEM.origin]: ['ブラジル'] });
};

function setup(edit: (sheets: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  edit(sheets);
  const gas = bookWith(sheets);
  gas.resetRecords();
  return gas;
}

const headerOf = (tab: string, field: string): string =>
  def(tab).columns.find((c) => c.field === (field === 'valuesText' ? 'values' : field))!.header;
const raw = (gas: Gas, tab: string, row: number, field: string) =>
  gas.tab(tab)!.value(row, columnOfHeader(gas, tab, headerOf(tab, field)));
const shown = (gas: Gas, tab: string, row: number, field: string) =>
  cellOf(gas, tab, row, columnOfHeader(gas, tab, headerOf(tab, field)));
const writes = (gas: Gas) => gas.events.filter((e) => /^sheet:[^:]+:set/.test(e));
const writtenTabs = (gas: Gas) => [...new Set(gas.writtenValues.map((w) => w.tab))].sort();
const noChange = (gas: Gas) => {
  expect(gas.sheetWrites).toEqual([]);
  expect(gas.lockCalls).toEqual([]);
};

/** タブの ID の列が空でない行の（行の番号、ID）。行の順 */
const idsOnSheet = (gas: Gas, tab: string): { row: number; id: string }[] => {
  const t = gas.tab(tab)!;
  const out: { row: number; id: string }[] = [];
  for (let r = 2; r <= t.lastRow(); r++) {
    const id = shown(gas, tab, r, 'id');
    if (id !== '') out.push({ row: r, id });
  }
  return out;
};
/** 行の名前の列が name の行の番号 */
const rowNamed = (gas: Gas, tab: string, field: string, name: string): number[] => {
  const t = gas.tab(tab)!;
  const out: number[] = [];
  for (let r = 2; r <= t.lastRow(); r++) if (shown(gas, tab, r, field) === name) out.push(r);
  return out;
};

/** 選択肢タブ: 1行目の項目名から列の番号（なければ 0） */
const optionCol = (gas: Gas, item: string): number =>
  gas.tab(OPTION_TAB)!.displayRow(1, 30).indexOf(item) + 1;
const optionValues = (gas: Gas, item: string): string[] => {
  const t = gas.tab(OPTION_TAB)!;
  const col = optionCol(gas, item);
  const out: string[] = [];
  for (let r = 3; r <= Math.max(t.lastRow(), 3); r++) {
    const v = t.display(r, col);
    if (v !== '') out.push(v);
  }
  return out;
};
const optionRevision = (gas: Gas, item: string): string =>
  gas.tab(OPTION_TAB)!.display(2, optionCol(gas, item));
const beanValues = (gas: Gas, row: number): Record<string, unknown> =>
  JSON.parse(shown(gas, BEAN_TAB, row, 'valuesText') || '{}') as Record<string, unknown>;

type Display = {
  items: ItemRow[];
  optionColumns: OptionColumn[];
  bands: BandRow[];
  filters: FilterRow[];
  sorts: SortRow[];
  texts: TextRow[];
};
const display = (): Display => {
  const res = call('getDisplaySettings', {});
  if (!res.ok) throw new Error(`getDisplaySettings: ${res.code}`);
  return (res as { data: Display }).data;
};

type ItemFields = Omit<ItemRow, 'id' | 'revision'>;
const itemFields = (id: string, over: Partial<ItemFields> = {}): ItemFields => {
  const { id: _id, revision: _revision, ...fields } = display().items.find((i) => i.id === id)!;
  return { ...fields, ...over };
};
const saveItem = (id: string, over: Partial<ItemFields> = {}, revision = 0) =>
  call('saveItem', { id, revision, fields: itemFields(id, over) });
const newItem = (over: Partial<ItemFields> = {}) =>
  call('saveItem', {
    id: null,
    revision: null,
    fields: {
      name: '産地',
      kind: '選択式（単一選択）',
      levels: null,
      endLow: '',
      endHigh: '',
      display: 'チップ',
      group: '',
      onCard: false,
      onDetail: true,
      ...over,
    },
  });
const saveOptions = (
  item: string,
  options: { name: string; previousName: string | null }[],
  revision = 0,
) => call('saveOptions', { item, revision, options });
const keep = (...names: string[]) => names.map((n) => ({ name: n, previousName: n }));
const targetsOf = (rows: { id: string; revision: number }[]): RowTarget[] =>
  rows.map((r) => ({ id: r.id, revision: r.revision }));

/** tryLock の直前に、別の保存を模した書き込み fn を入れる（読んだ後、ロックを取るまでの間に別の保存があった場合） */
const onBeforeLock = (fn: () => void): void => {
  const lock = LockService.getScriptLock();
  const real = lock.tryLock.bind(lock);
  vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
    fn();
    return real(ms);
  });
  vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
};
const setCell = (gas: Gas, tab: string, row: number, field: string, value: unknown): void => {
  SpreadsheetApp.getActive()!
    .getSheetByName(tab)!
    .getRange(row, columnOfHeader(gas, tab, headerOf(tab, field)))
    .setValue(value);
};

const NOT_FOUND = (tab: string) =>
  `保存できませんでした。保存先の行が${tab}タブに見つかりません。画面を再読み込みして、もう一度操作してください。`;

// ---------------------------------------------------------------------------
// 項目の追加
// ---------------------------------------------------------------------------

describe('シナリオ: 選択式の項目（単一選択）を追加すると、関係するタブに一度にできる', () => {
  const withoutOrigin = (s: MenuSheets) => {
    removeRow(s.items, 5);
    s.options = s.options.filter((c) => c.item !== '産地');
  };

  it('項目タブに「産地」の行ができ、選択肢タブに「産地」の列ができ、スクリプトが項目の形の ID を振る', () => {
    const gas = setup(withoutOrigin);
    expect(rowNamed(gas, ITEM_TAB, 'name', '産地')).toEqual([]);
    const res = newItem();
    expect(res.ok).toBe(true);
    const data = (res as { data: SaveRowData }).data;
    expect(data.id).toMatch(ID_PATTERN('i'));
    expect(data.revision).toBe(1);
    expect(data.rewrittenTabs).toEqual(['選択肢']);
    const [row] = rowNamed(gas, ITEM_TAB, 'name', '産地');
    expect(row).toBeDefined();
    expect(shown(gas, ITEM_TAB, row!, 'id')).toBe(data.id);
    expect(shown(gas, ITEM_TAB, row!, 'kind')).toBe('選択式（単一選択）');
    expect(shown(gas, ITEM_TAB, row!, 'revision')).toBe('1');
    expect(optionCol(gas, '産地')).toBeGreaterThan(0);
    // 既存の列（味わい）は変わらない
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ', 'ベリー']);
  });

  it('足した列は、候補が空で、更新番号が数として読める', () => {
    setup(withoutOrigin);
    newItem();
    const column = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!)).options.find(
      (c) => c.item === '産地',
    );
    expect(column).toMatchObject({ options: [], revisionNotNumber: false });
  });

  it('項目の追加は、豆タブに列も行も書かない', () => {
    const gas = setup(withoutOrigin);
    newItem();
    expect(writtenTabs(gas)).toEqual(['選択肢', '項目']);
  });
});

describe('シナリオ: 選択式の項目（複数選択）を追加すると、選択肢タブに列ができる', () => {
  it('項目タブに「風味」の行ができ、選択肢タブに「風味」の列ができる', () => {
    const gas = setup();
    const res = newItem({ name: '風味', kind: '選択式（複数選択）' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['選択肢'] } });
    expect(rowNamed(gas, ITEM_TAB, 'name', '風味')).toHaveLength(1);
    expect(optionCol(gas, '風味')).toBeGreaterThan(0);
    expect(optionValues(gas, '風味')).toEqual([]);
  });
});

describe('シナリオ: 選択式の項目（複数選択）を追加すると、選択肢タブに列ができる（見出しが最後の列まで埋まっているとき）', () => {
  it('選択肢タブの見出しが最後の列（26列目）まで項目名で埋まっていても、列を1つ足して書き、保存が通る', () => {
    const gas = setup((s) => {
      for (let c = 3; c <= 26; c++) {
        s.options.push({
          item: `列${c}`,
          columnNumber: c,
          options: [],
          revision: 0,
          revisionNotNumber: false,
        });
      }
    });
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(OPTION_TAB)!;
    expect(sheet.getMaxColumns()).toBe(26);
    const res = newItem({ name: '風味', kind: '選択式（複数選択）' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['選択肢'] } });
    expect(sheet.getMaxColumns()).toBe(27);
    expect(optionCol(gas, '風味')).toBe(27);
    expect(gas.tab(OPTION_TAB)!.display(1, 26)).toBe('列26');
    expect(gas.tab(OPTION_TAB)!.display(2, 27)).toBe('1');
  });
});

describe('シナリオ: 有無の項目を追加すると、選択肢タブには列ができない', () => {
  it('項目タブに「有機」の行ができ、選択肢タブには列も書き込みもない。rewrittenTabs は空', () => {
    const gas = setup();
    const before = gas.tab(OPTION_TAB)!.displayRow(1, 26);
    const res = newItem({ name: '有機', kind: '有無', display: '' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: [] } });
    expect(rowNamed(gas, ITEM_TAB, 'name', '有機')).toHaveLength(1);
    expect(optionCol(gas, '有機')).toBe(0);
    expect(gas.tab(OPTION_TAB)!.displayRow(1, 26)).toEqual(before);
    expect(writtenTabs(gas)).toEqual(['項目']);
  });
});

describe('シナリオ: 段階評価の項目を追加すると、項目タブに段階の数つきで行ができる', () => {
  it('段階の数 5 の「ボディ」の行ができ、送った両端の名前と表示のしかたが書かれる。段階の数は数で書く。選択肢タブは書かない', () => {
    const gas = setup();
    const res = newItem({
      name: 'ボディ',
      kind: '段階評価',
      levels: 5,
      endLow: '軽い',
      endHigh: '重い',
      display: 'バー',
    });
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    const [row] = rowNamed(gas, ITEM_TAB, 'name', 'ボディ');
    expect(raw(gas, ITEM_TAB, row!, 'levels')).toBe(5);
    expect(shown(gas, ITEM_TAB, row!, 'endLow')).toBe('軽い');
    expect(shown(gas, ITEM_TAB, row!, 'endHigh')).toBe('重い');
    expect(shown(gas, ITEM_TAB, row!, 'display')).toBe('バー');
    expect(optionCol(gas, 'ボディ')).toBe(0);
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it('段階の数と両端の名前は、送られた値をそのまま書く（初期値を入れない）', () => {
    const gas = setup();
    newItem({
      name: 'ボディ',
      kind: '段階評価',
      levels: null,
      endLow: '',
      endHigh: '',
      display: 'バー',
    });
    const [row] = rowNamed(gas, ITEM_TAB, 'name', 'ボディ');
    expect(shown(gas, ITEM_TAB, row!, 'levels')).toBe('');
    expect(shown(gas, ITEM_TAB, row!, 'endLow')).toBe('');
  });
});

describe('シナリオ: すでにある項目名では追加できない', () => {
  it('項目名「焙煎度」の追加は、重複を理由に INVALID。重なる2つの行（既存の2行目と足す7行目）を知らせ、どのタブも変えず、ロックも取らない', () => {
    const gas = setup();
    const res = newItem({ name: '焙煎度', kind: '段階評価', levels: 5, display: 'ドット' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '項目',
          places: [{ row: 2 }, { row: 7 }],
          column: '項目名',
          message: '項目 2行目と7行目の項目名『焙煎度』が重なっています',
        },
      ],
    });
    noChange(gas);
  });

  it('前後の空白を取り除いた同じ文字も重複として拒否する', () => {
    const gas = setup();
    const res = newItem({ name: '　焙煎度 ', kind: '有無', display: '' });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    noChange(gas);
  });

  it('選択式の項目が重複で拒否されたときは、選択肢タブにも列を作らない', () => {
    const gas = setup();
    newItem({ name: '味わい', kind: '選択式（複数選択）' });
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: 項目名が空欄のときは追加できない', () => {
  it('空欄と空白だけの項目名は、入力の誤り（INVALID。column は項目名）で拒否し、どのタブも変えない', () => {
    for (const name of ['', '　 ']) {
      const gas = setup();
      const res = newItem({ name });
      expect(res).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [{ tab: '項目', column: '項目名' }],
      });
      noChange(gas);
    }
  });
});

// ---------------------------------------------------------------------------
// 項目の名前の変更
// ---------------------------------------------------------------------------

describe('シナリオ: 項目の名前を変えると、関係するタブの名前がそろって変わる', () => {
  const rename = () => saveItem(ITEM.acid, { name: '酸の強さ' });

  it('項目タブ、区分け、絞り込み、並べ替えの「酸味」がすべて「酸の強さ」になり、書き換えたタブを順に rewrittenTabs で返す', () => {
    const gas = setup(acidUsedEverywhere);
    expect(rename()).toEqual({
      ok: true,
      data: { id: ITEM.acid, revision: 1, rewrittenTabs: ['区分け', '絞り込み', '並べ替え'] },
    });
    expect(shown(gas, ITEM_TAB, 3, 'name')).toBe('酸の強さ');
    expect([5, 6].map((r) => shown(gas, BAND_TAB, r, 'item'))).toEqual(['酸の強さ', '酸の強さ']);
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('酸の強さ');
    expect(shown(gas, SORT_TAB, 5, 'target')).toBe('酸の強さ');
    // 絞り込みの名前（label）は、オーナーが付けた表示の名前なので変えない
    expect(shown(gas, FILTER_TAB, 3, 'label')).toBe('酸味');
  });

  it('書き換えた区分け、絞り込み、並べ替えの行の更新番号が 1 上がり、ほかの行は変わらない', () => {
    const gas = setup(acidUsedEverywhere);
    rename();
    expect([5, 6].map((r) => shown(gas, BAND_TAB, r, 'revision'))).toEqual(['1', '1']);
    expect(shown(gas, FILTER_TAB, 3, 'revision')).toBe('1');
    expect(shown(gas, SORT_TAB, 5, 'revision')).toBe('1');
    expect([3, 4].map((r) => shown(gas, BAND_TAB, r, 'revision'))).toEqual(['0', '0']);
    expect([3, 4].map((r) => shown(gas, BAND_TAB, r, 'item'))).toEqual(['焙煎度', '焙煎度']);
    expect(shown(gas, FILTER_TAB, 4, 'revision')).toBe('0');
    expect(shown(gas, FILTER_TAB, 4, 'target')).toBe('焙煎度');
    expect(shown(gas, SORT_TAB, 3, 'revision')).toBe('0');
    expect(shown(gas, SORT_TAB, 3, 'target')).toBe('焙煎度');
    expect(shown(gas, ITEM_TAB, 3, 'revision')).toBe('1');
  });

  it('過去の注文（DB、注文明細）と豆タブは書き換えない', () => {
    const gas = setup(acidUsedEverywhere);
    gas.addTab('DB', [
      ['受付番号', '内容'],
      ['A0001', '酸味'],
    ]);
    gas.addTab('注文明細', [
      ['受付番号', '項目'],
      ['A0001', '酸味'],
    ]);
    gas.resetRecords();
    rename();
    expect(writtenTabs(gas)).toEqual(['並べ替え', '絞り込み', '区分け', '項目'].sort());
    expect(gas.tab('DB')!.display(2, 2)).toBe('酸味');
    expect(gas.tab('注文明細')!.display(2, 2)).toBe('酸味');
  });

  it('項目の行と、ほかのタブの行を、同じロックの中で書き、flush してからロックを外す', () => {
    const gas = setup(acidUsedEverywhere);
    rename();
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const flushAt = ev.indexOf('flush');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
    expect(writeAt.length).toBeGreaterThan(0);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
    // 検証と読みは、ロックの外で行う
    expect(ev.indexOf(`read:${ITEM_TAB}`)).toBeLessThan(lockAt);
  });

  it('ロックを取る直前に別の処理が足した、その名前を使う区分けの行も、ロックの中で読み直して書き換える', () => {
    const gas = setup(acidUsedEverywhere);
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(BAND_TAB)!;
      const col = (field: string) => columnOfHeader(gas, BAND_TAB, headerOf(BAND_TAB, field));
      sheet.getRange(7, col('id')).setValue('r5a6s7d8f');
      sheet.getRange(7, col('item')).setValue('酸味');
      sheet.getRange(7, col('name')).setValue('別の処理');
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    rename();
    expect(shown(gas, BAND_TAB, 7, 'item')).toBe('酸の強さ');
    expect(shown(gas, BAND_TAB, 7, 'revision')).toBe('1');
  });

  it('項目の更新番号が違えば、ほかのタブも書かず CONFLICT', () => {
    const gas = setup((s) => {
      acidUsedEverywhere(s);
      patch(s.items, 3, { revision: 4 });
    });
    const res = saveItem(ITEM.acid, { name: '酸の強さ' }, 3);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ [ITEM.acid]: 4 });
    expect(writes(gas)).toEqual([]);
  });

  it('名前を変えない保存は、ほかのタブに書かず、rewrittenTabs は空', () => {
    const gas = setup(acidUsedEverywhere);
    expect(saveItem(ITEM.acid, { onCard: false })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it('旧い名前を使う行が1つもない項目の名前の変更は、項目の行だけを書く', () => {
    const gas = setup();
    expect(saveItem(ITEM.organic, { name: '有機' })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it('名前の前後の空白は、読み取りと同じに無視して、使っている行を探す', () => {
    const gas = setup((s) => {
      acidUsedEverywhere(s);
      patch(s.bands, 5, { item: ' 酸味　' });
    });
    saveItem(ITEM.acid, { name: '酸の強さ' });
    expect(shown(gas, BAND_TAB, 5, 'item')).toBe('酸の強さ');
  });
});

describe('項目の名前の変更の例外（元の名前が空、同じ名前の項目の行がほかにもある）', () => {
  it('元の名前が空の項目に名前を付ける保存は、項目の行だけを変え、項目が空の区分けなどは書き換えない', () => {
    const gas = setup((s) => {
      patch(s.items, 3, { name: '' });
      patch(s.bands, 3, { item: '' });
      patch(s.sorts, 3, { target: '' });
    });
    const res = saveItem(ITEM.acid, { name: '酸の強さ' });
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(shown(gas, ITEM_TAB, 3, 'name')).toBe('酸の強さ');
    expect(shown(gas, BAND_TAB, 3, 'item')).toBe('');
    expect(shown(gas, BAND_TAB, 3, 'revision')).toBe('0');
    expect(shown(gas, SORT_TAB, 3, 'target')).toBe('');
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it('同じ名前の項目の行がほかにもあるとき、名前を変える保存は項目の行だけを変え、ほかのタブは書き換えない', () => {
    const gas = setup((s) => {
      acidUsedEverywhere(s);
      addRow(s.items, 7, scaleRow(ITEM_X.sweet, '酸味', ''));
    });
    const res = saveItem(ITEM.acid, { name: '酸の強さ' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: [] } });
    expect(shown(gas, ITEM_TAB, 3, 'name')).toBe('酸の強さ');
    expect(shown(gas, BAND_TAB, 5, 'item')).toBe('酸味');
    expect(shown(gas, BAND_TAB, 5, 'revision')).toBe('0');
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('酸味');
    expect(shown(gas, SORT_TAB, 5, 'target')).toBe('酸味');
    expect(writtenTabs(gas)).toEqual(['項目']);
  });
});

describe('シナリオ: 選択式の項目の名前を変えると、選択肢タブの列名も変わる', () => {
  it('選択肢タブの1行目が「風味」になり、候補はそのまま残る。豆の行は書き換わらない', () => {
    const gas = setup(tasteOptions);
    const res = saveItem(ITEM.taste, { name: '風味' });
    expect(res).toMatchObject({ ok: true, data: { id: ITEM.taste, revision: 1 } });
    expect((res as { data: SaveRowData }).data.rewrittenTabs).toContain('選択肢');
    expect((res as { data: SaveRowData }).data.rewrittenTabs).not.toContain('豆');
    expect(optionCol(gas, '味わい')).toBe(0);
    expect(optionCol(gas, '風味')).toBe(1);
    expect(optionValues(gas, '風味')).toEqual(['ナッツ', 'フルーティ', 'ビター']);
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
  });

  it('選択肢タブの列の更新番号も 1 上がり、ほかの列は変わらない。絞り込みの対象「味わい」も書き換わる', () => {
    const gas = setup(tasteOptions);
    const res = saveItem(ITEM.taste, { name: '風味' });
    expect(optionRevision(gas, '風味')).toBe('1');
    expect(optionRevision(gas, '産地')).toBe('0');
    expect(shown(gas, FILTER_TAB, 2, 'target')).toBe('風味');
    expect((res as { data: SaveRowData }).data.rewrittenTabs).toEqual(['選択肢', '絞り込み']);
  });
});

describe('シナリオ: すでにある名前には変えられない', () => {
  it('「酸味」を、すでにある項目名に変える保存は、重複を理由に INVALID で拒否し、どのタブも変えない', () => {
    const gas = setup(acidUsedEverywhere);
    const res = saveItem(ITEM.acid, { name: '焙煎度' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '項目', places: [{ row: 2 }, { row: 3 }], column: '項目名' }],
    });
    expect((res as { errors: { message: string }[] }).errors[0]!.message).toBe(
      '項目 2行目と3行目の項目名『焙煎度』が重なっています',
    );
    noChange(gas);
  });
});

describe('シナリオ: 項目の名前を変えた後の公開が通る', () => {
  it('「酸味」を「酸の強さ」に変えた後のシートに、公開の検証の誤りは出ず、公開される', () => {
    const gas = setup(acidUsedEverywhere);
    // 変える前のシートも、誤りがない
    const sheets = () => readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(validateMenu(sheets())).toEqual([]);
    expect(saveItem(ITEM.acid, { name: '酸の強さ' }).ok).toBe(true);
    expect(validateMenu(sheets())).toEqual([]);
    publishMenu(ctxOf(V), CLOCK);
    expect(gas.alerts).toEqual([]);
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(publishedMenuJson(gas)).toContain('酸の強さ');
  });

  it('選択式の項目の名前を変えた後も、グループの名前を変えた後も、誤りは出ない', () => {
    setup((s) => {
      balanceGroup(s);
      tasteOptions(s);
    });
    const sheets = () => readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(saveItem(ITEM.taste, { name: '風味' }).ok).toBe(true);
    expect(validateMenu(sheets())).toEqual([]);
    const items = display().items.filter((i) => balanceIds.includes(i.id));
    expect(
      call('renameGroup', { from: '味のバランス', to: '味の傾向', items: targetsOf(items) }).ok,
    ).toBe(true);
    expect(validateMenu(sheets())).toEqual([]);
  });
});

describe('シナリオ: 項目の名前を変えても豆の行は書き換わらない', () => {
  it('項目「焙煎度」の名前を「焙煎の度合い」に変えても、豆タブの行は書き換わらず、更新番号も変わらない。公開したメニューでは新しい名前で値が出る', () => {
    const gas = setup();
    const before = [2, 3, 4, 5, 6, 7, 8, 9].map((r) => [
      shown(gas, BEAN_TAB, r, 'valuesText'),
      shown(gas, BEAN_TAB, r, 'revision'),
    ]);
    expect(saveItem(ITEM.roast, { name: '焙煎の度合い' }).ok).toBe(true);
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
    const after = [2, 3, 4, 5, 6, 7, 8, 9].map((r) => [
      shown(gas, BEAN_TAB, r, 'valuesText'),
      shown(gas, BEAN_TAB, r, 'revision'),
    ]);
    expect(after).toEqual(before);
    expect(shown(gas, BEAN_TAB, 2, 'valuesText')).toContain(ITEM.roast);
    publishMenu(ctxOf(V), CLOCK);
    expect(gas.alerts).toEqual([]);
    const catalog = JSON.parse(publishedMenuJson(gas)) as Catalog;
    expect(catalog.products[0]!.values['焙煎の度合い']).toBe(4);
    expect(catalog.products[0]!.values['焙煎度']).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// グループの名前の変更
// ---------------------------------------------------------------------------

describe('シナリオ: グループの名前を変えると、該当の項目の行と絞り込みの対象が書き換わる', () => {
  const rename = (to = '味の傾向', over: Partial<{ items: RowTarget[] }> = {}) =>
    call('renameGroup', {
      from: '味のバランス',
      to,
      items: targetsOf(display().items.filter((i) => balanceIds.includes(i.id))),
      ...over,
    });

  it('項目タブの4行のグループと、絞り込みの対象がすべて「味の傾向」になり、書き換えた行の更新番号が上がる', () => {
    const gas = setup(balanceGroup);
    const res = rename();
    expect(res).toEqual({
      ok: true,
      data: {
        revisions: Object.fromEntries(balanceIds.map((id) => [id, 1])),
        rewrittenTabs: ['項目', '絞り込み'],
      },
    });
    for (const row of [3, 7, 8, 9]) {
      expect(shown(gas, ITEM_TAB, row, 'group'), `${row}行目`).toBe('味の傾向');
      expect(shown(gas, ITEM_TAB, row, 'revision'), `${row}行目`).toBe('1');
    }
    expect(shown(gas, ITEM_TAB, 2, 'revision')).toBe('0');
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('味の傾向');
    expect(shown(gas, FILTER_TAB, 3, 'revision')).toBe('1');
    expect(shown(gas, FILTER_TAB, 4, 'revision')).toBe('0');
    // 絞り込みの名前（label）と、豆タブは変えない
    expect(shown(gas, FILTER_TAB, 3, 'label')).toBe('バランス');
    expect(writtenTabs(gas)).toEqual(['絞り込み', '項目']);
  });

  it('対象が古いグループの名前の絞り込みの行がなければ、rewrittenTabs は項目だけ', () => {
    setup((s) => {
      balanceGroup(s);
      s.filters.rows = s.filters.rows.filter((r) => r.id !== FILTER_X.balance);
      s.filters.rowNumbers = s.filters.rows.map((_, i) => [2, 4][i]!);
    });
    expect(rename()).toMatchObject({ ok: true, data: { rewrittenTabs: ['項目'] } });
  });

  it('to が既にあるグループの名前なら、まとまるのを許す', () => {
    const gas = setup((s) => {
      balanceGroup(s);
      patch(s.items, 2, { group: '別グループ' });
    });
    expect(rename('別グループ').ok).toBe(true);
    expect(shown(gas, ITEM_TAB, 3, 'group')).toBe('別グループ');
    expect(shown(gas, ITEM_TAB, 2, 'group')).toBe('別グループ');
  });

  it('to が空（全角の空白だけを含む）は BAD_REQUEST。何も書かない', () => {
    for (const to of ['', '　', ' 　 ']) {
      const gas = setup(balanceGroup);
      expect(rename(to)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
      noChange(gas);
    }
  });

  it('to が項目名と同じなら INVALID（グループの欄が項目名と同じです）。どのタブも変えない', () => {
    const gas = setup(balanceGroup);
    const res = rename('焙煎度');
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    const errors = (res as { errors: { tab: string; column: string; message: string }[] }).errors;
    expect(
      errors.some(
        (e) =>
          e.tab === '項目' &&
          e.column === 'グループ' &&
          e.message.includes('グループ『焙煎度』が、項目名と同じです'),
      ),
    ).toBe(true);
    noChange(gas);
  });

  it('to が組み込みの候補（お気に入り）と同じなら INVALID。どのタブも変えない', () => {
    const gas = setup(balanceGroup);
    const res = rename('お気に入り');
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    const errors = (res as { errors: { message: string }[] }).errors;
    expect(
      errors.some((e) => e.message.includes('グループ『お気に入り』が、組み込みの候補と同じです')),
    ).toBe(true);
    noChange(gas);
  });

  it('読んだときの更新番号が今と違えば、CONFLICT。currentRevisions の鍵は行の ID。何も書かない', () => {
    const gas = setup((s) => {
      balanceGroup(s);
      patch(s.items, 7, { revision: 3 });
    });
    const items = targetsOf(display().items.filter((i) => balanceIds.includes(i.id))).map((t) =>
      t.id === ITEM_X.sweet ? { ...t, revision: 2 } : t,
    );
    const res = rename('味の傾向', { items });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(
      (res as { currentRevisions: Record<string, number> }).currentRevisions[ITEM_X.sweet],
    ).toBe(3);
    expect(writes(gas)).toEqual([]);
  });

  it('読んだ後にほかの画面が同じグループに項目を足していたら、CONFLICT。何も書かない', () => {
    const gas = setup(balanceGroup);
    const items = targetsOf(display().items.filter((i) => balanceIds.includes(i.id))).slice(0, 3);
    expect(rename('味の傾向', { items })).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });

  it('読んだ後にグループから外れた項目があっても、CONFLICT', () => {
    const gas = setup((s) => {
      balanceGroup(s);
      patch(s.items, 9, { group: '' });
    });
    const items = [...balanceIds].map((id) => ({ id, revision: 0 }));
    expect(rename('味の傾向', { items })).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 保存先の行
// ---------------------------------------------------------------------------

describe('シナリオ: 保存先の行が見つからない、または2行以上あると、保存せずに知らせる', () => {
  it('0行: places が空で column が null の INVALID。書かず、ロックも取らない', () => {
    const gas = setup();
    const res = call('saveItem', { id: 'i99999999', revision: 0, fields: itemFields(ITEM.roast) });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '項目', places: [], column: null, message: NOT_FOUND('項目') }],
    });
    noChange(gas);
  });

  it('2行以上: 重なっている行（タブと行番号）をすべて知らせ、書かない', () => {
    const gas = setup((s) => patch(s.items, 4, { id: ITEM.roast }));
    const res = call('saveItem', { id: ITEM.roast, revision: 0, fields: itemFields(ITEM.acid) });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '項目',
          places: [
            { row: 2, rowId: ITEM.roast },
            { row: 4, rowId: ITEM.roast },
          ],
          column: 'ID',
          message:
            '保存できませんでした。項目 2行目と4行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」から項目タブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    noChange(gas);
  });

  it('区分け、絞り込み、並べ替えの保存と、区分けの削除も、0行と2行以上で INVALID', () => {
    const gas = setup((s) => {
      patch(s.bands, 4, { id: BAND.light });
      patch(s.filters, 4, { id: FILTER.taste });
      patch(s.sorts, 3, { id: SORT.recommended });
    });
    const bandFields = { item: '焙煎度', name: '浅め', from: 1, to: 2 };
    const filterFields = { label: 'x', target: '味わい', enabled: true };
    const sortFields = { label: 'x', target: '焙煎度', direction: '小さい順', enabled: true };
    const cases: [string, unknown, string][] = [
      ['saveBand', { id: 'r99999999', revision: 0, fields: bandFields }, BAND_TAB],
      ['saveBand', { id: BAND.light, revision: 0, fields: bandFields }, BAND_TAB],
      ['deleteBand', { id: 'r99999999', revision: 0 }, BAND_TAB],
      ['deleteBand', { id: BAND.light, revision: 0 }, BAND_TAB],
      ['saveFilter', { id: 'f99999999', revision: 0, fields: filterFields }, FILTER_TAB],
      ['saveFilter', { id: FILTER.taste, revision: 0, fields: filterFields }, FILTER_TAB],
      ['saveSort', { id: 's99999999', revision: 0, fields: sortFields }, SORT_TAB],
      ['saveSort', { id: SORT.recommended, revision: 0, fields: sortFields }, SORT_TAB],
    ];
    for (const [op, args, tab] of cases) {
      const res = call(op, args);
      expect(res, `${op} ${JSON.stringify(args)}`).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [{ tab }],
      });
    }
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });
});

describe('シナリオ: 読んだ後に別の保存があれば、保存せずに知らせる', () => {
  it('読んだときの更新番号が3で、項目の行の更新番号が4。更新番号3つきで項目の名前を変える操作は、CONFLICT（鍵は行の ID）で、何も変えない', () => {
    const gas = setup((s) => patch(s.items, 3, { revision: 4 }));
    const res = saveItem(ITEM.acid, { name: '酸の強さ' }, 3);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ [ITEM.acid]: 4 });
    expect(writes(gas)).toEqual([]);
    expect(shown(gas, ITEM_TAB, 3, 'name')).toBe('酸味');
  });

  it('区分け、絞り込み、並べ替えの保存と、区分けの削除も、更新番号が違えば CONFLICT。文言は鍵が場所、選択肢は鍵が項目名', () => {
    const gas = setup((s) => {
      patch(s.bands, 3, { revision: 2 });
      patch(s.filters, 2, { revision: 2 });
      patch(s.sorts, 3, { revision: 2 });
      patch(s.texts, 2, { revision: 2 });
      s.options[0]!.revision = 2;
    });
    const cases: [string, unknown, Record<string, number>][] = [
      [
        'saveBand',
        { id: BAND.light, revision: 0, fields: { item: '焙煎度', name: 'x', from: 1, to: 2 } },
        { [BAND.light]: 2 },
      ],
      ['deleteBand', { id: BAND.light, revision: 0 }, { [BAND.light]: 2 }],
      [
        'saveFilter',
        { id: FILTER.taste, revision: 0, fields: { label: 'x', target: '味わい', enabled: true } },
        { [FILTER.taste]: 2 },
      ],
      [
        'saveSort',
        {
          id: SORT.light,
          revision: 0,
          fields: { label: 'x', target: '焙煎度', direction: '小さい順', enabled: true },
        },
        { [SORT.light]: 2 },
      ],
      ['saveText', { place: '見出し', revision: 0, text: 'x' }, { 見出し: 2 }],
      [
        'saveOptions',
        { item: '味わい', revision: 0, options: keep('ナッツ', 'ベリー') },
        { 味わい: 2 },
      ],
    ];
    for (const [op, args, revisions] of cases) {
      const res = call(op, args);
      expect(res, op).toMatchObject({ ok: false, code: 'CONFLICT' });
      expect((res as { currentRevisions: unknown }).currentRevisions, op).toEqual(revisions);
    }
    expect(writes(gas)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 選択肢
// ---------------------------------------------------------------------------

describe('シナリオ: 選択式の項目の選択肢を並べ替えられる', () => {
  it('味わいの選択肢を「ビター」「ナッツ」「フルーティ」の順に保存すると、選択肢タブの味わいの列がその順になる。列の更新番号が 1 上がる', () => {
    const gas = setup(tasteOptions);
    const res = saveOptions('味わい', keep('ビター', 'ナッツ', 'フルーティ'));
    expect(res).toEqual({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(optionValues(gas, '味わい')).toEqual(['ビター', 'ナッツ', 'フルーティ']);
    expect(optionRevision(gas, '味わい')).toBe('1');
    // ほかの列は変わらない。豆の行も書き換えない
    expect(optionValues(gas, '産地')).toEqual(['ブラジル']);
    expect(optionRevision(gas, '産地')).toBe('0');
    expect(writtenTabs(gas)).toEqual(['選択肢']);
  });
});

describe('シナリオ: 選択式の項目の選択肢の名前を変えられる', () => {
  const renameNuts = () =>
    saveOptions('味わい', [
      { name: '香ばしい', previousName: 'ナッツ' },
      { name: 'フルーティ', previousName: 'フルーティ' },
      { name: 'ビター', previousName: 'ビター' },
    ]);

  it('選択肢タブの味わいの列の「ナッツ」が「香ばしい」になり、ほかの選択肢と順番は変わらない', () => {
    const gas = setup(tasteOptions);
    expect(renameNuts()).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(optionValues(gas, '味わい')).toEqual(['香ばしい', 'フルーティ', 'ビター']);
  });

  it('「ナッツ」を持つ豆の項目の値も「香ばしい」になり、書き換えた豆の行の更新番号が上がる。rewrittenTabs は豆', () => {
    const gas = setup(tasteOptions);
    expect(renameNuts()).toMatchObject({ ok: true, data: { rewrittenTabs: ['豆'] } });
    expect(beanValues(gas, 2)).toEqual({
      [ITEM.roast]: 4,
      [ITEM.acid]: 3,
      [ITEM.taste]: ['香ばしい', 'ビター'],
    });
    expect(beanValues(gas, 4)).toEqual({
      [ITEM.roast]: 4,
      [ITEM.acid]: 3,
      [ITEM.taste]: ['香ばしい'],
    });
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('1');
    expect(shown(gas, BEAN_TAB, 4, 'revision')).toBe('1');
    // 「ナッツ」を持たない豆は書き換えない
    expect(beanValues(gas, 3)).toEqual({
      [ITEM.roast]: 4,
      [ITEM.acid]: 3,
      [ITEM.taste]: ['フルーティ'],
    });
    expect(shown(gas, BEAN_TAB, 3, 'revision')).toBe('0');
    expect(shown(gas, BEAN_TAB, 5, 'revision')).toBe('0');
  });

  it('豆の更新番号は照合せず、今の更新番号に 1 を足す。表示オフ、取扱終了の豆も書き換える', () => {
    const gas = setup((s) => {
      tasteOptions(s);
      patch(s.products, 2, { revision: 5 });
      patch(s.products, 4, { discontinued: true, visible: false });
    });
    renameNuts();
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('6');
    expect(beanValues(gas, 4)[ITEM.taste]).toEqual(['香ばしい']);
    expect(shown(gas, BEAN_TAB, 4, 'revision')).toBe('1');
  });

  it('名前の変更の後に、公開の検証の誤りは出ない（豆の値が候補にあるまま）', () => {
    setup(tasteOptions);
    renameNuts();
    const sheets = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(validateMenu(sheets)).toEqual([]);
  });

  it('豆の行を、列を書き換える前に、同じロックの中で書き、flush してからロックを外す', () => {
    const gas = setup(tasteOptions);
    renameNuts();
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const flushAt = ev.indexOf('flush');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(ev.indexOf('lock:releaseLock'));
    expect(writtenTabs(gas)).toEqual(['豆', '選択肢']);
  });

  it('選択式の項目でない名前（段階評価の項目名など）の保存は、選択肢タブに列がないので INVALID（保存先が0行）', () => {
    const gas = setup();
    expect(saveOptions('焙煎度', [])).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '選択肢', places: [], column: null, message: NOT_FOUND('選択肢') }],
    });
    noChange(gas);
  });
});

describe('シナリオ: 選択式の項目の選択肢を削除できる', () => {
  const removeFruity = () => saveOptions('味わい', keep('ナッツ', 'ビター'));

  it('「フルーティ」を削除すると、選択肢タブの味わいの列が「ナッツ」「ビター」になり、下のセルは空になる', () => {
    const gas = setup(tasteOptions);
    expect(removeFruity()).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ', 'ビター']);
    expect(gas.tab(OPTION_TAB)!.display(5, optionCol(gas, '味わい'))).toBe('');
  });

  it('「フルーティ」を持つ豆の項目の値から「フルーティ」が外れ、書き換えた豆の行の更新番号が上がる。rewrittenTabs は豆', () => {
    const gas = setup(tasteOptions);
    expect(removeFruity()).toMatchObject({ ok: true, data: { rewrittenTabs: ['豆'] } });
    expect((beanValues(gas, 3)[ITEM.taste] as string[] | undefined) ?? []).toEqual([]);
    expect(shown(gas, BEAN_TAB, 3, 'revision')).toBe('1');
    // 「フルーティ」を持たない豆の値と更新番号は変わらない
    expect(beanValues(gas, 2)[ITEM.taste]).toEqual(['ナッツ', 'ビター']);
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('0');
  });

  it('単一選択の項目の候補を消して値が空になった豆も、公開の検証の誤りにならない', () => {
    const gas = setup(tasteOptions);
    expect(saveOptions('産地', [])).toMatchObject({ ok: true, data: { rewrittenTabs: ['豆'] } });
    expect((beanValues(gas, 5)[ITEM.origin] as string[] | undefined) ?? []).toEqual([]);
    const sheets = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(validateMenu(sheets)).toEqual([]);
  });

  it('消した候補も名前を変えた候補もない保存（並べ替えだけ）は、豆タブを書かない', () => {
    const gas = setup(tasteOptions);
    saveOptions('味わい', keep('ビター', 'ナッツ', 'フルーティ'));
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
  });

  it('豆の項目の値が JSON として読めない豆は、書き換えず、何も書かずに INVALID（項目の値が JSON の形になっていません）', () => {
    const gas = setup((s) => {
      tasteOptions(s);
      patch(s.products, 3, { valuesText: '{壊れた' });
    });
    const res = removeFruity();
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    const errors = (res as { errors: { tab: string; column: string; message: string }[] }).errors;
    expect(
      errors.some(
        (e) =>
          e.tab === '豆' &&
          e.column === '項目の値' &&
          e.message.includes('項目の値が JSON の形になっていません'),
      ),
    ).toBe(true);
    expect(writes(gas)).toEqual([]);
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ', 'フルーティ', 'ビター']);
  });
});

describe('シナリオ: 選択式の項目の選択肢を、豆の編集の画面からその場で足せる', () => {
  it('味わいに「ナッツ」を足す操作を送ると、選択肢タブの味わいの列に「ナッツ」が足される。豆タブは書かない', () => {
    const gas = setup((s) => {
      s.options[0]!.options = [{ value: 'ベリー', row: 3 }];
    });
    const res = saveOptions('味わい', [...keep('ベリー'), { name: 'ナッツ', previousName: null }]);
    expect(res).toEqual({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(optionValues(gas, '味わい')).toEqual(['ベリー', 'ナッツ']);
    expect(writtenTabs(gas)).toEqual(['選択肢']);
  });

  it('候補が0件の列にも足せる', () => {
    const gas = setup((s) => {
      s.options[0]!.options = [];
    });
    expect(saveOptions('味わい', [{ name: 'ナッツ', previousName: null }]).ok).toBe(true);
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ']);
  });
});

describe('選択肢の保存の検証と書き方', () => {
  it('同じ候補が2つあれば INVALID（選択肢の候補の重なり。column は項目名）。何も書かず、ロックも取らない', () => {
    const gas = setup(tasteOptions);
    const res = saveOptions('味わい', [...keep('ナッツ'), { name: 'ナッツ', previousName: null }]);
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '選択肢', column: '味わい' }],
    });
    noChange(gas);
  });

  it("候補は、数式や日付にならないように、先頭に ' を付けた文字として書く", () => {
    const gas = setup(tasteOptions);
    saveOptions('味わい', [...keep('ナッツ'), { name: '=1+1', previousName: null }]);
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).not.toContain('=1+1');
  });

  it('選択肢タブの1行目に同じ項目名が2列あれば、保存先を決められないので INVALID（places は重なる列の1行目）。書かない', () => {
    const gas = setup((s) => {
      s.options.push({
        item: '味わい',
        columnNumber: 3,
        options: [],
        revision: 0,
        revisionNotNumber: false,
      });
    });
    const res = saveOptions('味わい', keep('ナッツ'));
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '選択肢',
          column: '項目名',
          places: [{ row: 1 }, { row: 1 }],
          message:
            '保存できませんでした。選択肢 1行目の項目名『味わい』が重なっています。PC でスプレッドシートの「非表示のシートを表示」から選択肢タブを開き、増えた方の列を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 項目の属性、区分け、絞り込み、並べ替え、文言
// ---------------------------------------------------------------------------

describe('シナリオ: 項目の属性を変えて保存できる', () => {
  it('「焙煎度」の段階の数、両端の名前、表示のしかた、グループ、カードと詳細に出すかを変えて保存すると、行に送った内容が書かれ、更新番号が 1 上がる', () => {
    const gas = setup();
    const res = saveItem(ITEM.roast, {
      levels: 8,
      endLow: '浅い',
      endHigh: '深い',
      display: 'バー',
      group: 'ロースト',
      onCard: false,
      onDetail: false,
    });
    expect(res).toEqual({ ok: true, data: { id: ITEM.roast, revision: 1, rewrittenTabs: [] } });
    expect(raw(gas, ITEM_TAB, 2, 'levels')).toBe(8);
    expect(shown(gas, ITEM_TAB, 2, 'endLow')).toBe('浅い');
    expect(shown(gas, ITEM_TAB, 2, 'endHigh')).toBe('深い');
    expect(shown(gas, ITEM_TAB, 2, 'display')).toBe('バー');
    expect(shown(gas, ITEM_TAB, 2, 'group')).toBe('ロースト');
    expect(raw(gas, ITEM_TAB, 2, 'onCard')).toBe(false);
    expect(raw(gas, ITEM_TAB, 2, 'onDetail')).toBe(false);
    expect(shown(gas, ITEM_TAB, 2, 'revision')).toBe('1');
    expect(shown(gas, ITEM_TAB, 2, 'name')).toBe('焙煎度');
    // ほかの行は変わらない
    expect(shown(gas, ITEM_TAB, 3, 'revision')).toBe('0');
  });

  it('内容は下書きのままで、公開するまでアプリには出ない（_公開データ を書かない）', () => {
    const gas = setup();
    saveItem(ITEM.roast, { endLow: '浅い' });
    expect(writtenTabs(gas)).toEqual(['項目']);
    expect(writtenTabs(gas)).not.toContain('_公開データ');
  });

  it('保存する行に関わらない誤り（ほかの行の前からある誤り）は、保存を止めない', () => {
    const gas = setup((s) => patch(s.items, 3, { levels: null }));
    expect(saveItem(ITEM.roast, { endLow: '浅い' }).ok).toBe(true);
    expect(shown(gas, ITEM_TAB, 2, 'endLow')).toBe('浅い');
  });

  it("項目名と説明の文字は、数式や日付にならないように、先頭に ' を付けた文字として書く", () => {
    const gas = setup();
    saveItem(ITEM.organic, { name: '=1+1', endLow: '2026/11/28' });
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).toContain("'2026/11/28");
    expect(sent).not.toContain('=1+1');
  });

  it('グループの欄の保存（別のグループに移す）は、その項目の行だけを書き、ほかのタブは書かない', () => {
    const gas = setup();
    expect(saveItem(ITEM.acid, { group: '別の味' })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(shown(gas, ITEM_TAB, 3, 'group')).toBe('別の味');
    expect(writtenTabs(gas)).toEqual(['項目']);
  });
});

describe('シナリオ: 区分け、絞り込み、並べ替え、文言を保存できる', () => {
  it('区分けを追加、編集できる。新しい行は区分けの形の ID を振り、最後の行に足す', () => {
    const gas = setup();
    const edited = call('saveBand', {
      id: BAND.light,
      revision: 0,
      fields: { item: '焙煎度', name: '浅い', from: 1, to: 3 },
    });
    expect(edited).toEqual({ ok: true, data: { id: BAND.light, revision: 1, rewrittenTabs: [] } });
    expect(shown(gas, BAND_TAB, 3, 'name')).toBe('浅い');
    expect(raw(gas, BAND_TAB, 3, 'to')).toBe(3);
    const added = call('saveBand', {
      id: null,
      revision: null,
      fields: { item: '焙煎度', name: '中', from: 3, to: 4 },
    });
    const data = (added as { data: SaveRowData }).data;
    expect(data.id).toMatch(ID_PATTERN('r'));
    expect(data.revision).toBe(1);
    expect(shown(gas, BAND_TAB, 5, 'id')).toBe(data.id);
    expect(shown(gas, BAND_TAB, 5, 'name')).toBe('中');
    expect(writtenTabs(gas)).toEqual(['区分け']);
  });

  it('絞り込みを追加、編集できる。「使う」の切り替えもできる', () => {
    const gas = setup();
    const toggled = call('saveFilter', {
      id: FILTER.taste,
      revision: 0,
      fields: { label: '味わい', target: '味わい', enabled: false },
    });
    expect(toggled).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(raw(gas, FILTER_TAB, 2, 'enabled')).toBe(false);
    const added = call('saveFilter', {
      id: null,
      revision: null,
      fields: { label: '産地', target: '産地', enabled: true },
    });
    const data = (added as { data: SaveRowData }).data;
    expect(data.id).toMatch(ID_PATTERN('f'));
    expect(shown(gas, FILTER_TAB, 5, 'target')).toBe('産地');
    expect(writtenTabs(gas)).toEqual(['絞り込み']);
  });

  it('並べ替えを追加、編集できる', () => {
    const gas = setup();
    const edited = call('saveSort', {
      id: SORT.light,
      revision: 0,
      fields: { label: '浅煎りが先', target: '焙煎度', direction: '小さい順', enabled: false },
    });
    expect(edited).toMatchObject({ ok: true, data: { revision: 1 } });
    expect(shown(gas, SORT_TAB, 3, 'label')).toBe('浅煎りが先');
    expect(raw(gas, SORT_TAB, 3, 'enabled')).toBe(false);
    const added = call('saveSort', {
      id: null,
      revision: null,
      fields: { label: '深煎りから', target: '焙煎度', direction: '大きい順', enabled: true },
    });
    expect((added as { data: SaveRowData }).data.id).toMatch(ID_PATTERN('s'));
    expect(shown(gas, SORT_TAB, 5, 'direction')).toBe('大きい順');
    expect(writtenTabs(gas)).toEqual(['並べ替え']);
  });

  it('文言を、場所で探して保存できる。更新番号が 1 上がり、ほかの場所は変わらない', () => {
    const gas = setup();
    expect(
      call('saveText', { place: 'タグライン', revision: 0, text: '新しいタグライン' }),
    ).toEqual({
      ok: true,
      data: { revision: 1 },
    });
    expect(shown(gas, TEXT_TAB, 3, 'text')).toBe('新しいタグライン');
    expect(shown(gas, TEXT_TAB, 3, 'revision')).toBe('1');
    expect(shown(gas, TEXT_TAB, 2, 'text')).toBe('COFFEE MENU');
    expect(shown(gas, TEXT_TAB, 2, 'revision')).toBe('0');
    expect(writtenTabs(gas)).toEqual(['文言']);
  });

  it('文言を空にして保存できる（既定の文言を使う）', () => {
    const gas = setup();
    expect(call('saveText', { place: '見出し', revision: 0, text: '' })).toMatchObject({
      ok: true,
      data: { revision: 1 },
    });
    expect(shown(gas, TEXT_TAB, 2, 'text')).toBe('');
  });

  it("文言と、絞り込み、並べ替えの名前は、数式や日付にならないように、先頭に ' を付けた文字として書く", () => {
    const gas = setup();
    call('saveText', { place: '見出し', revision: 0, text: '=1+1' });
    call('saveFilter', {
      id: FILTER.taste,
      revision: 0,
      fields: { label: '+81', target: '味わい', enabled: true },
    });
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).toContain("'+81");
  });

  it('文言の場所が0行なら INVALID（places が空）、2行以上なら重なる行をすべて知らせる。書かない', () => {
    const gas = setup((s) => patch(s.texts, 4, { place: '見出し' }));
    expect(call('saveText', { place: '完了の文', revision: 0, text: 'x' })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '文言', places: [], column: null, message: NOT_FOUND('文言') }],
    });
    expect(call('saveText', { place: '見出し', revision: 0, text: 'x' })).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '文言', places: [{ row: 2 }, { row: 4 }], column: '場所' }],
    });
    noChange(gas);
  });

  it('区分けの行を削除できる。ほかの区分けの行は変わらない。rewrittenTabs などの欄はなく、id だけを返す', () => {
    const gas = setup();
    expect(call('deleteBand', { id: BAND.light, revision: 0 })).toEqual({
      ok: true,
      data: { id: BAND.light },
    });
    expect(display().bands.map((b) => b.id)).toEqual([BAND.dark]);
    expect(shown(gas, BAND_TAB, 3, 'name')).toBe('深め');
    expect(shown(gas, BAND_TAB, 3, 'revision')).toBe('0');
    expect(writtenTabs(gas)).not.toContain(ITEM_TAB);
  });

  it('保存する区分けの行の誤り（区分けの名前が空など）は INVALID で、書かない', () => {
    const gas = setup();
    const res = call('saveBand', {
      id: BAND.light,
      revision: 0,
      fields: { item: '焙煎度', name: '', from: 1, to: 2 },
    });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '区分け' }] });
    noChange(gas);
  });
});

describe('シナリオ: 絞り込みに、対象の候補にない値は指定できない', () => {
  it('項目タブにない項目名を絞り込みの対象にする保存は、入力の誤り（INVALID。column は対象）で拒否し、どのタブも変えない', () => {
    const gas = setup();
    for (const args of [
      { id: null, revision: null, fields: { label: 'x', target: '焙煎', enabled: true } },
      { id: FILTER.taste, revision: 0, fields: { label: '味わい', target: '焙煎', enabled: true } },
    ]) {
      const res = call('saveFilter', args);
      expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '絞り込み' }] });
      expect((res as { errors: { message: string }[] }).errors[0]!.message).toContain(
        '対象『焙煎』が見つかりません',
      );
    }
    noChange(gas);
  });

  it('候補は、グループの名前、有無と選択式の項目名、段階評価の項目名（区分けがあるもの）。区分けのない段階評価の項目を使う絞り込みは、区分けがないと拒否する', () => {
    const gas = setup();
    expect(
      call('saveFilter', {
        id: null,
        revision: null,
        fields: { label: '産地', target: '産地', enabled: true },
      }).ok,
    ).toBe(true);
    expect(
      call('saveFilter', {
        id: null,
        revision: null,
        fields: { label: '味', target: '味のバランス', enabled: true },
      }).ok,
    ).toBe(true);
    const res = call('saveFilter', {
      id: null,
      revision: null,
      fields: { label: '酸味', target: '酸味', enabled: true },
    });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect((res as { errors: { message: string }[] }).errors[0]!.message).toContain(
      '対象『酸味』に区分けがありません',
    );
    expect(writtenTabs(gas)).toEqual(['絞り込み']);
  });
});

describe('シナリオ: 並べ替えに、対象の候補にない値は指定できない', () => {
  it('項目タブにない項目名を並べ替えの対象にする保存は、入力の誤り（INVALID）で拒否し、どのタブも変えない', () => {
    const gas = setup();
    const res = call('saveSort', {
      id: null,
      revision: null,
      fields: { label: 'x', target: '焙煎', direction: '小さい順', enabled: true },
    });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '並べ替え' }] });
    noChange(gas);
  });

  it('段階評価でない項目（味わい）も、対象にできない', () => {
    const gas = setup();
    const res = call('saveSort', {
      id: SORT.light,
      revision: 0,
      fields: { label: '浅煎りから', target: '味わい', direction: '小さい順', enabled: true },
    });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '並べ替え' }] });
    expect((res as { errors: { message: string }[] }).errors[0]!.message).toContain(
      '対象『味わい』',
    );
    noChange(gas);
  });
});

describe('シナリオ: 組み込みの候補は、項目タブにない名前でも指定できる', () => {
  it('項目タブにない「デカフェ」を絞り込みに、「新着」を並べ替えに指定すると、保存される', () => {
    const gas = setup();
    expect(
      call('saveFilter', {
        id: null,
        revision: null,
        fields: { label: 'デカフェのみ', target: 'デカフェ', enabled: true },
      }),
    ).toMatchObject({ ok: true });
    expect(
      call('saveSort', {
        id: null,
        revision: null,
        fields: { label: 'NEW を先に', target: '新着', direction: '大きい順', enabled: true },
      }),
    ).toMatchObject({ ok: true });
    expect(shown(gas, FILTER_TAB, 5, 'target')).toBe('デカフェ');
    expect(shown(gas, SORT_TAB, 5, 'target')).toBe('新着');
  });

  it('組み込みの候補（カテゴリ、お気に入り、価格、おすすめ順）も指定できる', () => {
    setup();
    for (const target of ['カテゴリ', 'お気に入り']) {
      expect(
        call('saveFilter', {
          id: null,
          revision: null,
          fields: { label: target, target, enabled: true },
        }).ok,
        target,
      ).toBe(true);
    }
    expect(
      call('saveSort', {
        id: null,
        revision: null,
        fields: { label: '安い順', target: '価格', direction: '小さい順', enabled: true },
      }).ok,
    ).toBe(true);
    expect(
      call('saveSort', {
        id: null,
        revision: null,
        fields: { label: 'おすすめ', target: 'おすすめ順', direction: '', enabled: true },
      }).ok,
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 読み込み、豆タブとの関係
// ---------------------------------------------------------------------------

describe('getDisplaySettings', () => {
  it('項目、選択肢の列、区分け、絞り込み、並べ替え、文言を1回で返す（豆は返さない）', () => {
    setup();
    const res = call('getDisplaySettings', {});
    expect(res.ok).toBe(true);
    const data = (res as { data: Display }).data;
    expect(Object.keys(data).sort()).toEqual([
      'bands',
      'filters',
      'items',
      'optionColumns',
      'sorts',
      'texts',
    ]);
    expect(data.items.map((i) => i.name)).toEqual([
      '焙煎度',
      '酸味',
      '味わい',
      '産地',
      'オーガニック',
    ]);
    expect(data.items[0]).toMatchObject({
      id: ITEM.roast,
      kind: '段階評価',
      levels: 7,
      revision: 0,
    });
    expect(data.optionColumns).toEqual([
      { item: '味わい', options: ['ナッツ', 'ベリー'], revision: 0 },
      { item: '産地', options: ['ブラジル'], revision: 0 },
    ]);
    expect(data.bands.map((b) => b.id)).toEqual([BAND.light, BAND.dark]);
    expect(data.filters.map((f) => f.id)).toEqual([FILTER.taste, FILTER.roast]);
    expect(data.sorts.map((s) => s.id)).toEqual([SORT.recommended, SORT.light, SORT.cheap]);
    expect(data.texts.map((t) => t.place)).toEqual(['見出し', 'タグライン', '注文ボタン']);
  });

  it('空の ID に、それぞれのタブの形の ID を振ってから返し、すでにある ID は変えない', () => {
    const gas = setup((s) => {
      patch(s.items, 3, { id: '' });
      patch(s.bands, 3, { id: '' });
      patch(s.filters, 4, { id: '' });
      patch(s.sorts, 2, { id: '' });
    });
    const data = display();
    expect(data.items[1]!.id).toMatch(ID_PATTERN('i'));
    expect(data.bands[0]!.id).toMatch(ID_PATTERN('r'));
    expect(data.filters[1]!.id).toMatch(ID_PATTERN('f'));
    expect(data.sorts[0]!.id).toMatch(ID_PATTERN('s'));
    expect(data.items[0]!.id).toBe(ITEM.roast);
    expect(shown(gas, ITEM_TAB, 3, 'id')).toBe(data.items[1]!.id);
  });

  it('空の ID を振るためのロックが取れなければ BUSY。空の ID がなければ、ロックを取らず、何も書かない', () => {
    const gas = setup((s) => patch(s.bands, 3, { id: '' }));
    gas.config.lockAcquired = false;
    expect(call('getDisplaySettings', {})).toMatchObject({ ok: false, code: 'BUSY' });
    expect(writes(gas)).toEqual([]);
    const clean = setup();
    expect(call('getDisplaySettings', {}).ok).toBe(true);
    noChange(clean);
  });
});

describe('シナリオ: 項目を足しても豆タブの列は変わらない', () => {
  it('豆タブに豆がある状態で項目を1つ足すと、豆タブの列の数と見出しは変わらず、豆タブに書かない。listProducts の項目と選択肢の列に、足した項目が入る', () => {
    const gas = setup();
    const headers = gas.tab(BEAN_TAB)!.displayRow(1, 26);
    const maxColumns = SpreadsheetApp.getActive()!.getSheetByName(BEAN_TAB)!.getMaxColumns();
    const res = newItem({ name: '風味', kind: '選択式（複数選択）' });
    expect(res.ok).toBe(true);
    expect(gas.tab(BEAN_TAB)!.displayRow(1, 26)).toEqual(headers);
    expect(SpreadsheetApp.getActive()!.getSheetByName(BEAN_TAB)!.getMaxColumns()).toBe(maxColumns);
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
    const listed = call('listProducts', {});
    expect(listed.ok).toBe(true);
    const data = (listed as { data: { items: ItemRow[]; optionColumns: OptionColumn[] } }).data;
    expect(data.items.map((i) => i.name)).toContain('風味');
    expect(data.optionColumns.map((c) => c.item)).toContain('風味');
  });
});

// ---------------------------------------------------------------------------
// 並び替え
// ---------------------------------------------------------------------------

describe('reorderRows（tab が項目、区分け、絞り込み、並べ替え）', () => {
  const cases: [string, () => { id: string; revision: number }[]][] = [
    [ITEM_TAB, () => display().items],
    [BAND_TAB, () => display().bands],
    [FILTER_TAB, () => display().filters],
    [SORT_TAB, () => display().sorts],
  ];

  it.each(cases)(
    '%s: 全行の ID と更新番号がすべて一致するときだけ並び替え、更新番号は上げない',
    (tab, rows) => {
      const gas = setup((s) => {
        patch(s.items, 3, { revision: 5 });
        patch(s.bands, 4, { revision: 5 });
        patch(s.filters, 4, { revision: 5 });
        patch(s.sorts, 3, { revision: 5 });
      });
      const before = targetsOf(rows());
      const positions = idsOnSheet(gas, tab).map((p) => p.row);
      const after = before.map((t) => t.id).reverse();
      expect(call('reorderRows', { tab, before, after })).toEqual({
        ok: true,
        data: { order: after },
      });
      expect(idsOnSheet(gas, tab)).toEqual(positions.map((row, i) => ({ row, id: after[i]! })));
      // 更新番号は、行と一緒に動き、上がらない
      for (const { row, id } of idsOnSheet(gas, tab)) {
        expect(shown(gas, tab, row, 'revision'), `${id}`).toBe(
          String(before.find((t) => t.id === id)!.revision),
        );
      }
      expect(writtenTabs(gas)).toEqual([tab]);
    },
  );

  it.each(cases)(
    '%s: 並びか更新番号が違えば、並び替えず CONFLICT。currentRevisions の鍵は行の ID',
    (tab, rows) => {
      const gas = setup((s) => {
        patch(s.items, 3, { revision: 2 });
        patch(s.bands, 4, { revision: 2 });
        patch(s.filters, 4, { revision: 2 });
        patch(s.sorts, 3, { revision: 2 });
      });
      const current = rows();
      const before = targetsOf(current).map((t) => ({ ...t, revision: 0 }));
      const res = call('reorderRows', { tab, before, after: before.map((t) => t.id).reverse() });
      expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
      expect((res as { currentRevisions: Record<string, number> }).currentRevisions).toEqual(
        Object.fromEntries(current.map((r) => [r.id, r.revision])),
      );
      expect(writes(gas)).toEqual([]);
    },
  );

  it('after が before の ID と同じ集合でなければ BAD_REQUEST。何も書かない', () => {
    const gas = setup();
    const before = targetsOf(display().items);
    for (const after of [[ITEM.roast], [...before.map((t) => t.id).slice(1), 'i99999999']]) {
      expect(call('reorderRows', { tab: ITEM_TAB, before, after })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(writes(gas)).toEqual([]);
  });

  it('今のタブに ID の重なった行があれば、並び替えず INVALID で重なった行を知らせる', () => {
    const gas = setup((s) => patch(s.items, 4, { id: ITEM.roast }));
    const before = display().items.map((i) => ({ id: i.id, revision: i.revision }));
    const res = call('reorderRows', {
      tab: ITEM_TAB,
      before,
      after: before.map((t) => t.id).reverse(),
    });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '項目', places: [{ row: 2 }, { row: 4 }], column: 'ID' }],
    });
    expect(writes(gas)).toEqual([]);
  });

  it('項目の並び替えは、選択肢タブ（列の並び）を書かない', () => {
    const gas = setup();
    const before = targetsOf(display().items);
    call('reorderRows', { tab: ITEM_TAB, before, after: before.map((t) => t.id).reverse() });
    expect(writtenTabs(gas)).not.toContain(OPTION_TAB);
  });
});

// ---------------------------------------------------------------------------
// ロック、入力の形、振り分け
// ---------------------------------------------------------------------------

describe('ロックが取れなければ、どの保存も、何も書かずに BUSY', () => {
  it('saveItem（足す、編集、名前の変更）、saveOptions、renameGroup、saveBand、deleteBand、saveFilter、saveSort、saveText、reorderRows', () => {
    const gas = setup((s) => {
      acidUsedEverywhere(s);
      balanceGroup(s);
      tasteOptions(s);
    });
    const items = display().items;
    const group = targetsOf(items.filter((i) => balanceIds.includes(i.id)));
    const itemTargets = targetsOf(items);
    const fields = itemFields(ITEM.acid);
    gas.config.lockAcquired = false;
    const calls: [string, unknown][] = [
      [
        'saveItem',
        {
          id: null,
          revision: null,
          fields: {
            ...fields,
            name: '風味',
            kind: '選択式（複数選択）',
            levels: null,
            group: '',
            display: 'チップ',
          },
        },
      ],
      ['saveItem', { id: ITEM.acid, revision: 0, fields: { ...fields, onCard: true } }],
      ['saveItem', { id: ITEM.acid, revision: 0, fields: { ...fields, name: '酸の強さ' } }],
      ['saveOptions', { item: '味わい', revision: 0, options: keep('ナッツ', 'ビター') }],
      ['renameGroup', { from: '味のバランス', to: '味の傾向', items: group }],
      [
        'saveBand',
        { id: BAND.light, revision: 0, fields: { item: '焙煎度', name: '浅い', from: 1, to: 2 } },
      ],
      ['deleteBand', { id: BAND.light, revision: 0 }],
      [
        'saveFilter',
        { id: FILTER.taste, revision: 0, fields: { label: '味', target: '味わい', enabled: true } },
      ],
      [
        'saveSort',
        {
          id: SORT.light,
          revision: 0,
          fields: { label: '浅', target: '焙煎度', direction: '小さい順', enabled: true },
        },
      ],
      ['saveText', { place: '見出し', revision: 0, text: 'x' }],
      [
        'reorderRows',
        { tab: ITEM_TAB, before: itemTargets, after: itemTargets.map((t) => t.id).reverse() },
      ],
    ];
    for (const [op, args] of calls) {
      expect(call(op, args), op).toMatchObject({ ok: false, code: 'BUSY' });
    }
    expect(writes(gas)).toEqual([]);
  });
});

describe('入力の形（admin(ctx, request) の args）', () => {
  const itemF = {
    name: 'X',
    kind: '有無',
    levels: null,
    endLow: '',
    endHigh: '',
    display: '',
    group: '',
    onCard: false,
    onDetail: true,
  };

  it.each<[string, string, unknown]>([
    ['saveItem', 'args がない', undefined],
    ['saveItem', 'fields がない', { id: ITEM.roast, revision: 0 }],
    ['saveItem', 'id だけ null', { id: null, revision: 0, fields: itemF }],
    ['saveItem', 'revision だけ null', { id: ITEM.roast, revision: null, fields: itemF }],
    ['saveItem', 'name が文字でない', { id: null, revision: null, fields: { ...itemF, name: 1 } }],
    [
      'saveItem',
      'onCard が真偽でない',
      { id: null, revision: null, fields: { ...itemF, onCard: 'true' } },
    ],
    ['saveItem', 'levels が文字', { id: null, revision: null, fields: { ...itemF, levels: '5' } }],
    ['saveOptions', 'item が文字でない', { item: 1, revision: 0, options: [] }],
    ['saveOptions', 'options が配列でない', { item: '味わい', revision: 0, options: 'x' }],
    [
      'saveOptions',
      'options の name が文字でない',
      { item: '味わい', revision: 0, options: [{ name: 1, previousName: null }] },
    ],
    [
      'saveOptions',
      'previousName が文字でも null でもない',
      { item: '味わい', revision: 0, options: [{ name: 'a', previousName: 1 }] },
    ],
    ['saveOptions', 'revision が負', { item: '味わい', revision: -1, options: [] }],
    ['renameGroup', 'from が文字でない', { from: 1, to: 'x', items: [] }],
    ['renameGroup', 'to が文字でない', { from: 'x', to: null, items: [] }],
    ['renameGroup', 'items が配列でない', { from: 'x', to: 'y', items: 'a' }],
    ['renameGroup', 'items の要素の形が違う', { from: 'x', to: 'y', items: [{ id: 'a' }] }],
    [
      'saveBand',
      'item が文字でない',
      { id: null, revision: null, fields: { item: 1, name: 'a', from: 1, to: 2 } },
    ],
    [
      'saveBand',
      'from が文字',
      { id: null, revision: null, fields: { item: 'a', name: 'a', from: '1', to: 2 } },
    ],
    ['deleteBand', 'id が文字でない', { id: 1, revision: 0 }],
    ['deleteBand', 'revision がない', { id: BAND.light }],
    [
      'saveFilter',
      'enabled が真偽でない',
      { id: null, revision: null, fields: { label: 'a', target: 'a', enabled: 1 } },
    ],
    [
      'saveSort',
      'direction が文字でない',
      {
        id: null,
        revision: null,
        fields: { label: 'a', target: 'a', direction: 1, enabled: true },
      },
    ],
    ['saveText', 'text がない', { place: '見出し', revision: 0 }],
    ['saveText', 'place が文字でない', { place: 1, revision: 0, text: 'x' }],
    ['reorderRows', 'before が配列でない（項目）', { tab: ITEM_TAB, before: 'x', after: [] }],
    [
      'reorderRows',
      'after の要素が文字でない（区分け）',
      { tab: BAND_TAB, before: [], after: [1] },
    ],
  ])('%s の %s は BAD_REQUEST。何も書かず、ロックも取らない', (op, _label, args) => {
    const gas = setup();
    expect(call(op, args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    noChange(gas);
  });

  it('更新番号が空のままの項目の行（シートで直接足した）は 0 として読み、保存で 1 になる', () => {
    const gas = setup();
    SpreadsheetApp.getActive()!
      .getSheetByName(ITEM_TAB)!
      .getRange(2, columnOfHeader(gas, ITEM_TAB, headerOf(ITEM_TAB, 'revision')))
      .setValue('');
    expect(saveItem(ITEM.roast, { endLow: '浅い' }, 0)).toMatchObject({
      ok: true,
      data: { revision: 1 },
    });
  });
});

describe('シナリオ: このタスクの操作は、T4-0 の枠組みに載り、操作の一覧にある', () => {
  const OPS = [
    'getDisplaySettings',
    'saveItem',
    'saveOptions',
    'renameGroup',
    'saveBand',
    'deleteBand',
    'saveFilter',
    'saveSort',
    'saveText',
  ];

  it('adminOps に表示設定の9つの操作が入り、どれも admin から呼べる（知らない操作の例外にならない）。reorderRows は前からある', () => {
    expect(mod.adminOps).toEqual(expect.arrayContaining([...OPS, 'reorderRows']));
    setup();
    for (const op of OPS) {
      expect(() => call(op, {}), op).not.toThrow();
    }
  });

  it('返り値は、成功も拒否も JSON にできる', () => {
    setup();
    for (const res of [
      call('getDisplaySettings', {}),
      saveItem(ITEM.roast, { endLow: '浅い' }),
      saveItem(ITEM.roast, { endLow: '浅い' }, 9),
      call('saveItem', {}),
    ]) {
      expect(JSON.parse(JSON.stringify(res))).toEqual(res);
    }
  });
});

describe('既にある項目の種類が選択式のとき、その項目名の選択肢タブの列がなければ列を作る', () => {
  const origin = (s: MenuSheets) => {
    s.options = s.options.filter((c) => c.item !== '産地');
  };

  it('「オーガニック」（有無）を選択式（複数選択）に変える保存の後、選択肢タブに列ができ、rewrittenTabs は選択肢。続く saveOptions が通る', () => {
    const gas = setup();
    expect(optionCol(gas, 'オーガニック')).toBe(0);
    const res = saveItem(ITEM.organic, { kind: '選択式（複数選択）', display: 'チップ' });
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: ['選択肢'] } });
    expect(optionCol(gas, 'オーガニック')).toBeGreaterThan(0);
    const column = display().optionColumns.find((c) => c.item === 'オーガニック')!;
    const saved = saveOptions(
      'オーガニック',
      [{ name: 'あり', previousName: null }],
      column.revision,
    );
    expect(saved).toMatchObject({ ok: true });
    expect(optionValues(gas, 'オーガニック')).toEqual(['あり']);
    expect(writtenTabs(gas)).not.toContain(BEAN_TAB);
  });

  it('シートで直接足した選択式の項目（列がない）を保存すると、列ができる', () => {
    const gas = setup(origin);
    expect(optionCol(gas, '産地')).toBe(0);
    const res = saveItem(ITEM.origin, { onCard: true });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['選択肢'] } });
    expect(optionCol(gas, '産地')).toBeGreaterThan(0);
    expect(optionValues(gas, '産地')).toEqual([]);
  });

  it('列がない選択式の項目の名前を変える保存は、新しい名前の列を作る', () => {
    const gas = setup(origin);
    const res = saveItem(ITEM.origin, { name: '生産地' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['選択肢'] } });
    expect(optionCol(gas, '生産地')).toBeGreaterThan(0);
    expect(optionCol(gas, '産地')).toBe(0);
  });

  it('列が既にある選択式の項目を保存しても、列は増えず、rewrittenTabs は空', () => {
    const gas = setup();
    const before = gas.tab(OPTION_TAB)!.displayRow(1, 30);
    expect(saveItem(ITEM.taste, { onCard: true })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(gas.tab(OPTION_TAB)!.displayRow(1, 30)).toEqual(before);
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it('有無や段階評価のままの項目を保存しても、列は作らない', () => {
    const gas = setup();
    expect(saveItem(ITEM.organic, { onCard: true })).toMatchObject({ data: { rewrittenTabs: [] } });
    expect(saveItem(ITEM.roast, { onCard: false })).toMatchObject({ data: { rewrittenTabs: [] } });
    expect(writtenTabs(gas)).toEqual(['項目']);
  });
});

describe('項目名を、項目のない選択肢タブの列と同じ名前に変える（自分の列を持たない項目は、その列を使い回す。自分の列を持つ項目は、列が重なるので INVALID）', () => {
  const orphan = (s: MenuSheets) => removeRow(s.items, 5);

  it('列のない項目（有無）の名前を、項目のない列「産地」と同じ名前に変える保存は、その列を使い回して通る。列は1つのままで、書き換えない', () => {
    const gas = setup(orphan);
    const before = gas.tab(OPTION_TAB)!.displayRow(1, 30);
    const res = saveItem(ITEM.organic, { name: '産地' });
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(shown(gas, ITEM_TAB, 6, 'name')).toBe('産地');
    expect(gas.tab(OPTION_TAB)!.displayRow(1, 30)).toEqual(before);
    expect(optionValues(gas, '産地')).toEqual(['ブラジル']);
    expect(writtenTabs(gas)).toEqual(['項目']);
  });

  it('列のない選択式の項目の名前を、項目のない列と同じ名前に変える保存も、その列を使い、列を足さない', () => {
    const gas = setup((s) => {
      orphan(s);
      s.options = s.options.filter((c) => c.item !== '味わい');
    });
    const before = gas.tab(OPTION_TAB)!.displayRow(1, 30);
    const res = saveItem(ITEM.taste, { name: '産地' });
    // 絞り込みの対象「味わい」は書き換わるが、選択肢タブは書かない
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['絞り込み'] } });
    expect(gas.tab(OPTION_TAB)!.displayRow(1, 30)).toEqual(before);
    expect(optionValues(gas, '産地')).toEqual(['ブラジル']);
  });

  it('選択式の項目（列あり）の名前を、項目のない列と同じ名前に変える保存も止め、列の名前も書き換えない', () => {
    const gas = setup(orphan);
    const res = saveItem(ITEM.taste, { name: '産地' });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: '選択肢' }] });
    noChange(gas);
    expect(optionCol(gas, '味わい')).toBe(1);
  });

  it('項目を足すときは、同じ名前の列が既にあれば、列を足さずに使い回す。候補は残り、rewrittenTabs は空', () => {
    const gas = setup(orphan);
    const before = gas.tab(OPTION_TAB)!.displayRow(1, 30);
    const res = newItem({ name: '産地', kind: '選択式（単一選択）' });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: [] } });
    expect(gas.tab(OPTION_TAB)!.displayRow(1, 30)).toEqual(before);
    expect(optionValues(gas, '産地')).toEqual(['ブラジル']);
  });
});

describe('ロックの中で読み直していること（読んだ後、ロックを取るまでの間に別の保存があった場合）', () => {
  it('renameGroup: 同じグループに項目が足されたら、CONFLICT。何も書き換えない', () => {
    const gas = setup(balanceGroup);
    const items = targetsOf(display().items.filter((i) => balanceIds.includes(i.id)));
    onBeforeLock(() => {
      setCell(gas, ITEM_TAB, 10, 'id', 'i5x6c7v8b');
      setCell(gas, ITEM_TAB, 10, 'name', '別の処理の項目');
      setCell(gas, ITEM_TAB, 10, 'kind', '段階評価');
      setCell(gas, ITEM_TAB, 10, 'group', '味のバランス');
    });
    const res = call('renameGroup', { from: '味のバランス', to: '味の傾向', items });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(shown(gas, ITEM_TAB, 3, 'group')).toBe('味のバランス');
    expect(shown(gas, ITEM_TAB, 3, 'revision')).toBe('0');
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('味のバランス');
  });

  it('renameGroup: 項目の更新番号が上がっていたら、CONFLICT（鍵は行の ID）。何も書き換えない', () => {
    const gas = setup(balanceGroup);
    const items = targetsOf(display().items.filter((i) => balanceIds.includes(i.id)));
    onBeforeLock(() => setCell(gas, ITEM_TAB, 7, 'revision', 1));
    const res = call('renameGroup', { from: '味のバランス', to: '味の傾向', items });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(
      (res as { currentRevisions: Record<string, number> }).currentRevisions[ITEM_X.sweet],
    ).toBe(1);
    expect(shown(gas, ITEM_TAB, 3, 'group')).toBe('味のバランス');
    expect(shown(gas, FILTER_TAB, 3, 'target')).toBe('味のバランス');
  });

  it('saveOptions: 列の更新番号が上がっていたら、CONFLICT（鍵は項目名）。何も書き換えない', () => {
    const gas = setup(tasteOptions);
    onBeforeLock(() => {
      SpreadsheetApp.getActive()!.getSheetByName(OPTION_TAB)!.getRange(2, 1).setValue(3);
    });
    const res = saveOptions('味わい', [
      { name: '香ばしい', previousName: 'ナッツ' },
      ...keep('フルーティ', 'ビター'),
    ]);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ 味わい: 3 });
    expect(optionValues(gas, '味わい')).toEqual(['ナッツ', 'フルーティ', 'ビター']);
    expect(shown(gas, BEAN_TAB, 2, 'revision')).toBe('0');
  });

  it('saveText: 文言の行が2行になっていたら、INVALID（重なる行をすべて知らせる）。書かない', () => {
    const gas = setup();
    onBeforeLock(() => {
      setCell(gas, TEXT_TAB, 5, 'place', '見出し');
      setCell(gas, TEXT_TAB, 5, 'text', '別の処理');
    });
    const res = call('saveText', { place: '見出し', revision: 0, text: '新しい見出し' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '文言', places: [{ row: 2 }, { row: 5 }], column: '場所' }],
    });
    expect(shown(gas, TEXT_TAB, 2, 'text')).toBe('COFFEE MENU');
    expect(shown(gas, TEXT_TAB, 2, 'revision')).toBe('0');
  });
});

describe('saveOptions: 豆の項目の値が JSON として読めない豆があるときの止め方', () => {
  it('候補を足すか並べ替えるだけの保存は、豆を読まないので止めず、壊れた豆も書き換えない', () => {
    const gas = setup((s) => {
      tasteOptions(s);
      patch(s.products, 3, { valuesText: '{壊れた' });
    });
    const res = saveOptions('味わい', [
      ...keep('ビター', 'ナッツ', 'フルーティ'),
      { name: '新しい', previousName: null },
    ]);
    expect(res).toEqual({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(optionValues(gas, '味わい')).toEqual(['ビター', 'ナッツ', 'フルーティ', '新しい']);
    expect(shown(gas, BEAN_TAB, 3, 'valuesText')).toBe('{壊れた');
    expect(writtenTabs(gas)).toEqual(['選択肢']);
  });
});
