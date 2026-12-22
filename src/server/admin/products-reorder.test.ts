// T4-8（#60）。豆の並び替え・競合検知・重複ID（products.test.ts から分割）。
// 空行・メモ行・書き込み呼び出し・空行判定は products-reorder-rows.test.ts に分けている。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { patch } from '../../../test/helpers/menu-fixtures';
import {
  NAMES,
  PRODUCT_TAB,
  call,
  col,
  fieldsOf,
  flags,
  idsInSheet,
  productsOf,
  setup,
  shown,
  targetsOf,
  text,
  writes,
} from '../../../test/helpers/products-ops';
import { beanId } from '../../../test/helpers/publish-book';
import type { RowTarget } from '../../shared/admin-api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('シナリオ: 並び替えは、全行の ID の並びと各行の更新番号がすべて一致するときだけ行う', () => {
  it('並びと更新番号が今のシートと一致していれば、豆の行が並び替わり、各行の更新番号は上がらない', () => {
    const gas = setup((s) => {
      patch(s.products, 4, { revision: 5 });
      patch(s.products, 9, { discontinued: true, visible: false, revision: 2 });
    });
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    const res = call('reorderRows', { tab: '豆', before, after });
    expect(res).toEqual({ ok: true, data: { order: after } });
    expect(idsInSheet(gas)).toEqual(after);
    for (const [i, t] of before.slice().reverse().entries()) {
      const n = Number(t.id.slice(1));
      expect(shown(gas, i + 1, '更新番号'), t.id).toBe(String(t.revision));
      expect(text(gas, i + 1, '名前')).toBe(NAMES[n - 1]);
    }
    expect(shown(gas, 1, '取扱終了')).toBe('TRUE');
  });

  it('オーナーが豆タブに足した列の、数式（相対参照）、数、真偽、= で始まる文字、背景色、ノートも、豆と一緒に動く', () => {
    const gas = setup();
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    const first = sheet.getLastColumn() + 1;
    ['式', '数', '真偽', '文字', '色'].forEach((h, i) => sheet.getRange(1, first + i).setValue(h));
    NAMES.forEach((name, i) => {
      const r = i + 2;
      sheet.getRange(r, first).setFormula(`=C${r}`);
      sheet.getRange(r, first + 1).setValue((i + 1) * 10);
      sheet.getRange(r, first + 2).setValue(i % 2 === 0);
      sheet.getRange(r, first + 3).setValue(`'=文字${name}`);
      sheet
        .getRange(r, first + 4)
        .setBackground(`#0${i + 1}0000`)
        .setNotes([[`ノート${name}`]]);
    });
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    gas.resetRecords();
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    const tab = gas.tab(PRODUCT_TAB)!;
    for (const [i, id] of after.entries()) {
      const n = Number(id.slice(1));
      const r = i + 2;
      expect(text(gas, i + 1, '名前')).toBe(NAMES[n - 1]);
      expect(tab.formula(r, first), id).toBe(`=C${r}`);
      expect(tab.value(r, first + 1)).toBe(n * 10);
      expect(tab.value(r, first + 2)).toBe((n - 1) % 2 === 0);
      expect(tab.value(r, first + 3)).toBe(`=文字${NAMES[n - 1]}`);
      expect(tab.formula(r, first + 3)).toBe('');
      expect(tab.background(r, first + 4)).toBe(`#0${n}0000`);
      expect(tab.note(r, first + 4)).toBe(`ノート${NAMES[n - 1]}`);
    }
  });

  it('並び替えの呼び出しの数は、豆の数によらず少ない（ロックを長く持たない）', () => {
    const gas = setup();
    const before = targetsOf();
    gas.resetRecords();
    call('reorderRows', { tab: '豆', before, after: before.map((t) => t.id).reverse() });
    expect(gas.sheetWrites.length).toBeLessThanOrEqual(5);
  });

  it('100g価格のセルの表示が「1,200」でも、並び替えの後も数のままで、表示も変わらない', () => {
    const gas = setup();
    const priceCol = col(gas, '100g価格');
    const sheet = SpreadsheetApp.getActive()!.getSheetByName(PRODUCT_TAB)!;
    sheet.getRange(2, priceCol).setValue(1200).setNumberFormat('#,##0');
    expect(sheet.getRange(2, priceCol).getDisplayValues()[0]![0]).toBe('1,200');
    const before = targetsOf();
    const after = before.map((t) => t.id).reverse();
    expect(call('reorderRows', { tab: '豆', before, after }).ok).toBe(true);
    expect(gas.tab(PRODUCT_TAB)!.value(9, priceCol)).toBe(1200);
  });

  it('並び替えの後に別の画面が読むと、新しい並びで読める', () => {
    setup();
    const ids = targetsOf().map((t) => t.id);
    const after = [ids[7]!, ...ids.slice(0, 7)];
    call('reorderRows', { tab: '豆', before: targetsOf(), after });
    expect(productsOf().map((p) => p.id)).toEqual(after);
  });

  it('after が before の ID と同じ集合でなければ BAD_REQUEST で、何も書かない', () => {
    const gas = setup();
    const before = targetsOf();
    const ids = before.map((t) => t.id);
    for (const after of [
      ids.slice(1),
      [...ids.slice(1), 'b99999999'],
      [...ids.slice(1), ids[1]!],
    ]) {
      expect(call('reorderRows', { tab: '豆', before, after })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(writes(gas)).toEqual([]);
  });

  it('tab が並び替えの対象（豆、カテゴリ、受け取り方法、項目、区分け、絞り込み、並べ替え）のどれでもないときは、範囲の外なので BAD_REQUEST で、何も書かない', () => {
    const gas = setup();
    for (const tab of ['設定', '選択肢', '文言', '知らないタブ']) {
      expect(call('reorderRows', { tab, before: [], after: [] })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(writes(gas)).toEqual([]);
  });
});

describe('シナリオ: 並び替えで、先に別の保存があったことを見分けて拒否する', () => {
  const reversed = (ts: RowTarget[]) => ts.map((t) => t.id).reverse();

  it('読んだ後に、別の画面が豆を保存して更新番号が変わった', () => {
    const gas = setup();
    const before = targetsOf();
    flags(3, { soldOut: true });
    gas.resetRecords();
    const res = call('reorderRows', { tab: '豆', before, after: reversed(before) });
    expect(res).toMatchObject({
      ok: false,
      code: 'CONFLICT',
      currentRevisions: { [beanId(3)]: 1 },
    });
    expect(writes(gas)).toEqual([]);
    expect(idsInSheet(gas)).toEqual(before.map((t) => t.id));
  });

  it('読んだ後に、別の画面が豆を足した', () => {
    const gas = setup();
    const before = targetsOf();
    const fields = fieldsOf(beanId(1), { name: '新しい豆' });
    expect(call('saveProduct', { id: null, revision: null, fields }).ok).toBe(true);
    gas.resetRecords();
    const res = call('reorderRows', { tab: '豆', before, after: reversed(before) });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });

  it('読んだ後に、別の画面が並び替えた', () => {
    const gas = setup();
    const before = targetsOf();
    const first = reversed(before);
    expect(call('reorderRows', { tab: '豆', before, after: first }).ok).toBe(true);
    gas.resetRecords();
    const res = call('reorderRows', { tab: '豆', before, after: [...first].reverse() });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });

  it('シートを直接直して、更新番号が変わらないまま並びだけが変わった', () => {
    const gas = setup();
    const before = targetsOf();
    const swapped = [before[1]!, before[0]!, ...before.slice(2)];
    const res = call('reorderRows', { tab: '豆', before: swapped, after: reversed(swapped) });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas)).toEqual([]);
  });
});

describe('並び替えで、今の豆タブに ID の重なった行があるとき', () => {
  it('INVALID で、重なった行の番号を知らせ、並び替えない（保存先の行が2行以上のときと同じ文言）', () => {
    const gas = setup((s) => patch(s.products, 6, { id: beanId(1) }));
    const before = targetsOf();
    const res = call('reorderRows', {
      tab: '豆',
      before,
      after: before.map((t) => t.id).reverse(),
    });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: '豆',
          places: [
            { row: 2, rowId: beanId(1) },
            { row: 6, rowId: beanId(1) },
          ],
          column: 'ID',
          message:
            '保存できませんでした。豆 2行目と6行目の ID が重なっています。増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(writes(gas)).toEqual([]);
  });
});
