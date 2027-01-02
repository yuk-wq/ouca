// #63
// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/preact';
import { afterEach, expect, it } from 'vitest';
import { dialog, invalid, pressIn } from './testing/admin-harness';
import { error, openFrom } from './testing/editor-harness';

afterEach(cleanup);

const COMMON = /^商品の共通設定/;

it.each([
  ['deleteCategory', 'カテゴリ', [COMMON, /^価格カテゴリ/, /^DECAF/, '価格カテゴリを削除']],
  ['deleteItem', '項目', [COMMON, /^豆の項目/, /^甘味/, '項目を削除']],
  ['deleteAddedIcon', 'アイコン', [COMMON, /^アイコン/, /^モカ/, 'アイコンを削除']],
  [
    'deleteOrderChoices',
    '注文時の選択肢',
    [/^注文・アプリの設定/, /^注文時の選択肢/, /^挽き方/, '選択肢を削除'],
  ],
] as const)('%s は、行の ID の重なりを使用中とせず、直し方を帯に出す', async (op, tab, path) => {
  const places = [2, 5].map((row) => ({ row, rowId: 'x' }));
  const content = '2行目と5行目の ID が重なっています';
  await openFrom([...path], { [op]: () => invalid(error({ tab, places, column: 'ID', content })) });
  await pressIn(dialog(), '削除');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('alert').textContent).toBe(`削除失敗${content}`);
});
