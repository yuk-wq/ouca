// 豆の詳細のシート（app-screens.md §3）。
import { useEffect, useId, useLayoutEffect, useRef } from 'preact/hooks';
import type { CatalogProduct } from '../../shared/types';
import { itemBlocks } from '../domain/item-blocks';
import { summarizeOrder } from '../domain/order-summary';
import type { OrderScreenState } from '../state/use-order-screen';
import { AmountPicker, ChoicePicker } from './AmountPicker';
import { ItemBlocks } from './ItemBlocks';
import { MESSAGES, price100g, subtotal } from './messages';
import { Badges, Heart, Icon } from './product-parts';

export function ProductSheet({
  product,
  state,
}: {
  product: CatalogProduct;
  state: OrderScreenState;
}) {
  const { catalog, selection } = state;
  const id = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(state.closeSheet);
  closeRef.current = state.closeSheet;
  const line = summarizeOrder(catalog, selection, state.delivery).lines.find(
    (l) => l.product.id === product.id,
  );

  useLayoutEffect(() => {
    dialogRef.current?.focus({ preventScroll: true });
  }, []);
  // シートの中の文字を押すとフォーカスが外れるので、document で受ける
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      class="ouca-app__backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) state.closeSheet();
      }}
    >
      <div
        class="ouca-app__sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        ref={dialogRef}
      >
        <div class="ouca-app__sheet-body">
          <div class="ouca-app__card-head">
            <Icon name={product.icon} addedIcons={catalog.addedIcons} fallback />
            <h2 id={id} class="ouca-app__card-name">
              {product.name}
            </h2>
            {catalog.settings.favoritesEnabled ? (
              <Heart
                name={product.name}
                pressed={state.favorites.includes(product.id)}
                onToggle={() => state.toggleFavorite(product.id)}
              />
            ) : null}
          </div>
          <Badges product={product} />
          <p class="ouca-app__price">{price100g(product.price100g)}</p>
          {product.tags !== '' ? <p class="ouca-app__meta">{product.tags}</p> : null}
          {product.description !== '' ? <p class="ouca-app__text">{product.description}</p> : null}
          <ItemBlocks blocks={itemBlocks(catalog.items, product, 'detail')} />
          <AmountPicker
            product={product}
            catalog={catalog}
            selection={selection}
            onSelect={(grams) => state.selectGrams(product.id, grams)}
          />
          {line ? (
            <>
              <ChoicePicker
                catalog={catalog}
                choices={selection[product.id]!.choices}
                onSelect={(name, value) => state.selectChoice(product.id, name, value)}
              />
              <p class="ouca-app__price">{subtotal(line.total)}</p>
              <button
                type="button"
                class="ouca-app__button ouca-app__button--sub"
                onClick={() => state.unselect(product.id)}
              >
                {MESSAGES.unselect}
              </button>
            </>
          ) : null}
        </div>
        <button type="button" class="ouca-app__button" onClick={state.closeSheet}>
          {MESSAGES.close}
        </button>
      </div>
    </div>
  );
}
