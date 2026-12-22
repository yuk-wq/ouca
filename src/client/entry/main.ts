// アプリの入口のページの起動スクリプト（docs/to-be/spec/client-entry.md）。
import { createGasApi } from '../api/gas';
import type { AppApiClient } from '../api/types';
import { buildVersionAssetUrls } from '../entry-contract';
import { createBrowserClientStorage } from '../state/storage';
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

const apiUrl =
  (import.meta.env.VITE_API_URL as string | undefined) ??
  document.documentElement.dataset.apiUrl ??
  '';

async function bootstrap(): Promise<void> {
  const useDevMock = import.meta.env.DEV && apiUrl.trim() === '';
  // 本番の入口バンドルに mock/catalog.json を混ぜないため、開発時だけモックを動的読み込みする
  const api: AppApiClient = useDevMock
    ? (await import('../api/mock')).createMockApi()
    : createGasApi(apiUrl);
  const storage = createBrowserClientStorage();

  const controller = createEntryController({
    elements: getElements(),
    api,
    apiUrl,
    storage,
    loadVersion: (systemVersion) =>
      useDevMock
        ? (import('../app-mount') as Promise<VersionModule>)
        : loadVersionFromPath(systemVersion),
  });

  await controller.start();
}

void bootstrap();
