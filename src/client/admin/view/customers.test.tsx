// #64
// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import type { CustomerChange, ListedCustomer } from '../../../shared/admin-api';
import {
  button,
  dialog,
  flush,
  invalid,
  network,
  press,
  pressIn,
  queryButton,
  text,
} from './testing/admin-harness';
import {
  customer,
  listed,
  OKAMOTO,
  openAnalytics,
  SATO,
  TAKAHASHI,
} from './testing/analytics-harness';
import { check, error, errorOf, field, heading, input } from './testing/editor-harness';

afterEach(cleanup);

const LIST = /^お客さん名の統合/;
const NOT_REFLECTED = 'お客さん名の変更は「集計を更新」後に反映';
const change = (orderName: string, mergedName = orderName) => ({
  orderName,
  mergedName,
  confirmed: true,
});
const NAME = '集計に使う名前';

/** 確定した内容を、次の listCustomers に出す。 */
function server(rows: ListedCustomer[], refuse?: () => unknown) {
  let customers = rows;
  return {
    listCustomers: () => listed(customers),
    confirmCustomer: ({ changes }: { changes: CustomerChange[] }) => {
      const refused = refuse?.();
      if (refused) return refused as never;
      const by = new Map(changes.map((c) => [c.orderName, c]));
      customers = customers.map((c) => ({ ...c, ...by.get(c.orderName) }));
      return { customers: customers.filter((c) => by.has(c.orderName)) };
    },
  };
}
const sent = (view: Awaited<ReturnType<typeof openAnalytics>>) =>
  view.callsOf('confirmCustomer').map((c) => (c.args as { changes: unknown }).changes);

describe('お客さん名の統合の一覧', () => {
  it('シナリオ: 名寄せの候補が、理由つきで一覧になる', async () => {
    await openAnalytics([LIST], {}, [...SATO, ...OKAMOTO, ...TAKAHASHI]);
    expect(heading('お客さん名の統合')).toBeTruthy();
    expect(text()).toContain('確認待ち5名');
    expect(button(/^佐藤、佐藤花子、佐藤太郎/).textContent).toContain('同じ端末、名前の先頭が同じ');
    expect(button(/^岡本、オカモト/).textContent).toContain('表記の違い');
    // 統合済みの名前は1人にまとめ、注文回数の合計を出す
    expect(text()).toContain('登録済み1名');
    expect(button(/^高橋/).textContent).toBe('高橋6回 / 最終 12/28');
  });

  it('候補を読み取れない確認待ちの名前は、シートの理由をそのまま出す', async () => {
    await openAnalytics([LIST], server([customer('佐藤', { reason: '手で直した理由' })]));
    expect(button(/^佐藤/).textContent).toContain('手で直した理由');
    await press(/^佐藤/);
    await press('別の人');
    expect(text()).toContain('確認待ちなし');
  });

  it('注文が0回の名前は出さない', async () => {
    await openAnalytics([LIST], {}, [customer('鈴木', { confirmed: true, orderCount: 0 })]);
    expect(text()).toContain('確認待ちなし');
    expect(text()).not.toContain('鈴木');
  });
});

describe('候補の確認', () => {
  it('シナリオ: 候補をまとめると決められる', async () => {
    const view = await openAnalytics([LIST, /^岡本、オカモト/], server(OKAMOTO));
    expect(screen.getByRole('radio', { name: '岡本' })).toHaveProperty('checked', true);
    await press('1人に統合');
    // 代表の名前の行にも確認を付ける
    expect(sent(view)).toEqual([[change('岡本'), change('オカモト', '岡本')]]);
    expect(heading('お客さん名の統合')).toBeTruthy();
    expect(text()).toContain('確認待ちなし');
    expect(button(/^岡本/).textContent).toContain('4回');
    expect(text()).toContain(NOT_REFLECTED);
    await press('戻る');
    expect(text()).toContain(NOT_REFLECTED);
    expect(view.callsOf('refreshDashboard')).toHaveLength(0);
    await press('集計を更新');
    expect(text()).not.toContain(NOT_REFLECTED);
  });

  it('別の人と決めると、自分の名前のまま確認を付けて保存する', async () => {
    const view = await openAnalytics([LIST, /^岡本、オカモト/], server(OKAMOTO));
    await press('別の人');
    expect(sent(view)).toEqual([[change('岡本'), change('オカモト')]]);
    expect(text()).toContain('登録済み2名');
  });

  it('シナリオ: 候補が2つ以上あるときは、理由に候補がすべて出る', async () => {
    const view = await openAnalytics([LIST, /^佐藤、/], server(SATO));
    const row = (name: RegExp) => screen.getByRole('checkbox', { name });
    const label = (name: RegExp) => row(name).closest('label')!.textContent;
    expect(label(/^佐藤 ?4回/)).toBe('佐藤4回 / 最終 12/5同じ端末、名前の先頭が同じ');
    expect(label(/^佐藤花子/)).toContain('同じ端末');
    expect(label(/^佐藤太郎/)).toContain('名前の先頭が同じ');
    expect(button('全員別の人')).toHaveProperty('disabled', false);

    check('checkbox', /^佐藤 ?4回/);
    await flush();
    expect(button('1名を統合')).toHaveProperty('disabled', true);
    check('checkbox', /^佐藤花子/);
    await flush();
    expect(label(/^佐藤太郎/)).toContain('別人');
    check('radio', '佐藤花子');
    await flush();
    await press('2名を統合');
    expect(sent(view)).toEqual([
      [change('佐藤', '佐藤花子'), change('佐藤花子'), change('佐藤太郎')],
    ]);
  });

  it('集計に使う名前に選んだ人を外すと、残った人の名前に変わる', async () => {
    const view = await openAnalytics([LIST, /^佐藤、/], server(SATO));
    for (const name of [/^佐藤 ?4回/, /^佐藤花子/, /^佐藤太郎/]) {
      check('checkbox', name);
      await flush();
    }
    check('radio', '佐藤花子');
    await flush();
    check('radio', '佐藤');
    await flush();
    check('checkbox', /^佐藤 ?4回/);
    await flush();
    await press('2名を統合');
    expect(sent(view)[0]).toContainEqual(change('佐藤太郎', '佐藤花子'));
    expect(sent(view)[0]).toContainEqual(change('佐藤'));
  });

  it('保存に失敗したら選択を残して再保存できる', async () => {
    let attempts = 0;
    const view = await openAnalytics(
      [LIST, /^岡本、オカモト/],
      server(OKAMOTO, () => {
        attempts += 1;
        return attempts === 1 ? network() : undefined;
      }),
    );
    check('radio', 'オカモト');
    await flush();
    await press('1人に統合');
    expect(screen.getByRole('alert').textContent).toContain('統合失敗通信エラー');
    expect(screen.getByRole('radio', { name: 'オカモト' })).toHaveProperty('checked', true);
    await press('再保存');
    const both = [change('岡本', 'オカモト'), change('オカモト')];
    expect(sent(view)).toEqual([both, both]);
    expect(text()).toContain('確認待ちなし');
  });

  it('同じ名前の行が重なっているときは、直し方を出す', async () => {
    const content = '注文の名前『岡本』が重なっています';
    await openAnalytics(
      [LIST, /^岡本、オカモト/, '別の人'],
      server(OKAMOTO, () => invalid(error({ tab: 'お客さん', content }))),
    );
    expect(screen.getByRole('alert').textContent).toContain(`保存失敗${content}`);
  });
});

describe('名前の編集', () => {
  const MIX = [
    customer('さとう', { orderCount: 2, confirmed: true }),
    customer('サトウ', { confirmed: true, mergedName: 'さとう' }),
    ...SATO,
  ];

  it('集計に使う名前を直すと、含まれる名前のすべてに確認を付けて保存する', async () => {
    const view = await openAnalytics([LIST, /^さとう/], server(MIX));
    input(NAME, '佐藤さん');
    await press('保存');
    expect(sent(view)).toEqual([[change('さとう', '佐藤さん'), change('サトウ', '佐藤さん')]]);
    expect(text()).toContain('佐藤さん3回');
    expect(text()).toContain(NOT_REFLECTED);
  });

  it('ほかの名前を候補から選ぶと、統合先を出してから1人にまとめる', async () => {
    const view = await openAnalytics([LIST, /^さとう/], server(MIX));
    expect(button(/^佐藤花子/).textContent).toBe('佐藤花子2回');
    input(NAME, '花子');
    await flush();
    expect(queryButton(/^佐藤太郎/)).toBeNull();
    await press(/^佐藤花子/);
    expect(field(NAME).value).toBe('佐藤花子');
    expect(text()).toContain('佐藤花子（2回）に統合');
    await press('保存');
    expect(sent(view)).toEqual([
      [change('さとう', '佐藤花子'), change('サトウ', '佐藤花子'), change('佐藤花子')],
    ]);
  });

  it('統合から外した名前は、自分の名前に戻して保存する', async () => {
    const view = await openAnalytics([LIST, /^さとう/], server(MIX));
    await press('サトウを統合から外す');
    // 最後の1つは外せない
    expect(button('さとうを統合から外す')).toHaveProperty('disabled', true);
    await press('保存');
    expect(sent(view)).toEqual([[change('さとう'), change('サトウ')]]);
  });

  it('空の名前と、外した名前と同じ名前は、保存の前に知らせる', async () => {
    const view = await openAnalytics([LIST, /^さとう/], server(MIX));
    input(NAME, '　');
    await press('保存');
    expect(errorOf(NAME)).toBe('集計に使う名前が空です');
    input(NAME, 'さとう');
    await press('さとうを統合から外す');
    await press('保存');
    expect(errorOf(NAME)).toBe('統合から外す名前と同じです');
    expect(view.callsOf('confirmCustomer')).toHaveLength(0);
  });

  it('未確認の名前は、変えずに保存しても確認を付ける', async () => {
    const view = await openAnalytics(
      ['お客さん', '高橋の内訳を見る', '名前の編集'],
      server([customer('高橋')]),
    );
    await press('保存');
    expect(sent(view)).toEqual([[change('高橋')]]);
    // 開いた元の集計に戻る
    expect(heading('集計・顧客管理')).toBeTruthy();
    expect(text()).toContain(NOT_REFLECTED);
  });

  it('確認済みの名前は、変えずに保存したら送らない', async () => {
    const view = await openAnalytics([LIST, /^高橋/], server(TAKAHASHI));
    await press('保存');
    expect(view.callsOf('confirmCustomer')).toHaveLength(0);
    expect(text()).not.toContain(NOT_REFLECTED);
  });

  it('保存していない変更があるときに戻ると、確認が出る', async () => {
    await openAnalytics([LIST, /^高橋/], server(TAKAHASHI));
    input(NAME, '高橋さん');
    await press('戻る');
    await pressIn(dialog(), '編集を続ける');
    expect(field(NAME).value).toBe('高橋さん');
    await press('戻る');
    await pressIn(dialog(), '破棄して戻る');
    expect(heading('お客さん名の統合')).toBeTruthy();
  });
});
