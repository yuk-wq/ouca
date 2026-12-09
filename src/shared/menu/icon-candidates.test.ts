// アイコンの候補（validation.md §2.3、data-model.md §4.1）。候補を検証の入力に持たせる（T3-3。#18）。
import { describe, expect, it } from 'vitest';
import {
  BEAN,
  CATEGORY,
  baseSheets,
  emptyRaw,
  err,
  patch,
  toRaw,
} from '../../../test/helpers/menu-fixtures';
import { readMenuSheets } from './read';
import type { RawMenuSheets } from './types';
import { validateMenu } from './validate';

describe('アイコンの候補で、豆とカテゴリのアイコンを判定する', () => {
  it('候補にあるアイコンは、豆もカテゴリも誤りにならない', () => {
    const s = baseSheets();
    s.iconCandidates = ['cup', 'bean'];
    patch(s.products, 5, { icon: 'cup' });
    patch(s.categories, 2, { icon: 'bean' });
    expect(validateMenu(s)).toStrictEqual([]);
  });

  it('候補にないアイコンは、豆もカテゴリも誤りになる', () => {
    const s = baseSheets();
    s.iconCandidates = ['cup'];
    patch(s.products, 5, { icon: 'bean' });
    patch(s.categories, 2, { icon: 'bean' });
    expect(validateMenu(s)).toStrictEqual([
      err(
        '豆',
        [[5, BEAN.kenya]],
        'アイコン',
        '豆 5行目『ケニア』アイコン『bean』が一覧にありません',
      ),
      err(
        'カテゴリ',
        [[2, CATEGORY.standard]],
        'アイコン',
        'カテゴリ 2行目『STANDARD』アイコン『bean』が一覧にありません',
      ),
    ]);
  });
});

describe('readMenuSheets は、アイコンの候補を読む', () => {
  const withIcons = (icons: unknown): RawMenuSheets => ({ ...emptyRaw(), icons: icons as never });

  it('前後の空白を取り除き、空のセルを飛ばす', () => {
    expect(
      readMenuSheets(withIcons([' cup ', '', 'bean　', '   ', 'leaf'])).iconCandidates,
    ).toStrictEqual(['cup', 'bean', 'leaf']);
  });

  it('icons を省いたときは空', () => {
    expect(readMenuSheets(toRaw(baseSheets())).iconCandidates).toStrictEqual([]);
  });

  it('配列でないとき、文字でない要素を含むときも、例外を出さない', () => {
    for (const icons of ['cup', 5, null, {}, [1, null, undefined, {}, ['x'], true]]) {
      expect(() => readMenuSheets(withIcons(icons)), String(icons)).not.toThrow();
      expect(Array.isArray(readMenuSheets(withIcons(icons)).iconCandidates)).toBe(true);
    }
  });
});
