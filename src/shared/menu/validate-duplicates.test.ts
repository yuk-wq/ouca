// ID の重なりと名前の重複、行の ID の形、グループ、設定名と選択肢の見出しと文言の場所の重なり（validation.md §2.5）。
import { describe, expect, it } from 'vitest';
import {
  BAND,
  BEAN,
  CATEGORY,
  DELIVERY,
  FILTER,
  ITEM,
  SORT,
  addRow,
  baseSheets,
  err,
  patch,
  rowOf,
  setSetting,
  setValues,
} from '../../../test/helpers/menu-fixtures';
import { validateMenu } from './validate';

const ID_SUFFIX =
  '。ID を消してから、管理画面を開き直してください（空の ID は管理画面が振り直します）';
const newCategory = (id: string, name: string) => ({
  id,
  name,
  price100g: 800,
  decaf: false,
  icon: '',
  description: '',
  discontinued: false,
  revision: 0,
});

describe('シナリオ: 名前と ID の重なりは、重なっている行をすべて示す誤りになる', () => {
  it('シナリオ: 同じタブの ID が重なると、重なっている行のタブと行番号が出る: カテゴリタブの3行目と5行目に、同じ ID がある', () => {
    const s = baseSheets();
    patch(s.categories, 3, { id: 'c4k8m2x7p' });
    addRow(s.categories, 5, newCategory('c4k8m2x7p', 'SEASONAL'));
    expect(validateMenu(s)).toStrictEqual([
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
});

describe('validation.md §2.5 の例（ID の重なり）', () => {
  it('カテゴリタブの2行目、3行目、5行目に同じ ID（3行以上の形）', () => {
    const s = baseSheets();
    patch(s.categories, 2, { id: 'c4k8m2x7p' });
    patch(s.categories, 3, { id: 'c4k8m2x7p' });
    addRow(s.categories, 5, newCategory('c4k8m2x7p', 'SEASONAL'));
    expect(validateMenu(s)).toStrictEqual([
      err(
        'カテゴリ',
        [
          [2, 'c4k8m2x7p'],
          [3, 'c4k8m2x7p'],
          [5, 'c4k8m2x7p'],
        ],
        'ID',
        'カテゴリ 2行目、3行目と5行目の ID が重なっています',
      ),
    ]);
  });

  it('カテゴリタブの3行目と5行目の ID が両方とも空: 誤りなし（空の ID は重なりに数えない）', () => {
    const s = baseSheets();
    patch(s.categories, 3, { id: '' });
    addRow(s.categories, 5, newCategory('', 'SEASONAL'));
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('豆タブの2行目と7行目に同じ ID', () => {
    const s = baseSheets();
    addRow(s.products, 7, { ...rowOf(s.products, 2), name: 'ペルー' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [
          [2, BEAN.ethiopia],
          [7, BEAN.ethiopia],
        ],
        'ID',
        '豆 2行目と7行目の ID が重なっています',
      ),
    ]);
  });

  // 7つのタブすべてで、重なる ID を見つける。項目は ID で値を引くので、重なりのほかの誤りは問わない
  it.each([
    ['豆', 'products', 2, 5, BEAN.kenya],
    ['カテゴリ', 'categories', 2, 3, CATEGORY.special],
    ['受け取り方法', 'deliveries', 2, 3, DELIVERY.post],
    ['項目', 'items', 2, 3, ITEM.acid],
    ['区分け', 'bands', 3, 4, BAND.dark],
    ['絞り込み', 'filters', 2, 4, FILTER.roast],
    ['並べ替え', 'sorts', 2, 3, SORT.light],
  ] as const)('%s タブの ID の重なりを見つける', (tab, key, a, b, id) => {
    const s = baseSheets();
    patch(s[key] as never, a, { id } as never);
    expect(validateMenu(s)).toContainEqual(
      err(
        tab,
        [
          [a, id],
          [b, id],
        ],
        'ID',
        `${tab} ${a}行目と${b}行目の ID が重なっています`,
      ),
    );
  });
});

describe('参照先の項目を1つに決められないとき、その項目に依存する規則を判定しない', () => {
  it('項目 2行目と3行目の ID が同じ: ID の重なりの誤りだけ（豆の焙煎度、酸味の値は判定しない）', () => {
    const s = baseSheets();
    patch(s.items, 3, { id: ITEM.roast });
    setValues(s, 5, { [ITEM.roast]: 99 });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [
          [2, ITEM.roast],
          [3, ITEM.roast],
        ],
        'ID',
        '項目 2行目と3行目の ID が重なっています',
      ),
    ]);
  });

  it('項目 2行目と3行目の項目名が同じ「焙煎度」: 項目名の重なりの誤りだけ（その項目に依存する規則は判定しない）', () => {
    const s = baseSheets();
    patch(s.items, 3, { name: '焙煎度' });
    setValues(s, 5, { [ITEM.acid]: 99 });
    patch(s.bands, 3, { from: 9, to: 9 });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [
          [2, ITEM.roast],
          [3, ITEM.acid],
        ],
        '項目名',
        '項目 2行目と3行目の項目名『焙煎度』が重なっています',
      ),
    ]);
  });
});

describe('validation.md §2.5 の例（名前の重複）', () => {
  const kenyaAt3 = () => {
    const s = baseSheets();
    addRow(s.products, 3, { ...rowOf(s.products, 2), id: 'b4a1b2c3d', name: 'ケニア' });
    return s;
  };

  it('豆タブの3行目と5行目の名前が「ケニア」', () => {
    expect(validateMenu(kenyaAt3())).toStrictEqual([
      err(
        '豆',
        [
          [3, 'b4a1b2c3d'],
          [5, BEAN.kenya],
        ],
        '名前',
        '豆 3行目と5行目の名前『ケニア』が重なっています',
      ),
    ]);
  });

  it('豆タブの3行目の名前が「ケニア」、5行目が「ケニア」の取扱終了（取扱終了の行も含める）', () => {
    const s = kenyaAt3();
    patch(s.products, 5, { discontinued: true, visible: false });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [
          [3, 'b4a1b2c3d'],
          [5, BEAN.kenya],
        ],
        '名前',
        '豆 3行目と5行目の名前『ケニア』が重なっています',
      ),
    ]);
  });

  it('前後の空白（全角を含む）を取り除いた同じ文字を重なりとする', () => {
    const s = kenyaAt3();
    patch(s.products, 3, { name: '　ケニア ' });
    expect(validateMenu(s)).toHaveLength(1);
    expect(validateMenu(s)[0]?.message).toBe('豆 3行目と5行目の名前『ケニア』が重なっています');
  });

  it('全角と半角、大文字と小文字は別の名前として扱う', () => {
    const s = baseSheets();
    addRow(s.categories, 5, newCategory('c4k8m2x7p', 'ＳＴＡＮＤＡＲＤ'));
    addRow(s.categories, 6, newCategory('c5k8m2x7p', 'standard'));
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('空の名前は重なりに数えない（空は必須の規則だけが知らせる）', () => {
    const s = baseSheets();
    patch(s.products, 2, { name: '' });
    patch(s.products, 5, { name: '' });
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[2, BEAN.ethiopia]], '名前', '豆 2行目 名前が空です'),
      err('豆', [[5, BEAN.kenya]], '名前', '豆 5行目 名前が空です'),
    ]);
  });

  it('カテゴリ 2行目と4行目の名前が「STANDARD」', () => {
    const s = baseSheets();
    patch(s.categories, 4, { name: 'STANDARD', discontinued: false });
    expect(validateMenu(s)).toStrictEqual([
      err(
        'カテゴリ',
        [
          [2, CATEGORY.standard],
          [4, CATEGORY.limited],
        ],
        '名前',
        'カテゴリ 2行目と4行目の名前『STANDARD』が重なっています',
      ),
    ]);
  });

  it('受け取り方法、絞り込み、並べ替えの名前も、同じタブで重なると誤りになる', () => {
    const s = baseSheets();
    patch(s.deliveries, 3, { name: '手渡し' });
    patch(s.filters, 4, { label: '味わい' });
    patch(s.sorts, 3, { label: 'おすすめ順' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '受け取り方法',
        [
          [2, DELIVERY.hand],
          [3, DELIVERY.post],
        ],
        '名前',
        '受け取り方法 2行目と3行目の名前『手渡し』が重なっています',
      ),
      err(
        '絞り込み',
        [
          [2, FILTER.taste],
          [4, FILTER.roast],
        ],
        '名前',
        '絞り込み 2行目と4行目の名前『味わい』が重なっています',
      ),
      err(
        '並べ替え',
        [
          [2, SORT.recommended],
          [3, SORT.light],
        ],
        '名前',
        '並べ替え 2行目と3行目の名前『おすすめ順』が重なっています',
      ),
    ]);
  });

  it('項目 2行目と3行目の項目名が「焙煎度」', () => {
    const s = baseSheets();
    patch(s.items, 3, { name: '焙煎度' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [
          [2, ITEM.roast],
          [3, ITEM.acid],
        ],
        '項目名',
        '項目 2行目と3行目の項目名『焙煎度』が重なっています',
      ),
    ]);
  });

  it('区分け 3行目（焙煎度）と4行目（酸味）の区分けの名前が「中」: 誤りなし（項目が違う）', () => {
    const s = baseSheets();
    patch(s.bands, 3, { name: '中' });
    patch(s.bands, 4, { item: '酸味', name: '中', from: 3, to: 3 });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('区分け 3行目と4行目（どちらも焙煎度）の区分けの名前が「中」', () => {
    const s = baseSheets();
    patch(s.bands, 3, { name: '中' });
    patch(s.bands, 4, { name: '中' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '区分け',
        [
          [3, BAND.light],
          [4, BAND.dark],
        ],
        '区分けの名前',
        '区分け 3行目と4行目の区分けの名前『中』が重なっています',
      ),
    ]);
  });

  it('味わいの候補が3行目と5行目で「ナッツ」（選択肢タブは rowId が null）', () => {
    const s = baseSheets();
    s.options[0]?.options.push({ value: 'ナッツ', row: 5 });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '選択肢',
        [
          [3, null],
          [5, null],
        ],
        '味わい',
        '選択肢 3行目と5行目の『味わい』の候補『ナッツ』が重なっています',
      ),
    ]);
  });
});

describe('validation.md §2.5 の例（グループ、組み込みの候補）', () => {
  it('項目 3行目（酸味）のグループが「焙煎度」（項目名と同じ）', () => {
    const s = baseSheets();
    patch(s.items, 3, { group: '焙煎度' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [[3, ITEM.acid]],
        'グループ',
        '項目 3行目『酸味』グループ『焙煎度』が、項目名と同じです',
      ),
    ]);
  });

  it('項目 2行目と3行目のグループが「味のバランス」（項目名にない）: 誤りなし', () => {
    const s = baseSheets();
    patch(s.items, 2, { group: '味のバランス' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('項目 6行目の項目名が「価格」（組み込みの候補と同じ）', () => {
    const s = baseSheets();
    patch(s.items, 6, { name: '価格' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [[6, ITEM.organic]],
        '項目名',
        '項目 6行目『価格』項目名が、組み込みの候補と同じです',
      ),
    ]);
  });

  it.each(['カテゴリ', 'デカフェ', 'お気に入り', 'おすすめ順', '新着'])(
    '項目名が組み込みの候補「%s」と同じなら誤りになる',
    (name) => {
      const s = baseSheets();
      patch(s.items, 6, { name });
      expect(validateMenu(s)).toContainEqual(
        err(
          '項目',
          [[6, ITEM.organic]],
          '項目名',
          `項目 6行目『${name}』項目名が、組み込みの候補と同じです`,
        ),
      );
    },
  );

  it('項目 3行目（酸味）のグループが「お気に入り」（組み込みの候補と同じ）', () => {
    const s = baseSheets();
    patch(s.items, 3, { group: 'お気に入り' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [[3, ITEM.acid]],
        'グループ',
        '項目 3行目『酸味』グループ『お気に入り』が、組み込みの候補と同じです',
      ),
    ]);
  });

  it('項目 4行目（味わい、選択式）のグループが「味のバランス」（段階評価でない項目のグループ）', () => {
    const s = baseSheets();
    patch(s.items, 4, { group: '味のバランス' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [[4, ITEM.taste]],
        'グループ',
        '項目 4行目『味わい』段階評価でない項目にグループ『味のバランス』があります',
      ),
    ]);
  });

  it('項目 4行目（味わい、選択式）のグループが空: 誤りなし', () => {
    const s = baseSheets();
    patch(s.items, 4, { group: '' });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('validation.md §2.5 の例（設定名、選択肢の見出し、文言の場所の重なり）', () => {
  it('設定タブの3行目と5行目の設定名が同じ「案内文」（設定名は rowId が null）', () => {
    const s = baseSheets();
    patch(s.settings, 3, { name: '案内文' });
    // 3行目の元の設定「受付停止の文言」を、別の行に移して、行がない誤りを出さない
    addRow(s.settings, 15, { name: '受付停止の文言', value: '停止中', revision: 0 });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '設定',
        [
          [3, null],
          [5, null],
        ],
        '設定名',
        '設定 3行目と5行目の設定名『案内文』が重なっています',
      ),
    ]);
  });

  it('選択肢タブの1行目に「味わい」が2列ある（places は重なる列の1行目、行の番号は1）', () => {
    const s = baseSheets();
    if (s.options[1]) s.options[1].item = '味わい';
    expect(validateMenu(s)).toStrictEqual([
      err(
        '選択肢',
        [
          [1, null],
          [1, null],
        ],
        '味わい',
        '選択肢 1行目の項目名『味わい』が重なっています',
      ),
    ]);
  });

  it('文言タブの2行目と4行目の場所が同じ「見出し」', () => {
    const s = baseSheets();
    patch(s.texts, 4, { place: '見出し' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '文言',
        [
          [2, null],
          [4, null],
        ],
        '場所',
        '文言 2行目と4行目の場所『見出し』が重なっています',
      ),
    ]);
  });
});

describe('validation.md §2.5 の例（行の ID の形の誤り）', () => {
  const formatMessage = (tab: string, row: number, name: string, id: string) =>
    `${tab} ${row}行目『${name}』ID『${id}』の形が正しくありません${ID_SUFFIX}`;

  it.each([
    ['x4k8m2x7p', '先頭の英字が違う'],
    ['c4k8m2x7', '本体が7文字'],
    ['c4k8m2x7pp', '本体が9文字'],
    ['c4K8m2x7p', '大文字を含む'],
    ['c4k8m2x7-', '記号を含む'],
  ])('カテゴリタブの3行目の ID が %s（%s）', (id) => {
    const s = baseSheets();
    patch(s.categories, 3, { id });
    expect(validateMenu(s)).toStrictEqual([
      err('カテゴリ', [[3, id]], 'ID', formatMessage('カテゴリ', 3, 'SPECIAL', id)),
    ]);
  });

  it('カテゴリタブの3行目の ID が c4k8m2x7p（先頭の英字 + 本体8文字）: 誤りなし（境界）', () => {
    const s = baseSheets();
    patch(s.categories, 3, { id: 'c4k8m2x7p' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('カテゴリタブの3行目の ID が空: 誤りなし（空の ID は形の誤りに数えない）', () => {
    const s = baseSheets();
    patch(s.categories, 3, { id: '' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  // 7つのタブすべてで、先頭の英字がタブごとに決まっている（schema.ts の ID_PREFIXES）
  it.each([
    ['豆', 'products', 5, 'ケニア'],
    ['カテゴリ', 'categories', 2, 'STANDARD'],
    ['受け取り方法', 'deliveries', 3, '郵送'],
    ['項目', 'items', 2, '焙煎度'],
    ['区分け', 'bands', 3, '浅め'],
    ['絞り込み', 'filters', 2, '味わい'],
    ['並べ替え', 'sorts', 3, '浅煎りから'],
  ] as const)(
    '%s タブの ID が形に合わないとき、行の名前つきの誤りになる',
    (tab, key, row, name) => {
      const s = baseSheets();
      patch(s[key] as never, row, { id: 'zzz' } as never);
      expect(validateMenu(s)).toContainEqual(
        err(tab, [[row, 'zzz']], 'ID', formatMessage(tab, row, name, 'zzz')),
      );
    },
  );

  it('形の誤りの ID も、重なりに数える', () => {
    const s = baseSheets();
    patch(s.categories, 3, { id: 'zzz' });
    patch(s.categories, 4, { id: 'zzz' });
    expect(validateMenu(s)).toContainEqual(
      err(
        'カテゴリ',
        [
          [3, 'zzz'],
          [4, 'zzz'],
        ],
        'ID',
        'カテゴリ 3行目と4行目の ID が重なっています',
      ),
    );
  });
});

describe('設定タブの、設定名の行がないときの誤り（T3-3 の決定 D5）', () => {
  const removeSetting = (s: ReturnType<typeof baseSheets>, name: string) => {
    const i = s.settings.rows.findIndex((r) => r.name === name);
    s.settings.rows.splice(i, 1);
    s.settings.rowNumbers.splice(i, 1);
  };

  it('設定名の行がないと、タブ全体の誤り（places は空、column は null）で知らせる', () => {
    const s = baseSheets();
    removeSetting(s, '刻みg');
    expect(validateMenu(s)).toStrictEqual([err('設定', [], null, '設定『刻みg』の行がありません')]);
  });

  it('複数ないときは、設定の一覧の順に並べる', () => {
    const s = baseSheets();
    removeSetting(s, '通知先メール');
    removeSetting(s, '受付中');
    expect(validateMenu(s)).toStrictEqual([
      err('設定', [], null, '設定『受付中』の行がありません'),
      err('設定', [], null, '設定『通知先メール』の行がありません'),
    ]);
  });

  it('行がない設定は、ほかの規則で判定しない（最小g の行がないとき、合計の上限g との矛盾を見ない）', () => {
    const s = baseSheets();
    removeSetting(s, '1種類の最小g');
    setSetting(s, '合計の上限g', 50);
    expect(validateMenu(s)).toStrictEqual([
      err('設定', [], null, '設定『1種類の最小g』の行がありません'),
    ]);
  });

  it('設定タブの行が0行のとき、すべての設定名について知らせる', () => {
    const s = baseSheets();
    s.settings = { rows: [], rowNumbers: [] };
    const errors = validateMenu(s);
    expect(errors.length).toBeGreaterThan(0);
    for (const e of errors) {
      expect(e).toMatchObject({ tab: '設定', places: [], column: null });
      expect(e.message).toMatch(/^設定『.+』の行がありません$/);
    }
  });
});
