// 量の選択と、注文時の選択肢の選択（app-screens.md §3）。
import { useId } from 'preact/hooks';
import { gramsOptions } from '../../shared/limits';
import type { Catalog, CatalogProduct } from '../../shared/types';
import { gramsById, selectedChoices, type Selection } from '../domain/selection';
import { MESSAGES, choiceLabel, unavailableReason } from './messages';

export function AmountPicker({
  product,
  catalog,
  selection,
  onSelect,
}: {
  product: CatalogProduct;
  catalog: Catalog;
  selection: Selection;
  onSelect: (grams: number) => void;
}) {
  const id = useId();
  const limits = catalog.settings.limits;
  const options = gramsOptions(limits, gramsById(selection), product.id, product.soldOut);
  const reasons = [...new Set(options.flatMap((o) => (o.available ? [] : [o.reason])))];
  return (
    <fieldset class="ouca-app__fieldset">
      <legend>{MESSAGES.grams}</legend>
      <div class="ouca-app__options">
        {options.map((o) => (
          <label key={o.grams} class="ouca-app__option">
            <input
              type="radio"
              name={`${id}-grams`}
              checked={selection[product.id]?.grams === o.grams}
              disabled={!o.available}
              aria-describedby={o.available ? undefined : `${id}-${o.reason}`}
              onChange={() => onSelect(o.grams)}
            />
            {`${o.grams}g`}
          </label>
        ))}
      </div>
      {reasons.map((reason) => (
        <p key={reason} id={`${id}-${reason}`} class="ouca-app__reason">
          {unavailableReason[reason](limits)}
        </p>
      ))}
    </fieldset>
  );
}

export function ChoicePicker({
  catalog,
  choices,
  onSelect,
}: {
  catalog: Catalog;
  choices: Record<string, string>;
  onSelect: (name: string, value: string) => void;
}) {
  const id = useId();
  return (
    <>
      {selectedChoices(catalog.orderChoices, choices).map((chosen, i) => (
        <fieldset key={chosen.name} class="ouca-app__fieldset">
          <legend>{chosen.name}</legend>
          <div class="ouca-app__options">
            {catalog.orderChoices
              .find((o) => o.name === chosen.name)!
              .values.map((v) => (
                <label key={v.value} class="ouca-app__option">
                  <input
                    type="radio"
                    name={`${id}-${i}`}
                    checked={chosen.value === v.value}
                    onChange={() => onSelect(chosen.name, v.value)}
                  />
                  {choiceLabel(v.value, v.fee)}
                </label>
              ))}
          </div>
        </fieldset>
      ))}
    </>
  );
}
