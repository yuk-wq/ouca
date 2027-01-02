// #63
// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { moduleData } from '../../../../mock/admin/examples';
import type { PublishChanges } from '../../../shared/admin-api';
import type { ValidationError } from '../../../shared/types';
import { invalid, press, preview } from './testing/admin-harness';
import {
  error,
  errorOf,
  field,
  fields,
  heading,
  ITEMS,
  openFrom,
  rows,
  rowSaved,
  input,
  save,
} from './testing/editor-harness';

afterEach(cleanup);

const HOME = () => ({
  ...moduleData.getHome,
  hasUnpublishedChanges: true,
  unpublishedCount: 1,
});
const fromChanges = (changes: Partial<PublishChanges>, row: RegExp, ops = {}) =>
  openFrom(['変更内容を確認', row], {
    getHome: HOME,
    previewPublish: () => preview({ count: 1, ...changes }),
    ...ops,
  });
const fromError = (e: ValidationError, row: RegExp, ops = {}) =>
  openFrom(['変更内容を確認', row], { getHome: HOME, previewPublish: () => invalid(e), ...ops });
const changed = { state: 'changed' as const, renamedFrom: null, prices: [], fields: ['説明'] };

describe('変更内容の確認の行から、対象を直接開く', () => {
  it.each([
    [
      '豆',
      { products: [{ id: 'k', name: 'ケニア', state: 'shown' as const }] },
      /^ケニア/,
      '豆を編集',
    ],
    [
      '価格カテゴリ',
      { categories: [{ id: 'SPECIAL', name: 'SPECIAL', ...changed }] },
      /^価格カテゴリ/,
      '価格カテゴリを編集',
    ],
    [
      '項目',
      { items: [{ id: 'acid', name: '酸味', state: 'added' as const }] },
      /^項目/,
      '豆の項目を編集',
    ],
    [
      '候補',
      { options: [{ itemId: 'tag', item: 'タグ', added: ['新'], removed: [], reordered: false }] },
      /^タグの候補/,
      'タグの候補',
    ],
    ['アイコン', { iconImages: ['追加_モカ'] }, /^アイコン/, 'アイコンを編集'],
    [
      '受け取り方法',
      { deliveries: [{ id: 'd4j7n1q6r', name: '手渡し', state: 'enabled' as const }] },
      /^受け取り方法/,
      '受け取り方法を編集',
    ],
    [
      '注文時の選択肢',
      { orderChoices: [{ name: '挽き方', values: [], reordered: true }] },
      /^注文時の選択肢/,
      '選択肢を編集',
    ],
    ['注文数量', { amounts: ['1種類の最小g'] }, /^注文数量/, '注文数量'],
  ])('%s の行は編集の画面を開き、閉じると変更内容の確認へ戻る', async (_n, changes, row, title) => {
    await fromChanges(changes, row);
    heading(title);
    await press(title === '注文数量' ? '戻る' : '閉じる');
    heading('変更内容の確認');
  });

  it('保存しても、一覧を挟まずに変更内容の確認へ戻って読み直す', async () => {
    const { callsOf } = await fromChanges(
      { products: [{ id: 'k', name: 'ケニア', state: 'shown' }] },
      /^ケニア/,
      { saveProduct: () => rowSaved },
    );
    input('名前', 'ケニア AA');
    await save();
    heading('変更内容の確認');
    expect(callsOf('previewPublish')).toHaveLength(2);
  });

  it('並び順の行は一覧を開く', async () => {
    await fromChanges({ orderChanged: ['項目'] }, /^項目の並び順/);
    heading('豆の項目');
  });

  it.each([
    [
      '豆',
      { products: [{ id: 'gone', name: '消した豆', state: 'shown' as const }] },
      /^消した豆/,
      '豆の追加・編集',
    ],
    [
      '価格カテゴリ',
      { categories: [{ id: 'gone', name: '消した', ...changed }] },
      /^価格カテゴリ/,
      '価格カテゴリ',
    ],
    [
      '候補',
      { options: [{ itemId: 'gone', item: '産地', added: ['新'], removed: [], reordered: false }] },
      /^産地の候補/,
      '商品の共通設定',
    ],
  ])('対象の%sがなければ一覧を開く', async (_n, changes, row, title) => {
    await fromChanges(changes, row);
    heading(title);
  });
});

describe('誤りから、該当の入力欄へ移る', () => {
  const at = (rowId: string | null) => [{ row: 3, rowId }];

  it('豆の段階評価の項目の空欄', async () => {
    const e = error({
      tab: '豆',
      places: at('k'),
      column: '項目の値',
      itemId: 'acid',
      target: 'ケニア',
    });
    const beans = rows().products.map((p) => ({ ...p, values: { roast: 4, sweet: 3 } }));
    await fromError(e, /^ケニア/, { listProducts: () => rows({ products: beans }) });
    expect(screen.getByRole('group', { name: '酸味' }).contains(document.activeElement)).toBe(true);
    expect(screen.getByText('酸味が空です')).toBeTruthy();
  });

  it('注文数量の設定', async () => {
    const e = error({
      tab: '設定',
      places: at(null),
      column: '刻みg',
      setting: 'stepGrams',
      target: '選択単位',
    });
    await fromError(e, /^選択単位/);
    expect(document.activeElement).toBe(field('選択単位'));
  });

  it('候補の重複', async () => {
    const e = error({ tab: '選択肢', places: at(null), column: 'タグ', target: 'タグの候補' });
    await fromError(e, /^タグの候補/, {
      listProducts: () =>
        rows({ optionColumns: [{ item: 'タグ', options: ['ナッツ', 'ナッツ'], revision: 1 }] }),
    });
    expect(errorOf('候補の名前', 1)).toBe('候補『ナッツ』が重複');
    expect(document.activeElement).toBe(fields('候補の名前')[1]);
  });

  it('種類が空の項目は、種類を選び直せる', async () => {
    const e = error({ tab: '項目', places: at('acid'), column: '種類', target: '項目 酸味' });
    await fromError(e, /^項目 酸味/, {
      listProducts: () => rows({ items: ITEMS.map((i) => ({ ...i, kind: '' })) }),
    });
    expect(screen.getAllByRole('radio')).toHaveLength(4);
  });

  it('豆の画面全体の誤りは、豆の一覧を開く', async () => {
    const e = error({ tab: '豆', places: [], target: '豆の追加・編集', content: '0件です' });
    await fromError(e, /^豆の追加・編集/);
    heading('豆の追加・編集');
  });
});
