// #274
// 変更点から作る画面の行の並び（changeRows。src/shared/admin-destinations.ts）の、区分、順、移り先のテスト。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import {
  ITEM,
  addRow,
  patch,
  removeRow,
  rowOf,
  setSetting,
  withGrind,
} from '../../../test/helpers/menu-fixtures';
import { changesOf, only, type Edit } from '../../../test/helpers/publish-changes';
import { changeRows } from '../../shared/admin-destinations';
import type { PublishChanges } from '../../shared/admin-api';

const SETTINGS = '注文・アプリの設定';
const COMMON = '商品の共通設定';
/** [区分, 欄, 移り先の画面か部分] */
const summary = (changes: PublishChanges) =>
  changeRows(changes).map((r) => {
    const d = r.destination;
    return [r.section, r.field, d === null ? null : 'part' in d ? d.part : d.screen];
  });
const rowsOf = (edit: Edit, base?: Edit) => changeRows(changesOf(edit, base));

describe('シナリオ: 注文できる量の変更は、1つの行になる', () => {
  it('シナリオ: 注文できる量の変更は、1つの行になる（1種類の上限g と1杯あたりg を変えると、1行で、移り先は注文できる量）', () => {
    const changes = changesOf((s) => {
      setSetting(s, '1種類の上限g', 350);
      setSetting(s, '1杯あたりg', 12);
    });
    expect(changes.count).toBe(1);
    expect(changeRows(changes)).toEqual([
      {
        section: '注文管理',
        destination: { screen: SETTINGS, part: '注文できる量' },
        field: 'amounts',
        names: ['1種類の上限g', '1杯あたりg'],
      },
    ]);
  });
});

describe('シナリオ: 直す場所が違う設定の変更は、行が分かれる', () => {
  it('シナリオ: 直す場所が違う設定の変更は、行が分かれる（案内文と1種類の上限g を変えると、2行）', () => {
    const changes = changesOf((s) => {
      setSetting(s, '案内文', '案内文を変えた');
      setSetting(s, '1種類の上限g', 350);
    });
    expect(changes.count).toBe(2);
    expect(summary(changes)).toEqual([
      ['注文管理', 'amounts', '注文できる量'],
      ['注文管理', 'guideChanged', '案内文'],
    ]);
  });
});

describe('シナリオ: 表示設定とお気に入りの変更は、表示設定の1つの行になる', () => {
  it('シナリオ: 表示設定とお気に入りの変更は、表示設定の1つの行になる（並べ替えの定義と「お気に入りを使う」）', () => {
    const changes = changesOf((s) => {
      patch(s.sorts, 4, { direction: '大きい順' });
      setSetting(s, 'お気に入りを使う', false);
    });
    expect(changes.count).toBe(1);
    expect(changeRows(changes)).toEqual([
      {
        section: '注文管理',
        destination: { screen: SETTINGS, part: '表示設定' },
        field: 'display',
        parts: ['並べ替え', 'お気に入り'],
      },
    ]);
  });
});

describe('シナリオ: 受け取り方法と注文時の選択肢の変更は、注文管理の区分に出る', () => {
  it('シナリオ: 受け取り方法と注文時の選択肢の変更は、注文管理の区分に出る（料金を変えた2行）', () => {
    const changes = changesOf((s) => {
      patch(s.deliveries, 3, { fee: 400 });
      patch(s.orderChoices, 3, { fee: 80 });
    }, withGrind);
    expect(summary(changes)).toEqual([
      ['注文管理', 'deliveries', '受け取り方法'],
      ['注文管理', 'orderChoices', '注文時の選択肢'],
    ]);
  });
});

describe('シナリオ: 並び順の変更は、区分ごとに分かれる', () => {
  it('シナリオ: 並び順の変更は、区分ごとに分かれる（豆の並びと受け取り方法の並び。豆の並び順の行は押せない）', () => {
    const rows = rowsOf((s) => {
      s.products.rows.reverse();
      s.deliveries.rows.reverse();
    });
    expect(rows).toEqual([
      { section: '商品管理', destination: null, field: 'orderChanged', name: '豆' },
      {
        section: '注文管理',
        destination: { screen: SETTINGS, part: '受け取り方法' },
        field: 'orderChanged',
        name: '受け取り方法',
      },
    ]);
  });
});

describe('行の区分、順、移り先（changeRows）', () => {
  const named = { id: 'x', name: 'x', state: 'added' } as const;

  it('すべての欄に変更があるとき、商品管理、注文管理の順で、決まった欄の順に並ぶ', () => {
    const changes = only({
      categories: [named],
      items: [named],
      options: [{ itemId: 'i', item: 'タグ', added: ['a'], removed: [], reordered: false }],
      iconImages: ['追加_ゲイシャ'],
      orderChanged: ['豆', 'カテゴリ', '受け取り方法', '注文時の選択肢'],
      products: [{ id: 'x', name: 'x', state: 'shown' }],
      otherChanged: true,
      amounts: ['刻みg'],
      deliveries: [{ id: 'x', name: 'x', state: 'enabled' }],
      orderChoices: [{ name: '挽き方', values: [], reordered: true }],
      guideChanged: true,
      display: ['文言'],
    });
    expect(summary(changes)).toEqual([
      ['商品管理', 'categories', '価格カテゴリ'],
      ['商品管理', 'items', '項目'],
      ['商品管理', 'options', '項目の候補'],
      ['商品管理', 'iconImages', 'アイコン'],
      ['商品管理', 'orderChanged', null],
      ['商品管理', 'orderChanged', '価格カテゴリ'],
      ['商品管理', 'products', '豆の追加・編集'],
      ['商品管理', 'otherChanged', null],
      ['注文管理', 'amounts', '注文できる量'],
      ['注文管理', 'deliveries', '受け取り方法'],
      ['注文管理', 'orderChoices', '注文時の選択肢'],
      ['注文管理', 'orderChanged', '受け取り方法'],
      ['注文管理', 'orderChanged', '注文時の選択肢'],
      ['注文管理', 'guideChanged', '案内文'],
      ['注文管理', 'display', '表示設定'],
    ]);
    expect(changeRows(changes)[0]!.destination).toEqual({ screen: COMMON, part: '価格カテゴリ' });
    expect(changeRows(changes)[6]!.destination).toEqual({ screen: '豆の追加・編集' });
  });

  it('削除した豆、カテゴリ、項目の行は押せない。使わなくした受け取り方法は、行が残るので移り先がある', () => {
    const gone = { id: 'x', name: 'x', state: 'deleted' } as const;
    const changes = only({
      categories: [gone],
      items: [gone],
      products: [gone, { id: 'y', name: 'y', state: 'hidden' }],
      deliveries: [{ id: 'x', name: 'x', state: 'disabled' }],
    });
    expect(summary(changes)).toEqual([
      ['商品管理', 'categories', null],
      ['商品管理', 'items', null],
      ['商品管理', 'products', null],
      ['商品管理', 'products', '豆の追加・編集'],
      ['注文管理', 'deliveries', '受け取り方法'],
    ]);
  });

  it('項目の定義と出し方の両方を変えると、項目の行と表示設定の行の2行になる', () => {
    const changes = changesOf((s) => patch(s.items, 2, { endLow: '浅い', display: 'バー' }));
    expect(changes.count).toBe(2);
    expect(summary(changes)).toEqual([
      ['商品管理', 'items', '項目'],
      ['注文管理', 'display', '表示設定'],
    ]);
  });

  it('項目を足しただけ、消しただけでは、表示設定の行は出ない', () => {
    const added = changesOf((s) =>
      addRow(s.items, 7, { ...rowOf(s.items, 6), id: 'i7n8e9w1a', name: '精製' }),
    );
    expect(summary(added)).toEqual([['商品管理', 'items', '項目']]);
    const deleted = changesOf((s) => removeRow(s.items, 6));
    expect(summary(deleted)).toEqual([['商品管理', 'items', null]]);
    expect(deleted.items).toMatchObject([{ id: ITEM.organic, state: 'deleted' }]);
  });
});
