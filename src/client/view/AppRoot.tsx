// お客さんの画面の根の部品。入口のページなしでも単独で描画できる（設計書 §4.6、公開前のプレビュー対応）。
import { createContext, type RefObject } from 'preact';
import { useMemo, useRef } from 'preact/hooks';
import type { Catalog } from '../../shared/types';
import { formatVersionLabel } from '../../shared/version';
import type { AppApiClient } from '../api/types';
import { createBrowserClientStorage, type ClientStorage } from '../state/storage';
import { resolveClosedMessage, resolveText } from './texts';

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
};

export function AppRoot({ catalog, systemVersion, api, storage }: AppRootProps) {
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

  const heading = resolveText(catalog.texts, '見出し');
  const tagline = resolveText(catalog.texts, 'タグライン');
  const orderHeading = resolveText(catalog.texts, '注文フォームの見出し');
  const orderButton = resolveText(catalog.texts, '注文ボタン');
  const notice = catalog.settings.notice.trim();
  const isAccepting = catalog.settings.accepting;
  const versionLabel = formatVersionLabel(systemVersion);

  return (
    <AppRuntimeContext.Provider value={runtimeValue}>
      <AppContainerContext.Provider value={containerValue}>
        <div class="ouca-app" ref={rootRef}>
          <div class="ouca-app__scroll" ref={scrollRef}>
            <header class="ouca-app__header">
              <h1 class="ouca-app__title">{heading}</h1>
              {isAccepting && tagline !== '' ? <p class="ouca-app__tagline">{tagline}</p> : null}
            </header>

            {notice !== '' ? <p class="ouca-app__notice">{notice}</p> : null}

            {isAccepting ? (
              <main>
                <ul class="ouca-app__products">
                  {catalog.products.map((product) => (
                    <li key={product.id} class="ouca-app__product">
                      <h2 class="ouca-app__product-name">{product.name}</h2>
                      <p class="ouca-app__product-meta">
                        {product.category} / ¥{product.price100g}（100g）
                        {product.soldOut ? ' / 売り切れ' : ''}
                      </p>
                    </li>
                  ))}
                </ul>

                <section class="ouca-app__order-section">
                  <h2 class="ouca-app__order-heading">{orderHeading}</h2>
                  <button type="button" class="ouca-app__order-button">
                    {orderButton}
                  </button>
                </section>
              </main>
            ) : (
              <main>
                <p class="ouca-app__closed">
                  {resolveClosedMessage(catalog.settings.closedMessage)}
                </p>
              </main>
            )}
          </div>

          <div class="ouca-app__overlay" ref={overlayRef} />
          <p class="ouca-app__version" aria-label="システムのバージョン">
            {versionLabel}
          </p>
        </div>
      </AppContainerContext.Provider>
    </AppRuntimeContext.Provider>
  );
}
