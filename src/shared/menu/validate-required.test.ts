// 必須の空欄（validation.md §2.2）と、構成の定義の required の列（T3-3 の決定 D8）。
import { describe, expect, it } from 'vitest';
import {
  BAND,
  BEAN,
  CATEGORY,
  DELIVERY,
  ITEM,
  SORT,
  baseSheets,
  withAddedIcons,
  withGrind,
  err,
  patch,
  rowFieldOf,
  setSetting,
  setValues,
  withValues,
} from '../../../test/helpers/menu-fixtures';
import { MENU_TABS, TABS, VALIDATED_TABS, type MenuTabKey } from '../../server/sheets/schema';
import type { MenuSheets, SheetRows } from './types';
import { validateMenu } from './validate';

describe('シナリオ: 必須の欄が空のとき、場所つきの誤りが返る', () => {
  it('シナリオ: 公開時の誤りが、場所つきの文言で書かれている: 豆 5行目「ケニア」の項目の値に、段階評価の項目「焙煎度」の値がない', () => {
    const s = baseSheets();
    setValues(s, 5, { [ITEM.acid]: 3 });
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[5, BEAN.kenya]], '項目の値', '豆 5行目『ケニア』焙煎度が空です', ITEM.roast),
    ]);
  });

  it('焙煎度のキーが null のときも、空として同じ誤りになる', () => {
    const s = baseSheets();
    setValues(s, 5, withValues({ [ITEM.roast]: null }));
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[5, BEAN.kenya]], '項目の値', '豆 5行目『ケニア』焙煎度が空です', ITEM.roast),
    ]);
  });
});

describe('validation.md §2.2 の例', () => {
  const kenyaCategory = (category: string) => {
    const s = baseSheets();
    patch(s.products, 5, { category });
    return s;
  };

  it('豆 2行目の名前が空', () => {
    const s = baseSheets();
    patch(s.products, 2, { name: '' });
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[2, BEAN.ethiopia]], '名前', '豆 2行目 名前が空です'),
    ]);
  });

  it('豆 2行目の名前が全角の空白だけ（空白だけは空欄）', () => {
    const s = baseSheets();
    patch(s.products, 2, { name: '　　' });
    expect(validateMenu(s)).toStrictEqual([
      err('豆', [[2, BEAN.ethiopia]], '名前', '豆 2行目 名前が空です'),
    ]);
  });

  it('豆 5行目のカテゴリが空（カテゴリタブにないとは重ねて知らせない）', () => {
    expect(validateMenu(kenyaCategory(''))).toStrictEqual([
      err('豆', [[5, BEAN.kenya]], 'カテゴリ', '豆 5行目『ケニア』カテゴリが空です'),
    ]);
  });

  it('豆 5行目の100g価格が空: 誤りなし（任意の欄）', () => {
    const s = baseSheets();
    patch(s.products, 5, { price100g: null });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('豆 5行目の味わい、産地が空: 誤りなし（選択式は必須でない）', () => {
    const s = baseSheets();
    setValues(s, 5, withValues({ [ITEM.taste]: [], [ITEM.origin]: [] }));
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('豆 5行目の焙煎度が 1: 誤りなし（空欄でない）', () => {
    const s = baseSheets();
    setValues(s, 5, withValues({ [ITEM.roast]: 1 }));
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('豆 5行目が取扱終了オン、表示オフで、焙煎度が空: 誤りなし（豆の値の規則の対象外）', () => {
    const s = baseSheets();
    patch(s.products, 5, { discontinued: true, visible: false });
    setValues(s, 5, { [ITEM.acid]: 3 });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('カテゴリ 3行目（SPECIAL）の100g価格が空', () => {
    const s = baseSheets();
    patch(s.categories, 3, { price100g: null });
    expect(validateMenu(s)).toStrictEqual([
      err(
        'カテゴリ',
        [[3, CATEGORY.special]],
        '100g価格',
        'カテゴリ 3行目『SPECIAL』100g価格が空です',
      ),
    ]);
  });

  it('カテゴリ 3行目の100g価格が 0: 誤りなし', () => {
    const s = baseSheets();
    patch(s.categories, 3, { price100g: 0 });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('受け取り方法 3行目の料金が空', () => {
    const s = baseSheets();
    patch(s.deliveries, 3, { fee: null });
    expect(validateMenu(s)).toStrictEqual([
      err('受け取り方法', [[3, DELIVERY.post]], '料金', '受け取り方法 3行目『郵送』料金が空です'),
    ]);
  });

  it('受け取り方法の料金が 0: 誤りなし', () => {
    const s = baseSheets();
    patch(s.deliveries, 2, { fee: 0 });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('項目 3行目（酸味）の段階の数が空（その項目の豆の値の範囲は判定しない）', () => {
    const s = baseSheets();
    patch(s.items, 3, { levels: null });
    expect(validateMenu(s)).toStrictEqual([
      err('項目', [[3, ITEM.acid]], '段階の数', '項目 3行目『酸味』段階の数が空です'),
    ]);
  });

  it('項目 4行目（味わい）の段階の数が空: 誤りなし（種類が段階評価でない）', () => {
    const s = baseSheets();
    patch(s.items, 4, { levels: null });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('項目 2行目の種類が空: 種類が空です だけ（段階の数、表示のしかた、その項目に依存する規則は判定しない）', () => {
    const s = baseSheets();
    patch(s.items, 2, { kind: '', levels: null, display: '' });
    expect(validateMenu(s)).toStrictEqual([
      err('項目', [[2, ITEM.roast]], '種類', '項目 2行目『焙煎度』種類が空です'),
    ]);
  });

  it('項目 2行目の種類が空でも、その項目の豆の値（空、範囲外）、区分け、並べ替え、絞り込みの区分けは判定しない', () => {
    const s = baseSheets();
    patch(s.items, 2, { kind: '' });
    setValues(s, 5, { [ITEM.acid]: 3, [ITEM.roast]: 99 });
    expect(validateMenu(s)).toStrictEqual([
      err('項目', [[2, ITEM.roast]], '種類', '項目 2行目『焙煎度』種類が空です'),
    ]);
  });

  it('項目 2行目（段階評価）の表示のしかたが空', () => {
    const s = baseSheets();
    patch(s.items, 2, { display: '' });
    expect(validateMenu(s)).toStrictEqual([
      err('項目', [[2, ITEM.roast]], '表示のしかた', '項目 2行目『焙煎度』表示のしかたが空です'),
    ]);
  });

  it('項目 6行目（有無）の表示のしかたが空: 誤りなし', () => {
    const s = baseSheets();
    patch(s.items, 6, { display: '' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('区分け 3行目（浅め）の「から」が空（「から」「まで」は列を「」で囲む）', () => {
    const s = baseSheets();
    patch(s.bands, 3, { from: null });
    expect(validateMenu(s)).toStrictEqual([
      err('区分け', [[3, BAND.light]], 'から', '区分け 3行目『浅め』の「から」が空です'),
    ]);
  });

  it('区分け 3行目（浅め）の「まで」が空', () => {
    const s = baseSheets();
    patch(s.bands, 3, { to: null });
    expect(validateMenu(s)).toStrictEqual([
      err('区分け', [[3, BAND.light]], 'まで', '区分け 3行目『浅め』の「まで」が空です'),
    ]);
  });

  it('並べ替え 3行目（浅煎りから）の向きが空', () => {
    const s = baseSheets();
    patch(s.sorts, 3, { direction: '' });
    expect(validateMenu(s)).toStrictEqual([
      err('並べ替え', [[3, SORT.light]], '向き', '並べ替え 3行目『浅煎りから』向きが空です'),
    ]);
  });

  it('並べ替え 2行目（おすすめ順）の向きが空: 誤りなし', () => {
    const s = baseSheets();
    patch(s.sorts, 2, { direction: '' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('設定の合計の上限g（7行目）が空（設定は場所の rowId が null）', () => {
    const s = baseSheets();
    setSetting(s, '合計の上限g', null);
    expect(validateMenu(s)).toStrictEqual([
      err('設定', [[7, null]], '合計の上限g', '設定 7行目『合計の上限g』の値が空です'),
    ]);
  });

  it.each(['種類数の上限', '合計の上限g', '1種類の最小g', '1種類の上限g', '刻みg', '1杯あたりg'])(
    '設定の数の行「%s」の値が空のとき、値が空です と知らせる',
    (name) => {
      const s = baseSheets();
      setSetting(s, name, null);
      const errors = validateMenu(s);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({
        tab: '設定',
        column: name,
        message: expect.stringMatching(new RegExp(`『${name}』の値が空です$`)),
      });
    },
  );

  it('設定の文字の行（お知らせ、通知先メール、集計の期間）の空欄は、誤りにしない', () => {
    const s = baseSheets();
    setSetting(s, 'お知らせ', '');
    setSetting(s, '通知先メール', '');
    setSetting(s, '集計の期間', '');
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('シナリオ: スプレッドシートの構成の定義で必須の列は、空なら誤りになる', () => {
  const keyOf = (tabName: string): MenuTabKey => {
    const key = (Object.keys(MENU_TABS) as MenuTabKey[]).find((k) => MENU_TABS[k] === tabName);
    if (!key) throw new Error(`MENU_TABS にタブ「${tabName}」がない`);
    return key;
  };

  // 検証するタブのうち、定義で required が付いた列のすべて（定数の値は写さず、定義を読む）
  const required = TABS.filter((t) =>
    (VALIDATED_TABS as readonly string[]).includes(t.name),
  ).flatMap((t) => t.columns.filter((c) => c.required).map((c) => ({ tab: t.name, column: c })));

  it('required が付いた列がある（定義を読めている）', () => {
    expect(required.length).toBeGreaterThan(0);
  });

  it.each(required.map((r) => [r.tab, r.column.header, r] as const))(
    '%s タブの「%s」が空なら、その列の見出しを column に持つ「空です」の誤りが返る',
    (_tab, header, { tab, column }) => {
      // 注文時の選択肢とアイコンのタブは、基準では見出しの行だけなので、行を足す
      const s = withAddedIcons(withGrind(baseSheets()));
      const sheet = s[keyOf(tab) as keyof MenuSheets] as unknown as SheetRows<
        Record<string, unknown>
      >;
      const field = rowFieldOf(column.field);
      sheet.rows[0]![field] = column.valueType === 'integer' ? null : '';
      const found = validateMenu(s).filter(
        (e) => e.tab === tab && e.column === header && /が空です$/.test(e.message),
      );
      expect(found, `${tab}の${header}`).toHaveLength(1);
      expect(found[0]?.places).toHaveLength(1);
      expect(found[0]?.places[0]?.row).toBe(sheet.rowNumbers[0]);
    },
  );
});
