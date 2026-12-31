// #259
// カテゴリの削除 deleteCategory と、使っている足したアイコンの削除（docs/to-be/spec/admin-api.md §2、§5.4、§5.12、validation.md §3）。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BEAN_TAB,
  CATEGORY_TAB,
  call,
  setup,
  shown,
  usesStandard,
  writes,
} from '../../../test/helpers/categories-ops';
import {
  CATEGORY,
  addRow,
  patch,
  rowOf,
  withAddedIcons,
} from '../../../test/helpers/menu-fixtures';
import { beanId } from '../../../test/helpers/publish-book';
import * as mod from '../module';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const remove = (id: string, revision = 0) => call('deleteCategory', { id, revision });
const errorsOf = (res: ReturnType<typeof call>) => (res as { errors: unknown[] }).errors;

describe('シナリオ: 豆が使っている価格カテゴリは削除しない', () => {
  const NAME = 'シナリオ: 豆が使っている価格カテゴリは削除しない';

  it(`${NAME}（非表示の豆だけが使っていても、行は消えず、使っている豆の行が誤りとして返る）`, () => {
    const gas = setup((s) => {
      usesStandard([5])(s);
      patch(s.products, 5, { visible: false });
    });
    const res = remove(CATEGORY.standard);
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect(errorsOf(res)).toEqual([
      {
        tab: '豆',
        places: [{ row: 5, rowId: beanId(4) }],
        column: 'カテゴリ',
        message:
          '豆 5行目『ケニア』がカテゴリ『STANDARD』を使っているので、消せません。豆のカテゴリを変えるか、豆を削除してから、もう一度消してください',
        target: 'ケニア',
        content:
          '価格カテゴリ『STANDARD』を使っているので、消せません。豆の価格カテゴリを変えるか、豆を削除してから、もう一度消してください',
      },
    ]);
    expect(shown(gas, CATEGORY_TAB, 2, '名前')).toBe('STANDARD');
    expect(gas.events.some((e) => /deleteRow/.test(e))).toBe(false);
  });

  it(`${NAME}（表示の豆2つと非表示の豆1つが使っていれば、豆ごとに3件の誤りを、行の順に返す）`, () => {
    setup((s) => {
      usesStandard([3, 5, 9])(s);
      patch(s.products, 9, { visible: false });
    });
    expect(errorsOf(remove(CATEGORY.standard))).toMatchObject(
      [3, 5, 9].map((row) => ({ tab: '豆', places: [{ row }], column: 'カテゴリ' })),
    );
  });

  it(`${NAME}（使っている豆の名前と ID が空でも、行の番号を含まず、助詞で始まらない内容の文を返す）`, () => {
    setup((s) => {
      usesStandard([5])(s);
      patch(s.products, 5, { name: '', id: '' });
    });
    expect(errorsOf(remove(CATEGORY.standard))).toEqual([
      {
        tab: '豆',
        places: [{ row: 5, rowId: null }],
        column: 'カテゴリ',
        message:
          '豆 5行目がカテゴリ『STANDARD』を使っているので、消せません。豆のカテゴリを変えるか、豆を削除してから、もう一度消してください',
        target: '名前のない豆',
        content:
          '価格カテゴリ『STANDARD』を使っているので、消せません。豆の価格カテゴリを変えるか、豆を削除してから、もう一度消してください',
      },
    ]);
  });

  it(`${NAME}（更新番号が違っても、使っているかの判定が先で INVALID。使っていなければ CONFLICT）`, () => {
    const gas = setup((s) => patch(s.categories, 4, { revision: 3 }));
    expect(remove(CATEGORY.standard, 9)).toMatchObject({ ok: false, code: 'INVALID' });
    expect(remove(CATEGORY.limited, 2)).toMatchObject({
      ok: false,
      code: 'CONFLICT',
      currentRevisions: { [CATEGORY.limited]: 3 },
    });
    expect(gas.tab(CATEGORY_TAB)!.lastRow()).toBe(4);
  });

  it(`${NAME}（どの豆も使っていないカテゴリは消え、消した行の ID が返る。豆タブには書かない）`, () => {
    const gas = setup();
    expect(remove(CATEGORY.special)).toEqual({ ok: true, data: { id: CATEGORY.special } });
    expect([2, 3].map((r) => shown(gas, CATEGORY_TAB, r, '名前'))).toEqual(['STANDARD', 'LIMITED']);
    expect(gas.tab(CATEGORY_TAB)!.lastRow()).toBe(3);
    expect(writes(gas).filter((e) => e.startsWith(`sheet:${BEAN_TAB}:`))).toEqual([]);
    expect(mod.adminOps).toContain('deleteCategory');
  });

  it(`${NAME}（同じ名前のカテゴリの行がほかにもあれば、使っている豆があっても消す）`, () => {
    const gas = setup((s) =>
      addRow(s.categories, 5, { ...rowOf(s.categories, 2), id: 'c9s9t9d9b' }),
    );
    expect(remove('c9s9t9d9b')).toEqual({ ok: true, data: { id: 'c9s9t9d9b' } });
    expect(gas.tab(CATEGORY_TAB)!.lastRow()).toBe(4);
  });

  it(`${NAME}（名前が空のカテゴリは、カテゴリが空の豆があっても消す）`, () => {
    const gas = setup((s) => {
      patch(s.categories, 4, { name: '' });
      patch(s.products, 3, { category: '' });
    });
    expect(remove(CATEGORY.limited)).toMatchObject({ ok: true });
    expect(gas.tab(CATEGORY_TAB)!.lastRow()).toBe(3);
  });

  it(`${NAME}（行がない、2行ある、引数の形が違う、ロックが取れないときは消さない）`, () => {
    const gas = setup((s) => patch(s.categories, 4, { id: CATEGORY.special }));
    expect(remove('c0c0c0c0c')).toMatchObject({
      code: 'INVALID',
      errors: [{ tab: 'カテゴリ', places: [], target: '商品の共通設定' }],
    });
    expect(remove(CATEGORY.special)).toMatchObject({
      code: 'INVALID',
      errors: [{ places: [{ row: 3 }, { row: 4 }], column: 'ID' }],
    });
    for (const args of [null, {}, { id: 1, revision: 0 }, { id: CATEGORY.standard }]) {
      expect(call('deleteCategory', args)).toMatchObject({ code: 'BAD_REQUEST' });
    }
    expect(gas.tab(CATEGORY_TAB)!.lastRow()).toBe(4);
    const locked = setup();
    locked.config.lockAcquired = false;
    expect(remove(CATEGORY.special)).toMatchObject({ code: 'BUSY' });
    expect(locked.tab(CATEGORY_TAB)!.lastRow()).toBe(4);
  });
});

describe('シナリオ: 非表示の豆が使う足したアイコンは消せない', () => {
  const NAME = 'シナリオ: 非表示の豆が使う足したアイコンは消せない';

  it(`${NAME}（非表示の豆だけが使っていても、アイコンの行は消えず、使っている豆の行が誤りとして返る）`, () => {
    const gas = setup((s) => {
      withAddedIcons(s);
      patch(s.products, 5, { icon: '追加_ゲイシャ', visible: false });
    });
    const res = call('deleteAddedIcon', { id: 'a3k5m7n9p', revision: 0 });
    expect(res).toMatchObject({ ok: false, code: 'INVALID' });
    expect(errorsOf(res)).toEqual([
      {
        tab: '豆',
        places: [{ row: 5, rowId: beanId(4) }],
        column: 'アイコン',
        message:
          '豆 5行目『ケニア』がアイコン『追加_ゲイシャ』を使っているので、消せません。豆のアイコンを変えてから、もう一度消してください',
        target: 'ケニア',
        content:
          'アイコン『追加_ゲイシャ』を使っているので、消せません。豆のアイコンを変えてから、もう一度消してください',
      },
    ]);
    expect(gas.tab('アイコン')!.lastRow()).toBe(3);
  });

  it(`${NAME}（カテゴリが使っているときの内容の文は、価格カテゴリと書く）`, () => {
    setup((s) => {
      withAddedIcons(s);
      patch(s.categories, 4, { icon: '追加_季節' });
    });
    expect(errorsOf(call('deleteAddedIcon', { id: 'a4l6n8q1r', revision: 0 }))).toMatchObject([
      {
        tab: 'カテゴリ',
        places: [{ row: 4 }],
        column: 'アイコン',
        target: '価格カテゴリ LIMITED',
        content:
          'アイコン『追加_季節』を使っているので、消せません。価格カテゴリのアイコンを変えてから、もう一度消してください',
      },
    ]);
  });
});
