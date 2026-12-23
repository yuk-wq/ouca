// アプリの入口のページの起動スクリプト（docs/to-be/spec/client-entry.md）。
// 注文を送る処理（placeOrder）と端末の保存（お気に入り、前回の名前、端末ID）はここには置かない。
import { fetchCatalog } from '../api/catalog';
import { buildVersionAssetUrls, resolveEntryApiUrl } from '../entry-contract';
import { createEntryController, type EntryElements, type VersionModule } from './entry-controller';

function ensureStylesheet(href: string): void {
  const existing = document.querySelector(`link[rel="stylesheet"][href="${CSS.escape(href)}"]`);
  if (existing) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
}

async function loadVersionFromPath(systemVersion: string): Promise<VersionModule> {
  const { jsUrl, cssUrl } = buildVersionAssetUrls(systemVersion);
  // 稼働中のシステムのバージョンごとに読み込む先が変わるので、Vite の事前解決から外す
  const loaded = (await import(/* @vite-ignore */ jsUrl)) as Partial<VersionModule>;
  if (typeof loaded?.mountApp !== 'function') {
    throw new Error('mountApp is missing');
  }
  // JS の読み込みと mountApp の存在を確認できた後だけ CSS を追加し、未検出時に不要な <link> を残さない
  ensureStylesheet(cssUrl);
  return loaded as VersionModule;
}

async function loadDevMockModule(): Promise<VersionModule> {
  const [{ h, render }, { createDevMockApi }, { AppRoot }, { createBrowserBackNavigation }] =
    await Promise.all([
      import('preact'),
      import('../api/dev-mock'),
      import('../view/AppRoot'),
      import('../state/back-navigation'),
      import('../view/app.css'),
    ]);
  const api = await createDevMockApi(window.location.search);
  const backNavigation = createBrowserBackNavigation();
  return {
    mountApp(container, props) {
      render(
        h(AppRoot, {
          catalog: props.catalog,
          systemVersion: props.systemVersion,
          api,
          backNavigation,
        }),
        container,
      );
      return {
        unmount() {
          render(null, container);
        },
      };
    },
  };
}

function getElements(): EntryElements {
  const splash = document.getElementById('splash');
  const loading = document.getElementById('splash-loading');
  const error = document.getElementById('entry-error');
  const errorMessage = document.getElementById('entry-error-message');
  const retryButton = document.getElementById('entry-retry');
  const appContainer = document.getElementById('app');
  if (!splash || !loading || !error || !errorMessage || !retryButton || !appContainer) {
    throw new Error('Entry DOM elements are missing');
  }
  return {
    splash,
    loading,
    error,
    errorMessage,
    retryButton: retryButton as HTMLButtonElement,
    appContainer,
  };
}

const apiUrl = resolveEntryApiUrl(
  import.meta.env.VITE_API_URL,
  document.documentElement.dataset.apiUrl,
);

async function bootstrap(): Promise<void> {
  const useDevMock = import.meta.env.DEV && apiUrl === '';
  // 本番の入口バンドルに mock/catalog.json や注文・端末保存を含めないため、開発時だけモックを動的読み込みする
  const loadCatalog = useDevMock
    ? async () => {
        const { createDevMockApi } = await import('../api/dev-mock');
        return (await createDevMockApi(window.location.search)).getCatalog();
      }
    : (reqOptions?: { signal?: AbortSignal }) => fetchCatalog(apiUrl, { reqOptions });

  const controller = createEntryController({
    elements: getElements(),
    fetchCatalog: loadCatalog,
    apiUrl,
    loadVersion: (systemVersion) =>
      useDevMock ? loadDevMockModule() : loadVersionFromPath(systemVersion),
  });

  await controller.start();
}

void bootstrap();
