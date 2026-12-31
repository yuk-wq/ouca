// #282
// 表示設定を管理画面から直さないときの、変更内容の確認の行と誤りの出し方（docs/to-be/spec/validation.md §1.4、§1.5）。ダミーデータだけを使う。
import { describe, expect, it } from 'vitest';
import { addRow, baseSheets, patch, setSetting } from '../../../test/helpers/menu-fixtures';
import { changesOf } from '../../../test/helpers/publish-changes';
import { changeRows, errorDestination, errorSection } from '../../shared/admin-destinations';
import type { MenuSheets } from '../../shared/menu/types';
import { validateMenu } from '../../shared/menu/validate';
import { TABS } from '../sheets/schema';
import { notFoundError } from './rows';

type Edit = (s: MenuSheets) => void;
const errorsOf = (edit: Edit) => {
  const sheets = baseSheets();
  edit(sheets);
  return validateMenu(sheets);
};
const header = (tab: string, field: string): string =>
  TABS.find((t) => t.name === tab)!.columns.find((c) => c.field === field)!.header;

describe('シナリオ: 表示設定の 5 項目とお気に入りを管理画面から外し、変更内容の確認の行を押せないようにする', () => {
  const NAME =
    'シナリオ: 表示設定の 5 項目とお気に入りを管理画面から外し、変更内容の確認の行を押せないようにする';

  it(`${NAME}（表示設定の変更の行は、移り先がない）`, () => {
    const changes = changesOf((s) => {
      patch(s.sorts, 2, { label: '店長のおすすめ' });
      setSetting(s, 'お気に入りを使う', false);
    });
    expect(changeRows(changes)).toEqual([
      {
        section: '注文管理',
        destination: null,
        field: 'display',
        parts: ['並べ替え', 'お気に入り'],
      },
    ]);
  });

  it.each<[string, Edit]>([
    ['区分けの「から」が空', (s) => patch(s.bands, 3, { from: null })],
    ['区分けの名前が重なる', (s) => patch(s.bands, 4, { name: '浅め' })],
    ['絞り込みの名前が空', (s) => patch(s.filters, 2, { label: '' })],
    ['並べ替えの「使う」がすべてオフ', (s) => s.sorts.rows.forEach((r) => (r.enabled = false))],
    ['文言の場所が重なる', (s) => addRow(s.texts, 20, { ...s.texts.rows[0]! })],
    ['項目の表示のしかたが種類に使えない', (s) => patch(s.items, 4, { display: 'バー' })],
  ])(`${NAME}（%s: 移り先がなく、対象は「表示設定」、内容は message と同じ）`, (_case, edit) => {
    const errors = errorsOf(edit);
    expect(errors.length).toBeGreaterThan(0);
    for (const e of errors) {
      expect(errorDestination(e), e.message).toBeNull();
      expect(errorSection(e)).toBe('注文管理');
      expect(e.target).toBe('表示設定');
      expect(e.content).toBe(e.message);
    }
  });

  it(`${NAME}（行の誤りの内容には、シートの行の番号が入る）`, () => {
    const [error] = errorsOf((s) => patch(s.bands, 3, { from: null }));
    expect(error!.content).toBe('区分け 3行目『浅め』の「から」が空です');
  });

  it.each(['区分け', '絞り込み', '並べ替え', '文言'] as const)(
    `${NAME}（%s タブの保存先の行がない誤りは、「名寄せ」にならない）`,
    (tab) => {
      expect(notFoundError(tab).target).toBe('表示設定');
      expect(errorDestination({ tab, column: null })).toBeNull();
    },
  );

  it(`${NAME}（お気に入りを使う設定の誤りも、移り先がない）`, () => {
    expect(
      errorDestination({
        tab: '設定',
        column: header('設定', 'value'),
        setting: 'favoritesEnabled',
      }),
    ).toBeNull();
  });
});
