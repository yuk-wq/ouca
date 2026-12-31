// #259
// 公開の前の変更点（PublishChanges。docs/to-be/spec/admin-api.md §5.5「変更点の形」）の計算の、純粋関数のテスト。設定、項目、表示設定、カテゴリ、受け取り方法。ほかは publish-changes-products.test.ts。
import { describe, expect, it } from 'vitest';
import {
  rowOf,
  CATEGORY,
  DELIVERY,
  ITEM,
  addRow,
  patch,
  removeRow,
  setSetting,
  withAddedIcons,
} from '../../../test/helpers/menu-fixtures';
import {
  META,
  type Edit,
  none,
  sheetsOf,
  changesOf,
  NO_CHANGES,
  only,
} from '../../../test/helpers/publish-changes';
import type { DisplayPart } from '../../shared/admin-api';
import { buildCatalog } from '../../shared/menu/catalog';
import { publishChanges } from './publish-changes';

describe('変更点の計算（publishChanges。設定と表示設定）', () => {
  it('何も変えていなければ、すべての欄が空で、件数は 0', () => {
    expect(changesOf(none)).toEqual(NO_CHANGES);
  });

  it('公開中のメニューがなければ、startsAccepting と、表示の豆すべてだけを返す', () => {
    const draft = sheetsOf((s) => patch(s.products, 5, { visible: false }));
    const built = buildCatalog(draft, META);
    const changes = publishChanges(null, built, new Set(draft.products.rows.map((r) => r.id)));
    expect(changes).toEqual({
      ...NO_CHANGES,
      firstPublish: true,
      startsAccepting: true,
      count: 7,
      products: built.products.map((p) => ({ id: p.id, name: p.name, state: 'shown' })),
    });
    expect(changes.products).toHaveLength(7);
  });

  it('受付中、受付停止の文言、お知らせは、公開で変わらないので、変更に数えない', () => {
    const changes = changesOf((s) => {
      setSetting(s, '受付中', false);
      setSetting(s, '受付停止の文言', '年末はお休みします');
      setSetting(s, 'お知らせ', '新しい豆が入りました');
    });
    expect(changes).toEqual(only({}));
  });

  it('そのほかの設定は、注文できる量（設定タブの順の設定名）、案内文、表示設定のお気に入りに分ける。メニューに入らない集計の期間は出さない', () => {
    const changes = changesOf((s) => {
      setSetting(s, '合計の上限g', 500);
      setSetting(s, '案内文', '案内文を変えた');
      setSetting(s, 'お気に入りを使う', false);
      setSetting(s, '1杯あたりg', 12);
      setSetting(s, '集計の期間', '直近4週');
    });
    expect(changes).toEqual(
      only({
        count: 3,
        amounts: ['合計の上限g', '1杯あたりg'],
        guideChanged: true,
        display: ['お気に入り'],
      }),
    );
  });

  it.each<[string, Edit, DisplayPart[]]>([
    ['項目のカードに出す', (s) => patch(s.items, 4, { onCard: true }), ['項目の出し方']],
    ['項目の詳細に出す', (s) => patch(s.items, 4, { onDetail: false }), ['項目の出し方']],
    ['項目の表示のしかた', (s) => patch(s.items, 2, { display: 'バー' }), ['項目の出し方']],
    ['項目のグループ', (s) => patch(s.items, 2, { group: '味のバランス' }), ['項目の出し方']],
    [
      '項目の並び',
      (s) => {
        s.items.rows.reverse();
      },
      ['項目の出し方'],
    ],
    ['区分けの範囲', (s) => patch(s.bands, 3, { to: 3 }), ['区分け']],
    ['絞り込みの名前', (s) => patch(s.filters, 2, { label: '風味' }), ['絞り込み']],
    ['絞り込みを使わない', (s) => patch(s.filters, 4, { enabled: false }), ['絞り込み']],
    ['並べ替えの向き', (s) => patch(s.sorts, 4, { direction: '大きい順' }), ['並べ替え']],
    ['文言', (s) => patch(s.texts, 2, { text: '今週の豆' }), ['文言']],
    [
      '6つの部分のすべて',
      (s) => {
        setSetting(s, 'お気に入りを使う', false);
        patch(s.texts, 2, { text: '今週の豆' });
        patch(s.sorts, 4, { direction: '大きい順' });
        patch(s.filters, 2, { label: '風味' });
        patch(s.bands, 3, { to: 3 });
        patch(s.items, 4, { onCard: true });
      },
      ['項目の出し方', '区分け', '絞り込み', '並べ替え', '文言', 'お気に入り'],
    ],
  ])(
    '表示設定（%s）は、変わった部分の名前を決まった順に並べ、1行にまとめる',
    (_n, edit, display) => {
      expect(changesOf(edit)).toEqual(only({ count: 1, display }));
    },
  );

  it.each<[string, Edit, string[]]>([
    ['両端の名前', (s) => patch(s.items, 2, { endLow: '浅い' }), ['小さい側の名前']],
    ['段階の数', (s) => patch(s.items, 2, { levels: 8 }), ['段階の数']],
    [
      '段階の数と両端の名前',
      (s) => patch(s.items, 2, { levels: 8, endLow: '浅い', endHigh: '深い' }),
      ['段階の数', '小さい側の名前', '大きい側の名前'],
    ],
  ])('項目の定義（%s）は、項目ごとの1件で、変えた欄を返す', (_n, edit, fields) => {
    expect(changesOf(edit)).toEqual(
      only({
        count: 1,
        items: [{ id: ITEM.roast, name: '焙煎度', state: 'changed', renamedFrom: null, fields }],
      }),
    );
  });

  it('項目の種類を変えたときは、項目の1件の変えた欄に「種類」が出る', () => {
    const changes = changesOf((s) =>
      patch(s.items, 6, { kind: '選択式（単一選択）', display: 'チップ' }),
    );
    expect(changes.items).toEqual([
      {
        id: ITEM.organic,
        name: 'オーガニック',
        state: 'changed',
        renamedFrom: null,
        fields: ['種類'],
      },
    ]);
  });

  it('項目の追加と削除を、下書きの順、その後に削除した項目の順で返す。項目の出し方には入れない', () => {
    const changes = changesOf((s) => {
      removeRow(s.items, 6);
      addRow(s.items, 7, {
        ...rowOf(s.items, 5),
        id: 'i7n8e9w1a',
        name: '精製',
        kind: '有無',
        display: '',
      });
    });
    expect(changes).toEqual(
      only({
        count: 2,
        items: [
          { id: 'i7n8e9w1a', name: '精製', state: 'added' },
          { id: ITEM.organic, name: 'オーガニック', state: 'deleted' },
        ],
      }),
    );
  });

  it('項目の名前を変えたときは、項目の1件だけ。豆の値と、書き換えた区分け、絞り込み、並べ替えの対象を、変更に数えない', () => {
    const changes = changesOf((s) => {
      patch(s.items, 2, { name: '煎り' });
      for (const row of [3, 4]) patch(s.bands, row, { item: '煎り' });
      patch(s.filters, 4, { target: '煎り' });
      patch(s.sorts, 3, { target: '煎り' });
    });
    expect(changes).toEqual(
      only({
        count: 1,
        items: [
          { id: ITEM.roast, name: '煎り', state: 'changed', renamedFrom: '焙煎度', fields: [] },
        ],
      }),
    );
  });

  it('グループの名前を変えたときは、項目の出し方だけ。書き換えた絞り込みの対象を、変更に数えない。対象を別のものに変えたときは数える', () => {
    const base: Edit = (s) => patch(s.filters, 2, { target: '味のバランス' });
    const renamed = changesOf((s) => {
      patch(s.items, 3, { group: '味' });
      patch(s.filters, 2, { target: '味' });
    }, base);
    expect(renamed).toEqual(only({ count: 1, display: ['項目の出し方'] }));
    expect(changesOf((s) => patch(s.filters, 2, { target: 'カテゴリ' }), base).display).toEqual([
      '絞り込み',
    ]);
  });
});

describe('変更点の計算（publishChanges。カテゴリと受け取り方法）', () => {
  it('カテゴリの名前を変えても、価格の変更を同じ1件に出す。豆の欄と価格には出さない', () => {
    const changes = changesOf((s) => {
      patch(s.categories, 2, { name: 'BASIC', price100g: 550 });
      s.products.rows.forEach((r) => (r.category = 'BASIC'));
    });
    expect(changes).toEqual(
      only({
        count: 1,
        categories: [
          {
            id: CATEGORY.standard,
            name: 'BASIC',
            state: 'changed',
            renamedFrom: 'STANDARD',
            prices: [{ kind: 'price100g', before: 500, after: 550 }],
            fields: [],
          },
        ],
      }),
    );
  });

  it('カテゴリの追加、削除、価格のほかの欄の変更を、下書きの順、その後に削除したカテゴリの順で返す', () => {
    const changes = changesOf((s) => {
      withAddedIcons(s);
      removeRow(s.categories, 3);
      patch(s.categories, 4, { decaf: true, icon: '追加_季節', description: '限定の豆' });
      addRow(s.categories, 6, {
        ...rowOf(s.categories, 2),
        id: 'c5n6e7w8a',
        name: 'NEWCOMER',
      });
    });
    expect(changes.categories).toEqual([
      {
        id: CATEGORY.limited,
        name: 'LIMITED',
        state: 'changed',
        renamedFrom: null,
        prices: [],
        fields: ['説明', 'デカフェ', 'アイコン'],
      },
      { id: 'c5n6e7w8a', name: 'NEWCOMER', state: 'added' },
      { id: CATEGORY.special, name: 'SPECIAL', state: 'deleted' },
    ]);
    expect(changes.count).toBe(3);
  });

  it('カテゴリの並びだけを変えたときは、並び順の1行', () => {
    const changes = changesOf((s) => {
      s.categories.rows.reverse();
    });
    expect(changes).toEqual(only({ count: 1, orderChanged: ['カテゴリ'] }));
  });

  it('カテゴリを足しただけ、消しただけでは、並び順の変更にしない', () => {
    expect(changesOf((s) => removeRow(s.categories, 3)).orderChanged).toEqual([]);
  });

  it('受け取り方法の送料、送料無料になる豆代、説明、名前の変更と、使う、使わないを返す', () => {
    const base: Edit = (s) => {
      patch(s.deliveries, 3, { freeShippingFrom: 3000 });
      addRow(s.deliveries, 4, {
        ...rowOf(s.deliveries, 2),
        id: 'd3t4a5k6u',
        name: '宅配',
        enabled: false,
      });
    };
    const changes = changesOf((s) => {
      patch(s.deliveries, 2, { enabled: false });
      patch(s.deliveries, 3, {
        name: '配送',
        fee: 400,
        freeShippingFrom: 4000,
        description: '住所',
      });
      patch(s.deliveries, 4, { enabled: true });
    }, base);
    expect(changes.deliveries).toEqual([
      {
        id: DELIVERY.post,
        name: '配送',
        state: 'changed',
        renamedFrom: '郵送',
        prices: [
          { kind: 'fee', before: 300, after: 400 },
          { kind: 'freeShippingFrom', before: 3000, after: 4000 },
        ],
        fields: ['説明'],
      },
      { id: 'd3t4a5k6u', name: '宅配', state: 'enabled' },
      { id: DELIVERY.hand, name: '手渡し', state: 'disabled' },
    ]);
    expect(changes.count).toBe(3);
  });

  it.each([
    [null, 3000],
    [3000, null],
    [null, 0],
  ])(
    '送料無料になる豆代の %s から %s への変更を、条件なし（null）と 0 を分けて返す',
    (before, after) => {
      const changes = changesOf(
        (s) => patch(s.deliveries, 3, { freeShippingFrom: after }),
        (s) => patch(s.deliveries, 3, { freeShippingFrom: before }),
      );
      expect(changes.deliveries).toMatchObject([
        { prices: [{ kind: 'freeShippingFrom', before, after }] },
      ]);
    },
  );
});
