// メニューの画面（app-screens.md §2）。
import { filterProducts } from '../domain/filter';
import { productSections } from '../domain/product-list';
import type { OrderScreenState } from '../state/use-order-screen';
import { FilterBar } from './FilterBar';
import { Guide, PageHeader, ShopNotice } from './MenuHeader';
import { MESSAGES } from './messages';
import { ProductCard } from './ProductCard';
import { Icon } from './product-parts';
import { resolveText } from './texts';

export function MenuScreen({ state, low }: { state: OrderScreenState; low: boolean }) {
  const { catalog } = state;
  const products = filterProducts(catalog, state.filters, state.favorites);
  const sections = productSections(catalog, products, state.sort);
  return (
    <>
      <PageHeader
        title={resolveText(catalog.texts, '見出し')}
        tagline={low ? '' : resolveText(catalog.texts, 'タグライン')}
      />
      <ShopNotice text={catalog.settings.notice} oneLine={low} />
      <Guide text={catalog.settings.guide} />
      <main>
        {catalog.products.length === 0 ? (
          <p class="ouca-app__empty">{MESSAGES.noProducts}</p>
        ) : (
          <>
            <FilterBar
              catalog={catalog}
              filters={state.filters}
              sort={state.sort}
              matched={products.length}
              onFilters={state.setFilters}
              onSort={state.setSort}
            />
            {products.length === 0 ? (
              <div class="ouca-app__empty">
                <p>{MESSAGES.noMatch}</p>
                <button type="button" class="ouca-app__button" onClick={() => state.setFilters({})}>
                  {MESSAGES.clearFilter}
                </button>
              </div>
            ) : null}
            {sections.map(({ category, products: list }) => (
              <section key={category?.name ?? ''} class="ouca-app__section">
                {category ? (
                  <header class="ouca-app__category">
                    <Icon name={category.icon} addedIcons={catalog.addedIcons} />
                    <h2 class="ouca-app__category-name">{category.name}</h2>
                    {category.description !== '' ? (
                      <p class="ouca-app__meta">{category.description}</p>
                    ) : null}
                  </header>
                ) : null}
                {list.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    catalog={catalog}
                    showCategory={category === null}
                    state={state}
                  />
                ))}
              </section>
            ))}
          </>
        )}
      </main>
    </>
  );
}
