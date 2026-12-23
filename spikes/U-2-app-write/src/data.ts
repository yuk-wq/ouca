// 確認で書くダミーの値。
import { ADDED_ICON_LIMITS, ADDED_ICON_PREFIX } from '../../../src/shared/added-icons';

const IMAGE_HEAD = 'data:image/png;base64,';
const ICON_COUNT = 5;

/** 上限の字数の、足したアイコン5つ（名前から画像） */
export const DUMMY_ICONS: Record<string, string> = Object.fromEntries(
  Array.from({ length: ICON_COUNT }, (_, i) => [
    `${ADDED_ICON_PREFIX}U2確認${i + 1}`,
    IMAGE_HEAD + 'A'.repeat(ADDED_ICON_LIMITS.imageChars - IMAGE_HEAD.length),
  ]),
);

/** `=` だけ、`+` だけ、数字だけの 45,000 字の説明 */
export const LONG_DESCRIPTIONS = [
  '='.repeat(45000),
  '+'.repeat(45000),
  '1234567890'.repeat(4500),
] as const;
