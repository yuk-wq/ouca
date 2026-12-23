// #34 足したアイコンの画像を出せるかの判断のテスト
import { describe, expect, it } from 'vitest';
import { ADDED_ICON_LIMITS } from '../../shared/added-icons';
import { addedIconImage } from './icon-image';

const png = 'data:image/png;base64,AAAA';

describe('addedIconImage', () => {
  it('シナリオ: 足したアイコンは img で出し、形が違う画像は出さない: 形が合う画像だけを返す', () => {
    const icons = {
      追加_豆: png,
      追加_外: 'https://example.com/a.png',
      追加_長: 'data:image/png;base64,' + 'A'.repeat(ADDED_ICON_LIMITS.imageChars),
    };
    expect(addedIconImage('追加_豆', icons)).toBe(png);
    expect(addedIconImage('追加_外', icons)).toBeNull();
    expect(addedIconImage('追加_長', icons)).toBeNull();
  });

  it('アイコンが空か、addedIcons にない名前は null', () => {
    expect(addedIconImage(null, { 追加_豆: png })).toBeNull();
    expect(addedIconImage('追加_ない', {})).toBeNull();
    expect(addedIconImage('constructor', {})).toBeNull();
  });
});
