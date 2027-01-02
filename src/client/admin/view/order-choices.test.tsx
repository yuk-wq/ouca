// #63
// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import type { OrderChoiceRow } from '../../../shared/types';
import {
  button,
  conflict,
  dialog,
  flush,
  network,
  press,
  pressIn,
  queryButton,
  text,
  type SetupOptions,
} from './testing/admin-harness';
import { errorOf, field, heading, input, openFrom, save } from './testing/editor-harness';

afterEach(cleanup);

const row = (
  id: string,
  name: string,
  value: string,
  over: Partial<OrderChoiceRow> = {},
): OrderChoiceRow => ({ id, name, value, fee: null, enabled: true, revision: 1, ...over });
const ROWS = [
  row('1', '挽き方', '豆のまま'),
  row('2', '袋の種類', 'ギフト袋', { fee: 100 }),
  row('3', '挽き方', '細挽き', { fee: 50 }),
];
const open = (path: (string | RegExp)[], ops: SetupOptions['ops'] = {}) =>
  openFrom([/^注文・アプリの設定/, /^注文時の選択肢/, ...path], {
    getOrderChoices: () => ({ orderChoices: ROWS }),
    saveOrderChoices: () => ({ values: [] }),
    ...ops,
  });
const enabled = (index: number) =>
  screen.getAllByRole('checkbox', { name: '有効' })[index] as HTMLInputElement;

describe('注文時の選択肢', () => {
  it('シナリオ: 注文時の選択肢を編集する', async () => {
    const { callsOf } = await open([/^挽き方/]);
    await press('候補を追加');
    input('候補の名前', '中挽き', 2);
    input('追加料金', '50', 2);
    await press('中挽きを上へ');
    await save();
    expect(callsOf('saveOrderChoices')[0]!.args).toEqual({
      previousName: '挽き方',
      name: '挽き方',
      before: [
        { id: '1', revision: 1 },
        { id: '3', revision: 1 },
      ],
      values: [
        { id: '1', value: '豆のまま', fee: 0, enabled: true },
        { id: null, value: '中挽き', fee: 50, enabled: true },
        { id: '3', value: '細挽き', fee: 50, enabled: true },
      ],
    });
    heading('注文時の選択肢');
  });

  it('一覧に有効な候補と料金を出し、名前ごとに並び替える', async () => {
    const { callsOf } = await open([], { reorderRows: ({ after }) => ({ order: after }) });
    expect(button(/^挽き方/).textContent).toContain('豆のまま、細挽き（+50円）');
    await press('並び順を変更');
    await press('袋の種類を上へ');
    await save();
    expect(callsOf('reorderRows')[0]!.args).toMatchObject({
      tab: '注文時の選択肢',
      after: ['2', '1', '3'],
    });
  });

  it('最初の有効な候補に「初期選択」を付け、有料なら料金を警告する', async () => {
    await open([/^挽き方/]);
    expect(screen.getAllByText('初期選択')).toHaveLength(1);
    expect(text()).not.toContain('未選択でも');
    fireEvent.click(enabled(0));
    await flush();
    await press('候補を追加');
    expect(screen.getAllByText('初期選択')).toHaveLength(1);
    expect(text()).toContain('未選択でも +50円/種類');
  });

  it('入力していない新しい候補は送らず、名前と候補の重複は止める', async () => {
    const { callsOf } = await open([/^挽き方/]);
    await press('候補を追加');
    input('選択肢の名前', '袋の種類');
    input('候補の名前', '豆のまま', 1);
    await save();
    expect(errorOf('選択肢の名前')).toBe('登録済みの名前');
    expect(errorOf('候補の名前', 1)).toBe('候補『豆のまま』が重複');
    input('選択肢の名前', '挽き目');
    input('候補の名前', '細挽き', 1);
    await save();
    expect(callsOf('saveOrderChoices')[0]!.args).toMatchObject({
      previousName: '挽き方',
      name: '挽き目',
      values: [{ id: '1' }, { id: '3' }],
    });
  });

  it('料金だけを入れた新しい候補は、捨てずに名前の空欄を知らせる', async () => {
    const { callsOf } = await open([/^挽き方/]);
    await press('候補を追加');
    input('追加料金', '50', 2);
    await save();
    expect(errorOf('候補の名前', 2)).toBe('候補の名前が空です');
    expect(callsOf('saveOrderChoices')).toHaveLength(0);
  });

  it('「有効」だけを外した新しい候補も、捨てずに名前の空欄を知らせる', async () => {
    const { callsOf } = await open([/^挽き方/]);
    await press('候補を追加');
    fireEvent.click(enabled(2));
    await save();
    expect(errorOf('候補の名前', 2)).toBe('候補の名前が空です');
    expect(callsOf('saveOrderChoices')).toHaveLength(0);
  });

  it('選択肢の削除は、確認のダイアログを経て、名前1つ分をまとめて消す', async () => {
    let rows = ROWS.filter((r) => r.name === '挽き方');
    const { callsOf } = await open([/^挽き方/, '選択肢を削除'], {
      getOrderChoices: () => ({ orderChoices: rows }),
      deleteOrderChoices: ({ before }) => {
        rows = [];
        return { ids: before.map((b) => b.id) };
      },
    });
    expect(dialog().getByText('挽き方を削除しますか')).toBeTruthy();
    expect(callsOf('deleteOrderChoices')).toHaveLength(0);
    await pressIn(dialog(), '削除');
    expect(callsOf('deleteOrderChoices')[0]!.args).toEqual({
      name: '挽き方',
      before: [
        { id: '1', revision: 1 },
        { id: '3', revision: 1 },
      ],
    });
    expect(text()).toContain('未登録');
    expect(queryButton('追加')).toBeNull();
    await press('選択肢を追加');
    expect(queryButton('選択肢を削除')).toBeNull();
  });

  it('選択肢の削除がぶつかったときは、再読み込みを促す', async () => {
    await open([/^挽き方/, '選択肢を削除'], { deleteOrderChoices: () => conflict });
    await pressIn(dialog(), '削除');
    expect(screen.getByRole('alert').textContent).toContain('他端末で更新済み');
    await press('再読み込み');
    expect(field('選択肢の名前').value).toBe('挽き方');
  });

  it.each([
    [
      '保存が済んでいたら成功にする',
      [
        row('1', '挽き目', '豆のまま', { fee: 0, revision: 2 }),
        row('3', '挽き目', '細挽き', { fee: 50, revision: 2 }),
      ],
      1,
    ],
    ['別の端末が並びを変えていたら知らせる', [ROWS[2]!, ROWS[0]!], 1],
    ['読んだときのままなら送り直す', [ROWS[0]!, ROWS[2]!], 2],
  ])('応答が届かなかった保存の「再保存」は、%s', async (name, later, sends) => {
    let sent = 0;
    const { callsOf } = await open([/^挽き方/], {
      getOrderChoices: () => ({ orderChoices: sent > 0 ? later : ROWS }),
      saveOrderChoices: () => (++sent === 1 ? network() : { values: [] }),
    });
    input('選択肢の名前', '挽き目');
    await save();
    await press('再保存');
    expect(callsOf('saveOrderChoices')).toHaveLength(sends);
    if (name.startsWith('別の端末')) {
      expect(screen.getByRole('alert').textContent).toContain('他端末で更新済み');
    } else heading('注文時の選択肢');
  });

  it('保存が済んでいた新しい候補は、直して送るときに、振られた ID で送る', async () => {
    let sent = 0;
    const saved = [ROWS[0]!, ROWS[2]!, row('9', '挽き方', '中挽き', { fee: 0 })].map((r) => ({
      ...r,
      revision: 2,
    }));
    const { callsOf } = await open([/^挽き方/], {
      getOrderChoices: () => ({ orderChoices: sent > 0 ? saved : ROWS }),
      saveOrderChoices: () => (++sent === 1 ? network() : { values: [] }),
    });
    await press('候補を追加');
    input('候補の名前', '中挽き', 2);
    await save();
    input('追加料金', '80', 2);
    await press('中挽きを上へ');
    await save();
    expect(callsOf('saveOrderChoices')[1]!.args).toMatchObject({
      before: ['1', '3', '9'].map((id) => ({ id, revision: 2 })),
      values: [{ id: '1' }, { id: '9', fee: 80 }, { id: '3' }],
    });
  });
});
