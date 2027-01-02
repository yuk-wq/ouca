// #62
// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { moduleData, rejections } from '../../../../mock/admin/examples';
import type { PublishChanges } from '../../../shared/admin-api';
import type { ValidationError } from '../../../shared/types';
import {
  button,
  deferred,
  flush,
  home,
  invalid,
  network,
  press,
  preview,
  queryButton,
  reject,
  setup,
  text,
  type SetupOptions,
} from './testing/admin-harness';

afterEach(cleanup);

const changed = { state: 'changed' as const, renamedFrom: null, prices: [], fields: [] };
const ONE: Partial<PublishChanges> = {
  count: 1,
  products: [{ id: 'k', name: 'ケニア', state: 'shown' }],
};
const displayError: ValidationError = {
  tab: '区分け',
  places: [{ row: 4, rowId: 'r1' }],
  column: 'から',
  message: '区分け 4行目『浅め』からが空です',
  target: '表示設定',
  content: '区分け 4行目『浅め』からが空です',
};

async function open(ops: SetupOptions['ops'] = {}) {
  const view = setup({
    ops: {
      getHome: () => home({ hasUnpublishedChanges: true, unpublishedCount: 1 }),
      previewPublish: () => preview(ONE),
      ...ops,
    },
  });
  await flush();
  await press('変更内容を確認');
  return view;
}
const atHome = () => screen.queryByRole('heading', { name: 'OUCA_ADMIN' }) !== null;

describe('変更内容の確認', () => {
  it('シナリオ: 公開の前に変更点が出る', async () => {
    const view = await open({
      previewPublish: () =>
        preview({
          count: 2,
          products: ONE.products,
          deliveries: [
            {
              ...changed,
              id: 'd1',
              name: '郵送',
              prices: [{ kind: 'fee', before: 300, after: 400 }],
            },
          ],
        }),
    });
    const sections = screen.getAllByRole('region').map((s) => s.textContent);
    expect(sections[0]).toBe('商品管理1件ケニア表示する');
    expect(sections[1]).toBe('注文管理1件受け取り方法 郵送送料 300円 → 400円');
    expect(view.callsOf('publish')).toHaveLength(0);
    await press('2件の変更を公開');
    expect(view.callsOf('publish')[0]!.args).toEqual({ draftHash: 'hash-1' });
    expect(atHome()).toBe(true);
    expect(text()).toContain('注文アプリに公開しました');
  });

  it('公開中は「公開中」にして、行と戻るを押せなくする', async () => {
    const reply = deferred<typeof moduleData.publish>();
    await open({ publish: () => reply.promise });
    await press('1件の変更を公開');
    for (const name of ['公開中', '戻る', /^ケニア/, 'プレビュー']) {
      expect(button(name)).toHaveProperty('disabled', true);
    }
    reply.resolve(moduleData.publish);
    await flush();
    expect(atHome()).toBe(true);
  });

  it('シナリオ: 変更内容の確認の行を押すと、直す画面へ移る', async () => {
    const view = await open({
      previewPublish: () =>
        preview({
          count: 3,
          products: [
            {
              id: 'b7k2m9q4x',
              name: 'ケニア',
              state: 'changed',
              soldOut: null,
              isNew: null,
              price: null,
              fields: ['説明文'],
            },
          ],
          deliveries: [
            {
              ...changed,
              id: 'd4j7n1q6r',
              name: '手渡し',
              prices: [{ kind: 'fee', before: 300, after: 400 }],
            },
          ],
          orderChoices: [{ name: '挽き方', values: [], reordered: true }],
        }),
    });
    for (const [row, screenName, target] of [
      [/^ケニア/, '豆を編集', 'ケニア'],
      [/^受け取り方法 手渡し/, '受け取り方法を編集', '手渡し'],
      [/^注文時の選択肢 挽き方/, '選択肢を編集', '挽き方'],
    ] as const) {
      const before = view.callsOf('previewPublish').length;
      await press(row);
      expect(screen.getByRole('heading', { level: 1, name: screenName })).toBeTruthy();
      // 一覧を挟まず、対象を指定して開く
      expect(screen.getByDisplayValue(target)).toBeTruthy();
      await press('閉じる');
      expect(screen.getByRole('heading', { name: '変更内容の確認' })).toBeTruthy();
      expect(view.callsOf('previewPublish')).toHaveLength(before + 1);
    }
  });

  it('シナリオ: 表示設定の変更と誤りの行は押せない', async () => {
    await open({ previewPublish: () => preview({ count: 1, display: ['区分け'] }) });
    expect(text()).toContain('表示設定区分けを変更');
    expect(queryButton(/表示設定/)).toBeNull();
    cleanup();
    await open({ previewPublish: () => invalid(displayError) });
    expect(text()).toContain('区分け 4行目『浅め』からが空です');
    expect(queryButton(/表示設定/)).toBeNull();
  });

  it('シナリオ: 初めて公開するとき、注文の受付が始まることが出る', async () => {
    await open({
      previewPublish: () => preview({ ...ONE, firstPublish: true, startsAccepting: true }),
    });
    expect(text()).toContain('公開すると注文の受付を始めます');
    expect(button('1件の変更を公開')).toBeTruthy();
    cleanup();
    await open({ previewPublish: () => preview({ ...ONE, firstPublish: true }) });
    expect(text()).not.toContain('公開すると注文の受付を始めます');
  });

  it('変更が0件なら空の案内だけを出す', async () => {
    await open({ previewPublish: () => preview() });
    expect(text()).toContain('未公開の変更はありません');
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      '戻る',
    ]);
  });

  it('変更が0件で公開を押し直す必要があるときは、「公開し直す」で公開できる', async () => {
    const view = await open({ previewPublish: () => preview({}, true, 'hash-9') });
    expect(text()).toContain('メニューの再公開が必要です');
    expect(text()).not.toContain('未公開の変更はありません');
    expect(queryButton('プレビュー')).toBeNull();
    await press('公開し直す');
    expect(view.callsOf('publish')[0]!.args).toEqual({ draftHash: 'hash-9' });
    expect(atHome()).toBe(true);
  });

  it('読み込みに失敗したら、読み直せる', async () => {
    let fail = true;
    await open({ previewPublish: () => (fail ? reject('BUSY') : preview(ONE)) });
    expect(text()).toContain('読込失敗');
    expect(text()).toContain('ほかの操作の処理中です');
    fail = false;
    await press('再読み込み');
    expect(button('1件の変更を公開')).toBeTruthy();
  });
});

describe('誤りの一覧', () => {
  it('シナリオ: 誤りがあれば、一覧が出て、押すと入力欄へ移る', async () => {
    const bean = (rejections.INVALID[0] as { errors: ValidationError[] }).errors[0]!;
    await open({ previewPublish: () => invalid(displayError, bean) });
    expect(text()).toContain('公開できません。誤りが2件あります。');
    const sections = screen.getAllByRole('region');
    expect(within(sections[0]!).getByRole('heading').textContent).toBe('商品管理');
    expect(sections[0]!.textContent).toContain('ケニア焙煎度が空です');
    expect(within(sections[1]!).getByRole('heading').textContent).toBe('注文管理');
    expect(queryButton('プレビュー')).toBeNull();
    expect(queryButton(/公開$/)).toBeNull();
    await press(/^ケニア/);
    expect(screen.getByRole('heading', { level: 1, name: '豆を編集' })).toBeTruthy();
    expect(screen.getByRole('group', { name: '焙煎度' }).contains(document.activeElement)).toBe(
      true,
    );
  });

  it('公開の呼び出しで誤りが見つかったときも、一覧に切り替える', async () => {
    await open({ publish: () => rejections.INVALID[0]! });
    await press('1件の変更を公開');
    expect(text()).toContain('公開できません。誤りが1件あります。');
  });
});

describe('公開の失敗', () => {
  it('シナリオ: 変更点の確認の後に下書きが変わっていたときは、公開されない', async () => {
    let n = 0;
    const view = await open({
      previewPublish: () => preview(ONE, false, `hash-${(n += 1)}`),
      publish: ({ draftHash }) =>
        draftHash === 'hash-1' ? reject('DRAFT_CHANGED') : moduleData.publish,
    });
    await press('1件の変更を公開');
    expect(screen.getByRole('alert').textContent).toBe(
      '公開失敗確認の後に変更があったため、内容を更新しました',
    );
    await press('1件の変更を公開');
    expect(view.callsOf('publish').map((c) => c.args)).toEqual([
      { draftHash: 'hash-1' },
      { draftHash: 'hash-2' },
    ]);
    expect(atHome()).toBe(true);
  });

  it('下書きが変わり、読み直しにも失敗したら、古い確認のままでは公開させない', async () => {
    let n = 0;
    await open({
      previewPublish: () => ((n += 1) === 1 ? preview(ONE) : network()),
      publish: () => reject('DRAFT_CHANGED'),
    });
    await press('1件の変更を公開');
    expect(text()).toContain('読込失敗');
    expect(queryButton(/公開$/)).toBeNull();
    expect(button('再読み込み')).toBeTruthy();
  });

  it('下書きが変わり、読み直した変更が0件なら、帯を出さずに空の案内に替える', async () => {
    let n = 0;
    await open({
      previewPublish: () => ((n += 1) === 1 ? preview(ONE) : preview()),
      publish: () => reject('DRAFT_CHANGED'),
    });
    await press('1件の変更を公開');
    expect(text()).toContain('未公開の変更はありません');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['変更が0件なら、公開が済んでいたとみなす', () => preview(), true],
    ['変更が残っていれば、失敗の帯を出す', () => preview(ONE), false],
    ['公開し直す必要が残っていれば、失敗の帯を出す', () => preview({}, true), false],
    ['読み直しにも失敗したら、失敗の帯を出す', network, false],
  ])('応答が届かないときは読み直し、%s', async (_name, second, done) => {
    let n = 0;
    await open({
      previewPublish: () => ((n += 1) === 1 ? preview(ONE) : second()),
      publish: network,
    });
    await press('1件の変更を公開');
    expect(atHome()).toBe(done);
    if (done) expect(text()).toContain('注文アプリに公開しました');
    else expect(screen.getByRole('alert').textContent).toBe('公開失敗通信エラー');
  });

  it.each([
    ['BUSY', 'ほかの操作の処理中です。少し待ってから、もう一度公開してください'],
    ['FAILED', 'もう一度公開してください。続くときは、開発者に連絡してください'],
  ] as const)('%s のときは帯を出し、下部のボタンでやり直せる', async (code, message) => {
    let fail = true;
    await open({ publish: () => (fail ? reject(code) : moduleData.publish) });
    await press('1件の変更を公開');
    expect(screen.getByRole('alert').textContent).toBe(`公開失敗${message}`);
    fail = false;
    await press('1件の変更を公開');
    expect(atHome()).toBe(true);
  });
});
