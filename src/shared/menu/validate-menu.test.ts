// 検証の並びと文言の形（validation.md §1.3、§1.4）、判定の原則（§2.1）、絞り込み、0件、設定の矛盾、複数の誤りの並び（§2.9〜§2.12）。
import { describe, expect, it } from 'vitest';
import {
  BAND,
  BEAN,
  FILTER,
  ITEM,
  SORT,
  addRow,
  baseSheets,
  err,
  patch,
  removeRow,
  rowOf,
  setSetting,
  setValues,
} from '../../../test/helpers/menu-fixtures';
import { validateMenu } from './validate';

const extraBean = (id: string, name: string) => {
  const s = baseSheets();
  return { ...rowOf(s.products, 2), id, name };
};

describe('シナリオ: 誤りがなければ、公開用のメニューができる（検証の部分）', () => {
  it('検証を通る入力は、誤りの一覧が空になる', () => {
    expect(validateMenu(baseSheets())).toStrictEqual([]);
  });

  it('入力を書き換えない', () => {
    const s = baseSheets();
    patch(s.products, 5, { category: '', name: '長い名前の豆です' });
    const before = JSON.stringify(s);
    validateMenu(s);
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe('シナリオ: 誤りが複数あるとき、決まった順にすべて返る', () => {
  it('豆の5行目、カテゴリタブ、設定タブの誤りが、タブの順（豆、設定、カテゴリ）に並ぶ', () => {
    const s = baseSheets();
    setValues(s, 5, { [ITEM.acid]: 3 });
    patch(s.categories, 3, { id: 'c4k8m2x7p' });
    addRow(s.categories, 5, {
      ...rowOf(s.categories, 3),
      name: 'SEASONAL',
    });
    setSetting(s, '合計の上限g', null);
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[5, BEAN.kenya]], '項目の値', '豆 5行目『ケニア』焙煎度が空です', ITEM.roast),
      err('設定', [[7, null]], '合計の上限g', '設定 7行目『合計の上限g』の値が空です'),
      err(
        'カテゴリ',
        [
          [3, 'c4k8m2x7p'],
          [5, 'c4k8m2x7p'],
        ],
        'ID',
        'カテゴリ 3行目と5行目の ID が重なっています',
      ),
    ]);
  });

  it('豆 7行目と豆 3行目に、それぞれ誤り: 3行目、7行目の順（入力の行の並びに関わらず）', () => {
    const s = baseSheets();
    addRow(s.products, 7, { ...extraBean('b6a1b2c3d', 'ペルー'), category: '' });
    // 読み取りは行の番号の昇順で渡すが、検証は入力の並びに頼らない
    s.products.rows.push({ ...extraBean('b5a1b2c3d', 'コロンビア'), category: '' });
    s.products.rowNumbers.push(3);
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[3, 'b5a1b2c3d']], 'カテゴリ', '豆 3行目『コロンビア』カテゴリが空です'),
      err('豆', [[7, 'b6a1b2c3d']], 'カテゴリ', '豆 7行目『ペルー』カテゴリが空です'),
    ]);
  });

  it('豆 5行目の名前と焙煎度が両方空: 名前、焙煎度の順（列の順）', () => {
    const s = baseSheets();
    patch(s.products, 5, { name: '' });
    setValues(s, 5, { [ITEM.acid]: 3 });
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[5, BEAN.kenya]], '名前', '豆 5行目 名前が空です'),
      err('豆', [[5, BEAN.kenya]], '項目の値', '豆 5行目 焙煎度が空です', ITEM.roast),
    ]);
  });

  it('同じ行の誤りは、見出しの左の列から並べる（カテゴリは名前より左、ID はカテゴリより左）', () => {
    const s = baseSheets();
    patch(s.products, 5, { id: 'zzz', category: '', name: '' });
    const columns = validateMenu(s).map((e) => e.column);
    expect(columns).toEqual(['ID', 'カテゴリ', '名前']);
  });

  it('タブ全体の誤りは、そのタブの先頭に並ぶ', () => {
    const s = baseSheets();
    patch(s.products, 2, { visible: false, category: '' });
    patch(s.products, 5, { visible: false });
    const errors = validateMenu(s);
    expect(errors[0]).toStrictEqual(err('豆', [], null, '表示中の豆が0件です'));
    expect(errors[1]?.places[0]?.row).toBe(2);
  });
});

describe('validation.md §2.12 の例（複数の誤りの並び）', () => {
  it('誤りなし: 空の配列', () => {
    expect(validateMenu(baseSheets())).toEqual([]);
  });
});

describe('validation.md §1.4 の例（行の名前の省略）', () => {
  const nameInMessage = (name: string): string => {
    const s = baseSheets();
    patch(s.products, 5, { name, category: '' });
    return validateMenu(s)[0]?.message ?? '';
  };

  it('ブラジルサントス（8字）は省略しない', () => {
    expect(nameInMessage('ブラジルサントス')).toBe('豆 5行目『ブラジルサントス』カテゴリが空です');
  });

  it('ブラジルサントスA（9字）は、先頭の8字に「…」を付ける', () => {
    expect(nameInMessage('ブラジルサントスA')).toBe(
      '豆 5行目『ブラジルサントス…』カテゴリが空です',
    );
  });

  it('エチオピア イルガチェフェ G1 は、先頭の8字に「…」を付ける', () => {
    expect(nameInMessage('エチオピア イルガチェフェ G1')).toBe(
      '豆 5行目『エチオピア イル…』カテゴリが空です',
    );
  });

  it('前後の空白（全角を含む）を取り除き、改行は空白1つにしてから数える', () => {
    expect(nameInMessage('　エチオピア\nイルガチェフェ G1 ')).toBe(
      '豆 5行目『エチオピア イル…』カテゴリが空です',
    );
    expect(nameInMessage('　ケニア　')).toBe('豆 5行目『ケニア』カテゴリが空です');
  });

  it('字数は、コードポイントで数える（絵文字を途中で切らない）', () => {
    expect(nameInMessage('🍀'.repeat(8))).toBe(`豆 5行目『${'🍀'.repeat(8)}』カテゴリが空です`);
    expect(nameInMessage('🍀'.repeat(9))).toBe(`豆 5行目『${'🍀'.repeat(8)}…』カテゴリが空です`);
  });

  it('名前が空なら、『』ごと省く', () => {
    expect(nameInMessage('')).toBe('豆 5行目 カテゴリが空です');
  });
});

describe('validation.md §2.1 の判定の原則', () => {
  it('表示がオフで取扱終了でない豆は、すべての規則で検証する', () => {
    const s = baseSheets();
    patch(s.products, 5, { visible: false });
    setValues(s, 5, { [ITEM.acid]: 3 });
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[5, BEAN.kenya]], '項目の値', '豆 5行目『ケニア』焙煎度が空です', ITEM.roast),
    ]);
  });

  it('取扱終了の豆にも、ID の重なりと名前の重複は適用する', () => {
    const s = baseSheets();
    patch(s.products, 5, { discontinued: true, visible: false, name: 'エチオピア' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [
          [2, BEAN.ethiopia],
          [5, BEAN.kenya],
        ],
        '名前',
        '豆 2行目と5行目の名前『エチオピア』が重なっています',
      ),
    ]);
  });

  it('文字の欄は、前後の空白（全角を含む）を取り除いて判定する（空白だけは空欄）', () => {
    const s = baseSheets();
    patch(s.categories, 2, { name: '　STANDARD ' });
    patch(s.products, 5, { category: 'STANDARD　' });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('取扱終了の豆に当てる規則（validation.md §2.1。2026-12-09 決定）', () => {
  const discontinued = (over: Partial<ReturnType<typeof extraBean>>) => {
    const s = baseSheets();
    patch(s.products, 5, { discontinued: true, visible: false, ...over });
    return s;
  };

  it.each([
    ['名前が空', { name: '' }],
    ['カテゴリが空', { category: '' }],
    ['カテゴリが「STANDRD」', { category: 'STANDRD' }],
    ['100g価格が「abc」', { price100g: 'abc' }],
    ['アイコンがある', { icon: 'cup' }],
    ['項目の値が壊れた JSON', { valuesText: '{"i2r4t6y8u":' }],
    ['項目の値の焙煎度が範囲外', { valuesText: '{"i2r4t6y8u":99,"i3q5w7e9r":3}' }],
  ] as const)('取扱終了で表示オフの豆は、%s でも誤りにしない', (_label, over) => {
    expect(validateMenu(discontinued(over))).toStrictEqual([]);
  });

  it('取扱終了の豆の ID の形が誤っているときは、形の誤りだけが返る', () => {
    expect(validateMenu(discontinued({ id: 'zzz', category: '', name: 'ケニア' }))).toStrictEqual([
      err(
        '豆',
        [[5, 'zzz']],
        'ID',
        '豆 5行目『ケニア』ID『zzz』の形が正しくありません。ID を消してから、管理画面を開き直してください（空の ID は管理画面が振り直します）',
      ),
    ]);
  });
});

describe('シナリオ: 区分けのない段階評価の項目を絞り込みに使うと誤りになる', () => {
  const noBands = () => {
    const s = baseSheets();
    s.bands = { rows: [], rowNumbers: [] };
    return s;
  };

  it('使う絞り込みの対象が段階評価の項目「焙煎度」で、焙煎度の区分けがない（絞り込み 4行目）', () => {
    expect(validateMenu(noBands())).toStrictEqual([
      err(
        '絞り込み',
        [[4, FILTER.roast]],
        '対象',
        '絞り込み 4行目『焙煎度』対象『焙煎度』に区分けがありません',
      ),
    ]);
  });

  it('同じ行で、区分けタブに焙煎度の行が1つある: 誤りなし（境界）', () => {
    const s = noBands();
    addRow(s.bands, 3, {
      id: BAND.light,
      item: '焙煎度',
      name: '浅め',
      from: 1,
      to: 2,
      revision: 0,
    });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('同じ行の「使う」がオフ: 誤りなし', () => {
    const s = noBands();
    patch(s.filters, 4, { enabled: false });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('絞り込みの対象が味わい（選択式）で、区分けがない: 誤りなし（区分けは段階評価の項目だけに要る）', () => {
    const s = noBands();
    patch(s.filters, 4, { enabled: false });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('シナリオ: 並べ替えの対象が段階評価の項目でないと誤りになる', () => {
  it('並べ替えの対象が、選択式の項目「味わい」になっている', () => {
    const s = baseSheets();
    patch(s.sorts, 3, { target: '味わい' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '並べ替え',
        [[3, SORT.light]],
        '対象',
        '並べ替え 3行目『浅煎りから』対象『味わい』が、おすすめ順、価格、新着、段階評価の項目のどれでもありません',
      ),
    ]);
  });
});

describe('シナリオアウトライン: 0件は誤りになる', () => {
  it('表示中で取扱終了でない豆が0件（豆が3行で、すべて表示オフ）', () => {
    const s = baseSheets();
    addRow(s.products, 3, extraBean('b5a1b2c3d', 'コロンビア'));
    for (const r of s.products.rows) r.visible = false;
    expect(validateMenu(s)).toStrictEqual([err('豆', [], null, '表示中の豆が0件です')]);
  });

  it('豆が1行で、表示オン、取扱終了オフ: 誤りなし（境界）', () => {
    const s = baseSheets();
    removeRow(s.products, 5);
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('豆が1行で、表示オン、取扱終了オン: 「表示中の豆が0件です」と取扱終了の誤り（この順）', () => {
    const s = baseSheets();
    removeRow(s.products, 5);
    patch(s.products, 2, { name: 'ケニア', discontinued: true });
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [], null, '表示中の豆が0件です'),
      err(
        '豆',
        [[2, BEAN.ethiopia]],
        '表示',
        '豆 2行目『ケニア』は取扱終了なのに、表示になっています',
      ),
    ]);
  });

  it('豆の行が0行', () => {
    const s = baseSheets();
    s.products = { rows: [], rowNumbers: [] };
    expect(validateMenu(s)).toStrictEqual([err('豆', [], null, '表示中の豆が0件です')]);
  });

  it('設定の受付中がオフで、豆が0件: 受付停止でも検証する', () => {
    const s = baseSheets();
    setSetting(s, '受付中', false);
    s.products = { rows: [], rowNumbers: [] };
    expect(validateMenu(s)).toStrictEqual([err('豆', [], null, '表示中の豆が0件です')]);
  });

  it('有効な受け取り方法が0件（有効がすべてオフ）', () => {
    const s = baseSheets();
    for (const r of s.deliveries.rows) r.enabled = false;
    expect(validateMenu(s)).toStrictEqual([
      err('受け取り方法', [], null, '有効な受け取り方法が0件です'),
    ]);
  });

  it('受け取り方法の有効が1件: 誤りなし（境界）', () => {
    const s = baseSheets();
    patch(s.deliveries, 3, { enabled: false });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('使う並べ替えが0件（使うがすべてオフ）', () => {
    const s = baseSheets();
    for (const r of s.sorts.rows) r.enabled = false;
    expect(validateMenu(s)).toStrictEqual([err('並べ替え', [], null, '使う並べ替えが0件です')]);
  });

  it('並べ替えの使うが1件: 誤りなし（境界）', () => {
    const s = baseSheets();
    patch(s.sorts, 3, { enabled: false });
    patch(s.sorts, 4, { enabled: false });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('シナリオ: 設定の数の矛盾は誤りになる', () => {
  it('1種類の最小g が 350 で、1種類の上限g が 300: 2つの設定の行を示す誤りが返る', () => {
    const s = baseSheets();
    setSetting(s, '1種類の最小g', 350);
    expect(validateMenu(s)).toStrictEqual([
      err(
        '設定',
        [
          [8, null],
          [9, null],
        ],
        '1種類の最小g',
        '設定 8行目『1種類の最小g』が、9行目『1種類の上限g』より大きいです',
      ),
    ]);
  });
});

describe('validation.md §2.11 の例（設定の数の矛盾）', () => {
  it.each([
    [100, 300],
    [300, 300],
  ])('最小g %i、1種類の上限g %i: 誤りなし（境界を含む）', (min, max) => {
    const s = baseSheets();
    setSetting(s, '1種類の最小g', min);
    setSetting(s, '1種類の上限g', max);
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('合計の上限g 100、最小g 100: 誤りなし（境界）', () => {
    const s = baseSheets();
    setSetting(s, '合計の上限g', 100);
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('合計の上限g 50、最小g 100', () => {
    const s = baseSheets();
    setSetting(s, '合計の上限g', 50);
    expect(validateMenu(s)).toStrictEqual([
      err(
        '設定',
        [
          [7, null],
          [8, null],
        ],
        '合計の上限g',
        '設定 7行目『合計の上限g』が、8行目『1種類の最小g』より小さいです',
      ),
    ]);
  });

  it('最小g が空、合計の上限g 50: 「値が空です」だけ（矛盾は判定しない）', () => {
    const s = baseSheets();
    setSetting(s, '1種類の最小g', null);
    setSetting(s, '合計の上限g', 50);
    expect(validateMenu(s)).toStrictEqual([
      err('設定', [[8, null]], '1種類の最小g', '設定 8行目『1種類の最小g』の値が空です'),
    ]);
  });

  it('最小g が数として読めない文字、合計の上限g 50: 1以上の整数でない誤りだけ（矛盾は判定しない）', () => {
    const s = baseSheets();
    setSetting(s, '1種類の最小g', '百');
    setSetting(s, '合計の上限g', 50);
    expect(validateMenu(s)).toStrictEqual([
      err(
        '設定',
        [[8, null]],
        '1種類の最小g',
        '設定 8行目『1種類の最小g』の値が1以上の整数ではありません',
      ),
    ]);
  });
});

describe('お客さんタブの誤りは返さない', () => {
  it('どの誤りも、タブは お客さん 以外である', () => {
    const s = baseSheets();
    patch(s.products, 5, { category: '' });
    expect(validateMenu(s).every((e) => e.tab !== 'お客さん')).toBe(true);
  });
});
