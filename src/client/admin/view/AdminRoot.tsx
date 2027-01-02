// 管理画面の根の部品。画面の重なりと、どの画面でも起きる拒否（所有アカウント認証、初期設定）を持つ。
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { AdminApi } from '../api/types';
import { NOT_OWNER, NOT_SET_UP } from '../domain/messages';
import { AnalyticsScreen } from './AnalyticsScreen';
import { AppSettingsScreen } from './AppSettingsScreen';
import { ChangesScreen } from './ChangesScreen';
import { CommonSettingsScreen } from './CommonSettingsScreen';
import { HomeScreen } from './HomeScreen';
import { OrdersScreen } from './OrdersScreen';
import { PendingScreen } from './PendingScreen';
import { ProductFormScreen } from './ProductFormScreen';
import { ProductListScreen } from './ProductListScreen';
import { ReceptionScreen } from './ReceptionScreen';
import type { Navigation, Route } from './routes';
import { SystemUpdateScreen } from './SystemUpdateScreen';

type Blocked = 'NOT_OWNER' | 'NOT_SET_UP';

/** どの操作でも、画面を出せない拒否が返ったら onBlocked に知らせる。 */
function guard(api: AdminApi, onBlocked: (code: Blocked) => void): AdminApi {
  const watch = async <T extends { ok: boolean }>(request: Promise<T>): Promise<T> => {
    const result = await request;
    const code = (result as { code?: string }).code;
    if (code === 'NOT_OWNER' || code === 'NOT_SET_UP') onBlocked(code);
    return result;
  };
  return {
    call: (op, args) => watch(api.call(op, args)),
    callLoader: (op, args) => watch(api.callLoader(op, args)),
  };
}

function BlockedScreen({ code }: { code: Blocked }) {
  if (code === 'NOT_SET_UP') return <p class="admin__empty">{NOT_SET_UP}</p>;
  return (
    <main class="admin__main admin__blocked">
      <h1 class="admin__title">{NOT_OWNER.heading}</h1>
      <ul>
        {NOT_OWNER.guides.map((guide) => (
          <li key={guide}>{guide}</li>
        ))}
      </ul>
    </main>
  );
}

const systemNow = (): Date => new Date();

export function AdminRoot({ api, now = systemNow }: { api: AdminApi; now?: () => Date }) {
  const [blocked, setBlocked] = useState<Blocked | null>(null);
  const [stack, setStack] = useState<Route[]>([{ name: 'home' }]);
  const guarded = useMemo(() => guard(api, setBlocked), [api]);
  const nav = useMemo<Navigation>(
    () => ({
      // 公開に成功した通知は、ホームに戻った直後だけ出す
      open: (route) =>
        setStack((s) => [
          ...s.map((r): Route => (r.name === 'home' ? { name: 'home' } : r)),
          route,
        ]),
      back: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
      home: (options) => setStack([{ name: 'home', ...options }]),
    }),
    [],
  );
  useEffect(() => window.scrollTo(0, 0), [stack]);

  const route = stack[stack.length - 1]!;
  const common = { api: guarded, nav, now };
  return (
    <div class="ouca-admin">
      {blocked ? (
        <BlockedScreen code={blocked} />
      ) : route.name === 'home' ? (
        <HomeScreen {...common} published={route.published ?? false} />
      ) : route.name === 'products' ? (
        <ProductListScreen {...common} />
      ) : route.name === 'changes' ? (
        <ChangesScreen {...common} />
      ) : route.name === 'orders' ? (
        <OrdersScreen {...common} />
      ) : (
        // 同じ画面を続けて開いても、前の入力を引き継がない
        <EditorRoute key={stack.length} {...common} route={route} />
      )}
    </div>
  );
}

export type ScreenProps = { api: AdminApi; nav: Navigation; now: () => Date };

function EditorRoute({
  route: { place, target },
  ...props
}: ScreenProps & { route: Extract<Route, { name: 'editor' }> }) {
  switch (place.screen) {
    case '受付の停止・再開':
      return <ReceptionScreen {...props} />;
    case '豆の追加・編集':
      return <ProductFormScreen {...props} target={target} />;
    case '商品の共通設定':
      return (
        <CommonSettingsScreen
          {...props}
          part={'part' in place ? place.part : null}
          target={target}
        />
      );
    case '注文・アプリの設定':
      return (
        <AppSettingsScreen {...props} part={'part' in place ? place.part : null} target={target} />
      );
    case '集計・顧客管理':
      return <AnalyticsScreen {...props} part={'part' in place ? place.part : null} />;
    case 'システム更新':
      return <SystemUpdateScreen {...props} />;
    default:
      return <PendingScreen place={place} target={target} nav={props.nav} />;
  }
}
