// 変更内容の確認（docs/to-be/admin-requirements.md §5.5）。
import { useState } from 'preact/hooks';
import type { ModuleOpMap } from '../../../shared/admin-api';
import {
  changeRows,
  errorDestination,
  errorSection,
  type AdminSection,
  type Destination,
} from '../../../shared/admin-destinations';
import type { ValidationError } from '../../../shared/types';
import { attempt, type Failure } from '../api/attempt';
import { changeText, editTarget, type ChangeLine } from '../domain/change-texts';
import { DRAFT_CHANGED, failureText } from '../domain/messages';
import type { ScreenProps } from './AdminRoot';
import { FailureBand, Loading, LoadFailure, Screen, Section, TitleBar, useLoad } from './parts';
import type { EditTarget } from './routes';

type Preview = ModuleOpMap['previewPublish']['data'];
type Content = { errors: ValidationError[] } | { preview: Preview };
type Row = {
  section: AdminSection;
  destination: Destination | null;
  target: EditTarget | null;
  title: string;
  lines: ChangeLine[];
};

const SECTIONS: readonly AdminSection[] = ['商品管理', '注文管理'];

const rowsOf = (content: Content): Row[] =>
  'errors' in content
    ? content.errors.map((e) => ({
        section: errorSection(e),
        destination: errorDestination(e),
        target: {
          rowId: e.places[0]?.rowId ?? undefined,
          name: e.target,
          column: e.column,
          itemId: e.itemId,
          setting: e.setting,
        },
        title: e.target,
        lines: [{ text: e.content, danger: true }],
      }))
    : changeRows(content.preview.changes).map((row) => ({
        section: row.section,
        destination: row.destination,
        target: editTarget(row),
        ...changeText(row),
      }));

export function ChangesScreen({ api, nav }: ScreenProps) {
  const read = async () => {
    const result = await attempt(api.call('previewPublish', {}));
    if (result.ok) return { ok: true as const, data: { preview: result.data } as Content };
    return result.failure.code === 'INVALID'
      ? { ok: true as const, data: { errors: result.failure.errors } as Content }
      : result;
  };
  const { state, setState, reload } = useLoad(read);
  const [publishing, setPublishing] = useState(false);
  const [band, setBand] = useState<string | null>(null);

  /** 下書きが変わったときと、応答が届かないときは、読み直してから、公開が済んだかを決める。 */
  async function recover(failure: Failure): Promise<void> {
    const draftChanged = failure.code === 'DRAFT_CHANGED';
    const again = await read();
    if (!again.ok) {
      // 古い draftHash のままでは公開できないので、読み直しを促す
      if (draftChanged) setState({ kind: 'failed', failure: again.failure });
      else setBand(failureText(failure));
      return;
    }
    const next = 'preview' in again.data ? again.data.preview : null;
    const empty = next?.changes.count === 0;
    if (empty && !draftChanged && !next?.needsRepublish) {
      nav.home({ published: true });
      return;
    }
    setState({ kind: 'ready', data: again.data });
    if (next === null || (empty && draftChanged)) return;
    setBand(draftChanged ? DRAFT_CHANGED : failureText(failure));
  }

  async function publish(draftHash: string): Promise<void> {
    setPublishing(true);
    setBand(null);
    const result = await attempt(api.call('publish', { draftHash }));
    if (result.ok) {
      nav.home({ published: true });
      return;
    }
    const { failure } = result;
    if (failure.code === 'INVALID') {
      setState({ kind: 'ready', data: { errors: failure.errors } });
    } else if (failure.code === 'DRAFT_CHANGED' || failure.code === 'NETWORK') {
      await recover(failure);
    } else {
      setBand(failureText(failure, '公開'));
    }
    setPublishing(false);
  }

  const content = state.kind === 'ready' ? state.data : null;
  const preview = content && 'preview' in content ? content.preview : null;
  const count = preview?.changes.count ?? 0;
  const publishLabel =
    count > 0 ? `${count}件の変更を公開` : preview?.needsRepublish ? '公開し直す' : null;
  const rows = content ? rowsOf(content) : [];

  return (
    <Screen
      header={
        <TitleBar title="変更内容の確認" onBack={nav.back} disabled={publishing}>
          {count > 0 ? (
            <button
              type="button"
              class="admin__button"
              disabled={publishing}
              onClick={() =>
                nav.open({ name: 'editor', place: { screen: 'プレビュー' }, target: null })
              }
            >
              プレビュー
            </button>
          ) : null}
        </TitleBar>
      }
      footer={
        preview && publishLabel ? (
          <button
            type="button"
            class="admin__button admin__button--primary admin__button--wide"
            disabled={publishing}
            onClick={() => void publish(preview.draftHash)}
          >
            {publishing ? '公開中' : publishLabel}
          </button>
        ) : null
      }
    >
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? <LoadFailure failure={state.failure} onReload={reload} /> : null}
      {band ? <FailureBand title="公開失敗" body={band} /> : null}
      {content && 'errors' in content ? (
        <p class="admin__lead admin__danger">
          公開できません。誤りが{content.errors.length}件あります。
        </p>
      ) : null}
      {preview?.changes.startsAccepting ? (
        <p class="admin__lead">公開すると注文の受付を始めます</p>
      ) : null}
      {preview && count === 0 ? (
        <p class="admin__empty">
          {preview.needsRepublish ? 'メニューの再公開が必要です' : '未公開の変更はありません'}
        </p>
      ) : null}
      {SECTIONS.map((name) => {
        const inSection = rows.filter((r) => r.section === name);
        if (inSection.length === 0) return null;
        return (
          <Section key={name} name={name} count={preview ? inSection.length : undefined}>
            {inSection.map((row, i) => (
              <ChangeRowView
                key={i}
                row={row}
                disabled={publishing}
                onOpen={(place) => nav.open({ name: 'editor', place, target: row.target })}
              />
            ))}
          </Section>
        );
      })}
    </Screen>
  );
}

/** 直す画面がない行は、押せない行にする。 */
function ChangeRowView(props: {
  row: Row;
  disabled: boolean;
  onOpen: (place: Destination) => void;
}) {
  const { destination, title, lines } = props.row;
  const body = (
    <>
      <span class="admin__row-title">{title}</span>
      {lines.map((line, i) => (
        <span key={i} class={line.danger ? 'admin__meta admin__danger' : 'admin__meta'}>
          {line.text}
          {line.after === undefined ? null : <strong>{line.after}</strong>}
        </span>
      ))}
    </>
  );
  return destination ? (
    <button
      type="button"
      class="admin__row admin__row--link"
      disabled={props.disabled}
      onClick={() => props.onOpen(destination)}
    >
      {body}
    </button>
  ) : (
    <div class="admin__row">{body}</div>
  );
}
