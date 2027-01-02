// 設定の一覧と、並び順の変更の画面。
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import type { UnpublishedState } from '../../../shared/admin-api';
import type { Attempt, Failure } from '../api/attempt';
import { saveBand } from '../domain/messages';
import { move } from '../domain/ordering';
import { MoveButtons, SAVE_DRAFT, SaveFailureBand } from './form-parts';
import { unpublishedText } from './HomeScreen';
import { Notice, Screen, Section, TitleBar } from './parts';
import type { Navigation } from './routes';

/** 一覧の1行。 */
export type ListRow = { id: string; name: string; note: string; image?: ComponentChildren };
type ListSection = { name?: string; rows: ListRow[] };

/** 未公開の変更があるときの、下部の通知。 */
export const UnpublishedNotice = (props: { state: UnpublishedState | null; nav: Navigation }) =>
  props.state?.hasUnpublishedChanges ? (
    <Notice
      tone="warning"
      title={unpublishedText(props.state.unpublishedCount)}
      action={{ label: 'ホームに戻る', run: () => props.nav.home() }}
    />
  ) : null;

export const LinkRow = (props: {
  row: Omit<ListRow, 'id'>;
  disabled?: boolean;
  onOpen: () => void;
}) => (
  <button
    type="button"
    class="admin__row admin__row--link"
    disabled={props.disabled}
    onClick={props.onOpen}
  >
    <span class="admin__with-image">
      {props.row.image}
      <span>
        <span class="admin__row-title">{props.row.name}</span>
        <span class="admin__meta">{props.row.note}</span>
      </span>
    </span>
  </button>
);

export function ListScreen(props: {
  title: string;
  sections: ListSection[];
  /** 0件のときの文とボタンの名前。 */
  empty: { text: string; add: string };
  /** 一覧の上に出す件数。 */
  lead?: string;
  addDisabled?: boolean;
  unpublished: UnpublishedState | null;
  nav: Navigation;
  onOpen: (id: string) => void;
  onAdd: () => void;
  /** 並び順を変えられるときだけ渡す。 */
  onReorder?: () => void;
}) {
  const sections = props.sections.filter((s) => s.rows.length > 0);
  useEffect(() => window.scrollTo(0, 0), []);
  return (
    <Screen
      header={
        <TitleBar title={props.title} onBack={props.nav.back}>
          {props.onReorder ? (
            <button type="button" class="admin__link" onClick={props.onReorder}>
              並び順を変更
            </button>
          ) : null}
          {sections.length > 0 ? (
            <button
              type="button"
              class="admin__button admin__button--primary"
              disabled={props.addDisabled}
              onClick={props.onAdd}
            >
              追加
            </button>
          ) : null}
        </TitleBar>
      }
      footer={<UnpublishedNotice state={props.unpublished} nav={props.nav} />}
    >
      {sections.length === 0 ? (
        <div class="admin__empty">
          <p class="admin__text">{props.empty.text}</p>
          <button type="button" class="admin__button admin__button--primary" onClick={props.onAdd}>
            {props.empty.add}
          </button>
        </div>
      ) : null}
      {props.lead && sections.length > 0 ? <p class="admin__lead">{props.lead}</p> : null}
      {sections.map((s, i) => {
        const rows = s.rows.map((row) => (
          <LinkRow key={row.id} row={row} onOpen={() => props.onOpen(row.id)} />
        ));
        return s.name ? (
          <Section key={s.name} name={s.name} count={s.rows.length}>
            {rows}
          </Section>
        ) : (
          <div key={i}>{rows}</div>
        );
      })}
    </Screen>
  );
}

/** 並び順を変える単位。children があれば、まとまりの中の順も変えられる。 */
export type OrderUnit = { id: string; name: string; note: string; children?: OrderUnit[] };

export function ReorderScreen(props: {
  units: OrderUnit[];
  save: (units: OrderUnit[]) => Promise<Attempt<unknown>>;
  appSettings?: boolean;
  onCancel: () => void;
  onDone: () => void;
  onReload: () => void;
}) {
  const [units, setUnits] = useState(props.units);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  useEffect(() => window.scrollTo(0, 0), []);

  async function submit(): Promise<void> {
    setBusy(true);
    setFailure(null);
    const result = await props.save(units);
    setBusy(false);
    if (result.ok) props.onDone();
    else setFailure(result.failure);
  }
  const moveChild = (at: number, index: number, delta: -1 | 1) =>
    setUnits(
      units.map((u, i) => (i === at ? { ...u, children: move(u.children!, index, delta) } : u)),
    );
  const row = (
    unit: OrderUnit,
    index: number,
    count: number,
    onMove: (delta: -1 | 1) => void,
    child = false,
  ) => (
    <div class={`admin__row admin__split ${child ? 'admin__row--child' : ''}`}>
      <span>
        <span class="admin__row-title">{unit.name}</span>
        {unit.note ? <span class="admin__meta">{unit.note}</span> : null}
      </span>
      <span class="admin__numbers">
        <MoveButtons name={unit.name} index={index} count={count} onMove={onMove} />
      </span>
    </div>
  );

  return (
    <Screen
      header={
        <TitleBar title="並び順を変更">
          <button type="button" class="admin__button" disabled={busy} onClick={props.onCancel}>
            キャンセル
          </button>
        </TitleBar>
      }
      footer={
        <button
          type="button"
          class="admin__button admin__button--primary admin__button--wide"
          disabled={busy || failure?.code === 'CONFLICT'}
          onClick={() => void submit()}
        >
          {busy ? '保存中' : SAVE_DRAFT}
        </button>
      }
    >
      <SaveFailureBand
        band={failure && saveBand(failure, '保存', props.appSettings ?? false)}
        onRetry={() => void submit()}
        onReload={props.onReload}
      />
      <fieldset class="admin__order" disabled={busy}>
        {units.map((unit, i) => (
          <div key={unit.id}>
            {row(unit, i, units.length, (d) => setUnits(move(units, i, d)))}
            {unit.children?.map((c, j) => (
              <div key={c.id}>
                {row(c, j, unit.children!.length, (d) => moveChild(i, j, d), true)}
              </div>
            ))}
          </div>
        ))}
      </fieldset>
    </Screen>
  );
}
