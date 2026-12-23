// ブラウザの「戻る」の扱い（T5-2、#34。app-screens.md §1）。
// 深さは、メニューの上に重なっている数（シートと、メニュー以外の画面）。

export type BackNavigation = {
  /** 画面の今の深さに、履歴を合わせる。 */
  sync(depth: number): void;
  /** 「戻る」が押されたときに、戻った先の深さを受け取る。返り値で解除する。 */
  subscribe(onBack: (depth: number) => void): () => void;
};

const depthOf = (state: unknown): number =>
  (state as { oucaDepth?: number } | null | undefined)?.oucaDepth ?? 0;

/** ブラウザの履歴を使う。URL は変えない。 */
export function createBrowserBackNavigation(): BackNavigation {
  let current = 0;
  // 読み込み直すと、今の履歴に前の深さが残る。そのままだと「戻る」が1回効かないので 0 にする
  if (depthOf(window.history.state) > 0) window.history.replaceState({ oucaDepth: 0 }, '');

  return {
    sync(depth) {
      for (let next = current + 1; next <= depth; next += 1) {
        window.history.pushState({ oucaDepth: next }, '');
      }
      if (depth < current) window.history.go(depth - current);
      current = depth;
    },
    subscribe(onBack) {
      const listener = (event: PopStateEvent) => {
        current = depthOf(event.state);
        onBack(current);
      };
      window.addEventListener('popstate', listener);
      return () => window.removeEventListener('popstate', listener);
    },
  };
}
