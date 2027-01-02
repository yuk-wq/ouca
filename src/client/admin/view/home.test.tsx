// #62
// @vitest-environment happy-dom
import { cleanup, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { loaderData } from '../../../../mock/admin/examples';
import {
  button,
  flush,
  home,
  network,
  preview,
  press,
  queryButton,
  reject,
  setup,
  text,
} from './testing/admin-harness';

afterEach(cleanup);
const row = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });

describe('所有アカウント認証が通らないとき', () => {
  const open = async () => {
    const view = setup({
      ops: { getHome: () => reject('NOT_OWNER') },
      version: network,
    });
    await flush();
    return view;
  };

  it('シナリオ: 所有アカウント認証が通らなければ、何も表示しない', async () => {
    await open();
    expect(screen.getByRole('heading').textContent).toBe(
      'このページを使えません。次のことを確認してください。',
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(text()).not.toContain('所有アカウント');
    expect(text()).not.toContain('@');
  });

  it('シナリオ: 案内に、複数のアカウントを使っている場合の開き方が含まれる', async () => {
    await open();
    expect(text()).toContain(
      'Google アカウントを複数使っている場合は、お店のスプレッドシートを持っているアカウントだけでログインしたブラウザ（PC なら管理画面用の Chrome のプロフィール）で開いてください',
    );
  });

  it('シナリオ: 案内に、LINE の中で開いた場合の対処が含まれる', async () => {
    await open();
    expect(text()).toContain('LINE の中で開いた場合は、Safari か Chrome で開き直してください');
  });

  it('途中で認証が通らなくなったときも、出していたデータを消して案内に替える', async () => {
    setup({
      ops: {
        getHome: () => home(),
        previewPublish: preview,
        listOrders: () => reject('NOT_OWNER'),
      },
    });
    await flush();
    await press(/^注文を見る/);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(queryButton('新規')).toBeNull();
  });

  it('初期設定が済んでいないときは、初期設定を案内する', async () => {
    setup({ ops: { getHome: () => reject('NOT_SET_UP') } });
    await flush();
    expect(text()).toContain('「OUCA ▸ 初期設定」を押してください。');
  });
});

describe('ホームの状態', () => {
  it('シナリオ: ホームに状態が出る', async () => {
    setup({
      ops: {
        getHome: () =>
          home({
            hasUnpublishedChanges: true,
            unpublishedCount: 5,
            newOrderCount: 4,
            weekOrderCount: 37,
            weekTotal: 98760,
          }),
      },
    });
    await flush();
    expect(row('受付の停止・再開').textContent).toContain('受付中');
    expect(text()).toContain('最終公開日時　11/21（土）9:00');
    expect(text()).toContain('未公開の変更 5件');
    expect(text()).toContain('新規注文が4件あります');
    expect(row('システム更新').textContent).toContain('v1.3.0');
    expect(text()).not.toContain('37');
    expect(text()).not.toContain('98,760');
  });

  it('停止中と、一度も公開していないときの札', async () => {
    setup({ ops: { getHome: () => home({ accepting: false }) } });
    await flush();
    expect(row('受付の停止・再開').textContent).toContain('停止中');
    cleanup();
    setup({ ops: { getHome: () => home({ accepting: null, publishedAt: null }) } });
    await flush();
    expect(row('受付の停止・再開').textContent).toContain('公開前');
    expect(text()).not.toContain('最終公開日時');
  });

  it('シナリオ: ホームの行が、業務の区分ごとに並ぶ', async () => {
    setup({ ops: { getHome: () => home() } });
    await flush();
    const sections = screen.getAllByRole('region').map((s) => [
      within(s).getByRole('heading').textContent,
      ...within(s)
        .getAllByRole('button')
        .map((b) => b.querySelector('[data-name]')?.textContent),
    ]);
    expect(sections).toEqual([
      ['お店の営業', '受付の停止・再開'],
      ['商品管理', '商品の共通設定', '豆の追加・編集'],
      ['注文管理', '注文を見る', '注文・アプリの設定', '集計・顧客管理'],
      ['システム', 'システム更新'],
    ]);
    expect(row('受付の停止・再開').textContent).toContain('受付中');
  });

  it('未公開の変更がなければ通知を出さず、件数を数えられないときは件数を出さない', async () => {
    setup({ ops: { getHome: () => home() } });
    await flush();
    expect(text()).not.toContain('未公開の変更');
    cleanup();
    setup({
      ops: { getHome: () => home({ hasUnpublishedChanges: true, unpublishedCount: null }) },
    });
    await flush();
    expect(text()).toContain('未公開の変更があります');
  });

  it('シナリオ: 直近7日に通知メールの送信の失敗が1件以上あるとき、警告の札が出る', async () => {
    setup({ ops: { getHome: () => home({ notifyFailures7d: 3 }) } });
    await flush();
    expect(row('注文・アプリの設定').textContent).toContain('送信失敗 3件');
  });

  it('シナリオ: 直近7日に通知メールの送信の失敗がなければ、警告の札は出ない', async () => {
    setup({ ops: { getHome: () => home({ notifyFailures7d: 0 }) } });
    await flush();
    expect(text()).not.toContain('送信失敗');
  });

  it('名寄せの確認待ちの札は、1件以上のときだけ出る', async () => {
    setup({ ops: { getHome: () => home({ pendingMergeCount: 5 }) } });
    await flush();
    expect(row('集計・顧客管理').textContent).toContain('確認待ち 5名');
    cleanup();
    setup({ ops: { getHome: () => home() } });
    await flush();
    expect(text()).not.toContain('確認待ち');
  });

  it('更新停止の札は、getSystemVersion の stoppedAt で出す。その呼び出しの失敗ではホームを止めない', async () => {
    const version = (stoppedAt: string | null) => () => ({
      ...loaderData.getSystemVersion,
      stoppedAt,
    });
    setup({ ops: { getHome: () => home() }, version: version('align') });
    await flush();
    expect(row('システム更新').textContent).toContain('更新停止');
    cleanup();
    setup({ ops: { getHome: () => home() }, version: version(null) });
    await flush();
    expect(text()).not.toContain('更新停止');
    cleanup();
    setup({ ops: { getHome: () => home() }, version: network });
    await flush();
    expect(row('受付の停止・再開').textContent).toContain('受付中');
    expect(text()).not.toContain('更新停止');
    expect(text()).not.toContain('読込失敗');
  });
});

describe('公開を押し直す案内', () => {
  it('シナリオ: 公開を押し直す必要があるとき、ホームに案内が出る', async () => {
    setup({
      ops: {
        getHome: () =>
          home({ needsRepublish: true, hasUnpublishedChanges: true, unpublishedCount: 2 }),
        previewPublish: () => preview({}, true),
      },
    });
    await flush();
    expect(text()).toContain('メニューの再公開が必要');
    expect(text()).toContain('未公開の変更も同時に公開されます');
    // 行き先が同じ通知を2つ並べない
    expect(screen.getAllByRole('button', { name: '変更内容を確認' })).toHaveLength(1);
    await press('変更内容を確認');
    expect(screen.getByRole('heading', { name: '変更内容の確認' })).toBeTruthy();
  });

  it('シナリオ: 公開を押し直す必要がないとき、ホームに案内は出ない', async () => {
    setup({ ops: { getHome: () => home({ needsRepublish: false }) } });
    await flush();
    expect(text()).not.toContain('再公開');
  });
});

describe('ホームの読み込みの失敗', () => {
  it('シナリオ: 公開中のメニューが壊れてホームを読めないときも、受付の停止・再開の画面を開ける', async () => {
    setup({ ops: { getHome: () => reject('FAILED') } });
    await flush();
    expect(text()).toContain('読込失敗');
    expect(row('受付の停止・再開').textContent).not.toContain('受付中');
    await press(/^受付の停止・再開/);
    expect(screen.getByRole('heading', { name: '受付の停止・再開' })).toBeTruthy();
  });

  it('「再読み込み」で読み直す', async () => {
    let fail = true;
    setup({ ops: { getHome: () => (fail ? network() : home()) } });
    await flush();
    expect(text()).toContain('通信エラー');
    fail = false;
    await press('再読み込み');
    expect(text()).not.toContain('読込失敗');
    expect(row('受付の停止・再開').textContent).toContain('受付中');
  });

  it('システムのバージョンが違うときは、ブラウザの再読み込みを促し、効かないボタンを出さない', async () => {
    setup({ ops: { getHome: () => reject('OUTDATED') } });
    await flush();
    expect(text()).toContain(
      'この画面のシステムが古くなっています。画面を再読み込みしてください。',
    );
    expect(queryButton('再読み込み')).toBeNull();
  });
});

it('ホームの「注文を確認」と各行から画面へ移り、「戻る」でホームを読み直す', async () => {
  const view = setup({ ops: { getHome: () => home({ newOrderCount: 1 }) } });
  await flush();
  await press('注文を確認');
  expect(screen.getByRole('heading', { name: '注文を見る' })).toBeTruthy();
  await press('戻る');
  for (const name of [
    '商品の共通設定',
    '豆の追加・編集',
    '注文・アプリの設定',
    '集計・顧客管理',
    'システム更新',
  ]) {
    await press(new RegExp(`^${name}`));
    expect(screen.getByRole('heading', { level: 1, name })).toBeTruthy();
    await press('戻る');
  }
  expect(button('注文を確認')).toBeTruthy();
  expect(view.callsOf('getHome')).toHaveLength(7);
});
