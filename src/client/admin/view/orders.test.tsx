// #62
// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, within } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import type { ModuleOpMap } from '../../../shared/admin-api';
import {
  deferred,
  dialog,
  flush,
  home,
  network,
  order,
  orders,
  press,
  pressIn,
  queryButton,
  reject,
  setup,
  text,
  type SetupOptions,
} from './testing/admin-harness';

afterEach(cleanup);

type ListArgs = ModuleOpMap['listOrders']['args'];
type ListData = ModuleOpMap['listOrders']['data'];

async function open(
  list: ListData | ((args: ListArgs) => ListData),
  ops: SetupOptions['ops'] = {},
) {
  const view = setup({
    ops: {
      getHome: () => home(),
      listOrders: (args) => (typeof list === 'function' ? list(args) : list),
      setOrderStatus: (args) => args,
      setOrderPayment: (args) => args,
      ...ops,
    },
  });
  await flush();
  await press(/^注文を見る/);
  return view;
}
const card = (orderNo: string) =>
  within(screen.getByRole('article', { name: new RegExp(orderNo) }));
const tab = (name: string) =>
  within(screen.getByRole('group', { name: '絞り込み' })).getByRole('button', {
    name: new RegExp(`^${name}`),
  });
const pressTab = async (name: string) => {
  fireEvent.click(tab(name));
  await flush();
};
const payment = (orderNo: string) =>
  card(orderNo).getByRole('checkbox', { name: '入金を確認' }) as HTMLInputElement;
const cardNos = () =>
  screen.queryAllByRole('article').map((a) => a.getAttribute('aria-label')?.split(' ').at(-1));

describe('注文の状態', () => {
  it('シナリオ: 注文の一覧で、状態を変えられる', async () => {
    const view = await open(orders([order('1'), order('2')]));
    expect(tab('新規').textContent).toBe('新規2');
    await pressIn(card('1'), '発送・手渡しを完了');
    expect(view.callsOf('setOrderStatus')[0]!.args).toEqual({ orderNo: '1', status: '完了' });
    expect(card('1').getByText('完了')).toBeTruthy();
    expect(tab('新規').textContent).toBe('新規1');
    await pressIn(card('1'), '新規に戻す');
    expect(view.callsOf('setOrderStatus')[1]!.args).toEqual({ orderNo: '1', status: '新規' });
    expect(card('1').getByRole('button', { name: '発送・手渡しを完了' })).toBeTruthy();
    expect(tab('新規').textContent).toBe('新規2');
  });

  it('シナリオ: 注文をキャンセルする前に、確認が出る', async () => {
    const view = await open(orders([order('1', { name: '佐藤', total: 3600 })]));
    await pressIn(card('1'), '注文をキャンセル');
    expect(dialog().getByText('注文をキャンセルしますか')).toBeTruthy();
    expect(dialog().getByText('佐藤（1）')).toBeTruthy();
    expect(dialog().getByText('合計 3,600円')).toBeTruthy();
    expect(dialog().getByText('自動通知なし')).toBeTruthy();
    expect(dialog().queryByText('入金確認済み（要返金確認）')).toBeNull();
    await pressIn(dialog(), '閉じる');
    expect(view.callsOf('setOrderStatus')).toHaveLength(0);
    expect(card('1').getByRole('button', { name: '発送・手渡しを完了' })).toBeTruthy();
    await pressIn(card('1'), '注文をキャンセル');
    await pressIn(dialog(), '注文をキャンセル');
    expect(view.callsOf('setOrderStatus')[0]!.args).toEqual({ orderNo: '1', status: 'キャンセル' });
    expect(card('1').getByText('キャンセル')).toBeTruthy();
  });

  it('シナリオ: 入金を確認済みの注文をキャンセルするときは、返金の確認も促す', async () => {
    await open(orders([order('1', { paymentConfirmed: true })]));
    await pressIn(card('1'), '注文をキャンセル');
    expect(dialog().getByText('入金確認済み（要返金確認）')).toBeTruthy();
  });

  it('シナリオ: 入金の確認を、状態と別に記録し、取り消せる', async () => {
    const view = await open(orders([order('1')]));
    fireEvent.click(payment('1'));
    await flush();
    expect(payment('1').checked).toBe(true);
    expect(card('1').getByRole('button', { name: '発送・手渡しを完了' })).toBeTruthy();
    fireEvent.click(payment('1'));
    await flush();
    expect(payment('1').checked).toBe(false);
    expect(view.callsOf('setOrderPayment').map((c) => c.args)).toEqual([
      { orderNo: '1', paymentConfirmed: true },
      { orderNo: '1', paymentConfirmed: false },
    ]);
    expect(view.callsOf('setOrderStatus')).toHaveLength(0);
  });

  it('キャンセルの注文は、入金の確認を変えられず、確認済みならそのことだけを出す', async () => {
    await open(
      orders([
        order('1', { status: 'キャンセル', paymentConfirmed: true }),
        order('2', { status: 'キャンセル' }),
      ]),
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(card('1').getByText('入金確認済み')).toBeTruthy();
    expect(card('2').queryByText('入金確認済み')).toBeNull();
  });

  it('保存中は、そのカードだけを押せなくする', async () => {
    const reply = deferred<ModuleOpMap['setOrderStatus']['data']>();
    await open(orders([order('1'), order('2')]), { setOrderStatus: () => reply.promise });
    await pressIn(card('1'), '発送・手渡しを完了');
    expect(card('1').getByRole('status').textContent).toBe('保存中');
    expect(payment('1').disabled).toBe(true);
    expect(card('1').getByRole('button', { name: '注文をキャンセル' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(payment('2').disabled).toBe(false);
    reply.resolve({ orderNo: '1', status: '完了' });
    await flush();
    expect(card('1').getByText('完了')).toBeTruthy();
  });
});

describe('保存と、ほかの操作の重なり', () => {
  it('保存中は画面を離れられず、失敗を見落とさない', async () => {
    const reply = deferred<ReturnType<typeof reject>>();
    await open(orders([order('1')]), { setOrderStatus: () => reply.promise });
    await pressIn(card('1'), '発送・手渡しを完了');
    const back = screen.getByRole('button', { name: '戻る' });
    expect(back).toHaveProperty('disabled', true);
    expect(tab('完了')).toHaveProperty('disabled', true);
    reply.resolve(reject('BUSY'));
    await flush();
    expect(card('1').getByRole('alert')).toBeTruthy();
    expect(back).toHaveProperty('disabled', false);
  });

  it('ほかの注文の保存中は読み直せず、「新規」の件数を二重に引かない', async () => {
    const reply = deferred<ModuleOpMap['setOrderStatus']['data']>();
    const view = await open(orders([order('1'), order('2'), order('3')]), {
      setOrderStatus: ({ orderNo }) => (orderNo === '1' ? reject('FAILED') : reply.promise),
    });
    await pressIn(card('1'), '発送・手渡しを完了');
    await pressIn(card('2'), '発送・手渡しを完了');
    await pressIn(card('1'), '再読み込み');
    expect(view.callsOf('listOrders')).toHaveLength(1);
    reply.resolve({ orderNo: '2', status: '完了' });
    await flush();
    expect(tab('新規').textContent).toBe('新規2');
    await pressIn(card('1'), '再読み込み');
    expect(view.callsOf('listOrders')).toHaveLength(2);
  });
});

describe('保存の失敗', () => {
  const complete = () => pressIn(card('1'), '発送・手渡しを完了');

  it.each([
    ['完了への変更失敗', complete],
    [
      'キャンセル失敗',
      async () => {
        await pressIn(card('1'), '注文をキャンセル');
        await pressIn(dialog(), '注文をキャンセル');
      },
    ],
    [
      '入金確認の保存失敗',
      async () => {
        fireEvent.click(payment('1'));
        await flush();
      },
    ],
  ])('%s: カードの中に帯を出し、「再保存」でやり直せる', async (title, act) => {
    let fail = true;
    await open(orders([order('1'), order('2')]), {
      setOrderStatus: (args) => (fail ? network() : args),
      setOrderPayment: (args) => (fail ? network() : args),
    });
    await act();
    expect(card('1').getByRole('alert').textContent).toBe(`${title}通信エラー再保存`);
    expect(card('2').queryByRole('alert')).toBeNull();
    fail = false;
    await pressIn(card('1'), '再保存');
    expect(card('1').queryByRole('alert')).toBeNull();
  });

  it('新規への変更失敗', async () => {
    await open(orders([order('1', { status: '完了' })]), { setOrderStatus: network });
    await pressIn(card('1'), '新規に戻す');
    expect(card('1').getByRole('alert').textContent).toContain('新規への変更失敗');
  });

  it.each([
    ['BUSY', 'ほかの操作の処理中です。少し待ってから、もう一度保存してください', '再保存'],
    [
      'BAD_REQUEST',
      '操作を受け付けられませんでした。画面を再読み込みして、もう一度操作してください。',
      '再読み込み',
    ],
    ['FAILED', '操作を完了できませんでした。', '再読み込み'],
  ] as const)('%s は理由と「%s」「%s」を出す', async (code, message, action) => {
    await open(orders([order('1')]), { setOrderStatus: () => reject(code) });
    await complete();
    expect(card('1').getByRole('alert').textContent).toContain(message);
    expect(card('1').getByRole('button', { name: action })).toBeTruthy();
  });
});

describe('絞り込みと期間', () => {
  it('シナリオ: 注文の一覧を開くと、全期間の「新規」の注文が出る', async () => {
    const view = await open(orders([order('1', { receivedAt: '2026-06-01T10:00:00+09:00' })]));
    expect(view.callsOf('listOrders')[0]!.args).toEqual({
      from: null,
      to: '2026-12-29',
      status: '新規',
    });
    expect(tab('新規').getAttribute('aria-pressed')).toBe('true');
    expect(card('1').getByText(/6\/1（月）10:00/)).toBeTruthy();
    expect(queryButton('期間を変更')).toBeNull();
  });

  it('シナリオ: 「完了」の一覧は、入金を確認していない注文が先に出る', async () => {
    const done = { status: '完了' } as const;
    const view = await open((a) =>
      a.status === '完了'
        ? orders(
            [order('1', done), order('2', done), order('3', { ...done, paymentConfirmed: true })],
            { truncated: true, matchedCount: 123, unconfirmedPaymentCount: 2 },
          )
        : orders([]),
    );
    await press('完了');
    expect(view.callsOf('listOrders').at(-1)!.args).toEqual({
      from: null,
      to: null,
      status: '完了',
    });
    expect(text()).toContain('直近8週間　123件');
    expect(
      screen.getAllByRole('region').map((r) => within(r).getAllByRole('heading')[0]!.textContent),
    ).toEqual(['入金未確認2件', '入金確認済み121件']);
    expect(cardNos()).toEqual(['1', '2', '3']);
    // 入金を確認すると区分を移り、件数も合わせて変わる
    fireEvent.click(payment('1'));
    await flush();
    expect(text()).toContain('入金未確認1件');
    expect(text()).toContain('入金確認済み122件');
  });

  describe('シナリオアウトライン: 一覧が100件を超えたら、全体の件数を知らせる', () => {
    const list = Array.from({ length: 100 }, (_, i) => order(String(i)));
    it.each([
      ['新規', '100件表示 / 全 150件', 0],
      ['完了', '100件表示 / 全 150件', 2],
      ['キャンセル', '新しい 100件 / 全 150件', 2],
      ['すべて', '新しい 100件 / 全 150件', 2],
    ])('%s', async (filter, message, periodButtons) => {
      await open((a) =>
        orders(list, {
          truncated: true,
          matchedCount: 150,
          unconfirmedPaymentCount: a.status === '完了' ? 150 : null,
        }),
      );
      await pressTab(filter);
      expect(screen.getAllByRole('article')).toHaveLength(100);
      expect(text()).toContain(message);
      expect(screen.queryAllByRole('button', { name: '期間を変更' })).toHaveLength(periodButtons);
    });
  });

  it('ちょうど100件なら、全体の件数の案内を出さない', async () => {
    await open(orders([order('1')], { matchedCount: 100 }));
    expect(text()).not.toContain('100件表示');
  });

  it('期間を変えると、その期間で読み、直近8週間に戻せる', async () => {
    const view = await open(orders([]));
    await press('すべて');
    fireEvent.click(screen.getAllByRole('button', { name: '期間を変更' })[0]!);
    await flush();
    const from = dialog().getByLabelText('開始日') as HTMLInputElement;
    const to = dialog().getByLabelText('終了日') as HTMLInputElement;
    expect([from.value, to.value]).toEqual(['2026-11-04', '2026-12-29']);
    fireEvent.input(from, { target: { value: '2026-10-02' } });
    fireEvent.input(to, { target: { value: '2026-10-01' } });
    expect(dialog().getByText('開始日以降の日付')).toBeTruthy();
    expect(dialog().getByRole('button', { name: 'この期間で表示' })).toHaveProperty(
      'disabled',
      true,
    );
    // 同じ日は誤りにしない（境界）
    fireEvent.input(to, { target: { value: '2026-10-02' } });
    expect(dialog().queryByText('開始日以降の日付')).toBeNull();
    await pressIn(dialog(), 'この期間で表示');
    expect(view.callsOf('listOrders').at(-1)!.args).toEqual({
      from: '2026-10-02',
      to: '2026-10-02',
      status: null,
    });
    expect(text()).toContain('10/2〜10/2　0件');
    expect(text()).toContain('該当する注文なし');
    await press('直近8週間に戻す');
    expect(view.callsOf('listOrders').at(-1)!.args).toEqual({ from: null, to: null, status: null });
  });

  it('「新規」が0件なら、すべての注文へ移れる', async () => {
    const view = await open(orders([]));
    expect(text()).toContain('新規注文なし');
    expect(tab('新規').textContent).toBe('新規');
    await press('すべての注文を表示');
    expect(view.callsOf('listOrders').at(-1)!.args).toMatchObject({ status: null });
  });

  it('読み込みに失敗したら、読み直せる', async () => {
    let fail = true;
    await open(() => (fail ? network() : orders([order('1')])));
    expect(text()).toContain('読込失敗通信エラー');
    fail = false;
    await press('再読み込み');
    expect(cardNos()).toEqual(['1']);
  });

  it('絞り込みを続けて変えたとき、遅れて届いた前の応答を出さない', async () => {
    const slow = deferred<ListData>();
    await open(orders([]), {
      listOrders: (a) =>
        a.status === '完了' ? slow.promise : orders([order(a.status === null ? 'all' : 'new')]),
    });
    await press('完了');
    await press('すべて');
    slow.resolve(orders([order('done')]));
    await flush();
    expect(cardNos()).toEqual(['all']);
  });
});

describe('注文のカード', () => {
  const line = {
    productName: 'エチオピア',
    grams: 100,
    price100g: 650,
    lineTotal: 700,
    choices: { 挽き方: '中挽き' },
    choicesFee: 50,
  };

  it('シナリオ: 注文の一覧の明細に、選んだ候補と選択肢の料金が出る', async () => {
    await open(orders([order('1', { lines: [line] })]));
    expect(card('1').getByText('挽き方: 中挽き（+50円）')).toBeTruthy();
    expect(card('1').getByText('700円')).toBeTruthy();
  });

  it('シナリオ: 選択肢のない過去の注文の明細は、今までどおり出る', async () => {
    await open(orders([order('1', { lines: [{ ...line, choices: {}, choicesFee: 0 }] })]));
    expect(card('1').getByText('エチオピア')).toBeTruthy();
    expect(card('1').queryByText(/挽き方|選択肢の料金/)).toBeNull();
  });

  it('初期値の候補の料金だけがあるときは、選択肢の料金として出す', async () => {
    await open(orders([order('1', { lines: [{ ...line, choices: {}, choicesFee: 20 }] })]));
    expect(card('1').getByText('選択肢の料金（+20円）')).toBeTruthy();
  });

  it('シナリオ: 受付日時を読めない注文は、日時の位置にそのことが出る', async () => {
    await open(orders([order('2', { receivedAt: '12/3' }), order('1')]));
    expect(cardNos()).toEqual(['2', '1']);
    expect(card('2').getByText(/受付日時を読めません/)).toBeTruthy();
    expect(card('2').queryByText(/2001/)).toBeNull();
  });

  it('シナリオ: シートの値と注文のお客さんの入力は、HTML として描画されない', async () => {
    const script = '<script>alert(1)</script>';
    const view = await open(orders([order('1', { name: script, note: '<b>太字</b>' })]));
    expect(card('1').getByRole('heading', { level: 2 }).textContent).toBe(script);
    expect(view.container.querySelector('script, b')).toBeNull();
  });

  it('備考とお気に入りは、あるときだけ出し、「新規」のほかは内訳を閉じておく', async () => {
    await open(
      orders([
        order('1', { note: '土曜に受け取ります', favoriteNames: ['ケニア', 'コロンビア'] }),
        order('2', { status: '完了', note: '', favoriteNames: [] }),
      ]),
    );
    expect(card('1').getByText('土曜に受け取ります')).toBeTruthy();
    expect(card('1').getByText('ケニア、コロンビア')).toBeTruthy();
    await pressIn(card('1'), '内訳を閉じる');
    expect(card('1').queryByText('ケニア、コロンビア')).toBeNull();
    expect(card('2').queryByText('明細')).toBeNull();
    await pressIn(card('2'), '内訳を見る');
    expect(card('2').getByText('明細')).toBeTruthy();
    expect(card('2').queryByText('お気に入り')).toBeNull();
    expect(card('2').queryByText('備考')).toBeNull();
  });

  it('長い備考は閉じて出し、すべて表示できる', async () => {
    const note = 'あ'.repeat(200);
    await open(orders([order('1', { note })]));
    await pressIn(card('1'), '備考をすべて表示');
    expect(card('1').queryByRole('button', { name: '備考をすべて表示' })).toBeNull();
    expect(card('1').getByText(note)).toBeTruthy();
  });
});
