// 受付の停止・再開（docs/to-be/admin-requirements.md §5.4）。変えた内容は、公開を待たずに反映する。
import { useState } from 'preact/hooks';
import type { ReceptionState, UnpublishedState } from '../../../shared/admin-api';
import { CLOSED_MESSAGE } from '../../../shared/order-validation';
import { attempt } from '../api/attempt';
import { failedAction, receptionBand, type ReceptionAction } from '../domain/reception';
import { NETWORK } from '../domain/messages';
import type { ScreenProps } from './AdminRoot';
import { ConfirmDialog, DiscardDialog, TextField } from './form-parts';
import { FailureBand, Loading, LoadFailure, Screen, TitleBar, useLoad } from './parts';

type Texts = { closedMessage: string; notice: string };
type Band = { title: string; body: string; reload: boolean };
type Confirm = { action: 'stop' } | { action: 'resume'; unpublished: string | null };

const CLOSED = '停止中画面の案内文';
const NOTICE = 'アプリ上部に出す案内文';
const UNKNOWN: Band = { title: '受付状態を確認不可', body: NETWORK, reload: true };

const textsOf = ({ closedMessage, notice }: ReceptionState): Texts => ({ closedMessage, notice });

/** 件数を読めないときも、公開していない変更が残っている可能性を知らせる。 */
function unpublishedNote(state: UnpublishedState | null): string | null {
  if (state && !state.hasUnpublishedChanges) return null;
  const count = state?.unpublishedCount ?? null;
  return `未公開の変更${count === null ? '' : ` ${count}件`}は公開まで未反映`;
}

const Quote = (props: { label: string; text: string }) => (
  <div class="admin__details">
    <p class="admin__meta">{props.label}</p>
    <p class="admin__text">「{props.text}」</p>
  </div>
);

export function ReceptionScreen({ api, nav }: ScreenProps) {
  const { state, setState, reload } = useLoad(() => attempt(api.call('getReception', {})));
  const [input, setInput] = useState<Partial<Texts>>({});
  const [work, setWork] = useState<'apply' | 'read' | null>(null);
  const busy = work !== null;
  const [band, setBand] = useState<Band | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [leaving, setLeaving] = useState(false);

  const now = state.kind === 'ready' ? state.data : null;
  const unknown = band === UNKNOWN;
  const texts: Texts = { closedMessage: '', notice: '', ...(now && textsOf(now)), ...input };
  const isEdited = (field: keyof Texts) =>
    now !== null && texts[field].trim() !== now[field].trim();
  const edited = {
    closedMessage: isEdited('closedMessage') ? texts.closedMessage : null,
    notice: isEdited('notice') ? texts.notice : null,
  };
  const dirty = edited.closedMessage !== null || edited.notice !== null;

  /** 読み直した値を今の状態にする。入力中の文は残す。 */
  function adopt(fresh: ReceptionState): void {
    setState({ kind: 'ready', data: fresh });
    setInput({
      ...(edited.closedMessage === null ? {} : { closedMessage: edited.closedMessage }),
      ...(edited.notice === null ? {} : { notice: edited.notice }),
    });
  }

  async function apply(action: ReceptionAction): Promise<void> {
    if (!now) return;
    setConfirm(null);
    setWork('apply');
    setBand(null);
    const accepting = action === 'texts' ? now.accepting : action === 'resume';
    const result = await attempt(
      api.call('saveReception', { values: { accepting, ...texts }, revisions: now.revisions }),
    );
    if (result.ok) {
      setState({ kind: 'ready', data: result.data });
      setInput({});
    } else if (['NETWORK', 'FAILED', 'CONFLICT'].includes(result.failure.code)) {
      // 書き込みが済んでいるか、先に同じ操作が反映されていることがある（admin-api.md §5.4）
      const again = await attempt(api.call('getReception', {}));
      if (again.ok) {
        adopt(again.data);
        const failed = failedAction(action, edited, again.data);
        if (failed) setBand(receptionBand(failed, result.failure));
      } else setBand(UNKNOWN);
    } else setBand(receptionBand(action, result.failure));
    setWork(null);
  }

  async function askResume(): Promise<void> {
    setWork('read');
    const result = await attempt(api.call('getUnpublishedCount', {}));
    setWork(null);
    setConfirm({
      action: 'resume',
      unpublished: unpublishedNote(result.ok ? result.data : null),
    });
  }

  /** 入力中の文を残して、受付の状態を読み直す。 */
  async function reread(): Promise<void> {
    setWork('read');
    const again = await attempt(api.call('getReception', {}));
    setWork(null);
    if (!again.ok) return;
    adopt(again.data);
    setBand(null);
  }

  const closedText = texts.closedMessage.trim() || CLOSED_MESSAGE;
  const closedQuote = <Quote label={CLOSED} text={closedText} />;
  const dialog = leaving ? (
    <DiscardDialog onStay={() => setLeaving(false)} onLeave={nav.back} />
  ) : confirm?.action === 'stop' ? (
    <ConfirmDialog
      title="注文の受付を停止しますか？"
      confirm="受付を停止"
      danger
      onCancel={() => setConfirm(null)}
      onConfirm={() => void apply('stop')}
    >
      {closedQuote}
      {edited.notice?.trim() ? <Quote label={NOTICE} text={texts.notice} /> : null}
      <p>即時停止（メニューも非表示）</p>
    </ConfirmDialog>
  ) : confirm?.action === 'resume' ? (
    <ConfirmDialog
      title="注文の受付を再開しますか？"
      confirm="受付を再開"
      onCancel={() => setConfirm(null)}
      onConfirm={() => void apply('resume')}
    >
      {texts.notice.trim() === '' ? null : (
        <Quote label="再開後もアプリ上部に出す案内文" text={texts.notice} />
      )}
      {edited.closedMessage === null ? null : closedQuote}
      <p>即時再開</p>
      {confirm.unpublished ? <p>{confirm.unpublished}</p> : null}
    </ConfirmDialog>
  ) : null;

  const status = !now?.published
    ? { badge: '公開前', text: '注文受付なし' }
    : now.accepting
      ? { badge: '受付中', text: '注文を受け付けています' }
      : { badge: '停止中', text: '注文の受け付けを停止しています' };

  return (
    <Screen
      header={
        <TitleBar
          title="受付の停止・再開"
          onBack={() => (dirty ? setLeaving(true) : nav.back())}
          disabled={busy}
        />
      }
      footer={
        now ? (
          <button
            type="button"
            class="admin__button admin__button--primary admin__button--wide"
            disabled={busy || unknown || !dirty}
            onClick={() => void apply('texts')}
          >
            {work === 'apply' ? '反映しています' : '反映'}
          </button>
        ) : null
      }
      dialog={dialog}
    >
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? <LoadFailure failure={state.failure} onReload={reload} /> : null}
      {band ? (
        <FailureBand
          title={band.title}
          body={band.body}
          action={
            band.reload
              ? { label: '再読み込み', run: () => void reread(), disabled: busy }
              : undefined
          }
        />
      ) : null}
      {now ? (
        <fieldset class="admin__form" disabled={busy}>
          {unknown ? null : (
            <>
              <p class="admin__status">
                <span
                  class={`admin__badge admin__badge--${now.published && !now.accepting ? 'danger' : 'info'}`}
                >
                  {status.badge}
                </span>
                <span>{status.text}</span>
              </p>
              {now.published ? (
                <button
                  type="button"
                  class={`admin__button admin__button--wide ${now.accepting ? 'admin__button--outline-danger' : 'admin__button--primary'}`}
                  onClick={() =>
                    now.accepting ? setConfirm({ action: 'stop' }) : void askResume()
                  }
                >
                  {now.accepting ? '受付を停止' : '受付を再開'}
                </button>
              ) : null}
            </>
          )}
          <TextField
            label={`${CLOSED}（停止中のみ）`}
            field="closedMessage"
            multiline
            value={texts.closedMessage}
            placeholder={CLOSED_MESSAGE}
            onInput={(closedMessage) => setInput({ ...input, closedMessage })}
          />
          <TextField
            label={`${NOTICE}（固定表示）`}
            placeholder="例: 12月28日までの注文は年内に発送します"
            field="notice"
            multiline
            value={texts.notice}
            onInput={(notice) => setInput({ ...input, notice })}
          />
        </fieldset>
      ) : null}
    </Screen>
  );
}
