// 合計バー（app-screens.md §4）。
import { summarizeOrder } from '../domain/order-summary';
import type { OrderScreenState } from '../state/use-order-screen';
import * as text from './messages';
import { resolveText } from './texts';

const { MESSAGES } = text;

export function TotalBar({ state }: { state: OrderScreenState }) {
  const { catalog } = state;
  const summary = summarizeOrder(catalog, state.selection, state.delivery);
  const { lines, totals, allowance } = summary;
  const empty = lines.length === 0;
  return (
    <section class="ouca-app__total" aria-label={MESSAGES.total}>
      {empty ? (
        <p class="ouca-app__text">{MESSAGES.pickPrompt}</p>
      ) : (
        <div class="ouca-app__total-rows">
          <span>{text.amounts(lines.length, totals.grams)}</span>
          <span>{text.beansFee(totals.subtotal)}</span>
          <span>{text.shipping(totals.shipping)}</span>
          <strong>{text.total(totals.total)}</strong>
          <span class="ouca-app__meta">
            {allowance.types > 0 ? text.allowance(allowance.types, allowance.grams) : MESSAGES.full}
          </span>
          {summary.perHundredGrams !== null ? (
            <span class="ouca-app__meta">{text.perHundredGrams(summary.perHundredGrams)}</span>
          ) : null}
          {summary.freeShippingRemaining !== null ? (
            <span class="ouca-app__meta">{text.freeShipping(summary.freeShippingRemaining)}</span>
          ) : null}
        </div>
      )}
      {state.screen === 'order' ? (
        <button
          type="button"
          class="ouca-app__button"
          disabled={state.sending}
          onClick={state.submit}
        >
          {state.sending ? MESSAGES.sending : resolveText(catalog.texts, '注文ボタン')}
        </button>
      ) : (
        <button type="button" class="ouca-app__button" disabled={empty} onClick={state.goToOrder}>
          {MESSAGES.toOrder}
        </button>
      )}
    </section>
  );
}
