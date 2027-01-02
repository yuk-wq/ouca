// 集計・顧客管理（docs/to-be/admin-requirements.md §5.7）。集計の表とグラフと、お客さん名の統合を1つの画面の中で行き来する。
import { useEffect, useState } from 'preact/hooks';
import type { DashboardData, ListedCustomer, ModuleOpMap } from '../../../shared/admin-api';
import type { Destination } from '../../../shared/admin-destinations';
import { countPendingMerges } from '../../../shared/dashboard/customers';
import { mergePersons, type MergeGroup, type MergePerson } from '../../../shared/dashboard/merge';
import { attempt, type Attempt, type Failure } from '../api/attempt';
import type { AdminApi } from '../api/types';
import { emptyText, settingPeriod, undatedCount } from '../domain/analytics';
import { shortDateTime } from '../domain/format';
import { canReload, failureText } from '../domain/messages';
import type { ScreenProps } from './AdminRoot';
import { PersonTable, ProductTable, WeekTable } from './analytics-tables';
import { CandidateScreen, CustomerListScreen, NameScreen } from './customer-parts';
import { LinkRow } from './list-parts';
import { FailureBand, Loading, LoadFailure, Screen, TitleBar, useLoad } from './parts';
import { PartScreen } from './PartScreen';
import { PeriodDialog } from './PeriodDialog';

type PartName = Extract<Destination, { screen: '集計・顧客管理' }>['part'];
type Data = { dashboard: DashboardData; customers: ListedCustomer[] };
type Mode =
  | { kind: 'dashboard' }
  | { kind: 'customers' }
  | { kind: 'candidates'; group: MergeGroup }
  | { kind: 'name'; person: MergePerson; from: Mode };

const TITLE = '集計・顧客管理';
const DASHBOARD: Mode = { kind: 'dashboard' };
const CUSTOMERS: Mode = { kind: 'customers' };
const TABS = ['豆', '週', 'お客さん'] as const;

type Customers = ModuleOpMap['listCustomers']['data'];
const readCustomers = (api: AdminApi) => attempt(api.call('listCustomers', {}));

function combine(dashboard: Attempt<DashboardData>, list: Attempt<Customers>): Attempt<Data> {
  if (!dashboard.ok) return dashboard;
  if (!list.ok) return list;
  return { ok: true, data: { dashboard: dashboard.data, customers: list.data.customers } };
}

export function AnalyticsScreen({ api, nav, now, part }: ScreenProps & { part: PartName | null }) {
  const { state, setState, reload } = useLoad(async () =>
    combine(...(await Promise.all([attempt(api.call('getDashboard', {})), readCustomers(api)]))),
  );
  const [mode, setMode] = useState<Mode>(part === 'お客さん名の統合' ? CUSTOMERS : DASHBOARD);
  const [tab, setTab] = useState<(typeof TABS)[number]>('豆');
  const [editingPeriod, setEditingPeriod] = useState(part === '集計の期間');
  const [refreshing, setRefreshing] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** 統合を保存した後、まだ集計を更新していないか。 */
  const [unreflected, setUnreflected] = useState(false);
  useEffect(() => window.scrollTo(0, 0), [mode]);

  async function refresh(): Promise<void> {
    setRefreshing(true);
    setFailure(null);
    const dashboard = await attempt(api.call('refreshDashboard', {}));
    // 集計が新しい名前と候補を書くので、お客さんは後に読む
    const result = dashboard.ok ? combine(dashboard, await readCustomers(api)) : dashboard;
    setRefreshing(false);
    if (result.ok) {
      setState({ kind: 'ready', data: result.data });
      setUnreflected(false);
    } else setFailure(result.failure);
  }
  /** 統合の画面を終える。changed なら読み直す。 */
  function finish(to: Mode, changed: boolean): void {
    setMode(to);
    if (!changed) return;
    setUnreflected(true);
    void reload();
  }

  if (mode.kind !== 'dashboard') {
    const toList = () => setMode(CUSTOMERS);
    const toDashboard = () => (part === 'お客さん名の統合' ? nav.back() : setMode(DASHBOARD));
    return (
      <PartScreen title="お客さん名の統合" state={state} onBack={toDashboard} onReload={reload}>
        {({ dashboard, customers }) =>
          mode.kind === 'candidates' ? (
            <CandidateScreen
              {...{ api, now, customers }}
              group={mode.group}
              onBack={toList}
              onDone={() => finish(CUSTOMERS, true)}
              onReload={() => {
                toList();
                void reload();
              }}
            />
          ) : mode.kind === 'name' ? (
            <NameScreen
              {...{ api, now, customers }}
              person={mode.person}
              onDone={(changed) => finish(mode.from, changed)}
              onReload={() => {
                setMode(mode.from);
                void reload();
              }}
            />
          ) : (
            <CustomerListScreen
              {...{ now, customers, unreflected }}
              updatedAt={dashboard.updatedAt}
              onBack={toDashboard}
              onGroup={(group) => setMode({ kind: 'candidates', group })}
              onPerson={(person) => setMode({ kind: 'name', person, from: CUSTOMERS })}
            />
          )
        }
      </PartScreen>
    );
  }

  const data = state.kind === 'ready' ? state.data : null;
  const dashboard = data?.dashboard;
  const pending = data ? countPendingMerges(data.customers) : 0;
  const closePeriod = () => (part === '集計の期間' ? nav.back() : setEditingPeriod(false));
  const collected = dashboard?.updatedAt != null;
  return (
    <Screen
      header={
        <TitleBar title={TITLE} onBack={nav.back}>
          <button
            type="button"
            class="admin__button"
            disabled={refreshing || !data}
            onClick={() => void refresh()}
          >
            集計を更新
          </button>
        </TitleBar>
      }
      dialog={
        dashboard && editingPeriod ? (
          <PeriodDialog
            api={api}
            setting={dashboard.periodSetting}
            onClose={closePeriod}
            onSaved={() => {
              closePeriod();
              if (part !== '集計の期間') void reload();
            }}
            onReload={() => void reload()}
          />
        ) : null
      }
    >
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? <LoadFailure failure={state.failure} onReload={reload} /> : null}
      {failure ? (
        <FailureBand
          title="集計失敗"
          body={failureText(failure, '集計')}
          action={canReload(failure) ? { label: '再集計', run: () => void refresh() } : undefined}
        />
      ) : null}
      {data && dashboard && collected ? (
        <>
          <LinkRow
            row={{
              name: 'お客さん名の統合',
              note: pending > 0 ? `確認待ち ${pending}名` : '確認待ちなし',
            }}
            disabled={refreshing}
            onOpen={() => setMode(CUSTOMERS)}
          />
          <div class="admin__tabs" role="group" aria-label="集計の種類">
            {TABS.map((name) => (
              <button
                key={name}
                type="button"
                class="admin__tab"
                aria-pressed={name === tab}
                onClick={() => setTab(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <div class="admin__period">
            <span>
              {dashboard.period ? `${dashboard.period}　` : ''}
              {shortDateTime(dashboard.updatedAt!, now())} 集計
              {dashboard.period === settingPeriod(dashboard)
                ? null
                : `（設定: ${settingPeriod(dashboard)}）`}
            </span>
            <button
              type="button"
              class="admin__button"
              disabled={refreshing}
              onClick={() => setEditingPeriod(true)}
            >
              期間を変更
            </button>
          </div>
          {unreflected ? <Unreflected /> : null}
          {undatedCount(dashboard, tab === '週') > 0 ? (
            <p class="admin__lead admin__meta">
              受付日時を読めない注文 {undatedCount(dashboard, tab === '週')}件
            </p>
          ) : null}
          {refreshing ? (
            <p class="admin__empty" role="status">
              集計中
            </p>
          ) : null}
          <Table
            {...{ tab, dashboard, now }}
            persons={mergePersons(data.customers)}
            onEdit={(person) => setMode({ kind: 'name', person, from: DASHBOARD })}
            disabled={refreshing}
          />
        </>
      ) : null}
      {dashboard && !collected ? (
        <p class="admin__empty" role={refreshing ? 'status' : undefined}>
          {refreshing ? '集計中' : '未集計'}
        </p>
      ) : null}
    </Screen>
  );
}

/** 統合は、次の集計の更新まで表に反映されない。 */
export const Unreflected = () => (
  <p class="admin__lead admin__meta">お客さん名の変更は「集計を更新」後に反映</p>
);

function Table(props: {
  tab: (typeof TABS)[number];
  dashboard: DashboardData;
  persons: MergePerson[];
  now: () => Date;
  disabled: boolean;
  onEdit: (person: MergePerson) => void;
}) {
  const { tab, dashboard } = props;
  const rows = { 豆: dashboard.byProduct, 週: dashboard.byWeek, お客さん: dashboard.byPerson }[tab];
  if (rows.length === 0) return <p class="admin__empty">{emptyText(dashboard.period)}</p>;
  switch (tab) {
    case '豆':
      return <ProductTable rows={dashboard.byProduct} />;
    case '週':
      return <WeekTable rows={dashboard.byWeek} now={props.now()} />;
    case 'お客さん':
      return (
        <PersonTable
          dashboard={dashboard}
          persons={props.persons}
          now={props.now()}
          disabled={props.disabled}
          onEdit={props.onEdit}
        />
      );
  }
}
