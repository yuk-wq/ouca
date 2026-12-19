// 「定義に合わせる」処理の判断（docs/to-be/spec/loader.md §14.6、設計書 §2.14「列と行の追加の中身」）。
// 純粋関数 planAlign は、今のシートの様子を受け取り、行う操作の一覧を返す。GAS は呼ばない。
import { describe, expect, it } from 'vitest';
import { planAlign, type AlignOp, type AlignState } from './align';
import { DASHBOARD, SETTING_ROWS, TABS, TEXT_ROWS, type TabDef, type TabName } from './schema';

/** 定義どおりにそろった状態（_コード はローダーが持つので、含まない） */
function completeState(defs: readonly TabDef[] = TABS): AlignState {
  const tabs: AlignState['tabs'] = {};
  for (const def of defs) {
    if (def.name === '_コード') continue;
    tabs[def.name] = {
      headers: def.headerRow === null ? [] : def.columns.map((c) => c.header),
      keys:
        def.name === '設定'
          ? SETTING_ROWS.map((r) => r.name)
          : def.name === '文言'
            ? TEXT_ROWS.map((r) => r.place)
            : [],
    };
  }
  return { tabs, chartTitles: DASHBOARD.charts.map((c) => c.title) };
}
const without = (state: AlignState, ...names: string[]): AlignState => ({
  ...state,
  tabs: Object.fromEntries(Object.entries(state.tabs).filter(([n]) => !names.includes(n))),
});
const opsOf = (plan: ReturnType<typeof planAlign>): AlignOp[] => {
  if (plan.type !== 'run') throw new Error(`run ではない: ${JSON.stringify(plan)}`);
  return plan.ops;
};
const created = (ops: readonly AlignOp[]) =>
  ops.flatMap((o) => (o.type === 'createTab' ? [o.tab] : []));
const LATE: TabDef = {
  ...TABS.find((t) => t.name === 'アイコン')!,
  name: '新しいタブ' as TabName,
  inSetupCheck: false,
};

describe('シナリオ: ダッシュボードタブに、集計の表の見出しとグラフができる（グラフの定義）', () => {
  it('シナリオ: ダッシュボードタブに、集計の表の見出しとグラフができる（グラフは3つ。題名は、豆ごとの注文g、週ごとの合計金額、人ごとの合計g）', () => {
    expect(DASHBOARD.charts.map((c) => c.title)).toEqual([
      '豆ごとの注文g',
      '週ごとの合計金額',
      '人ごとの合計g',
    ]);
  });

  it('シナリオ: ダッシュボードタブに、集計の表の見出しとグラフができる（題名は重ならない。題名で、シートにあるかを見分けるため）', () => {
    const titles = DASHBOARD.charts.map((c) => c.title);
    expect(new Set(titles).size).toBe(titles.length);
  });
});

describe('シナリオ: 空のスプレッドシートでは、判定に含むタブも作る（操作の一覧）', () => {
  const NAME = 'シナリオ: 空のスプレッドシートでは、判定に含むタブも作る';
  const plan = planAlign({ tabs: {}, chartTitles: [] });

  it(`${NAME}（定義のすべてのタブを、定義の並びで作る。_コード は作らない。アイコン一覧は定義にないので作らない）`, () => {
    expect(created(opsOf(plan))).toEqual(
      TABS.filter((t) => t.name !== '_コード').map((t) => t.name),
    );
    expect(created(opsOf(plan))).not.toContain('アイコン一覧');
  });

  it(`${NAME}（ダッシュボードのグラフを、定義のすべて作る。タブを作る操作より後）`, () => {
    const ops = opsOf(plan);
    const charts = ops.flatMap((o) => (o.type === 'createChart' ? [o.title] : []));
    expect(charts).toEqual(DASHBOARD.charts.map((c) => c.title));
    const firstChart = ops.findIndex((o) => o.type === 'createChart');
    const dashboard = ops.findIndex((o) => o.type === 'createTab' && o.tab === 'ダッシュボード');
    expect(dashboard).toBeGreaterThanOrEqual(0);
    expect(firstChart).toBeGreaterThan(dashboard);
  });

  it(`${NAME}（足りない列や行を足す操作は出さない。タブを作る操作が、見出しと初期の行を含むため）`, () => {
    const types = new Set(opsOf(plan).map((o) => o.type));
    for (const t of ['addColumn', 'addSettingRow', 'addTextRow'] as const)
      expect(types.has(t)).toBe(false);
  });

  it(`${NAME}（_コード、_公開の履歴、_記録 と、定義にないタブだけがあるときも、空として全部を作る。_コード は作らない）`, () => {
    const state: AlignState = {
      tabs: { _公開の履歴: { headers: [], keys: [] }, メモ: { headers: [], keys: [] } },
      chartTitles: [],
    };
    const tabs = created(opsOf(planAlign(state)));
    expect(tabs).toContain('豆');
    expect(tabs).not.toContain('_公開の履歴');
    expect(tabs).not.toContain('メモ');
    expect(tabs).not.toContain('_コード');
  });
});

describe('シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める（操作の一覧）', () => {
  it('シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める（DB だけがなく、後のリリースで足したタブもない。止まり、足りないタブとして DB を返す。操作は返さない）', () => {
    const plan = planAlign(without(completeState([...TABS, LATE]), 'DB', '新しいタブ'), [
      ...TABS,
      LATE,
    ]);
    expect(plan).toEqual({ type: 'stop', missing: ['DB'] });
  });

  it('シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める（複数なら、定義の並びで返す）', () => {
    expect(planAlign(without(completeState(), 'DB', '豆'))).toEqual({
      type: 'stop',
      missing: ['豆', 'DB'],
    });
  });

  it('シナリオ: 判定に含むタブが欠けていれば、何も作らずに止める（_公開の履歴、_記録 がなくても止まらない）', () => {
    const plan = planAlign(without(completeState(), '_公開の履歴', '_記録'));
    expect(created(opsOf(plan))).toEqual(['_公開の履歴', '_記録']);
  });
});

describe('シナリオ: 後のリリースで足したタブを作り、既にある列の入力規則と条件付き書式を付け直す（操作の一覧）', () => {
  const NAME =
    'シナリオ: 後のリリースで足したタブを作り、既にある列の入力規則と条件付き書式を付け直す';
  const defs = [...TABS, LATE];
  const state = without(completeState(defs), '新しいタブ');

  it(`${NAME}（判定に含まない足りないタブだけを作る）`, () => {
    expect(created(opsOf(planAlign(state, defs)))).toEqual(['新しいタブ']);
  });

  it(`${NAME}（既にあるタブの入力規則と条件付き書式を付け直し、_リスト の数式を書き直す）`, () => {
    const ops = opsOf(planAlign(state, defs));
    expect(ops).toContainEqual({ type: 'refreshValidation', tab: '受け取り方法' });
    expect(ops).toContainEqual({ type: 'refreshConditionalFormat', tab: '受け取り方法' });
    expect(ops).toContainEqual({ type: 'refreshLists' });
  });

  it(`${NAME}（足りない列、行、グラフがなければ、足す操作は出ない）`, () => {
    const types = new Set(opsOf(planAlign(state, defs)).map((o) => o.type));
    for (const t of ['addColumn', 'addSettingRow', 'addTextRow', 'createChart'] as const) {
      expect(types.has(t), t).toBe(false);
    }
  });
});

describe('シナリオ: 2回動かしても結果は同じ（操作の一覧）', () => {
  it('シナリオ: 2回動かしても結果は同じ（定義どおりにそろった状態では、タブ、列、行、グラフを足す操作が1つもない。付け直す操作だけ）', () => {
    const ops = opsOf(planAlign(completeState()));
    expect(ops.length).toBeGreaterThan(0);
    for (const op of ops) {
      expect(['refreshValidation', 'refreshConditionalFormat', 'refreshLists']).toContain(op.type);
    }
  });

  it('シナリオ: 2回動かしても結果は同じ（同じ入力には同じ一覧を返す）', () => {
    expect(planAlign(completeState())).toEqual(planAlign(completeState()));
  });
});

describe('足りない列と行（操作の一覧）', () => {
  const NAME =
    'シナリオ: 後のリリースで足したタブを作り、既にある列の入力規則と条件付き書式を付け直す';

  it(`${NAME}（見出しが足りない列を、足す操作にする。列の置き場は実行側が既にある列の右に決める）`, () => {
    const state = completeState();
    const tab = state.tabs['受け取り方法']!;
    state.tabs['受け取り方法'] = {
      ...tab,
      headers: tab.headers.filter((h) => h !== '送料無料になる豆代'),
    };
    const ops = opsOf(planAlign(state)).filter((o) => o.type === 'addColumn');
    expect(ops).toEqual([{ type: 'addColumn', tab: '受け取り方法', header: '送料無料になる豆代' }]);
  });

  it(`${NAME}（複数の列が足りなければ、定義の並びで足す）`, () => {
    const state = completeState();
    state.tabs['受け取り方法'] = { headers: ['ID', '名前'], keys: [] };
    const headers = opsOf(planAlign(state)).flatMap((o) =>
      o.type === 'addColumn' && o.tab === '受け取り方法' ? [o.header] : [],
    );
    expect(headers).toEqual(['料金', '送料無料になる豆代', '説明', '有効', '更新番号']);
  });

  it(`${NAME}（見出しの前後の空白は取り除いて照らす。空白つきの見出しは、足りないにしない）`, () => {
    const state = completeState();
    state.tabs['豆'] = { headers: state.tabs['豆']!.headers.map((h) => ` ${h}　`), keys: [] };
    expect(opsOf(planAlign(state)).filter((o) => o.type === 'addColumn')).toEqual([]);
  });

  it(`${NAME}（定義にない列は、消さず、動かさず、何の操作も出さない）`, () => {
    const state = completeState();
    const tab = state.tabs['受け取り方法']!;
    state.tabs['受け取り方法'] = { ...tab, headers: [...tab.headers, 'メモ'] };
    state.tabs['別のタブ'] = { headers: ['あ'], keys: [] };
    const ops = opsOf(planAlign(state));
    expect(JSON.stringify(ops)).not.toContain('メモ');
    expect(JSON.stringify(ops)).not.toContain('別のタブ');
    expect(ops.filter((o) => o.type === 'addColumn')).toEqual([]);
  });

  it(`${NAME}（設定タブの足りない設定名の行と、文言タブの足りない場所の行を、足す操作にする。定義の並びで）`, () => {
    const state = completeState();
    state.tabs['設定'] = {
      headers: state.tabs['設定']!.headers,
      keys: SETTING_ROWS.slice(2).map((r) => r.name),
    };
    state.tabs['文言'] = {
      headers: state.tabs['文言']!.headers,
      keys: TEXT_ROWS.slice(1).map((r) => r.place),
    };
    const ops = opsOf(planAlign(state));
    expect(ops.filter((o) => o.type === 'addSettingRow')).toEqual(
      SETTING_ROWS.slice(0, 2).map((r) => ({ type: 'addSettingRow', name: r.name })),
    );
    expect(ops.filter((o) => o.type === 'addTextRow')).toEqual([
      { type: 'addTextRow', place: TEXT_ROWS[0]!.place },
    ]);
  });

  it(`${NAME}（設定名と場所は、前後の空白を取り除いて照らす）`, () => {
    const state = completeState();
    state.tabs['設定'] = {
      headers: state.tabs['設定']!.headers,
      keys: SETTING_ROWS.map((r) => ` ${r.name} `),
    };
    expect(opsOf(planAlign(state)).filter((o) => o.type === 'addSettingRow')).toEqual([]);
  });
});

describe('シナリオ: 定義にあってダッシュボードにないグラフを作る（操作の一覧）', () => {
  it('シナリオ: 定義にあってダッシュボードにないグラフを作る（題名が1つない。その1つだけを作る操作にする）', () => {
    const state = completeState();
    const title = DASHBOARD.charts[1]!.title;
    state.chartTitles = state.chartTitles.filter((t) => t !== title);
    expect(opsOf(planAlign(state)).filter((o) => o.type === 'createChart')).toEqual([
      { type: 'createChart', title },
    ]);
  });

  it('シナリオ: 定義にあってダッシュボードにないグラフを作る（定義にない題名のグラフは、何もしない）', () => {
    const state = completeState();
    state.chartTitles = [...state.chartTitles, 'オーナーが作ったグラフ'];
    expect(opsOf(planAlign(state)).filter((o) => o.type === 'createChart')).toEqual([]);
  });
});
