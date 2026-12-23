// 足したアイコンの画像を出せるかの判断（T5-2、#34。app-screens.md §2.5）。
// DOM を使わない純粋関数だけにする。
import { checkIconImage } from '../../shared/added-icons';

/** img に出す data URL。名前が addedIcons にないか、画像の形が合わなければ null。 */
export function addedIconImage(
  name: string | null,
  addedIcons: Record<string, string>,
): string | null {
  if (name === null || !Object.prototype.hasOwnProperty.call(addedIcons, name)) return null;
  const image = addedIcons[name];
  return image !== undefined && checkIconImage(image) === 'ok' ? image : null;
}
