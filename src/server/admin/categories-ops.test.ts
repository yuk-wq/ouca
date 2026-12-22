// T4-10（#161）。カテゴリと受け取り方法の保存・並び替え・送料無料になる豆代・保存の検証と書き方・T4-0 の枠組み。
// 名前変更・取扱終了は categories-rename-retire.test.ts、エラー経路・入力の形は categories-ops-guards.test.ts に分けている。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CATEGORY_TAB,
  DELIVERY_TAB,
  ID_PATTERN,
  call,
  categories,
  categoryFields,
  col,
  deliveries,
  deliveryFields,
  newCategory,
  newDelivery,
  raw,
  saveCategory,
  saveDelivery,
  setup,
  shown,
  writes,
  writtenTabs,
} from '../../../test/helpers/categories-ops';
import { CATEGORY, DELIVERY, patch } from '../../../test/helpers/menu-fixtures';
import type { RowTarget, SaveRowData } from '../../shared/admin-api';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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

describe('シナリオ: このタスクの操作は、T4-0 の枠組みに載り、操作の一覧にある', () => {
  it('adminOps に getSettings、saveSettings、saveCategory、saveDelivery が入り、どれも admin から呼べる', () => {
    setup();
    for (const op of ['getSettings', 'saveSettings', 'saveCategory', 'saveDelivery']) {
      expect(mod.adminOps).toContain(op);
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
