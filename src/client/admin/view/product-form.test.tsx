// #63
// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import type { ModuleOpMap } from '../../../shared/admin-api';
import {
  button,
  conflict,
  dialog,
  flush,
  invalid,
  network,
  press,
  pressIn,
  queryButton,
  type SetupOptions,
} from './testing/admin-harness';
import {
  check,
  error,
  errorOf,
  field,
  heading,
  input,
  ITEMS,
  openFrom,
  rows,
  rowSaved,
  save,
  scale,
} from './testing/editor-harness';

afterEach(cleanup);

const edit = (name: string, ops: SetupOptions['ops'] = {}) =>
  openFrom([/^豆の追加・編集/, `${name}を編集`], { saveProduct: () => rowSaved, ...ops });
const add = (ops: SetupOptions['ops'] = {}) =>
  openFrom([/^豆の追加・編集/, '豆を追加'], { saveProduct: () => rowSaved, ...ops });
const group = (name: string) => within(screen.getByRole('group', { name }));
const pressed = (name: string) =>
  group(name)
    .getAllByRole('button')
    .filter((b) => b.getAttribute('aria-pressed') === 'true')
    .map((b) => b.textContent);
type Saved = ModuleOpMap['saveProduct']['args'];
async function addOption(name: string) {
  await press('候補を追加');
  input('候補の名前', name);
  await press('追加');
}

describe('豆フォーム', () => {
  it('シナリオ: 項目の種類に合う入力欄が出る', async () => {
    await edit('ケニア');
    expect(group('焙煎度').getAllByRole('button')).toHaveLength(7);
    expect(pressed('焙煎度')).toEqual(['4']);
    expect(pressed('タグ')).toEqual(['ベリー']);
    expect(screen.getByRole('switch', { name: '数量限定' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '味のバランス' })).toBeTruthy();
  });

  it('シナリオ: 豆を足すと、初めは表示しない状態で保存される', async () => {
    const { callsOf } = await add();
    heading('豆を追加');
    expect((screen.getByRole('switch', { name: '表示' }) as HTMLInputElement).disabled).toBe(true);
    input('名前', '新しい豆');
    check('radio', /^STANDARD/);
    await pressIn(group('甘味'), '3');
    await save();
    const args = callsOf('saveProduct')[0]!.args as Saved;
    expect(args).toMatchObject({ id: null, revision: null });
    expect(args.fields).toMatchObject({
      name: '新しい豆',
      category: 'STANDARD',
      price100g: null,
      visible: false,
      values: { roast: null, sweet: 3 },
    });
    heading('豆の追加・編集');
  });

  it('シナリオ: 必須の空欄は、保存の前に知らせる', async () => {
    const { callsOf } = await add();
    await save();
    expect(callsOf('saveProduct')).toHaveLength(0);
    expect(errorOf('名前')).toBe('名前が空です');
    expect(screen.getByText('価格カテゴリが空です')).toBeTruthy();
    expect(screen.getByText('入力エラー 2件')).toBeTruthy();
    expect(document.activeElement).toBe(field('名前'));
  });

  it('シナリオ: 名前が重複していれば知らせる', async () => {
    const { callsOf } = await edit('ケニア');
    input('名前', 'ブラジル　');
    await save();
    expect(callsOf('saveProduct')).toHaveLength(0);
    expect(errorOf('名前')).toBe('登録済みの名前');
  });

  it('シナリオ: 段階評価の項目の値が範囲外なら知らせる（5段階に 6 の選択肢がない）', async () => {
    await edit('ケニア');
    expect(
      group('甘味')
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['1', '2', '3', '4', '5']);
  });

  it('表示の豆は段階評価の項目の空欄を止め、非表示にすれば保存できる', async () => {
    const { callsOf } = await edit('ケニア');
    await pressIn(group('焙煎度'), '4');
    expect(pressed('焙煎度')).toEqual([]);
    await save();
    expect(screen.getByText('焙煎度が空です')).toBeTruthy();
    check('switch', '表示');
    await save();
    expect(callsOf('saveProduct')).toHaveLength(1);
  });

  it('豆の100g価格は「価格カテゴリの価格を使う」を外したときだけ入力する', async () => {
    const { callsOf } = await edit('ケニア');
    expect(screen.queryByRole('textbox', { name: '100g価格' })).toBeNull();
    check('checkbox', '価格カテゴリの価格を使う');
    await save();
    expect(errorOf('100g価格')).toBe('0以上の整数');
    input('100g価格', '６５０');
    await save();
    expect(callsOf('saveProduct')[0]!.args).toMatchObject({ fields: { price100g: 650 } });
  });

  it('シナリオ: 候補にない値を、その場で候補に足せる', async () => {
    const { calls } = await edit('ケニア', {
      saveOptions: () => ({ revision: 8, rewrittenTabs: [] }),
    });
    await addOption(' はちみつ ');
    expect(pressed('タグ')).toEqual(['ベリー', 'はちみつ']);
    await save();
    const saves = calls.filter((c) => c.op.startsWith('save'));
    expect(saves.map((c) => c.op)).toEqual(['saveOptions', 'saveProduct']);
    expect(saves[0]!.args).toEqual({
      item: 'タグ',
      revision: 7,
      options: [
        ...['ベリー', 'ナッツ', 'チョコ'].map((name) => ({ name, previousName: name })),
        { name: 'はちみつ', previousName: null },
      ],
    });
    expect(saves[1]!.args).toMatchObject({ fields: { values: { tag: ['ベリー', 'はちみつ'] } } });
  });

  it('既にある候補の名前を足すと、その候補を選び、外した新しい候補は足さない', async () => {
    const { callsOf } = await edit('ケニア');
    await addOption('ナッツ');
    await addOption('はちみつ');
    await pressIn(group('タグ'), 'はちみつ');
    await save();
    expect(callsOf('saveOptions')).toHaveLength(0);
    expect(callsOf('saveProduct')[0]!.args).toMatchObject({
      fields: { values: { tag: ['ベリー', 'ナッツ'] } },
    });
  });

  it('候補の保存がぶつかったら、読み直した候補に足して1回だけ送り直す', async () => {
    let reads = 0;
    let sends = 0;
    const fresh = { item: 'タグ', options: ['ベリー', 'ナッツ', 'バター'], revision: 9 };
    const { callsOf } = await edit('ケニア', {
      listProducts: () => (++reads > 2 ? rows({ optionColumns: [fresh] }) : rows()),
      saveOptions: () => (++sends === 1 ? conflict : { revision: 10, rewrittenTabs: [] }),
    });
    await addOption('はちみつ');
    await save();
    expect(callsOf('saveOptions')[1]!.args).toMatchObject({
      revision: 9,
      options: [{ name: 'ベリー' }, { name: 'ナッツ' }, { name: 'バター' }, { name: 'はちみつ' }],
    });
    expect(callsOf('saveProduct')).toHaveLength(1);
  });

  it('候補だけが保存できたときは、やり直しで豆だけを送る', async () => {
    let sends = 0;
    const { callsOf } = await edit('ケニア', {
      saveOptions: () => ({ revision: 8, rewrittenTabs: [] }),
      saveProduct: () => (++sends === 1 ? network() : rowSaved),
    });
    await addOption('はちみつ');
    await save();
    expect(screen.getByRole('alert').textContent).toContain('保存失敗通信エラー');
    expect(pressed('タグ')).toEqual(['ベリー', 'はちみつ']);
    await press('再保存');
    expect(callsOf('saveOptions')).toHaveLength(1);
    expect(callsOf('saveProduct')).toHaveLength(2);
    heading('豆の追加・編集');
  });

  it('シナリオ: 豆とカテゴリのアイコンを、選択欄から選べる（豆）', async () => {
    const { callsOf } = await edit('ケニア');
    input('名前', 'ケニア AA');
    await press('アイコンを変更');
    heading('アイコンを選択');
    const icons = group('追加');
    expect(icons.getByRole('button', { name: 'ゲイシャ' }).querySelector('img')).toBeTruthy();
    await pressIn(icons, 'ゲイシャ');
    expect(field('名前').value).toBe('ケニア AA');
    await save();
    expect(callsOf('saveProduct')[0]!.args).toMatchObject({
      fields: { name: 'ケニア AA', icon: '追加_ゲイシャ' },
    });
  });

  it('保存していない入力があれば、閉じるときと商品の共通設定へ移るときに確認する', async () => {
    await edit('ケニア');
    input('名前', 'ケニア AA');
    await press('商品の共通設定');
    expect(dialog().getByText('未保存の変更あり')).toBeTruthy();
    await pressIn(dialog(), '編集を続ける');
    await press('閉じる');
    await pressIn(dialog(), '編集を続ける');
    await press('商品の共通設定');
    await pressIn(dialog(), '破棄して戻る');
    heading('商品の共通設定');
    await press('戻る');
    expect(field('名前').value).toBe('ケニア');
    await press('閉じる');
    expect(screen.queryByRole('dialog')).toBeNull();
    heading('豆の追加・編集');
  });

  it('先に別の保存があったときは入力を残し、再読み込みで今の値にする', async () => {
    await edit('ケニア', { saveProduct: () => conflict });
    input('名前', 'ケニア AA');
    await save();
    expect(screen.getByRole('alert').textContent).toContain('他端末で更新済み再読み込みで入力破棄');
    expect(field('名前').value).toBe('ケニア AA');
    await press('再読み込み');
    expect(field('名前').value).toBe('ケニア');
  });

  it('サーバーの誤りは該当の欄に出し、欄のない誤りは帯に出す', async () => {
    await edit('ケニア', {
      saveProduct: () =>
        invalid(
          error({ tab: '豆', column: '項目の値', itemId: 'sweet', content: '甘味が空です' }),
          error({ tab: '豆', places: [], content: '保存先の行がありません' }),
        ),
    });
    input('名前', 'ケニア AA');
    await save();
    expect(screen.getByText('甘味が空です')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('保存先の行がありません');
    expect(button('再読み込み')).toBeTruthy();
    expect(queryButton('再保存')).toBeNull();
  });

  it('シナリオ: 項目を足すと、豆の編集に入力欄が増える', async () => {
    let items = ITEMS;
    await openFrom([/^商品の共通設定/, /^豆の項目/, '追加'], {
      listProducts: () => rows({ items, products: [] }),
      saveItem: ({ fields }) => {
        items = [...items, scale('bitter', fields.name)];
        return rowSaved;
      },
    });
    input('項目名', '苦味');
    check('radio', /^段階評価/);
    input('最小側の名前', '弱');
    input('最大側の名前', '強');
    await save();
    for (const name of ['戻る', '戻る', /^豆の追加・編集/, '豆を追加']) await press(name);
    expect(group('苦味').getAllByRole('button')).toHaveLength(5);
  });

  it('候補の入力欄で Enter を押しても足せるが、変換の確定では足さない', async () => {
    await edit('ケニア');
    await press('候補を追加');
    input('候補の名前', 'はちみつ');
    // Safari は、変換を確定する Enter を、変換の終わった後に keyCode 229 で知らせる
    fireEvent.keyDown(field('候補の名前'), { key: 'Enter', keyCode: 229 });
    await flush();
    expect(pressed('タグ')).toEqual(['ベリー']);
    fireEvent.keyDown(field('候補の名前'), { key: 'Enter' });
    await flush();
    expect(pressed('タグ')).toEqual(['ベリー', 'はちみつ']);
  });
});
