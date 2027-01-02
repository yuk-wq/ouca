// #63
// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADDED_ICON_LIMITS } from '../../../shared/added-icons';
import { shrinkToPng } from '../api/icon-file';
import {
  button,
  dialog,
  flush,
  invalid,
  press,
  pressIn,
  queryButton,
  text,
  type SetupOptions,
} from './testing/admin-harness';
import {
  BEANS,
  check,
  error,
  errorOf,
  field,
  heading,
  icon,
  input,
  ITEMS,
  openFrom,
  PNG,
  rows,
  rowSaved,
  save,
} from './testing/editor-harness';

vi.mock('../api/icon-file', () => ({ shrinkToPng: vi.fn() }));
beforeEach(() => vi.mocked(shrinkToPng).mockReset().mockResolvedValue(PNG));
afterEach(cleanup);

const TOP = /^商品の共通設定/;
const items = (path: (string | RegExp)[], ops: SetupOptions['ops'] = {}) =>
  openFrom([TOP, /^豆の項目/, ...path], { saveItem: () => rowSaved, ...ops });
const icons = (path: (string | RegExp)[], ops: SetupOptions['ops'] = {}) =>
  openFrom([TOP, /^アイコン/, ...path], { saveAddedIcon: () => rowSaved, ...ops });
async function choose(name = 'bean.png') {
  const file = new File(['x'], name, { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('画像', { selector: 'input' }), {
    target: { files: [file] },
  });
  await flush();
  return file;
}

describe('豆の項目', () => {
  it('種類と段階、両端の名前、候補の数を一覧に出す', async () => {
    await items([]);
    expect(button(/^焙煎度/).textContent).toContain('段階評価 1〜7（浅〜深）');
    expect(button(/^タグ/).textContent).toContain('複数選択 / 候補 3件');
    expect(button(/^数量限定/).textContent).toContain('有無');
  });

  it('シナリオ: 項目の名前を変えると、関係する設定の名前もそろって変わる', async () => {
    let list = ITEMS;
    const { callsOf } = await items([/^酸味/], {
      listProducts: () => rows({ items: list }),
      saveItem: ({ id, fields }) => {
        list = list.map((i) => (i.id === id ? { ...i, name: fields.name } : i));
        return { ...rowSaved, rewrittenTabs: ['区分け', '絞り込み', '並べ替え'] };
      },
    });
    input('項目名', '酸の強さ');
    await save();
    // ほかのタブの書き換えはサーバーの saveItem が行う（src/server/admin/display-items-rename.test.ts）
    expect(callsOf('saveItem')[0]!.args).toEqual({
      id: 'acid',
      revision: 1,
      fields: { name: '酸の強さ', kind: '段階評価', levels: 5, endLow: '弱', endHigh: '強' },
    });
    expect(button(/^酸の強さ/)).toBeTruthy();
  });

  it('今ある項目の種類と段階の数は、変えられない文字で出す', async () => {
    await items([/^酸味/]);
    expect(screen.queryByRole('radio')).toBeNull();
    expect(queryButton('5')).toBeNull();
  });

  it('段階評価の項目を足す前に、値を入れるまで止まることを確認する', async () => {
    const { callsOf } = await items(['追加']);
    input('項目名', '苦味');
    check('radio', /^段階評価/);
    await press('7');
    input('最小側の名前', '弱');
    input('最大側の名前', '強');
    await save();
    expect(dialog().getByText('表示中の豆 2件で未入力')).toBeTruthy();
    expect(dialog().getByText('入力するまで公開と売り切れの切り替え不可')).toBeTruthy();
    expect(callsOf('saveItem')).toHaveLength(0);
    await pressIn(dialog(), '追加して保存');
    expect(callsOf('saveItem')[0]!.args).toEqual({
      id: null,
      revision: null,
      fields: { name: '苦味', kind: '段階評価', levels: 7, endLow: '弱', endHigh: '強' },
    });
  });

  it('選択式の項目は、確認せずに足す', async () => {
    const { callsOf } = await items(['追加']);
    input('項目名', '産地');
    check('radio', /^単一選択/);
    await save();
    expect(callsOf('saveItem')[0]!.args).toMatchObject({
      fields: { kind: '選択式（単一選択）', levels: null, endLow: '', endHigh: '' },
    });
  });

  it('項目の削除は、消える入力値の数を確認してから行う', async () => {
    const { callsOf } = await items([/^甘味/], {
      deleteItem: ({ id }) => ({ id, rewrittenTabs: [] }),
    });
    await press('項目を削除');
    expect(dialog().getByText('豆 2件の入力値も削除')).toBeTruthy();
    await pressIn(dialog(), '削除');
    expect(callsOf('deleteItem')[0]!.args).toEqual({ id: 'sweet', revision: 1 });
    heading('豆の項目');
  });

  it('有無の項目の削除では、オフの豆を入力値に数えない', async () => {
    const products = BEANS.map((b, i) => ({ ...b, values: { few: i === 0 } }));
    await items([/^数量限定/, '項目を削除'], { listProducts: () => rows({ products }) });
    expect(dialog().getByText('豆 1件の入力値も削除')).toBeTruthy();
  });

  it('使用中の項目を削除できないときは、理由を出す', async () => {
    await items([/^焙煎度/], {
      deleteItem: () =>
        invalid(error({ tab: '項目', target: '項目 焙煎度', content: '絞り込みで使用中' })),
    });
    await press('項目を削除');
    await pressIn(dialog(), '削除');
    expect(dialog().getByText('焙煎度は削除不可')).toBeTruthy();
    expect(dialog().getByText('絞り込みで使用中')).toBeTruthy();
  });

  it('「味のバランス」は1つのまとまりで動かし、中の順は別に変える', async () => {
    const { callsOf } = await items(['並び順を変更'], {
      reorderRows: ({ after }) => ({ order: after }),
    });
    await press('味のバランスを上へ');
    await press('酸味を上へ');
    await save();
    expect(callsOf('reorderRows')[0]!.args).toMatchObject({
      tab: '項目',
      after: ['acid', 'sweet', 'roast', 'tag', 'few'],
    });
  });
});

describe('足したアイコン', () => {
  it('シナリオ: 画像ファイルを選んでアイコンを足す', async () => {
    let list = [icon('m', 'モカ')];
    const { callsOf } = await icons(['追加'], {
      listAddedIcons: () => ({ icons: list }),
      saveAddedIcon: ({ fields }) => {
        list = [...list, { ...icon('g', fields.name), image: fields.image }];
        return rowSaved;
      },
    });
    const file = await choose();
    input('名前', 'ゲイシャ');
    await save();
    expect(shrinkToPng).toHaveBeenCalledWith(file);
    expect(callsOf('saveAddedIcon')[0]!.args).toEqual({
      id: null,
      revision: null,
      fields: { name: 'ゲイシャ', image: PNG },
    });
    for (const name of ['戻る', /^価格カテゴリ/, /^STANDARD/, 'アイコンを変更']) await press(name);
    const group = screen.getByRole('group', { name: '追加' });
    expect(group.textContent).toBe('モカゲイシャ');
    expect(group.querySelectorAll('img')).toHaveLength(2);
  });

  it('シナリオ: 足したアイコンの見本は img で出す', async () => {
    const svg = `data:image/svg+xml;base64,${btoa('<svg><script/></svg>')}`;
    await icons([], {
      listAddedIcons: () => ({ icons: [{ ...icon('g', 'ゲイシャ'), image: svg }] }),
    });
    expect(
      button(/ゲイシャ/)
        .querySelector('img')!
        .getAttribute('src'),
    ).toBe(svg);
    expect(document.querySelector('svg, script')).toBeNull();
  });

  it('読めない画像と重複した名前は、保存の前に知らせる', async () => {
    vi.mocked(shrinkToPng).mockResolvedValue(null);
    const { callsOf } = await icons(['追加']);
    await choose('broken.png');
    input('名前', 'モカ');
    await save();
    expect(text()).toContain('読込不可の画像');
    expect(errorOf('名前')).toBe('登録済みの名前');
    expect(text()).toContain('入力エラー 2件');
    expect(callsOf('saveAddedIcon')).toHaveLength(0);
  });

  it('選び直した画像を読めなければ、前の画像で保存しない', async () => {
    const { callsOf } = await icons([/^モカ/]);
    vi.mocked(shrinkToPng).mockResolvedValue(null);
    await choose('broken.png');
    expect(document.querySelector('.admin__form img')).toBeNull();
    await save();
    expect(callsOf('saveAddedIcon')).toHaveLength(0);
  });

  it('使っている豆と価格カテゴリの数を一覧に出し、削除できない理由を出す', async () => {
    const used = rows();
    const products = [{ ...BEANS[2]!, icon: '追加_ゲイシャ' }];
    const categories = [{ ...used.categories[0]!, icon: '追加_ゲイシャ' }];
    const { callsOf } = await icons([], { listProducts: () => rows({ products, categories }) });
    expect(button(/^ゲイシャ/).textContent).toContain('使用中 豆 1件、価格カテゴリ 1件');
    expect(button(/^モカ/).textContent).toContain('未使用');
    await press(/^ゲイシャ/);
    await press('アイコンを削除');
    expect(dialog().getByText('ゲイシャは削除不可')).toBeTruthy();
    for (const name of ['コロンビア（非表示）', 'STANDARD']) {
      expect(dialog().getByText(name)).toBeTruthy();
    }
    expect(callsOf('deleteAddedIcon')).toHaveLength(0);
  });

  it('使っていないアイコンは、確認して削除する', async () => {
    const { callsOf } = await icons([/^モカ/, 'アイコンを削除'], {
      deleteAddedIcon: ({ id }) => ({ id }),
    });
    await pressIn(dialog(), '削除');
    expect(callsOf('deleteAddedIcon')[0]!.args).toEqual({ id: 'm', revision: 1 });
    heading('アイコン');
  });

  it('名前だけを変えるときは、今の画像をそのまま送る', async () => {
    const { callsOf } = await icons([/^モカ/]);
    expect(field('名前').value).toBe('モカ');
    input('名前', 'モカ2');
    await save();
    expect(callsOf('saveAddedIcon')[0]!.args).toMatchObject({
      id: 'm',
      fields: { name: 'モカ2', image: PNG },
    });
  });

  it('上限まで足すと、追加を押せない', async () => {
    const list = (count: number) =>
      Array.from({ length: count }, (_, i) => icon(`i${i}`, `名前${i}`));
    await icons([], { listAddedIcons: () => ({ icons: list(ADDED_ICON_LIMITS.count) }) });
    expect(text()).toContain('30件 / 30件');
    expect((button('追加') as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    await icons([], { listAddedIcons: () => ({ icons: list(ADDED_ICON_LIMITS.count - 1) }) });
    expect((button('追加') as HTMLButtonElement).disabled).toBe(false);
  });
});
