// 注文時の選択肢タブと、受け取り方法の送料無料になる豆代の検証（T3-5、#110。validation.md §2.2、§2.4、§2.5、§3）。
// 例の前提は validation.md §2.1 の表（挽き方の3行が 2〜4行目、郵送が3行目）。ID は ORDER_CHOICE を使う。
import { describe, expect, it } from 'vitest';
import {
  DELIVERY,
  ORDER_CHOICE,
  addRow,
  baseSheets,
  err,
  orderChoiceRow,
  patch,
  withGrind,
} from '../../../test/helpers/menu-fixtures';
import { validateMenu } from './validate';

const grind = () => withGrind(baseSheets());
const TAB = '注文時の選択肢';

describe('シナリオアウトライン: 注文時の選択肢タブと受け取り方法タブの誤りを公開時の検証で知らせる', () => {
  it('状態: 選択肢の名前が空の行がある（候補は 袋あり）→ 該当のタブと行に誤りが出る', () => {
    const s = grind();
    addRow(s.orderChoices, 5, orderChoiceRow('o6n8q1r3s', '', '袋あり', 30));
    expect(validateMenu(s)).toStrictEqual([
      err(TAB, [[5, 'o6n8q1r3s']], '選択肢の名前', '注文時の選択肢 5行目 選択肢の名前が空です'),
    ]);
  });

  it('状態: 候補が空の行がある → 該当のタブと行に誤りが出る', () => {
    const s = grind();
    patch(s.orderChoices, 3, { value: '' });
    expect(validateMenu(s)).toStrictEqual([
      err(TAB, [[3, ORDER_CHOICE.medium]], '候補', '注文時の選択肢 3行目『挽き方』候補が空です'),
    ]);
  });

  it('状態: 同じ選択肢の名前の中に、同じ候補の行が2つある → 該当のタブと行（2つ）に誤りが出る', () => {
    const s = grind();
    addRow(s.orderChoices, 5, orderChoiceRow('o6n8q1r3s', '挽き方', '豆のまま', null));
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [
          [2, ORDER_CHOICE.plain],
          [5, 'o6n8q1r3s'],
        ],
        '候補',
        '注文時の選択肢 2行目と5行目の『挽き方』の候補『豆のまま』が重なっています',
      ),
    ]);
  });

  it.each([-1, 1.5, '五十'])(
    '状態: 料金が負の数か小数である（%j）→ 該当のタブと行に誤りが出る',
    (fee) => {
      const s = grind();
      patch(s.orderChoices, 3, { fee });
      expect(validateMenu(s)).toStrictEqual([
        err(
          TAB,
          [[3, ORDER_CHOICE.medium]],
          '料金',
          '注文時の選択肢 3行目『挽き方』料金が0以上の整数ではありません',
        ),
      ]);
    },
  );

  it.each([-1, 1.5, '三千'])(
    '状態: 送料無料になる豆代が負の数か小数である（%j）→ 受け取り方法タブの該当の行に誤りが出る',
    (freeShippingFrom) => {
      const s = baseSheets();
      patch(s.deliveries, 3, { freeShippingFrom });
      expect(validateMenu(s)).toStrictEqual([
        err(
          '受け取り方法',
          [[3, DELIVERY.post]],
          '送料無料になる豆代',
          '受け取り方法 3行目『郵送』送料無料になる豆代が0以上の整数ではありません',
        ),
      ]);
    },
  );
});

describe('注文時の選択肢の誤りがない例（境界）', () => {
  it('挽き方の3行（豆のまま 料金が空、中挽き 50、細挽き 50 で有効がオフ）は誤りなし', () => {
    expect(validateMenu(grind())).toStrictEqual([]);
  });

  it('料金が空、0、50 はどれも誤りなし（空は無料）', () => {
    for (const fee of [null, 0, 50]) {
      const s = grind();
      patch(s.orderChoices, 3, { fee });
      expect(validateMenu(s), String(fee)).toStrictEqual([]);
    }
  });

  it('注文時の選択肢タブが見出しの行だけ（初期の状態）は誤りなし', () => {
    expect(validateMenu(baseSheets())).toStrictEqual([]);
  });

  it('選択肢の名前が違えば、同じ候補の名前でもよい（挽き方の中挽き と 袋の中挽き）', () => {
    const s = grind();
    addRow(s.orderChoices, 5, orderChoiceRow('o6n8q1r3s', '袋', '中挽き', null));
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('送料無料になる豆代が 空、0、3000 はどれも誤りなし（0は常に送料無料）', () => {
    for (const freeShippingFrom of [null, 0, 3000]) {
      const s = baseSheets();
      patch(s.deliveries, 3, { freeShippingFrom });
      expect(validateMenu(s), String(freeShippingFrom)).toStrictEqual([]);
    }
  });
});

describe('注文時の選択肢の必須の空欄（validation.md §2.2）', () => {
  it('候補が全角の空白だけの行は、候補が空の誤り', () => {
    const s = grind();
    patch(s.orderChoices, 3, { value: '　' });
    expect(validateMenu(s)).toStrictEqual([
      err(TAB, [[3, ORDER_CHOICE.medium]], '候補', '注文時の選択肢 3行目『挽き方』候補が空です'),
    ]);
  });

  it('選択肢の名前が全角の空白だけの行は、選択肢の名前が空の誤り', () => {
    const s = grind();
    patch(s.orderChoices, 3, { name: '　' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [[3, ORDER_CHOICE.medium]],
        '選択肢の名前',
        '注文時の選択肢 3行目 選択肢の名前が空です',
      ),
    ]);
  });
});

describe('注文時の選択肢の同じ候補の判定（validation.md §2.5）', () => {
  it('有効がオフの行も含める（3行目の中挽きと、4行目の有効がオフの中挽き）', () => {
    const s = grind();
    patch(s.orderChoices, 4, { value: '中挽き' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [
          [3, ORDER_CHOICE.medium],
          [4, ORDER_CHOICE.fine],
        ],
        '候補',
        '注文時の選択肢 3行目と4行目の『挽き方』の候補『中挽き』が重なっています',
      ),
    ]);
  });
});

describe('注文時の選択肢の ID（validation.md §2.5）', () => {
  it('同じタブの ID が重なると、重なっている行が出る', () => {
    const s = grind();
    addRow(s.orderChoices, 5, orderChoiceRow(ORDER_CHOICE.medium, '袋', '袋あり', 30));
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [
          [3, ORDER_CHOICE.medium],
          [5, ORDER_CHOICE.medium],
        ],
        'ID',
        '注文時の選択肢 3行目と5行目の ID が重なっています',
      ),
    ]);
  });

  it('先頭の英字が違う ID（このタブは o）は、形の誤り', () => {
    const s = grind();
    patch(s.orderChoices, 3, { id: 'x4l6n8q1r' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        TAB,
        [[3, 'x4l6n8q1r']],
        'ID',
        '注文時の選択肢 3行目『挽き方』ID『x4l6n8q1r』の形が正しくありません。ID を消してから、管理画面を開き直してください（空の ID は管理画面が振り直します）',
      ),
    ]);
  });

  it('ID が空の行は誤りにしない（読むときに振る）', () => {
    const s = grind();
    patch(s.orderChoices, 3, { id: '' });
    expect(validateMenu(s)).toStrictEqual([]);
  });
});

describe('誤りの並び（validation.md §1.3）', () => {
  it('受け取り方法、注文時の選択肢の順（タブの順）に並ぶ', () => {
    const s = grind();
    patch(s.orderChoices, 3, { fee: -1 });
    patch(s.deliveries, 3, { freeShippingFrom: -1 });
    expect(validateMenu(s).map((e) => e.tab)).toStrictEqual(['受け取り方法', TAB]);
  });
});
