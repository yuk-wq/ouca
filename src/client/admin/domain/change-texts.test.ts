// #62
import { describe, expect, it } from 'vitest';
import type { PublishChanges } from '../../../shared/admin-api';
import { changeRows } from '../../../shared/admin-destinations';
import { changeText, editTarget, errorRow } from './change-texts';

const none: Omit<PublishChanges, 'count'> = {
  firstPublish: false,
  startsAccepting: false,
  categories: [],
  items: [],
  amounts: [],
  guideChanged: false,
  display: [],
  deliveries: [],
  orderChoices: [],
  options: [],
  iconImages: [],
  orderChanged: [],
  products: [],
  otherChanged: false,
};
const row = (over: Partial<PublishChanges>) => changeRows({ ...none, ...over })[0]!;
const textOf = (over: Partial<PublishChanges>) => {
  const { title, lines } = changeText(row(over));
  return [title, ...lines.map((l) => l.text + (l.after ?? ''))];
};
const changed = { state: 'changed' as const, renamedFrom: null, prices: [], fields: [] };

describe('変更内容の確認の行の文言（admin-api.md §5.5）', () => {
  it('シナリオ: 公開の前の変更点に、候補の料金と送料無料になる豆代の変更が出る: 種類ごとに前と後が出る', () => {
    expect(
      textOf({
        orderChoices: [
          {
            name: '挽き方',
            values: [
              {
                id: 'o1',
                value: '中挽き',
                state: 'changed',
                renamedFrom: null,
                fee: { before: 50, after: 80 },
              },
            ],
            reordered: false,
          },
        ],
      }),
    ).toEqual(['注文時の選択肢 挽き方', '中挽き 50円 → 80円']);
    expect(
      textOf({
        deliveries: [
          {
            ...changed,
            id: 'd1',
            name: '郵送',
            prices: [
              { kind: 'fee', before: 300, after: 400 },
              { kind: 'freeShippingFrom', before: 3000, after: 4000 },
            ],
          },
        ],
      }),
    ).toEqual(['受け取り方法 郵送', '送料 300円 → 400円', '送料無料 3,000円以上 → 4,000円以上']);
  });

  it('送料無料になる豆代の null は「条件なし」、0 は「0円以上」', () => {
    expect(
      textOf({
        deliveries: [
          {
            ...changed,
            id: 'd1',
            name: '郵送',
            prices: [{ kind: 'freeShippingFrom', before: null, after: 0 }],
          },
        ],
      }),
    ).toContain('送料無料 条件なし → 0円以上');
  });

  it('価格カテゴリは、価格と、名前を含む変えた欄を出す', () => {
    expect(
      textOf({
        categories: [
          {
            ...changed,
            id: 'c1',
            name: 'SPECIAL',
            renamedFrom: 'SP',
            prices: [{ kind: 'price100g', before: 600, after: 650 }],
            fields: ['説明'],
          },
        ],
      }),
    ).toEqual(['価格カテゴリ SPECIAL', '100g 600円 → 650円', '名前、説明を変更']);
  });

  it('豆は、状態の語、価格、変えた欄を行に分け、4つ以上の欄は「ほか」にまとめる', () => {
    expect(textOf({ products: [{ id: 'p', name: 'ケニア', state: 'shown' }] })).toEqual([
      'ケニア',
      '表示する',
    ]);
    const deleted = changeText(row({ products: [{ id: 'p', name: 'ケニア', state: 'deleted' }] }));
    expect(deleted.lines).toEqual([{ text: '削除する', danger: true }]);
    const product = (fields: string[]) =>
      textOf({
        products: [
          {
            id: 'p',
            name: 'ケニア',
            state: 'changed',
            soldOut: true,
            isNew: false,
            price: { before: 600, after: 650 },
            fields,
          },
        ],
      });
    expect(product(['名前', 'タグ', '説明文'])).toEqual([
      'ケニア',
      '売り切れにする、NEW を外す',
      '100g 600円 → 650円',
      '名前、タグ、説明文を変更',
    ]);
    expect(product(['名前', 'タグ', '説明文', '焙煎度', 'アイコン']).at(-1)).toBe(
      '名前、タグ、説明文ほか2件を変更',
    );
  });

  // 論点6。対象名だけを「1種類の〜」にする
  it('注文数量の最小と上限は「1種類の最小」「1種類の上限」と出す', () => {
    expect(textOf({ amounts: ['1種類の最小g', '1種類の上限g'] })).toEqual([
      '注文数量',
      '1種類の最小、1種類の上限を変更',
    ]);
  });

  it('候補、アイコン、並び順、案内、表示設定、そのほか', () => {
    expect(
      textOf({
        options: [
          { itemId: 'i', item: 'タグ', added: ['ナッツ'], removed: ['チョコ'], reordered: true },
        ],
      }),
    ).toEqual(['タグの候補', 'ナッツを追加', 'チョコを削除', '並びを変更']);
    expect(textOf({ iconImages: ['追加_ゲイシャ'] })).toEqual([
      'アイコン 追加_ゲイシャ',
      '画像を変更',
    ]);
    expect(textOf({ orderChanged: ['カテゴリ'] })).toEqual([
      '価格カテゴリの並び順',
      '並び順を変更',
    ]);
    expect(textOf({ guideChanged: true })).toEqual(['注文前の案内', '文を変更']);
    expect(textOf({ display: ['区分け', '文言'] })).toEqual(['表示設定', '区分け、文言を変更']);
    expect(textOf({ otherChanged: true })).toEqual(['そのほかの変更']);
  });

  it('候補の有効、無効、名前、並びの変更を、候補ごとに1行で出す', () => {
    expect(
      textOf({
        orderChoices: [
          {
            name: '挽き方',
            values: [
              { id: '1', value: '粉', state: 'enabled' },
              { id: '2', value: '細挽き', state: 'disabled' },
              {
                id: '3',
                value: '中挽き',
                state: 'changed',
                renamedFrom: { name: '挽き方', value: '中' },
                fee: null,
              },
            ],
            reordered: true,
          },
        ],
      }),
    ).toEqual([
      '注文時の選択肢 挽き方',
      '粉 を有効にする',
      '細挽き を無効にする',
      '中挽き の名前を変更',
      '候補の並びを変更',
    ]);
  });
});

describe('誤りの行', () => {
  it('移り先の画面に、行の ID と、入力欄を探す欄（column、itemId、setting）を渡す', () => {
    expect(
      errorRow({
        tab: '豆',
        places: [{ row: 5, rowId: 'p1' }],
        column: '項目の値',
        itemId: 'i1',
        message: '豆 5行目『ケニア』焙煎度が空です',
        target: 'ケニア',
        content: '焙煎度が空です',
      }),
    ).toEqual({
      section: '商品管理',
      destination: { screen: '豆の追加・編集' },
      target: { rowId: 'p1', name: 'ケニア', column: '項目の値', itemId: 'i1' },
      title: 'ケニア',
      lines: [{ text: '焙煎度が空です', danger: true }],
    });
    expect(
      errorRow({
        tab: '設定',
        places: [{ row: 8, rowId: null }],
        column: '1種類の最小g',
        setting: 'minGrams',
        message: '',
        target: '1種類の最小',
        content: '値が空です',
      }).target,
    ).toEqual({ name: '1種類の最小', column: '1種類の最小g', setting: 'minGrams' });
  });
});

describe('行から移るときの対象', () => {
  it('豆と受け取り方法は行の ID、注文時の選択肢は名前、並び順の行は対象なし', () => {
    expect(editTarget(row({ products: [{ id: 'p1', name: 'ケニア', state: 'shown' }] }))).toEqual({
      rowId: 'p1',
      name: 'ケニア',
    });
    expect(editTarget(row({ deliveries: [{ id: 'd1', name: '郵送', state: 'enabled' }] }))).toEqual(
      { rowId: 'd1', name: '郵送' },
    );
    expect(
      editTarget(row({ orderChoices: [{ name: '挽き方', values: [], reordered: true }] })),
    ).toEqual({ name: '挽き方' });
    expect(editTarget(row({ orderChanged: ['受け取り方法'] }))).toBeNull();
  });
});
