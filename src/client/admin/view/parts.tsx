// 管理画面の画面が共通に使う部品。
import type { ComponentChildren } from 'preact';
import { useCallback, useEffect, useId, useRef, useState } from 'preact/hooks';
import type { Attempt, Failure } from '../api/attempt';
import { canReload, failureText } from '../domain/messages';

/** dialog を出している間は、後ろの画面を操作できないようにする。 */
export function Screen(props: {
  header: ComponentChildren;
  footer?: ComponentChildren;
  dialog?: ComponentChildren;
  children: ComponentChildren;
}) {
  return (
    <>
      <div class="admin__screen" inert={props.dialog ? true : undefined}>
        <header class="admin__header">{props.header}</header>
        <main class="admin__main">{props.children}</main>
        {props.footer ? <footer class="admin__footer">{props.footer}</footer> : null}
      </div>
      {props.dialog}
    </>
  );
}

export function TitleBar(props: {
  title: string;
  onBack?: () => void;
  /** 全画面のシートは、左上の × で閉じる。 */
  close?: boolean;
  disabled?: boolean;
  children?: ComponentChildren;
}) {
  return (
    <div class="admin__titlebar">
      {props.onBack ? (
        <button
          type="button"
          class={props.close ? 'admin__close' : 'admin__back'}
          aria-label={props.close ? '閉じる' : '戻る'}
          disabled={props.disabled}
          onClick={props.onBack}
        />
      ) : null}
      <h1 class="admin__title">{props.title}</h1>
      {props.children}
    </div>
  );
}

export function Section(props: {
  name: string;
  count?: number;
  unit?: string;
  children: ComponentChildren;
}) {
  return (
    <section class="admin__section" aria-label={props.name}>
      <h2 class="admin__section-title">
        {props.name}
        {props.count === undefined ? null : (
          <span class="admin__count">
            {props.count}
            {props.unit ?? '件'}
          </span>
        )}
      </h2>
      {props.children}
    </section>
  );
}

export function FailureBand(props: {
  title: string;
  body?: string;
  action?: { label: string; run: () => void; disabled?: boolean };
}) {
  return (
    <div class="admin__band" role="alert">
      <div>
        <p>{props.title}</p>
        {props.body ? <p>{props.body}</p> : null}
      </div>
      {props.action ? (
        <button
          type="button"
          class="admin__button"
          disabled={props.action.disabled}
          onClick={props.action.run}
        >
          {props.action.label}
        </button>
      ) : null}
    </div>
  );
}

export const Loading = () => (
  <p class="admin__empty" role="status">
    読み込み中
  </p>
);

export function LoadFailure(props: {
  failure: Failure;
  reloadLabel?: string;
  onReload: () => void;
}) {
  return (
    <FailureBand
      title="読込失敗"
      body={failureText(props.failure)}
      action={
        canReload(props.failure)
          ? { label: props.reloadLabel ?? '再読み込み', run: props.onReload }
          : undefined
      }
    />
  );
}

export function Notice(props: {
  title: string;
  body?: string;
  tone: 'warning' | 'info';
  action?: { label: string; run: () => void; disabled?: boolean };
}) {
  return (
    <div class={`admin__notice admin__notice--${props.tone}`} role="status">
      <div>
        <p class="admin__notice-title">{props.title}</p>
        {props.body ? <p>{props.body}</p> : null}
      </div>
      {props.action ? (
        <button
          type="button"
          class="admin__button"
          disabled={props.action.disabled}
          onClick={props.action.run}
        >
          {props.action.label}
        </button>
      ) : null}
    </div>
  );
}

export function Dialog(props: { title: string; onClose: () => void; children: ComponentChildren }) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div class="admin__backdrop">
      <div
        ref={ref}
        class="admin__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') props.onClose();
        }}
      >
        <h2 id={titleId} class="admin__dialog-title">
          {props.title}
        </h2>
        {props.children}
      </div>
    </div>
  );
}

export type LoadState<T> =
  { kind: 'loading' } | { kind: 'failed'; failure: Failure } | { kind: 'ready'; data: T };

/** 画面を開いたときと reload を呼んだときに読む。続けて読んだときは、最後の応答だけを使う。 */
export function useLoad<T>(read: () => Promise<Attempt<T>>) {
  const [state, setState] = useState<LoadState<T>>({ kind: 'loading' });
  const latest = useRef(0);
  const readRef = useRef(read);
  readRef.current = read;
  const reload = useCallback(async () => {
    const id = (latest.current += 1);
    setState({ kind: 'loading' });
    const result = await readRef.current();
    if (latest.current !== id) return;
    setState(
      result.ok
        ? { kind: 'ready', data: result.data }
        : { kind: 'failed', failure: result.failure },
    );
  }, []);
  useEffect(() => {
    void reload();
    return () => {
      latest.current += 1;
    };
  }, [reload]);
  return { state, setState, reload };
}
