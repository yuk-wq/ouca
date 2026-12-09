// プルダウンにない値（validation.md §2.3）と、範囲外の値（§2.4）。
import { describe, expect, it } from 'vitest';
import {
  BAND,
  BEAN,
  CATEGORY,
  DELIVERY,
  FILTER,
  ITEM,
  SORT,
  baseSheets,
  err,
  patch,
  setSetting,
  setValues,
  withValues,
} from '../../../test/helpers/menu-fixtures';
import { validateMenu } from './validate';

const kenyaRange = (itemId: string, message: string) =>
  err('豆', [[5, BEAN.kenya]], '項目の値', message, itemId);

describe('シナリオ: プルダウンにない値は誤りになる', () => {
  it('豆のカテゴリの欄に、カテゴリタブにない名前が入っている（STANDRD）', () => {
    const s = baseSheets();
    patch(s.products, 5, { category: 'STANDRD' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        'カテゴリ',
        '豆 5行目『ケニア』カテゴリ『STANDRD』がカテゴリタブにありません',
      ),
    ]);
  });

  it('取扱終了のカテゴリも、カテゴリタブにある名前として通る（豆は取扱終了）', () => {
    const s = baseSheets();
    patch(s.products, 5, { category: 'LIMITED', discontinued: true, visible: false });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('取扱終了の豆は、カテゴリタブにない名前でも誤りにしない（豆の値の規則の対象外）', () => {
    const s = baseSheets();
    patch(s.products, 5, { category: 'STANDRD', discontinued: true, visible: false });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('カテゴリの前後の空白（全角を含む）を取り除いて、カテゴリタブの名前と比べる', () => {
    const s = baseSheets();
    patch(s.products, 5, { category: '　STANDARD ' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('文言の中の値は、8字に縮めずそのまま書く', () => {
    const s = baseSheets();
    patch(s.products, 5, { category: 'とても長いカテゴリの名前です' });
    expect(validateMenu(s)[0]?.message).toBe(
      '豆 5行目『ケニア』カテゴリ『とても長いカテゴリの名前です』がカテゴリタブにありません',
    );
  });
});

describe('validation.md §2.3 の例（プルダウンにない値）', () => {
  // _リスト のアイコンの候補は T7-3（#42）まで0件なので、アイコンを入れた行は誤りになる
  it('豆 5行目のアイコンが一覧にない', () => {
    const s = baseSheets();
    patch(s.products, 5, { icon: 'cup' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        'アイコン',
        '豆 5行目『ケニア』アイコン『cup』が一覧にありません',
      ),
    ]);
  });

  it('カテゴリ 2行目のアイコンが一覧にない', () => {
    const s = baseSheets();
    patch(s.categories, 2, { icon: 'cup' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        'カテゴリ',
        [[2, CATEGORY.standard]],
        'アイコン',
        'カテゴリ 2行目『STANDARD』アイコン『cup』が一覧にありません',
      ),
    ]);
  });

  it('項目 2行目の種類が「段階」（候補にない）: 選べません だけ（その項目に依存する規則は判定しない）', () => {
    const s = baseSheets();
    patch(s.items, 2, { kind: '段階' });
    expect(validateMenu(s)).toStrictEqual([
      err('項目', [[2, ITEM.roast]], '種類', '項目 2行目『焙煎度』種類『段階』は選べません'),
    ]);
  });

  it('項目 4行目（味わい、選択式）の表示のしかたが「バー」', () => {
    const s = baseSheets();
    patch(s.items, 4, { display: 'バー' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [[4, ITEM.taste]],
        '表示のしかた',
        '項目 4行目『味わい』表示のしかた『バー』は種類に使えません',
      ),
    ]);
  });

  it('項目 2行目（焙煎度）の表示のしかたが「チップ」', () => {
    const s = baseSheets();
    patch(s.items, 2, { display: 'チップ' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [[2, ITEM.roast]],
        '表示のしかた',
        '項目 2行目『焙煎度』表示のしかた『チップ』は種類に使えません',
      ),
    ]);
  });

  it.each([3, 10])('項目 2行目（焙煎度）の段階の数が %i: 誤りなし（境界）', (levels) => {
    const s = baseSheets();
    patch(s.items, 2, { levels });
    // 段階の数が小さいときも、豆の値と区分けが範囲に収まる入力にする
    for (const row of [2, 5]) setValues(s, row, withValues({ [ITEM.roast]: Math.min(4, levels) }));
    patch(s.bands, 4, { from: Math.min(5, levels), to: Math.min(7, levels) });
    patch(s.bands, 3, { from: 1, to: Math.min(2, levels) });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it.each([2, 11, 7.5, 'たくさん'])(
    '項目 2行目の段階の数が %j: 3〜10の整数ではありません（値は書かない。豆の値と区分けは判定しない）',
    (levels) => {
      const s = baseSheets();
      patch(s.items, 2, { levels });
      expect(validateMenu(s)).toStrictEqual([
        err(
          '項目',
          [[2, ITEM.roast]],
          '段階の数',
          '項目 2行目『焙煎度』段階の数が3〜10の整数ではありません',
        ),
      ]);
    },
  );

  it('区分け 3行目の項目が「味わい」（選択式）', () => {
    const s = baseSheets();
    patch(s.bands, 3, { item: '味わい' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '区分け',
        [[3, BAND.light]],
        '項目',
        '区分け 3行目『浅め』項目『味わい』は段階評価の項目ではありません',
      ),
    ]);
  });

  it('区分け 3行目の項目が、項目タブにない名前', () => {
    const s = baseSheets();
    patch(s.bands, 3, { item: '存在しない' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '区分け',
        [[3, BAND.light]],
        '項目',
        '区分け 3行目『浅め』項目『存在しない』は段階評価の項目ではありません',
      ),
    ]);
  });

  it('絞り込み 2行目の対象が「焙煎」', () => {
    const s = baseSheets();
    patch(s.filters, 2, { target: '焙煎' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '絞り込み',
        [[2, FILTER.taste]],
        '対象',
        '絞り込み 2行目『味わい』対象『焙煎』が見つかりません',
      ),
    ]);
  });

  it.each([
    '味わい',
    '味のバランス',
    'カテゴリ',
    'デカフェ',
    'お気に入り',
    '焙煎度',
    'オーガニック',
  ])('絞り込み 2行目の対象が「%s」: 誤りなし（組み込み、項目名、グループの名前）', (target) => {
    const s = baseSheets();
    patch(s.filters, 2, { target });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('並べ替え 3行目の対象が「味わい」（段階評価でない項目）', () => {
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

  it.each(['焙煎度', '酸味', '価格', '新着', 'おすすめ順'])(
    '並べ替え 3行目の対象が「%s」: 誤りなし',
    (target) => {
      const s = baseSheets();
      patch(s.sorts, 3, { target });
      expect(validateMenu(s)).toStrictEqual([]);
    },
  );

  it('並べ替え 3行目の向きが選べない値', () => {
    const s = baseSheets();
    patch(s.sorts, 3, { direction: '上へ' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '並べ替え',
        [[3, SORT.light]],
        '向き',
        '並べ替え 3行目『浅煎りから』向き『上へ』は選べません',
      ),
    ]);
  });

  it('並べ替え 2行目（おすすめ順）の向きが「大きい順」: 誤りなし（向きは無視する）', () => {
    const s = baseSheets();
    patch(s.sorts, 2, { direction: '大きい順' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('設定の集計の期間（13行目）が「直近8週」', () => {
    const s = baseSheets();
    setSetting(s, '集計の期間', '直近8週');
    expect(validateMenu(s)).toStrictEqual([
      err(
        '設定',
        [[13, null]],
        '集計の期間',
        '設定 13行目『集計の期間』の値『直近8週』は選べません',
      ),
    ]);
  });

  it.each(['', '全期間', '直近4週', '直近12週', '直近52週'])(
    '設定の集計の期間が「%s」: 誤りなし（空欄は全期間として扱う）',
    (value) => {
      const s = baseSheets();
      setSetting(s, '集計の期間', value);
      expect(validateMenu(s)).toStrictEqual([]);
    },
  );

  it.each(['a@example.com', '', 'a@'])(
    '設定の通知先メールが「%s」: 誤りなし（@ を含むかだけを見る）',
    (value) => {
      const s = baseSheets();
      setSetting(s, '通知先メール', value);
      expect(validateMenu(s)).toStrictEqual([]);
    },
  );

  it('設定の通知先メールが「a.example.com」（14行目）', () => {
    const s = baseSheets();
    setSetting(s, '通知先メール', 'a.example.com');
    expect(validateMenu(s)).toStrictEqual([
      err(
        '設定',
        [[14, null]],
        '通知先メール',
        '設定 14行目『通知先メール』の値『a.example.com』に @ がありません',
      ),
    ]);
  });
});

describe('シナリオアウトライン: 段階評価の値の範囲外は誤りになり、端は許される', () => {
  // 段階の数が 5 の項目は酸味
  it.each([
    [0, true],
    [1, false],
    [5, false],
    [6, true],
    [2.5, true],
    ['4', true],
  ])('酸味（段階の数 5）の値が %j のとき、誤りが返るか: %j', (value, isError) => {
    const s = baseSheets();
    setValues(s, 5, withValues({ [ITEM.acid]: value }));
    expect(validateMenu(s)).toStrictEqual(
      isError ? [kenyaRange(ITEM.acid, '豆 5行目『ケニア』酸味が1〜5の整数ではありません')] : [],
    );
  });
});

describe('validation.md §2.4 の例（範囲外の値）', () => {
  it.each([1, 7])('焙煎度（段階の数 7）の値が %i: 誤りなし（境界）', (value) => {
    const s = baseSheets();
    setValues(s, 5, withValues({ [ITEM.roast]: value }));
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it.each([0, 8, 2.5])('豆 5行目の焙煎度が %j', (value) => {
    const s = baseSheets();
    setValues(s, 5, withValues({ [ITEM.roast]: value }));
    expect(validateMenu(s)).toStrictEqual([
      kenyaRange(ITEM.roast, '豆 5行目『ケニア』焙煎度が1〜7の整数ではありません'),
    ]);
  });

  it.each([true, [4], { a: 1 }, 'x'])(
    '段階評価の値が数でない（%j）ときも、同じ誤りで知らせる',
    (value) => {
      const s = baseSheets();
      setValues(s, 5, withValues({ [ITEM.roast]: value }));
      expect(validateMenu(s)).toStrictEqual([
        kenyaRange(ITEM.roast, '豆 5行目『ケニア』焙煎度が1〜7の整数ではありません'),
      ]);
    },
  );

  it('項目 2行目の段階の数が 2 で、豆の焙煎度が 3: 豆の焙煎度は判定せず、項目の誤りだけ', () => {
    const s = baseSheets();
    patch(s.items, 2, { levels: 2 });
    setValues(s, 5, withValues({ [ITEM.roast]: 3 }));
    expect(validateMenu(s)).toStrictEqual([
      err(
        '項目',
        [[2, ITEM.roast]],
        '段階の数',
        '項目 2行目『焙煎度』段階の数が3〜10の整数ではありません',
      ),
    ]);
  });

  it.each([
    [3, 3],
    [1, 7],
  ])('区分け 3行目（焙煎度）のから、までが %i、%i: 誤りなし（境界）', (from, to) => {
    const s = baseSheets();
    patch(s.bands, 3, { from, to });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('区分け 3行目のから、までが 0、2', () => {
    const s = baseSheets();
    patch(s.bands, 3, { from: 0, to: 2 });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '区分け',
        [[3, BAND.light]],
        'から',
        '区分け 3行目『浅め』の「から」が1〜7の整数ではありません',
      ),
    ]);
  });

  it('区分け 3行目のから、までが 5、8', () => {
    const s = baseSheets();
    patch(s.bands, 3, { from: 5, to: 8 });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '区分け',
        [[3, BAND.light]],
        'まで',
        '区分け 3行目『浅め』の「まで」が1〜7の整数ではありません',
      ),
    ]);
  });

  it('区分け 3行目のから、までが 4、3', () => {
    const s = baseSheets();
    patch(s.bands, 3, { from: 4, to: 3 });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '区分け',
        [[3, BAND.light]],
        'から',
        '区分け 3行目『浅め』の「から」が「まで」より大きいです',
      ),
    ]);
  });

  it('区分け 3行目のから、までが数として読めない文字', () => {
    const s = baseSheets();
    patch(s.bands, 3, { from: '一', to: 2.5 });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '区分け',
        [[3, BAND.light]],
        'から',
        '区分け 3行目『浅め』の「から」が1〜7の整数ではありません',
      ),
      err(
        '区分け',
        [[3, BAND.light]],
        'まで',
        '区分け 3行目『浅め』の「まで」が1〜7の整数ではありません',
      ),
    ]);
  });

  it.each([-1, 1.5, '五百円'])('カテゴリ 2行目の100g価格が %j', (price100g) => {
    const s = baseSheets();
    patch(s.categories, 2, { price100g });
    expect(validateMenu(s)).toStrictEqual([
      err(
        'カテゴリ',
        [[2, CATEGORY.standard]],
        '100g価格',
        'カテゴリ 2行目『STANDARD』100g価格が0以上の整数ではありません',
      ),
    ]);
  });

  it.each([-1, 1.5, '五百円'])('豆 5行目の100g価格が %j', (price100g) => {
    const s = baseSheets();
    patch(s.products, 5, { price100g });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        '100g価格',
        '豆 5行目『ケニア』100g価格が0以上の整数ではありません',
      ),
    ]);
  });

  it('豆 5行目の100g価格が 0: 誤りなし（境界）', () => {
    const s = baseSheets();
    patch(s.products, 5, { price100g: 0 });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('受け取り方法 2行目の料金が 0: 誤りなし（境界）', () => {
    const s = baseSheets();
    patch(s.deliveries, 2, { fee: 0 });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it.each([-1, 0.5, '無料'])('受け取り方法 2行目の料金が %j', (fee) => {
    const s = baseSheets();
    patch(s.deliveries, 2, { fee });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '受け取り方法',
        [[2, DELIVERY.hand]],
        '料金',
        '受け取り方法 2行目『手渡し』料金が0以上の整数ではありません',
      ),
    ]);
  });

  it('設定の刻みg（10行目）が 1: 誤りなし（境界）', () => {
    const s = baseSheets();
    setSetting(s, '刻みg', 1);
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it.each([0, -50, 1.5, '五十'])('設定の刻みg（10行目）が %j', (value) => {
    const s = baseSheets();
    setSetting(s, '刻みg', value);
    expect(validateMenu(s)).toStrictEqual([
      err('設定', [[10, null]], '刻みg', '設定 10行目『刻みg』の値が1以上の整数ではありません'),
    ]);
  });
});
