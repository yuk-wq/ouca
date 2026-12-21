// T4-10（#161）。カテゴリと受け取り方法の操作（saveCategory、saveDelivery、reorderRows の tab がカテゴリ、受け取り方法）。
// モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import { CATEGORY, DELIVERY, patch } from '../../../test/helpers/menu-fixtures';
import {
  beanId,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
} from '../../../test/helpers/publish-book';
import { ctxOf, seedRandom } from '../../../test/helpers/sheet-book';
import type { ModuleContext } from '../../loader/contract';
import type { RowTarget, SaveRowData } from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';
import type { CategoryRow, DeliveryRow } from '../../shared/types';
import { ID_FORMAT } from '../sheets/schema';
import { readMenuSheets } from '../../shared/menu/read';
import { validateMenu } from '../../shared/menu/validate';
import { collectRawMenuSheets } from '../publish/collect';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
const CATEGORY_TAB = 'カテゴリ';
const DELIVERY_TAB = '受け取り方法';
const BEAN_TAB = '豆';
const ID_PATTERN = (prefix: string) =>
  new RegExp(`^${prefix}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

type Call = ReturnType<typeof mod.admin>;
const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

function setup(edit: (sheets: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  edit(sheets);
  const gas = bookWith(sheets);
  gas.resetRecords();
  return gas;
}

const col = (gas: Gas, tab: string, header: string) => columnOfHeader(gas, tab, header);
const shown = (gas: Gas, tab: string, row: number, header: string) =>
  cellOf(gas, tab, row, col(gas, tab, header));
const raw = (gas: Gas, tab: string, row: number, header: string) =>
  gas.tab(tab)!.value(row, col(gas, tab, header));
const writes = (gas: Gas) => gas.events.filter((e) => /^sheet:[^:]+:set/.test(e));
const writtenTabs = (gas: Gas) => [...new Set(gas.writtenValues.map((w) => w.tab))].sort();

const settingsData = () => {
  const res = call('getSettings', {});
  if (!res.ok) throw new Error(`getSettings: ${res.code}`);
  return (res as { data: { categories: CategoryRow[]; deliveries: DeliveryRow[] } }).data;
};
const categories = () => settingsData().categories;
const deliveries = () => settingsData().deliveries;

type CategoryFields = Omit<CategoryRow, 'id' | 'revision'>;
type DeliveryFields = Omit<DeliveryRow, 'id' | 'revision'>;
const categoryFields = (id: string, over: Partial<CategoryFields> = {}): CategoryFields => {
  const { id: _id, revision: _revision, ...fields } = categories().find((c) => c.id === id)!;
  return { ...fields, ...over };
};
const deliveryFields = (id: string, over: Partial<DeliveryFields> = {}): DeliveryFields => {
  const { id: _id, revision: _revision, ...fields } = deliveries().find((d) => d.id === id)!;
  return { ...fields, ...over };
};
const saveCategory = (id: string, over: Partial<CategoryFields> = {}, revision = 0) =>
  call('saveCategory', { id, revision, fields: categoryFields(id, over) });
const saveDelivery = (id: string, over: Partial<DeliveryFields> = {}, revision = 0) =>
  call('saveDelivery', { id, revision, fields: deliveryFields(id, over) });
const newCategory = (over: Partial<CategoryFields> = {}) =>
  call('saveCategory', {
    id: null,
    revision: null,
    fields: {
      name: '新しいカテゴリ',
      price100g: 800,
      decaf: false,
      icon: '',
      description: '',
      discontinued: false,
      ...over,
    },
  });
const newDelivery = (over: Partial<DeliveryFields> = {}) =>
  call('saveDelivery', {
    id: null,
    revision: null,
    fields: {
      name: '宅配',
      fee: 500,
      freeShippingFrom: null,
      description: '',
      enabled: true,
      ...over,
    },
  });

const NOT_FOUND = (tab: string) =>
  `保存できませんでした。保存先の行が${tab}タブに見つかりません。画面を再読み込みして、もう一度操作してください。`;

// 豆は 2〜9 行目（8行）。カテゴリは STANDARD（2行目）、SPECIAL（3行目）、LIMITED（4行目）。受け取り方法は手渡し（2行目）、郵送（3行目）
const usesStandard = (rows: number[]) => (s: MenuSheets) => {
  s.products.rows.forEach((_, i) => patch(s.products, i + 2, { category: 'SPECIAL' }));
  for (const r of rows) patch(s.products, r, { category: 'STANDARD' });
};

describe('シナリオ: カテゴリと受け取り方法を保存し、並び替えられる', () => {
  it('カテゴリの行が書き換わり、更新番号が1増え、数と真偽は数と真偽で書かれる。返り値の rewrittenTabs は空', () => {
    const gas = setup();
    const res = saveCategory(CATEGORY.special, {
      price100g: 650,
      decaf: true,
      description: '特別な豆',
    });
    expect(res).toEqual({
      ok: true,
      data: { id: CATEGORY.special, revision: 1, rewrittenTabs: [] },
    });
    expect(raw(gas, CATEGORY_TAB, 3, '100g価格')).toBe(650);
    expect(raw(gas, CATEGORY_TAB, 3, 'デカフェ')).toBe(true);
    expect(raw(gas, CATEGORY_TAB, 3, '取扱終了')).toBe(false);
    expect(shown(gas, CATEGORY_TAB, 3, '説明')).toBe('特別な豆');
    expect(shown(gas, CATEGORY_TAB, 3, '更新番号')).toBe('1');
    // ほかのカテゴリの行は変わらない
    expect(shown(gas, CATEGORY_TAB, 2, '更新番号')).toBe('0');
    expect(shown(gas, CATEGORY_TAB, 2, '100g価格')).toBe('500');
  });

  it('受け取り方法の行が書き換わり、更新番号が1増え、有効を外すこともできる', () => {
    const gas = setup();
    const res = saveDelivery(DELIVERY.post, { fee: 350, enabled: false, description: '追跡あり' });
    expect(res).toEqual({
      ok: true,
      data: { id: DELIVERY.post, revision: 1, rewrittenTabs: [] },
    });
    expect(raw(gas, DELIVERY_TAB, 3, '料金')).toBe(350);
    expect(raw(gas, DELIVERY_TAB, 3, '有効')).toBe(false);
    expect(shown(gas, DELIVERY_TAB, 3, '更新番号')).toBe('1');
    expect(shown(gas, DELIVERY_TAB, 2, '更新番号')).toBe('0');
  });

  it('新しいカテゴリ（id と revision が null）は、タブの形の ID を振って最後の行に足し、更新番号は 1', () => {
    const gas = setup();
    const res = newCategory();
    expect(res.ok).toBe(true);
    const data = (res as { data: SaveRowData }).data;
    expect(data.id).toMatch(ID_PATTERN('c'));
    expect(data.revision).toBe(1);
    expect(data.rewrittenTabs).toEqual([]);
    expect(shown(gas, CATEGORY_TAB, 5, 'ID')).toBe(data.id);
    expect(shown(gas, CATEGORY_TAB, 5, '名前')).toBe('新しいカテゴリ');
    expect(raw(gas, CATEGORY_TAB, 5, '100g価格')).toBe(800);
    expect(shown(gas, CATEGORY_TAB, 5, '更新番号')).toBe('1');
    expect(categories().map((c) => c.id)).toEqual([
      CATEGORY.standard,
      CATEGORY.special,
      CATEGORY.limited,
      data.id,
    ]);
  });

  it('新しい受け取り方法は、タブの形の ID を振って最後の行に足し、更新番号は 1', () => {
    const gas = setup();
    const res = newDelivery();
    expect(res.ok).toBe(true);
    const data = (res as { data: SaveRowData }).data;
    expect(data.id).toMatch(ID_PATTERN('d'));
    expect(data.revision).toBe(1);
    expect(shown(gas, DELIVERY_TAB, 4, 'ID')).toBe(data.id);
    expect(raw(gas, DELIVERY_TAB, 4, '料金')).toBe(500);
    expect(shown(gas, DELIVERY_TAB, 4, '更新番号')).toBe('1');
  });

  it('新しい行の検証の誤りは、振った ID と足す行の番号で知らせ、書かない', () => {
    const gas = setup();
    const res = newCategory({ name: '' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: 'カテゴリ', places: [{ row: 5 }], column: '名前' }],
    });
    const rowId = (res as { errors: { places: { rowId: string }[] }[] }).errors[0]!.places[0]!
      .rowId;
    expect(rowId).toMatch(ID_PATTERN('c'));
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('読んだ後に別の保存があれば、保存せず CONFLICT で、今の更新番号を行の ID を鍵にして返す', () => {
    const gas = setup((s) => {
      patch(s.categories, 3, { revision: 4 });
      patch(s.deliveries, 3, { revision: 2 });
    });
    const c = saveCategory(CATEGORY.special, { price100g: 999 }, 3);
    expect(c).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((c as { currentRevisions: unknown }).currentRevisions).toEqual({
      [CATEGORY.special]: 4,
    });
    const d = saveDelivery(DELIVERY.post, { fee: 999 }, 1);
    expect((d as { currentRevisions: unknown }).currentRevisions).toEqual({ [DELIVERY.post]: 2 });
    expect(writes(gas)).toEqual([]);
    expect(shown(gas, CATEGORY_TAB, 3, '100g価格')).toBe('600');
  });

  it('更新番号が空のままの行（シートで直接足した）は 0 として読み、保存で 1 になる', () => {
    const gas = setup();
    SpreadsheetApp.getActive()!
      .getSheetByName(CATEGORY_TAB)!
      .getRange(3, col(gas, CATEGORY_TAB, '更新番号'))
      .setValue('');
    expect(saveCategory(CATEGORY.special, {}, 0)).toMatchObject({
      ok: true,
      data: { revision: 1 },
    });
  });

  it('ロックが取れなければ、どの保存も並び替えも、何も書かずに BUSY', () => {
    const gas = setup();
    const catTargets = categories().map((c) => ({ id: c.id, revision: c.revision }));
    const catFields = categoryFields(CATEGORY.special);
    const delFields = deliveryFields(DELIVERY.post);
    gas.config.lockAcquired = false;
    for (const res of [
      call('saveCategory', { id: CATEGORY.special, revision: 0, fields: catFields }),
      call('saveCategory', { id: null, revision: null, fields: { ...catFields, name: '別名' } }),
      call('saveDelivery', { id: DELIVERY.post, revision: 0, fields: delFields }),
      call('saveDelivery', { id: null, revision: null, fields: { ...delFields, name: '別便' } }),
      call('reorderRows', {
        tab: CATEGORY_TAB,
        before: catTargets,
        after: catTargets.map((t) => t.id).reverse(),
      }),
    ]) {
      expect(res).toMatchObject({ ok: false, code: 'BUSY' });
    }
    expect(writes(gas)).toEqual([]);
  });

  it('保存は、検証をロックの外で行い、ロックの中で更新番号を読み直し、書き、flush してからロックを外す', () => {
    const gas = setup();
    expect(saveCategory(CATEGORY.special, { price100g: 610 }).ok).toBe(true);
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const flushAt = ev.indexOf('flush');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(ev.indexOf(`read:${CATEGORY_TAB}`)).toBeLessThan(lockAt);
    expect(ev.slice(lockAt, writeAt[0]).includes(`read:${CATEGORY_TAB}`)).toBe(true);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
  });

  it('新しい行の ID を、ロックを取る直前に別の処理が足していたら、重ならない ID で書き、足された行は変えない', () => {
    const gas = setup();
    const taken = 'c0000000z';
    const first = [0, 0, 0, 0, 0, 0, 0, 35.5 / 36];
    let calls = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => first[calls++] ?? 0.5);
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(CATEGORY_TAB)!;
      sheet.getRange(5, col(gas, CATEGORY_TAB, 'ID')).setValue(taken);
      sheet.getRange(5, col(gas, CATEGORY_TAB, '名前')).setValue('別の処理のカテゴリ');
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    const res = newCategory();
    const id = (res as { data: SaveRowData }).data.id;
    expect(id).not.toBe(taken);
    expect(id).toMatch(ID_PATTERN('c'));
    expect(shown(gas, CATEGORY_TAB, 5, 'ID')).toBe(taken);
    expect(shown(gas, CATEGORY_TAB, 5, '名前')).toBe('別の処理のカテゴリ');
    expect(shown(gas, CATEGORY_TAB, 6, 'ID')).toBe(id);
  });

  describe('並び替え', () => {
    const targetsOf = (rows: { id: string; revision: number }[]): RowTarget[] =>
      rows.map((r) => ({ id: r.id, revision: r.revision }));

    it('カテゴリを、全行の ID の並びと各行の更新番号がすべて一致するときだけ並び替え、更新番号は上げない', () => {
      const gas = setup((s) => patch(s.categories, 3, { revision: 5 }));
      const before = targetsOf(categories());
      const after = before.map((t) => t.id).reverse();
      expect(call('reorderRows', { tab: CATEGORY_TAB, before, after })).toEqual({
        ok: true,
        data: { order: after },
      });
      expect([2, 3, 4].map((r) => shown(gas, CATEGORY_TAB, r, 'ID'))).toEqual(after);
      expect([2, 3, 4].map((r) => shown(gas, CATEGORY_TAB, r, '更新番号'))).toEqual([
        '0',
        '5',
        '0',
      ]);
      expect(shown(gas, CATEGORY_TAB, 2, '名前')).toBe('LIMITED');
      expect(shown(gas, CATEGORY_TAB, 2, '取扱終了')).toBe('TRUE');
      expect(writtenTabs(gas)).toEqual([CATEGORY_TAB]);
    });

    it('受け取り方法も並び替える。行の中身（料金、送料無料になる豆代、有効）も一緒に動く', () => {
      const gas = setup((s) => patch(s.deliveries, 3, { freeShippingFrom: 3000, enabled: false }));
      const before = targetsOf(deliveries());
      const after = before.map((t) => t.id).reverse();
      expect(call('reorderRows', { tab: DELIVERY_TAB, before, after }).ok).toBe(true);
      expect(shown(gas, DELIVERY_TAB, 2, 'ID')).toBe(DELIVERY.post);
      expect(shown(gas, DELIVERY_TAB, 2, '送料無料になる豆代')).toBe('3000');
      expect(shown(gas, DELIVERY_TAB, 2, '有効')).toBe('FALSE');
      expect(shown(gas, DELIVERY_TAB, 3, '名前')).toBe('手渡し');
      expect(writtenTabs(gas)).toEqual([DELIVERY_TAB]);
    });

    it('並びか更新番号が違えば、並び替えず CONFLICT。currentRevisions の鍵は行の ID', () => {
      const gas = setup((s) => patch(s.categories, 3, { revision: 2 }));
      const before = targetsOf(categories()).map((t) => ({ ...t, revision: 0 }));
      const res = call('reorderRows', {
        tab: CATEGORY_TAB,
        before,
        after: before.map((t) => t.id).reverse(),
      });
      expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
      expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({
        [CATEGORY.standard]: 0,
        [CATEGORY.special]: 2,
        [CATEGORY.limited]: 0,
      });
      expect(writes(gas)).toEqual([]);
    });

    it('after が before の ID と同じ集合でなければ BAD_REQUEST', () => {
      const gas = setup();
      const before = targetsOf(deliveries());
      for (const after of [
        [DELIVERY.hand],
        [DELIVERY.hand, 'd99999999'],
        [DELIVERY.hand, DELIVERY.hand],
      ]) {
        expect(call('reorderRows', { tab: DELIVERY_TAB, before, after })).toMatchObject({
          ok: false,
          code: 'BAD_REQUEST',
        });
      }
      expect(writes(gas)).toEqual([]);
    });

    it('今のタブに ID の重なった行があれば、並び替えず INVALID で重なった行を知らせる', () => {
      const gas = setup((s) => patch(s.categories, 4, { id: CATEGORY.standard }));
      const before = targetsOf(categories());
      const res = call('reorderRows', {
        tab: CATEGORY_TAB,
        before,
        after: before.map((t) => t.id).reverse(),
      });
      expect(res).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [
          {
            tab: 'カテゴリ',
            places: [
              { row: 2, rowId: CATEGORY.standard },
              { row: 4, rowId: CATEGORY.standard },
            ],
            column: 'ID',
            message:
              '保存できませんでした。カテゴリ 2行目と4行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」からカテゴリタブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
          },
        ],
      });
      expect(writes(gas)).toEqual([]);
    });
  });
});

describe('シナリオ: 保存先のカテゴリの行が0行か2行以上なら、保存せずに知らせる', () => {
  it('0行: places が空で column が null の INVALID。書かず、ロックも取らない', () => {
    const gas = setup();
    const res = call('saveCategory', {
      id: 'c99999999',
      revision: 0,
      fields: categoryFields(CATEGORY.special),
    });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: 'カテゴリ', places: [], column: null, message: NOT_FOUND('カテゴリ') }],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('2行以上: 重なっている行（タブと行番号）をすべて知らせ、書かない', () => {
    const gas = setup((s) => patch(s.categories, 4, { id: CATEGORY.standard }));
    const res = call('saveCategory', {
      id: CATEGORY.standard,
      revision: 0,
      fields: categoryFields(CATEGORY.special),
    });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: 'カテゴリ',
          places: [
            { row: 2, rowId: CATEGORY.standard },
            { row: 4, rowId: CATEGORY.standard },
          ],
          column: 'ID',
          message:
            '保存できませんでした。カテゴリ 2行目と4行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」からカテゴリタブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('受け取り方法も同じ。0行は受け取り方法タブ、2行以上は受け取り方法の重なった行を知らせる', () => {
    const gas = setup((s) => patch(s.deliveries, 3, { id: DELIVERY.hand }));
    const fields = {
      name: '郵送',
      fee: 300,
      freeShippingFrom: null,
      description: '',
      enabled: true,
    };
    expect(call('saveDelivery', { id: 'd99999999', revision: 0, fields })).toMatchObject({
      code: 'INVALID',
      errors: [
        { tab: '受け取り方法', places: [], column: null, message: NOT_FOUND('受け取り方法') },
      ],
    });
    expect(call('saveDelivery', { id: DELIVERY.hand, revision: 0, fields })).toMatchObject({
      code: 'INVALID',
      errors: [
        {
          tab: '受け取り方法',
          places: [
            { row: 2, rowId: DELIVERY.hand },
            { row: 3, rowId: DELIVERY.hand },
          ],
          column: 'ID',
          message:
            '保存できませんでした。受け取り方法 2行目と3行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」から受け取り方法タブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('検証の後でロックを取る前に別の処理が行を複写していたら、ロックの中の確認で見つけて書かない', () => {
    const gas = setup();
    const fields = categoryFields(CATEGORY.special, { price100g: 777 });
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(CATEGORY_TAB)!;
      sheet.getRange(5, col(gas, CATEGORY_TAB, 'ID')).setValue(CATEGORY.special);
      sheet.getRange(5, col(gas, CATEGORY_TAB, '名前')).setValue('複写');
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    gas.resetRecords();
    const res = call('saveCategory', { id: CATEGORY.special, revision: 0, fields });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect(shown(gas, CATEGORY_TAB, 3, '100g価格')).toBe('600');
  });
});

describe('シナリオ: カテゴリの名前を変えると、そのカテゴリを使う豆の行も書き換わる', () => {
  // 豆の 2、4、6 行目が STANDARD。ほかは SPECIAL
  const three = usesStandard([2, 4, 6]);

  it('カテゴリの行と、豆タブの3行のカテゴリが「定番」になり、書き換えた豆の行の更新番号も1上がる。rewrittenTabs は豆', () => {
    const gas = setup(three);
    const res = saveCategory(CATEGORY.standard, { name: '定番' });
    expect(res).toEqual({
      ok: true,
      data: { id: CATEGORY.standard, revision: 1, rewrittenTabs: ['豆'] },
    });
    expect(shown(gas, CATEGORY_TAB, 2, '名前')).toBe('定番');
    for (let r = 2; r <= 9; r++) {
      const renamed = [2, 4, 6].includes(r);
      expect(shown(gas, BEAN_TAB, r, 'カテゴリ'), `${r}行目`).toBe(renamed ? '定番' : 'SPECIAL');
      expect(shown(gas, BEAN_TAB, r, '更新番号'), `${r}行目`).toBe(renamed ? '1' : '0');
    }
  });

  it('豆の更新番号は照合せず、今の更新番号に1を足す。表示、取扱終了の豆も書き換える。豆のほかの欄は変えない', () => {
    const gas = setup((s) => {
      three(s);
      patch(s.products, 4, { revision: 5 });
      patch(s.products, 6, { discontinued: true, visible: false });
    });
    const before = shown(gas, BEAN_TAB, 4, '名前');
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
    expect(shown(gas, BEAN_TAB, 4, '更新番号')).toBe('6');
    expect(shown(gas, BEAN_TAB, 6, 'カテゴリ')).toBe('定番');
    expect(shown(gas, BEAN_TAB, 6, '取扱終了')).toBe('TRUE');
    expect(shown(gas, BEAN_TAB, 4, '名前')).toBe(before);
    expect(shown(gas, BEAN_TAB, 4, '項目の値')).toContain('i2r4t6y8u');
  });

  it('過去の注文（DB、注文明細）は書き換えない', () => {
    const gas = setup(three);
    gas.addTab('DB', [['明細'], ['STANDARD エチオピア 200g']]);
    gas.addTab('注文明細', [['カテゴリ'], ['STANDARD']]);
    gas.resetRecords();
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
    expect(gas.writtenValues.filter((w) => w.tab === 'DB' || w.tab === '注文明細')).toEqual([]);
    expect(gas.tab('DB')!.display(2, 1)).toBe('STANDARD エチオピア 200g');
    expect(gas.tab('注文明細')!.display(2, 1)).toBe('STANDARD');
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB, BEAN_TAB].sort());
  });

  it('名前を変えない保存は、豆タブに書かず、rewrittenTabs は空', () => {
    const gas = setup(three);
    expect(saveCategory(CATEGORY.standard, { price100g: 520 })).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB]);
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('使う豆が0行のカテゴリの名前を変えても、豆タブに書かず、rewrittenTabs は空', () => {
    const gas = setup(usesStandard([]));
    expect(saveCategory(CATEGORY.standard, { name: '定番' })).toMatchObject({
      ok: true,
      data: { revision: 1, rewrittenTabs: [] },
    });
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB]);
  });

  it('別のカテゴリの名前を使う豆は書き換えない。名前の前後の空白は、読み取りと同じに無視して照らす', () => {
    const gas = setup((s) => {
      three(s);
      patch(s.products, 8, { category: ' STANDARD　' });
    });
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
    expect(shown(gas, BEAN_TAB, 8, 'カテゴリ')).toBe('定番');
    expect(shown(gas, BEAN_TAB, 3, 'カテゴリ')).toBe('SPECIAL');
  });

  it('カテゴリの更新番号が違えば、豆タブも書かず CONFLICT', () => {
    const gas = setup((s) => {
      three(s);
      patch(s.categories, 2, { revision: 3 });
    });
    expect(saveCategory(CATEGORY.standard, { name: '定番' }, 2)).toMatchObject({
      code: 'CONFLICT',
    });
    expect(writes(gas)).toEqual([]);
    expect(shown(gas, BEAN_TAB, 2, 'カテゴリ')).toBe('STANDARD');
  });

  it('カテゴリの行と豆の行を、同じロックの中で書き、flush してからロックを外す', () => {
    const gas = setup(three);
    saveCategory(CATEGORY.standard, { name: '定番' });
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const flushAt = ev.indexOf('flush');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
    expect(writeAt.some((i) => ev[i]!.startsWith(`sheet:${BEAN_TAB}:`))).toBe(true);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
  });

  it('ロックを取る直前に別の処理が足した、そのカテゴリを使う豆も、ロックの中で読み直して書き換える', () => {
    const gas = setup(three);
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      const sheet = SpreadsheetApp.getActive()!.getSheetByName(BEAN_TAB)!;
      sheet.getRange(10, col(gas, BEAN_TAB, 'ID')).setValue(beanId(9));
      sheet.getRange(10, col(gas, BEAN_TAB, '名前')).setValue('別の処理の豆');
      sheet.getRange(10, col(gas, BEAN_TAB, 'カテゴリ')).setValue('STANDARD');
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    expect(saveCategory(CATEGORY.standard, { name: '定番' })).toMatchObject({
      data: { rewrittenTabs: ['豆'] },
    });
    expect(shown(gas, BEAN_TAB, 10, 'カテゴリ')).toBe('定番');
    expect(shown(gas, BEAN_TAB, 10, '更新番号')).toBe('1');
  });

  it('新しい名前がほかのカテゴリと同じなら、入力の誤りとして拒否し、豆タブも書かない', () => {
    const gas = setup(three);
    const res = saveCategory(CATEGORY.standard, { name: 'SPECIAL' });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: 'カテゴリ',
          places: [
            { row: 2, rowId: CATEGORY.standard },
            { row: 3, rowId: CATEGORY.special },
          ],
          message: 'カテゴリ 2行目と3行目の名前『SPECIAL』が重なっています',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('書き換えた豆の行の前からある誤り（保存する行でない）は、保存を止めない', () => {
    const gas = setup((s) => {
      three(s);
      patch(s.products, 2, { valuesText: '{}' });
    });
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
    expect(shown(gas, BEAN_TAB, 2, 'カテゴリ')).toBe('定番');
  });
});

describe('カテゴリの名前の変更の例外（レビューの指摘）', () => {
  it('カテゴリの名前を空にする保存は、その行の誤りだけを知らせ、カテゴリが空の豆の誤りを並べない', () => {
    const gas = setup((s) => patch(s.products, 3, { category: '' }));
    const res = saveCategory(CATEGORY.limited, { name: '' });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    if (res.ok || res.code !== 'INVALID') throw new Error('INVALID のはず');
    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors.every((e) => e.tab === CATEGORY_TAB)).toBe(true);
    expect(writes(gas)).toEqual([]);
  });

  it('元の名前が空のカテゴリに名前を付ける保存は、名前の変更として扱わず、カテゴリが空の豆を書き換えない', () => {
    const gas = setup((s) => {
      patch(s.categories, 4, { name: '' });
      patch(s.products, 3, { category: '' });
    });
    const res = saveCategory(CATEGORY.limited, { name: '新カテゴリ' });
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    expect(shown(gas, CATEGORY_TAB, 4, '名前')).toBe('新カテゴリ');
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB]);
    expect(shown(gas, BEAN_TAB, 3, 'カテゴリ')).toBe('');
    expect(shown(gas, BEAN_TAB, 3, '更新番号')).toBe('0');
  });

  it('元の名前と同じ名前のカテゴリがほかにもあるとき、名前を変える保存はカテゴリの行の名前だけを変え、豆タブは書き換えない', () => {
    const gas = setup((s) => {
      usesStandard([2, 4])(s);
      patch(s.categories, 3, { name: 'STANDARD' });
    });
    const res = saveCategory(CATEGORY.standard, { name: '定番' });
    expect(res).toEqual({
      ok: true,
      data: { id: CATEGORY.standard, revision: 1, rewrittenTabs: [] },
    });
    expect(shown(gas, CATEGORY_TAB, 2, '名前')).toBe('定番');
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB]);
    // 保存の後、名前の重なりの誤りは消え、豆は元の名前（もう一方のカテゴリ）を指し続ける
    const sheets = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(validateMenu(sheets).filter((e) => e.tab === 'カテゴリ')).toEqual([]);
    expect(shown(gas, BEAN_TAB, 2, 'カテゴリ')).toBe('STANDARD');
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('豆タブに更新番号の列がないとき、名前の変更は、カテゴリの行も書かずに例外にする', () => {
    const gas = setup(usesStandard([2]));
    SpreadsheetApp.getActive()!
      .getSheetByName(BEAN_TAB)!
      .getRange(1, col(gas, BEAN_TAB, '更新番号'))
      .setValue('メモ');
    gas.resetRecords();
    expect(() => saveCategory(CATEGORY.standard, { name: '定番' })).toThrow();
    expect(gas.writtenValues.filter((w) => w.tab === CATEGORY_TAB)).toEqual([]);
    expect(shown(gas, CATEGORY_TAB, 2, '名前')).toBe('STANDARD');
  });
});

describe('シナリオ: 取扱終了にしていない豆が使っているカテゴリは、取扱終了にできない', () => {
  it('そのカテゴリを取扱終了にして保存すると、使っている豆ごとの入力の誤りとして拒否し、書かず、ロックも取らない', () => {
    const gas = setup(usesStandard([5, 7]));
    const res = saveCategory(CATEGORY.standard, { discontinued: true });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '豆',
          places: [{ row: 5, rowId: beanId(4) }],
          column: 'カテゴリ',
          message: '豆 5行目『ケニア』カテゴリ『STANDARD』は取扱終了です',
        },
        {
          tab: '豆',
          places: [{ row: 7, rowId: beanId(6) }],
          column: 'カテゴリ',
          message: '豆 7行目『ルワンダ』カテゴリ『STANDARD』は取扱終了です',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('使っている豆がすべて取扱終了なら、取扱終了にできる（取扱終了の豆は取扱終了のカテゴリを使ってよい）', () => {
    const gas = setup((s) => {
      usesStandard([5])(s);
      patch(s.products, 5, { discontinued: true, visible: false });
    });
    expect(saveCategory(CATEGORY.standard, { discontinued: true }).ok).toBe(true);
    expect(raw(gas, CATEGORY_TAB, 2, '取扱終了')).toBe(true);
  });

  it('使う豆がないカテゴリは取扱終了にでき、取扱終了を外すこともできる', () => {
    const gas = setup(usesStandard([]));
    expect(saveCategory(CATEGORY.standard, { discontinued: true }).ok).toBe(true);
    expect(raw(gas, CATEGORY_TAB, 2, '取扱終了')).toBe(true);
    expect(saveCategory(CATEGORY.limited, { discontinued: false }).ok).toBe(true);
    expect(raw(gas, CATEGORY_TAB, 4, '取扱終了')).toBe(false);
  });

  it('名前を変えながら取扱終了にする保存も、名前を変えた後の豆で見て、取扱終了にしていない豆が使っていれば拒否する', () => {
    const gas = setup(usesStandard([5]));
    const res = saveCategory(CATEGORY.standard, { name: '定番', discontinued: true });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: '豆', message: '豆 5行目『ケニア』カテゴリ『定番』は取扱終了です' }],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('名前だけを変える保存は、豆の行も同じ名前に書き換わるので、豆のカテゴリの誤りで止まらない', () => {
    setup(usesStandard([5]));
    expect(saveCategory(CATEGORY.standard, { name: '定番' }).ok).toBe(true);
  });

  it('保存するカテゴリの名前を指さない豆の誤り（別のカテゴリを使う豆の誤りなど）は、保存を止めない', () => {
    const gas = setup((s) => {
      usesStandard([5])(s);
      patch(s.products, 3, { valuesText: '{}' });
    });
    expect(saveCategory(CATEGORY.special, { price100g: 610 }).ok).toBe(true);
    expect(shown(gas, CATEGORY_TAB, 3, '100g価格')).toBe('610');
  });
});

describe('取扱終了の誤りで保存を止める条件（errorsToStop の判定）', () => {
  it('取扱終了にしていないカテゴリを使う豆に、カテゴリの列の誤り（カテゴリにない名前）があっても、別のカテゴリの保存は止めない', () => {
    const gas = setup((s) => {
      usesStandard([])(s);
      patch(s.products, 3, { category: '存在しない' });
    });
    expect(saveCategory(CATEGORY.special, { price100g: 610 }).ok).toBe(true);
    expect(shown(gas, CATEGORY_TAB, 3, '100g価格')).toBe('610');
  });

  it('取扱終了にするカテゴリを使う取扱終了の豆に、カテゴリの列でない誤り（取扱終了なのに表示になっている）があっても、止めない', () => {
    const gas = setup((s) => {
      usesStandard([5])(s);
      patch(s.products, 5, { discontinued: true, visible: true });
    });
    expect(saveCategory(CATEGORY.standard, { discontinued: true }).ok).toBe(true);
    expect(raw(gas, CATEGORY_TAB, 2, '取扱終了')).toBe(true);
  });

  it('取扱終了にするカテゴリを使う、取扱終了にしていない豆の誤りは止める（比較用）', () => {
    setup(usesStandard([5]));
    expect(saveCategory(CATEGORY.standard, { discontinued: true })).toMatchObject({
      code: 'INVALID',
    });
  });
});

describe('シナリオ: 受け取り方法の送料無料になる豆代を保存する', () => {
  it('郵送の送料無料になる豆代に 3000 を入れて保存すると、受け取り方法タブに数として書かれる', () => {
    const gas = setup();
    expect(saveDelivery(DELIVERY.post, { freeShippingFrom: 3000 }).ok).toBe(true);
    expect(raw(gas, DELIVERY_TAB, 3, '送料無料になる豆代')).toBe(3000);
    expect(typeof raw(gas, DELIVERY_TAB, 3, '送料無料になる豆代')).toBe('number');
    expect(shown(gas, DELIVERY_TAB, 3, '送料無料になる豆代')).toBe('3000');
  });

  it('0 は常に送料無料として、数の 0 で書き、条件なし（null）の空のセルとは別にする', () => {
    const gas = setup((s) => patch(s.deliveries, 3, { freeShippingFrom: 3000 }));
    expect(saveDelivery(DELIVERY.post, { freeShippingFrom: 0 }).ok).toBe(true);
    expect(raw(gas, DELIVERY_TAB, 3, '送料無料になる豆代')).toBe(0);
    expect(shown(gas, DELIVERY_TAB, 3, '送料無料になる豆代')).toBe('0');
    expect(saveDelivery(DELIVERY.post, { freeShippingFrom: null }, 1).ok).toBe(true);
    expect(raw(gas, DELIVERY_TAB, 3, '送料無料になる豆代') ?? '').toBe('');
    expect(shown(gas, DELIVERY_TAB, 3, '送料無料になる豆代')).toBe('');
  });

  it('読むときも、空のセルは null（条件なし）、0 は 0（常に送料無料）、数は数として返す', () => {
    setup((s) => {
      patch(s.deliveries, 2, { freeShippingFrom: 0 });
      patch(s.deliveries, 3, { freeShippingFrom: null });
    });
    expect(deliveries().map((d) => d.freeShippingFrom)).toEqual([0, null]);
    setup((s) => patch(s.deliveries, 3, { freeShippingFrom: 3000 }));
    expect(deliveries().map((d) => d.freeShippingFrom)).toEqual([null, 3000]);
  });

  it('新しい受け取り方法の条件なしは空のセル、0 は 0 で書く', () => {
    const gas = setup();
    newDelivery({ freeShippingFrom: null });
    newDelivery({ freeShippingFrom: 0, name: '常に無料' });
    expect(raw(gas, DELIVERY_TAB, 4, '送料無料になる豆代') ?? '').toBe('');
    expect(raw(gas, DELIVERY_TAB, 5, '送料無料になる豆代')).toBe(0);
  });

  it.each([-1, 1.5])(
    '送料無料になる豆代が %s の保存は、入力の誤りとして拒否し、書かない',
    (value) => {
      const gas = setup();
      expect(saveDelivery(DELIVERY.post, { freeShippingFrom: value })).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [
          {
            tab: '受け取り方法',
            places: [{ row: 3, rowId: DELIVERY.post }],
            column: '送料無料になる豆代',
            message: '受け取り方法 3行目『郵送』送料無料になる豆代が0以上の整数ではありません',
          },
        ],
      });
      expect(gas.sheetWrites).toEqual([]);
    },
  );

  it('料金が空、名前が空の保存も、その行の誤りとして拒否する', () => {
    setup();
    expect(saveDelivery(DELIVERY.post, { fee: null })).toMatchObject({
      code: 'INVALID',
      errors: [{ message: '受け取り方法 3行目『郵送』料金が空です' }],
    });
    expect(saveDelivery(DELIVERY.post, { name: '' })).toMatchObject({ code: 'INVALID' });
  });

  it('保存した行のほかの受け取り方法の誤り（シートで直接直した）は、保存を止めない', () => {
    setup((s) => patch(s.deliveries, 2, { fee: -5 }));
    expect(saveDelivery(DELIVERY.post, { freeShippingFrom: 3000 }).ok).toBe(true);
  });
});

describe('カテゴリの保存の検証と書き方', () => {
  it('100g価格が空、0未満、小数のカテゴリは拒否する（保存する行の誤り）', () => {
    setup();
    expect(saveCategory(CATEGORY.special, { price100g: null })).toMatchObject({
      code: 'INVALID',
      errors: [{ message: 'カテゴリ 3行目『SPECIAL』100g価格が空です' }],
    });
    for (const price of [-1, 0.5]) {
      expect(saveCategory(CATEGORY.special, { price100g: price })).toMatchObject({
        code: 'INVALID',
        errors: [{ message: 'カテゴリ 3行目『SPECIAL』100g価格が0以上の整数ではありません' }],
      });
    }
  });

  it("名前と説明は、数式や日付にならないように、先頭に ' を付けた文字として書く", () => {
    const gas = setup();
    saveCategory(CATEGORY.special, { name: '=1+1', description: '2026/11/28' });
    const sent = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent).toContain("'=1+1");
    expect(sent).toContain("'2026/11/28");
    expect(sent).not.toContain('=1+1');
    saveDelivery(DELIVERY.post, { name: '+81', description: '=SUM(1)' }, 0);
    const sent2 = gas.writtenValues.flatMap((w) => w.values.flat());
    expect(sent2).toContain("'+81");
    expect(sent2).toContain("'=SUM(1)");
  });
});

describe('入力の形（admin(ctx, request) の args）', () => {
  const catFields = {
    name: 'X',
    price100g: 100,
    decaf: false,
    icon: '',
    description: '',
    discontinued: false,
  };
  const delFields = { name: 'X', fee: 100, freeShippingFrom: null, description: '', enabled: true };

  it.each<[string, unknown]>([
    ['args がない', undefined],
    ['fields がない', { id: CATEGORY.special, revision: 0 }],
    ['fields が null', { id: CATEGORY.special, revision: 0, fields: null }],
    ['id だけ null', { id: null, revision: 0, fields: catFields }],
    ['revision だけ null', { id: CATEGORY.special, revision: null, fields: catFields }],
    ['revision が文字', { id: CATEGORY.special, revision: '0', fields: catFields }],
    ['revision が負', { id: CATEGORY.special, revision: -1, fields: catFields }],
    ['id が数', { id: 5, revision: 0, fields: catFields }],
    ['名前が文字でない', { id: CATEGORY.special, revision: 0, fields: { ...catFields, name: 5 } }],
    [
      '価格が文字',
      { id: CATEGORY.special, revision: 0, fields: { ...catFields, price100g: '100' } },
    ],
    ['価格が NaN', { id: CATEGORY.special, revision: 0, fields: { ...catFields, price100g: NaN } }],
    [
      'デカフェが文字',
      { id: CATEGORY.special, revision: 0, fields: { ...catFields, decaf: 'yes' } },
    ],
    [
      '取扱終了がない',
      { id: CATEGORY.special, revision: 0, fields: { ...catFields, discontinued: undefined } },
    ],
  ])('saveCategory: %s は、書かずに BAD_REQUEST', (_name, args) => {
    const gas = setup();
    expect(call('saveCategory', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it.each<[string, unknown]>([
    ['args がない', undefined],
    ['fields がない', { id: DELIVERY.post, revision: 0 }],
    ['id だけ null', { id: null, revision: 0, fields: delFields }],
    ['料金が文字', { id: DELIVERY.post, revision: 0, fields: { ...delFields, fee: '100' } }],
    [
      '送料無料になる豆代が文字',
      { id: DELIVERY.post, revision: 0, fields: { ...delFields, freeShippingFrom: '3000' } },
    ],
    [
      '送料無料になる豆代が NaN',
      { id: DELIVERY.post, revision: 0, fields: { ...delFields, freeShippingFrom: NaN } },
    ],
    [
      '送料無料になる豆代が無限大',
      { id: DELIVERY.post, revision: 0, fields: { ...delFields, freeShippingFrom: Infinity } },
    ],
    [
      '送料無料になる豆代の欄がない',
      {
        id: DELIVERY.post,
        revision: 0,
        fields: { name: 'X', fee: 1, description: '', enabled: true },
      },
    ],
    ['有効が文字', { id: DELIVERY.post, revision: 0, fields: { ...delFields, enabled: 'TRUE' } }],
  ])('saveDelivery: %s は、書かずに BAD_REQUEST', (_name, args) => {
    const gas = setup();
    expect(call('saveDelivery', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('料金が null（空）の保存は形として受け、料金が空の誤り（INVALID）にする', () => {
    setup();
    expect(
      call('saveDelivery', { id: DELIVERY.post, revision: 0, fields: { ...delFields, fee: null } }),
    ).toMatchObject({ code: 'INVALID' });
  });

  it('reorderRows の tab がカテゴリ、受け取り方法のときの before、after の形の誤りは BAD_REQUEST', () => {
    const gas = setup();
    for (const tab of [CATEGORY_TAB, DELIVERY_TAB]) {
      const rows = tab === CATEGORY_TAB ? categories() : deliveries();
      const same = rows.map((r) => ({ id: r.id, revision: r.revision }));
      // 形が正しければ、このタブは受け付ける（タブの名前で BAD_REQUEST になっているのではない）
      expect(call('reorderRows', { tab, before: same, after: same.map((t) => t.id) }).ok).toBe(
        true,
      );
      for (const args of [
        { tab, before: 'x', after: [] },
        { tab, before: [{ id: 'x' }], after: ['x'] },
        { tab, before: [{ id: 'x', revision: 0 }], after: 'x' },
        { tab, before: [{ id: 'x', revision: 0 }], after: [1] },
      ]) {
        expect(call('reorderRows', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
      }
    }
    expect(writtenTabs(gas)).toEqual([CATEGORY_TAB, DELIVERY_TAB].sort());
  });
});

describe('シナリオ: このタスクの操作は、T4-0 の枠組みに載り、操作の一覧にある', () => {
  it('adminOps に getSettings、saveSettings、saveCategory、saveDelivery が入り、どれも admin から呼べる', () => {
    setup();
    for (const op of ['getSettings', 'saveSettings', 'saveCategory', 'saveDelivery']) {
      expect(mod.adminOps).toContain(op);
    }
    for (const op of ['getSettings', 'saveSettings', 'saveCategory', 'saveDelivery']) {
      expect(() => call(op, {})).not.toThrow();
    }
  });

  it('返り値は、成功も拒否も JSON にできる', () => {
    setup();
    for (const r of [
      saveCategory(CATEGORY.special),
      saveCategory(CATEGORY.special, {}, 0),
      saveDelivery(DELIVERY.post, { freeShippingFrom: 0 }),
      newCategory(),
      call('saveCategory', {}),
    ]) {
      expect(JSON.parse(JSON.stringify(r))).toEqual(r);
    }
  });
});
