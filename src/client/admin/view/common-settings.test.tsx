// #63
// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import {
  button,
  category,
  conflict,
  dialog,
  invalid,
  network,
  press,
  pressIn,
  product,
  queryButton,
  text,
  type SetupOptions,
} from './testing/admin-harness';
import {
  check,
  error,
  errorOf,
  field,
  fields,
  heading,
  input,
  openFrom,
  rows,
  rowSaved,
  save,
} from './testing/editor-harness';

afterEach(cleanup);

const TOP = /^商品の共通設定/;
const open = (path: (string | RegExp)[], ops: SetupOptions['ops'] = {}) =>
  openFrom([TOP, ...path], ops);
const category1 = (name: RegExp, ops: SetupOptions['ops'] = {}) =>
  open([/^価格カテゴリ/, name], ops);
const option = (ops: SetupOptions['ops'] = {}) =>
  open([/^タグの候補/], { saveOptions: () => ({ revision: 8, rewrittenTabs: [] }), ...ops });

describe('商品の共通設定のトップ', () => {
  it('4つの設定の今の内容と、未公開の変更を出す', async () => {
    await open([], {
      listProducts: () => rows({ hasUnpublishedChanges: true, unpublishedCount: 5 }),
    });
    expect(button(/^価格カテゴリ/).textContent).toContain('STANDARD、SPECIAL、DECAF');
    expect(button(/^豆の項目/).textContent).toContain('焙煎度、甘味、酸味、タグ、数量限定');
    expect(button(/^タグの候補/).textContent).toContain('ベリー、ナッツ、チョコ');
    expect(button(/^アイコン/).textContent).toContain('2件');
    expect(text()).toContain('未公開の変更 5件');
    await press('ホームに戻る');
    expect(screen.getByRole('heading', { name: 'OUCA_ADMIN' })).toBeTruthy();
  });

  it('戻ると、開いた元の画面へ戻る', async () => {
    await openFrom([/^豆の追加・編集/, TOP, '戻る']);
    heading('豆の追加・編集');
  });

  it('読み込みに失敗したら、再読み込みで読み直せる', async () => {
    let fail = true;
    await open([], { listProducts: () => (fail ? network() : rows()) });
    expect(screen.getByRole('alert').textContent).toContain('読込失敗');
    fail = false;
    await press('再読み込み');
    expect(button(/^価格カテゴリ/)).toBeTruthy();
  });
});

describe('価格カテゴリ', () => {
  it('一覧に価格と使っている豆の数を出し、編集して保存すると一覧に戻る', async () => {
    const { callsOf } = await category1(/^SPECIAL/, { saveCategory: () => rowSaved });
    input('100g価格', '620');
    check('checkbox', 'デカフェ');
    await save();
    expect(callsOf('saveCategory')[0]!.args).toMatchObject({
      id: 'SPECIAL',
      revision: 1,
      fields: { name: 'SPECIAL', price100g: 620, decaf: true },
    });
    heading('価格カテゴリ');
    expect(button(/^SPECIAL/).textContent).toContain('100g 600円 / 豆 1件');
  });

  it('シナリオ: 豆とカテゴリのアイコンを、選択欄から選べる（価格カテゴリ）', async () => {
    const { callsOf } = await category1(/^SPECIAL/, { saveCategory: () => rowSaved });
    await press('アイコンを変更');
    await press('モカ');
    await save();
    expect(callsOf('saveCategory')[0]!.args).toMatchObject({ fields: { icon: '追加_モカ' } });
  });

  it('入力の誤りは、保存の前に欄の下に出す', async () => {
    const { callsOf } = await category1(/^SPECIAL/);
    input('名前', 'STANDARD');
    input('100g価格', '-500');
    await save();
    expect([errorOf('名前'), errorOf('100g価格')]).toEqual(['登録済みの名前', '0以上の整数']);
    expect(callsOf('saveCategory')).toHaveLength(0);
  });

  it('シナリオ: もう扱わない価格カテゴリを削除できる', async () => {
    let categories = rows().categories;
    const { callsOf } = await category1(/^DECAF/, {
      listProducts: () => rows({ categories }),
      deleteCategory: ({ id }) => {
        categories = categories.filter((c) => c.id !== id);
        return { id };
      },
    });
    await press('価格カテゴリを削除');
    expect(dialog().getByText('DECAFを削除しますか')).toBeTruthy();
    expect(callsOf('deleteCategory')).toHaveLength(0);
    await pressIn(dialog(), '削除');
    expect(callsOf('deleteCategory')[0]!.args).toEqual({ id: 'DECAF', revision: 1 });
    heading('価格カテゴリ');
    expect(queryButton(/^DECAF/)).toBeNull();
  });

  it('シナリオ: 豆が使っている価格カテゴリは削除できない', async () => {
    const hidden = product('h', 'モカ', { category: 'DECAF', visible: false });
    const { callsOf } = await category1(/^DECAF/, {
      listProducts: () => rows({ products: [hidden] }),
    });
    await press('価格カテゴリを削除');
    expect(dialog().getByText('DECAFは削除不可')).toBeTruthy();
    expect(dialog().getByText('モカ（非表示）')).toBeTruthy();
    expect(callsOf('deleteCategory')).toHaveLength(0);
    await pressIn(dialog(), '閉じる');
    heading('価格カテゴリを編集');
  });

  it('確認の後に豆が使い始めていたら、サーバーが返した豆を出す', async () => {
    await category1(/^DECAF/, {
      deleteCategory: () => invalid(error({ tab: '豆', target: 'ケニア', column: 'カテゴリ' })),
    });
    await press('価格カテゴリを削除');
    await pressIn(dialog(), '削除');
    expect(dialog().getByText('DECAFは削除不可')).toBeTruthy();
    expect(dialog().getByText('ケニア')).toBeTruthy();
  });

  it('シナリオ: 価格カテゴリの削除で、更新番号がぶつかったときは、上書きせずに知らせる', async () => {
    await category1(/^DECAF/, { deleteCategory: () => conflict });
    await press('価格カテゴリを削除');
    await pressIn(dialog(), '削除');
    expect(screen.getByRole('alert').textContent).toContain('他端末で更新済み');
    expect(button('再読み込み')).toBeTruthy();
  });

  it('並び順を変えて保存すると、全部の行の並びを送る', async () => {
    const { callsOf } = await open([/^価格カテゴリ/, '並び順を変更'], {
      reorderRows: ({ after }) => ({ order: after }),
    });
    expect((button('STANDARDを上へ') as HTMLButtonElement).disabled).toBe(true);
    await press('DECAFを上へ');
    await save();
    expect(callsOf('reorderRows')[0]!.args).toEqual({
      tab: 'カテゴリ',
      before: ['STANDARD', 'SPECIAL', 'DECAF'].map((id) => ({ id, revision: 1 })),
      after: ['STANDARD', 'DECAF', 'SPECIAL'],
    });
    heading('価格カテゴリ');
  });

  it('0件なら、追加のボタンだけを出す', async () => {
    await open([/^価格カテゴリ/], { listProducts: () => rows({ categories: [] }) });
    expect(text()).toContain('未登録');
    expect(queryButton('並び順を変更')).toBeNull();
    await press('価格カテゴリを追加');
    expect(queryButton('価格カテゴリを削除')).toBeNull();
  });
});

describe('選択式の項目の候補', () => {
  it('名前の変更、並び替え、追加を、元の名前を付けて1回で送る', async () => {
    const { callsOf } = await option();
    input('候補の名前', 'ベリー系');
    await press('チョコを上へ');
    await press('候補を追加');
    input('候補の名前', 'バター', 3);
    await save();
    expect(callsOf('saveOptions')[0]!.args).toEqual({
      item: 'タグ',
      revision: 7,
      options: [
        { name: 'ベリー系', previousName: 'ベリー' },
        { name: 'チョコ', previousName: 'チョコ' },
        { name: 'ナッツ', previousName: 'ナッツ' },
        { name: 'バター', previousName: null },
      ],
    });
  });

  it('豆が使っている候補を削除するときだけ、外れる豆の数を確認する', async () => {
    const { callsOf } = await option();
    await press('ナッツを削除');
    await save();
    expect(dialog().getByText('2件の豆から外れます')).toBeTruthy();
    expect(callsOf('saveOptions')).toHaveLength(0);
    await pressIn(dialog(), 'キャンセル');
    expect(fields('候補の名前')).toHaveLength(2);
    await save();
    await pressIn(dialog(), '削除して保存');
    expect(callsOf('saveOptions')).toHaveLength(1);
  });

  it('どの豆も使っていない候補は、確認せずに削除する', async () => {
    const { callsOf } = await option();
    await press('チョコを削除');
    await save();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(callsOf('saveOptions')).toHaveLength(1);
  });

  it('重複と空欄は、その候補の下に出す', async () => {
    await option();
    input('候補の名前', 'ナッツ', 2);
    await press('候補を追加');
    await save();
    expect(errorOf('候補の名前', 2)).toBe('候補『ナッツ』が重複');
    expect(errorOf('候補の名前', 3)).toBe('候補の名前が空です');
    expect(fields('候補の名前')[0]!.value).toBe('ベリー');
  });
});

describe('設定と項目の定義の保存の衝突', () => {
  it.each([
    ['候補', [/^タグの候補/], '候補の名前', 'saveOptions'],
    ['項目の定義', [/^豆の項目/, /^甘味/], '項目名', 'saveItem'],
  ] as const)(
    'シナリオ: 設定と項目の定義の保存で、更新番号がぶつかったときは、上書きせずに知らせる（%s）',
    async (_name, path, label, op) => {
      await open([...path], { [op]: () => conflict });
      input(label, '変えた名前');
      await save();
      expect(screen.getByRole('alert').textContent).toContain('他端末で更新済み');
      expect(fields(label)[0]!.value).toBe('変えた名前');
      await press('再読み込み');
      expect(fields(label)[0]!.value).not.toBe('変えた名前');
    },
  );
});
