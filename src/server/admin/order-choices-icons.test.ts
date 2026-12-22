// T4-13（#164）。注文時の選択肢と足したアイコンの操作（getOrderChoices、saveOrderChoice、listAddedIcons、saveAddedIcon、deleteAddedIcon、
// reorderRows の tab が注文時の選択肢、アイコン）。モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
// テストダブルの違い得る点: 先頭が ' の文字を、テストダブルは ' を除いて残す（本物は未確認）。本物の確認は U-4（#73）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  CATEGORY,
  ICON,
  ORDER_CHOICE,
  PNG,
  addedIconRow,
  patch,
  pngOf,
  withAddedIcons,
  withGrind,
} from '../../../test/helpers/menu-fixtures';
import {
  beanId,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
} from '../../../test/helpers/publish-book';
import { ctxOf, seedRandom } from '../../../test/helpers/sheet-book';
import type { ModuleContext } from '../../loader/contract';
import { MODULE_OPS, type RowTarget, type SaveRowData } from '../../shared/admin-api';
import { readMenuSheets } from '../../shared/menu/read';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import type { AddedIconRow, OrderChoiceRow, ValidationError } from '../../shared/types';
import { collectRawMenuSheets } from '../publish/collect';
import { ID_FORMAT } from '../sheets/schema';
import * as mod from '../module';
import {
  addedIconErrorsToStop,
  iconInUseErrors,
  rewritesIconReferences,
  rowsUsingIcon,
} from './order-choices-icons';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
const CHOICE_TAB = '注文時の選択肢';
const ICON_TAB = 'アイコン';
const BEAN_TAB = '豆';
const CATEGORY_TAB = 'カテゴリ';
const ID_PATTERN = (prefix: string) =>
  new RegExp(`^${prefix}[${ID_FORMAT.bodyChars}]{${ID_FORMAT.bodyLength}}$`);

type Call = ReturnType<typeof mod.admin>;
const call = (op: string, args: unknown, ctx: ModuleContext = ctxOf(V)): Call =>
  mod.admin(ctx, { op, systemVersion: V, args });

function setup(edit: (sheets: MenuSheets) => void = () => {}): Gas {
  seedRandom();
  const sheets = eightBeans();
  withGrind(sheets);
  withAddedIcons(sheets);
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
const lastRow = (gas: Gas, tab: string) => gas.tab(tab)!.lastRow();

const NOT_FOUND = (tab: string) =>
  `保存できませんでした。保存先の行が${tab}タブに見つかりません。画面を再読み込みして、もう一度操作してください。`;

const choices = (): OrderChoiceRow[] => {
  const res = call('getOrderChoices', {});
  if (!res.ok) throw new Error(`getOrderChoices: ${res.code}`);
  return (res as { data: { orderChoices: OrderChoiceRow[] } }).data.orderChoices;
};
const icons = (): AddedIconRow[] => {
  const res = call('listAddedIcons', {});
  if (!res.ok) throw new Error(`listAddedIcons: ${res.code}`);
  return (res as { data: { icons: AddedIconRow[] } }).data.icons;
};

type ChoiceFields = Omit<OrderChoiceRow, 'id' | 'revision'>;
const choiceFields = (over: Partial<ChoiceFields> = {}): ChoiceFields => ({
  name: '挽き方',
  value: '粗挽き',
  fee: 30,
  enabled: true,
  ...over,
});
const saveChoice = (id: string, over: Partial<ChoiceFields> = {}, revision = 0) =>
  call('saveOrderChoice', { id, revision, fields: choiceFields(over) });
const newChoice = (over: Partial<ChoiceFields> = {}) =>
  call('saveOrderChoice', { id: null, revision: null, fields: choiceFields(over) });

const saveIcon = (id: string, name: string, image: unknown = PNG, revision = 0) =>
  call('saveAddedIcon', { id, revision, fields: { name, image } });
const newIcon = (name: string, image: unknown = PNG) =>
  call('saveAddedIcon', { id: null, revision: null, fields: { name, image } });
const deleteIcon = (id: string, revision = 0) => call('deleteAddedIcon', { id, revision });

const sheetsNow = (): MenuSheets =>
  readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));

// 豆は 2〜9 行目（beanId(1)〜beanId(8)。5行目が「ケニア」）。カテゴリは STANDARD（2行目）、SPECIAL（3行目）、LIMITED（4行目）
// 追加_ゲイシャを、豆の2行目と、取扱終了の豆の5行目と、カテゴリの3行目が使う。追加_季節を、豆の6行目と、取扱終了のカテゴリの4行目が使う
const usesGesha = (s: MenuSheets) => {
  patch(s.products, 2, { icon: '追加_ゲイシャ' });
  patch(s.products, 5, { icon: '追加_ゲイシャ', discontinued: true, visible: false, revision: 7 });
  patch(s.categories, 3, { icon: '追加_ゲイシャ', revision: 2 });
  patch(s.products, 6, { icon: '追加_季節', revision: 5 });
  patch(s.categories, 4, { icon: '追加_季節', discontinued: true });
};

// ---------------------------------------------------------------------------
// 注文時の選択肢
// ---------------------------------------------------------------------------

describe('シナリオ: 注文時の選択肢の行を、受け取り方法と同じ形で読み書きする', () => {
  it('新しい行（id と revision が null）を足すと、行の ID が振られ、更新番号が 1 になり、末尾の行に書かれる。数は数、有効は真偽で書かれ、rewrittenTabs は空', () => {
    const gas = setup();
    const res = newChoice();
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    const id = (res as { data: SaveRowData }).data.id;
    expect(id).toMatch(ID_PATTERN('o'));
    expect(shown(gas, CHOICE_TAB, 5, 'ID')).toBe(id);
    expect(shown(gas, CHOICE_TAB, 5, '選択肢の名前')).toBe('挽き方');
    expect(shown(gas, CHOICE_TAB, 5, '候補')).toBe('粗挽き');
    expect(raw(gas, CHOICE_TAB, 5, '料金')).toBe(30);
    expect(raw(gas, CHOICE_TAB, 5, '有効')).toBe(true);
    expect(shown(gas, CHOICE_TAB, 5, '更新番号')).toBe('1');
    expect(lastRow(gas, CHOICE_TAB)).toBe(5);
  });

  it('料金が null（無料）の行は、空のセルで書かれる（0 とは別）', () => {
    const gas = setup();
    expect(newChoice({ fee: null }).ok).toBe(true);
    expect(raw(gas, CHOICE_TAB, 5, '料金') ?? '').toBe('');
  });

  it('既存の行を直すと、その行だけが書き換わり、更新番号が 1 増える。有効を外す保存もできる', () => {
    const gas = setup();
    const res = saveChoice(ORDER_CHOICE.medium, { value: '中細挽き', fee: 80, enabled: false });
    expect(res).toEqual({
      ok: true,
      data: { id: ORDER_CHOICE.medium, revision: 1, rewrittenTabs: [] },
    });
    expect(shown(gas, CHOICE_TAB, 3, '候補')).toBe('中細挽き');
    expect(raw(gas, CHOICE_TAB, 3, '料金')).toBe(80);
    expect(raw(gas, CHOICE_TAB, 3, '有効')).toBe(false);
    expect(shown(gas, CHOICE_TAB, 3, '更新番号')).toBe('1');
    expect(shown(gas, CHOICE_TAB, 2, '候補')).toBe('豆のまま');
    expect(shown(gas, CHOICE_TAB, 2, '更新番号')).toBe('0');
    expect(writtenTabs(gas)).toEqual([CHOICE_TAB]);
  });

  it('getOrderChoices は全行を行の順に、無効の行も含めて返す', () => {
    setup();
    expect(choices().map((c) => [c.id, c.value, c.fee, c.enabled])).toEqual([
      [ORDER_CHOICE.plain, '豆のまま', null, true],
      [ORDER_CHOICE.medium, '中挽き', 50, true],
      [ORDER_CHOICE.fine, '細挽き', 50, false],
    ]);
  });

  it('getOrderChoices は、ID が空の行に ID を振り（短いロックの中で書く）、振った ID を返す', () => {
    const gas = setup((s) => patch(s.orderChoices, 3, { id: '' }));
    const rows = choices();
    expect(rows[1]!.id).toMatch(ID_PATTERN('o'));
    expect(shown(gas, CHOICE_TAB, 3, 'ID')).toBe(rows[1]!.id);
    expect(gas.lockCalls.length).toBeGreaterThan(0);
  });

  it('getOrderChoices は、空の ID がなければロックを取らず、何も書かない', () => {
    const gas = setup();
    expect(choices()).toHaveLength(3);
    expect(gas.lockCalls).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });

  it('getOrderChoices は、空の ID があってロックが取れなければ BUSY', () => {
    const gas = setup((s) => patch(s.orderChoices, 3, { id: '' }));
    gas.config.lockAcquired = false;
    expect(call('getOrderChoices', {})).toMatchObject({ ok: false, code: 'BUSY' });
  });

  it('料金が -1 の保存は、保存する行の誤りで INVALID にし、何も書かず、ロックも取らない', () => {
    const gas = setup();
    const res = saveChoice(ORDER_CHOICE.medium, { fee: -1 });
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        { tab: CHOICE_TAB, column: '料金', places: [{ row: 3, rowId: ORDER_CHOICE.medium }] },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('料金が 0 の保存は保存できる（境界）', () => {
    const gas = setup();
    expect(saveChoice(ORDER_CHOICE.medium, { fee: 0 }).ok).toBe(true);
    expect(raw(gas, CHOICE_TAB, 3, '料金')).toBe(0);
  });

  it('同じ選択肢の名前の中で候補が重なる保存は、新しい行の ID の誤りで INVALID にする', () => {
    const gas = setup();
    const res = newChoice({ value: '中挽き' });
    expect(res).toMatchObject({ ok: false, code: 'INVALID', errors: [{ tab: CHOICE_TAB }] });
    const rowId = (res as { errors: { places: { rowId: string }[] }[] }).errors[0]!.places[0]!
      .rowId;
    expect(rowId).toMatch(ID_PATTERN('o'));
    expect(gas.sheetWrites).toEqual([]);
  });

  it('保存する行に関わらない前からの誤り（ほかの行の候補の重なり）は、保存を止めない', () => {
    setup((s) => patch(s.orderChoices, 4, { value: '中挽き' }));
    expect(saveChoice(ORDER_CHOICE.plain, { value: '豆のまま', fee: null }).ok).toBe(true);
  });

  it('読んだ後に別の保存があれば、保存せず CONFLICT で、今の更新番号を行の ID を鍵にして返す', () => {
    const gas = setup((s) => patch(s.orderChoices, 3, { revision: 4 }));
    const res = saveChoice(ORDER_CHOICE.medium, { fee: 999 }, 3);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({
      [ORDER_CHOICE.medium]: 4,
    });
    expect(writes(gas)).toEqual([]);
  });

  it('ロックが取れなければ、保存も並び替えも、何も書かずに BUSY', () => {
    const gas = setup();
    const targets = choices().map((c) => ({ id: c.id, revision: c.revision }));
    gas.config.lockAcquired = false;
    for (const res of [
      saveChoice(ORDER_CHOICE.medium),
      newChoice(),
      call('reorderRows', {
        tab: CHOICE_TAB,
        before: targets,
        after: targets.map((t) => t.id).reverse(),
      }),
    ]) {
      expect(res).toMatchObject({ ok: false, code: 'BUSY' });
    }
    expect(writes(gas)).toEqual([]);
  });

  it('保存先の行が0行なら INVALID（places は空、column は null）で書かない', () => {
    const gas = setup();
    expect(saveChoice('o0000000z')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: CHOICE_TAB, places: [], column: null, message: NOT_FOUND(CHOICE_TAB) }],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('保存先の行が2行以上なら INVALID（重なる行すべて、column は ID）で書かない', () => {
    const gas = setup((s) => patch(s.orderChoices, 3, { id: ORDER_CHOICE.plain }));
    expect(saveChoice(ORDER_CHOICE.plain)).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: CHOICE_TAB,
          places: [
            { row: 2, rowId: ORDER_CHOICE.plain },
            { row: 3, rowId: ORDER_CHOICE.plain },
          ],
          column: 'ID',
          message:
            '保存できませんでした。注文時の選択肢 2行目と3行目の ID が重なっています。PC でスプレッドシートの「非表示のシートを表示」から注文時の選択肢タブを開き、増えた方の行の ID を消してから、もう一度操作してください。',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('fields の形の誤り（型の違いと欠け）は BAD_REQUEST で、何も書かない', () => {
    const gas = setup();
    const bad = [
      { name: 1, value: 'a', fee: 0, enabled: true },
      { name: 'a', value: 1, fee: 0, enabled: true },
      { name: 'a', value: 'b', fee: '30', enabled: true },
      { name: 'a', value: 'b', fee: 0, enabled: 'yes' },
      { name: 'a', value: 'b', fee: 0 },
      null,
      'x',
    ];
    for (const fields of bad) {
      expect(call('saveOrderChoice', { id: null, revision: null, fields })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(call('saveOrderChoice', null)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(
      call('saveOrderChoice', { id: null, revision: 0, fields: choiceFields() }),
    ).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(
      call('saveOrderChoice', { id: ORDER_CHOICE.plain, revision: null, fields: choiceFields() }),
    ).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
  });

  describe('並び替え', () => {
    const targetsOf = (rows: { id: string; revision: number }[]): RowTarget[] =>
      rows.map((r) => ({ id: r.id, revision: r.revision }));

    it('注文時の選択肢を、全行の ID の並びと更新番号がすべて一致するときだけ並び替え、更新番号は上げない', () => {
      const gas = setup((s) => patch(s.orderChoices, 3, { revision: 5 }));
      const before = targetsOf(choices());
      const after = before.map((t) => t.id).reverse();
      expect(call('reorderRows', { tab: CHOICE_TAB, before, after })).toEqual({
        ok: true,
        data: { order: after },
      });
      expect([2, 3, 4].map((r) => shown(gas, CHOICE_TAB, r, 'ID'))).toEqual(after);
      expect(shown(gas, CHOICE_TAB, 3, '更新番号')).toBe('5');
      expect(writtenTabs(gas)).toEqual([CHOICE_TAB]);
    });

    it('更新番号が違えば CONFLICT で、並びを変えない', () => {
      const gas = setup((s) => patch(s.orderChoices, 3, { revision: 5 }));
      const before = targetsOf(choices()).map((t) =>
        t.id === ORDER_CHOICE.medium ? { ...t, revision: 4 } : t,
      );
      const res = call('reorderRows', {
        tab: CHOICE_TAB,
        before,
        after: before.map((t) => t.id).reverse(),
      });
      expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
      expect([2, 3, 4].map((r) => shown(gas, CHOICE_TAB, r, 'ID'))).toEqual([
        ORDER_CHOICE.plain,
        ORDER_CHOICE.medium,
        ORDER_CHOICE.fine,
      ]);
    });
  });
});

// ---------------------------------------------------------------------------
// 足したアイコン: 足す
// ---------------------------------------------------------------------------

describe('シナリオ: アイコンを足す', () => {
  it('名前「ゲイシャ」と PNG で足すと、アイコンタブに1行足され、名前に頭「追加_」が付き、更新番号は 1、rewrittenTabs は空', () => {
    const gas = setup((s) => {
      s.addedIcons = { rows: [], rowNumbers: [] };
    });
    const res = newIcon('ゲイシャ');
    expect(res).toMatchObject({ ok: true, data: { revision: 1, rewrittenTabs: [] } });
    const id = (res as { data: SaveRowData }).data.id;
    expect(id).toMatch(ID_PATTERN('a'));
    expect(lastRow(gas, ICON_TAB)).toBe(2);
    expect(shown(gas, ICON_TAB, 2, 'ID')).toBe(id);
    expect(shown(gas, ICON_TAB, 2, '名前')).toBe('追加_ゲイシャ');
    expect(shown(gas, ICON_TAB, 2, '画像')).toBe(PNG);
    expect(shown(gas, ICON_TAB, 2, '更新番号')).toBe('1');
    expect(writtenTabs(gas)).toEqual([ICON_TAB]);
  });

  it('足したアイコンは、豆とカテゴリのアイコンの候補に入る（追加_ゲイシャを豆が使っても、一覧にない誤りにならない）', () => {
    setup((s) => {
      s.addedIcons = { rows: [], rowNumbers: [] };
    });
    expect(newIcon('ゲイシャ').ok).toBe(true);
    const sheets = sheetsNow();
    sheets.products.rows[0]!.icon = '追加_ゲイシャ';
    sheets.categories.rows[0]!.icon = '追加_ゲイシャ';
    const iconErrors = validateMenu(sheets).filter((e) => e.column === 'アイコン');
    expect(iconErrors).toEqual([]);
  });

  it('listAddedIcons は全行を行の順に、名前を頭つきのまま返す', () => {
    setup();
    expect(icons().map((i) => [i.id, i.name, i.image])).toEqual([
      [ICON.gesha, '追加_ゲイシャ', PNG],
      [ICON.season, '追加_季節', PNG],
    ]);
  });

  it('listAddedIcons は、ID が空の行に ID を振って返す。空の ID がなければロックを取らない', () => {
    const gas = setup();
    expect(icons()).toHaveLength(2);
    expect(gas.lockCalls).toEqual([]);
    const gas2 = setup((s) => patch(s.addedIcons, 3, { id: '' }));
    const rows = icons();
    expect(rows[1]!.id).toMatch(ID_PATTERN('a'));
    expect(shown(gas2, ICON_TAB, 3, 'ID')).toBe(rows[1]!.id);
  });

  it('listAddedIcons は、空の ID があってロックが取れなければ BUSY', () => {
    const gas = setup((s) => patch(s.addedIcons, 3, { id: '' }));
    gas.config.lockAcquired = false;
    expect(call('listAddedIcons', {})).toMatchObject({ ok: false, code: 'BUSY' });
  });

  it('名前の前後の空白（全角を含む）は取り除いて頭を付ける', () => {
    const gas = setup();
    expect(newIcon('　ゲイシャ2 ').ok).toBe(true);
    expect(shown(gas, ICON_TAB, 4, '名前')).toBe('追加_ゲイシャ2');
  });

  it('名前が空（空白だけを含む）なら、新しい行の ID の誤りで INVALID にして、何も書かない', () => {
    const gas = setup();
    for (const name of ['', '   ']) {
      const res = newIcon(name);
      expect(res).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [{ tab: ICON_TAB, column: '名前' }],
      });
      expect(
        (res as { errors: { places: { rowId: string }[] }[] }).errors[0]!.places[0]!.rowId,
      ).toMatch(ID_PATTERN('a'));
    }
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('名前がほかのアイコンと重なる（追加_ゲイシャ）保存は、保存する行の誤りで INVALID にする。自分の行の名前のままの保存は重ならない', () => {
    const gas = setup();
    const dup = newIcon('ゲイシャ');
    expect(dup).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: '名前' }],
    });
    expect(saveIcon(ICON.season, 'ゲイシャ')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ places: expect.arrayContaining([{ row: 3, rowId: ICON.season }]) }],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(saveIcon(ICON.gesha, 'ゲイシャ').ok).toBe(true);
  });

  it('アイコンの数が30個ちょうどになる追加は保存でき、31個目の追加は新しい行の ID の誤りで止まる', () => {
    const many = (n: number) => (s: MenuSheets) => {
      const rows = Array.from({ length: n }, (_, i) =>
        addedIconRow(`a${String(i).padStart(8, '0')}`, `追加_色${i}`),
      );
      s.addedIcons = { rows, rowNumbers: rows.map((_, i) => i + 2) };
    };
    const gas29 = setup(many(29));
    expect(newIcon('三十個目').ok).toBe(true);
    expect(lastRow(gas29, ICON_TAB)).toBe(31);
    const gas30 = setup(many(30));
    const res = newIcon('三十一個目');
    expect(res).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: '名前' }],
    });
    expect(
      (res as { errors: { places: { row: number; rowId: string }[] }[] }).errors[0]!.places[0]!.row,
    ).toBe(32);
    expect(gas30.sheetWrites).toEqual([]);
    expect(lastRow(gas30, ICON_TAB)).toBe(31);
  });

  it('すでに30個あるとき、30個の中の行の保存は止めない', () => {
    setup((s) => {
      const rows = Array.from({ length: 30 }, (_, i) =>
        addedIconRow(`a${String(i).padStart(8, '0')}`, `追加_色${i}`),
      );
      s.addedIcons = { rows, rowNumbers: rows.map((_, i) => i + 2) };
    });
    expect(saveIcon('a00000000', '色0改').ok).toBe(true);
  });

  it('保存先の行が0行、2行以上なら INVALID で書かない。CONFLICT は今の更新番号を返す。ロックが取れなければ BUSY', () => {
    const gas = setup();
    expect(saveIcon('a0000000z', 'x')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, places: [], column: null, message: NOT_FOUND(ICON_TAB) }],
    });
    expect(gas.sheetWrites).toEqual([]);
    const gas2 = setup((s) => patch(s.addedIcons, 3, { id: ICON.gesha }));
    expect(saveIcon(ICON.gesha, 'x')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: 'ID', places: [{ row: 2 }, { row: 3 }] }],
    });
    expect(gas2.sheetWrites).toEqual([]);
    const gas3 = setup((s) => patch(s.addedIcons, 2, { revision: 4 }));
    const res = saveIcon(ICON.gesha, 'ゲイシャ', PNG, 3);
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ [ICON.gesha]: 4 });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect(writes(gas3)).toEqual([]);
    gas3.config.lockAcquired = false;
    expect(saveIcon(ICON.gesha, 'ゲイシャ', PNG, 4)).toMatchObject({ ok: false, code: 'BUSY' });
    expect(newIcon('新しい')).toMatchObject({ ok: false, code: 'BUSY' });
  });

  it('fields の形の誤り（画像が文字列でない、名前が文字列でない、欠け）は BAD_REQUEST で、何も書かない', () => {
    const gas = setup();
    for (const fields of [
      { name: 'a', image: 123 },
      { name: 'a', image: null },
      { name: 5, image: PNG },
      { image: PNG },
      { name: 'a' },
      null,
      [],
    ]) {
      expect(call('saveAddedIcon', { id: null, revision: null, fields })).toMatchObject({
        ok: false,
        code: 'BAD_REQUEST',
      });
    }
    expect(
      call('saveAddedIcon', { id: ICON.gesha, revision: null, fields: { name: 'a', image: PNG } }),
    ).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    expect(gas.sheetWrites).toEqual([]);
  });

  describe('並び替え', () => {
    it('アイコンを、全行の ID の並びと更新番号がすべて一致するときだけ並び替え、更新番号は上げない', () => {
      const gas = setup();
      const before = icons().map((i) => ({ id: i.id, revision: i.revision }));
      const after = before.map((t) => t.id).reverse();
      expect(call('reorderRows', { tab: ICON_TAB, before, after })).toEqual({
        ok: true,
        data: { order: after },
      });
      expect([2, 3].map((r) => shown(gas, ICON_TAB, r, 'ID'))).toEqual(after);
      expect(shown(gas, ICON_TAB, 2, '更新番号')).toBe('0');
    });
  });
});

describe('シナリオ: 画像の形が違うか、字数が上限を超えるアイコンは保存しない', () => {
  it('data URL の形に合わない画像（gif、本体なし、= が3個、空白を含む、頭が大文字、URL）は INVALID で、保存する行の画像の誤りを返し、何も書かない', () => {
    const gas = setup();
    for (const image of [
      'data:image/gif;base64,AAAA',
      'data:image/png;base64,',
      'data:image/png;base64,AA===',
      'data:image/png;base64,AA AA',
      'DATA:image/png;base64,AAAA',
      'https://example.com/a.png',
      '<svg></svg>',
      '',
    ]) {
      const res = newIcon('ゲイシャ2', image);
      expect(res, image).toMatchObject({
        ok: false,
        code: 'INVALID',
        errors: [{ tab: ICON_TAB, column: '画像' }],
      });
    }
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
  });

  it('形の誤りの文言は、保存する行の名前（頭つき）を入れる', () => {
    setup();
    const res = saveIcon(ICON.gesha, 'ゲイシャ', 'data:image/gif;base64,AAAA');
    expect(res).toMatchObject({
      ok: false,
      errors: [
        {
          column: '画像',
          places: [{ row: 2, rowId: ICON.gesha }],
          message:
            'アイコン 2行目『追加_ゲイシャ』画像の形が正しくありません。管理画面でアイコンを追加し直してください',
        },
      ],
    });
  });

  it('画像が 20,001 字なら保存しない（上限の文言）。20,000 字ちょうどは保存する（境界）', () => {
    const gas = setup();
    expect(saveIcon(ICON.gesha, 'ゲイシャ', pngOf(20001))).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: ICON_TAB,
          column: '画像',
          message:
            'アイコン 2行目『追加_ゲイシャ』画像のデータが大きすぎます。もっと小さい画像で、追加し直してください',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(saveIcon(ICON.gesha, 'ゲイシャ', pngOf(20000)).ok).toBe(true);
    expect(shown(gas, ICON_TAB, 2, '画像').length).toBe(20000);
  });

  it('svg+xml の base64 の画像は保存できる', () => {
    setup();
    expect(newIcon('線画', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=').ok).toBe(true);
  });

  it('使っている足したアイコンの合計の字数の誤り（タブ全体の誤り）は、保存を止めない', () => {
    setup((s) => {
      const rows = [
        addedIconRow('a0000000a', '追加_大1', pngOf(20000)),
        addedIconRow('a0000000b', '追加_大2', pngOf(20000)),
        addedIconRow('a0000000c', '追加_大3', pngOf(20000)),
        addedIconRow('a0000000d', '追加_大4', pngOf(20000)),
        addedIconRow('a0000000e', '追加_大5', pngOf(20000)),
        addedIconRow('a0000000f', '追加_大6', pngOf(20000)),
      ];
      s.addedIcons = { rows, rowNumbers: rows.map((_, i) => i + 2) };
      rows.forEach((r, i) => patch(s.products, i + 2, { icon: r.name }));
    });
    expect(saveIcon('a0000000a', '大1', pngOf(20000)).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 足したアイコン: 名前と画像を直す
// ---------------------------------------------------------------------------

describe('足したアイコンの名前を変えると、使う豆とカテゴリのアイコンの欄も書き換わる', () => {
  it('豆（取扱終了を含む）とカテゴリ（表示のない行を含む）の旧い名前を新しい名前にし、書き換えた行の更新番号を1上げ、rewrittenTabs に豆、カテゴリを返す', () => {
    const gas = setup(usesGesha);
    const res = saveIcon(ICON.gesha, 'ゲイシャ改');
    expect(res).toEqual({
      ok: true,
      data: { id: ICON.gesha, revision: 1, rewrittenTabs: [BEAN_TAB, CATEGORY_TAB] },
    });
    expect(shown(gas, ICON_TAB, 2, '名前')).toBe('追加_ゲイシャ改');
    expect(shown(gas, ICON_TAB, 2, '更新番号')).toBe('1');
    expect(shown(gas, BEAN_TAB, 2, 'アイコン')).toBe('追加_ゲイシャ改');
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('1');
    // 取扱終了の豆の更新番号は、今の更新番号に 1 を足す（照合しない）
    expect(shown(gas, BEAN_TAB, 5, 'アイコン')).toBe('追加_ゲイシャ改');
    expect(shown(gas, BEAN_TAB, 5, '更新番号')).toBe('8');
    expect(shown(gas, CATEGORY_TAB, 3, 'アイコン')).toBe('追加_ゲイシャ改');
    expect(shown(gas, CATEGORY_TAB, 3, '更新番号')).toBe('3');
    // 使っていない行と、ほかのアイコンを使う行は変わらない
    expect(shown(gas, BEAN_TAB, 3, 'アイコン')).toBe('');
    expect(shown(gas, BEAN_TAB, 3, '更新番号')).toBe('0');
    expect(shown(gas, BEAN_TAB, 6, 'アイコン')).toBe('追加_季節');
    expect(shown(gas, BEAN_TAB, 6, '更新番号')).toBe('5');
    expect(shown(gas, CATEGORY_TAB, 4, 'アイコン')).toBe('追加_季節');
    expect(shown(gas, CATEGORY_TAB, 2, '更新番号')).toBe('0');
    // 豆のほかの欄は変えない
    expect(shown(gas, BEAN_TAB, 5, '取扱終了')).toBe('TRUE');
  });

  it('書き換えた後の豆とカテゴリは、アイコンの検証に通る（旧い名前を残さない）', () => {
    setup(usesGesha);
    expect(saveIcon(ICON.gesha, 'ゲイシャ改').ok).toBe(true);
    expect(validateMenu(sheetsNow()).filter((e) => e.column === 'アイコン')).toEqual([]);
  });

  it('使うのが豆だけなら rewrittenTabs は豆だけ、カテゴリだけならカテゴリだけ、だれも使わなければ空', () => {
    setup((s) => patch(s.products, 2, { icon: '追加_ゲイシャ' }));
    expect(saveIcon(ICON.gesha, 'あ')).toMatchObject({ data: { rewrittenTabs: [BEAN_TAB] } });
    setup((s) => patch(s.categories, 3, { icon: '追加_ゲイシャ' }));
    expect(saveIcon(ICON.gesha, 'あ')).toMatchObject({ data: { rewrittenTabs: [CATEGORY_TAB] } });
    const gas = setup();
    expect(saveIcon(ICON.gesha, 'あ')).toMatchObject({ data: { rewrittenTabs: [] } });
    expect(writtenTabs(gas)).toEqual([ICON_TAB]);
  });

  it('書き換えは、豆とカテゴリを同じロックの中で読み直し、アイコンの行と同じロックの中で書き、flush してからロックを外す', () => {
    const gas = setup(usesGesha);
    expect(saveIcon(ICON.gesha, 'ゲイシャ改').ok).toBe(true);
    const ev = gas.events;
    const lockAt = ev.indexOf('lock:tryLock');
    const releaseAt = ev.indexOf('lock:releaseLock');
    const flushAt = ev.indexOf('flush');
    const writeAt = ev.map((e, i) => (/^sheet:[^:]+:set/.test(e) ? i : -1)).filter((i) => i >= 0);
    expect(ev.indexOf(`read:${ICON_TAB}`)).toBeLessThan(lockAt);
    expect(ev.slice(lockAt, writeAt[0]).includes(`read:${BEAN_TAB}`)).toBe(true);
    expect(ev.slice(lockAt, writeAt[0]).includes(`read:${CATEGORY_TAB}`)).toBe(true);
    expect(writeAt.every((i) => i > lockAt && i < flushAt)).toBe(true);
    expect(flushAt).toBeLessThan(releaseAt);
    expect(ev.filter((e) => e === 'lock:tryLock')).toHaveLength(1);
  });

  it('検証の後でロックを取る前に豆が足されても、ロックの中で読み直した旧い名前の豆を書き換える', () => {
    const gas = setup((s) => patch(s.products, 2, { icon: '追加_ゲイシャ' }));
    const lock = LockService.getScriptLock();
    const real = lock.tryLock.bind(lock);
    vi.spyOn(lock, 'tryLock').mockImplementation((ms: number) => {
      SpreadsheetApp.getActive()!
        .getSheetByName(BEAN_TAB)!
        .getRange(7, col(gas, BEAN_TAB, 'アイコン'))
        .setValue('追加_ゲイシャ');
      return real(ms);
    });
    vi.spyOn(LockService, 'getScriptLock').mockReturnValue(lock);
    expect(saveIcon(ICON.gesha, 'ゲイシャ改').ok).toBe(true);
    expect(shown(gas, BEAN_TAB, 7, 'アイコン')).toBe('追加_ゲイシャ改');
    expect(shown(gas, BEAN_TAB, 7, '更新番号')).toBe('1');
  });

  it('画像だけを変える保存（名前は同じ）は、アイコンの行だけを書き換え、豆とカテゴリは書き換えない', () => {
    const gas = setup(usesGesha);
    const other = 'data:image/png;base64,AAAA';
    expect(saveIcon(ICON.gesha, 'ゲイシャ', other)).toEqual({
      ok: true,
      data: { id: ICON.gesha, revision: 1, rewrittenTabs: [] },
    });
    expect(shown(gas, ICON_TAB, 2, '画像')).toBe(other);
    expect(writtenTabs(gas)).toEqual([ICON_TAB]);
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('名前と画像を1回の保存で変えられる', () => {
    const gas = setup(usesGesha);
    const other = 'data:image/png;base64,AAAA';
    expect(saveIcon(ICON.gesha, 'ゲイシャ改', other).ok).toBe(true);
    expect(shown(gas, ICON_TAB, 2, '画像')).toBe(other);
    expect(shown(gas, BEAN_TAB, 2, 'アイコン')).toBe('追加_ゲイシャ改');
  });

  it('元の名前が空の行の名前を直しても、アイコンの欄が空の豆とカテゴリは書き換えない', () => {
    const gas = setup((s) => patch(s.addedIcons, 2, { name: '' }));
    expect(saveIcon(ICON.gesha, 'ゲイシャ')).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(writtenTabs(gas)).toEqual([ICON_TAB]);
    expect(shown(gas, BEAN_TAB, 2, 'アイコン')).toBe('');
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('元の名前をアイコンタブのほかの行も持っているときは、豆とカテゴリは書き換えない（ほかの行を指し続ける）', () => {
    const gas = setup((s) => {
      patch(s.products, 2, { icon: '追加_季節' });
      patch(s.addedIcons, 2, { name: '追加_季節' });
    });
    expect(saveIcon(ICON.gesha, 'ゲイシャ')).toMatchObject({
      ok: true,
      data: { rewrittenTabs: [] },
    });
    expect(shown(gas, ICON_TAB, 2, '名前')).toBe('追加_ゲイシャ');
    expect(shown(gas, BEAN_TAB, 2, 'アイコン')).toBe('追加_季節');
    expect(shown(gas, BEAN_TAB, 2, '更新番号')).toBe('0');
  });

  it('新しい名前が、ほかのアイコンの名前と重なるなら INVALID で、アイコンも豆も書かない', () => {
    const gas = setup(usesGesha);
    expect(saveIcon(ICON.gesha, '季節')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: '名前' }],
    });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('更新番号が違えば CONFLICT で、豆もカテゴリも書き換えない', () => {
    const gas = setup((s) => {
      usesGesha(s);
      patch(s.addedIcons, 2, { revision: 4 });
    });
    expect(saveIcon(ICON.gesha, 'ゲイシャ改', PNG, 3)).toMatchObject({
      ok: false,
      code: 'CONFLICT',
    });
    expect(writes(gas)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 足したアイコン: 消す
// ---------------------------------------------------------------------------

describe('シナリオ: 使われているアイコンは消せない', () => {
  it('取扱終了にしていない豆が「追加_ゲイシャ」を使っているとき、消さずに、使っている豆を知らせる（INVALID。ロックの外で判定し、何も書かない）', () => {
    const gas = setup((s) => patch(s.products, 5, { icon: '追加_ゲイシャ' }));
    const res = deleteIcon(ICON.gesha);
    expect(res).toEqual({
      ok: false,
      code: 'INVALID',
      detail: expect.any(String),
      errors: [
        {
          tab: BEAN_TAB,
          places: [{ row: 5, rowId: beanId(4) }],
          column: 'アイコン',
          message:
            '豆 5行目『ケニア』がアイコン『追加_ゲイシャ』を使っているので、消せません。豆のアイコンを変えてから、もう一度消してください',
        },
      ],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(gas.lockCalls).toEqual([]);
    expect(lastRow(gas, ICON_TAB)).toBe(3);
  });

  it('取扱終了にしていないカテゴリが使っているときは、カテゴリの行を知らせる。豆とカテゴリの両方が使っていれば、使っている行ごとに誤りを返す', () => {
    setup((s) => patch(s.categories, 3, { icon: '追加_季節' }));
    expect(deleteIcon(ICON.season)).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [
        {
          tab: CATEGORY_TAB,
          places: [{ row: 3, rowId: CATEGORY.special }],
          column: 'アイコン',
          message:
            'カテゴリ 3行目『SPECIAL』がアイコン『追加_季節』を使っているので、消せません。カテゴリのアイコンを変えてから、もう一度消してください',
        },
      ],
    });
    setup((s) => {
      patch(s.products, 5, { icon: '追加_ゲイシャ' });
      patch(s.products, 7, { icon: '追加_ゲイシャ' });
      patch(s.categories, 3, { icon: '追加_ゲイシャ' });
    });
    const res = deleteIcon(ICON.gesha) as { errors: ValidationError[] };
    expect(res.errors.map((e) => [e.tab, e.places[0]!.row])).toEqual([
      [BEAN_TAB, 5],
      [BEAN_TAB, 7],
      [CATEGORY_TAB, 3],
    ]);
  });

  it('表示をオフにしただけの豆（取扱終了ではない）が使っていても、消せない', () => {
    const gas = setup((s) => patch(s.products, 5, { icon: '追加_ゲイシャ', visible: false }));
    expect(deleteIcon(ICON.gesha)).toMatchObject({ ok: false, code: 'INVALID' });
    expect(gas.sheetWrites).toEqual([]);
  });

  it('取扱終了の豆とカテゴリだけが使っているアイコンは消せる。行が消え、使っていた行のアイコンの欄と更新番号は書き換えない。返り値は id', () => {
    const gas = setup((s) => {
      patch(s.products, 5, {
        icon: '追加_ゲイシャ',
        discontinued: true,
        visible: false,
        revision: 7,
      });
      patch(s.categories, 4, { icon: '追加_ゲイシャ', discontinued: true });
    });
    expect(deleteIcon(ICON.gesha)).toEqual({ ok: true, data: { id: ICON.gesha } });
    expect(lastRow(gas, ICON_TAB)).toBe(2);
    expect(shown(gas, ICON_TAB, 2, 'ID')).toBe(ICON.season);
    expect(shown(gas, BEAN_TAB, 5, 'アイコン')).toBe('追加_ゲイシャ');
    expect(shown(gas, BEAN_TAB, 5, '更新番号')).toBe('7');
    expect(shown(gas, CATEGORY_TAB, 4, 'アイコン')).toBe('追加_ゲイシャ');
    expect(writtenTabs(gas).filter((t) => t === BEAN_TAB || t === CATEGORY_TAB)).toEqual([]);
  });

  it('だれも使っていないアイコンは消せる', () => {
    const gas = setup();
    expect(deleteIcon(ICON.season)).toEqual({ ok: true, data: { id: ICON.season } });
    expect(lastRow(gas, ICON_TAB)).toBe(2);
  });

  it('更新番号が違えば CONFLICT で消さない', () => {
    const gas = setup((s) => patch(s.addedIcons, 3, { revision: 2 }));
    const res = deleteIcon(ICON.season, 1);
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT' });
    expect((res as { currentRevisions: unknown }).currentRevisions).toEqual({ [ICON.season]: 2 });
    expect(lastRow(gas, ICON_TAB)).toBe(3);
  });

  it('ロックが取れなければ BUSY で消さない', () => {
    const gas = setup();
    gas.config.lockAcquired = false;
    expect(deleteIcon(ICON.season)).toMatchObject({ ok: false, code: 'BUSY' });
    expect(lastRow(gas, ICON_TAB)).toBe(3);
  });

  it('保存先の行が0行なら INVALID（places は空）、2行以上なら INVALID（重なる行すべて）で、消さない', () => {
    const gas = setup();
    expect(deleteIcon('a0000000z')).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, places: [], column: null, message: NOT_FOUND(ICON_TAB) }],
    });
    const gas2 = setup((s) => patch(s.addedIcons, 3, { id: ICON.gesha }));
    expect(deleteIcon(ICON.gesha)).toMatchObject({
      ok: false,
      code: 'INVALID',
      errors: [{ tab: ICON_TAB, column: 'ID', places: [{ row: 2 }, { row: 3 }] }],
    });
    expect(gas.sheetWrites).toEqual([]);
    expect(lastRow(gas2, ICON_TAB)).toBe(3);
  });

  it('引数の形の誤り（id が文字列でない、revision が整数でない）は BAD_REQUEST', () => {
    const gas = setup();
    for (const args of [
      null,
      {},
      { id: 1, revision: 0 },
      { id: ICON.gesha, revision: '0' },
      { id: ICON.gesha, revision: -1 },
      { id: ICON.gesha },
    ]) {
      expect(call('deleteAddedIcon', args)).toMatchObject({ ok: false, code: 'BAD_REQUEST' });
    }
    expect(gas.sheetWrites).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// 純粋関数
// ---------------------------------------------------------------------------

describe('アイコンを使っている行の判定と、保存を止める誤りの絞り込み（純粋関数）', () => {
  const sheets = (): MenuSheets => {
    const s = eightBeans();
    usesGesha(s);
    return s;
  };

  it('rowsUsingIcon は、名前を使う豆とカテゴリの行の番号を、取扱終了かとともに返す。名前の前後の空白は読み取りと同じに無視する', () => {
    const s = sheets();
    patch(s.products, 7, { icon: ' 追加_ゲイシャ ' });
    expect(rowsUsingIcon(s, '追加_ゲイシャ')).toEqual([
      { tab: BEAN_TAB, row: 2, id: beanId(1), discontinued: false },
      { tab: BEAN_TAB, row: 5, id: beanId(4), discontinued: true },
      { tab: BEAN_TAB, row: 7, id: beanId(6), discontinued: false },
      { tab: CATEGORY_TAB, row: 3, id: CATEGORY.special, discontinued: false },
    ]);
    expect(rowsUsingIcon(s, '追加_なし')).toEqual([]);
  });

  it('rowsUsingIcon は、名前が空なら、アイコンの欄が空の行を使っているとは数えない', () => {
    expect(rowsUsingIcon(sheets(), '')).toEqual([]);
  });

  it('iconInUseErrors は、取扱終了にしていない行だけを、使っている行ごとの誤りにする。使っていなければ空', () => {
    const errors = iconInUseErrors(sheets(), '追加_ゲイシャ');
    expect(errors.map((e) => [e.tab, e.places[0]!.row, e.column])).toEqual([
      [BEAN_TAB, 2, 'アイコン'],
      [CATEGORY_TAB, 3, 'アイコン'],
    ]);
    expect(errors[0]!.message).toBe(
      '豆 2行目『エチオピア』がアイコン『追加_ゲイシャ』を使っているので、消せません。豆のアイコンを変えてから、もう一度消してください',
    );
    expect(iconInUseErrors(sheets(), '追加_季節')).toEqual([
      expect.objectContaining({ tab: BEAN_TAB, places: [{ row: 6, rowId: beanId(5) }] }),
    ]);
    const s = sheets();
    patch(s.products, 2, { icon: '' });
    patch(s.categories, 3, { icon: '' });
    expect(iconInUseErrors(s, '追加_ゲイシャ')).toEqual([]);
  });

  it('rewritesIconReferences は、元の名前が空でなく、新しい名前と違い、ほかに同じ名前の行がないときだけ true', () => {
    const rows = [
      addedIconRow('a0000000a', '追加_ゲイシャ'),
      addedIconRow('a0000000b', '追加_季節'),
      addedIconRow('a0000000c', '追加_季節'),
      addedIconRow('a0000000d', ''),
    ];
    const icons = { rows, rowNumbers: [2, 3, 4, 5] };
    expect(rewritesIconReferences(icons, 0, '追加_ゲイシャ改')).toBe(true);
    expect(rewritesIconReferences(icons, 0, '追加_ゲイシャ')).toBe(false);
    expect(rewritesIconReferences(icons, 1, '追加_季節改')).toBe(false);
    expect(rewritesIconReferences(icons, 3, '追加_新')).toBe(false);
    expect(rewritesIconReferences({ rows: [], rowNumbers: [] }, -1, '追加_新')).toBe(false);
  });

  it('addedIconErrorsToStop は、アイコンタブの誤りのうち、保存する行の ID が places にあるものだけを返す。タブ全体の誤りとほかの行の誤りは止めない', () => {
    const err = (
      tab: ValidationError['tab'],
      places: ValidationError['places'],
    ): ValidationError => ({ tab, places, column: '名前', message: 'x' });
    const mine = err(ICON_TAB, [{ row: 2, rowId: ICON.gesha }]);
    const both = err(ICON_TAB, [
      { row: 2, rowId: ICON.gesha },
      { row: 3, rowId: ICON.season },
    ]);
    const others = [
      err(ICON_TAB, [{ row: 3, rowId: ICON.season }]),
      err(ICON_TAB, []),
      err(BEAN_TAB, [{ row: 2, rowId: ICON.gesha }]),
    ];
    expect(addedIconErrorsToStop([mine, both, ...others], ICON.gesha)).toEqual([mine, both]);
  });
});

describe('モジュールの操作の一覧', () => {
  it('adminOps に、このタスクの5つの操作があり、どれも操作の一覧 MODULE_OPS にある', () => {
    for (const op of [
      'getOrderChoices',
      'saveOrderChoice',
      'listAddedIcons',
      'saveAddedIcon',
      'deleteAddedIcon',
    ]) {
      expect(mod.adminOps).toContain(op);
      expect(MODULE_OPS as readonly string[]).toContain(op);
    }
  });

  it('注文時の選択肢の行を消す操作は、adminOps にない', () => {
    expect(mod.adminOps.some((o) => /^delete.*OrderChoice/.test(o))).toBe(false);
  });
});
