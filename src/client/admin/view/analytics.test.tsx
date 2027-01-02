// #64
// @vitest-environment happy-dom
import { cleanup, screen } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { moduleData } from '../../../../mock/admin/examples';
import type { DashboardData } from '../../../shared/admin-api';
import {
  button,
  conflict,
  deferred,
  dialog,
  flush,
  invalid,
  network,
  press,
  pressIn,
  queryButton,
  reject,
  text,
} from './testing/admin-harness';
import { customer, dashboard, listed, openAnalytics, SATO } from './testing/analytics-harness';
import { check, error, heading, openFrom } from './testing/editor-harness';

afterEach(cleanup);

const REFRESH = '集計を更新';
const empty = { byProduct: [], byWeek: [], byPerson: [] };
const notYet = () =>
  dashboard({ ...empty, updatedAt: null, period: null, undatedOrderCount: null });
const chart = () => screen.getByRole('img', { name: /^週別の金額/ });

describe('集計の表とグラフ', () => {
  it('シナリオ: ダッシュボードを更新すると、表とグラフが出る', async () => {
    const view = await openAnalytics([], {
      getDashboard: notYet,
      refreshDashboard: () =>
        dashboard({
          byWeek: dashboard().byWeek.map((w, i) => (i === 1 ? { ...w, total: 3900 } : w)),
        }),
    });
    expect(text()).toContain('未集計');
    expect(queryButton('期間を変更')).toBeNull();
    await press(REFRESH);
    expect(view.callsOf('refreshDashboard')).toHaveLength(1);
    expect(text()).toContain('直近12週　12/28 18:20 集計');
    expect(text()).toContain('ケニア400g3人 / 2回以上 1人 / お気に入り 2');

    await press('週');
    expect(chart().getAttribute('aria-label')).toBe('週別の金額（直近2週）');
    expect(text()).toContain('12/21〜2件　600g　3,000円');
    // 新しい週を上に出す
    expect(text().indexOf('12/28〜　今週')).toBeLessThan(text().indexOf('12/21〜2件'));

    // 金額は、最も高い週の棒にだけ出す
    const columns = [...chart().children].map((c) => c.textContent);
    expect(columns).toEqual(['12/21', '3,900円今週']);

    await press('お客さん');
    expect(text()).toContain('高橋2,400g6回 / 最終 12/28');
  });

  it('シナリオ: 注文が0件でも、ダッシュボードが止まらない', async () => {
    await openAnalytics(
      [REFRESH],
      { refreshDashboard: () => dashboard({ ...empty, period: '全期間' }) },
      [],
    );
    for (const tab of ['豆', '週', 'お客さん']) {
      await press(tab);
      expect(text()).toContain('注文なし');
      expect(text()).not.toContain('期間内');
    }
    expect(text()).toContain('確認待ちなし');
    cleanup();
    await openAnalytics([], { getDashboard: () => dashboard(empty) });
    expect(text()).toContain('期間内の注文なし');
  });

  it('週のグラフは新しい12週だけを出し、一覧はすべての週を出す。金額がすべて0円でも止まらない', async () => {
    const byWeek = Array.from({ length: 13 }, (_, i) => ({
      weekStartedOn: new Date(Date.UTC(2026, 9, 5 + i * 7)).toISOString().slice(0, 10),
      orderCount: 0,
      total: 0,
      grams: 0,
    }));
    await openAnalytics(['週'], { getDashboard: () => dashboard({ byWeek, period: '全期間' }) });
    expect(chart().getAttribute('aria-label')).toBe('週別の金額（直近12週）');
    expect(chart().textContent).not.toContain('10/5');
    expect(text()).toContain('10/5〜0件');
  });

  it('受付日時を読めない注文は、表に入らないときだけ件数を出す', async () => {
    const open = (over: Partial<DashboardData>) =>
      openAnalytics([], { getDashboard: () => dashboard(over) });
    await open({ period: '全期間', undatedOrderCount: 1 });
    expect(text()).not.toContain('受付日時を読めない注文');
    await press('週');
    expect(text()).toContain('受付日時を読めない注文 1件');
    cleanup();
    await open({ undatedOrderCount: 2 });
    expect(text()).toContain('受付日時を読めない注文 2件');
    cleanup();
    await open({ undatedOrderCount: null, period: null });
    expect(text()).not.toContain('受付日時を読めない注文');
    expect(text()).toContain('12/28 18:20 集計');
    expect(text()).not.toContain('null');
  });

  it('お客さんの内訳に、段階の情報がある項目は段階の数つきで、ない項目は平均だけを出す', async () => {
    await openAnalytics(['お客さん', '高橋の内訳を見る']);
    expect(text()).toContain('よく買う豆ケニア、ブラジル');
    expect(text()).toContain('焙煎度 4.2 / 7');
    expect(text()).toContain('旧項目 3.0');
    expect(text()).not.toContain('旧項目 3.0 /');
    expect(text()).toContain('含まれる名前高橋、高橋 美咲');
    await press('高橋の内訳を閉じる');
    expect(text()).not.toContain('よく買う豆');
  });

  it('お客さんの名前を HTML として描画しない', async () => {
    const name = '<img src=x onerror=alert(1)>';
    const person = { ...dashboard().byPerson[0]!, name };
    await openAnalytics(['お客さん'], { getDashboard: () => dashboard({ byPerson: [person] }) }, [
      customer(name, { confirmed: true }),
    ]);
    expect(text()).toContain(name);
    await press(/^お客さん名の統合/);
    expect(text()).toContain(name);
    expect(document.querySelector('img')).toBeNull();
  });
});

describe('集計の更新', () => {
  it('集計している間は前の表を残して「集計中」を出し、もう一度押せない', async () => {
    const wait = deferred<DashboardData>();
    await openAnalytics([], { refreshDashboard: () => wait.promise });
    await press(REFRESH);
    expect(text()).toContain('集計中');
    expect(text()).toContain('ケニア');
    for (const name of [REFRESH, '期間を変更', /^お客さん名の統合/]) {
      expect(button(name)).toHaveProperty('disabled', true);
    }
    wait.resolve(dashboard());
    await flush();
    expect(text()).not.toContain('集計中');
  });

  it('失敗したら前の表を残し、「再集計」でやり直せる', async () => {
    let fail = true;
    await openAnalytics([REFRESH], {
      refreshDashboard: () => (fail ? network() : dashboard({ byProduct: [] })),
    });
    expect(screen.getByRole('alert').textContent).toContain('集計失敗通信エラー');
    expect(text()).toContain('ケニア');
    fail = false;
    await press('再集計');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(text()).not.toContain('ケニア');
  });

  it('システムのバージョンが違うときは、やり直しても直らないので「再集計」を出さない', async () => {
    await openAnalytics([REFRESH], { refreshDashboard: () => reject('OUTDATED') });
    expect(screen.getByRole('alert').textContent).toContain('画面を再読み込みしてください');
    expect(queryButton('再集計')).toBeNull();
  });

  it('読み込みに失敗したら、再読み込みでやり直せる', async () => {
    let fail = true;
    await openAnalytics([], { listCustomers: () => (fail ? reject('FAILED') : listed(SATO)) });
    expect(text()).toContain('読込失敗');
    fail = false;
    await press('再読み込み');
    expect(text()).toContain('確認待ち 3名');
  });
});

describe('集計の期間', () => {
  /** saveSettings で保存した期間を覚える。 */
  const server = (save?: () => unknown) => {
    let periodSetting: DashboardData['periodSetting'] = { value: '直近12週', revision: 2 };
    return {
      getDashboard: () => dashboard({ periodSetting }),
      saveSettings: ({ changes }: { changes: Record<string, unknown> }) => {
        const change = changes.aggregationPeriod as typeof periodSetting;
        const refused = save?.();
        if (refused) return refused as never;
        periodSetting = { value: change.value, revision: change.revision + 1 };
        return { revisions: { aggregationPeriod: change.revision + 1 } };
      },
    };
  };

  it('保存しても表は変わらず、表の期間と設定の期間の違いを出す', async () => {
    const view = await openAnalytics(['期間を変更'], server());
    check('radio', '全期間');
    await pressIn(dialog(), '保存');
    expect(view.callsOf('saveSettings')[0]!.args).toEqual({
      changes: { aggregationPeriod: { value: '全期間', revision: 2 } },
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(text()).toContain('直近12週　12/28 18:20 集計（設定: 全期間）');
    expect(view.callsOf('refreshDashboard')).toHaveLength(0);
  });

  it('設定が空なら全期間とみなして比べ、違いがなければ出さない', async () => {
    const periodSetting = { value: '' as const, revision: 1 };
    await openAnalytics([], { getDashboard: () => dashboard({ period: '全期間', periodSetting }) });
    expect(text()).not.toContain('設定:');
    await press('期間を変更');
    expect(screen.getByRole('radio', { name: '全期間' })).toHaveProperty('checked', true);
  });

  it('変えずに保存したら、送らずに閉じる', async () => {
    const view = await openAnalytics(['期間を変更']);
    await pressIn(dialog(), '保存');
    expect(view.callsOf('saveSettings')).toHaveLength(0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('先に別の保存があったら上書きせず、読み直して今の設定を出す', async () => {
    const ops = { ...server(() => conflict) };
    await openAnalytics(['期間を変更'], ops);
    check('radio', '直近4週');
    await pressIn(dialog(), '保存');
    expect(dialog().getByRole('alert').textContent).toContain('他端末で更新済み');
    expect(dialog().getByRole('button', { name: '保存' })).toHaveProperty('disabled', true);
    await pressIn(dialog(), '再読み込み');
    expect(screen.getByRole('radio', { name: '直近12週' })).toHaveProperty('checked', true);
    expect(dialog().queryByRole('alert')).toBeNull();
  });

  it('応答が届かなかった保存は、保存済みなら再保存で送り直さずに終える', async () => {
    let periodSetting: DashboardData['periodSetting'] = { value: '直近12週', revision: 2 };
    const view = await openAnalytics(['期間を変更'], {
      getDashboard: () => dashboard({ periodSetting }),
      saveSettings: () => {
        periodSetting = { value: '直近4週', revision: 3 };
        return network();
      },
    });
    check('radio', '直近4週');
    await pressIn(dialog(), '保存');
    expect(dialog().getByRole('alert').textContent).toContain('保存失敗通信エラー');
    await pressIn(dialog(), '再保存');
    expect(view.callsOf('saveSettings')).toHaveLength(1);
    expect(text()).toContain('（設定: 直近4週）');
  });

  it('変更内容の確認の誤りを押すと、集計の期間を直す画面が開き、保存すると戻る', async () => {
    const wrong = error({
      tab: '設定',
      column: '集計の期間',
      setting: 'aggregationPeriod',
      target: '集計の期間',
      content: '値『直近8週』は選べません',
    });
    const periodSetting = { value: '' as const, revision: 1 };
    const view = await openFrom(['変更内容を確認', /^集計の期間/], {
      getHome: () => ({
        ...moduleData.getHome,
        hasUnpublishedChanges: true,
        unpublishedCount: 1,
      }),
      previewPublish: () => invalid(wrong),
      getDashboard: () => dashboard({ period: '全期間', periodSetting }),
      listCustomers: () => listed([]),
      saveSettings: () => ({ revisions: { aggregationPeriod: 2 } }),
    });
    expect(dialog().getByRole('heading', { name: '期間を変更' })).toBeTruthy();
    // 候補にない値を直すため、空の設定は「全期間」のまま保存しても送る
    await pressIn(dialog(), '保存');
    expect(view.callsOf('saveSettings')).toHaveLength(1);
    expect(heading('変更内容の確認')).toBeTruthy();
  });
});
