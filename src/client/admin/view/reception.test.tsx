// #63
// @vitest-environment happy-dom
import { cleanup, fireEvent, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import type { ReceptionState } from '../../../shared/admin-api';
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
  queryButton,
  reject,
  setup,
  text,
  type SetupOptions,
} from './testing/admin-harness';

afterEach(cleanup);

const open = (over: Partial<ReceptionState> = {}): ReceptionState => ({
  accepting: true,
  closedMessage: '休みます',
  notice: '',
  published: true,
  revisions: { accepting: 1, closedMessage: 1, notice: 1 },
  ...over,
});
const CLOSED = '停止中画面の案内文（停止中のみ）';
const NOTICE = 'アプリ上部に出す案内文（固定表示）';
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLTextAreaElement;
const input = (name: string, value: string) => fireEvent.input(field(name), { target: { value } });

/** 保存した値を覚えるサーバー。 */
async function start(initial: ReceptionState, ops: SetupOptions['ops'] = {}) {
  let now = initial;
  const view = setup({
    ops: {
      getHome: () => home(),
      getReception: () => now,
      saveReception: ({ values }) => (now = { ...now, ...values }),
      ...ops,
    },
  });
  await flush();
  await press(/^受付の停止・再開/);
  return view;
}

describe('受付の停止・再開', () => {
  it('シナリオ: 受付の停止は、確認のダイアログ1回で反映する', async () => {
    const { callsOf } = await start(open());
    await press('受付を停止');
    expect(callsOf('saveReception')).toHaveLength(0);
    expect(dialog().getByText('「休みます」')).toBeTruthy();
    expect(dialog().getByText('即時停止（メニューも非表示）')).toBeTruthy();
    await pressIn(dialog(), '受付を停止');
    expect(callsOf('saveReception')[0]!.args).toEqual({
      values: { accepting: false, closedMessage: '休みます', notice: '' },
      revisions: { accepting: 1, closedMessage: 1, notice: 1 },
    });
    expect(callsOf('publish')).toHaveLength(0);
    expect(screen.getByText('停止中')).toBeTruthy();
    expect(button('受付を再開')).toBeTruthy();
  });

  it('停止中画面の案内文が空なら、確認のダイアログに定型文を出す', async () => {
    await start(open({ closedMessage: '' }));
    await press('受付を停止');
    expect(dialog().getByText(/^「現在、ご注文の受付を停止しています/)).toBeTruthy();
  });

  it('シナリオ: 再開の確認に、残っている案内と未公開の変更の件数が出る', async () => {
    await start(open({ accepting: false, notice: '年末年始の休み' }), {
      getUnpublishedCount: () => ({ hasUnpublishedChanges: true, unpublishedCount: 5 }),
    });
    await press('受付を再開');
    expect(dialog().getByText('「年末年始の休み」')).toBeTruthy();
    expect(dialog().getByText('未公開の変更 5件は公開まで未反映')).toBeTruthy();
  });

  it.each([
    ['下書きに誤りがある', () => ({ hasUnpublishedChanges: true, unpublishedCount: null })],
    ['件数を読めない', network],
  ])(
    'シナリオ: 未公開の変更の件数を数えられないときも、再開の確認で知らせる（%s）',
    async (_name, getUnpublishedCount) => {
      await start(open({ accepting: false }), { getUnpublishedCount });
      await press('受付を再開');
      expect(dialog().getByText('未公開の変更は公開まで未反映')).toBeTruthy();
    },
  );

  it('未公開の変更がなければ、再開の確認に出さない', async () => {
    await start(open({ accepting: false }), {
      getUnpublishedCount: () => ({ hasUnpublishedChanges: false, unpublishedCount: 0 }),
    });
    await press('受付を再開');
    expect(dialog().queryByText(/未公開の変更/)).toBeNull();
  });

  it('シナリオ: 入力の途中で受付を停止すると、入力中の文も一緒に反映する', async () => {
    const { callsOf } = await start(open());
    input(CLOSED, '4日まで休みます');
    await press('受付を停止');
    expect(dialog().getByText('「4日まで休みます」')).toBeTruthy();
    await pressIn(dialog(), '受付を停止');
    expect(callsOf('saveReception')[0]!.args).toMatchObject({
      values: { accepting: false, closedMessage: '4日まで休みます' },
    });
  });

  it('シナリオ: 停止中画面の案内文とアプリ上部に出す案内文を、公開せずに反映できる', async () => {
    const { callsOf } = await start(open());
    input(CLOSED, '新しい文');
    input(NOTICE, '新しい案内');
    await press('反映');
    expect(callsOf('saveReception')[0]!.args).toMatchObject({
      values: { accepting: true, closedMessage: '新しい文', notice: '新しい案内' },
    });
    expect(callsOf('publish')).toHaveLength(0);
    expect(screen.getByText('受付中')).toBeTruthy();
    expect((button('反映') as HTMLButtonElement).disabled).toBe(true);
  });

  it('シナリオ: 案内文に変更がなければ、反映ボタンを押せない', async () => {
    await start(open());
    const apply = button('反映') as HTMLButtonElement;
    expect(apply.disabled).toBe(true);
    input(NOTICE, '案内');
    expect(apply.disabled).toBe(false);
    input(NOTICE, ' ');
    expect(apply.disabled).toBe(true);
  });

  it('シナリオ: 反映していない案内文があるときに戻ると、確認が出る', async () => {
    await start(open());
    input(NOTICE, '案内');
    await press('戻る');
    expect(dialog().getByText('未保存の変更あり')).toBeTruthy();
    await pressIn(dialog(), '編集を続ける');
    expect(field(NOTICE).value).toBe('案内');
    await press('戻る');
    await pressIn(dialog(), '破棄して戻る');
    expect(screen.getByRole('heading', { name: 'OUCA_ADMIN' })).toBeTruthy();
  });

  it('シナリオ: 案内文の反映に失敗しても、入力が残ってやり直せる', async () => {
    let fail = true;
    const { callsOf } = await start(open(), {
      saveReception: ({ values }) => (fail ? network() : open(values)),
    });
    input(NOTICE, '案内');
    await press('反映');
    expect(screen.getByRole('alert').textContent).toContain('案内文の反映失敗');
    expect(field(NOTICE).value).toBe('案内');
    fail = false;
    await press('反映');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(callsOf('saveReception')).toHaveLength(2);
  });

  it('シナリオ: 停止の応答が届かないときは、受付の状態を読み直して出す', async () => {
    let reads = 0;
    const { callsOf } = await start(open(), {
      getReception: () => {
        reads += 1;
        if (reads === 3) network();
        return open({ accepting: reads === 1 });
      },
      saveReception: network,
    });
    await press('受付を停止');
    await pressIn(dialog(), '受付を停止');
    expect(callsOf('getReception')).toHaveLength(2);
    expect(screen.getByText('停止中')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    // 読み直しにも失敗したときは、どちらとも出さない
    await press('受付を再開');
    await pressIn(dialog(), '受付を再開');
    expect(text()).toContain('受付状態を確認不可');
    for (const unclear of ['停止中', '受付中']) expect(screen.queryByText(unclear)).toBeNull();
    expect(text()).not.toContain('失敗');
    expect(queryButton('受付を再開')).toBeNull();
    await press('再読み込み');
    expect(screen.getByText('停止中')).toBeTruthy();
  });

  it('受付中のままなら、読み直した更新番号で停止をやり直せる', async () => {
    let revision = 1;
    const { callsOf } = await start(open(), {
      getReception: () => open({ revisions: { accepting: revision, closedMessage: 1, notice: 1 } }),
      saveReception: () => {
        revision = 2;
        return conflict;
      },
    });
    for (let i = 0; i < 2; i++) {
      await press('受付を停止');
      await pressIn(dialog(), '受付を停止');
      expect(screen.getByRole('alert').textContent).toContain('受付の停止失敗');
    }
    expect(callsOf('saveReception')[1]!.args).toMatchObject({ revisions: { accepting: 2 } });
  });

  it('ロックが取れないときは、読み直さずに失敗の帯を出す', async () => {
    const { callsOf } = await start(open(), { saveReception: () => reject('BUSY') });
    await press('受付を停止');
    await pressIn(dialog(), '受付を停止');
    expect(screen.getByRole('alert').textContent).toContain('ほかの操作の処理中です');
    expect(callsOf('getReception')).toHaveLength(1);
  });

  it('案内文を空に直したら、停止と再開の確認に空の引用を出さない', async () => {
    await start(open({ notice: '年末の案内' }));
    input(NOTICE, '');
    await press('受付を停止');
    expect(dialog().queryByText('「」')).toBeNull();
    expect(dialog().queryByText(/アプリ上部に出す案内文/)).toBeNull();
    await pressIn(dialog(), '受付を停止');
    await press('受付を再開');
    expect(dialog().queryByText('「」')).toBeNull();
  });

  it('停止中に案内文を空に直して再開するときも、空の引用を出さない', async () => {
    await start(open({ accepting: false, notice: '年末の案内' }));
    input(NOTICE, '');
    await press('受付を再開');
    expect(dialog().queryByText('「」')).toBeNull();
  });

  it('反映中は、画面を離れる操作と入力を止める', async () => {
    const wait = deferred<ReceptionState>();
    await start(open(), { saveReception: () => wait.promise });
    input(NOTICE, '案内');
    await press('反映');
    expect((button('戻る') as HTMLButtonElement).disabled).toBe(true);
    expect(field(NOTICE).closest('fieldset')!.disabled).toBe(true);
    wait.resolve(open({ notice: '案内' }));
    await flush();
    expect((button('戻る') as HTMLButtonElement).disabled).toBe(false);
  });

  it('一度も公開していなければ、札を「公開前」にし、案内文の反映だけを行える', async () => {
    const { callsOf } = await start(open({ published: false }));
    expect(screen.getByText('公開前')).toBeTruthy();
    expect(queryButton(/^受付を/)).toBeNull();
    input(NOTICE, '案内');
    await press('反映');
    expect(callsOf('saveReception')).toHaveLength(1);
  });
});
