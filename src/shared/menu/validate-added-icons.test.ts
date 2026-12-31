// 足したアイコンの検証（T3-5、#110。validation.md §2.2、§2.3、§2.5、§2.12）。
// 例の前提は validation.md §2.1 の表（アイコンタブの2行目 追加_ゲイシャ、3行目 追加_季節。画像は短い値 PNG）。
import { describe, expect, it } from 'vitest';
import {
  BEAN,
  CATEGORY,
  ICON,
  PNG,
  addRow,
  addedIconRow,
  baseSheets,
  err,
  patch,
  pngOf,
  rowOf,
  withAddedIcons,
} from '../../../test/helpers/menu-fixtures';
import type { MenuSheets } from './types';
import { validateMenu } from './validate';

const TAB = 'アイコン';
const icons = () => withAddedIcons(baseSheets());

const OVER_COUNT_SUFFIX =
  '足したアイコンの上限（30個）を超えています。使っていないアイコンを消してください';
const totalMessage = (names: string[]) =>
  `使っている足したアイコンの画像の合計が大きすぎます（大きい順に${names.map((n) => `『${n}』`).join('')}）。豆とカテゴリで使うアイコンを減らすか、画像を小さいものに差し替えてください`;

/** アイコンタブに、使っていない足したアイコンを n 行（2行目から）持たせる。 */
function manyIcons(n: number): MenuSheets {
  const s = baseSheets();
  s.addedIcons = {
    rows: Array.from({ length: n }, (_, i) =>
      addedIconRow(`a${String(i).padStart(8, '0')}`, `追加_${i === 30 ? '限定' : `ア${i}`}`),
    ),
    rowNumbers: Array.from({ length: n }, (_, i) => i + 2),
  };
  return s;
}

/** 使われている足したアイコン n 個（豆 2 + カテゴリ 2 + 豆の行を足して n 個）を、画像の字数 sizes で作る。 */
function usedIcons(sizes: number[]): MenuSheets {
  const s = baseSheets();
  s.addedIcons = {
    rows: sizes.map((size, i) =>
      addedIconRow(`a${String(i).padStart(8, '0')}`, `追加_大${i}`, pngOf(size)),
    ),
    rowNumbers: sizes.map((_, i) => i + 2),
  };
  // 豆 2 件と、カテゴリ 2 件で 4 個。残りは豆の行を足して使う
  const users: (() => void)[] = [
    () => patch(s.products, 2, { icon: '追加_大0' }),
    () => patch(s.products, 5, { icon: '追加_大1' }),
    () => patch(s.categories, 2, { icon: '追加_大2' }),
    () => patch(s.categories, 3, { icon: '追加_大3' }),
  ];
  sizes.forEach((_, i) => {
    if (i < users.length) return users[i]?.();
    addRow(s.products, 6 + i, {
      ...rowOf(s.products, 2),
      id: `b${String(i).padStart(8, '0')}`,
      name: `豆${i}`,
      icon: `追加_大${i}`,
    });
  });
  return s;
}

describe('シナリオアウトライン: 足したアイコンの誤りを検証で知らせる', () => {
  it('状態: 画像の形が、svg+xml か png の base64 の data URL の形に合わない（gif）→ アイコンタブの該当の行に誤りが出る', () => {
    const s = icons();
    patch(s.addedIcons, 2, { image: 'data:image/gif;base64,AAAA' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [[2, ICON.gesha]],
        '画像',
        'アイコン 2行目『追加_ゲイシャ』画像の形が正しくありません。管理画面でアイコンを追加し直してください',
      ),
    ]);
  });

  it('状態: 画像の字数が1つの上限を超えている（20,001字）→ アイコンタブの該当の行に誤りが出る', () => {
    const s = icons();
    patch(s.addedIcons, 2, { image: pngOf(20001) });
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [[2, ICON.gesha]],
        '画像',
        'アイコン 2行目『追加_ゲイシャ』画像のデータが大きすぎます。もっと小さい画像で、追加し直してください',
      ),
    ]);
  });

  it('状態: 足したアイコンの数が上限を超えている（31個）→ 31番目の行（32行目）に誤りが出る', () => {
    expect(validateMenu(manyIcons(31))).toStrictEqual([
      err(TAB, [[32, 'a00000030']], '名前', `アイコン 32行目『追加_限定』${OVER_COUNT_SUFFIX}`),
    ]);
  });

  it('状態: Catalog に入る足したアイコンの字数の合計が上限を超える → タブ全体の誤りが出る', () => {
    const s = usedIcons([20000, 20000, 20000, 20000, 20000, 100]);
    expect(validateMenu(s)).toStrictEqual([
      err(TAB, [], null, totalMessage(['追加_大0', '追加_大1', '追加_大2'])),
    ]);
  });

  it('状態: 名前が、グループ「追加」を頭に付けた形でない → アイコンタブの該当の行に誤りが出る', () => {
    const s = icons();
    patch(s.addedIcons, 2, { name: 'ゲイシャ' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [[2, ICON.gesha]],
        '名前',
        'アイコン 2行目『ゲイシャ』名前の頭が『追加_』ではありません。名前を『追加_』から始めてください',
      ),
    ]);
  });

  it('状態: 名前が、ほかの足したアイコンと同じである → アイコンタブの該当の行（2つ）に誤りが出る', () => {
    const s = icons();
    patch(s.addedIcons, 3, { name: '追加_ゲイシャ' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [
          [2, ICON.gesha],
          [3, ICON.season],
        ],
        '名前',
        'アイコン 2行目と3行目の名前『追加_ゲイシャ』が重なっています',
      ),
    ]);
  });
});

describe('画像の形と字数（validation.md §2.12 の例）', () => {
  it.each([
    PNG,
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'data:image/png;base64,AAAA',
    'data:image/png;base64,AA==',
  ])('形に合う画像 %s は誤りなし', (image) => {
    const s = icons();
    patch(s.addedIcons, 2, { image });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it.each([
    'data:image/png;base64,',
    'data:image/png;base64,AA===',
    'data:image/png;base64,AA AA',
    'DATA:image/png;base64,AAAA',
    'https://example.com/a.png',
    '<svg></svg>',
  ])('形に合わない画像 %s は、形の誤り', (image) => {
    const s = icons();
    patch(s.addedIcons, 2, { image });
    expect(validateMenu(s).map((e) => e.message)).toStrictEqual([
      'アイコン 2行目『追加_ゲイシャ』画像の形が正しくありません。管理画面でアイコンを追加し直してください',
    ]);
  });

  it('頭を含めて 20,000 字ちょうどの画像は誤りなし（境界）', () => {
    const s = icons();
    patch(s.addedIcons, 2, { image: pngOf(20000) });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('20,001 字で、形も合わない（gif）ときは、形の誤りだけ', () => {
    const s = icons();
    patch(s.addedIcons, 2, { image: 'data:image/gif;base64,' + 'A'.repeat(20001) });
    expect(validateMenu(s).map((e) => e.message)).toStrictEqual([
      'アイコン 2行目『追加_ゲイシャ』画像の形が正しくありません。管理画面でアイコンを追加し直してください',
    ]);
  });
});

describe('名前の頭と空欄（validation.md §2.2、§2.12）', () => {
  it('名前が「追加ゲイシャ」（区切りの「_」がない）は、頭の誤り', () => {
    const s = icons();
    patch(s.addedIcons, 2, { name: '追加ゲイシャ' });
    expect(validateMenu(s).map((e) => e.message)).toStrictEqual([
      'アイコン 2行目『追加ゲイシャ』名前の頭が『追加_』ではありません。名前を『追加_』から始めてください',
    ]);
  });

  it('名前が「追加_」だけ（頭の後ろが空）は、名前が空です、の1件だけ（頭の誤りは出さない）', () => {
    const s = icons();
    patch(s.addedIcons, 2, { name: '追加_' });
    expect(validateMenu(s)).toStrictEqual([
      err(TAB, [[2, ICON.gesha]], '名前', 'アイコン 2行目『追加_』名前が空です'),
    ]);
  });

  it('名前が空は「アイコン 2行目 名前が空です」（行の名前を省く）', () => {
    const s = icons();
    patch(s.addedIcons, 2, { name: '' });
    expect(validateMenu(s)).toStrictEqual([
      err(TAB, [[2, ICON.gesha]], '名前', 'アイコン 2行目 名前が空です'),
    ]);
  });

  it('画像が空は「画像が空です」だけで、形と字数は判定しない', () => {
    const s = icons();
    patch(s.addedIcons, 3, { image: '' });
    expect(validateMenu(s)).toStrictEqual([
      err(TAB, [[3, ICON.season]], '画像', 'アイコン 3行目『追加_季節』画像が空です'),
    ]);
  });

  it('名前が 追加_A と 追加_a は別の名前（重なりにしない）', () => {
    const s = icons();
    patch(s.addedIcons, 2, { name: '追加_A' });
    patch(s.addedIcons, 3, { name: '追加_a' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('ID の重なりと、先頭の英字（このタブは a）の形の誤りを知らせる', () => {
    const s = icons();
    patch(s.addedIcons, 3, { id: ICON.gesha });
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [
          [2, ICON.gesha],
          [3, ICON.gesha],
        ],
        'ID',
        'アイコン 2行目と3行目の ID が重なっています',
      ),
    ]);
    const t = icons();
    patch(t.addedIcons, 3, { id: 'x4l6n8q1r' });
    expect(validateMenu(t).map((e) => e.message)).toStrictEqual([
      'アイコン 3行目『追加_季節』ID『x4l6n8q1r』の形が正しくありません。ID を消してから、管理画面を開き直してください（空の ID は管理画面が振り直します）',
    ]);
  });
});

describe('数の上限（validation.md §2.12）', () => {
  it('アイコンタブの行が30のときは誤りなし（境界）', () => {
    expect(validateMenu(manyIcons(30))).toStrictEqual([]);
  });

  it('32行のときは、31番目と32番目の行で、それぞれ1件（計2件）', () => {
    const errors = validateMenu(manyIcons(32));
    expect(errors.map((e) => e.places[0]?.row)).toStrictEqual([32, 33]);
    for (const e of errors) expect(e.message).toContain(OVER_COUNT_SUFFIX);
  });
});

describe('合計の字数（validation.md §2.12）', () => {
  it('使われている足したアイコン5つが、どれも 20,000 字（合計がちょうど 100,000 字）は誤りなし', () => {
    expect(validateMenu(usedIcons([20000, 20000, 20000, 20000, 20000]))).toStrictEqual([]);
  });

  it('合計を超える原因のアイコンを、どの豆もカテゴリも使っていないときは誤りなし', () => {
    const s = usedIcons([20000, 20000, 20000, 20000, 20000]);
    addRow(s.addedIcons, 7, addedIconRow('a0000000x', '追加_未使用', pngOf(100)));
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('合計を超える原因のアイコンを、非表示の豆だけが使っているときは誤りなし（Catalog に入らない）', () => {
    const s = usedIcons([20000, 20000, 20000, 20000, 20000]);
    addRow(s.addedIcons, 7, addedIconRow('a0000000x', '追加_非表示', pngOf(100)));
    addRow(s.products, 20, {
      ...rowOf(s.products, 2),
      id: 'b0000hide',
      name: '非表示の豆',
      icon: '追加_非表示',
      visible: false,
    });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('同じ足したアイコン（20,000 字）を、豆 2件、カテゴリ 2件、もう豆 2件の6か所が使っても、1回だけ数える（合計 20,000 字）', () => {
    const s = usedIcons([20000]);
    for (const row of [5]) patch(s.products, row, { icon: '追加_大0' });
    for (const row of [2, 3]) patch(s.categories, row, { icon: '追加_大0' });
    for (const [row, id] of [
      [10, 'b0000dup1'],
      [11, 'b0000dup2'],
    ] as const)
      addRow(s.products, row, { ...rowOf(s.products, 2), id, name: `豆${id}`, icon: '追加_大0' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('名前が重なる2行（どちらも 20,000 字）を豆が使っても、合計に数えない。名前の重なりの誤りだけ', () => {
    const s = usedIcons([20000, 20000, 20000, 20000, 20000]);
    addRow(s.addedIcons, 7, addedIconRow('a0000000y', '追加_重複', pngOf(20000)));
    addRow(s.addedIcons, 8, addedIconRow('a0000000z', '追加_重複', pngOf(20000)));
    patch(s.products, 5, { icon: '追加_重複' });
    expect(validateMenu(s).map((e) => e.message)).toStrictEqual([
      'アイコン 7行目と8行目の名前『追加_重複』が重なっています',
    ]);
  });

  it('合計を超える原因のアイコンを、どの豆も使っていないカテゴリだけが使っているときも、合計に数える', () => {
    const s = usedIcons([20000, 20000, 20000, 20000, 20000]);
    addRow(s.addedIcons, 7, addedIconRow('a0000000x', '追加_限定', pngOf(100)));
    patch(s.categories, 4, { icon: '追加_限定' });
    expect(validateMenu(s).map((e) => e.message)).toStrictEqual([
      totalMessage(['追加_大0', '追加_大1', '追加_大2']),
    ]);
  });

  it('合計の誤りの文言は、合計に数えたアイコンの名前を、字数の大きい順（同じ字数は行の順）に3つまで入れる', () => {
    const s = usedIcons([100, 300, 20000, 20000, 20000, 20000, 20000]);
    expect(validateMenu(s).map((e) => e.message)).toStrictEqual([
      totalMessage(['追加_大2', '追加_大3', '追加_大4']),
    ]);
  });

  it('形の誤りがある画像は、合計に数えない（その誤りだけを知らせる）', () => {
    const s = usedIcons([20000, 20000, 20000, 20000, 20000, 100]);
    patch(s.addedIcons, 7, { image: 'data:image/gif;base64,AAAA' });
    expect(validateMenu(s).map((e) => e.message)).toStrictEqual([
      'アイコン 7行目『追加_大5』画像の形が正しくありません。管理画面でアイコンを追加し直してください',
    ]);
  });

  it('合計の誤りはタブ全体の誤りで、places も column も持たない', () => {
    const s = usedIcons([20000, 20000, 20000, 20000, 20000, 100]);
    const [e] = validateMenu(s);
    expect(e).toMatchObject({ tab: TAB, places: [], column: null });
  });
});

describe('シナリオ: 豆とカテゴリのアイコンの候補に、足したアイコンが入る（検証の部分）', () => {
  it('豆が 追加_ゲイシャ を使い、アイコンタブにあるときは誤りなし', () => {
    const s = icons();
    patch(s.products, 5, { icon: '追加_ゲイシャ' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('カテゴリが 追加_季節 を使い、アイコンタブにあるときは誤りなし', () => {
    const s = icons();
    patch(s.categories, 3, { icon: '追加_季節' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('豆が 追加_ゲイシャ を使い、アイコンタブにないとき（消した、名前を変えた）は「一覧にありません」', () => {
    const s = baseSheets();
    patch(s.products, 5, { icon: '追加_ゲイシャ' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        'アイコン',
        '豆 5行目『ケニア』アイコン『追加_ゲイシャ』が一覧にありません',
      ),
    ]);
  });

  it('カテゴリが 追加_季節 を使い、アイコンタブにないときは「一覧にありません」', () => {
    const s = baseSheets();
    patch(s.categories, 3, { icon: '追加_季節' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        'カテゴリ',
        [[3, CATEGORY.special]],
        'アイコン',
        'カテゴリ 3行目『SPECIAL』アイコン『追加_季節』が一覧にありません',
      ),
    ]);
  });

  it('アイコンセットの名前（_リスト のアイコンの候補）と足したアイコンの両方を、同じ入力で使える', () => {
    const s = icons();
    s.iconCandidates = ['果物_みかん'];
    patch(s.products, 2, { icon: '果物_みかん' });
    patch(s.products, 5, { icon: '追加_ゲイシャ' });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('誤りの並び（validation.md §1.3）', () => {
  it('受け取り方法、注文時の選択肢、アイコンの順（タブの順）に並ぶ', () => {
    const s = icons();
    patch(s.addedIcons, 2, { name: 'ゲイシャ' });
    patch(s.deliveries, 3, { freeShippingFrom: -1 });
    expect(validateMenu(s).map((e) => e.tab)).toStrictEqual(['受け取り方法', TAB]);
  });
});
