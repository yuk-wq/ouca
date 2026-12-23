// 絞り込みと並べ替え（app-screens.md §2.2）。
import { useState } from 'preact/hooks';
import type { Catalog, CatalogSort } from '../../shared/types';
import { buildFilters, type FilterControl, type FilterSelection } from '../domain/filter';
import { MESSAGES, filterLabel } from './messages';

/** 選んでいる候補の名前。空なら何も選んでいない。 */
function chosenFilters(catalog: Catalog, selection: FilterSelection): string[] {
  return buildFilters(catalog).flatMap((control) => {
    const chosen = selection[control.key];
    if (control.kind === 'toggle') return chosen === true ? [control.label] : [];
    return Array.isArray(chosen) ? control.options.filter((o) => chosen.includes(o)) : [];
  });
}

function Chip({
  label,
  pressed,
  onClick,
}: {
  label: string;
  pressed: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" class="ouca-app__chip" aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );
}

function Control({
  control,
  selection,
  onChange,
}: {
  control: FilterControl;
  selection: FilterSelection;
  onChange: (selection: FilterSelection) => void;
}) {
  const chosen = selection[control.key];
  if (control.kind === 'toggle') {
    return (
      <Chip
        label={control.label}
        pressed={chosen === true}
        onClick={() => onChange({ ...selection, [control.key]: chosen !== true })}
      />
    );
  }
  const values: readonly string[] = Array.isArray(chosen) ? chosen : [];
  return (
    <div class="ouca-app__filter-group" role="group" aria-label={control.label}>
      <span class="ouca-app__item-name">{control.label}</span>
      {control.options.map((option) => (
        <Chip
          key={option}
          label={option}
          pressed={values.includes(option)}
          onClick={() =>
            onChange({
              ...selection,
              [control.key]: values.includes(option)
                ? values.filter((v) => v !== option)
                : [...values, option],
            })
          }
        />
      ))}
    </div>
  );
}

export function FilterBar({
  catalog,
  filters,
  sort,
  matched,
  onFilters,
  onSort,
}: {
  catalog: Catalog;
  filters: FilterSelection;
  sort: CatalogSort;
  /** 当てはまる豆の数。0件のときの解除は、豆の一覧の側に出す。 */
  matched: number;
  onFilters: (filters: FilterSelection) => void;
  onSort: (sort: CatalogSort) => void;
}) {
  const [open, setOpen] = useState(false);
  const controls = buildFilters(catalog);
  const chosen = chosenFilters(catalog, filters);
  const sortIndex = catalog.sorts.findIndex((s) => s.key === sort.key && s.dir === sort.dir);
  return (
    <div class="ouca-app__tools">
      <div class="ouca-app__tool-row">
        {controls.length > 0 ? (
          <button
            type="button"
            class="ouca-app__button ouca-app__button--sub"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {filterLabel(chosen)}
          </button>
        ) : null}
        {chosen.length > 0 && matched > 0 ? (
          <button type="button" class="ouca-app__link" onClick={() => onFilters({})}>
            {MESSAGES.clearFilter}
          </button>
        ) : null}
        {catalog.sorts.length > 1 ? (
          <label class="ouca-app__sort">
            {MESSAGES.sort}
            <select
              value={String(sortIndex)}
              onChange={(e) => onSort(catalog.sorts[Number(e.currentTarget.value)]!)}
            >
              {catalog.sorts.map((s, i) => (
                <option key={i} value={String(i)}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {open
        ? controls.map((control) => (
            <Control key={control.key} control={control} selection={filters} onChange={onFilters} />
          ))
        : null}
    </div>
  );
}
