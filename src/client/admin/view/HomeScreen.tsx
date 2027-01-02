// ホーム（docs/to-be/admin-requirements.md §5.2）。
import type { HomeData, LoaderOpMap } from '../../../shared/admin-api';
import { formatVersionLabel } from '../../../shared/version';
import { attempt } from '../api/attempt';
import { homeDateTime } from '../domain/format';
import type { ScreenProps } from './AdminRoot';
import { Loading, LoadFailure, Notice, Screen, Section, useLoad } from './parts';
import type { Route } from './routes';

type Version = LoaderOpMap['getSystemVersion']['data'];
type Badge = { text: string; tone: 'info' | 'danger' };
type Row = { name: string; note?: string; badge?: Badge | null; route: Route };

const editor = (
  screen: Extract<Route, { name: 'editor' }>['place']['screen'],
): Extract<Route, { name: 'editor' }> => ({
  name: 'editor',
  place: { screen } as Extract<Route, { name: 'editor' }>['place'],
  target: null,
});

function receptionBadge(home: HomeData | null): Badge | null {
  if (!home) return null;
  if (home.accepting === null) return { text: '公開前', tone: 'info' };
  return home.accepting ? { text: '受付中', tone: 'info' } : { text: '停止中', tone: 'danger' };
}

/** home と version は、読めていなければ null。読めなくても、7行はそのまま出す。 */
function sectionsOf(
  home: HomeData | null,
  version: Version | null,
): { name: string; rows: Row[] }[] {
  const systemVersion = home?.systemVersion ?? version?.systemVersion;
  return [
    {
      name: 'お店の営業',
      rows: [
        {
          name: '受付の停止・再開',
          note: '休業・発送予定の案内',
          badge: receptionBadge(home),
          route: editor('受付の停止・再開'),
        },
      ],
    },
    {
      name: '商品管理',
      rows: [
        { name: '商品の共通設定', route: editor('商品の共通設定') },
        { name: '豆の追加・編集', route: { name: 'products' } },
      ],
    },
    {
      name: '注文管理',
      rows: [
        { name: '注文を見る', route: { name: 'orders' } },
        {
          name: '注文・アプリの設定',
          badge:
            home && home.notifyFailures7d > 0
              ? { text: `送信失敗 ${home.notifyFailures7d}件`, tone: 'danger' }
              : null,
          route: editor('注文・アプリの設定'),
        },
        {
          name: '集計・顧客管理',
          badge:
            home && home.pendingMergeCount > 0
              ? { text: `確認待ち ${home.pendingMergeCount}名`, tone: 'info' }
              : null,
          route: editor('集計・顧客管理'),
        },
      ],
    },
    {
      name: 'システム',
      rows: [
        {
          name: 'システム更新',
          note: systemVersion ? formatVersionLabel(systemVersion) : undefined,
          badge:
            version && version.stoppedAt !== null ? { text: '更新停止', tone: 'danger' } : null,
          route: editor('システム更新'),
        },
      ],
    },
  ];
}

export function HomeScreen({ api, nav, now, published }: ScreenProps & { published: boolean }) {
  const { state, reload } = useLoad(() => attempt(api.call('getHome', {})));
  const { state: versionState } = useLoad(() => attempt(api.callLoader('getSystemVersion', {})));
  const home = state.kind === 'ready' ? state.data : null;
  const version = versionState.kind === 'ready' ? versionState.data : null;
  const toChanges = { label: '変更内容を確認', run: () => nav.open({ name: 'changes' }) };

  return (
    <Screen
      header={
        <div class="admin__home-title">
          <h1 class="admin__title">OUCA_ADMIN</h1>
          {home?.publishedAt ? (
            <p class="admin__meta">最終公開日時　{homeDateTime(home.publishedAt, now())}</p>
          ) : null}
        </div>
      }
      footer={
        <>
          {published ? <Notice tone="info" title="注文アプリに公開しました" /> : null}
          {home?.needsRepublish ? (
            <Notice
              tone="warning"
              title="メニューの再公開が必要"
              body="未公開の変更も同時に公開されます"
              action={toChanges}
            />
          ) : home?.hasUnpublishedChanges ? (
            <Notice
              tone="warning"
              title={unpublishedText(home.unpublishedCount)}
              action={toChanges}
            />
          ) : null}
          {home && home.newOrderCount > 0 ? (
            <Notice
              tone="info"
              title={`新規注文が${home.newOrderCount}件あります`}
              action={{ label: '注文を確認', run: () => nav.open({ name: 'orders' }) }}
            />
          ) : null}
        </>
      }
    >
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? <LoadFailure failure={state.failure} onReload={reload} /> : null}
      {sectionsOf(home, version).map((section) => (
        <Section key={section.name} name={section.name}>
          {section.rows.map((row) => (
            <button
              key={row.name}
              type="button"
              class="admin__row admin__row--link"
              onClick={() => nav.open(row.route)}
            >
              <span class="admin__row-title">
                <span data-name>{row.name}</span>
                {row.badge ? (
                  <span class={`admin__badge admin__badge--${row.badge.tone}`}>
                    {row.badge.text}
                  </span>
                ) : null}
              </span>
              {row.note ? <span class="admin__meta">{row.note}</span> : null}
            </button>
          ))}
        </Section>
      ))}
    </Screen>
  );
}

/** 下部の通知の文。件数を数えられないときは件数を出さない。 */
export const unpublishedText = (count: number | null): string =>
  count === null ? '未公開の変更があります' : `未公開の変更 ${count}件`;
