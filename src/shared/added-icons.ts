// 足したアイコン（オーナーが足す SVG か PNG）の定数と関数（T3-5、#110。data-model.md §2）。画面とサーバーで同じものを使う。

/** 足したアイコンの名前の頭（グループ「追加」。区切りはアイコンセットの名前と同じ「_」）。 */
export const ADDED_ICON_PREFIX = '追加_';

/** 上限。画像1つの data URL の字数、足したアイコンの数、Catalog に入る足したアイコンの字数の合計。 */
export const ADDED_ICON_LIMITS = { imageChars: 20000, count: 30, totalChars: 100000 } as const;

const IMAGE_PATTERN = /^data:image\/(svg\+xml|png);base64,[A-Za-z0-9+/]+={0,2}$/;

export type IconImageCheck = 'ok' | 'badFormat' | 'tooLong';

/** 画像の形と字数を確認する。形を先に確認する。字数は string.length で数える。 */
export function checkIconImage(image: string): IconImageCheck {
  if (!IMAGE_PATTERN.test(image)) return 'badFormat';
  return image.length > ADDED_ICON_LIMITS.imageChars ? 'tooLong' : 'ok';
}

/** オーナーが入力した名前に、前後の空白を取り除いて頭を付ける（入力が頭で始まっていても重ねて付ける）。 */
export function withAddedIconPrefix(input: string): string {
  return ADDED_ICON_PREFIX + input.replace(/^[\s　]+|[\s　]+$/g, '');
}
