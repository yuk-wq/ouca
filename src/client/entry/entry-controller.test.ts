// #33 アプリの入口のページの起動・スプラッシュ・失敗画面・再試行のテスト。
// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppApiResponse } from '../../shared/app-api';
import type { Catalog } from '../../shared/types';
import { ApiTransportError, type AppApiClient } from '../api';
import { buildVersionAssetUrls, isValidSystemVersion, type AppMountProps } from '../entry-contract';
import { ENTRY_MESSAGES } from './messages';
import {
  SPLASH_LAST_SEEN_KEY,
  SPLASH_LOADING_DELAY_MS,
  SPLASH_MIN_DURATION_MS,
  SPLASH_TIMEOUT_MS,
} from './splash-timing';
import { createEntryController, type EntryElements } from './entry-controller';
import catalogJson from '../../../mock/catalog.json';

const sampleCatalog = catalogJson as Catalog;

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setupDom(): EntryElements {
  document.body.innerHTML = `
    <div id="splash" data-testid="splash">
      <div id="splash-loading" hidden></div>
    </div>
    <section id="error" hidden>
      <p id="error-message"></p>
      <button id="retry" type="button"></button>
    </section>
    <div id="app"></div>
  `;
  return {
    splash: document.getElementById('splash')!,
    loading: document.getElementById('splash-loading')!,
    error: document.getElementById('error')!,
    errorMessage: document.getElementById('error-message')!,
    retryButton: document.getElementById('retry') as HTMLButtonElement,
    appContainer: document.getElementById('app')!,
  };
}

function makeMockApiClient(getCatalog: AppApiClient['getCatalog']): AppApiClient {
  return {
    getCatalog,
    placeOrder: vi.fn(),
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-22T12:00:00Z'));
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('入口のページのバージョン検証', () => {
  it('有効な semver だけを許可し、不正なパス文字列を拒否する', () => {
    expect(isValidSystemVersion('1.3.0')).toBe(true);
    expect(isValidSystemVersion('v1.3.0')).toBe(true);
    expect(isValidSystemVersion('1.3.0-beta.1')).toBe(true);
    expect(isValidSystemVersion('')).toBe(false);
    expect(isValidSystemVersion('../evil')).toBe(false);
    expect(isValidSystemVersion('1.3.0/extra')).toBe(false);
    expect(buildVersionAssetUrls('1.3.0')).toEqual({
      jsUrl: '/v1.3.0/app.js',
      cssUrl: '/v1.3.0/app.css',
    });
  });
});

describe('入口のページの制御', () => {
  it('シナリオ: 入口のページが getCatalog を呼び、そのバージョンの画面を読み込む', async () => {
    const elements = setupDom();
    const getCatalog = vi.fn<AppApiClient['getCatalog']>(async () => ({
      ok: true,
      systemVersion: '1.3.0',
      data: sampleCatalog,
    }));
    const mountCalls: AppMountProps[] = [];
    const loadVersion = vi.fn(async (version: string) => {
      expect(version).toBe('1.3.0');
      return {
        mountApp: (container: HTMLElement, props: AppMountProps) => {
          mountCalls.push(props);
          container.textContent = 'mounted';
          return {
            unmount: () => {
              container.textContent = '';
            },
          };
        },
      };
    });

    const controller = createEntryController({
      elements,
      api: makeMockApiClient(getCatalog),
      apiUrl: 'https://example.com/exec',
      loadVersion,
    });
    const run = controller.start();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(SPLASH_MIN_DURATION_MS);
    await run;

    expect(getCatalog).toHaveBeenCalledTimes(1);
    expect(loadVersion).toHaveBeenCalledWith('1.3.0');
    expect(mountCalls).toHaveLength(1);
    expect(mountCalls[0]).toMatchObject({
      catalog: sampleCatalog,
      systemVersion: '1.3.0',
      apiUrl: 'https://example.com/exec',
    });
    expect(elements.splash.hidden).toBe(true);
    expect(elements.appContainer.textContent).toBe('mounted');
  });

  it('シナリオ: 最新のメニューが届くまで、スプラッシュを出したままにする', async () => {
    const elements = setupDom();
    const deferred = createDeferred<AppApiResponse<Catalog>>();
    const loadVersion = vi.fn();
    const controller = createEntryController({
      elements,
      api: makeMockApiClient(() => deferred.promise),
      apiUrl: 'https://example.com/exec',
      loadVersion,
    });

    const run = controller.start();
    await flushMicrotasks();
    expect(elements.splash.hidden).toBe(false);
    expect(elements.appContainer.children.length).toBe(0);
    expect(loadVersion).not.toHaveBeenCalled();

    deferred.resolve({ ok: true, systemVersion: '1.3.0', data: sampleCatalog });
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(SPLASH_MIN_DURATION_MS);
    await run;
  });

  it('シナリオ: 前に開いたことがあっても、前回のメニューは出ない', async () => {
    const elements = setupDom();
    // 1回目を開いて完了する
    const first = createEntryController({
      elements,
      api: makeMockApiClient(async () => ({
        ok: true,
        systemVersion: '1.3.0',
        data: sampleCatalog,
      })),
      apiUrl: 'https://example.com/exec',
      loadVersion: async () => ({
        mountApp: (container) => {
          container.textContent = sampleCatalog.products[0]!.name;
          return { unmount: () => (container.textContent = '') };
        },
      }),
    });
    const firstRun = first.start();
    await vi.advanceTimersByTimeAsync(SPLASH_MIN_DURATION_MS);
    await firstRun;

    // 端末にメニューが保存されていないこと
    const allStored = [
      ...Array.from({ length: window.localStorage.length }, (_, i) => {
        const k = window.localStorage.key(i)!;
        return `${k}:${window.localStorage.getItem(k)}`;
      }),
      ...Array.from({ length: window.sessionStorage.length }, (_, i) => {
        const k = window.sessionStorage.key(i)!;
        return `${k}:${window.sessionStorage.getItem(k)}`;
      }),
    ].join('\n');
    expect(allStored).not.toContain(sampleCatalog.products[0]!.name);
    expect(allStored).not.toContain(sampleCatalog.version);

    // 2回目を開き、応答待ちの間はスプラッシュのまま
    const elements2 = setupDom();
    const deferred = createDeferred<AppApiResponse<Catalog>>();
    const second = createEntryController({
      elements: elements2,
      api: makeMockApiClient(() => deferred.promise),
      apiUrl: 'https://example.com/exec',
      loadVersion: vi.fn(),
    });
    const secondRun = second.start();
    await flushMicrotasks();

    expect(elements2.splash.hidden).toBe(false);
    expect(elements2.appContainer.textContent).toBe('');

    deferred.resolve({ ok: true, systemVersion: '1.3.0', data: sampleCatalog });
    await secondRun;
  });

  it('シナリオ: 応答のシステムのバージョンが null なら、読み込み失敗の画面が出る', async () => {
    const elements = setupDom();
    const loadVersion = vi.fn();
    const controller = createEntryController({
      elements,
      api: makeMockApiClient(async () => ({
        ok: false,
        systemVersion: null,
        code: 'NOT_SET_UP',
        detail: 'not set up',
      })),
      apiUrl: 'https://example.com/exec',
      loadVersion,
    });

    await controller.start();

    expect(loadVersion).not.toHaveBeenCalled();
    expect(elements.splash.hidden).toBe(true);
    expect(elements.error.hidden).toBe(false);
    expect(elements.errorMessage.textContent).toBe(ENTRY_MESSAGES.notSetUp);
    expect(elements.retryButton.textContent).toBe(ENTRY_MESSAGES.retry);
  });

  it('シナリオ: メニューを読み込めなければ読み込み失敗の画面が出る', async () => {
    const cases: Array<{ run: AppApiClient['getCatalog']; expectedMessage: string }> = [
      {
        run: async () => {
          throw new ApiTransportError('network');
        },
        expectedMessage: ENTRY_MESSAGES.networkError,
      },
      {
        run: async () => ({
          ok: false,
          systemVersion: '1.3.0',
          code: 'FAILED',
          detail: 'boom',
        }),
        expectedMessage: ENTRY_MESSAGES.rejected,
      },
      {
        run: async () => ({
          ok: false,
          systemVersion: '1.3.0',
          code: 'BAD_REQUEST',
          detail: 'bad',
        }),
        expectedMessage: ENTRY_MESSAGES.rejected,
      },
      {
        run: async () => ({
          ok: false,
          systemVersion: '1.3.0',
          code: 'UNKNOWN_OP',
          detail: 'unknown',
        }),
        expectedMessage: ENTRY_MESSAGES.rejected,
      },
      {
        run: async () => ({
          ok: false,
          systemVersion: '1.3.0',
          code: 'NOT_SET_UP',
          detail: 'not set up',
        }),
        expectedMessage: ENTRY_MESSAGES.notSetUp,
      },
    ];

    for (const c of cases) {
      const elements = setupDom();
      const loadVersion = vi.fn();
      const controller = createEntryController({
        elements,
        api: makeMockApiClient(c.run),
        apiUrl: 'https://example.com/exec',
        loadVersion,
      });

      await controller.start();

      expect(loadVersion).not.toHaveBeenCalled();
      expect(elements.error.hidden).toBe(false);
      expect(elements.errorMessage.textContent).toBe(c.expectedMessage);
      expect(elements.retryButton.hidden).toBe(false);
      expect(elements.retryButton.textContent).toBe(ENTRY_MESSAGES.retry);
    }
  });

  it('シナリオ: もう一度読み込むボタンを押すと、メニューを取り直す', async () => {
    const elements = setupDom();
    const retryDeferred = createDeferred<AppApiResponse<Catalog>>();
    const getCatalog = vi
      .fn<AppApiClient['getCatalog']>()
      .mockRejectedValueOnce(new ApiTransportError('network'))
      .mockImplementationOnce(() => retryDeferred.promise);

    const controller = createEntryController({
      elements,
      api: makeMockApiClient(getCatalog),
      apiUrl: 'https://example.com/exec',
      loadVersion: async () => ({
        mountApp: (container) => {
          container.textContent = 'loaded-after-retry';
          return { unmount: () => (container.textContent = '') };
        },
      }),
    });

    await controller.start();
    expect(elements.error.hidden).toBe(false);
    expect(getCatalog).toHaveBeenCalledTimes(1);

    elements.retryButton.click();
    await flushMicrotasks();

    // 応答待ちの間はスプラッシュに戻り、エラー画面が隠れていること
    expect(elements.splash.hidden).toBe(false);
    expect(elements.error.hidden).toBe(true);
    expect(getCatalog).toHaveBeenCalledTimes(2);

    retryDeferred.resolve({ ok: true, systemVersion: '1.3.0', data: sampleCatalog });
    await flushMicrotasks();

    expect(elements.error.hidden).toBe(true);
    expect(elements.appContainer.textContent).toBe('loaded-after-retry');
    expect(elements.splash.hidden).toBe(true);
  });

  it('シナリオ: 応答が返らないまま決めた時間を過ぎたら、読み込み失敗の画面が出る', async () => {
    const elements = setupDom();
    let aborted = false;
    const controller = createEntryController({
      elements,
      api: makeMockApiClient((options) => {
        return new Promise((_resolve, reject) => {
          options?.signal?.addEventListener('abort', () => {
            aborted = true;
            reject(new DOMException('aborted', 'AbortError'));
          });
        });
      }),
      apiUrl: 'https://example.com/exec',
      loadVersion: vi.fn(),
    });

    const run = controller.start();
    await vi.advanceTimersByTimeAsync(SPLASH_TIMEOUT_MS);
    await run;

    expect(aborted).toBe(true);
    expect(elements.splash.hidden).toBe(true);
    expect(elements.error.hidden).toBe(false);
    expect(elements.errorMessage.textContent).toBe(ENTRY_MESSAGES.networkError);
    expect(elements.retryButton.textContent).toBe(ENTRY_MESSAGES.retry);
  });

  it('シナリオ: 開くとスプラッシュが先に出て、準備ができたら消える', async () => {
    const elements = setupDom();
    const controller = createEntryController({
      elements,
      api: makeMockApiClient(async () => ({
        ok: true,
        systemVersion: '1.3.0',
        data: sampleCatalog,
      })),
      apiUrl: 'https://example.com/exec',
      loadVersion: async () => ({
        mountApp: (container) => {
          container.textContent = 'ready';
          return { unmount: () => (container.textContent = '') };
        },
      }),
    });

    const run = controller.start();
    await flushMicrotasks();

    expect(elements.splash.hidden).toBe(false);
    await vi.advanceTimersByTimeAsync(SPLASH_MIN_DURATION_MS - 1);
    expect(elements.splash.hidden).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await run;
    expect(elements.splash.hidden).toBe(true);
    expect(elements.appContainer.textContent).toBe('ready');
  });

  it('シナリオ: 続けて開き直したときは、最低表示時間を待たない', async () => {
    window.localStorage.setItem(SPLASH_LAST_SEEN_KEY, String(Date.now() - 60_000));
    const elements = setupDom();
    const deferred = createDeferred<AppApiResponse<Catalog>>();
    const controller = createEntryController({
      elements,
      api: makeMockApiClient(() => deferred.promise),
      apiUrl: 'https://example.com/exec',
      loadVersion: async () => ({
        mountApp: (container) => {
          container.textContent = 'fast';
          return { unmount: () => (container.textContent = '') };
        },
      }),
    });

    const run = controller.start();
    await flushMicrotasks();
    expect(elements.splash.hidden).toBe(false);

    deferred.resolve({ ok: true, systemVersion: '1.3.0', data: sampleCatalog });
    await run;

    expect(elements.splash.hidden).toBe(true);
    expect(elements.appContainer.textContent).toBe('fast');
  });

  it('シナリオ: 端末の保存が使えなくても画面は動く', async () => {
    window.localStorage.setItem(SPLASH_LAST_SEEN_KEY, String(Date.now() - 10_000));
    const origLocal = Object.getOwnPropertyDescriptor(window, 'localStorage');
    const origSession = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    const throwBlocked = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    Object.defineProperty(window, 'localStorage', { configurable: true, get: throwBlocked });
    Object.defineProperty(window, 'sessionStorage', { configurable: true, get: throwBlocked });

    try {
      const elements = setupDom();
      const controller = createEntryController({
        elements,
        api: makeMockApiClient(async () => ({
          ok: true,
          systemVersion: '1.3.0',
          data: sampleCatalog,
        })),
        apiUrl: 'https://example.com/exec',
        loadVersion: async () => ({
          mountApp: (container) => {
            container.textContent = 'ok-without-storage';
            return { unmount: () => (container.textContent = '') };
          },
        }),
      });

      const run = controller.start();
      await flushMicrotasks();
      expect(elements.splash.hidden).toBe(false);

      await vi.advanceTimersByTimeAsync(SPLASH_MIN_DURATION_MS - 1);
      expect(elements.splash.hidden).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      await run;
      expect(elements.splash.hidden).toBe(true);
      expect(elements.appContainer.textContent).toBe('ok-without-storage');
    } finally {
      if (origLocal) Object.defineProperty(window, 'localStorage', origLocal);
      if (origSession) Object.defineProperty(window, 'sessionStorage', origSession);
    }
  });

  it('シナリオ: 待ちが長いときは、スプラッシュに読み込み中であることが出る', async () => {
    const elements = setupDom();
    const deferred = createDeferred<AppApiResponse<Catalog>>();
    const controller = createEntryController({
      elements,
      api: makeMockApiClient(() => deferred.promise),
      apiUrl: 'https://example.com/exec',
      loadVersion: async () => ({
        mountApp: () => ({ unmount: () => undefined }),
      }),
    });

    const run = controller.start();
    await vi.advanceTimersByTimeAsync(SPLASH_LOADING_DELAY_MS - 1);
    expect(elements.loading.hidden).toBe(true);

    await vi.advanceTimersByTimeAsync(1);
    expect(elements.loading.hidden).toBe(false);
    expect(elements.loading.textContent).toBe(ENTRY_MESSAGES.loading);

    deferred.resolve({ ok: true, systemVersion: '1.3.0', data: sampleCatalog });
    await run;
  });

  it('シナリオ: 応答がすぐ届けば、読み込み中であることは出ない', async () => {
    const elements = setupDom();
    const controller = createEntryController({
      elements,
      api: makeMockApiClient(async () => ({
        ok: true,
        systemVersion: '1.3.0',
        data: sampleCatalog,
      })),
      apiUrl: 'https://example.com/exec',
      loadVersion: async () => ({
        mountApp: (container) => {
          container.textContent = 'quick';
          return { unmount: () => (container.textContent = '') };
        },
      }),
    });

    const run = controller.start();
    await vi.advanceTimersByTimeAsync(SPLASH_MIN_DURATION_MS);
    await run;

    expect(elements.loading.hidden).toBe(true);
    expect(elements.loading.textContent).toBe('');
    expect(elements.splash.hidden).toBe(true);
  });

  it('バージョンの画面の読み込みに失敗したとき、または不正なバージョン文字列のときはバージョン未検出の案内が出る', async () => {
    const elements1 = setupDom();
    const c1 = createEntryController({
      elements: elements1,
      api: makeMockApiClient(async () => ({
        ok: true,
        systemVersion: '9.9.9',
        data: sampleCatalog,
      })),
      apiUrl: 'https://example.com/exec',
      loadVersion: async () => {
        throw new TypeError('Failed to fetch dynamically imported module');
      },
    });
    await c1.start();
    expect(elements1.error.hidden).toBe(false);
    expect(elements1.errorMessage.textContent).toBe(ENTRY_MESSAGES.versionMissing);
    expect(elements1.retryButton.textContent).toBe(ENTRY_MESSAGES.retry);

    const elements2 = setupDom();
    const loadVersion = vi.fn();
    const c2 = createEntryController({
      elements: elements2,
      api: makeMockApiClient(async () => ({
        ok: true,
        systemVersion: '../bad',
        data: sampleCatalog,
      })),
      apiUrl: 'https://example.com/exec',
      loadVersion,
    });
    await c2.start();
    expect(loadVersion).not.toHaveBeenCalled();
    expect(elements2.errorMessage.textContent).toBe(ENTRY_MESSAGES.versionMissing);
  });
});
