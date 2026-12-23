// 段階評価、選択式のチップ、有無の項目の表示（app-screens.md §2.4）。
import { useId } from 'preact/hooks';
import type { ScaleItem } from '../../shared/types';
import type { ItemBlock, ItemEntry } from '../domain/item-blocks';
import { MESSAGES, scaleLabel } from './messages';

function Scale({ item, value }: { item: ScaleItem; value: number | null }) {
  return (
    <div class="ouca-app__item">
      <span class="ouca-app__item-name">{item.name}</span>
      <span class="ouca-app__scale">
        <span>{item.ends[0]}</span>
        <span
          class={`ouca-app__marks ouca-app__marks--${item.display}`}
          role="img"
          aria-label={scaleLabel(item.name, item.levels, value, item.ends)}
        >
          {Array.from({ length: item.levels }, (_, i) => (
            <span
              key={i}
              class="ouca-app__mark"
              data-mark={value !== null && i < value ? 'on' : 'off'}
            />
          ))}
        </span>
        <span>{item.ends[1]}</span>
      </span>
    </div>
  );
}

function Entry({ entry: { item, value } }: { entry: ItemEntry }) {
  if (item.kind === 'scale') {
    return <Scale item={item} value={typeof value === 'number' ? value : null} />;
  }
  return (
    <div class="ouca-app__item">
      <span class="ouca-app__item-name">{item.name}</span>
      {item.kind === 'flag' ? (
        <span>{value === true ? MESSAGES.yes : MESSAGES.no}</span>
      ) : (
        <ul class="ouca-app__chips" aria-label={item.name}>
          {(value as string[]).map((v) => (
            <li key={v} class="ouca-app__tag">
              {v}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Group({ name, entries }: { name: string; entries: ItemEntry[] }) {
  const id = useId();
  return (
    <div class="ouca-app__group" role="group" aria-labelledby={id}>
      <h4 id={id} class="ouca-app__group-name">
        {name}
      </h4>
      {entries.map((entry) => (
        <Entry key={entry.item.name} entry={entry} />
      ))}
    </div>
  );
}

export function ItemBlocks({ blocks }: { blocks: ItemBlock[] }) {
  return (
    <>
      {blocks.map((block) =>
        block.kind === 'group' ? (
          <Group key={`group:${block.name}`} name={block.name} entries={block.entries} />
        ) : (
          <Entry key={block.entry.item.name} entry={block.entry} />
        ),
      )}
    </>
  );
}
