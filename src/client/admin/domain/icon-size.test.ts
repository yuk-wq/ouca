// #63
import { describe, expect, it } from 'vitest';
import { ADDED_ICON_LIMITS, checkIconImage } from '../../../shared/added-icons';
import { fitInSquare, ICON_SIZES, smallestPng } from './icon-size';

const png = (chars: number) => 'data:image/png;base64,'.padEnd(chars, 'A');

describe('足したアイコンの画像の縮小', () => {
  it('縦横の比を保って、正方形の中央に収める', () => {
    expect(fitInSquare(200, 100, 128)).toEqual({ x: 0, y: 32, width: 128, height: 64 });
    expect(fitInSquare(50, 100, 128)).toEqual({ x: 32, y: 0, width: 64, height: 128 });
  });

  it('大きさを持たない SVG は、正方形いっぱいに描く', () => {
    expect(fitInSquare(0, 0, 128)).toEqual({ x: 0, y: 0, width: 128, height: 128 });
  });

  it('字数の上限に収まる、いちばん大きい画像を選ぶ', () => {
    const limit = ADDED_ICON_LIMITS.imageChars;
    const tried: number[] = [];
    const image = smallestPng((size) => {
      tried.push(size);
      return png(size === ICON_SIZES[0] ? limit + 1 : limit);
    });
    expect(tried).toEqual(ICON_SIZES.slice(0, 2));
    expect(checkIconImage(image!)).toBe('ok');
  });

  it('描けない画像は null を返す', () => {
    expect(smallestPng(() => 'data:,')).toBeNull();
  });

  it('いちばん小さい画像は、縮まない中身でも上限に収まる', () => {
    const size = ICON_SIZES[ICON_SIZES.length - 1]!;
    // 1画素4バイト、行ごとの1バイト、圧縮できないときの増分と見出し（200バイトで足りる）を base64 にした字数
    const bytes = size * (size * 4 + 1) + 200;
    expect(22 + Math.ceil(bytes / 3) * 4).toBeLessThanOrEqual(ADDED_ICON_LIMITS.imageChars);
  });
});
