// 注文時の選択肢の一覧、並び順の変更、編集。名前1つ分の全候補を、まとめて保存する（R-27）。
import { useState } from 'preact/hooks';
import type { OrderChoiceRow } from '../../../shared/types';
import { attempt } from '../api/attempt';
import { createResend } from '../api/resend';
import type { AdminApi } from '../api/types';
import {
  choiceErrors,
  numberCell,
  numberText,
  type ChoiceValue,
  type FieldErrors,
} from '../domain/form-errors';
import { yen } from '../domain/format';
import { choiceGroups, move, rearrange, type ChoiceGroup } from '../domain/ordering';
import { withUnpublished, type SettingsPartProps } from './AppSettingsScreen';
import { focusOf } from './catalog-rows';
import {
  AddLink,
  CheckField,
  DeleteButton,
  DeleteDialog,
  EditorScreen,
  MoveButtons,
  TextField,
} from './form-parts';
import { ListScreen, ReorderScreen } from './list-parts';
import { Section, useLoad } from './parts';
import { PartScreen } from './PartScreen';
import type { EditTarget } from './routes';
import { useEditor } from './use-editor';
import { usePart, type Part } from './use-part';

const TITLE = '注文時の選択肢';

const noteOf = (group: ChoiceGroup): string =>
  (group.enabled ? group.rows.filter((r) => r.enabled) : group.rows)
    .map((r) => (r.fee ? `${r.value}（+${yen(r.fee)}）` : r.value))
    .join('、');

/** 誤りは行の ID、変更内容の確認の行は名前で渡される。 */
const findGroup = (groups: ChoiceGroup[], target: EditTarget): ChoiceGroup | undefined =>
  groups.find((g) =>
    target.rowId === undefined ? g.name === target.name : g.rows.some((r) => r.id === target.rowId),
  );

export function OrderChoicePart({ api, nav, target }: SettingsPartProps) {
  const { state, reload } = useLoad(() =>
    withUnpublished(api, attempt(api.call('getOrderChoices', {}))),
  );
  const part = usePart(target, nav, reload);
  return (
    <PartScreen title={TITLE} state={state} onBack={nav.back} onReload={reload}>
      {({ orderChoices, unpublished }) => {
        const { mode } = part;
        const groups = choiceGroups(orderChoices);
        const group = mode.kind === 'row' ? findGroup(groups, mode.target) : undefined;
        if (mode.kind === 'new' || group) {
          return (
            <ChoiceForm
              api={api}
              group={group ?? null}
              otherNames={groups.filter((g) => g !== group).map((g) => g.name)}
              focus={mode.kind === 'row' ? focusOf(mode.target) : null}
              part={part}
              onReload={reload}
            />
          );
        }
        // 名前は重ならないが、行の ID で開く。並びの鍵も、先頭の行の ID にする
        const rows = (enabled: boolean) =>
          groups
            .filter((g) => g.enabled === enabled)
            .map((g) => ({ id: g.rows[0]!.id, name: g.name, note: noteOf(g) }));
        if (mode.kind === 'reorder') {
          return (
            <ReorderScreen
              units={rows(true)}
              appSettings
              save={(units) => {
                const ordered = units.map((u) => groups.find((g) => g.name === u.name)!);
                return attempt(
                  api.call('reorderRows', {
                    tab: TITLE,
                    before: orderChoices.map(({ id, revision }) => ({ id, revision })),
                    after: rearrange(groups, (g) => g.enabled, ordered).flatMap((g) =>
                      g.rows.map((r) => r.id),
                    ),
                  }),
                );
              }}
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
              { name: '有効', rows: rows(true) },
              { name: '無効', rows: rows(false) },
            ]}
            empty={{ text: '未登録\n例: 挽き方、袋の種類', add: '選択肢を追加' }}
            unpublished={unpublished}
            nav={nav}
            onOpen={part.edit}
            onAdd={part.add}
            onReorder={rows(true).length > 1 ? part.reorder : undefined}
          />
        );
      }}
    </PartScreen>
  );
}

/** key は画面の中だけの印。足した候補は、保存が済むまで行の ID を持たない。 */
type Value = ChoiceValue & { key: number };
type Form = { name: string; values: Value[] };
type Base = { rows: OrderChoiceRow[]; ids: Map<number, string> };

/** 何も入力していない新しい候補は、送らない。全部が空なら、誤りを出すために1つ残す。 */
function withoutBlanks({ name, values }: Form): Form {
  const filled = values.filter(
    (v) => v.id !== null || v.value.trim() !== '' || v.fee.trim() !== '0' || !v.enabled,
  );
  return { name, values: filled.length > 0 ? filled : values.slice(0, 1) };
}

const targets = (rows: readonly OrderChoiceRow[]) =>
  rows.map(({ id, revision }) => ({ id, revision }));
const feeOf = (v: Value): number => numberCell(v.fee) as number;

const choiceSaver = (api: AdminApi, group: ChoiceGroup | null) => {
  const named = (rows: OrderChoiceRow[], name: string) =>
    rows.filter((r) => r.name.trim() === name.trim());
  return createResend({
    base: { rows: group?.rows ?? [], ids: new Map() } as Base,
    read: () => attempt(api.call('getOrderChoices', {})),
    send: ({ name, values }: Form, { rows, ids }: Base) =>
      attempt(
        api.call('saveOrderChoices', {
          previousName: rows[0]?.name ?? null,
          name: name.trim(),
          before: targets(rows),
          values: values.map((v) => ({
            id: v.id ?? ids.get(v.key) ?? null,
            value: v.value.trim(),
            fee: feeOf(v),
            enabled: v.enabled,
          })),
        }),
      ),
    savedAs: ({ orderChoices }, sent, base) => {
      const rows = named(orderChoices, sent.name);
      const saved =
        rows.length === sent.values.length &&
        rows.every((r, i) => {
          const v = sent.values[i]!;
          const id = v.id ?? base.ids.get(v.key) ?? null;
          return (
            (id === null || r.id === id) &&
            r.value.trim() === v.value.trim() &&
            (r.fee ?? 0) === feeOf(v) &&
            r.enabled === v.enabled
          );
        });
      return saved ? { rows, ids: new Map(rows.map((r, i) => [sent.values[i]!.key, r.id])) } : null;
    },
    isUnchanged: ({ orderChoices }, { rows }, sent) => {
      const now = named(orderChoices, rows[0]?.name ?? sent.name);
      return JSON.stringify(targets(now)) === JSON.stringify(targets(rows));
    },
  });
};

/** 何も入力していない新しい候補を除いて検証し、画面の候補の番号に戻す。 */
function validateForm(form: Form, otherNames: readonly string[]): FieldErrors {
  const sent = withoutBlanks(form);
  const errors = choiceErrors(sent, otherNames);
  return Object.fromEntries(
    Object.entries(errors).map(([field, text]) => {
      const [index, column] = field.split(':');
      if (column === undefined) return [field, text];
      const key = sent.values[Number(index)]!.key;
      return [`${form.values.findIndex((v) => v.key === key)}:${column}`, text];
    }),
  );
}

function ChoiceForm(props: {
  api: AdminApi;
  group: ChoiceGroup | null;
  otherNames: string[];
  focus: string | null;
  part: Part;
  onReload: () => void;
}) {
  const { api, group, part } = props;
  const [save] = useState(() => choiceSaver(api, group));
  const [deleting, setDeleting] = useState(false);
  const blank = (key: number): Value => ({ key, id: null, value: '', fee: '0', enabled: true });
  const editor = useEditor<Form>({
    initial: {
      name: group?.name ?? '',
      values: group?.rows.map((r, key) => ({
        key,
        id: r.id,
        value: r.value,
        fee: numberText(r.fee ?? 0),
        enabled: r.enabled,
      })) ?? [blank(0)],
    },
    validate: (form) => validateForm(form, props.otherNames),
    known: [],
    save: (form) => save(withoutBlanks(form)),
    onDone: part.done,
    focus: props.focus,
    appSettings: true,
  });
  const { value: form, set, errors } = editor;
  const { values } = form;
  const change = (index: number, patch: Partial<Value>) =>
    set({ values: values.map((v, i) => (i === index ? { ...v, ...patch } : v)) });
  const initialIndex = values.findIndex((v) => v.enabled);

  async function remove({ name, rows }: ChoiceGroup): Promise<void> {
    await editor.remove(() =>
      attempt(api.call('deleteOrderChoices', { name, before: targets(rows) })),
    );
    setDeleting(false);
  }

  return (
    <EditorScreen
      title={group ? '選択肢を編集' : '選択肢を追加'}
      editor={editor}
      sheet
      onClose={part.close}
      onReload={props.onReload}
      dialog={
        group && deleting ? (
          <DeleteDialog
            name={group.name}
            busy={editor.busy}
            onCancel={() => setDeleting(false)}
            onDelete={() => void remove(group)}
          />
        ) : null
      }
    >
      <TextField
        label="選択肢の名前"
        field="name"
        required
        value={form.name}
        error={errors.name}
        onInput={(name) => set({ name })}
      />
      <Section name="候補">
        {values.map((v, i) => {
          const fee = numberCell(v.fee);
          return (
            <div key={v.key} class="admin__entry">
              <div class="admin__columns">
                <TextField
                  label="候補の名前"
                  field={`${i}:value`}
                  required
                  value={v.value}
                  error={errors[`${i}:value`]}
                  onInput={(value) => change(i, { value })}
                />
                <TextField
                  label="追加料金"
                  field={`${i}:fee`}
                  unit="円"
                  required
                  value={v.fee}
                  error={errors[`${i}:fee`]}
                  onInput={(text) => change(i, { fee: text })}
                />
              </div>
              <div class="admin__split">
                <CheckField
                  label="有効"
                  checked={v.enabled}
                  onChange={(enabled) => change(i, { enabled })}
                >
                  {i === initialIndex ? (
                    <span class="admin__badge admin__badge--info">初期選択</span>
                  ) : null}
                </CheckField>
                <span class="admin__numbers">
                  <MoveButtons
                    name={v.value}
                    index={i}
                    count={values.length}
                    onMove={(delta) => set({ values: move(values, i, delta) })}
                  />
                </span>
              </div>
              {i === initialIndex && typeof fee === 'number' && fee > 0 ? (
                <p class="admin__warning">未選択でも +{yen(fee)}/種類</p>
              ) : null}
            </div>
          );
        })}
        <AddLink
          label="候補を追加"
          onClick={() =>
            set({ values: [...values, blank(Math.max(...values.map((v) => v.key)) + 1)] })
          }
        />
      </Section>
      {group ? (
        <DeleteButton
          label="選択肢を削除"
          disabled={editor.locked}
          onClick={() => setDeleting(true)}
        />
      ) : null}
    </EditorScreen>
  );
}
