// 読み取りから検証までを通したテスト（表示の文字の配列 → readMenuSheets → validateMenu）。
import { describe, expect, it } from 'vitest';
import {
  BEAN,
  CATEGORY,
  ITEM,
  baseSheets,
  err,
  headerRowOf,
  rawRowOf,
  toRaw,
} from '../../../test/helpers/menu-fixtures';
import { readMenuSheets } from './read';
import type { RawMenuSheets } from './types';
import { validateMenu } from './validate';

const run = (raw: RawMenuSheets) => validateMenu(readMenuSheets(raw));

/** 表示の文字の配列を、書き換えられる形で取り出す。 */
const rowsOf = (raw: RawMenuSheets, key: keyof RawMenuSheets) => raw[key] as unknown[][];

describe('基準の入力（セルの表示の文字の配列）を通す', () => {
  it('検証の入力を表示の文字に戻して読むと、元の入力と同じになる', () => {
    expect(readMenuSheets(toRaw(baseSheets()))).toStrictEqual(baseSheets());
  });

  it('誤りのない表示の文字の配列は、読み取って検証すると誤りの一覧が空になる', () => {
    expect(run(toRaw(baseSheets()))).toStrictEqual([]);
  });
});

describe('シナリオ: 空の行は飛ばし、行の番号はシートのままにする（読み取って検証する）', () => {
  it('豆タブの3行目がすべて空で、4行目に豆がある: 3行目は誤りにならず、4行目の誤りは「豆 4行目」として知らされる', () => {
    const raw = toRaw(baseSheets());
    // 2行目 エチオピア、3行目（空）、4行目 カテゴリのない豆、5行目 ケニア
    rowsOf(raw, 'products')[3] = rawRowOf('products', {
      id: 'b5a1b2c3d',
      visible: 'TRUE',
      name: 'コロンビア',
      values: JSON.stringify({ [ITEM.roast]: 4, [ITEM.acid]: 3 }),
      revision: '0',
    });
    expect(readMenuSheets(raw).products.rowNumbers).toEqual([2, 4, 5]);
    expect(run(raw)).toStrictEqual([
      err('豆', [[4, 'b5a1b2c3d']], 'カテゴリ', '豆 4行目『コロンビア』カテゴリが空です'),
    ]);
  });
});

describe('シナリオ: 必須の欄が空のとき、場所つきの誤りが返る（読み取って検証する）', () => {
  it('豆 5行目「ケニア」の項目の値に、焙煎度の値がない', () => {
    const raw = toRaw(baseSheets());
    const col = headerRowOf('products').indexOf('項目の値');
    rowsOf(raw, 'products')[4]![col] = JSON.stringify({ [ITEM.acid]: 3 });
    expect(run(raw)).toStrictEqual([
      err('豆', [[5, BEAN.kenya]], '項目の値', '豆 5行目『ケニア』焙煎度が空です', ITEM.roast),
    ]);
  });
});

describe('シナリオ: セルの表示の文字が、行の型に直る（検証までの確認）', () => {
  it('数として読めない文字（¥500、五百）は、文字のまま検証に渡り、「0以上の整数ではありません」になる', () => {
    const raw = toRaw(baseSheets());
    const header = headerRowOf('categories');
    rowsOf(raw, 'categories')[1]![header.indexOf('100g価格')] = '¥500';
    const beanHeader = headerRowOf('products');
    rowsOf(raw, 'products')[4]![beanHeader.indexOf('100g価格')] = '五百';
    expect(run(raw)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        '100g価格',
        '豆 5行目『ケニア』100g価格が0以上の整数ではありません',
      ),
      err(
        'カテゴリ',
        [[2, CATEGORY.standard]],
        '100g価格',
        'カテゴリ 2行目『STANDARD』100g価格が0以上の整数ではありません',
      ),
    ]);
  });

  it('設定の数の行（刻みg）が 0: 設定 10行目の誤りになる', () => {
    const raw = toRaw(baseSheets());
    const row = rowsOf(raw, 'settings').find((r) => r[0] === '刻みg');
    row![1] = '0';
    expect(run(raw)).toStrictEqual([
      err('設定', [[10, null]], '刻みg', '設定 10行目『刻みg』の値が1以上の整数ではありません'),
    ]);
  });

  it('設定の行が足りないとき（行を消したとき）は、タブ全体の誤りになる', () => {
    const raw = toRaw(baseSheets());
    const rows = rowsOf(raw, 'settings');
    rows.splice(
      rows.findIndex((r) => r[0] === '通知先メール'),
      1,
    );
    expect(run(raw)).toStrictEqual([err('設定', [], null, '設定『通知先メール』の行がありません')]);
  });

  it('取扱終了のチェックボックスが TRUE で、表示もオンの豆: 取扱終了の誤りになる', () => {
    const raw = toRaw(baseSheets());
    const header = headerRowOf('products');
    rowsOf(raw, 'products')[4]![header.indexOf('取扱終了')] = 'TRUE';
    expect(run(raw)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        '表示',
        '豆 5行目『ケニア』は取扱終了なのに、表示になっています',
      ),
    ]);
  });

  it('項目の値のセルが JSON として読めない: その誤りだけが返る', () => {
    const raw = toRaw(baseSheets());
    rowsOf(raw, 'products')[4]![headerRowOf('products').indexOf('項目の値')] = '{"i2r4t6y8u":4,';
    expect(run(raw)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        '項目の値',
        '豆 5行目『ケニア』項目の値が JSON の形になっていません',
      ),
    ]);
  });

  it('選択肢タブの味わいの2行目が数でない文字: 更新番号が数ではありません', () => {
    const raw = toRaw(baseSheets());
    rowsOf(raw, 'options')[1]![0] = 'ナッツ';
    expect(run(raw)).toStrictEqual([
      err('選択肢', [[2, null]], '味わい', '選択肢 2行目『味わい』の更新番号が数ではありません'),
    ]);
  });

  it('選択肢タブの候補の誤りは、候補のセルの行の番号（3行目から）で知らされる', () => {
    const raw = toRaw(baseSheets());
    rowsOf(raw, 'options')[3]![0] = 'ナッツ';
    expect(run(raw)).toStrictEqual([
      err(
        '選択肢',
        [
          [3, null],
          [4, null],
        ],
        '味わい',
        '選択肢 3行目と4行目の『味わい』の候補『ナッツ』が重なっています',
      ),
    ]);
  });
});
