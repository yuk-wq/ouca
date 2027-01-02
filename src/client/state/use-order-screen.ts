// お客さんの画面の状態（T5-2、#34。app-screens.md §1、§3、§6）。文言と見た目を持たない。
import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Catalog, CatalogSort } from '../../shared/types';
import type { AppApiClient } from '../api/types';
import type { FilterSelection } from '../domain/filter';
import { applyNewMenu } from '../domain/menu-update';
import { removeProduct, setChoice, setGrams, type Selection } from '../domain/selection';
import { defaultSort } from '../domain/sort';
import type { BackNavigation } from './back-navigation';
import type { ClientStorage } from './storage';
import { useOrderSubmit, type Completed, type Notice } from './use-order-submit';

type ScreenName = 'menu' | 'order' | 'done' | 'closed';

type State = {
  screen: ScreenName;
  sheetId: string | null;
  selection: Selection;
  delivery: string;
  filters: FilterSelection;
  sort: CatalogSort;
  note: string;
  notice: Notice | null;
  completed: Completed | null;
};

const depthOf = (screen: ScreenName, sheetId: string | null): number =>
  (screen === 'order' || screen === 'done' ? 1 : 0) + (sheetId === null ? 0 : 1);

/** シートを閉じる。注文の画面で選んだ豆がなくなっていれば、メニューに戻る。 */
function closedSheet(state: State): State {
  const empty = Object.keys(state.selection).length === 0;
  return {
    ...state,
    sheetId: null,
    screen: state.screen === 'order' && empty ? 'menu' : state.screen,
  };
}

export function useOrderScreen(options: {
  catalog: Catalog;
  systemVersion: string;
  api: AppApiClient;
  storage: ClientStorage;
  backNavigation: BackNavigation | undefined;
  scrollRef: RefObject<HTMLElement | null>;
  onOrderBlocked: (() => void) | undefined;
}) {
  const { storage, backNavigation, scrollRef, onOrderBlocked } = options;
  // 取り直したメニュー。引数のメニューが変われば、引数を使う
  const [replaced, setReplaced] = useState<{ base: Catalog; catalog: Catalog } | null>(null);
  const catalog = replaced?.base === options.catalog ? replaced.catalog : options.catalog;

  const [state, setState] = useState<State>(() => ({
    screen: 'menu',
    sheetId: null,
    selection: {},
    delivery: options.catalog.deliveries[0]?.name ?? '',
    filters: {},
    sort: defaultSort(options.catalog),
    note: '',
    notice: null,
    completed: null,
  }));
  const patch = (next: Partial<State>) => setState((s) => ({ ...s, ...next }));

  const [name, setName] = useState(() => storage.getLastName());
  // 保存に失敗しても画面の間は保つので、状態にも持つ
  const [favorites, setFavorites] = useState(() => storage.getFavorites());

  const screen: ScreenName = catalog.settings.accepting ? state.screen : 'closed';
  const openerRef = useRef<HTMLElement | null>(null);
  const nameRef = useRef<HTMLInputElement | null>(null);
  const view = { ...state, screen, catalog, name, favorites };
  const latest = useRef(view);
  latest.current = view;

  const setCatalog = (next: Catalog) => setReplaced({ base: options.catalog, catalog: next });

  const { sending, sendingRef, submit } = useOrderSubmit({
    api: options.api,
    storage,
    systemVersion: options.systemVersion,
    input: () => latest.current,
    actions: {
      showNotice: (notice) => patch({ notice }),
      focusName: () => nameRef.current?.focus(),
      complete: (completed) =>
        patch({ screen: 'done', sheetId: null, selection: {}, note: '', completed }),
      close: () => patch({ screen: 'closed', sheetId: null }),
      setCatalog,
      replaceMenu(next) {
        const current = latest.current;
        const result = applyNewMenu(current, current.catalog, next);
        setCatalog(next);
        setState((s) => closedSheet({ ...s, ...result.state }));
        return result.changes;
      },
    },
  });

  const depth = depthOf(screen, state.sheetId);
  useEffect(() => backNavigation?.sync(depth), [backNavigation, depth]);

  const onBack = useRef<(target: number) => void>(() => {});
  onBack.current = (target) => {
    const current = latest.current;
    let next: State = { ...current };
    // 送っている間は、画面を変えない
    if (!sendingRef.current) {
      if (target < depthOf(next.screen, next.sheetId) && next.sheetId !== null) {
        next = closedSheet(next);
      }
      if (target < depthOf(next.screen, next.sheetId)) next = { ...next, screen: 'menu' };
      setState((s) => ({ ...s, screen: next.screen, sheetId: next.sheetId }));
    }
    backNavigation?.sync(depthOf(next.screen, next.sheetId));
  };
  useEffect(() => backNavigation?.subscribe((target) => onBack.current(target)), [backNavigation]);

  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [screen]);

  // シートを閉じたら、開いたボタンに戻す。位置は変えない
  useLayoutEffect(() => {
    if (state.sheetId !== null) return;
    const opener = openerRef.current;
    openerRef.current = null;
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }, [state.sheetId]);

  const orderChoices = catalog.orderChoices;

  return {
    ...view,
    sending,
    nameRef,
    submit: onOrderBlocked ?? (() => void submit()),
    openSheet(productId: string, opener: HTMLElement) {
      openerRef.current = opener;
      patch({ sheetId: productId });
    },
    closeSheet: () => setState(closedSheet),
    selectGrams: (id: string, grams: number) =>
      setState((s) => ({ ...s, selection: setGrams(s.selection, id, grams, orderChoices) })),
    selectChoice: (id: string, choiceName: string, value: string) =>
      setState((s) => ({ ...s, selection: setChoice(s.selection, id, choiceName, value) })),
    /** シートの「選ぶのをやめる」。シートは開いたままにする。 */
    unselect: (id: string) =>
      setState((s) => ({ ...s, selection: removeProduct(s.selection, id) })),
    /** 注文の明細の「外す」。 */
    removeLine: (id: string) =>
      setState((s) => closedSheet({ ...s, selection: removeProduct(s.selection, id) })),
    toggleFavorite(id: string) {
      const next = favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id];
      setFavorites(next);
      storage.setFavorites(next);
    },
    setName,
    setNote: (note: string) => patch({ note }),
    setDelivery: (delivery: string) => patch({ delivery }),
    setFilters: (filters: FilterSelection) => patch({ filters }),
    setSort: (sort: CatalogSort) => patch({ sort }),
    goToOrder: () => patch({ screen: 'order' }),
    goToMenu: () => patch({ screen: 'menu' }),
    dismissNotice: () => patch({ notice: null }),
  };
}

export type OrderScreenState = ReturnType<typeof useOrderScreen>;
