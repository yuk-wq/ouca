// 足したアイコンの一覧と編集（docs/to-be/design.md §2.17）。
import { useId, useState } from 'preact/hooks';
import { ADDED_ICON_LIMITS } from '../../../shared/added-icons';
import type { AddedIconRow } from '../../../shared/types';
import { attempt } from '../api/attempt';
import { shrinkToPng } from '../api/icon-file';
import type { AdminApi } from '../api/types';
import { iconErrors } from '../domain/form-errors';
import { beanName, findIcon, focusOf, useCatalogRows, type CatalogRows } from './catalog-rows';
import type { PartProps } from './CommonSettingsScreen';
import { BlockedDialog, DeleteButton, DeleteDialog, EditorScreen, TextField } from './form-parts';
import { IconImage, iconLabel } from './icon-parts';
import { ListScreen } from './list-parts';
import { PartScreen } from './PartScreen';
import { useEditor } from './use-editor';
import { usePart, type Part } from './use-part';

const TITLE = 'アイコン';
const IMAGE_TYPES = 'image/png,image/svg+xml,.png,.svg';

type Usage = { beans: string[]; categories: string[] };

const usageOf = (rows: CatalogRows, { name }: AddedIconRow): Usage => ({
  beans: rows.products.filter((p) => p.icon === name).map(beanName),
  categories: rows.categories.filter((c) => c.icon === name).map((c) => c.name),
});
const countText = ({ beans, categories }: Usage, separator: string): string =>
  [
    ...(beans.length > 0 ? [`豆 ${beans.length}件`] : []),
    ...(categories.length > 0 ? [`価格カテゴリ ${categories.length}件`] : []),
  ].join(separator);

export function IconPart({ api, nav, target }: PartProps) {
  const { state, reload } = useCatalogRows(api, true);
  const part = usePart(target, nav, reload);
  return (
    <PartScreen title={TITLE} state={state} onBack={nav.back} onReload={reload}>
      {(rows) => {
        const { mode } = part;
        const icon = mode.kind === 'row' ? findIcon(rows.icons, mode.target) : undefined;
        if (mode.kind === 'new' || icon) {
          return (
            <IconForm
              api={api}
              rows={rows}
              icon={icon ?? null}
              focus={mode.kind === 'row' ? focusOf(mode.target) : null}
              part={part}
              onReload={reload}
            />
          );
        }
        return (
          <ListScreen
            title={TITLE}
            lead={`${rows.icons.length}件 / ${ADDED_ICON_LIMITS.count}件`}
            sections={[
              {
                rows: rows.icons.map((i) => {
                  const usage = countText(usageOf(rows, i), '、');
                  return {
                    id: i.id,
                    name: iconLabel(i.name),
                    note: usage === '' ? '未使用' : `使用中 ${usage}`,
                    image: <IconImage image={i.image} />,
                  };
                }),
              },
            ]}
            empty={{ text: '未登録', add: 'アイコンを追加' }}
            addDisabled={rows.icons.length >= ADDED_ICON_LIMITS.count}
            unpublished={rows}
            nav={nav}
            onOpen={part.edit}
            onAdd={part.add}
          />
        );
      }}
    </PartScreen>
  );
}

function IconForm(props: {
  api: AdminApi;
  rows: CatalogRows;
  icon: AddedIconRow | null;
  focus: string | null;
  part: Part;
  onReload: () => void;
}) {
  const { api, rows, icon, part } = props;
  const [deleting, setDeleting] = useState(false);
  const [usage, setUsage] = useState<Usage | null>(null);
  const label = icon ? iconLabel(icon.name) : '';
  const editor = useEditor({
    initial: { name: label, image: icon?.image ?? '', unreadable: false },
    validate: ({ name, image, unreadable }) => ({
      ...iconErrors({ id: icon?.id ?? '', name, image }, rows.icons),
      ...(unreadable ? { 画像: '読込不可の画像' } : {}),
    }),
    known: ['名前', '画像'],
    save: ({ name, image }) => {
      const fields = { name: name.trim(), image };
      return attempt(
        api.call(
          'saveAddedIcon',
          icon
            ? { id: icon.id, revision: icon.revision, fields }
            : { id: null, revision: null, fields },
        ),
      );
    },
    onDone: part.done,
    focus: props.focus,
  });
  const { value, set, errors } = editor;

  async function choose(file: File | undefined): Promise<void> {
    if (!file) return;
    const image = await shrinkToPng(file);
    // 読めない画像を選んだときは、前に選んだ画像で保存しないように空にする
    set({ image: image ?? '', unreadable: image === null });
  }
  function askDelete(own: AddedIconRow): void {
    const used = usageOf(rows, own);
    if (used.beans.length + used.categories.length > 0) setUsage(used);
    else setDeleting(true);
  }
  async function remove({ id, revision }: AddedIconRow): Promise<void> {
    const found = await editor.remove(() => attempt(api.call('deleteAddedIcon', { id, revision })));
    setDeleting(false);
    if (!found) return;
    setUsage({
      beans: found.filter((e) => e.tab === '豆').map((e) => e.target),
      categories: found
        .filter((e) => e.tab === 'カテゴリ')
        .map((e) => e.target.replace(/^価格カテゴリ /, '')),
    });
  }

  return (
    <EditorScreen
      title={icon ? 'アイコンを編集' : 'アイコンを追加'}
      editor={editor}
      sheet
      onClose={part.close}
      onReload={props.onReload}
      dialog={
        usage ? (
          <BlockedDialog name={label} onClose={() => setUsage(null)}>
            <p>{countText(usage, '・')}で使用中</p>
            <UsageList name="豆" users={usage.beans} />
            <UsageList name="価格カテゴリ" users={usage.categories} />
          </BlockedDialog>
        ) : icon && deleting ? (
          <DeleteDialog
            name={label}
            busy={editor.busy}
            onCancel={() => setDeleting(false)}
            onDelete={() => void remove(icon)}
          />
        ) : null
      }
    >
      <ImageField
        image={value.image}
        error={errors['画像']}
        onChoose={(file) => void choose(file)}
      />
      <TextField
        label="名前"
        field="名前"
        required
        value={value.name}
        error={errors['名前']}
        onInput={(name) => set({ name })}
      />
      {icon ? (
        <DeleteButton
          label="アイコンを削除"
          disabled={editor.locked}
          onClick={() => askDelete(icon)}
        />
      ) : null}
    </EditorScreen>
  );
}

const UsageList = ({ name, users }: { name: string; users: string[] }) =>
  users.length > 0 ? (
    <>
      <h3 class="admin__group">{name}</h3>
      <ul>
        {users.map((user) => (
          <li key={user}>{user}</li>
        ))}
      </ul>
    </>
  ) : null;

/** 見本と、ファイルを選ぶボタン。ファイルの入力欄は見た目だけ隠し、キーボードでも選べるようにする。 */
function ImageField(props: {
  image: string;
  error: string | undefined;
  onChoose: (file: File | undefined) => void;
}) {
  const id = useId();
  return (
    <div class="admin__input" data-field="画像" data-invalid={Boolean(props.error)}>
      <span class="admin__label">
        画像
        <span class="admin__required" aria-hidden="true">
          *
        </span>
      </span>
      <div class="admin__with-image">
        <IconImage image={props.image} />
        <input
          id={id}
          class="admin__file"
          type="file"
          accept={IMAGE_TYPES}
          aria-label="画像"
          aria-describedby={props.error ? `${id}-error` : undefined}
          onChange={(e) => props.onChoose(e.currentTarget.files?.[0])}
        />
        <label class="admin__button" for={id}>
          {props.image === '' ? '画像を選択' : '画像を変更'}
        </label>
      </div>
      {props.error ? (
        <p id={`${id}-error`} class="admin__error">
          {props.error}
        </p>
      ) : null}
    </div>
  );
}
