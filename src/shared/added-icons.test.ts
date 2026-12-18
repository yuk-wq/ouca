// 足したアイコンの画像の形と字数の確認、名前の頭を付ける処理のテスト（T3-5、#110。data-model.md §2、validation.md §2.12）。
// 検証（validateMenu）と画面が同じ関数を使う。ここは関数そのものの振る舞いを確かめる。
import { describe, expect, it } from 'vitest';
import { ADDED_ICON_LIMITS, checkIconImage, withAddedIconPrefix } from './added-icons';

const HEAD = 'data:image/png;base64,';
/** 頭を含めて length 字の、形に合う画像。 */
const pngOf = (length: number): string => HEAD + 'A'.repeat(length - HEAD.length);

describe('シナリオアウトライン: 足したアイコンの誤りを検証で知らせる: checkIconImage（形と字数の確認）', () => {
  it.each([
    ['png の base64', 'data:image/png;base64,iVBORw0KGgo='],
    ['svg+xml の base64', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='],
    ['= がない', 'data:image/png;base64,AAAA'],
    ['= が2個', 'data:image/png;base64,AA=='],
    ['+ と / を含む', 'data:image/png;base64,A+/A'],
  ])('形に合う画像は ok を返す（%s）', (_name, image) => {
    expect(checkIconImage(image)).toBe('ok');
  });

  it.each([
    ['gif', 'data:image/gif;base64,AAAA'],
    ['本体がない', 'data:image/png;base64,'],
    ['= が3個', 'data:image/png;base64,AA==='],
    ['= が途中にある', 'data:image/png;base64,AA=A'],
    ['空白を含む', 'data:image/png;base64,AA AA'],
    ['頭が大文字', 'DATA:image/png;base64,AAAA'],
    ['外のアドレス', 'https://example.com/a.png'],
    ['svg の文字そのもの', '<svg></svg>'],
    ['base64 でない', 'data:image/png,AAAA'],
    ['末尾に改行', 'data:image/png;base64,AAAA\n'],
    ['後ろに別の文字', 'data:image/png;base64,AAAA<script>'],
    ['空の文字', ''],
  ])('形に合わない画像は badFormat を返す（%s）', (_name, image) => {
    expect(checkIconImage(image)).toBe('badFormat');
  });

  it('頭を含めて 20,000 字ちょうどは ok、20,001 字は tooLong', () => {
    expect(checkIconImage(pngOf(20000))).toBe('ok');
    expect(checkIconImage(pngOf(20001))).toBe('tooLong');
  });

  it('形が合わないときは、20,000 字を超えていても badFormat（形を先に確認する）', () => {
    const gif = 'data:image/gif;base64,' + 'A'.repeat(20001);
    expect(checkIconImage(gif)).toBe('badFormat');
  });

  it('字数は string.length で数える（頭の22字を含む）', () => {
    expect(HEAD).toHaveLength(22);
    expect(checkIconImage(pngOf(22 + 1))).toBe('ok');
  });
});

describe('足したアイコンの上限（data-model.md §2。1つの大きさ、数、Catalog に入る字数の合計）', () => {
  it('1つは 20,000 字、数は 30 個、合計は 100,000 字', () => {
    expect(ADDED_ICON_LIMITS).toEqual({ imageChars: 20000, count: 30, totalChars: 100000 });
  });

  it('checkIconImage の字数の上限は、1つの大きさの上限と同じ', () => {
    expect(checkIconImage(pngOf(ADDED_ICON_LIMITS.imageChars))).toBe('ok');
    expect(checkIconImage(pngOf(ADDED_ICON_LIMITS.imageChars + 1))).toBe('tooLong');
  });
});

describe('シナリオ: 足したアイコンの名前は、グループ「追加」を頭に付けて持つ: withAddedIconPrefix', () => {
  it('入力した名前に、頭の「追加_」を付ける', () => {
    expect(withAddedIconPrefix('ゲイシャ')).toBe('追加_ゲイシャ');
  });

  it('前後の空白（全角を含む）を取り除いてから、頭を付ける', () => {
    expect(withAddedIconPrefix('  ゲイシャ　')).toBe('追加_ゲイシャ');
    expect(withAddedIconPrefix('　季節 ')).toBe('追加_季節');
  });

  it('名前の中の空白は残す', () => {
    expect(withAddedIconPrefix('春 限定')).toBe('追加_春 限定');
  });

  it('入力が空、または空白だけなら、頭だけの名前ができる（検証が「名前が空です」で知らせる）', () => {
    expect(withAddedIconPrefix('')).toBe('追加_');
    expect(withAddedIconPrefix(' 　 ')).toBe('追加_');
  });

  it('入力が「追加_」で始まっていても、頭を重ねて付ける', () => {
    expect(withAddedIconPrefix('追加_ゲイシャ')).toBe('追加_追加_ゲイシャ');
  });
});
