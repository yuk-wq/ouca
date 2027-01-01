// #259
// 検証の誤りの、管理画面に出す文言（対象の名前 target と内容の文 content。docs/to-be/spec/validation.md §1.4）。
// 文言の細部はここで確かめ、ほかの検証のテストは message と場所だけを確かめる。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import {
  CATEGORY,
  ITEM,
  addRow,
  addedIconRow,
  baseSheets,
  patch,
  pngOf,
  rowOf,
  setSetting,
  setValues,
  withAddedIcons,
  withGrind,
  withValues,
} from '../../../test/helpers/menu-fixtures';
import { errorDestination, isDisplayRow } from '../admin-destinations';
import type { ValidationError } from '../types';
import type { MenuSheets } from './types';
import { validateMenu } from './validate';

type Edit = (s: MenuSheets) => void;
const errorsOf = (edit: Edit): ValidationError[] => {
  const sheets = baseSheets();
  edit(sheets);
  return validateMenu(sheets);
};
/** [message, target, content] */
const textsOf = (edit: Edit) => errorsOf(edit).map((e) => [e.message, e.target, e.content]);

describe('シナリオ: 誤りに、管理画面に出す対象の名前と内容の文が入る', () => {
  const NAME = 'シナリオ: 誤りに、管理画面に出す対象の名前と内容の文が入る';

  it(`${NAME}（表示の豆「ケニア」のカテゴリが空のとき、対象は「ケニア」、内容は「価格カテゴリが空です」）`, () => {
    const [error, ...rest] = errorsOf((s) => patch(s.products, 5, { category: '' }));
    expect(rest).toEqual([]);
    expect(error).toMatchObject({
      message: '豆 5行目『ケニア』カテゴリが空です',
      target: 'ケニア',
      content: '価格カテゴリが空です',
    });
  });

  it.each<[string, Edit, [message: string, target: string, content: string]]>([
    [
      '豆の名前が空',
      (s) => patch(s.products, 5, { name: '' }),
      ['豆 5行目 名前が空です', '名前のない豆', '名前が空です'],
    ],
    [
      '豆の名前が長く、改行を含む（対象の名前は縮めない）',
      (s) => patch(s.products, 5, { name: 'エチオピア\nイルガチェフェ G1', price100g: -1 }),
      [
        '豆 5行目『エチオピア イル…』100g価格が0以上の整数ではありません',
        'エチオピア イルガチェフェ G1',
        '100g価格が0以上の整数ではありません',
      ],
    ],
    [
      '豆のカテゴリがカテゴリタブにない',
      (s) => patch(s.products, 5, { category: 'STANDRD' }),
      [
        '豆 5行目『ケニア』カテゴリ『STANDRD』がカテゴリタブにありません',
        'ケニア',
        '価格カテゴリ『STANDRD』がありません',
      ],
    ],
    [
      '豆の項目の値',
      (s) => setValues(s, 5, withValues({ [ITEM.tag]: ['チョコ'] })),
      [
        '豆 5行目『ケニア』タグに候補にない値『チョコ』があります',
        'ケニア',
        'タグに候補にない値『チョコ』があります',
      ],
    ],
    [
      '項目の値が JSON でない（シートで直す誤り）',
      (s) => patch(s.products, 5, { valuesText: '{' }),
      [
        '豆 5行目『ケニア』項目の値が JSON の形になっていません',
        'ケニア',
        '豆 5行目『ケニア』項目の値が JSON の形になっていません',
      ],
    ],
    [
      'カテゴリの価格',
      (s) => patch(s.categories, 3, { price100g: null }),
      ['カテゴリ 3行目『SPECIAL』100g価格が空です', '価格カテゴリ SPECIAL', '100g価格が空です'],
    ],
    [
      'カテゴリの名前が空',
      (s) => patch(s.categories, 4, { name: '　' }),
      ['カテゴリ 4行目 名前が空です', '価格カテゴリ', '名前が空です'],
    ],
    [
      '受け取り方法の料金',
      (s) => patch(s.deliveries, 3, { fee: null }),
      ['受け取り方法 3行目『郵送』料金が空です', '受け取り方法 郵送', '送料が空です'],
    ],
    [
      '注文時の選択肢の候補',
      (s) => patch(withGrind(s).orderChoices, 3, { value: '' }),
      ['注文時の選択肢 3行目『挽き方』候補が空です', '注文時の選択肢 挽き方', '候補が空です'],
    ],
    [
      'アイコンの画像',
      (s) => patch(withAddedIcons(s).addedIcons, 2, { image: 'x' }),
      [
        'アイコン 2行目『追加_ゲイシャ』画像の形が正しくありません。管理画面でアイコンを追加し直してください',
        'アイコン 追加_ゲイシャ',
        '画像の形が正しくありません。管理画面でアイコンを追加し直してください',
      ],
    ],
    [
      '設定の値（先頭の「の」を除く）',
      (s) => setSetting(s, '集計の期間', '直近8週'),
      [
        '設定 13行目『集計の期間』の値『直近8週』は選べません',
        '集計の期間',
        '値『直近8週』は選べません',
      ],
    ],
    [
      '区分けの「から」',
      (s) => patch(s.bands, 3, { from: null }),
      [
        '区分け 3行目『浅め』の「から」が空です',
        '表示設定',
        '区分け 3行目『浅め』の「から」が空です',
      ],
    ],
    [
      '区分けの名前が空',
      (s) => patch(s.bands, 4, { name: '' }),
      ['区分け 4行目 区分けの名前が空です', '表示設定', '区分け 4行目 区分けの名前が空です'],
    ],
    [
      '区分けの項目が空',
      (s) => patch(s.bands, 3, { item: '' }),
      ['区分け 3行目『浅め』項目が空です', '表示設定', '区分け 3行目『浅め』項目が空です'],
    ],
    [
      '項目のグループ',
      (s) => patch(s.items, 4, { group: '味のバランス' }),
      [
        '項目 4行目『タグ』段階評価でない項目にグループ『味のバランス』があります',
        '表示設定',
        '項目 4行目『タグ』段階評価でない項目にグループ『味のバランス』があります',
      ],
    ],
    [
      '項目の段階の数（項目の定義）',
      (s) => patch(s.items, 2, { levels: null }),
      ['項目 2行目『焙煎度』段階の数が空です', '項目 焙煎度', '段階の数が空です'],
    ],
    [
      '項目の名前が空（項目の定義）',
      (s) => patch(s.items, 6, { name: '' }),
      ['項目 6行目 項目名が空です', '項目', '項目名が空です'],
    ],
    [
      '項目の表示のしかた（項目の出し方）',
      (s) => patch(s.items, 2, { display: '' }),
      [
        '項目 2行目『焙煎度』表示のしかたが空です',
        '表示設定',
        '項目 2行目『焙煎度』表示のしかたが空です',
      ],
    ],
    [
      '絞り込みの名前が空',
      (s) => patch(s.filters, 2, { label: '' }),
      ['絞り込み 2行目 名前が空です', '表示設定', '絞り込み 2行目 名前が空です'],
    ],
    [
      '並べ替えの向き',
      (s) => patch(s.sorts, 3, { direction: '' }),
      [
        '並べ替え 3行目『浅煎りから』向きが空です',
        '表示設定',
        '並べ替え 3行目『浅煎りから』向きが空です',
      ],
    ],
    [
      '豆の名前の重複',
      (s) => patch(s.products, 2, { name: 'ケニア' }),
      [
        '豆 2行目と5行目の名前『ケニア』が重なっています',
        'ケニア',
        '名前『ケニア』が、ほかの豆と重なっています',
      ],
    ],
    [
      'カテゴリの名前の重複',
      (s) => patch(s.categories, 4, { name: 'SPECIAL' }),
      [
        'カテゴリ 3行目と4行目の名前『SPECIAL』が重なっています',
        '価格カテゴリ SPECIAL',
        '名前『SPECIAL』が、ほかの価格カテゴリと重なっています',
      ],
    ],
    [
      '区分けの名前の重複',
      (s) => patch(s.bands, 4, { name: '浅め' }),
      [
        '区分け 3行目と4行目の区分けの名前『浅め』が重なっています',
        '表示設定',
        '区分け 3行目と4行目の区分けの名前『浅め』が重なっています',
      ],
    ],
    [
      '候補の重複（選択肢）',
      (s) => s.options[0]!.options.push({ value: 'ナッツ', row: 5 }),
      [
        '選択肢 3行目と5行目の『タグ』の候補『ナッツ』が重なっています',
        'タグの候補',
        '候補『ナッツ』が重なっています',
      ],
    ],
    [
      '候補の重複（注文時の選択肢）',
      (s) => patch(withGrind(s).orderChoices, 4, { value: '中挽き' }),
      [
        '注文時の選択肢 3行目と4行目の『挽き方』の候補『中挽き』が重なっています',
        '注文時の選択肢 挽き方',
        '候補『中挽き』が重なっています',
      ],
    ],
    [
      '選択肢の更新番号（シートで直す誤り）',
      (s) => (s.options[0]!.revisionNotNumber = true),
      [
        '選択肢 2行目『タグ』の更新番号が数ではありません',
        'タグの候補',
        '選択肢 2行目『タグ』の更新番号が数ではありません',
      ],
    ],
    [
      '設定の数の矛盾（大きい）',
      (s) => setSetting(s, '1種類の最小g', 350),
      [
        '設定 8行目『1種類の最小g』が、9行目『1種類の上限g』より大きいです',
        '最小',
        '『上限』より大きいです',
      ],
    ],
    [
      '設定の数の矛盾（小さい）',
      (s) => setSetting(s, '合計の上限g', 50),
      [
        '設定 7行目『合計の上限g』が、8行目『1種類の最小g』より小さいです',
        '合計上限',
        '『最小』より小さいです',
      ],
    ],
    [
      'ID の重複（シートで直す誤り）',
      (s) => patch(s.categories, 4, { id: CATEGORY.special }),
      [
        'カテゴリ 3行目と4行目の ID が重なっています',
        '価格カテゴリ SPECIAL',
        'カテゴリ 3行目と4行目の ID が重なっています',
      ],
    ],
    [
      '設定名の重複（シートで直す誤り）',
      (s) => addRow(s.settings, 20, { name: '案内文', value: '', revision: 0 }),
      [
        '設定 5行目と20行目の設定名『案内文』が重なっています',
        '注文前の案内',
        '設定 5行目と20行目の設定名『案内文』が重なっています',
      ],
    ],
    [
      '表示中の豆が0件（タブ全体の誤り）',
      (s) => [2, 5].forEach((r) => patch(s.products, r, { visible: false })),
      ['表示中の豆が0件です', '豆の追加・編集', '表示中の豆が0件です'],
    ],
    [
      '有効な受け取り方法が0件（タブ全体の誤り）',
      (s) => [2, 3].forEach((r) => patch(s.deliveries, r, { enabled: false })),
      ['有効な受け取り方法が0件です', '注文・アプリの設定', '有効な受け取り方法が0件です'],
    ],
    [
      '使う並べ替えが0件（タブ全体の誤り）',
      (s) => [2, 3, 4].forEach((r) => patch(s.sorts, r, { enabled: false })),
      ['使う並べ替えが0件です', '表示設定', '使う並べ替えが0件です'],
    ],
    [
      '設定の行がない（タブ全体の誤り）',
      (s) => {
        s.settings.rows.splice(8, 1);
        s.settings.rowNumbers.splice(8, 1);
      },
      ['設定『刻みg』の行がありません', '選択単位', '設定『刻みg』の行がありません'],
    ],
  ])(`${NAME}（%s）`, (_label, edit, expected) => {
    expect(textsOf(edit)).toEqual([expected]);
  });

  it(`${NAME}（区分けの名前と「から」が同時に空のとき、「から」の文は、空白を除くだけにする）`, () => {
    expect(textsOf((s) => patch(s.bands, 4, { name: '', from: null }))[1]).toEqual([
      '区分け 4行目 の「から」が空です',
      '表示設定',
      '区分け 4行目 の「から」が空です',
    ]);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ['空', {}, 'が空です'],
    ['範囲外', { [ITEM.roast]: 8 }, 'が1〜7の整数ではありません'],
  ])(
    `${NAME}（助詞と同じ文字で始まる項目名「のどごし」「にがみ」を欠かさない。値が%s）`,
    (_label, over, rest) => {
      for (const name of ['のどごし', 'にがみ']) {
        const texts = textsOf((s) => {
          patch(s.items, 2, { name });
          for (const row of [3, 4]) patch(s.bands, row, { item: name });
          patch(s.filters, 4, { target: name });
          patch(s.sorts, 3, { target: name });
          setValues(s, 5, { [ITEM.acid]: 3, ...over });
        });
        expect(texts).toEqual([[`豆 5行目『ケニア』${name}${rest}`, 'ケニア', `${name}${rest}`]]);
      }
    },
  );

  it(`${NAME}（設定の数の矛盾は、行の並びが入れ替わっていても、先にある行を対象にして、もう1つの設定と比べる文にする）`, () => {
    const [error] = errorsOf((s) => {
      setSetting(s, '1種類の最小g', 350);
      const i = s.settings.rows.findIndex((r) => r.name === '1種類の最小g');
      [s.settings.rows[i], s.settings.rows[i + 1]] = [s.settings.rows[i + 1]!, s.settings.rows[i]!];
    });
    expect(error).toMatchObject({
      message: '設定 9行目『1種類の最小g』が、8行目『1種類の上限g』より大きいです',
      target: '上限',
      content: '『最小』より小さいです',
    });
  });
});

/** 行の名前と、ほかの必須の列が同時に空の行、重複、範囲外など、多くの誤りを一度に持つ入力 */
const BROKEN: [string, Edit][] = [
  [
    '行の名前とほかの必須の列が同時に空の行',
    (s) => {
      withGrind(s);
      withAddedIcons(s);
      patch(s.products, 5, { name: '', category: '', valuesText: '' });
      patch(s.categories, 3, { name: '', price100g: null });
      patch(s.deliveries, 3, { name: '', fee: null });
      patch(s.orderChoices, 3, { name: '', value: '', fee: -1 });
      patch(s.addedIcons, 2, { name: '', image: '' });
      patch(s.items, 2, { name: '' });
      patch(s.items, 3, { name: '', kind: '' });
      patch(s.items, 4, { name: '', display: '', group: '味' });
      patch(s.bands, 3, { name: '', from: null, to: null });
      patch(s.bands, 4, { name: '', item: '', from: null, to: null });
      patch(s.filters, 2, { label: '', target: '' });
      patch(s.sorts, 3, { label: '', target: '', direction: '' });
      setSetting(s, '刻みg', null);
      setSetting(s, '合計の上限g', '');
    },
  ],
  [
    '候補にない値と範囲外の値',
    (s) => {
      withGrind(s);
      withAddedIcons(s);
      patch(s.products, 2, { category: 'ない', icon: 'ない', price100g: -1 });
      setValues(s, 5, {
        [ITEM.roast]: 9,
        [ITEM.acid]: 'x',
        [ITEM.tag]: ['ない'],
        [ITEM.origin]: 'x',
        [ITEM.organic]: 1,
      });
      patch(s.categories, 3, { price100g: 1.5, icon: 'ない' });
      patch(s.deliveries, 3, { fee: -1, freeShippingFrom: 'x' });
      patch(s.orderChoices, 3, { fee: 'x' });
      patch(s.addedIcons, 2, { name: '頭がない', image: pngOf(20001) });
      patch(s.addedIcons, 3, { image: 'x' });
      patch(s.items, 3, { group: 'カテゴリ', display: 'チップ' });
      patch(s.items, 4, { group: 'x', display: 'バー' });
      patch(s.bands, 3, { from: 0, to: 9 });
      patch(s.bands, 4, { name: '', from: 6, to: 5 });
      patch(s.filters, 2, { label: '', target: 'ない' });
      patch(s.sorts, 3, { target: 'タグ', direction: 'x' });
      setSetting(s, '集計の期間', 'x');
      setSetting(s, '刻みg', 0);
      setSetting(s, '1種類の最小g', 500);
    },
  ],
  [
    '名前の重複と0件',
    (s) => {
      withGrind(s);
      withAddedIcons(s);
      patch(s.products, 2, { name: 'ケニア', visible: false });
      patch(s.products, 5, { visible: false });
      patch(s.categories, 4, { name: 'SPECIAL' });
      for (const row of [2, 3]) patch(s.deliveries, row, { name: '郵送', enabled: false });
      patch(s.orderChoices, 4, { value: '中挽き' });
      patch(s.addedIcons, 3, { name: '追加_ゲイシャ' });
      patch(s.items, 3, { name: '焙煎度' });
      patch(s.items, 6, { name: '価格' });
      patch(s.bands, 4, { name: '浅め' });
      patch(s.filters, 4, { label: 'タグ' });
      for (const row of [2, 3, 4]) patch(s.sorts, row, { label: '並べ替え', enabled: false });
      s.options[0]!.options.push({ value: 'ナッツ', row: 5 });
      s.settings.rows.splice(8, 1);
      s.settings.rowNumbers.splice(8, 1);
    },
  ],
  [
    '項目名がグループの名前と同じ、区分けのない絞り込み、アイコンの上限と合計',
    (s) => {
      patch(s.items, 3, { group: '焙煎度' });
      s.bands = { rows: [], rowNumbers: [] };
      s.addedIcons = {
        rows: Array.from({ length: 31 }, (_, i) =>
          addedIconRow(`a${String(i).padStart(8, '0')}`, `追加_${i}`, pngOf(20000)),
        ),
        rowNumbers: Array.from({ length: 31 }, (_, i) => i + 2),
      };
      const bean = rowOf(s.products, 5);
      for (let i = 0; i < 6; i++) {
        addRow(s.products, 10 + i, {
          ...bean,
          id: `b9999999${i}`,
          name: `豆${i}`,
          icon: `追加_${i}`,
        });
      }
    },
  ],
];
const SHEET_ONLY: [string, Edit][] = [
  [
    'シートで直す誤り',
    (s) => {
      patch(s.products, 5, { valuesText: '[', name: '' });
      patch(s.categories, 4, { id: CATEGORY.special });
      patch(s.deliveries, 3, { id: 'x', name: '' });
      addRow(s.settings, 20, { name: '案内文', value: '', revision: 0 });
      patch(s.texts, 3, { place: '見出し' });
      s.options[1]!.item = 'タグ';
      s.options[0]!.revisionNotNumber = true;
    },
  ],
];

// #274
describe('管理画面の移り先（validation.md §1.4）', () => {
  it.each([...BROKEN, ...SHEET_ONLY])(
    '%s: 集計の期間と表示設定を除くすべての誤りに移り先があり、設定タブの誤りだけが setting を持つ',
    (_label, edit) => {
      for (const e of errorsOf(edit)) {
        expect('setting' in e, e.message).toBe(e.tab === '設定');
        if (e.setting === 'aggregationPeriod' || isDisplayRow(e.tab, e.column))
          expect(errorDestination(e)).toBeNull();
        else expect(errorDestination(e), e.message).not.toBeNull();
      }
    },
  );
});

const PARTICLE = /^[のがをにはでともへや、。]/;
const ROW_NUMBER = /\d+行目/;

describe('管理画面に出す内容の文の決まり（validation.md §1.4）', () => {
  it.each(BROKEN)(
    '%s: 表示設定を除くすべての誤りで、content は行の番号を含まず、助詞で始まらず、「のの」を含まない。target は空でない',
    (_label, edit) => {
      const errors = errorsOf(edit);
      expect(errors.length).toBeGreaterThan(3);
      for (const e of errors.filter((x) => !isDisplayRow(x.tab, x.column))) {
        expect(e.content, e.message).not.toMatch(ROW_NUMBER);
        expect(e.content, e.message).not.toMatch(PARTICLE);
        expect(e.content, e.message).not.toContain('のの');
        expect(e.content, e.message).not.toMatch(/^\s|\s$/);
        expect(e.target, e.message).not.toBe('');
        expect(e.target, e.message).not.toMatch(ROW_NUMBER);
      }
    },
  );

  it.each(SHEET_ONLY)('%s: content は message と同じ文', (_label, edit) => {
    const errors = errorsOf(edit);
    expect(errors.length).toBeGreaterThanOrEqual(7);
    for (const e of errors.filter((x) => /重なって|形|更新番号/.test(x.message))) {
      expect(e.content).toBe(e.message);
      expect(e.content).not.toMatch(PARTICLE);
      expect(e.content).not.toContain('のの');
    }
  });

  it('BROKEN の入力は、validateMenu の誤りの種類の大半を含む（検証するタブのすべてに誤りがある）', () => {
    const tabs = new Set(BROKEN.flatMap(([, edit]) => errorsOf(edit).map((e) => e.tab)));
    for (const tab of [
      '豆',
      '設定',
      'カテゴリ',
      '受け取り方法',
      '注文時の選択肢',
      'アイコン',
      '項目',
      '選択肢',
      '区分け',
      '絞り込み',
      '並べ替え',
    ] as const) {
      expect(tabs, tab).toContain(tab);
    }
  });
});

// #282
describe('誤りの target と content は、画面の項目名で出す（message はシートの列名と設定名のまま）', () => {
  it.each<[string, Edit, [message: string, target: string, content: string]]>([
    [
      '受け取り方法の料金は「送料」',
      (s) => patch(s.deliveries, 3, { fee: -1 }),
      [
        '受け取り方法 3行目『郵送』料金が0以上の整数ではありません',
        '受け取り方法 郵送',
        '送料が0以上の整数ではありません',
      ],
    ],
    [
      '注文時の選択肢の料金は「追加料金」',
      (s) => patch(withGrind(s).orderChoices, 3, { fee: -1 }),
      [
        '注文時の選択肢 3行目『挽き方』料金が0以上の整数ではありません',
        '注文時の選択肢 挽き方',
        '追加料金が0以上の整数ではありません',
      ],
    ],
    [
      '1種類の最小g は「最小」',
      (s) => setSetting(s, '1種類の最小g', null),
      ['設定 8行目『1種類の最小g』の値が空です', '最小', '値が空です'],
    ],
    [
      '下限と上限の矛盾',
      (s) => setSetting(s, '1種類の最小g', 350),
      [
        '設定 8行目『1種類の最小g』が、9行目『1種類の上限g』より大きいです',
        '最小',
        '『上限』より大きいです',
      ],
    ],
    [
      '受け取り方法の送料無料になる豆代は「送料無料条件」',
      (s) => patch(s.deliveries, 3, { freeShippingFrom: -1 }),
      [
        '受け取り方法 3行目『郵送』送料無料になる豆代が0以上の整数ではありません',
        '受け取り方法 郵送',
        '送料無料条件が0以上の整数ではありません',
      ],
    ],
  ])('%s', (_case, edit, texts) => {
    expect(textsOf(edit)).toEqual([texts]);
  });

  it.each([
    ['合計の上限g', '合計上限'],
    ['1種類の上限g', '上限'],
    ['刻みg', '選択単位'],
    ['1杯あたりg', '1杯あたり'],
    ['種類数の上限', '種類数上限'],
  ])('設定「%s」の対象は「%s」', (name, target) => {
    const [error] = errorsOf((s) => setSetting(s, name, null));
    expect(error!.target).toBe(target);
  });
});
