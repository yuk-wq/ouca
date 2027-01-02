// お客さん名の統合（一覧、候補の確認、名前の編集）。組と保存する内容は src/shared/dashboard/merge.ts が作る。
import { useState } from 'preact/hooks';
import type { CustomerChange, ListedCustomer } from '../../../shared/admin-api';
import { countPendingMerges } from '../../../shared/dashboard/customers';
import {
  mergeChanges,
  mergeGroups,
  renameChanges,
  type MergeGroup,
  type MergePerson,
} from '../../../shared/dashboard/merge';
import { attempt, type Failure } from '../api/attempt';
import type { AdminApi } from '../api/types';
import {
  defaultName,
  mergeTarget,
  nameErrors,
  nameSuggestions,
  orderCountOf,
  personText,
  reasonText,
  registeredPersons,
  visitText,
  type NameForm,
} from '../domain/analytics';
import { shortDateTime } from '../domain/format';
import { saveBand } from '../domain/messages';
import { Unreflected } from './AnalyticsScreen';
import { EditorScreen, SaveFailureBand, TextField } from './form-parts';
import { LinkRow } from './list-parts';
import { Screen, Section, TitleBar } from './parts';
import { useEditor } from './use-editor';

const namesOf = (persons: readonly MergePerson[]): string => persons.map((p) => p.name).join('、');
const NAME_LABEL = '集計に使う名前';

export function CustomerListScreen(props: {
  customers: ListedCustomer[];
  updatedAt: string | null;
  unreflected: boolean;
  now: () => Date;
  onBack: () => void;
  onGroup: (group: MergeGroup) => void;
  onPerson: (person: MergePerson) => void;
}) {
  const { customers, updatedAt } = props;
  const groups = mergeGroups(customers);
  const registered = registeredPersons(customers);
  const collected = updatedAt ? `${shortDateTime(updatedAt, props.now())} 集計` : '未集計';
  return (
    <Screen header={<TitleBar title="お客さん名の統合" onBack={props.onBack} />}>
      <p class="admin__lead admin__meta">
        {groups.length === 0 ? '確認待ちなし　' : ''}
        {collected}
      </p>
      {props.unreflected ? <Unreflected /> : null}
      {groups.length > 0 ? (
        <Section name="確認待ち" count={countPendingMerges(customers)} unit="名">
          {groups.map((group) => (
            <LinkRow
              key={group[0]!.name}
              row={{ name: namesOf(group), note: reasonText(group) }}
              onOpen={() => props.onGroup(group)}
            />
          ))}
        </Section>
      ) : null}
      {registered.length > 0 ? (
        <Section name="登録済み" count={registered.length} unit="名">
          {registered.map((person) => (
            <LinkRow
              key={person.name}
              row={{ name: person.name, note: personText(person, props.now()) }}
              onOpen={() => props.onPerson(person)}
            />
          ))}
        </Section>
      ) : null}
    </Screen>
  );
}

type Decision = { persons: string[]; name: string } | null;

/** 同じ人かを決める。2名までは全員を1人にするかだけを聞き、3名以上は同じ人を選ぶ。 */
export function CandidateScreen(props: {
  api: AdminApi;
  customers: ListedCustomer[];
  group: MergeGroup;
  now: () => Date;
  onBack: () => void;
  onDone: () => void;
  onReload: () => void;
}) {
  const { group } = props;
  const choosing = group.length > 2;
  const [selected, setSelected] = useState<readonly string[]>(
    choosing ? [] : group.map((p) => p.name),
  );
  const [chosenName, setChosenName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ failure: Failure; decision: Decision } | null>(null);

  const same = group.filter((p) => selected.includes(p.name));
  const canMerge = same.length > 1;
  const name = same.some((p) => p.name === chosenName) ? chosenName : canMerge && defaultName(same);

  async function save(decision: Decision): Promise<void> {
    setBusy(true);
    setFailed(null);
    const result = await attempt(
      props.api.call('confirmCustomer', {
        changes: mergeChanges(props.customers, group, decision),
      }),
    );
    setBusy(false);
    if (result.ok) props.onDone();
    else setFailed({ failure: result.failure, decision });
  }

  const separate = (label: string, primary: boolean) => (
    <button
      type="button"
      class={`admin__button ${primary ? 'admin__button--primary' : ''}`}
      disabled={busy}
      onClick={() => void save(null)}
    >
      {busy && primary ? '保存中' : label}
    </button>
  );
  const merge = (label: string) => (
    <button
      type="button"
      class="admin__button admin__button--primary"
      disabled={busy || !canMerge}
      onClick={() => void save({ persons: [...selected], name: name as string })}
    >
      {busy ? '保存中' : label}
    </button>
  );
  const body = (person: MergePerson) => (
    <span>
      <span class="admin__row-title">
        <span>{person.name}</span>
        {choosing && canMerge && !selected.includes(person.name) ? (
          <span class="admin__badge">別人</span>
        ) : null}
      </span>
      <span class="admin__meta">{personText(person, props.now())}</span>
      <span class="admin__meta">{reasonText(group, person)}</span>
    </span>
  );

  return (
    <Screen
      header={<TitleBar title="候補の確認" onBack={props.onBack} disabled={busy} />}
      footer={
        <div class="admin__actions admin__actions--footer">
          {group.length === 1 ? (
            separate('別の人', true)
          ) : !choosing ? (
            <>
              {separate('別の人', false)}
              {merge('1人に統合')}
            </>
          ) : same.length === 0 ? (
            separate('全員別の人', true)
          ) : (
            merge(`${same.length}名を統合`)
          )}
        </div>
      }
    >
      <SaveFailureBand
        band={
          failed && {
            ...saveBand(failed.failure, '保存', true),
            ...(failed.decision ? { title: '統合失敗' } : {}),
          }
        }
        onRetry={() => void save(failed!.decision)}
        onReload={props.onReload}
      />
      <fieldset class="admin__order" disabled={busy}>
        {choosing ? (
          <Section name="同じ人を選択">
            {group.map((person) => (
              <label key={person.name} class="admin__row admin__choice">
                <input
                  type="checkbox"
                  checked={selected.includes(person.name)}
                  onChange={(e) =>
                    setSelected(
                      e.currentTarget.checked
                        ? [...selected, person.name]
                        : selected.filter((n) => n !== person.name),
                    )
                  }
                />
                {body(person)}
              </label>
            ))}
          </Section>
        ) : (
          group.map((person) => (
            <div key={person.name} class="admin__row">
              {body(person)}
            </div>
          ))
        )}
        {canMerge ? (
          <Section name={NAME_LABEL}>
            <div class="admin__row" role="radiogroup" aria-label={NAME_LABEL}>
              {same.map((person) => (
                <label key={person.name} class="admin__check admin__check--line">
                  <input
                    type="radio"
                    name="merged-name"
                    checked={name === person.name}
                    onChange={() => setChosenName(person.name)}
                  />
                  <span>{person.name}</span>
                </label>
              ))}
            </div>
          </Section>
        ) : null}
      </fieldset>
    </Screen>
  );
}

/** 1人の、集計に使う名前と、含まれる名前を直す。 */
export function NameScreen(props: {
  api: AdminApi;
  customers: ListedCustomer[];
  person: MergePerson;
  now: () => Date;
  /** changed は、保存した内容があるか。 */
  onDone: (changed: boolean) => void;
  onReload: () => void;
}) {
  const { customers, person } = props;
  const editor = useEditor<NameForm>({
    initial: { name: person.name, removed: [] },
    validate: nameErrors,
    known: [],
    save: ({ name, removed }) => {
      const changes: CustomerChange[] = renameChanges(customers, person, name, removed);
      return attempt(props.api.call('confirmCustomer', { changes }));
    },
    onDone: props.onDone,
    appSettings: true,
    // 確認を付けないと、次の集計の更新で候補に戻る（設計書 §5.3）
    always: person.rows.some((row) => !row.confirmed),
  });
  const { name, removed } = editor.value;
  const target = mergeTarget(customers, person, name.trim());
  const suggestions = target ? [] : nameSuggestions(customers, person, name);
  return (
    <EditorScreen
      title="名前の編集"
      editor={editor}
      sheet={false}
      saveLabel="保存"
      onClose={() => props.onDone(false)}
      onReload={props.onReload}
    >
      <TextField
        label={NAME_LABEL}
        field="name"
        value={name}
        error={editor.errors.name}
        onInput={(text) => editor.set({ name: text })}
      />
      {target ? (
        <p class="admin__merge-target" role="status">
          {target.name}（{orderCountOf(target)}回）に統合
        </p>
      ) : null}
      {suggestions.length > 0 ? (
        <div class="admin__suggestions" role="group" aria-label="統合先の候補">
          {suggestions.map((p) => (
            <button key={p.name} type="button" onClick={() => editor.set({ name: p.name })}>
              <span>{p.name}</span>
              <span class="admin__meta">{orderCountOf(p)}回</span>
            </button>
          ))}
        </div>
      ) : null}
      <Section name="含まれる名前">
        {person.rows.map((row, i) => {
          const isRemoved = removed.includes(row.orderName);
          const label = isRemoved ? '統合に戻す' : '統合から外す';
          return (
            <div key={i} class="admin__row admin__split">
              <span>
                <span class="admin__row-title">
                  <span>{row.orderName}</span>
                  {isRemoved ? <span class="admin__badge">別人</span> : null}
                </span>
                <span class="admin__meta">
                  {visitText(row.orderCount, row.lastOrderedOn, props.now())}
                </span>
              </span>
              <button
                type="button"
                class="admin__link"
                aria-label={`${row.orderName}を${label}`}
                disabled={!isRemoved && removed.length === person.rows.length - 1}
                onClick={() =>
                  editor.set({
                    removed: isRemoved
                      ? removed.filter((n) => n !== row.orderName)
                      : [...removed, row.orderName],
                  })
                }
              >
                {label}
              </button>
            </div>
          );
        })}
      </Section>
    </EditorScreen>
  );
}
