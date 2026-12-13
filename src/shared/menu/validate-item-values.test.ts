// 選択式の値と選択肢タブ（validation.md §2.6）、豆の項目の値の形（§2.7）、取扱終了（§2.8）。
import { describe, expect, it } from 'vitest';
import {
  BEAN,
  ITEM,
  addRow,
  baseSheets,
  err,
  patch,
  rowOf,
  setValues,
  withValues,
} from '../../../test/helpers/menu-fixtures';
import { validateMenu } from './validate';

const kenya = (message: string, itemId?: string) =>
  err('豆', [[5, BEAN.kenya]], '項目の値', message, itemId);

const kenyaWith = (extra: Record<string, unknown>) => {
  const s = baseSheets();
  setValues(s, 5, withValues(extra));
  return s;
};

describe('シナリオ: 選択式の値に候補にない値があると誤りになる', () => {
  it('味わいの値が「ナッツ」と「チョコ」で、選択肢タブの候補は「ナッツ」と「ベリー」: 「チョコ」が1件の誤りで返る', () => {
    expect(validateMenu(kenyaWith({ [ITEM.taste]: ['ナッツ', 'チョコ'] }))).toStrictEqual([
      kenya('豆 5行目『ケニア』味わいに候補にない値『チョコ』があります', ITEM.taste),
    ]);
  });
});

describe('validation.md §2.6 の例（複数選択の値、選択肢タブ）', () => {
  it.each([[['ナッツ']], [['ナッツ', 'ベリー']], [[]]])(
    '豆 5行目の味わいが %j: 誤りなし',
    (value) => {
      expect(validateMenu(kenyaWith({ [ITEM.taste]: value }))).toStrictEqual([]);
    },
  );

  it('豆 5行目の味わいのキーがない: 誤りなし', () => {
    expect(validateMenu(baseSheets())).toStrictEqual([]);
  });

  it('豆 5行目の味わいが「チョコ」「キャラメル」: 候補にない値を1件の誤りにまとめて並べる', () => {
    expect(validateMenu(kenyaWith({ [ITEM.taste]: ['チョコ', 'キャラメル'] }))).toStrictEqual([
      kenya('豆 5行目『ケニア』味わいに候補にない値『チョコ』『キャラメル』があります', ITEM.taste),
    ]);
  });

  it('豆 5行目の味わいが「ナッツ、ベリー」（1つの文字）: 1つの値として読む', () => {
    expect(validateMenu(kenyaWith({ [ITEM.taste]: ['ナッツ、ベリー'] }))).toStrictEqual([
      kenya('豆 5行目『ケニア』味わいに候補にない値『ナッツ、ベリー』があります', ITEM.taste),
    ]);
  });

  it('配列の各文字は、前後の空白（全角を含む）を取り除いて候補と比べる', () => {
    expect(validateMenu(kenyaWith({ [ITEM.taste]: ['　ナッツ ', ' ベリー'] }))).toStrictEqual([]);
  });

  it('豆 5行目の産地が「ブラジル」: 誤りなし', () => {
    expect(validateMenu(kenyaWith({ [ITEM.origin]: ['ブラジル'] }))).toStrictEqual([]);
  });

  it('産地の候補が「ブラジル」だけで、豆 5行目の産地が「ブラジル」「ペルー」: 候補にない値の誤りだけ（1つしか選べませんは出さない）', () => {
    expect(validateMenu(kenyaWith({ [ITEM.origin]: ['ブラジル', 'ペルー'] }))).toStrictEqual([
      kenya('豆 5行目『ケニア』産地に候補にない値『ペルー』があります', ITEM.origin),
    ]);
  });

  it('産地の候補が「ブラジル」「ペルー」で、豆 5行目の産地が「ブラジル」「ペルー」: 1つしか選べません', () => {
    const s = kenyaWith({ [ITEM.origin]: ['ブラジル', 'ペルー'] });
    s.options[1]?.options.push({ value: 'ペルー', row: 4 });
    expect(validateMenu(s)).toStrictEqual([
      kenya('豆 5行目『ケニア』産地は1つしか選べません', ITEM.origin),
    ]);
  });

  it('選択肢タブの味わいの2行目が「ナッツ」（数でない文字）', () => {
    const s = baseSheets();
    Object.assign(s.options[0]!, { revision: 0, revisionNotNumber: true });
    expect(validateMenu(s)).toStrictEqual([
      err('選択肢', [[2, null]], '味わい', '選択肢 2行目『味わい』の更新番号が数ではありません'),
    ]);
  });

  it('選択肢タブの味わいの2行目が空（更新番号 0）: 誤りなし', () => {
    expect(validateMenu(baseSheets())).toStrictEqual([]);
  });

  it('味わいの候補が0件で、豆の味わいが全部 [] か、キーがない: 誤りなし', () => {
    const s = baseSheets();
    s.options[0]!.options = [];
    setValues(s, 2, withValues({ [ITEM.taste]: [] }));
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('選択式の項目に選択肢タブの列がないときは、候補を0件として判定する', () => {
    const s = kenyaWith({ [ITEM.taste]: ['ナッツ'] });
    s.options = s.options.filter((c) => c.item !== '味わい');
    expect(validateMenu(s)).toStrictEqual([
      kenya('豆 5行目『ケニア』味わいに候補にない値『ナッツ』があります', ITEM.taste),
    ]);
  });
});

describe('シナリオ: 項目の値の欄が JSON として読めないときは、その誤りだけを知らせる', () => {
  const jsonError = kenya('豆 5行目『ケニア』項目の値が JSON の形になっていません');

  it('シナリオ: 項目の値の欄が JSON として読めないときは公開で知らせる: ある豆の項目の値の欄が閉じていない JSON: JSON の誤りだけが返り、itemId は入れない。段階評価の空欄は誤りにしない', () => {
    const s = baseSheets();
    patch(s.products, 5, { valuesText: '{"i2r4t6y8u":4,' });
    const errors = validateMenu(s);
    expect(errors).toStrictEqual([jsonError]);
    expect(Object.hasOwn(errors[0] as object, 'itemId')).toBe(false);
  });
});

describe('validation.md §2.7 の例（豆の項目の値の形）', () => {
  const withText = (valuesText: string) => {
    const s = baseSheets();
    patch(s.products, 5, { valuesText });
    return s;
  };
  const jsonError = kenya('豆 5行目『ケニア』項目の値が JSON の形になっていません');
  const requiredErrors = [
    kenya('豆 5行目『ケニア』焙煎度が空です', ITEM.roast),
    kenya('豆 5行目『ケニア』酸味が空です', ITEM.acid),
  ];

  it('{"i2r4t6y8u":4,"i3q5w7e9r":3}: 誤りなし', () => {
    expect(validateMenu(withText('{"i2r4t6y8u":4,"i3q5w7e9r":3}'))).toStrictEqual([]);
  });

  it('項目タブにない ID のキーがある: 誤りなし（無視する）', () => {
    expect(validateMenu(kenyaWith({ i9z9z9z9z: 7 }))).toStrictEqual([]);
  });

  it.each(['', '　　'])('セルが空、または全角の空白だけ（%j）: 必須の誤りだけ', (text) => {
    expect(validateMenu(withText(text))).toStrictEqual(requiredErrors);
  });

  it('{}: 必須の誤りだけ（焙煎度と酸味の2件）', () => {
    expect(validateMenu(withText('{}'))).toStrictEqual(requiredErrors);
  });

  it.each(['{"i2r4t6y8u":4,', '{', 'abc', '[4,3]', '"4"', '4', 'null', 'true'])(
    '項目の値が %j: JSON の誤りの1件だけ（焙煎度、酸味の必須は出さない）',
    (text) => {
      expect(validateMenu(withText(text))).toStrictEqual([jsonError]);
    },
  );

  it('JSON として読めない豆は、選択式と有無の形の判定もしない', () => {
    expect(validateMenu(withText('{"i4m6n8b1v":"ナッツ",'))).toStrictEqual([jsonError]);
  });

  it.each(['ナッツ', ['ナッツ', 1], 1, true, { a: 1 }].map((v) => [v]))(
    '味わいが文字の配列でない（%j）',
    (value) => {
      expect(validateMenu(kenyaWith({ [ITEM.taste]: value }))).toStrictEqual([
        kenya('豆 5行目『ケニア』味わいが文字の配列ではありません', ITEM.taste),
      ]);
    },
  );

  it('味わいが文字だけ（"ナッツ"）のときは、候補の誤りを重ねて出さない', () => {
    expect(validateMenu(kenyaWith({ [ITEM.taste]: 'ナッツ' }))).toStrictEqual([
      kenya('豆 5行目『ケニア』味わいが文字の配列ではありません', ITEM.taste),
    ]);
  });

  it.each([[[]], [null]])('味わいが %j: 誤りなし（空）', (value) => {
    expect(validateMenu(kenyaWith({ [ITEM.taste]: value }))).toStrictEqual([]);
  });

  it.each([true, false, null])('有無（オーガニック）が %j: 誤りなし', (value) => {
    expect(validateMenu(kenyaWith({ [ITEM.organic]: value }))).toStrictEqual([]);
  });

  it.each(['true', 1, 0, 'false', []].map((v) => [v]))(
    '有無（オーガニック）が %j: true か false ではありません',
    (value) => {
      expect(validateMenu(kenyaWith({ [ITEM.organic]: value }))).toStrictEqual([
        kenya('豆 5行目『ケニア』オーガニックが true か false ではありません', ITEM.organic),
      ]);
    },
  );

  it('焙煎度が文字 "4": 範囲の誤り（2.4）で知らせる', () => {
    expect(validateMenu(kenyaWith({ [ITEM.roast]: '4' }))).toStrictEqual([
      kenya('豆 5行目『ケニア』焙煎度が1〜7の整数ではありません', ITEM.roast),
    ]);
  });

  it('項目の値の誤りが複数あるときは、項目タブの行の順に並べる', () => {
    const s = baseSheets();
    setValues(s, 5, {
      [ITEM.organic]: 'x',
      [ITEM.taste]: 'a',
      [ITEM.roast]: 0,
    });
    expect(validateMenu(s)).toStrictEqual([
      kenya('豆 5行目『ケニア』焙煎度が1〜7の整数ではありません', ITEM.roast),
      kenya('豆 5行目『ケニア』酸味が空です', ITEM.acid),
      kenya('豆 5行目『ケニア』味わいが文字の配列ではありません', ITEM.taste),
      kenya('豆 5行目『ケニア』オーガニックが true か false ではありません', ITEM.organic),
    ]);
  });

  it('取扱終了の豆は、項目の値の欄が JSON として読めなくても誤りにしない（豆の値の規則の対象外）', () => {
    const s = baseSheets();
    patch(s.products, 5, { discontinued: true, visible: false, valuesText: '{' });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('シナリオ: 項目タブにない ID の値は無視する', () => {
  it('豆の項目の値に、項目タブにない ID の値がある: 誤りは返らない（メニューに入らないことは後半で確認する）', () => {
    expect(
      validateMenu(kenyaWith({ i9z9z9z9z: 'なんでも', i8y8y8y8y: [1, { a: 1 }] })),
    ).toStrictEqual([]);
  });
});

describe('シナリオ: 取扱終了の豆は、表示にできず、値の規則の対象から外れる', () => {
  it('取扱終了の豆が、表示がオンで、焙煎度が空: 「取扱終了なのに、表示になっています」だけが返る', () => {
    const s = baseSheets();
    patch(s.products, 5, { discontinued: true, visible: true });
    setValues(s, 5, { [ITEM.acid]: 3 });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        '表示',
        '豆 5行目『ケニア』は取扱終了なのに、表示になっています',
      ),
    ]);
  });
});

describe('validation.md §2.8 の例（取扱終了）', () => {
  it('豆 5行目が取扱終了オン、表示オフ: 誤りなし（境界）', () => {
    const s = baseSheets();
    patch(s.products, 5, { discontinued: true, visible: false });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('豆 5行目が取扱終了オフ、カテゴリが LIMITED（取扱終了）', () => {
    const s = baseSheets();
    patch(s.products, 5, { category: 'LIMITED' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        'カテゴリ',
        '豆 5行目『ケニア』カテゴリ『LIMITED』は取扱終了です',
      ),
    ]);
  });

  it('豆 5行目が取扱終了オン、カテゴリが LIMITED、表示オフ: 誤りなし', () => {
    const s = baseSheets();
    patch(s.products, 5, { category: 'LIMITED', discontinued: true, visible: false });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('シナリオ: 取扱終了にしていない豆が、取扱終了のカテゴリを使っていると誤りになる', () => {
  it('取扱終了でない豆のカテゴリが、取扱終了のカテゴリ（LIMITED）である', () => {
    const s = baseSheets();
    patch(s.products, 2, { category: 'LIMITED' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [[2, BEAN.ethiopia]],
        'カテゴリ',
        '豆 2行目『エチオピア』カテゴリ『LIMITED』は取扱終了です',
      ),
    ]);
  });
});

describe('項目の ID が空の項目（validation.md §2.2）', () => {
  it('ID が空の段階評価の項目を足すと、取扱終了でない豆の数だけ「空です」の誤りが返り、itemId の欄がない', () => {
    const s = baseSheets();
    addRow(s.items, 7, { ...rowOf(s.items, 3), id: '', name: '甘味' });
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[2, BEAN.ethiopia]], '項目の値', '豆 2行目『エチオピア』甘味が空です'),
      kenya('豆 5行目『ケニア』甘味が空です'),
    ]);
  });

  it('取扱終了の豆には、ID が空の段階評価の項目の誤りを出さない', () => {
    const s = baseSheets();
    addRow(s.items, 7, { ...rowOf(s.items, 3), id: '', name: '甘味' });
    patch(s.products, 2, { visible: false, discontinued: true });
    expect(validateMenu(s)).toStrictEqual([kenya('豆 5行目『ケニア』甘味が空です')]);
  });

  it('ID が空の選択式と有無の項目は、誤りなし', () => {
    const s = baseSheets();
    addRow(s.items, 7, { ...rowOf(s.items, 4), id: '', name: '香り' });
    addRow(s.items, 8, { ...rowOf(s.items, 6), id: '', name: '有機' });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('同じ名前のカテゴリが取扱終了と取扱中にある（validation.md §2.1）', () => {
  it('豆のカテゴリが STANDARD でも「取扱終了です」は出ず、名前の重なりの誤りだけが返る', () => {
    const s = baseSheets();
    addRow(s.categories, 5, {
      ...rowOf(s.categories, 2),
      id: 'c4d5u6p7l',
      discontinued: true,
    });
    expect(validateMenu(s)).toStrictEqual([
      err(
        'カテゴリ',
        [
          [2, 'c1s2t3d4a'],
          [5, 'c4d5u6p7l'],
        ],
        '名前',
        'カテゴリ 2行目と5行目の名前『STANDARD』が重なっています',
      ),
    ]);
  });
});
