// #259
// 未公開の変更（変更点と件数）を返す操作 previewPublish、getHome、listProducts、getUnpublishedCount（docs/to-be/spec/admin-api.md §2、§5.2、§5.3、§5.5、§6.2）。
// モジュールの admin(ctx, request) を、テストダブルの GAS とスプレッドシートの上で動かす。ダミーデータだけを使う。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  CATEGORY,
  ITEM,
  headerRowOf,
  patch,
  setValues,
  withGrind,
} from '../../../test/helpers/menu-fixtures';
import {
  CLOCK,
  beanId,
  bookWith,
  cellOf,
  columnOfHeader,
  eightBeans,
} from '../../../test/helpers/publish-book';
import { ctxOf } from '../../../test/helpers/sheet-book';
import type { HomeData, ModuleOpMap, PublishChanges } from '../../shared/admin-api';
import type { MenuSheets } from '../../shared/menu/types';
import * as mod from '../module';
import { publishMenu } from '../publish/publish';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const V = '1.0.0';
const call = (op: string, args: unknown = {}) =>
  mod.admin(ctxOf(V), { op, systemVersion: V, args });
const dataOf = <T>(op: string): T => {
  const res = call(op);
  if (!res.ok) throw new Error(`拒否された: ${res.code} ${JSON.stringify(res)}`);
  return res.data as T;
};
const changesOf = (): PublishChanges =>
  dataOf<{ changes: PublishChanges }>('previewPublish').changes;

function published(edit: (s: MenuSheets) => void = () => {}): Gas {
  const sheets = eightBeans();
  edit(sheets);
  const gas = bookWith(sheets);
  publishMenu(ctxOf(V), CLOCK);
  gas.resetRecords();
  return gas;
}
const sheetOf = (tab: string) => SpreadsheetApp.getActive()!.getSheetByName(tab)!;
const edit = (gas: Gas, tab: string, row: number, header: string, value: unknown): void => {
  sheetOf(tab)
    .getRange(row, columnOfHeader(gas, tab, header))
    .setValue(value);
};

describe('シナリオ: 非表示の豆は、段階評価の値が空でも公開を止めない', () => {
  const NAME = 'シナリオ: 非表示の豆は、段階評価の値が空でも公開を止めない';

  it(`${NAME}（変更内容の確認は、誤りでなく変更点を返す。非表示の豆は変更点に入らない）`, () => {
    const gas = published((s) => patch(s.products, 5, { visible: false }));
    edit(gas, '豆', 5, '項目の値', '');
    expect(dataOf('previewPublish')).toMatchObject({
      draftHash: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      changes: { count: 0, products: [] },
      needsRepublish: false,
    });
    edit(gas, '豆', 6, '売り切れ', true);
    const { draftHash } = dataOf<{ draftHash: string }>('previewPublish');
    expect(changesOf()).toMatchObject({
      count: 1,
      products: [{ state: 'changed', soldOut: true }],
    });
    expect(call('publish', { draftHash })).toMatchObject({ ok: true, data: { productCount: 7 } });
  });
});

describe('シナリオ: 名前と価格を変えた価格カテゴリの変更点を、1件として返す', () => {
  const NAME = 'シナリオ: 名前と価格を変えた価格カテゴリの変更点を、1件として返す';

  it(`${NAME}（管理画面で名前と価格を変えて保存した後の変更点は、カテゴリの1件だけ）`, () => {
    published();
    const res = call('saveCategory', {
      id: CATEGORY.standard,
      revision: 0,
      fields: { name: 'BASIC', price100g: 550, decaf: false, icon: '', description: '' },
    });
    expect(res).toMatchObject({ ok: true, data: { rewrittenTabs: ['豆'] } });
    const changes = changesOf();
    expect(changes.categories).toEqual([
      {
        id: CATEGORY.standard,
        name: 'BASIC',
        state: 'changed',
        renamedFrom: 'STANDARD',
        prices: [{ kind: 'price100g', before: 500, after: 550 }],
        fields: [],
      },
    ]);
    expect(changes.products).toEqual([]);
    expect(changes.count).toBe(1);
  });
});

describe('シナリオ: 非表示にした豆と削除した豆を区別して返す', () => {
  const NAME = 'シナリオ: 非表示にした豆と削除した豆を区別して返す';

  it(`${NAME}（管理画面で非表示にした豆は hidden、削除した豆は deleted）`, () => {
    published();
    expect(
      call('setProductFlags', { id: beanId(5), revision: 0, flags: { visible: false } }),
    ).toMatchObject({ ok: true });
    expect(call('deleteProducts', { targets: [{ id: beanId(2), revision: 0 }] })).toMatchObject({
      ok: true,
    });
    const changes = changesOf();
    expect(changes.products).toEqual([
      { id: beanId(5), name: 'グアテマラ', state: 'hidden' },
      { id: beanId(2), name: 'ブラジル', state: 'deleted' },
    ]);
    expect(changes.count).toBe(2);
  });

  it(`${NAME}（公開中のメニューにない非表示の豆の追加、変更、削除は、変更点に入らず、draftHash も変わらない）`, () => {
    const gas = published((s) => {
      patch(s.products, 8, { visible: false });
      patch(s.products, 9, { visible: false });
    });
    const before = dataOf<{ draftHash: string }>('previewPublish').draftHash;
    edit(gas, '豆', 8, '説明', '直した');
    expect(call('deleteProducts', { targets: [{ id: beanId(8), revision: 0 }] })).toMatchObject({
      ok: true,
    });
    const fields = {
      visible: false,
      soldOut: false,
      isNew: false,
      category: 'STANDARD',
      name: '新しい豆',
      icon: '',
      description: '',
      price100g: null,
      values: {},
    };
    expect(call('saveProduct', { id: null, revision: null, fields })).toMatchObject({ ok: true });
    const after = dataOf<{ draftHash: string; changes: PublishChanges }>('previewPublish');
    expect(after.changes.count).toBe(0);
    expect(after.draftHash).toBe(before);
  });
});

type Unpublished = Pick<HomeData, 'hasUnpublishedChanges' | 'unpublishedCount'>;
const unpublishedOf = (op: 'getHome' | 'listProducts' | 'getUnpublishedCount'): Unpublished => {
  const d = dataOf<Unpublished>(op);
  return {
    hasUnpublishedChanges: d.hasUnpublishedChanges,
    unpublishedCount: d.unpublishedCount,
  };
};
const OPS = ['getHome', 'listProducts', 'getUnpublishedCount'] as const;

describe('シナリオ: ホーム、豆の一覧、変更内容の確認で、未公開の変更の件数が同じ', () => {
  const NAME = 'シナリオ: ホーム、豆の一覧、変更内容の確認で、未公開の変更の件数が同じ';

  it(`${NAME}（変更内容の確認の行が5つのとき、どれも5）`, () => {
    const gas = published(withGrind);
    edit(gas, '設定', 5, '値', '新しい案内');
    edit(gas, 'カテゴリ', 3, '100g価格', 650);
    edit(gas, '注文時の選択肢', 3, '料金', 80);
    edit(gas, '豆', 3, '売り切れ', true);
    edit(gas, '豆', 3, '説明', '直した');
    edit(gas, '豆', 5, '表示', false);
    expect(changesOf().count).toBe(5);
    for (const op of OPS) {
      expect(unpublishedOf(op), op).toEqual({ hasUnpublishedChanges: true, unpublishedCount: 5 });
    }
  });

  it(`${NAME}（変更がなければ、どれも 0 で、有無は false）`, () => {
    published();
    expect(changesOf().count).toBe(0);
    for (const op of OPS) {
      expect(unpublishedOf(op), op).toEqual({ hasUnpublishedChanges: false, unpublishedCount: 0 });
    }
  });

  it(`${NAME}（まだ公開していないときは、表示の豆の数の行）`, () => {
    bookWith(eightBeans());
    expect(changesOf().count).toBe(8);
    for (const op of OPS) expect(unpublishedOf(op).unpublishedCount, op).toBe(8);
  });

  it(`${NAME}（検証の誤りがあるときは、件数は null、有無は true。豆の一覧は返す）`, () => {
    const gas = published();
    edit(gas, '豆', 5, '項目の値', '');
    expect(call('previewPublish')).toMatchObject({ ok: false, code: 'INVALID' });
    for (const op of OPS) {
      expect(unpublishedOf(op), op).toEqual({
        hasUnpublishedChanges: true,
        unpublishedCount: null,
      });
    }
    expect(dataOf<ModuleOpMap['listProducts']['data']>('listProducts').products).toHaveLength(8);
  });

  it(`${NAME}（getUnpublishedCount は件数と有無だけを返す。空の ID があれば振り、ロックが取れなければ BUSY）`, () => {
    const gas = published();
    expect(dataOf('getUnpublishedCount')).toEqual({
      hasUnpublishedChanges: false,
      unpublishedCount: 0,
    });
    expect(gas.lockCalls).toEqual([]);
    expect(mod.adminOps).toContain('getUnpublishedCount');
    edit(gas, '豆', 9, 'ID', '');
    gas.config.lockAcquired = false;
    expect(call('getUnpublishedCount')).toMatchObject({ ok: false, code: 'BUSY' });
    gas.config.lockAcquired = true;
    // 公開中の豆 beanId(8) の行が消え、新しい ID の豆が1つ増えたのと同じ
    expect(unpublishedOf('getUnpublishedCount').unpublishedCount).toBe(2);
    expect(cellOf(gas, '豆', 9, columnOfHeader(gas, '豆', 'ID'))).toMatch(/^b[0-9a-z]{8}$/);
  });

  it(`${NAME}（公開を押し直す必要があるかを、変更内容の確認も返す）`, () => {
    const gas = published();
    gas.setProperty('OUCA_M_NEEDS_REPUBLISH', '2026-12-20T12:04:05+09:00');
    expect(dataOf('previewPublish')).toMatchObject({ needsRepublish: true, changes: { count: 0 } });
  });
});

// #274
describe('シナリオ: 行を分けた後も、3つの画面の件数が同じになる', () => {
  it('シナリオ: 行を分けた後も、3つの画面の件数が同じになる（注文できる量、案内文、受け取り方法の変更があると、ホーム、豆の一覧、変更内容の確認がどれも3）', () => {
    const gas = published();
    edit(gas, '設定', 5, '値', '新しい案内');
    edit(gas, '設定', 7, '値', 500);
    edit(gas, '受け取り方法', 3, '料金', 400);
    expect(changesOf()).toMatchObject({
      count: 3,
      guideChanged: true,
      amounts: ['合計の上限g'],
      deliveries: [{ state: 'changed' }],
    });
    for (const op of ['getHome', 'listProducts'] as const) {
      expect(unpublishedOf(op), op).toEqual({ hasUnpublishedChanges: true, unpublishedCount: 3 });
    }
  });
});

describe('公開の照合（メニューに入る行の ID）', () => {
  const previewHash = () => dataOf<{ draftHash: string }>('previewPublish').draftHash;

  it.each([
    ['表示の豆', '豆', 5],
    ['カテゴリ', 'カテゴリ', 3],
    ['有効な受け取り方法', '受け取り方法', 3],
    ['選択式の項目', '項目', 5],
    ['有効な候補', '注文時の選択肢', 3],
  ])('確認の後に%sの ID が空になると、公開せずに DRAFT_CHANGED', (_label, tab, row) => {
    const gas = published(withGrind);
    const draftHash = previewHash();
    edit(gas, tab, row, 'ID', '');
    expect(call('publish', { draftHash })).toMatchObject({ ok: false, code: 'DRAFT_CHANGED' });
  });

  it.each([
    ['非表示の豆', '豆', 6],
    ['無効な候補', '注文時の選択肢', 4],
    ['区分け', '区分け', 3],
    ['絞り込み', '絞り込み', 2],
    ['並べ替え', '並べ替え', 3],
  ])('確認の後に%sの ID が空になっても、公開し、ID を振る', (_label, tab, row) => {
    const gas = published((s) => {
      withGrind(s);
      patch(s.products, 6, { visible: false });
    });
    const draftHash = previewHash();
    edit(gas, tab, row, 'ID', '');
    expect(call('publish', { draftHash })).toMatchObject({ ok: true });
    expect(cellOf(gas, tab, row, columnOfHeader(gas, tab, 'ID'))).not.toBe('');
  });
});

describe('シナリオ: 旧い列が残ったシートでも、読み取りと検証が止まらない', () => {
  const NAME = 'シナリオ: 旧い列が残ったシートでも、読み取りと検証が止まらない';

  /** 豆タブとカテゴリタブの右端に、旧い列を足す。2行目の豆は、旧い「取扱終了」にチェックが入っている */
  function withOldColumns(gas: Gas): void {
    const beans = sheetOf('豆');
    const at = headerRowOf('products').length + 1;
    beans.getRange(1, at, 1, 3).setValues([['タグ', '絵文字', '取扱終了']]);
    for (let r = 2; r <= 9; r++) {
      beans.getRange(r, at, 1, 3).setValues([['柑橘・爽やか', '🍊', r === 2]]);
    }
    const cats = sheetOf('カテゴリ');
    const c = headerRowOf('categories').length + 1;
    cats.getRange(1, c).setValue('取扱終了');
    cats.getRange(2, c).setValue(true);
    gas.resetRecords();
  }

  it(`${NAME}（豆の一覧は旧い列の欄を返さず、公開時の検証は誤りなく進み、旧い「取扱終了」の豆とカテゴリもメニューに入る）`, () => {
    const gas = published((s) =>
      setValues(s, 5, { [ITEM.roast]: 4, [ITEM.acid]: 3, [ITEM.tag]: ['ナッツ'] }),
    );
    withOldColumns(gas);
    const list = dataOf<ModuleOpMap['listProducts']['data']>('listProducts');
    expect(list.products).toHaveLength(8);
    for (const p of list.products) {
      for (const old of ['tags', 'emoji', 'discontinued']) expect(p).not.toHaveProperty(old);
    }
    for (const old of list.categories) expect(old).not.toHaveProperty('discontinued');
    expect(list.products[3]!.values[ITEM.tag]).toEqual(['ナッツ']);
    const { draftHash } = dataOf<{ draftHash: string }>('previewPublish');
    expect(changesOf().count).toBe(0);
    expect(call('publish', { draftHash })).toMatchObject({ ok: true, data: { productCount: 8 } });
  });

  it(`${NAME}（豆の保存と削除も止まらず、旧い列の中身は書き換えない）`, () => {
    const gas = published();
    withOldColumns(gas);
    const list = dataOf<ModuleOpMap['listProducts']['data']>('listProducts');
    const { id, revision, ...fields } = list.products[0]!;
    expect(
      call('saveProduct', { id, revision, fields: { ...fields, description: '直した' } }),
    ).toMatchObject({ ok: true });
    const at = headerRowOf('products').length + 1;
    expect(cellOf(gas, '豆', 2, at)).toBe('柑橘・爽やか');
    expect(call('deleteProducts', { targets: [{ id, revision: 1 }] })).toMatchObject({ ok: true });
    expect(gas.tab('豆')!.lastRow()).toBe(8);
  });
});
