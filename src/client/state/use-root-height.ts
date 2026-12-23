// 画面の根の要素の高さ（T5-2、#34。app-screens.md §2.1）。window の高さは使わない。
import type { RefObject } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';

export function useRootHeight(rootRef: RefObject<HTMLElement | null>): number {
  const [height, setHeight] = useState(0);
  // 最初の描画の前に測り、表示が切り替わる様子を見せない
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => setHeight(root.clientHeight);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [rootRef]);
  return height;
}
