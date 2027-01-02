// 編集の画面のテストで共通に使うデータと操作（#63）。テストのファイルではない。
import { fireEvent, screen } from '@testing-library/preact';
import type { ModuleOpMap } from '../../../../shared/admin-api';
import type { AddedIconRow, ItemRow, ValidationError } from '../../../../shared/types';
import { category, flush, home, press, product, products, setup } from './admin-harness';
import type { SetupOptions } from './admin-harness';

export const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
export const fields = (name: string) =>
  screen.getAllByRole('textbox', { name }) as HTMLInputElement[];
export const input = (name: string, value: string, index = 0) =>
  fireEvent.input(fields(name)[index]!, { target: { value } });
export const check = (role: 'checkbox' | 'radio' | 'switch', name: string | RegExp) =>
  fireEvent.click(screen.getByRole(role, { name }));
export const save = () => press('下書きを保存');
export const heading = (name: string) => screen.getByRole('heading', { level: 1, name });
/** 欄の下の誤り。 */
export const errorOf = (name: string, index = 0): string | null => {
  const id = fields(name)[index]!.getAttribute('aria-describedby');
  return id ? document.getElementById(id)!.textContent : null;
};

export const scale = (id: string, name: string, over: Partial<ItemRow> = {}): ItemRow => ({
  id,
  name,
  kind: '段階評価',
  levels: 5,
  endLow: '弱',
  endHigh: '強',
  display: '豆アイコン',
  group: '味のバランス',
  onCard: false,
  onDetail: true,
  revision: 1,
  ...over,
});
export const ITEMS: ItemRow[] = [
  scale('roast', '焙煎度', { levels: 7, endLow: '浅', endHigh: '深', group: '' }),
  scale('sweet', '甘味'),
  scale('acid', '酸味'),
  scale('tag', 'タグ', { kind: '選択式（複数選択）', levels: null, group: '' }),
  scale('few', '数量限定', { kind: '有無', levels: null, group: '' }),
];
const values = { roast: 4, sweet: 3, acid: 2, tag: ['ベリー'], few: false };
export const BEANS = [
  product('k', 'ケニア', { category: 'SPECIAL', values }),
  product('b', 'ブラジル', { values: { ...values, tag: ['ナッツ'] } }),
  product('c', 'コロンビア', { visible: false, values: { tag: ['ナッツ'] } }),
];
export const rows = (
  over: Partial<ModuleOpMap['listProducts']['data']> = {},
): ModuleOpMap['listProducts']['data'] => ({
  ...products(BEANS),
  categories: [category('STANDARD', 500), category('SPECIAL', 600), category('DECAF', 650)],
  items: ITEMS,
  optionColumns: [{ item: 'タグ', options: ['ベリー', 'ナッツ', 'チョコ'], revision: 7 }],
  ...over,
});
export const PNG = 'data:image/png;base64,iVBORw0KGgo=';
export const icon = (id: string, name: string): AddedIconRow => ({
  id,
  name: `追加_${name}`,
  image: PNG,
  revision: 1,
});
export const rowSaved = { id: 'x', revision: 2, rewrittenTabs: [] };
export const error = (
  over: Partial<ValidationError> & Pick<ValidationError, 'tab'>,
): ValidationError => ({
  places: [{ row: 2, rowId: 'x' }],
  column: null,
  message: '',
  target: '対象',
  content: '誤りの文',
  ...over,
});

/** ホームから行を順に押して画面を開く。 */
export async function openFrom(path: (string | RegExp)[], ops: SetupOptions['ops'] = {}) {
  const view = setup({
    ops: {
      getHome: () => home(),
      listProducts: () => rows(),
      listAddedIcons: () => ({ icons: [icon('g', 'ゲイシャ'), icon('m', 'モカ')] }),
      getUnpublishedCount: () => ({ hasUnpublishedChanges: true, unpublishedCount: 5 }),
      ...ops,
    },
  });
  await flush();
  for (const name of path) await press(name);
  return view;
}
