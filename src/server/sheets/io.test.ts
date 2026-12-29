// シートの読み書きの基本（docs/to-be/spec/loader.md §14.10、sheets.md §1）。見出しで列を探す、表示されている値で読む、入力した文字を数式にせずに書く。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../../test/fakes/gas';
import { findColumn, lastDataRow, lastDataRowInValues, readTable, writeInputTexts } from './io';

afterEach(() => {
  vi.unstubAllGlobals();
});

const sheetOf = (name: string, rows: unknown[][]) => {
  const gas = installGas();
  gas.addTab(name, rows);
  const sheet = SpreadsheetApp.getActive()!.getSheetByName(name)!;
  return { gas, sheet };
};

describe('シナリオ: 見出しの前後の空白を取り除いて列を探す', () => {
  const NAME = 'シナリオ: 見出しの前後の空白を取り除いて列を探す';

  it(`${NAME}（前後に半角と全角の空白がある見出し「 焙煎度 」で、「焙煎度」の列が見つかる）`, () => {
    expect(findColumn(['ID', ' 焙煎度　', '名前'], '焙煎度')).toBe(1);
    expect(findColumn(['　焙煎度 '], '焙煎度')).toBe(0);
  });

  it(`${NAME}（探す見出しの側の空白も取り除く）`, () => {
    expect(findColumn(['ID', '焙煎度'], ' 焙煎度　')).toBe(1);
  });

  it(`${NAME}（シートの見出しが空白つきでも、行を読むと、取り除いた見出しの文字で欄に入る）`, () => {
    const { sheet } = sheetOf('豆', [
      [' 焙煎度 ', '名前'],
      ['3', 'エチオピア'],
    ]);
    const table = readTable(sheet);
    expect(table.rows).toEqual([{ 焙煎度: '3', 名前: 'エチオピア' }]);
  });

  it(`${NAME}（見出しの中の空白は取り除かない）`, () => {
    expect(findColumn(['焙 煎度'], '焙煎度')).toBeNull();
  });
});

describe('シナリオ: 列の順が入れ替わっていても見出しで読める', () => {
  it('シナリオ: 列の順が入れ替わっていても見出しで読める（「名前」と「カテゴリ」の列を入れ替えたシートでも、名前には名前の値、カテゴリにはカテゴリの値が入る）', () => {
    const normal = sheetOf('豆', [
      ['ID', '名前', 'カテゴリ'],
      ['b1', 'エチオピア', 'STANDARD'],
      ['b2', 'ケニア', 'SPECIAL'],
    ]);
    const swapped = sheetOf('豆', [
      ['ID', 'カテゴリ', '名前'],
      ['b1', 'STANDARD', 'エチオピア'],
      ['b2', 'SPECIAL', 'ケニア'],
    ]);
    expect(readTable(swapped.sheet).rows).toEqual(readTable(normal.sheet).rows);
    expect(readTable(swapped.sheet).rows[1]).toEqual({
      ID: 'b2',
      名前: 'ケニア',
      カテゴリ: 'SPECIAL',
    });
  });

  it('シナリオ: 列の順が入れ替わっていても見出しで読める（行の番号は、シートの行の番号。2行目から）', () => {
    const { sheet } = sheetOf('豆', [['名前'], ['a'], ['b']]);
    expect(readTable(sheet).rowNumbers).toEqual([2, 3]);
  });
});

describe('シナリオ: 見出しにない列を探すと見つからないことが分かる', () => {
  it('シナリオ: 見出しにない列を探すと見つからないことが分かる（探す関数は null を返す。0 や -1 ではない）', () => {
    expect(findColumn(['ID', '名前'], '産地')).toBeNull();
    expect(findColumn([], '産地')).toBeNull();
  });

  it('シナリオ: 見出しにない列を探すと見つからないことが分かる（行を読んだ結果にも、産地の欄は入らない）', () => {
    const { sheet } = sheetOf('豆', [
      ['ID', '名前'],
      ['b1', 'a'],
    ]);
    const row = readTable(sheet).rows[0]!;
    expect('産地' in row).toBe(false);
  });
});

describe('シナリオ: 表示されている値で読む', () => {
  it('シナリオ: 表示されている値で読む（数値 5 のセルは文字列「5」、オンのチェックボックスは文字「TRUE」、オフは「FALSE」、空は空の文字で返る）', () => {
    const { sheet } = sheetOf('豆', [
      ['量', '表示', '売り切れ', '説明'],
      [5, true, false, ''],
    ]);
    expect(readTable(sheet).rows).toEqual([{ 量: '5', 表示: 'TRUE', 売り切れ: 'FALSE', 説明: '' }]);
  });

  it('シナリオ: 表示されている値で読む（getDisplayValues で読む。getValues では読まない）', () => {
    const { gas, sheet } = sheetOf('豆', [['量'], [5]]);
    gas.resetRecords();
    readTable(sheet);
    expect(gas.sheetTouches).toContain('range.getDisplayValues');
    expect(gas.sheetTouches).not.toContain('range.getValues');
  });
});

describe('シナリオアウトライン: お客さんの入力を数式として動かさずに書く', () => {
  const NAME = 'シナリオアウトライン: お客さんの入力を数式として動かさずに書く';
  const examples: [string, string][] = [
    ['=1+1', "'=1+1"],
    ['+SUM(1)', "'+SUM(1)"],
    ['岡本', "'岡本"],
    ["'abc", "''abc"],
    ['=SUM(A1)', "'=SUM(A1)"],
    ['-1', "'-1"],
  ];
  for (const [input, written] of examples) {
    it(`${NAME}（入力「${input}」は、書く値「${written}」になり、セルは数式にならず、入力の文字が表示される）`, () => {
      const { gas, sheet } = sheetOf('DB', [['状態', '受付番号', '受付日時', '名前']]);
      writeInputTexts(sheet, 2, 4, [input]);
      expect(gas.writtenValues.at(-1)).toMatchObject({
        tab: 'DB',
        row: 2,
        col: 4,
        values: [[written]],
      });
      expect(gas.tab('DB')!.formula(2, 4)).toBe('');
      expect(gas.tab('DB')!.display(2, 4)).toBe(input);
    });
  }

  it(`${NAME}（空の文字は、空のまま書く。' を付けない）`, () => {
    const { gas, sheet } = sheetOf('DB', [['名前', '備考']]);
    writeInputTexts(sheet, 2, 1, ['', '']);
    expect(gas.writtenValues.at(-1)!.values).toEqual([['', '']]);
  });

  it(`${NAME}（1行に複数の文字を、1回の書き込みで書く。行と列の位置は、指定した場所から）`, () => {
    const { gas, sheet } = sheetOf('DB', [['a', 'b', 'c']]);
    writeInputTexts(sheet, 3, 2, ['x', '=y', '']);
    expect(gas.writtenValues.filter((w) => w.tab === 'DB')).toHaveLength(1);
    expect(gas.writtenValues.at(-1)).toMatchObject({ row: 3, col: 2, values: [["'x", "'=y", '']] });
  });
});

// #234
describe('データが入っている最後の行（lastDataRow / lastDataRowInValues）', () => {
  it('空のシートは 0、見出しだけでチェックボックスが 1000 行目まであるシートは 1 を返す', () => {
    const empty = sheetOf('空', []);
    expect(lastDataRow(empty.sheet, ['表示'])).toBe(0);

    const { sheet } = sheetOf('豆', [['名前', '表示']]);
    const rule = SpreadsheetApp.newDataValidation()
      .requireCheckbox()
      .setAllowInvalid(false)
      .build();
    sheet.getRange(2, 2, 999, 1).setDataValidation(rule);
    expect(sheet.getLastRow()).toBe(1000);
    expect(lastDataRow(sheet, ['表示'])).toBe(1);
  });

  it('末尾の全角空白だけの行とオフのチェックボックスだけの行は数えず、オンのチェックボックスや文字のある最後の行を返す', () => {
    expect(
      lastDataRowInValues(
        [
          ['名前', '表示'],
          ['ケニア', 'FALSE'],
          ['', 'TRUE'],
          ['　 ', 'FALSE'],
          ['', 'FALSE'],
        ],
        ['表示'],
      ),
    ).toBe(3);
  });

  it('オーナーが足した列（見出しあり・見出しなし）だけに値がある行もデータのある行として数える', () => {
    expect(
      lastDataRowInValues(
        [
          ['名前', '表示', 'メモ', ''],
          ['ケニア', 'TRUE', '', ''],
          ['', 'FALSE', 'オーナーのメモ', ''],
          ['', 'FALSE', '', ''],
        ],
        ['表示'],
      ),
    ).toBe(3);
    expect(
      lastDataRowInValues(
        [
          ['名前', '表示', ''],
          ['ケニア', 'TRUE', ''],
          ['', 'FALSE', '見出しなしのメモ'],
          ['', 'FALSE', ''],
        ],
        ['表示'],
      ),
    ).toBe(3);
  });
});
