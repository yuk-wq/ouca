// 豆の項目の一覧、並び順の変更、編集。
import { useState } from 'preact/hooks';
import type { ItemRow } from '../../../shared/types';
import { attempt } from '../api/attempt';
import type { AdminApi } from '../api/types';
import { itemErrors } from '../domain/form-errors';
import { itemUnits } from '../domain/ordering';
import {
  findById,
  focusOf,
  hasValue,
  isChoice,
  optionsOf,
  useCatalogRows,
  type CatalogRows,
} from './catalog-rows';
import type { PartProps } from './CommonSettingsScreen';
import {
  BlockedDialog,
  Choices,
  ConfirmDialog,
  DeleteButton,
  DeleteDialog,
  EditorScreen,
  FixedField,
  RadioField,
  TextField,
} from './form-parts';
import { LinkRow, ListScreen, ReorderScreen } from './list-parts';
import { PartScreen } from './PartScreen';
import type { Navigation } from './routes';
import { useEditor } from './use-editor';
import { usePart, type Part } from './use-part';

const TITLE = '豆の項目';
const KINDS = [
  { value: '段階評価', text: '段階評価', note: '焙煎度' },
  { value: '選択式（単一選択）', text: '単一選択', note: '産地' },
  { value: '選択式（複数選択）', text: '複数選択', note: 'タグ' },
  { value: '有無', text: '有無', note: '数量限定' },
] as const;
const LEVELS = ['3', '5', '7'];
const DEFAULT_LEVELS = 5;

const kindText = (kind: ItemRow['kind']): string =>
  KINDS.find((k) => k.value === kind)?.text ?? '種類未設定';
const validLevels = (levels: number | null): boolean =>
  levels !== null && Number.isInteger(levels) && levels >= 3 && levels <= 10;

function noteOf(rows: CatalogRows, item: ItemRow): string {
  if (isChoice(item)) return `${kindText(item.kind)} / 候補 ${optionsOf(rows, item).length}件`;
  if (item.kind !== '段階評価') return kindText(item.kind);
  return validLevels(item.levels)
    ? `段階評価 1〜${item.levels}（${item.endLow}〜${item.endHigh}）`
    : '段階評価 / 段階の数未設定';
}

export function ItemPart({ api, nav, target }: PartProps) {
  const { state, reload } = useCatalogRows(api, false);
  const part = usePart(target, nav, reload);
  return (
    <PartScreen title={TITLE} state={state} onBack={nav.back} onReload={reload}>
      {(rows) => {
        const { mode } = part;
        const item = mode.kind === 'row' ? findById(rows.items, mode.target) : undefined;
        if (mode.kind === 'new' || item) {
          return (
            <ItemForm
              api={api}
              nav={nav}
              rows={rows}
              item={item ?? null}
              focus={mode.kind === 'row' ? focusOf(mode.target) : null}
              part={part}
              onReload={reload}
            />
          );
        }
        if (mode.kind === 'reorder') {
          const childrenOf = (items: ItemRow[]) =>
            items.map((i) => ({ id: i.id, name: i.name, note: '' }));
          return (
            <ReorderScreen
              units={itemUnits(rows.items).map((u) => ({
                id: u.id,
                name: u.name,
                note: u.grouped ? u.items.map((i) => i.name).join('、') : noteOf(rows, u.items[0]!),
                children: u.grouped ? childrenOf(u.items) : undefined,
              }))}
              save={(units) =>
                attempt(
                  api.call('reorderRows', {
                    tab: '項目',
                    before: rows.items.map(({ id, revision }) => ({ id, revision })),
                    after: units.flatMap((u) => u.children?.map((c) => c.id) ?? [u.id]),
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
              { rows: rows.items.map((i) => ({ id: i.id, name: i.name, note: noteOf(rows, i) })) },
            ]}
            empty={{ text: '未登録', add: '豆の項目を追加' }}
            unpublished={rows}
            nav={nav}
            onOpen={part.edit}
            onAdd={part.add}
            onReorder={rows.items.length > 1 ? part.reorder : undefined}
          />
        );
      }}
    </PartScreen>
  );
}

function ItemForm(props: {
  api: AdminApi;
  nav: Navigation;
  rows: CatalogRows;
  item: ItemRow | null;
  focus: string | null;
  part: Part;
  onReload: () => void;
}) {
  const { api, nav, rows, item, part } = props;
  const [deleting, setDeleting] = useState(false);
  const [blocked, setBlocked] = useState<string[] | null>(null);
  // 種類と段階の数は、足すときと、シートで壊れた値を直すときだけ選べる（admin-api.md §2）
  const choosesKind = item === null || item.kind === '';
  const choosesLevels = choosesKind || (item.kind === '段階評価' && !validLevels(item.levels));
  const shownBeans = rows.products.filter((p) => p.visible).length;
  const editor = useEditor({
    initial: {
      name: item?.name ?? '',
      kind: item?.kind ?? ('' as const),
      levels: item && !choosesLevels ? item.levels : DEFAULT_LEVELS,
      endLow: item?.endLow ?? '',
      endHigh: item?.endHigh ?? '',
    },
    validate: (v) =>
      itemErrors(
        { ...v, levels: v.kind === '段階評価' ? v.levels : null, id: item?.id ?? '' },
        rows.items,
      ),
    known: ['項目名', '種類', '段階の数', '小さい側の名前', '大きい側の名前'],
    save: (v) => {
      const fields = v.kind === '段階評価' ? v : { ...v, levels: null, endLow: '', endHigh: '' };
      return attempt(
        api.call(
          'saveItem',
          item
            ? { id: item.id, revision: item.revision, fields }
            : { id: null, revision: null, fields },
        ),
      );
    },
    needsConfirm: (v) => choosesKind && v.kind === '段階評価' && shownBeans > 0,
    onDone: part.done,
    focus: props.focus,
  });
  const { value, set, errors } = editor;

  async function remove({ id, revision }: ItemRow): Promise<void> {
    const errors = await editor.remove(() => attempt(api.call('deleteItem', { id, revision })));
    setDeleting(false);
    if (errors) setBlocked(errors.map((e) => e.content));
  }
  const filled = item ? rows.products.filter((p) => hasValue(p, item.id)).length : 0;

  return (
    <EditorScreen
      title={item ? '豆の項目を編集' : '豆の項目を追加'}
      editor={editor}
      sheet
      onClose={part.close}
      onReload={props.onReload}
      dialog={
        editor.confirming ? (
          <ConfirmDialog
            title={`${value.name}を追加しますか`}
            confirm="追加して保存"
            onCancel={editor.closeConfirm}
            onConfirm={() => void editor.commit()}
          >
            <p>表示中の豆 {shownBeans}件で未入力</p>
            <p>入力するまで公開と売り切れの切り替え不可</p>
          </ConfirmDialog>
        ) : item && blocked ? (
          <BlockedDialog name={item.name} onClose={() => setBlocked(null)}>
            {blocked.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </BlockedDialog>
        ) : item && deleting ? (
          <DeleteDialog
            name={item.name}
            busy={editor.busy}
            onCancel={() => setDeleting(false)}
            onDelete={() => void remove(item)}
          >
            {filled > 0 ? <p>豆 {filled}件の入力値も削除</p> : null}
          </DeleteDialog>
        ) : null
      }
    >
      <TextField
        label="項目名"
        field="項目名"
        required
        value={value.name}
        error={errors['項目名']}
        onInput={(name) => set({ name })}
      />
      {choosesKind ? (
        <RadioField
          label="種類"
          field="種類"
          options={KINDS}
          value={value.kind}
          error={errors['種類']}
          onSelect={(kind) => set({ kind })}
        />
      ) : (
        <FixedField label="種類" value={kindText(item.kind)} />
      )}
      {value.kind === '段階評価' ? (
        <>
          {choosesLevels ? (
            <Choices
              label="段階の数"
              field="段階の数"
              look="segment"
              options={LEVELS}
              selected={[String(value.levels)]}
              error={errors['段階の数']}
              onToggle={(levels) => set({ levels: Number(levels) })}
            />
          ) : (
            <FixedField label="段階の数" value={String(value.levels)} />
          )}
          <TextField
            label="最小側の名前"
            field="小さい側の名前"
            required
            value={value.endLow}
            error={errors['小さい側の名前']}
            onInput={(endLow) => set({ endLow })}
          />
          <TextField
            label="最大側の名前"
            field="大きい側の名前"
            required
            value={value.endHigh}
            error={errors['大きい側の名前']}
            onInput={(endHigh) => set({ endHigh })}
          />
        </>
      ) : null}
      {item && isChoice(item) ? (
        <LinkRow
          row={{
            name: `${item.name}の候補`,
            note: optionsOf(rows, item).join('、') || '未登録',
          }}
          onOpen={() =>
            editor.leave(() =>
              nav.open({
                name: 'editor',
                place: { screen: '商品の共通設定', part: '項目の候補' },
                target: { rowId: item.id, name: item.name },
              }),
            )
          }
        />
      ) : null}
      {item ? (
        <DeleteButton
          label="項目を削除"
          disabled={editor.locked}
          onClick={() => setDeleting(true)}
        />
      ) : null}
    </EditorScreen>
  );
}
