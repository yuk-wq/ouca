// 選択式の項目1つの、候補の編集。
import type { ItemRow } from '../../../shared/types';
import { attempt } from '../api/attempt';
import type { AdminApi } from '../api/types';
import { optionErrors } from '../domain/form-errors';
import { move } from '../domain/ordering';
import { focusOf, isChoice, useCatalogRows, usesOption, type CatalogRows } from './catalog-rows';
import { CommonSettingsTop, type PartProps } from './CommonSettingsScreen';
import { AddLink, ConfirmDialog, EditorScreen, MoveButtons, TextField } from './form-parts';
import { PartScreen } from './PartScreen';
import { useEditor } from './use-editor';

export function OptionPart(props: PartProps) {
  const { api, nav, target } = props;
  const { state, reload } = useCatalogRows(api, false);
  return (
    <PartScreen title="候補" state={state} onBack={nav.back} onReload={reload}>
      {(rows) => {
        // 誤りは行の ID を持たず、列の名前（項目名）で渡される
        const item = rows.items.find(
          (i) =>
            isChoice(i) &&
            (target?.rowId === undefined ? i.name === target?.column : i.id === target.rowId),
        );
        if (!item) return <CommonSettingsTop {...props} />;
        return (
          <OptionForm
            api={api}
            rows={rows}
            item={item}
            focus={focusOf(target)}
            onClose={nav.back}
            onReload={reload}
          />
        );
      }}
    </PartScreen>
  );
}

/** key は画面の中だけの印、previousName は読んだときの名前（新しい候補は null）。 */
type Option = { key: number; name: string; previousName: string | null };

function OptionForm(props: {
  api: AdminApi;
  rows: CatalogRows;
  item: ItemRow;
  focus: string | null;
  onClose: () => void;
  onReload: () => void;
}) {
  const { api, rows, item } = props;
  const column = rows.optionColumns.find((c) => c.item === item.name);
  const beansOf = (option: string | null): number =>
    option === null ? 0 : rows.products.filter((p) => usesOption(p, item.id, option)).length;
  const editor = useEditor<{ options: Option[] }>({
    initial: {
      options: (column?.options ?? []).map((name, key) => ({
        key,
        name,
        previousName: name,
      })),
    },
    validate: ({ options }) =>
      optionErrors(
        item.name,
        options.map((o) => o.name),
      ),
    known: [],
    save: ({ options }) =>
      attempt(
        api.call('saveOptions', {
          item: item.name,
          revision: column?.revision ?? 0,
          options: options.map(({ name, previousName }) => ({ name: name.trim(), previousName })),
        }),
      ),
    needsConfirm: ({ options }) => removedFrom(options).length > 0,
    onDone: props.onClose,
    focus: props.focus,
  });
  const { options } = editor.value;
  const set = (next: Option[]) => editor.set({ options: next });

  /** 豆が使っている候補のうち、消すもの。 */
  function removedFrom(next: Option[]): { name: string; beans: number }[] {
    return (column?.options ?? [])
      .filter((name) => !next.some((o) => o.previousName === name))
      .map((name) => ({ name, beans: beansOf(name) }))
      .filter((r) => r.beans > 0);
  }

  return (
    <EditorScreen
      title={`${item.name}の候補`}
      editor={editor}
      sheet
      onClose={props.onClose}
      onReload={props.onReload}
      dialog={
        editor.confirming ? (
          <ConfirmDialog
            title="候補を削除しますか"
            confirm="削除して保存"
            danger
            onCancel={editor.closeConfirm}
            onConfirm={() => void editor.commit()}
          >
            {removedFrom(options).map(({ name, beans }) => (
              <div key={name}>
                <p>{name}</p>
                <p class="admin__meta">{beans}件の豆から外れます</p>
              </div>
            ))}
            <p>復元不可</p>
          </ConfirmDialog>
        ) : null
      }
    >
      {options.length === 0 ? (
        <p class="admin__empty">未登録</p>
      ) : (
        <p class="admin__label">
          候補の名前
          <span class="admin__required" aria-hidden="true">
            *
          </span>
        </p>
      )}
      {options.map((o, i) => (
        <div key={o.key} class="admin__entry">
          <TextField
            label="候補の名前"
            labelHidden
            field={String(i)}
            required
            value={o.name}
            error={editor.errors[i]}
            onInput={(name) => set(options.map((x, j) => (j === i ? { ...x, name } : x)))}
          />
          <div class="admin__split">
            <span class="admin__meta">豆 {beansOf(o.previousName)}件</span>
            <span class="admin__numbers">
              <MoveButtons
                name={o.name}
                index={i}
                count={options.length}
                onMove={(delta) => set(move(options, i, delta))}
              />
              <button
                type="button"
                class="admin__button admin__remove"
                aria-label={`${o.name}を削除`}
                onClick={() => set(options.filter((_, j) => j !== i))}
              />
            </span>
          </div>
        </div>
      ))}
      <AddLink
        label="候補を追加"
        onClick={() =>
          set([
            ...options,
            { key: Math.max(-1, ...options.map((o) => o.key)) + 1, name: '', previousName: null },
          ])
        }
      />
    </EditorScreen>
  );
}
