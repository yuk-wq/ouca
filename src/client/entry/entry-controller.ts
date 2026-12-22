// アプリの入口のページの制御（起動、スプラッシュ、失敗画面、再試行）。
// 仕様は docs/to-be/spec/client-entry.md §3。
import type { AppApiResponse } from '../../shared/app-api';
import type { Catalog } from '../../shared/types';
import type { RequestOptions } from '../api/types';
import { isValidSystemVersion, type AppMountFn, type MountedApp } from '../entry-contract';
import { ENTRY_MESSAGES, messageForApiRejection } from './messages';
import {
  SPLASH_LOADING_DELAY_MS,
  SPLASH_MIN_DURATION_MS,
  SPLASH_TIMEOUT_MS,
  isSplashRevisit,
  readSplashLastSeenAt,
  writeSplashLastSeenAt,
} from './splash-timing';

export type EntryElements = {
  splash: HTMLElement;
  loading: HTMLElement;
  error: HTMLElement;
  errorMessage: HTMLElement;
  retryButton: HTMLButtonElement;
  appContainer: HTMLElement;
};

export type VersionModule = {
  mountApp: AppMountFn;
};

export type EntryControllerOptions = {
  elements: EntryElements;
  fetchCatalog: (options?: RequestOptions) => Promise<AppApiResponse<Catalog>>;
  apiUrl: string;
  loadVersion: (systemVersion: string) => Promise<VersionModule>;
  now?: () => number;
};

export type EntryController = {
  start(): Promise<void>;
  dispose(): void;
};

export function createEntryController(options: EntryControllerOptions): EntryController {
  const { elements, fetchCatalog, apiUrl, loadVersion } = options;
  const now = options.now ?? (() => Date.now());

  let mounted: MountedApp | null = null;
  let activeRunId = 0;
  let activeAbort: AbortController | null = null;
  let loadingTimer: ReturnType<typeof setTimeout> | null = null;
  let minDurationTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;

  const clearTimers = () => {
    if (loadingTimer !== null) {
      clearTimeout(loadingTimer);
      loadingTimer = null;
    }
    if (minDurationTimer !== null) {
      clearTimeout(minDurationTimer);
      minDurationTimer = null;
    }
  };

  const cancelActive = () => {
    activeRunId += 1;
    clearTimers();
    if (activeAbort) {
      activeAbort.abort();
      activeAbort = null;
    }
  };

  const showSplash = () => {
    elements.error.hidden = true;
    elements.loading.hidden = true;
    elements.loading.textContent = '';
    elements.splash.hidden = false;
  };

  const showError = (message: string) => {
    clearTimers();
    elements.splash.hidden = true;
    elements.errorMessage.textContent = message;
    elements.retryButton.textContent = ENTRY_MESSAGES.retry;
    elements.error.hidden = false;
  };

  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => {
      minDurationTimer = setTimeout(() => {
        minDurationTimer = null;
        resolve();
      }, ms);
    });

  const run = async (): Promise<void> => {
    if (disposed) return;
    cancelActive();
    const runId = activeRunId;
    const isStale = () => disposed || runId !== activeRunId;

    const startedAt = now();
    const revisit = isSplashRevisit(readSplashLastSeenAt(), startedAt);
    writeSplashLastSeenAt(startedAt);

    showSplash();
    loadingTimer = setTimeout(() => {
      if (!isStale()) {
        elements.loading.textContent = ENTRY_MESSAGES.loading;
        elements.loading.hidden = false;
      }
    }, SPLASH_LOADING_DELAY_MS);

    const abortController = new AbortController();
    activeAbort = abortController;
    const timeoutId = setTimeout(() => {
      abortController.abort();
    }, SPLASH_TIMEOUT_MS);

    try {
      const response = await fetchCatalog({ signal: abortController.signal });
      clearTimeout(timeoutId);
      if (isStale()) return;

      if (!response.ok) {
        showError(messageForApiRejection(response.code));
        return;
      }
      if (!isValidSystemVersion(response.systemVersion)) {
        showError(ENTRY_MESSAGES.versionMissing);
        return;
      }

      let mod: VersionModule;
      try {
        mod = await loadVersion(response.systemVersion);
        if (typeof mod?.mountApp !== 'function') {
          throw new Error('mountApp is missing');
        }
      } catch {
        if (!isStale()) showError(ENTRY_MESSAGES.versionMissing);
        return;
      }
      if (isStale()) return;

      if (!revisit) {
        const remaining = SPLASH_MIN_DURATION_MS - (now() - startedAt);
        if (remaining > 0) {
          await wait(remaining);
          if (isStale()) return;
        }
      }

      clearTimers();
      mounted?.unmount();
      try {
        mounted = mod.mountApp(elements.appContainer, {
          catalog: response.data,
          systemVersion: response.systemVersion,
          apiUrl,
        });
      } catch {
        mounted = null;
        if (!isStale()) showError(ENTRY_MESSAGES.versionMissing);
        return;
      }
      elements.splash.hidden = true;
    } catch {
      clearTimeout(timeoutId);
      if (isStale()) return;
      showError(ENTRY_MESSAGES.networkError);
    } finally {
      if (activeAbort === abortController) {
        activeAbort = null;
      }
    }
  };

  const onRetry = () => {
    void run();
  };
  elements.retryButton.addEventListener('click', onRetry);

  return {
    start: () => run(),
    dispose() {
      disposed = true;
      cancelActive();
      elements.retryButton.removeEventListener('click', onRetry);
      mounted?.unmount();
      mounted = null;
    },
  };
}
