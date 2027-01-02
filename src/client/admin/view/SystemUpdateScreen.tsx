// システム更新（docs/to-be/admin-requirements.md §5.9）。更新と戻しの結果の文は、復旧用のページと同じ関数で選ぶ（loader.md §8.2）。
import { useRef, useState } from 'preact/hooks';
import { UPDATE_TEXTS } from '../../../loader/texts';
import { stageLabel, UPDATE_STAGES, type UpdateStage } from '../../../loader/update';
import {
  rollbackResultText,
  updateConfirmText,
  updateResultText,
} from '../../../loader/update-texts';
import type { LoaderOpMap } from '../../../shared/admin-api';
import { formatVersionLabel } from '../../../shared/version';
import { attempt, type Failure } from '../api/attempt';
import { fullDateTime } from '../domain/format';
import { failureText, OUTDATED } from '../domain/messages';
import type { ScreenProps } from './AdminRoot';
import { ConfirmDialog } from './form-parts';
import { FailureBand, Loading, LoadFailure, Notice, Screen, TitleBar, useLoad } from './parts';

type Status = LoaderOpMap['getSystemVersion']['data'];
type Check = LoaderOpMap['checkSystemUpdate']['data'];
/** 更新の確認で出す内容。same は、止まった更新の続きを行うとき。 */
type Plan = { version: string; currentVersion: string | null; notes: string; same: boolean };
type Phase =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'confirm'; plan: Plan }
  | { kind: 'updating'; plan: Plan }
  | { kind: 'askRollback' }
  | { kind: 'rollingBack' }
  /** 応答が届かず、変わったかが分からない。 */
  | { kind: 'unknown'; failure: Failure }
  /** text の2行目からは、メニューを公開し直す案内。 */
  | { kind: 'done'; text: string; switched: boolean };
type Message = { tone: 'danger' | 'info'; title: string; body?: string };

const TITLE = 'システム更新';
const UNREADABLE = '読めません';
const IDLE: Phase = { kind: 'idle' };

const stoppedLabel = (stage: string): string =>
  (UPDATE_STAGES as readonly string[]).includes(stage) ? stageLabel(stage as UpdateStage) : stage;
const arrow = (from: string | null, to: string): string =>
  `${from === null ? UNREADABLE : formatVersionLabel(from)} → ${formatVersionLabel(to)}`;

export function SystemUpdateScreen({ api, nav }: ScreenProps) {
  /** 画面を開いたときのバージョン。変わったら、開いている画面が古い。 */
  const opened = useRef<string | null>(null);
  const { state, reload } = useLoad(async () => {
    const result = await attempt(api.callLoader('getSystemVersion', {}));
    if (result.ok) opened.current ??= result.data.systemVersion;
    return result;
  });
  const [phase, setPhase] = useState<Phase>(IDLE);
  const [message, setMessage] = useState<Message | null>(null);
  const status = state.kind === 'ready' ? state.data : null;

  const isOutdated = (now: string | null): boolean =>
    now !== null && opened.current !== null && now !== opened.current;

  function show(next: Phase, text: Message | null = null): void {
    setPhase(next);
    setMessage(text);
    window.scrollTo(0, 0);
  }
  const fail = (title: string, body?: string) => show(IDLE, { tone: 'danger', title, body });

  async function check(): Promise<void> {
    show({ kind: 'checking' });
    const result = await attempt<Check>(api.callLoader('checkSystemUpdate', {}));
    if (!result.ok) return fail('更新できません', failureText(result.failure));
    const { data } = result;
    if (data.result === 'failed') return fail(updateResultText(data));
    if (data.result === 'available') {
      return show({ kind: 'confirm', plan: { ...data, same: false } });
    }
    // 切り替えた後に止まった更新は、同じバージョンとして最後まで進める（loader.md §15.3）
    if (status === null || status.stoppedAt !== null) {
      const plan = { version: data.version, currentVersion: data.version, notes: '', same: true };
      return show({ kind: 'confirm', plan });
    }
    const title = updateResultText({
      result: 'same',
      systemVersion: data.version,
      republish: 'notPublished',
    });
    show(IDLE, { tone: 'info', title });
  }

  /** 更新と戻しの拒否。ロックが取れないときだけ、何も変わっていないと分かる。 */
  function refused(failure: Failure): void {
    if (failure.code === 'BUSY') fail(UPDATE_TEXTS.busy);
    else show({ kind: 'unknown', failure });
  }

  async function update(plan: Plan): Promise<void> {
    show({ kind: 'updating', plan });
    const result = await attempt(
      api.callLoader('applySystemUpdate', { expectedVersion: plan.version }),
    );
    if (!result.ok) return refused(result.failure);
    const { data } = result;
    const text = updateResultText(data);
    if (data.result === 'updated' || data.result === 'same') {
      // 切り替えた後に止まった更新をやり直すと same になるが、開いている画面は前のバージョンのまま
      const switched = data.result === 'updated' || isOutdated(data.systemVersion);
      return show({ kind: 'done', text, switched });
    }
    fail(text);
    void reload();
  }

  async function rollback(): Promise<void> {
    show({ kind: 'rollingBack' });
    const result = await attempt(api.callLoader('rollbackSystem', {}));
    if (!result.ok) return refused(result.failure);
    const text = rollbackResultText(result.data);
    if (result.data.result === 'rolledBack') return show({ kind: 'done', text, switched: true });
    fail(text);
    void reload();
  }

  if (phase.kind === 'done') {
    const [title, ...republish] = phase.text.split('\n');
    return (
      <Screen header={<TitleBar title={TITLE} />}>
        <div class="admin__form admin__stack">
          <p class="admin__empty" role="status">
            {title}
          </p>
          {republish.length > 0 ? (
            <Notice tone="warning" title="メニューの再公開が必要" body={republish.join('\n')} />
          ) : null}
          {phase.switched ? <p class="admin__note">{OUTDATED}</p> : null}
          <button
            type="button"
            class="admin__button admin__button--primary admin__button--wide"
            onClick={() => nav.home()}
          >
            ホームに戻る
          </button>
          <p class="admin__meta admin__note">
            管理画面が開かない場合 復旧用のページ（ブックマーク）
          </p>
        </div>
      </Screen>
    );
  }

  if (phase.kind === 'unknown') {
    return (
      <Screen header={<TitleBar title={TITLE} onBack={nav.back} />}>
        <FailureBand
          title="結果を確認できません"
          body={failureText(phase.failure)}
          action={{
            label: '状態を再確認',
            run: () => {
              show(IDLE);
              void reload();
            },
          }}
        />
      </Screen>
    );
  }

  if (phase.kind === 'confirm' || phase.kind === 'updating') {
    const { plan } = phase;
    const busy = phase.kind === 'updating';
    return (
      <Screen
        header={<TitleBar title="更新内容の確認" onBack={() => show(IDLE)} disabled={busy} />}
        footer={
          <>
            {busy ? <p class="admin__notice-title">画面を閉じない</p> : null}
            <p class="admin__meta">更新中は注文不可の場合あり</p>
            <button
              type="button"
              class="admin__button admin__button--primary admin__button--wide"
              disabled={busy}
              onClick={() => void update(plan)}
            >
              {busy
                ? '更新中'
                : plan.same
                  ? '更新する'
                  : `${formatVersionLabel(plan.version)} に更新`}
            </button>
          </>
        }
      >
        <div class="admin__form">
          <p class="admin__version">
            {plan.same || plan.currentVersion === null
              ? updateConfirmText(plan).split('\n')[0]
              : arrow(plan.currentVersion, plan.version)}
          </p>
          {plan.notes.trim() === '' ? null : (
            <>
              <h2 class="admin__section-title">変更点</h2>
              <ul class="admin__notes">
                {plan.notes
                  .split('\n')
                  .filter((line) => line.trim() !== '')
                  .map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
              </ul>
            </>
          )}
        </div>
      </Screen>
    );
  }

  const checking = phase.kind === 'checking';
  const rollingBack = phase.kind === 'rollingBack';
  const busy = checking || rollingBack;
  const previous = status?.canRollback ? status.previousVersion : null;
  const outdated = isOutdated(status?.systemVersion ?? null);
  const updateButton = (
    <button
      type="button"
      class="admin__button admin__button--primary admin__button--wide"
      disabled={busy}
      onClick={() => void check()}
    >
      {checking ? '最新バージョンを確認中' : 'システムを更新'}
    </button>
  );
  return (
    <Screen
      header={<TitleBar title={TITLE} onBack={nav.back} disabled={rollingBack} />}
      footer={message?.tone === 'info' ? <Notice tone="info" title={message.title} /> : null}
      dialog={
        phase.kind === 'askRollback' && previous !== null ? (
          <ConfirmDialog
            title="前のバージョンに戻しますか"
            confirm="戻す"
            onCancel={() => show(IDLE)}
            onConfirm={() => void rollback()}
          >
            <p>{arrow(status?.systemVersion ?? null, previous)}</p>
            <p>再切り替えは「システムを更新」のみ</p>
          </ConfirmDialog>
        ) : null
      }
    >
      {message?.tone === 'danger' ? (
        <FailureBand title={message.title} body={message.body} />
      ) : status?.stoppedAt != null ? (
        <FailureBand
          title="前回の更新が途中で停止"
          body={`停止箇所 ${stoppedLabel(status.stoppedAt)}`}
        />
      ) : null}
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? (
        <>
          <LoadFailure failure={state.failure} onReload={reload} />
          <div class="admin__form">{updateButton}</div>
        </>
      ) : null}
      {status ? <StatusPart {...{ status, previous, outdated, updateButton }} /> : null}
      {status ? (
        <div class="admin__form">
          <button
            type="button"
            class="admin__button admin__button--wide"
            disabled={busy || previous === null}
            onClick={() => show({ kind: 'askRollback' })}
          >
            {rollingBack ? '戻しています' : '前のバージョンに戻す'}
          </button>
        </div>
      ) : null}
    </Screen>
  );
}

const StatusPart = (props: {
  status: Status;
  previous: string | null;
  outdated: boolean;
  updateButton: preact.JSX.Element;
}) => (
  <div class="admin__form admin__stack">
    {props.outdated ? <p class="admin__note">{OUTDATED}</p> : null}
    <p class="admin__meta">今のバージョン</p>
    <p class="admin__version">
      {props.status.systemVersion === null
        ? UNREADABLE
        : formatVersionLabel(props.status.systemVersion)}
    </p>
    {props.status.lastUpdatedAt === null ? null : (
      <p class="admin__meta">最終更新日時 {fullDateTime(props.status.lastUpdatedAt)}</p>
    )}
    {props.updateButton}
    <p class="admin__meta">前のバージョン</p>
    <p>{props.previous === null ? 'なし' : formatVersionLabel(props.previous)}</p>
  </div>
);
