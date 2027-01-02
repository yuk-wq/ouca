// #63
// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { moduleData } from '../../../../mock/admin/examples';
import type { ModuleOpMap } from '../../../shared/admin-api';
import type { DeliveryRow, OrderChoiceRow, SettingsRow } from '../../../shared/types';
import {
  button,
  conflict,
  dialog,
  flush,
  network,
  press,
  pressIn,
  queryButton,
  reject,
  text,
  type SetupOptions,
} from './testing/admin-harness';
import {
  check,
  errorOf,
  field,
  heading,
  input,
  openFrom,
  rowSaved,
  save,
} from './testing/editor-harness';

afterEach(cleanup);

const delivery = (id: string, name: string, over: Partial<DeliveryRow> = {}): DeliveryRow => ({
  id,
  name,
  fee: 0,
  freeShippingFrom: null,
  description: '',
  enabled: true,
  revision: 1,
  ...over,
});
const DELIVERIES = [
  delivery('a', '手渡し'),
  delivery('x', '店頭', { enabled: false }),
  delivery('b', '郵送', { fee: 300, freeShippingFrom: 5000 }),
];
const settings = (
  over: Partial<SettingsRow> = {},
  deliveries = DELIVERIES,
): ModuleOpMap['getSettings']['data'] => ({
  settings: { ...moduleData.getSettings.settings, guide: '今の案内', ...over },
  categories: [],
  deliveries,
});
const choice = (id: string, name: string, value: string, enabled = true): OrderChoiceRow => ({
  id,
  name,
  value,
  fee: null,
  enabled,
  revision: 1,
});
const open = (path: (string | RegExp)[], ops: SetupOptions['ops'] = {}) =>
  openFrom([/^注文・アプリの設定/, ...path], {
    getSettings: () => settings(),
    getOrderChoices: () => ({ orderChoices: [choice('1', '挽き方', '豆のまま')] }),
    saveSettings: () => ({ revisions: {} }),
    ...ops,
  });
const alert = () => screen.getByRole('alert').textContent;

describe('注文・アプリの設定のトップ', () => {
  it('5行に今の内容を出し、受け取り方法と注文時の選択肢は有効なものだけを並べる', async () => {
    await open([], {
      getOrderChoices: () => ({
        orderChoices: [
          choice('1', '挽き方', '豆のまま'),
          choice('2', '袋の種類', 'ギフト袋', false),
          choice('3', '挽き方', '中挽き', false),
          choice('4', 'ラベル', 'あり'),
        ],
      }),
    });
    const note = (name: RegExp) => button(name).textContent;
    expect(note(/^注文数量/)).toBe('注文数量100〜300g / 合計 450g');
    expect(note(/^受け取り方法/)).toBe('受け取り方法手渡し、郵送');
    expect(note(/^注文時の選択肢/)).toBe('注文時の選択肢挽き方、ラベル');
    expect(note(/^注文前の案内/)).toBe('注文前の案内設定済み');
    expect(note(/^通知メールの送り先/)).toBe('通知メールの送り先未設定');
    expect(text()).toContain('未公開の変更 5件');
  });

  it('有効なものが0件なら「未設定」、送り先があれば宛先の数を出す', async () => {
    await open([], {
      getSettings: () =>
        settings({ guide: ' ', notifyEmail: 'a@example.com, b@example.com' }, [DELIVERIES[1]!]),
      getOrderChoices: () => ({ orderChoices: [] }),
    });
    for (const name of [/^受け取り方法/, /^注文時の選択肢/, /^注文前の案内/]) {
      expect(button(name).textContent).toContain('未設定');
    }
    expect(button(/^通知メールの送り先/).textContent).toContain('2件');
  });
});

describe('注文数量', () => {
  it('変えた設定だけを、読んだときの更新番号つきで送る', async () => {
    const { callsOf } = await open([/^注文数量/]);
    expect(text()).toContain('100g、150g、200g、250g、300g');
    input('最小', '120');
    expect(text()).toContain('120g、170g、220g、270g');
    input('選択単位', '1');
    expect(text()).toContain('149g ほか151件');
    input('選択単位', '50');
    await save();
    expect(callsOf('saveSettings')[0]!.args).toEqual({
      changes: { minGrams: { value: 120, revision: 1 } },
    });
    heading('注文・アプリの設定');
  });

  it('シナリオ: 値の矛盾は、保存の前に知らせる（注文数量の画面）', async () => {
    const { callsOf } = await open([/^注文数量/]);
    input('最小', '350');
    input('選択単位', '');
    await save();
    expect(errorOf('最小')).toBe('上限（300g）以下');
    expect(errorOf('選択単位')).toBe('1以上の整数');
    expect(text()).toContain('入力エラー 2件');
    expect(text()).not.toContain('選択可能な量');
    expect(callsOf('saveSettings')).toHaveLength(0);
  });
});

describe('受け取り方法', () => {
  it('シナリオ: 受け取り方法は消さず、有効を外せる', async () => {
    const { callsOf } = await open([/^受け取り方法/, /^手渡し/], {
      saveDelivery: () => rowSaved,
    });
    expect(queryButton(/削除/)).toBeNull();
    check('checkbox', '有効');
    expect(text()).not.toContain('有効な受け取り方法なし');
    await save();
    expect(callsOf('saveDelivery')[0]!.args).toMatchObject({ id: 'a', fields: { enabled: false } });
  });

  it('有効な受け取り方法がなくなるときだけ、公開できないことを知らせる', async () => {
    await open([/^受け取り方法/, /^手渡し/], {
      getSettings: () => settings({}, [DELIVERIES[0]!, DELIVERIES[1]!]),
    });
    check('checkbox', '有効');
    expect(text()).toContain('有効な受け取り方法なし（公開不可）');
  });

  it('シナリオ: 受け取り方法に送料無料になる豆代を入れる', async () => {
    const { callsOf } = await open([/^受け取り方法/, /^郵送/], { saveDelivery: () => rowSaved });
    input('送料無料条件', '3000');
    await save();
    await press(/^郵送/);
    input('送料無料条件', '');
    await save();
    expect(callsOf('saveDelivery').map((c) => c.args)).toMatchObject([
      { fields: { freeShippingFrom: 3000 } },
      { fields: { freeShippingFrom: null } },
    ]);
  });

  it('一覧は有効と無効に分け、並び替えは有効なものだけを動かす', async () => {
    const { callsOf } = await open([/^受け取り方法/], {
      reorderRows: ({ after }) => ({ order: after }),
    });
    expect(text()).toContain('有効2件');
    expect(text()).toContain('無効1件');
    expect(button(/^郵送/).textContent).toContain('300円（5,000円以上で無料）');
    await press('並び順を変更');
    expect(queryButton('店頭を上へ')).toBeNull();
    await press('郵送を上へ');
    await save();
    expect(callsOf('reorderRows')[0]!.args).toMatchObject({
      tab: '受け取り方法',
      after: ['b', 'x', 'a'],
    });
  });
});

describe('注文前の案内と通知メールの送り先', () => {
  it('案内の画面から受付の停止・再開へ移る前に、保存していない入力を確認する', async () => {
    await open([/^注文前の案内/]);
    input('注文前の案内', '新しい案内');
    await press('受付の停止・再開');
    await pressIn(dialog(), '破棄して戻る');
    heading('受付の停止・再開');
  });

  it('シナリオ: 通知メールの送り先を、保存だけで変えられる', async () => {
    const { callsOf } = await open([/^通知メールの送り先/], {
      getSettings: () => settings({ notifyEmail: 'old@example.com' }),
    });
    input('メールアドレス', ' new@example.com ');
    await press('保存');
    expect(callsOf('saveSettings')[0]!.args).toEqual({
      changes: { notifyEmail: { value: 'new@example.com', revision: 1 } },
    });
    expect(callsOf('publish')).toHaveLength(0);
    await flush();
    await press(/^通知メールの送り先/);
    input('メールアドレス', '');
    await press('保存');
    expect(callsOf('saveSettings')[1]!.args).toMatchObject({
      changes: { notifyEmail: { value: '' } },
    });
  });

  it('シナリオ: 通知メールの送り先の形式の誤りは、保存の前に知らせる', async () => {
    const { callsOf } = await open([/^通知メールの送り先/]);
    input('メールアドレス', 'a@');
    await press('保存');
    expect(errorOf('メールアドレス')).toBe(
      '形式エラー（例: name@example.com、複数はカンマ区切り）',
    );
    expect(callsOf('saveSettings')).toHaveLength(0);
  });
});

describe('保存の失敗の後の再保存（admin-api.md §5.4）', () => {
  const guide = async (ops: SetupOptions['ops']) => {
    const view = await open([/^注文前の案内/], ops);
    input('注文前の案内', '新しい案内');
    await save();
    return view;
  };
  const revised = (value: string, revision: number) => {
    const base = settings({ guide: value });
    const revisions = { ...base.settings.revisions, guide: revision };
    return { ...base, settings: { ...base.settings, revisions } };
  };
  /** トップ、案内の画面の順に読んだ後は、別の値を返す。 */
  const thenReads = (later: ReturnType<typeof settings>) => {
    let reads = 0;
    return () => (++reads > 2 ? later : settings());
  };

  it('保存が済んでいたら、送り直さずに成功にする', async () => {
    const { callsOf } = await guide({
      saveSettings: network,
      getSettings: thenReads(revised('新しい案内', 2)),
    });
    expect(alert()).toContain('保存失敗通信エラー');
    expect(field('注文前の案内').value).toBe('新しい案内');
    await press('再保存');
    expect(callsOf('saveSettings')).toHaveLength(1);
    heading('注文・アプリの設定');
  });

  it('保存が済んでいた後に入力を直していたら、新しい更新番号で直した内容を送る', async () => {
    let sends = 0;
    const { callsOf } = await guide({
      saveSettings: () => (++sends === 1 ? network() : { revisions: {} }),
      getSettings: thenReads(revised('新しい案内', 2)),
    });
    input('注文前の案内', 'さらに直した案内');
    await save();
    expect(callsOf('saveSettings')[1]!.args).toEqual({
      changes: { guide: { value: 'さらに直した案内', revision: 2 } },
    });
  });

  it.each([
    ['通信の失敗', network],
    ['FAILED', () => reject('FAILED')],
  ])('%sの後に入力を元へ戻したら、元の値を、読み直した更新番号で送る', async (_name, fail) => {
    let sends = 0;
    const { callsOf } = await guide({
      saveSettings: () => (++sends === 1 ? fail() : { revisions: {} }),
      getSettings: thenReads(revised('新しい案内', 2)),
    });
    input('注文前の案内', '今の案内');
    await save();
    expect(callsOf('saveSettings')[1]!.args).toEqual({
      changes: { guide: { value: '今の案内', revision: 2 } },
    });
  });

  it('保存が届いていなければ、同じ内容を送り直す', async () => {
    let sends = 0;
    const { callsOf } = await guide({
      saveSettings: () => (++sends === 1 ? reject('FAILED') : { revisions: {} }),
    });
    expect(alert()).toContain('もう一度保存してください。続くときは、開発者に連絡してください');
    await press('再保存');
    const [first, second] = callsOf('saveSettings');
    expect(second!.args).toEqual(first!.args);
  });

  it('シナリオ: 設定と項目の定義の保存で、更新番号がぶつかったときは、上書きせずに知らせる（設定）', async () => {
    const { callsOf } = await guide({
      saveSettings: network,
      getSettings: thenReads(revised('別の端末の案内', 2)),
    });
    await press('再保存');
    expect(callsOf('saveSettings')).toHaveLength(1);
    expect(alert()).toContain('他端末で更新済み再読み込みで入力破棄');
    await press('再読み込み');
    expect(field('注文前の案内').value).toBe('別の端末の案内');
  });

  it('読み直しに失敗しても、次の保存で読み直す', async () => {
    let reads = 0;
    const { callsOf } = await guide({
      saveSettings: network,
      getSettings: () => {
        reads += 1;
        if (reads === 3) return reject('BUSY');
        return reads > 3 ? revised('新しい案内', 2) : settings();
      },
    });
    await press('再保存');
    input('注文前の案内', 'さらに直した案内');
    await save();
    expect(callsOf('saveSettings')).toHaveLength(2);
    expect(callsOf('saveSettings')[1]!.args).toMatchObject({ changes: { guide: { revision: 2 } } });
  });

  it('間に入力の誤りを挟んでも、読み直した行に保存し、行を増やさない', async () => {
    let sends = 0;
    const saved = delivery('n', '宅配', { fee: 800, revision: 1 });
    const { callsOf } = await open([/^受け取り方法/, '追加'], {
      getSettings: () => settings({}, sends > 0 ? [...DELIVERIES, saved] : DELIVERIES),
      saveDelivery: () => (++sends === 1 ? network() : rowSaved),
    });
    input('名前', '宅配');
    input('送料', '800');
    await save();
    input('送料', 'abc');
    await save();
    input('名前', '宅配便');
    input('送料', '900');
    await save();
    expect(callsOf('saveDelivery')[1]!.args).toMatchObject({
      id: 'n',
      revision: 1,
      fields: { name: '宅配便', fee: 900 },
    });
  });

  it('ロックが取れなかったときは、読み直さずに送り直す', async () => {
    const { callsOf } = await guide({ saveSettings: () => reject('BUSY') });
    const reads = callsOf('getSettings').length;
    await press('再保存');
    expect(callsOf('getSettings')).toHaveLength(reads);
    expect(callsOf('saveSettings')).toHaveLength(2);
  });

  it('更新番号の拒否をそのまま受けたときも、入力を残して知らせ、読み直すまで保存を止める', async () => {
    await guide({ saveSettings: () => conflict });
    expect(button('下書きを保存')).toHaveProperty('disabled', true);
    expect(alert()).toContain('他端末で更新済み');
    expect(field('注文前の案内').value).toBe('新しい案内');
  });

  it.each([
    ['同じ内容の行があれば成功にする', 800, 1],
    ['中身の違う同じ名前の行があれば知らせる', 900, 1],
    ['なければ送り直す', null, 2],
  ] as const)('受け取り方法の追加は、名前で探し、%s', async (_name, fee, sends) => {
    let sent = false;
    const { callsOf } = await open([/^受け取り方法/, '追加'], {
      getSettings: () =>
        settings(
          {},
          sent && fee !== null ? [...DELIVERIES, delivery('n', '宅配', { fee })] : DELIVERIES,
        ),
      saveDelivery: () => {
        if (sent) return rowSaved;
        sent = true;
        return network();
      },
    });
    input('名前', '宅配');
    input('送料', '800');
    await save();
    await press('再保存');
    expect(callsOf('saveDelivery')).toHaveLength(sends);
    if (fee === 900) expect(alert()).toContain('他端末で更新済み');
    else heading('受け取り方法');
  });
});
