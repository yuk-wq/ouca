// #62
// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { rejections } from '../../../../mock/admin/examples';
import {
  button,
  conflict,
  deferred,
  dialog,
  flush,
  home,
  network,
  press,
  pressIn,
  product,
  products,
  queryButton,
  reject,
  setup,
  text,
  type SetupOptions,
} from './testing/admin-harness';

afterEach(cleanup);

const LIST = [
  product('k', 'ケニア', { category: 'SPECIAL' }),
  product('b', 'ブラジル'),
  product('c', 'コロンビア', { visible: false }),
];
const saved = { id: 'k', revision: 2, rewrittenTabs: [] };

async function open(ops: SetupOptions['ops'] = {}) {
  const view = setup({
    ops: {
      getHome: () => home(),
      listProducts: () => products(LIST),
      setProductFlags: () => saved,
      getUnpublishedCount: () => ({ hasUnpublishedChanges: true, unpublishedCount: 1 }),
      ...ops,
    },
  });
  await flush();
  await press(/^豆の追加・編集/);
  return view;
}
const bean = (name: string) => within(screen.getByRole('article', { name }));
const group = (name: string) => within(screen.getByRole('region', { name }));
const names = (name: string) =>
  group(name)
    .queryAllByRole('article')
    .map((a) => a.getAttribute('aria-label'));
const toggle = async (beanName: string, label: string) => {
  fireEvent.click(bean(beanName).getByRole('checkbox', { name: label }));
  await flush();
};
const checked = (beanName: string, label: string) =>
  (bean(beanName).getByRole('checkbox', { name: label }) as HTMLInputElement).checked;

describe('豆の一覧', () => {
  it('シナリオ: 豆の一覧に、すべての豆が2つの区分に分かれて出る', async () => {
    await open();
    expect(names('メニューに表示')).toEqual(['ブラジル', 'ケニア']);
    expect(names('非表示')).toEqual(['コロンビア']);
    expect(group('メニューに表示').getByRole('heading').textContent).toContain('2件');
    expect(group('非表示').getByRole('heading').textContent).toContain('1件');
    expect(bean('ケニア').getByText(/SPECIAL.100g 600円/)).toBeTruthy();
  });

  it('0件のときは、空の案内と「豆を追加」を出し、「選択」を出さない', async () => {
    await open({ listProducts: () => products([]) });
    expect(text()).toContain('豆はまだ登録されていません');
    expect(screen.getAllByRole('button', { name: '豆を追加' })).toHaveLength(1);
    expect(queryButton('選択')).toBeNull();
    expect(button(/^商品の共通設定/)).toBeTruthy();
  });

  it('未公開の変更の通知は件数を出し、「ホームに戻る」でホームへ移る', async () => {
    await open({ listProducts: () => products(LIST, 5) });
    expect(text()).toContain('未公開の変更 5件');
    await press('ホームに戻る');
    expect(screen.getByRole('heading', { name: 'OUCA_ADMIN' })).toBeTruthy();
  });

  it('読み込みに失敗したら、読み直せる', async () => {
    let fail = true;
    await open({ listProducts: () => (fail ? network() : products(LIST)) });
    expect(text()).toContain('読込失敗');
    fail = false;
    await press('再読み込み');
    expect(names('メニューに表示')).toHaveLength(2);
  });
});

describe('表示、売り切れ、NEW の切り替え', () => {
  it('シナリオ: 豆の表示を切り替えると、保存中、保存済みの順に出る', async () => {
    const reply = deferred<typeof saved>();
    const view = await open({ setProductFlags: () => reply.promise });
    await toggle('ケニア', '表示');
    expect(view.callsOf('setProductFlags')[0]!.args).toEqual({
      id: 'k',
      revision: 1,
      flags: { visible: false },
    });
    expect(bean('ケニア').getByRole('status').textContent).toBe('保存中');
    expect(bean('ケニア').getByRole('checkbox', { name: '売り切れ' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(bean('ブラジル').getByRole('checkbox', { name: '売り切れ' })).toHaveProperty(
      'disabled',
      false,
    );
    expect(button('ホームに戻る')).toHaveProperty('disabled', true);
    reply.resolve(saved);
    await flush();
    expect(bean('ケニア').getByRole('status').textContent).toBe('保存済み');
    // 切り替えた後の区分へ移り、件数と合う
    expect(names('非表示')).toEqual(['コロンビア', 'ケニア']);
    expect(group('非表示').getByRole('heading').textContent).toContain('2件');
    expect(text()).toContain('未公開の変更 1件');
  });

  it('続けて切り替えるときは、保存が返した更新番号を送る', async () => {
    const view = await open();
    await toggle('ケニア', '売り切れ');
    await toggle('ケニア', 'NEW');
    expect(view.callsOf('setProductFlags').map((c) => c.args)).toEqual([
      { id: 'k', revision: 1, flags: { soldOut: true } },
      { id: 'k', revision: 2, flags: { isNew: true } },
    ]);
  });

  it('シナリオ: 保存に失敗したら、どの切り替えが保存されていないかを出し、やり直せる', async () => {
    let fail = true;
    const view = await open({ setProductFlags: () => (fail ? network() : saved) });
    await toggle('ケニア', '売り切れ');
    const band = within(bean('ケニア').getByRole('alert'));
    expect(band.getByText('売り切れの保存失敗')).toBeTruthy();
    expect(band.getByText('通信エラー')).toBeTruthy();
    expect(bean('ブラジル').queryByRole('alert')).toBeNull();
    fail = false;
    await pressIn(band, '再保存');
    expect(view.callsOf('setProductFlags')[1]!.args).toEqual({
      id: 'k',
      revision: 1,
      flags: { soldOut: true },
    });
    expect(bean('ケニア').queryByRole('alert')).toBeNull();
    expect(checked('ケニア', '売り切れ')).toBe(true);
  });

  describe('シナリオアウトライン: 保存が拒否されたときは、上書きせずに理由を知らせる', () => {
    it.each([
      ['先に別の保存があった', conflict, '他端末で更新済み', '再読み込み'],
      [
        'ロックが取れない',
        reject('BUSY'),
        'ほかの操作の処理中です。少し待ってから、もう一度保存してください',
        '再保存',
      ],
      [
        'システムのバージョンが違う',
        reject('OUTDATED'),
        'この画面のシステムが古くなっています。画面を再読み込みしてください。',
        null,
      ],
      [
        '操作を完了できなかった',
        reject('FAILED'),
        '操作を完了できませんでした。画面を再読み込みして、もう一度操作してください。解決しないときは、開発者に連絡してください。',
        '再読み込み',
      ],
    ])('%s', async (_name, rejection, message, action) => {
      const view = await open({ setProductFlags: () => rejection });
      await toggle('ケニア', '売り切れ');
      const band = within(bean('ケニア').getByRole('alert'));
      expect(band.getByText(message)).toBeTruthy();
      expect(band.queryAllByRole('button').map((b) => b.textContent)).toEqual(
        action ? [action] : [],
      );
      expect(view.callsOf('setProductFlags')).toHaveLength(1);
      if (action === '再読み込み') {
        await pressIn(band, '再読み込み');
        expect(view.callsOf('listProducts')).toHaveLength(2);
        expect(checked('ケニア', '売り切れ')).toBe(false);
      }
    });
  });

  it('段階評価の値が空の豆は、切り替えを戻して理由と「豆を編集」を出す', async () => {
    await open({ setProductFlags: () => rejections.INVALID[0]! });
    await toggle('コロンビア', '表示');
    expect(names('非表示')).toEqual(['コロンビア']);
    expect(checked('コロンビア', '表示')).toBe(false);
    expect(bean('コロンビア').getByRole('alert').textContent).toContain('焙煎度が空です');
    await pressIn(bean('コロンビア'), '豆を編集');
    expect(screen.getByRole('heading', { name: '豆を編集' })).toBeTruthy();
    expect(screen.getByDisplayValue('コロンビア')).toBeTruthy();
    expect(screen.getByRole('group', { name: '焙煎度' }).contains(document.activeElement)).toBe(
      true,
    );
  });

  it('保存先の行がないときは「再読み込み」を出す', async () => {
    await open({ setProductFlags: () => rejections.INVALID[1]! });
    await toggle('ケニア', 'NEW');
    expect(bean('ケニア').getByRole('button', { name: '再読み込み' })).toBeTruthy();
    expect(bean('ケニア').queryByRole('button', { name: '豆を編集' })).toBeNull();
  });
});

describe('保存と、ほかの操作の重なり', () => {
  it('保存中は画面を離れられず、失敗を見落とさない', async () => {
    const reply = deferred<ReturnType<typeof reject>>();
    await open({ setProductFlags: () => reply.promise });
    await toggle('ケニア', '売り切れ');
    for (const name of [
      '戻る',
      '選択',
      '豆を追加',
      'ブラジルを編集',
      'ケニアを編集',
      /^商品の共通設定/,
      'ホームに戻る',
    ]) {
      expect(button(name), String(name)).toHaveProperty('disabled', true);
    }
    reply.resolve(reject('BUSY'));
    await flush();
    expect(bean('ケニア').getByRole('alert')).toBeTruthy();
    expect(button('戻る')).toHaveProperty('disabled', false);
  });

  it('ほかの豆の保存中は、失敗の帯の「再読み込み」と「豆を編集」を押せない', async () => {
    const reply = deferred<typeof saved>();
    const view = await open({
      setProductFlags: ({ id }) =>
        id === 'k' ? conflict : id === 'c' ? rejections.INVALID[0]! : reply.promise,
    });
    await toggle('ケニア', '売り切れ');
    await toggle('コロンビア', '表示');
    await toggle('ブラジル', '売り切れ');
    await pressIn(bean('ケニア'), '再読み込み');
    expect(view.callsOf('listProducts')).toHaveLength(1);
    expect(bean('コロンビア').getByRole('button', { name: '豆を編集' })).toHaveProperty(
      'disabled',
      true,
    );
    reply.resolve({ ...saved, id: 'b' });
    await flush();
    await pressIn(bean('ケニア'), '再読み込み');
    expect(view.callsOf('listProducts')).toHaveLength(2);
  });

  it('保存に失敗した切り替えは、次の切り替えと一緒に送る', async () => {
    let fail = true;
    const view = await open({ setProductFlags: () => (fail ? network() : saved) });
    await toggle('ケニア', '売り切れ');
    fail = false;
    await toggle('ケニア', 'NEW');
    expect(view.callsOf('setProductFlags')[1]!.args).toEqual({
      id: 'k',
      revision: 1,
      flags: { soldOut: true, isNew: true },
    });
  });

  it('保存の後に件数を読めなければ、件数のない通知を出す', async () => {
    await open({ getUnpublishedCount: network });
    await toggle('ケニア', '売り切れ');
    expect(text()).toContain('未公開の変更があります');
  });

  it('遅れて届いた前の件数で、新しい件数を上書きしない', async () => {
    const slow = deferred<{ hasUnpublishedChanges: boolean; unpublishedCount: number }>();
    let n = 0;
    await open({
      getUnpublishedCount: () =>
        (n += 1) === 1 ? slow.promise : { hasUnpublishedChanges: true, unpublishedCount: 2 },
    });
    await toggle('ケニア', '売り切れ');
    await toggle('ブラジル', '売り切れ');
    slow.resolve({ hasUnpublishedChanges: true, unpublishedCount: 1 });
    await flush();
    expect(text()).toContain('未公開の変更 2件');
  });
});

describe('選択モードと削除', () => {
  const select = (name: string) =>
    fireEvent.click(screen.getByRole('checkbox', { name: `${name}を選択` }));

  it('シナリオ: もう扱わない豆を、選んで削除できる', async () => {
    let list = LIST;
    const view = await open({
      listProducts: () => products(list),
      deleteProducts: ({ targets }) => {
        list = list.filter((p) => !targets.some((t) => t.id === p.id));
        return { ids: targets.map((t) => t.id) };
      },
    });
    await press('選択');
    expect(screen.getByRole('heading', { name: '0件を選択中' })).toBeTruthy();
    expect(button('0件を削除')).toHaveProperty('disabled', true);
    // 選んでいる間は、ほかの画面への導線を出さない
    for (const name of ['戻る', '豆を追加', /^商品の共通設定/, 'ホームに戻る']) {
      expect(queryButton(name)).toBeNull();
    }
    select('ケニア');
    select('コロンビア');
    await press('2件を削除');
    expect(dialog().getByText('2件の豆を削除しますか？')).toBeTruthy();
    expect(
      dialog()
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['ケニア', 'コロンビア']);
    expect(view.callsOf('deleteProducts')).toHaveLength(0);
    await pressIn(dialog(), '2件を削除');
    expect(view.callsOf('deleteProducts')[0]!.args).toEqual({
      targets: [
        { id: 'k', revision: 1 },
        { id: 'c', revision: 1 },
      ],
    });
    expect(names('メニューに表示')).toEqual(['ブラジル']);
    expect(names('非表示')).toEqual([]);
    expect(queryButton('選択')).not.toBeNull();
  });

  it('確認でキャンセルすると消さず、選択を残す。選択モードのキャンセルで一覧に戻る', async () => {
    const view = await open();
    await press('選択');
    select('ケニア');
    await press('1件を削除');
    await pressIn(dialog(), 'キャンセル');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('heading', { name: '1件を選択中' })).toBeTruthy();
    await press('キャンセル');
    expect(screen.getByRole('heading', { name: '豆の追加・編集' })).toBeTruthy();
    expect(view.callsOf('deleteProducts')).toHaveLength(0);
  });

  it('ロックが取れないときは選択を残してやり直せ、ほかの失敗は読み直しを促す', async () => {
    let reply: 'busy' | 'network' = 'busy';
    await open({ deleteProducts: () => (reply === 'busy' ? reject('BUSY') : network()) });
    await press('選択');
    select('ケニア');
    await press('1件を削除');
    await pressIn(dialog(), '1件を削除');
    expect(screen.getByRole('alert').textContent).toBe(
      '削除失敗ほかの操作の処理中です。少し待ってから、もう一度削除してください',
    );
    expect(button('1件を削除')).toHaveProperty('disabled', false);
    reply = 'network';
    await press('1件を削除');
    await pressIn(dialog(), '1件を削除');
    expect(screen.getByRole('alert').textContent).toContain('通信エラー');
    await press('再読み込み');
    expect(names('メニューに表示')).toHaveLength(2);
  });
});

it('「豆を追加」と豆の行で、豆の編集へ移り、戻ると一覧を読み直す', async () => {
  const view = await open();
  await press('豆を追加');
  await press('閉じる');
  await pressIn(bean('ケニア'), 'ケニアを編集');
  expect(screen.getByDisplayValue('ケニア')).toBeTruthy();
  const reads = view.callsOf('listProducts').length;
  await press('閉じる');
  expect(view.callsOf('listProducts')).toHaveLength(reads + 1);
});
