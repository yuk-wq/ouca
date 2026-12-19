// シートの表示の値から、読み取りの入力を集める（GAS を呼ぶ薄い層）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bookWith, eightBeans } from '../../../test/helpers/publish-book';
import { withAddedIcons, withGrind } from '../../../test/helpers/menu-fixtures';
import { readMenuSheets } from '../../shared/menu/read';
import { collectRawMenuSheets } from './collect';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('シナリオ: 注文時の選択肢タブとアイコンタブを読んで、メニューに入れる（シートから集める）', () => {
  it('検証する12のタブをシートの表示の値で読み、読み取ると元の入力に戻る（注文時の選択肢とアイコンも含む）', () => {
    const sheets = withAddedIcons(withGrind(eightBeans()));
    bookWith(sheets);
    const raw = collectRawMenuSheets(SpreadsheetApp.getActive()!);
    expect(readMenuSheets(raw)).toStrictEqual(sheets);
  });

  it('`_リスト` タブのアイコンの列（B列）を、アイコンの候補として集める。空のセルは候補にならない', () => {
    bookWith(eightBeans(), { icons: ['果物_みかん', '', '果物_りんご'] });
    const sheets = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(sheets.iconCandidates).toEqual(['果物_みかん', '果物_りんご']);
  });

  it('`_リスト` タブがなければ、アイコンの候補は空（例外にしない）', () => {
    const gas = bookWith(eightBeans());
    gas.removeTab('_リスト');
    const sheets = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(sheets.iconCandidates).toEqual([]);
  });

  it('タブがなければ、そのタブは空として読む（検証が「表示中の豆が0件」などの誤りにする）', () => {
    const gas = bookWith(eightBeans());
    gas.removeTab('豆');
    const sheets = readMenuSheets(collectRawMenuSheets(SpreadsheetApp.getActive()!));
    expect(sheets.products.rows).toEqual([]);
    expect(sheets.categories.rows).not.toEqual([]);
  });

  it('値の読みだけで、シートに書かない', () => {
    const gas = bookWith(eightBeans());
    gas.resetRecords();
    collectRawMenuSheets(SpreadsheetApp.getActive()!);
    expect(gas.sheetWrites).toEqual([]);
  });
});
