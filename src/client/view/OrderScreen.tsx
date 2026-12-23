// 注文の画面（app-screens.md §5）。
import { useId } from 'preact/hooks';
import { summarizeOrder, type SummaryLine } from '../domain/order-summary';
import type { OrderScreenState } from '../state/use-order-screen';
import { PageHeader } from './MenuHeader';
import { MESSAGES, choiceLabel, deliveryLabel, yen } from './messages';
import { resolveText } from './texts';

function Line({ line, state }: { line: SummaryLine; state: OrderScreenState }) {
  const id = useId();
  return (
    <li class="ouca-app__line" aria-label={line.product.name}>
      <span id={id} class="ouca-app__card-name">
        {line.product.name}
      </span>
      <span>{`${line.grams}g`}</span>
      {line.choices.map((c) => (
        <span key={c.name} class="ouca-app__meta">
          {`${c.name}: ${choiceLabel(c.value, c.fee)}`}
        </span>
      ))}
      <span class="ouca-app__price">{yen(line.total)}</span>
      <span class="ouca-app__tool-row">
        <button
          type="button"
          class="ouca-app__button ouca-app__button--sub"
          aria-describedby={id}
          onClick={(e) => state.openSheet(line.product.id, e.currentTarget)}
        >
          {MESSAGES.change}
        </button>
        <button
          type="button"
          class="ouca-app__button ouca-app__button--sub"
          aria-describedby={id}
          onClick={() => state.removeLine(line.product.id)}
        >
          {MESSAGES.remove}
        </button>
      </span>
    </li>
  );
}

export function OrderScreen({ state }: { state: OrderScreenState }) {
  const { catalog } = state;
  const id = useId();
  const { lines } = summarizeOrder(catalog, state.selection, state.delivery);
  return (
    <>
      <PageHeader title={resolveText(catalog.texts, '注文フォームの見出し')} />
      <main>
        <fieldset class="ouca-app__form" disabled={state.sending}>
          <button type="button" class="ouca-app__link" onClick={state.goToMenu}>
            {MESSAGES.toMenu}
          </button>
          <ul class="ouca-app__lines" aria-label={MESSAGES.lines}>
            {lines.map((line) => (
              <Line key={line.product.id} line={line} state={state} />
            ))}
          </ul>
          <label class="ouca-app__field">
            {MESSAGES.name}
            <input
              type="text"
              ref={state.nameRef}
              value={state.name}
              autocomplete="name"
              onInput={(e) => state.setName(e.currentTarget.value)}
            />
          </label>
          <fieldset class="ouca-app__fieldset">
            <legend>{MESSAGES.delivery}</legend>
            {catalog.deliveries.map((d, i) => (
              <div key={d.name}>
                <label class="ouca-app__option">
                  <input
                    type="radio"
                    name={`${id}-delivery`}
                    checked={state.delivery === d.name}
                    aria-describedby={d.description !== '' ? `${id}-${i}` : undefined}
                    onChange={() => state.setDelivery(d.name)}
                  />
                  {deliveryLabel(d.name, d.fee)}
                </label>
                {d.description !== '' ? (
                  <p id={`${id}-${i}`} class="ouca-app__meta">
                    {d.description}
                  </p>
                ) : null}
              </div>
            ))}
          </fieldset>
          <label class="ouca-app__field">
            {MESSAGES.note}
            <textarea
              rows={3}
              value={state.note}
              onInput={(e) => state.setNote(e.currentTarget.value)}
            />
          </label>
        </fieldset>
      </main>
    </>
  );
}
