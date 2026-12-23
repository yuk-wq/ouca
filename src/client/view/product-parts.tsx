// 豆カードとシートで使う部品（アイコン、バッジ、ハート）。
import type { CatalogProduct } from '../../shared/types';
import { addedIconImage } from '../domain/icon-image';
import { MESSAGES, favoriteLabel } from './messages';

/** 足したアイコンは img だけで出す。出せないとき、fallback が false なら何も出さない。 */
export function Icon({
  name,
  addedIcons,
  fallback = false,
}: {
  name: string | null;
  addedIcons: Record<string, string>;
  fallback?: boolean;
}) {
  const image = addedIconImage(name, addedIcons);
  if (image !== null) return <img class="ouca-app__icon" src={image} alt="" />;
  if (!fallback) return null;
  return (
    <span
      class="ouca-app__icon ouca-app__icon--default"
      role="img"
      aria-label={MESSAGES.defaultIcon}
    />
  );
}

export function Badges({ product, flags = [] }: { product: CatalogProduct; flags?: string[] }) {
  const badges = [
    ...(product.soldOut ? [MESSAGES.soldOut] : []),
    ...(product.isNew ? [MESSAGES.isNew] : []),
    ...flags,
  ];
  if (badges.length === 0) return null;
  return (
    <ul class="ouca-app__badges" aria-label={MESSAGES.badges}>
      {badges.map((badge) => (
        <li key={badge} class="ouca-app__badge">
          {badge}
        </li>
      ))}
    </ul>
  );
}

export function Heart({
  name,
  pressed,
  onToggle,
}: {
  name: string;
  pressed: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      class="ouca-app__heart"
      aria-label={favoriteLabel(name)}
      aria-pressed={pressed}
      onClick={onToggle}
    >
      {/* U+FE0E で、絵文字の形にしない */}
      <span aria-hidden="true">{pressed ? '\u2665\uFE0E' : '\u2661\uFE0E'}</span>
    </button>
  );
}
