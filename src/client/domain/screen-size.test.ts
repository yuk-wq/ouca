// #34 画面の高さが低いかの判断のテスト
import { describe, expect, it } from 'vitest';
import { isLowHeight } from './screen-size';

describe('isLowHeight', () => {
  it('シナリオ: 画面の高さが低いときは、タグラインを隠し、お知らせを1行にする: 592px 未満は低い', () => {
    expect(isLowHeight(591)).toBe(true);
    expect(isLowHeight(1)).toBe(true);
  });

  it('シナリオ: 画面の高さが十分なときは、タグラインとお知らせの全文が出る: 592px 以上は十分', () => {
    expect(isLowHeight(592)).toBe(false);
    expect(isLowHeight(800)).toBe(false);
  });

  it('高さを測れないとき（0）は十分として扱う', () => {
    expect(isLowHeight(0)).toBe(false);
  });
});
