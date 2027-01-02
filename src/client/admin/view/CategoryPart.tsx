// 価格カテゴリの一覧、並び順の変更、編集。
import { useState } from 'preact/hooks';
import type { CategoryRow } from '../../../shared/types';
import { attempt } from '../api/attempt';
import type { AdminApi } from '../api/types';
import { categoryErrors, numberCell, numberText } from '../domain/form-errors';
import { yen } from '../domain/format';
import { beanName, findById, focusOf, useCatalogRows, type CatalogRows } from './catalog-rows';
import type { PartProps } from './CommonSettingsScreen';
import {
  BlockedDialog,
  CheckField,
  DeleteButton,
  DeleteDialog,
  EditorScreen,
  TextField,
} from './form-parts';
import { IconField, IconPicker } from './icon-parts';
import { ListScreen, ReorderScreen } from './list-parts';
import { PartScreen } from './PartScreen';
import { useEditor } from './use-editor';
import { usePart, type Part } from './use-part';

const TITLE = '価格カテゴリ';

const noteOf = (rows: CatalogRows, c: CategoryRow): string => {
  const beans = rows.products.filter((p) => p.category === c.name).length;
  return `${c.price100g === null ? '価格未設定' : `100g ${yen(c.price100g)}`} / 豆 ${beans}件`;
};

export function CategoryPart({ api, nav, target }: PartProps) {
  const { state, reload } = useCatalogRows(api, true);
  const part = usePart(target, nav, reload);
  return (
    <PartScreen title={TITLE} state={state} onBack={nav.back} onReload={reload}>
      {(rows) => {
        const { mode } = part;
        const category = mode.kind === 'row' ? findById(rows.categories, mode.target) : undefined;
        if (mode.kind === 'new' || category) {
          return (
            <CategoryForm
              api={api}
              rows={rows}
              category={category ?? null}
              focus={mode.kind === 'row' ? focusOf(mode.target) : null}
              part={part}
              onReload={reload}
            />
          );
        }
        if (mode.kind === 'reorder') {
          return (
            <ReorderScreen
              units={rows.categories.map((c) => ({ ...c, note: noteOf(rows, c) }))}
              save={(units) =>
                attempt(
                  api.call('reorderRows', {
                    tab: 'カテゴリ',
                    before: rows.categories.map(({ id, revision }) => ({ id, revision })),
                    after: units.map((u) => u.id),
                  }),
                )
              }
              onCancel={part.list}
              onDone={() => part.done(true)}
              onReload={reload}
            />
          );
        }
        return (
          <ListScreen
            title={TITLE}
            sections={[
              {
                rows: rows.categories.map((c) => ({
                  id: c.id,
                  name: c.name,
                  note: noteOf(rows, c),
                })),
              },
            ]}
            empty={{ text: '未登録', add: '価格カテゴリを追加' }}
            unpublished={rows}
            nav={nav}
            onOpen={part.edit}
            onAdd={part.add}
            onReorder={rows.categories.length > 1 ? part.reorder : undefined}
          />
        );
      }}
    </PartScreen>
  );
}

function CategoryForm(props: {
  api: AdminApi;
  rows: CatalogRows;
  category: CategoryRow | null;
  focus: string | null;
  part: Part;
  onReload: () => void;
}) {
  const { api, rows, category, part } = props;
  const [picking, setPicking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [usedBy, setUsedBy] = useState<string[] | null>(null);
  const editor = useEditor({
    initial: {
      name: category?.name ?? '',
      price: numberText(category?.price100g ?? null),
      decaf: category?.decaf ?? false,
      icon: category?.icon ?? '',
      description: category?.description ?? '',
    },
    validate: ({ price, ...v }) =>
      categoryErrors(
        { ...v, id: category?.id ?? '', price100g: numberCell(price), revision: 0 },
        rows.categories,
      ),
    known: ['名前', '100g価格', 'アイコン'],
    save: ({ price, ...v }) => {
      const fields = { ...v, price100g: numberCell(price) as number };
      return attempt(
        api.call(
          'saveCategory',
          category
            ? { id: category.id, revision: category.revision, fields }
            : { id: null, revision: null, fields },
        ),
      );
    },
    onDone: part.done,
    focus: props.focus,
  });
  const { value, set, errors } = editor;

  if (picking) {
    return (
      <IconPicker
        current={value.icon}
        icons={rows.icons}
        onClose={() => setPicking(false)}
        onSelect={(icon) => {
          set({ icon });
          setPicking(false);
        }}
      />
    );
  }

  /** 同じ名前の価格カテゴリがほかにあるときは、豆はそちらを使う（admin-api.md §2）。 */
  function askDelete(own: CategoryRow): void {
    const another = rows.categories.some((c) => c.id !== own.id && c.name === own.name);
    const beans = another ? [] : rows.products.filter((p) => p.category === own.name);
    if (beans.length > 0) setUsedBy(beans.map(beanName));
    else setDeleting(true);
  }
  async function remove({ id, revision }: CategoryRow): Promise<void> {
    const errors = await editor.remove(() => attempt(api.call('deleteCategory', { id, revision })));
    setDeleting(false);
    if (errors) setUsedBy(errors.map((e) => e.target));
  }

  return (
    <EditorScreen
      title={category ? '価格カテゴリを編集' : '価格カテゴリを追加'}
      editor={editor}
      sheet
      onClose={part.close}
      onReload={props.onReload}
      dialog={
        category && usedBy ? (
          <BlockedDialog name={category.name} onClose={() => setUsedBy(null)}>
            <p>使用中の豆 {usedBy.length}件</p>
            <ul>
              {usedBy.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </BlockedDialog>
        ) : category && deleting ? (
          <DeleteDialog
            name={category.name}
            busy={editor.busy}
            onCancel={() => setDeleting(false)}
            onDelete={() => void remove(category)}
          />
        ) : null
      }
    >
      <TextField
        label="名前"
        field="名前"
        required
        value={value.name}
        error={errors['名前']}
        onInput={(name) => set({ name })}
      />
      <TextField
        label="100g価格"
        field="100g価格"
        unit="円"
        required
        value={value.price}
        error={errors['100g価格']}
        onInput={(price) => set({ price })}
      />
      <CheckField label="デカフェ" checked={value.decaf} onChange={(decaf) => set({ decaf })} />
      <IconField
        name={value.icon}
        icons={rows.icons}
        error={errors['アイコン']}
        onChange={() => setPicking(true)}
      />
      <TextField
        label="説明"
        field="説明"
        multiline
        value={value.description}
        onInput={(description) => set({ description })}
      />
      {category ? (
        <DeleteButton
          label="価格カテゴリを削除"
          disabled={editor.locked}
          onClick={() => askDelete(category)}
        />
      ) : null}
    </EditorScreen>
  );
}
