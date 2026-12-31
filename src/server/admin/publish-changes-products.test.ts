// #259
// 公開の前の変更点（PublishChanges。docs/to-be/spec/admin-api.md §5.5「変更点の形」）の計算の、純粋関数のテスト。注文時の選択肢、候補、アイコン、並び、豆、ほかの欄に出ない変更。
import { describe, expect, it } from 'vitest';
import {
  rowOf,
  ITEM,
  ORDER_CHOICE,
  PNG,
  addRow,
  orderChoiceRow,
  patch,
  pngOf,
  removeRow,
  setValues,
  withAddedIcons,
  withGrind,
  withValues,
} from '../../../test/helpers/menu-fixtures';
import { beanId } from '../../../test/helpers/publish-book';
import {
  changedBean,
  META,
  type Edit,
  sheetsOf,
  changesOf,
  NO_CHANGES,
  only,
} from '../../../test/helpers/publish-changes';
import { buildCatalog } from '../../shared/menu/catalog';
import type { Catalog } from '../../shared/types';
import { isReceptionField } from '../../shared/reception';
import { publishChanges } from './publish-changes';

describe('変更点の計算（publishChanges。注文時の選択肢、候補、アイコン、並び）', () => {
  it('候補の料金の変更、使う、使わない、名前の変更を、選択肢の名前ごとの1件にまとめる', () => {
    const changes = changesOf((s) => {
      patch(s.orderChoices, 2, { enabled: false });
      patch(s.orderChoices, 3, { value: '中挽き（標準）', fee: 80 });
      patch(s.orderChoices, 4, { enabled: true });
    }, withGrind);
    expect(changes).toEqual(
      only({
        count: 1,
        orderChoices: [
          {
            name: '挽き方',
            values: [
              {
                id: ORDER_CHOICE.medium,
                value: '中挽き（標準）',
                state: 'changed',
                renamedFrom: { name: '挽き方', value: '中挽き' },
                fee: { before: 50, after: 80 },
              },
              { id: ORDER_CHOICE.fine, value: '細挽き', state: 'enabled' },
              { id: ORDER_CHOICE.plain, value: '豆のまま', state: 'disabled' },
            ],
            reordered: false,
          },
        ],
      }),
    );
  });

  it('料金の空から 0 への変更は、変更点に入れない', () => {
    expect(changesOf((s) => patch(s.orderChoices, 2, { fee: 0 }), withGrind)).toEqual(NO_CHANGES);
  });

  it('候補の並びの変更は reordered。選択肢の名前の並びの変更は orderChanged', () => {
    const bag: Edit = (s) => {
      withGrind(s);
      addRow(s.orderChoices, 5, orderChoiceRow('o6b7a8g9a', '袋', '袋なし', null));
    };
    expect(
      changesOf((s) => {
        const [a, b, ...rest] = s.orderChoices.rows;
        s.orderChoices.rows = [b!, a!, ...rest];
      }, bag),
    ).toEqual(only({ count: 1, orderChoices: [{ name: '挽き方', values: [], reordered: true }] }));
    expect(
      changesOf((s) => {
        const [a, b, c, d] = s.orderChoices.rows;
        s.orderChoices.rows = [d!, a!, b!, c!];
      }, bag),
    ).toEqual(only({ count: 1, orderChanged: ['注文時の選択肢'] }));
  });

  it('選択肢の名前を変えると、同じ1件の中に候補ごとの名前の変更が入る。候補をすべて使わなくすると、公開中の名前で返す', () => {
    const renamed = changesOf((s) => {
      for (const row of [2, 3, 4]) patch(s.orderChoices, row, { name: '挽き目' });
    }, withGrind);
    expect(renamed.orderChoices).toEqual([
      {
        name: '挽き目',
        values: [
          [ORDER_CHOICE.plain, '豆のまま'],
          [ORDER_CHOICE.medium, '中挽き'],
        ].map(([id, value]) => ({
          id,
          value,
          state: 'changed',
          renamedFrom: { name: '挽き方', value },
          fee: null,
        })),
        reordered: false,
      },
    ]);
    expect(renamed.count).toBe(1);
    const both = changesOf((s) => {
      for (const row of [2, 3, 4]) patch(s.orderChoices, row, { name: '挽き目' });
      patch(s.orderChoices, 3, { enabled: false });
    }, withGrind);
    expect(both.orderChoices).toMatchObject([
      {
        name: '挽き目',
        values: [
          { value: '豆のまま', state: 'changed' },
          { value: '中挽き', state: 'disabled' },
        ],
      },
    ]);
    expect(both.orderChanged).toEqual([]);
    // 先頭の候補を使わなくしても、残った候補の名前の1件にまとまる
    const first = changesOf((s) => {
      for (const row of [2, 3, 4]) patch(s.orderChoices, row, { name: '挽き目' });
      patch(s.orderChoices, 2, { enabled: false });
    }, withGrind);
    expect(first.orderChoices).toMatchObject([
      {
        name: '挽き目',
        values: [
          { value: '中挽き', state: 'changed' },
          { value: '豆のまま', state: 'disabled' },
        ],
      },
    ]);
    const removed = changesOf((s) => {
      for (const row of [2, 3]) patch(s.orderChoices, row, { enabled: false });
    }, withGrind);
    expect(removed.orderChoices).toMatchObject([
      { name: '挽き方', values: [{ state: 'disabled' }, { state: 'disabled' }], reordered: false },
    ]);
  });

  it('一部の候補だけを別の選択肢の名前に移したときは、使わなくした候補を、下書きに残る元の名前の1件に入れる', () => {
    const changes = changesOf(
      (s) => {
        patch(s.orderChoices, 2, { name: '袋' });
        patch(s.orderChoices, 4, { enabled: false });
      },
      (s) => patch(withGrind(s).orderChoices, 4, { enabled: true }),
    );
    expect(changes.orderChoices).toMatchObject([
      { name: '袋', values: [{ value: '豆のまま', state: 'changed' }] },
      { name: '挽き方', values: [{ value: '細挽き', state: 'disabled' }] },
    ]);
    expect(changes.count).toBe(2);
  });

  it('選択式の項目の候補の追加、削除、並びの変更を、項目ごとの1件で返す', () => {
    const add = changesOf((s) => {
      s.options[0]!.options = [
        { value: 'ナッツ', row: 3 },
        { value: 'キャラメル', row: 4 },
      ];
    });
    expect(add).toEqual(
      only({
        count: 1,
        options: [
          {
            itemId: ITEM.tag,
            item: 'タグ',
            added: ['キャラメル'],
            removed: ['ベリー'],
            reordered: false,
          },
        ],
      }),
    );
    const reorder = changesOf((s) => {
      s.options[0]!.options = [
        { value: 'ベリー', row: 3 },
        { value: 'ナッツ', row: 4 },
      ];
    });
    expect(reorder.options).toEqual([
      { itemId: ITEM.tag, item: 'タグ', added: [], removed: [], reordered: true },
    ]);
  });

  it('選択式の項目を足すと、項目の追加と、すべての候補の追加の2行になり、豆の変更には入らない', () => {
    const changes = changesOf((s) => {
      addRow(s.items, 7, { ...rowOf(s.items, 5), id: 'i7n8e9w1a', name: '精製' });
      s.options.push({
        item: '精製',
        columnNumber: 3,
        options: [
          { value: 'ウォッシュド', row: 3 },
          { value: 'ナチュラル', row: 4 },
        ],
        revision: 0,
        revisionNotNumber: false,
      });
    });
    expect(changes).toEqual(
      only({
        count: 2,
        items: [{ id: 'i7n8e9w1a', name: '精製', state: 'added' }],
        options: [
          {
            itemId: 'i7n8e9w1a',
            item: '精製',
            added: ['ウォッシュド', 'ナチュラル'],
            removed: [],
            reordered: false,
          },
        ],
      }),
    );
  });

  it('使っている足したアイコンの画像を変えたときは、アイコンの名前を返す', () => {
    const base: Edit = (s) => {
      withAddedIcons(s);
      patch(s.products, 5, { icon: '追加_ゲイシャ' });
    };
    const changes = changesOf(
      (s) => patch(s.addedIcons, 2, { image: pngOf(PNG.length + 4) }),
      base,
    );
    expect(changes).toEqual(only({ count: 1, iconImages: ['追加_ゲイシャ'] }));
  });

  it('豆のおすすめ順を変えたときは、並び順の1行。非表示にする豆を除いた並びで比べる', () => {
    expect(
      changesOf((s) => {
        s.products.rows.reverse();
      }),
    ).toEqual(only({ count: 1, orderChanged: ['豆'] }));
    expect(changesOf((s) => patch(s.products, 2, { visible: false })).orderChanged).toEqual([]);
  });
});

describe('変更点の計算（publishChanges。豆）', () => {
  it('売り切れ、NEW、変えた欄を、1つの豆の1件にまとめる。変えた欄は豆フォームの並び', () => {
    const base: Edit = (s) => patch(s.products, 5, { isNew: true });
    const changes = changesOf((s) => {
      withAddedIcons(s);
      patch(s.products, 5, {
        soldOut: true,
        isNew: false,
        name: 'ケニア AA',
        category: 'SPECIAL',
        icon: '追加_ゲイシャ',
        description: '説明を変えた',
      });
      setValues(s, 5, withValues({ [ITEM.roast]: 5, [ITEM.tag]: ['ナッツ'] }));
    }, base);
    expect(changes).toEqual(
      only({
        count: 1,
        products: [
          {
            id: beanId(4),
            name: 'ケニア AA',
            state: 'changed',
            soldOut: true,
            isNew: false,
            price: { before: 500, after: 600 },
            fields: ['名前', '価格カテゴリ', '説明文', '焙煎度', 'タグ', 'アイコン'],
          },
        ],
      } as never),
    );
  });

  it('キーのない値と、種類ごとの空の値は、同じとみなす', () => {
    const changes = changesOf((s) =>
      setValues(s, 5, withValues({ [ITEM.tag]: [], [ITEM.origin]: null, [ITEM.organic]: false })),
    );
    expect(changes).toEqual(NO_CHANGES);
  });

  it('豆の価格の変更を返す。カテゴリの価格を使う豆は、カテゴリの1件だけにする', () => {
    const changes = changesOf(
      (s) => {
        patch(s.categories, 2, { price100g: 550 });
        patch(s.products, 5, { price100g: 800 });
      },
      (s) => patch(s.products, 3, { price100g: 700 }),
    );
    expect(changes.categories).toHaveLength(1);
    expect(changes.products).toEqual([{ ...changedBean, price: { before: 500, after: 800 } }]);
    expect(changes.count).toBe(2);
  });

  it('カテゴリを変えて価格が変わった豆は、前後の価格がカテゴリの価格の変更と同じでも、価格を返す', () => {
    const changes = changesOf(
      (s) => {
        patch(s.categories, 3, { price100g: 600 });
        patch(s.products, 5, { category: 'SPECIAL' });
      },
      (s) => patch(s.categories, 3, { price100g: 500 }),
    );
    expect(changes.products).toEqual([
      { ...changedBean, price: { before: 500, after: 600 }, fields: ['価格カテゴリ'] },
    ]);
  });

  it('表示する豆と変わる豆を下書きの順に、その後に非表示にする豆、削除する豆を公開中の順に並べる', () => {
    const changes = changesOf(
      (s) => {
        patch(s.products, 2, { visible: true });
        patch(s.products, 5, { soldOut: true });
        removeRow(s.products, 4);
        patch(s.products, 6, { visible: false });
        patch(s.products, 9, { visible: false });
      },
      (s) => patch(s.products, 2, { visible: false }),
    );
    expect(changes.products.map((p) => [p.id, p.state])).toEqual([
      [beanId(1), 'shown'],
      [beanId(4), 'changed'],
      [beanId(5), 'hidden'],
      [beanId(8), 'hidden'],
      [beanId(3), 'deleted'],
    ]);
    expect(changes.products[4]).toEqual({ id: beanId(3), name: 'コロンビア', state: 'deleted' });
    expect(changes.count).toBe(5);
  });
});

describe('変更点の計算（publishChanges。ほかの欄に出ない変更）', () => {
  const built = buildCatalog(sheetsOf(), META);
  const ids = new Set(built.products.map((p) => p.id));

  it('ハッシュの入力は違うのに、ほかの欄がすべて空のときだけ、otherChanged を true にして1件と数える', () => {
    const later = { ...built, addedLater: 1 } as unknown as Catalog;
    expect(publishChanges(built, later, ids)).toEqual(only({ count: 1, otherChanged: true }));
    const withGuide = { ...later, settings: { ...later.settings, guide: '新しい案内' } };
    expect(publishChanges(built, withGuide, ids)).toMatchObject({ count: 1, otherChanged: false });
  });

  // 設定を足したときに行を作り忘れると、ほかの変更と一緒に公開される回で、件数にも一覧にも出なくなる
  const { limits, ...settings } = built.settings;
  it.each([...Object.keys(settings), ...Object.keys(limits)].filter((k) => !isReceptionField(k)))(
    'メニューに入る設定 %s の変更は、受付の3項目を除いて、otherChanged でない1行になる',
    (key) => {
      const changed = (v: unknown) =>
        typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : `${String(v)}。`;
      const flat: Record<string, unknown> = { ...settings, ...limits };
      const next = { [key]: changed(flat[key]) };
      const after = {
        ...built,
        settings: {
          ...built.settings,
          ...(key in limits ? { limits: { ...limits, ...next } } : next),
        },
      } as Catalog;
      expect(publishChanges(built, after, ids)).toMatchObject({ count: 1, otherChanged: false });
    },
  );

  it('行の ID を持たない前の形の公開中のメニューとも、例外にせずに比べる', () => {
    const old = JSON.parse(JSON.stringify(built)) as typeof built;
    for (const row of [...old.categories, ...old.deliveries, ...old.items]) {
      delete (row as { id?: string }).id;
    }
    const changes = publishChanges(old, built, ids);
    expect(changes.firstPublish).toBe(false);
    expect(changes.count).toBeGreaterThan(0);
  });
});
