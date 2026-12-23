// 豆カード（app-screens.md §2.3）。
import { useId } from 'preact/hooks';
import type { Catalog, CatalogProduct } from '../../shared/types';
import { flagBadges, itemBlocks } from '../domain/item-blocks';
import type { OrderScreenState } from '../state/use-order-screen';
import { ItemBlocks } from './ItemBlocks';
import { MESSAGES, price100g, selectedGrams } from './messages';
import { Badges, Heart, Icon } from './product-parts';

export function ProductCard({
  product,
  catalog,
  showCategory,
  state,
}: {
  product: CatalogProduct;
  catalog: Catalog;
  showCategory: boolean;
  state: OrderScreenState;
}) {
  const id = useId();
  const grams = state.selection[product.id]?.grams;
  const openLabel = product.soldOut
    ? MESSAGES.details
    : grams === undefined
      ? MESSAGES.chooseGrams
      : selectedGrams(grams);
  return (
    <article class="ouca-app__card" aria-labelledby={id}>
      <div class="ouca-app__card-head">
        <Icon name={product.icon} addedIcons={catalog.addedIcons} fallback />
        <h3 id={id} class="ouca-app__card-name">
          {product.name}
        </h3>
        {catalog.settings.favoritesEnabled ? (
          <Heart
            name={product.name}
            pressed={state.favorites.includes(product.id)}
            onToggle={() => state.toggleFavorite(product.id)}
          />
        ) : null}
      </div>
      <Badges product={product} flags={flagBadges(catalog.items, product)} />
      {showCategory ? <p class="ouca-app__meta">{product.category}</p> : null}
      <p class="ouca-app__price">{price100g(product.price100g)}</p>
      {product.tags !== '' ? <p class="ouca-app__meta">{product.tags}</p> : null}
      <ItemBlocks blocks={itemBlocks(catalog.items, product, 'card')} />
      <button
        type="button"
        class="ouca-app__button"
        onClick={(e) => state.openSheet(product.id, e.currentTarget)}
      >
        {openLabel}
      </button>
    </article>
  );
}
