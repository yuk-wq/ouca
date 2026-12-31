// #259
// 公開の前の変更点（PublishChanges。docs/to-be/spec/admin-api.md §5.5「変更点の形」）の計算の、純粋関数のテスト。店舗設定、カテゴリ、受け取り方法。ほかは publish-changes-products.test.ts。
import { describe, expect, it } from 'vitest';
import {
  rowOf,
  CATEGORY,
  DELIVERY,
  addRow,
  patch,
  removeRow,
  setSetting,
  withAddedIcons,
} from '../../../test/helpers/menu-fixtures';
import {
  STORE,
  META,
  type Edit,
  none,
  sheetsOf,
  changesOf,
  NO_CHANGES,
  only,
} from '../../../test/helpers/publish-changes';
import { buildCatalog } from '../../shared/menu/catalog';
import { publishChanges } from './publish-changes';

describe('変更点の計算（publishChanges。店舗設定）', () => {
  it('何も変えていなければ、すべての欄が空で、件数は 0', () => {
    expect(changesOf(none)).toEqual(NO_CHANGES);
  });

  it('公開中のメニューがなければ、受付中（before は null）と、表示の豆すべてだけを返す', () => {
    const draft = sheetsOf((s) => patch(s.products, 5, { visible: false }));
    const built = buildCatalog(draft, META);
    const changes = publishChanges(null, built, new Set(draft.products.rows.map((r) => r.id)));
    expect(changes).toEqual({
      ...NO_CHANGES,
      firstPublish: true,
      count: 8,
      store: { ...STORE, accepting: { before: null, after: true } },
      products: built.catalog.products.map((p) => ({ id: p.id, name: p.name, state: 'shown' })),
    });
    expect(changes.products).toHaveLength(7);
  });

  it('受付中、受付停止の文言、お知らせ、通知先メールは、それぞれ1行で、公開後の値を返す', () => {
    const changes = changesOf((s) => {
      setSetting(s, '受付中', false);
      setSetting(s, '受付停止の文言', '年末はお休みします');
      setSetting(s, 'お知らせ', '新しい豆が入りました');
      setSetting(s, '通知先メール', 'new-owner@example.com');
    });
    expect(changes).toEqual(
      only({
        count: 4,
        store: {
          ...STORE,
          accepting: { before: true, after: false },
          closedMessage: { after: '年末はお休みします' },
          notice: { after: '新しい豆が入りました' },
          notifyEmail: { after: 'new-owner@example.com' },
        },
      }),
    );
  });

  it('お知らせと通知先メールを空にしたときは、after が空の文字', () => {
    const changes = changesOf(
      (s) => {
        setSetting(s, 'お知らせ', '');
        setSetting(s, '通知先メール', '');
      },
      (s) => {
        setSetting(s, 'お知らせ', '前のお知らせ');
        setSetting(s, '通知先メール', 'owner@example.com');
      },
    );
    expect(changes.store).toMatchObject({ notice: { after: '' }, notifyEmail: { after: '' } });
    expect(changes.count).toBe(2);
  });

  it('そのほかの設定は、変わった設定名を設定タブの順に並べ、1行にまとめる。メニューに入らない集計の期間は出さない', () => {
    const changes = changesOf((s) => {
      setSetting(s, '合計の上限g', 500);
      setSetting(s, '案内文', '案内文を変えた');
      setSetting(s, 'お気に入りを使う', false);
      setSetting(s, '1杯あたりg', 12);
      setSetting(s, '集計の期間', '直近4週');
    });
    expect(changes).toEqual(
      only({
        count: 1,
        store: { ...STORE, settings: ['案内文', '合計の上限g', '1杯あたりg', 'お気に入りを使う'] },
      }),
    );
  });

  it.each<[string, Edit, string[]]>([
    ['項目の段階の両端の名前', (s) => patch(s.items, 2, { endLow: '浅い' }), ['項目']],
    ['項目のカードに出す', (s) => patch(s.items, 4, { onCard: true }), ['項目']],
    [
      '項目の並び',
      (s) => {
        s.items.rows.reverse();
      },
      ['項目'],
    ],
    ['区分けの範囲', (s) => patch(s.bands, 3, { to: 3 }), ['区分け']],
    ['絞り込みの名前', (s) => patch(s.filters, 2, { label: '風味' }), ['絞り込み']],
    ['絞り込みを使わない', (s) => patch(s.filters, 4, { enabled: false }), ['絞り込み']],
    ['並べ替えの向き', (s) => patch(s.sorts, 4, { direction: '大きい順' }), ['並べ替え']],
    ['文言', (s) => patch(s.texts, 2, { text: '今週の豆' }), ['文言']],
    [
      '5つの部分のすべて',
      (s) => {
        patch(s.texts, 2, { text: '今週の豆' });
        patch(s.sorts, 4, { direction: '大きい順' });
        patch(s.filters, 2, { label: '風味' });
        patch(s.bands, 3, { to: 3 });
        patch(s.items, 2, { endLow: '浅い' });
      },
      ['項目', '区分け', '絞り込み', '並べ替え', '文言'],
    ],
  ])(
    '表示設定（%s）は、変わった部分の名前を決まった順に並べ、1行にまとめる',
    (_n, edit, display) => {
      expect(changesOf(edit)).toEqual(only({ count: 1, store: { ...STORE, display } as never }));
    },
  );

  it('項目の名前を変えたとき、豆の値と、書き換えた区分け、絞り込み、並べ替えの対象を、変更に数えない', () => {
    const changes = changesOf((s) => {
      patch(s.items, 2, { name: '煎り' });
      for (const row of [3, 4]) patch(s.bands, row, { item: '煎り' });
      patch(s.filters, 4, { target: '煎り' });
      patch(s.sorts, 3, { target: '煎り' });
    });
    expect(changes).toEqual(only({ count: 1, store: { ...STORE, display: ['項目'] } }));
  });

  it('グループの名前を変えたとき、書き換えた絞り込みの対象を、変更に数えない。対象を別のものに変えたときは数える', () => {
    const base: Edit = (s) => patch(s.filters, 2, { target: '味のバランス' });
    const renamed = changesOf((s) => {
      patch(s.items, 3, { group: '味' });
      patch(s.filters, 2, { target: '味' });
    }, base);
    expect(renamed.store.display).toEqual(['項目']);
    expect(
      changesOf((s) => patch(s.filters, 2, { target: 'カテゴリ' }), base).store.display,
    ).toEqual(['絞り込み']);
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
