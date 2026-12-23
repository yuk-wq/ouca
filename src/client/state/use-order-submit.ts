// 注文の送信（T5-2、#34。app-screens.md §5、§5.1、§5.2、§6）。文言と見た目を持たない。
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AppApiResponse } from '../../shared/app-api';
import { validateOrder } from '../../shared/order-validation';
import type { Catalog, OrderRequest, OrderResult } from '../../shared/types';
import type { AppApiClient } from '../api/types';
import type { MenuChange } from '../domain/menu-update';
import { buildOrderRequest, isSameOrder } from '../domain/order-request';
import type { Selection } from '../domain/selection';
import { createUuid } from '../domain/uuid';
import type { ClientStorage } from './storage';

const ORDER_TIMEOUT_MS = 30_000;
const CATALOG_TIMEOUT_MS = 15_000;

/** 注文の結果の知らせ。文言は画面が決める。message はサーバーと validateOrder の文言。 */
export type Notice =
  | { kind: 'message'; message: string; soldOutNames: string[] }
  | { kind: 'menuChanged'; message: string | null; changes: MenuChange[] }
  | { kind: 'outdated'; message: string }
  /** 注文が届いたか分からない。 */
  | { kind: 'unknown' }
  /** 注文を送れなかった。 */
  | { kind: 'notSent' };

export type Completed = { orderNo: string; total: number; grams: number };

type OrderInput = {
  catalog: Catalog;
  name: string;
  delivery: string;
  note: string;
  selection: Selection;
  favorites: readonly string[];
};

/** 送信の結果で画面の状態を変える処理。 */
type SubmitActions = {
  showNotice(notice: Notice | null): void;
  /** 名前の欄へ移る。 */
  focusName(): void;
  complete(completed: Completed): void;
  close(): void;
  setCatalog(catalog: Catalog): void;
  /** 新しいメニューに差し替え、外したものと変えたものを返す。 */
  replaceMenu(catalog: Catalog): MenuChange[];
};

function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      controller.abort();
      reject(new Error('timeout'));
    }, ms);
    void run(controller.signal)
      .then(resolve, reject)
      .finally(() => clearTimeout(timer));
  });
}

export function useOrderSubmit(options: {
  api: AppApiClient;
  storage: ClientStorage;
  systemVersion: string;
  input: () => OrderInput;
  actions: SubmitActions;
}) {
  const [sending, setSending] = useState(false);
  // 描画を待たずに、続けて押されたことを判定する
  const sendingRef = useRef(false);
  const aliveRef = useRef(true);
  /** 送って成功しなかった注文。同じ内容で送り直すときは同じ requestId にする。 */
  const failedRef = useRef<OrderRequest[]>([]);
  const deviceIdRef = useRef('');

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  function deviceId(): string {
    deviceIdRef.current ||= options.storage.getDeviceId() || createUuid();
    options.storage.setDeviceId(deviceIdRef.current);
    return deviceIdRef.current;
  }

  async function fetchMenu(): Promise<Catalog | null> {
    try {
      const response = await withTimeout(CATALOG_TIMEOUT_MS, (signal) =>
        options.api.getCatalog({ signal }),
      );
      return response.ok ? response.data : null;
    } catch {
      return null;
    }
  }

  async function handle(response: AppApiResponse<OrderResult>, request: OrderRequest) {
    const { actions } = options;
    if (!response.ok) {
      actions.showNotice({ kind: response.code === 'FAILED' ? 'unknown' : 'notSent' });
      return;
    }
    const data = response.data;
    if (data.ok) {
      failedRef.current = [];
      options.storage.setLastName(request.name.trim());
      if (aliveRef.current) actions.complete(data);
      return;
    }
    switch (data.code) {
      case 'CLOSED': {
        actions.close();
        const catalog = await fetchMenu();
        if (catalog && aliveRef.current) actions.setCatalog(catalog);
        return;
      }
      case 'CHANGED': {
        const changes = actions.replaceMenu(data.catalog);
        actions.showNotice({ kind: 'menuChanged', message: data.message, changes });
        return;
      }
      case 'SOLD_OUT':
      case 'LIMIT':
      case 'INVALID': {
        // サーバーは CHANGED より先に検証の誤りを返すので、メニューが変わったかを取り直して確認する
        const catalog = await fetchMenu();
        if (!aliveRef.current) return;
        const current = options.input().catalog;
        if (catalog && catalog.version !== current.version) {
          const changes = actions.replaceMenu(catalog);
          const message = changes.length > 0 ? null : data.message;
          actions.showNotice({ kind: 'menuChanged', message, changes });
          return;
        }
        const soldOutNames = (data.productIds ?? []).flatMap(
          (id) => current.products.find((p) => p.id === id)?.name ?? [],
        );
        actions.showNotice({ kind: 'message', message: data.message, soldOutNames });
        return;
      }
      case 'OUTDATED':
        actions.showNotice({ kind: 'outdated', message: data.message });
        return;
      case 'BUSY':
        actions.showNotice({ kind: 'message', message: data.message, soldOutNames: [] });
        return;
      default:
        actions.showNotice({ kind: 'unknown' });
    }
  }

  async function submit(): Promise<void> {
    if (sendingRef.current) return;
    const { actions, systemVersion } = options;
    const input = options.input();
    const request = buildOrderRequest({
      ...input,
      requestId: '',
      systemVersion,
      deviceId: deviceId(),
    });
    request.requestId =
      failedRef.current.find((failed) => isSameOrder(failed, request))?.requestId ?? createUuid();

    const checked = validateOrder(request, input.catalog);
    if (!checked.ok) {
      actions.showNotice({ kind: 'message', message: checked.message, soldOutNames: [] });
      if (request.name.trim() === '') actions.focusName();
      return;
    }

    sendingRef.current = true;
    setSending(true);
    actions.showNotice(null);
    failedRef.current.push(request);
    try {
      const response = await withTimeout(ORDER_TIMEOUT_MS, (signal) =>
        options.api.placeOrder(request, { signal }),
      );
      if (aliveRef.current || (response.ok && response.data.ok)) await handle(response, request);
    } catch {
      // 通信の失敗、時間切れ、読めない結果は、どれも届いたか分からない
      if (aliveRef.current) actions.showNotice({ kind: 'unknown' });
    } finally {
      sendingRef.current = false;
      if (aliveRef.current) setSending(false);
    }
  }

  return { sending, sendingRef, submit };
}
