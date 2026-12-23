// 画面の高さが低いかの判断（T5-2、#34。app-screens.md §2.1）。
// DOM を使わない純粋関数だけにする。

/** 画面の根の要素の高さ（px）が、この値より低ければ「低い」。 */
export const LOW_HEIGHT_THRESHOLD = 592;

/** 高さを測れないとき（0）は、十分として扱う。 */
export function isLowHeight(height: number): boolean {
  return height > 0 && height < LOW_HEIGHT_THRESHOLD;
}
