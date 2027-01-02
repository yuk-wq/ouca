// 足したアイコンの画像を縮める大きさ（docs/to-be/spec/data-model.md §2）。純粋関数。
import { checkIconImage } from '../../../shared/added-icons';

/** 試す大きさ（正方形の1辺の画素）。大きい方から試し、字数の上限に収まった最初のものを使う。48 は、縮まない中身でも収まる。 */
export const ICON_SIZES: readonly number[] = [128, 96, 64, 48];

export type Box = { x: number; y: number; width: number; height: number };

/** 縦横の比を保って、1辺 size の正方形の中央に収める。大きさを持たない SVG は、いっぱいに描く。 */
export function fitInSquare(width: number, height: number, size: number): Box {
  if (!(width > 0 && height > 0)) return { x: 0, y: 0, width: size, height: size };
  const scale = size / Math.max(width, height);
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  return { x: Math.round((size - w) / 2), y: Math.round((size - h) / 2), width: w, height: h };
}

/** draw は、1辺 size の PNG の data URL を返す。描けなければ null。 */
export function smallestPng(draw: (size: number) => string): string | null {
  for (const size of ICON_SIZES) {
    const image = draw(size);
    if (checkIconImage(image) === 'ok') return image;
  }
  return null;
}
