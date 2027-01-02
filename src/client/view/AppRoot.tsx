// お客さんの画面の根の部品。入口のページなしでも単独で描画できる（設計書 §4.6、公開前のプレビュー対応）。
import { createContext, type RefObject } from 'preact';
import { useMemo, useRef } from 'preact/hooks';
import type { Catalog } from '../../shared/types';
import { formatVersionLabel } from '../../shared/version';
import type { AppApiClient } from '../api/types';
import { isLowHeight } from '../domain/screen-size';
import type { BackNavigation } from '../state/back-navigation';
import { createBrowserClientStorage, type ClientStorage } from '../state/storage';
import { useOrderScreen } from '../state/use-order-screen';
import { useRootHeight } from '../state/use-root-height';
import { ClosedScreen, DoneScreen } from './DoneScreen';
import { MenuScreen } from './MenuScreen';
import { MESSAGES } from './messages';
import { OrderScreen } from './OrderScreen';
import { ProductSheet } from './ProductSheet';
import { ResultNotice } from './ResultNotice';
import { TotalBar } from './TotalBar';

export type AppRuntimeContextValue = {
  api: AppApiClient;
  storage: ClientStorage;
  systemVersion: string;
};

export type AppContainerContextValue = {
  rootRef: RefObject<HTMLDivElement | null>;
  scrollRef: RefObject<HTMLDivElement | null>;
  overlayRef: RefObject<HTMLDivElement | null>;
};

export const AppRuntimeContext = createContext<AppRuntimeContextValue | null>(null);
export const AppContainerContext = createContext<AppContainerContextValue | null>(null);

export type AppRootProps = {
  catalog: Catalog;
  systemVersion: string;
  api: AppApiClient;
  storage?: ClientStorage;
  /** ブラウザの「戻る」の扱い。省略すると履歴を使わない（公開前のプレビュー）。 */
  backNavigation?: BackNavigation;
  /** ページの読み込み直し。 */
  reload?: () => void;
  /** 渡すと、注文のボタンで注文を送らずに、これを呼ぶ（公開前のプレビュー）。 */
  onOrderBlocked?: () => void;
};

export function AppRoot({
  catalog,
  systemVersion,
  api,
  storage,
  backNavigation,
  reload = () => window.location.reload(),
  onOrderBlocked,
}: AppRootProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);

  const resolvedStorage = useMemo(() => storage ?? createBrowserClientStorage(), [storage]);
  const runtimeValue = useMemo<AppRuntimeContextValue>(
    () => ({ api, storage: resolvedStorage, systemVersion }),
    [api, resolvedStorage, systemVersion],
  );
  const containerValue = useMemo<AppContainerContextValue>(
    () => ({ rootRef, scrollRef, overlayRef }),
    [],
  );

  const state = useOrderScreen({
    catalog,
    systemVersion,
    api,
    storage: resolvedStorage,
    backNavigation,
    scrollRef,
    onOrderBlocked,
  });
  const low = isLowHeight(useRootHeight(rootRef));
  const { screen, notice } = state;
  const sheetProduct = state.catalog.products.find((p) => p.id === state.sheetId);
  const shopping = screen === 'menu' || screen === 'order';
  // シートが出ている間は、後ろの画面を操作できないようにする
  const inert = sheetProduct ? true : undefined;

  return (
    <AppRuntimeContext.Provider value={runtimeValue}>
      <AppContainerContext.Provider value={containerValue}>
        <div class="ouca-app" ref={rootRef}>
          <div class="ouca-app__scroll" ref={scrollRef} inert={inert}>
            {screen === 'menu' ? <MenuScreen state={state} low={low} /> : null}
            {screen === 'order' ? <OrderScreen state={state} /> : null}
            {screen === 'done' && state.completed ? (
              <DoneScreen
                catalog={state.catalog}
                completed={state.completed}
                onBack={state.goToMenu}
              />
            ) : null}
            {screen === 'closed' ? <ClosedScreen catalog={state.catalog} /> : null}
            <p class="ouca-app__version" aria-label={MESSAGES.version}>
              {formatVersionLabel(systemVersion)}
            </p>
          </div>

          {shopping ? (
            <div class="ouca-app__footer" inert={inert}>
              {notice ? (
                <ResultNotice
                  notice={notice}
                  catalog={state.catalog}
                  onClose={state.dismissNotice}
                  onReload={reload}
                />
              ) : null}
              <TotalBar state={state} />
            </div>
          ) : null}

          <div class="ouca-app__overlay" ref={overlayRef}>
            {sheetProduct ? <ProductSheet product={sheetProduct} state={state} /> : null}
          </div>
        </div>
      </AppContainerContext.Provider>
    </AppRuntimeContext.Provider>
  );
}
