// 誤りの場所に付けるセルのメモ（validation.md §1.5）。メモの置き場の計算と、消すメモの判断。
import { describe, expect, it } from 'vitest';
import { err, headerRowOf } from '../../../test/helpers/menu-fixtures';
import { OUCA_NOTE_PREFIX, planNotes, withoutOucaNotes } from './notes';

const headers: Record<string, readonly string[]> = {
  豆: headerRowOf('products'),
  設定: headerRowOf('settings'),
  選択肢: ['味わい', '産地'],
  カテゴリ: headerRowOf('categories'),
};
const col = (tab: string, header: string) => (headers[tab] ?? []).indexOf(header) + 1;

describe('シナリオ: 誤りがあれば公開せず、場所つきで知らされる（メモの置き場）', () => {
  it('誤りの行と、column の見出しの列が交わるセルに、「OUCA: 」を付けた文言のメモを付ける', () => {
    const message = '豆 5行目『ケニア』焙煎度が空です';
    expect(
      planNotes([err('豆', [[5, 'b7k2m9q4x']], '項目の値', message, 'i2r4t6y8u')], headers),
    ).toEqual([{ tab: '豆', row: 5, column: col('豆', '項目の値'), note: `OUCA: ${message}` }]);
  });

  it('メモの先頭の固定の文字は「OUCA:」で、次の公開の前に消すものと同じ', () => {
    const [cell] = planNotes([err('豆', [[2, null]], '名前', '豆 2行目 名前が空です')], headers);
    expect(cell?.note.startsWith(OUCA_NOTE_PREFIX)).toBe(true);
  });

  it('重なりの誤りは、重なる行ごとに同じ文言のメモを付ける（豆の名前が3行目と5行目で重なる）', () => {
    const message = '豆 3行目と5行目の名前が重なっています';
    const cells = planNotes(
      [
        err(
          '豆',
          [
            [3, 'b1'],
            [5, 'b2'],
          ],
          '名前',
          message,
        ),
      ],
      headers,
    );
    expect(cells).toEqual([
      { tab: '豆', row: 3, column: col('豆', '名前'), note: `OUCA: ${message}` },
      { tab: '豆', row: 5, column: col('豆', '名前'), note: `OUCA: ${message}` },
    ]);
  });

  it('ID の重なりは、ID の列のセルに付ける', () => {
    const [cell] = planNotes(
      [
        err(
          'カテゴリ',
          [
            [3, 'c1'],
            [5, 'c1'],
          ],
          'ID',
          'カテゴリ 3行目と5行目の ID が重なっています',
        ),
      ],
      headers,
    );
    expect(cell?.column).toBe(col('カテゴリ', 'ID'));
  });

  it('設定タブの誤りは、column が設定名でも、「値」の列のセルに付ける', () => {
    const [cell] = planNotes(
      [err('設定', [[10, null]], '刻みg', '設定 10行目『刻みg』の値が1以上の整数ではありません')],
      headers,
    );
    expect(cell).toMatchObject({ tab: '設定', row: 10, column: col('設定', '値') });
  });

  it('選択肢タブの誤りは、column の項目名の見出しがある列の、候補のセルの行に付ける', () => {
    const [cell] = planNotes(
      [
        err(
          '選択肢',
          [[4, null]],
          '産地',
          '選択肢 4行目の『産地』の候補『ブラジル』が重なっています',
        ),
      ],
      headers,
    );
    expect(cell).toMatchObject({ tab: '選択肢', row: 4, column: 2 });
  });

  it('同じセルに複数の誤りがあるときは、1つのメモに文言を改行で並べ、「OUCA: 」は先頭にだけ付ける', () => {
    const cells = planNotes(
      [
        err('豆', [[5, 'b1']], '項目の値', '豆 5行目『ケニア』焙煎度が空です'),
        err('豆', [[5, 'b1']], '項目の値', '豆 5行目『ケニア』酸味が空です'),
      ],
      headers,
    );
    expect(cells).toEqual([
      {
        tab: '豆',
        row: 5,
        column: col('豆', '項目の値'),
        note: 'OUCA: 豆 5行目『ケニア』焙煎度が空です\n豆 5行目『ケニア』酸味が空です',
      },
    ]);
  });

  it('タブ全体の誤り（places が空）と、column が null の誤りには、メモを付けない', () => {
    expect(planNotes([err('豆', [], null, '表示中の豆が0件です')], headers)).toEqual([]);
    expect(planNotes([err('豆', [[2, null]], null, '豆 2行目 なにか')], headers)).toEqual([]);
  });

  it('見出しに列がないとき（見出しを直接直したなど）は、メモを付けない', () => {
    expect(
      planNotes([err('豆', [[2, null]], '存在しない見出し', '豆 2行目 なにか')], headers),
    ).toEqual([]);
  });

  it('メモの並びは、タブの順、行の順、列の順（誤りの並びによらず同じ）', () => {
    const a = err('カテゴリ', [[2, null]], 'ID', 'カテゴリ 2行目 a');
    const b = err('豆', [[9, null]], '名前', '豆 9行目 b');
    const c = err('豆', [[3, null]], '名前', '豆 3行目 c');
    const tabs = planNotes([a, b, c], headers).map((n) => [n.tab, n.row]);
    expect(tabs).toEqual([
      ['豆', 3],
      ['豆', 9],
      ['カテゴリ', 2],
    ]);
    expect(planNotes([c, b, a], headers).map((n) => [n.tab, n.row])).toEqual(tabs);
  });
});

describe('シナリオ: 誤りがあれば公開せず、場所つきで知らされる（前回のメモを消す）', () => {
  it('「OUCA:」で始まるメモだけを、メモを消す null にし（メモのないセルの空の文字も null にし）、オーナーが付けたメモは残す', () => {
    expect(
      withoutOucaNotes([
        ['OUCA: 豆 5行目『ケニア』焙煎度が空です', '来週入荷'],
        ['', 'OUCA:改行の前\n続き'],
        ['OUCA について', ''],
      ]),
    ).toEqual([
      [null, '来週入荷'],
      [null, null],
      ['OUCA について', null],
    ]);
  });

  it('消すメモがなければ null（何も書かない）', () => {
    expect(withoutOucaNotes([['', '来週入荷']])).toBeNull();
    expect(withoutOucaNotes([])).toBeNull();
  });
});
