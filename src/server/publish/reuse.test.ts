// 検証の関数を、メニュー OUCA と管理画面（T4-8）が同じものを呼ぶこと、メニュー OUCA に下書きの照合がないこと。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLOCK, bookWith, eightBeans } from '../../../test/helpers/publish-book';
import { patch, toRaw } from '../../../test/helpers/menu-fixtures';
import { ctxOf } from '../../../test/helpers/sheet-book';
import { readMenuSheets } from '../../shared/menu/read';
import { validateMenu } from '../../shared/menu/validate';
import { preparePublish, publishMenu } from './publish';

vi.mock('../../shared/menu/validate', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../shared/menu/validate')>();
  return { ...actual, validateMenu: vi.fn(actual.validateMenu) };
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(validateMenu).mockClear();
});

describe('シナリオ: 検証は1つの純粋関数で、メニュー OUCA と管理画面が同じものを使う', () => {
  it('公開の準備（管理画面の公開操作が呼ぶ）とメニュー OUCA の公開が、同じ validateMenu を呼び、同じ誤りを返す', () => {
    const sheets = eightBeans();
    patch(sheets.products, 5, { category: '存在しない' });
    const expected = validateMenu(readMenuSheets(toRaw(sheets)));
    expect(expected.length).toBeGreaterThan(0);
    vi.mocked(validateMenu).mockClear();

    const gas = bookWith(sheets);
    const prepared = preparePublish(SpreadsheetApp.getActive()!, CLOCK);
    expect(vi.mocked(validateMenu)).toHaveBeenCalled();
    expect(prepared.type === 'invalid' && prepared.errors).toEqual(expected);

    vi.mocked(validateMenu).mockClear();
    publishMenu(ctxOf(), CLOCK);
    expect(vi.mocked(validateMenu)).toHaveBeenCalled();
    for (const e of expected) expect(gas.alerts[0]).toContain(e.message);
  });

  it('誤りの出し方だけが違う: 公開の準備は、ダイアログもメモも出さず、誤りの一覧を返すだけ', () => {
    const sheets = eightBeans();
    patch(sheets.products, 5, { category: '存在しない' });
    const gas = bookWith(sheets);
    gas.resetRecords();
    const prepared = preparePublish(SpreadsheetApp.getActive()!, CLOCK);
    expect(prepared.type).toBe('invalid');
    expect(gas.alerts).toEqual([]);
    expect(gas.toasts).toEqual([]);
    expect(gas.sheetWrites).toEqual([]);
  });
});

describe('シナリオ: メニュー OUCA の公開は下書きの照合を行わない', () => {
  it('確認の呼び出しも下書きを表す値も渡さずに、公開が最後まで進み、ハッシュを作る GAS の関数（computeDigest）を呼ばない', () => {
    const gas = bookWith(eightBeans());
    const digest = vi.spyOn(Utilities, 'computeDigest');
    publishMenu(ctxOf(), CLOCK);
    expect(digest).not.toHaveBeenCalled();
    expect(gas.toasts).toEqual(['8種類を公開しました']);
    expect(gas.tab('_公開データ')!.displayRow(1, 5)[4]).toBe('');
  });

  it('続けて2回押しても、前回の確認の状態に頼らず、どちらも公開される', () => {
    const gas = bookWith(eightBeans());
    publishMenu(ctxOf(), CLOCK);
    publishMenu(ctxOf(), { ...CLOCK, suffix: 'zz99' });
    expect(gas.toasts).toEqual(['8種類を公開しました', '8種類を公開しました']);
  });
});
