// #62
import { describe, expect, it } from 'vitest';
import { LOADER_TEXTS } from '../../../loader/texts';
import { NOT_OWNER, NOT_SET_UP } from './messages';

describe('復旧用のページと共通の文言', () => {
  it('所有アカウント認証が通らないときと、初期設定が済んでいないときの文が同じ', () => {
    const loader = JSON.stringify(LOADER_TEXTS);
    for (const text of [NOT_OWNER.heading, ...NOT_OWNER.guides, NOT_SET_UP]) {
      expect(loader).toContain(text);
    }
  });
});
