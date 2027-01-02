// 編集の画面が共通に使う部品。
import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef } from 'preact/hooks';
import type { SaveBand } from '../domain/messages';
import { Dialog, FailureBand, Screen, TitleBar } from './parts';
import type { Editor } from './use-editor';

export const SAVE_DRAFT = '下書きを保存';

export function ConfirmDialog(props: {
  title: string;
  confirm: string;
  cancel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ComponentChildren;
}) {
  return (
    <Dialog
      title={props.title}
      onClose={() => {
        if (!props.busy) props.onCancel();
      }}
    >
      {props.children}
      <div class="admin__actions">
        <button type="button" class="admin__button" disabled={props.busy} onClick={props.onCancel}>
          {props.cancel ?? 'キャンセル'}
        </button>
        <button
          type="button"
          class={`admin__button ${props.danger ? 'admin__button--danger' : 'admin__button--primary'}`}
          disabled={props.busy}
          onClick={props.onConfirm}
        >
          {props.confirm}
        </button>
      </div>
    </Dialog>
  );
}

export const DiscardDialog = (props: { onStay: () => void; onLeave: () => void }) => (
  <ConfirmDialog
    title="未保存の変更あり"
    cancel="編集を続ける"
    confirm="破棄して戻る"
    danger
    onCancel={props.onStay}
    onConfirm={props.onLeave}
  >
    <p>戻ると破棄されます</p>
  </ConfirmDialog>
);

export const DeleteDialog = (props: {
  name: string;
  busy: boolean;
  onCancel: () => void;
  onDelete: () => void;
  children?: ComponentChildren;
}) => (
  <ConfirmDialog
    title={`${props.name}を削除しますか`}
    confirm={props.busy ? '削除中' : '削除'}
    danger
    busy={props.busy}
    onCancel={props.onCancel}
    onConfirm={props.onDelete}
  >
    {props.children}
    <p>復元不可</p>
  </ConfirmDialog>
);

/** 使っているので削除できないとき。 */
export const BlockedDialog = (props: {
  name: string;
  onClose: () => void;
  children: ComponentChildren;
}) => (
  <Dialog title={`${props.name}は削除不可`} onClose={props.onClose}>
    {props.children}
    <div class="admin__actions">
      <button type="button" class="admin__button" onClick={props.onClose}>
        閉じる
      </button>
    </div>
  </Dialog>
);

/** 失敗の帯。retry は「再保存」、reload は「再読み込み」。 */
export function SaveFailureBand(props: {
  band: SaveBand | null;
  onRetry: () => void;
  onReload: () => void;
}) {
  const { band } = props;
  if (!band) return null;
  return (
    <FailureBand
      title={band.title}
      body={band.body}
      action={
        band.action === 'retry'
          ? { label: '再保存', run: props.onRetry }
          : band.action === 'reload'
            ? { label: '再読み込み', run: props.onReload }
            : undefined
      }
    />
  );
}

/** 最初の入力欄へ移る。data-field は、誤りを出す欄の名前。 */
function focusField(root: HTMLElement, match: (field: HTMLElement) => boolean): void {
  const fields = [...root.querySelectorAll<HTMLElement>('[data-field]')];
  fields.find(match)?.querySelector<HTMLElement>('input, textarea, button')?.focus();
}

/** 編集の画面の枠。sheet は全画面のシート（×で閉じる）か。 */
export function EditorScreen<V extends object>(props: {
  title: string;
  editor: Editor<V>;
  sheet: boolean;
  onClose: () => void;
  onReload: () => void;
  saveLabel?: string;
  header?: ComponentChildren;
  /** 保存のほかのダイアログ。閉じる確認は、この枠が出す。 */
  dialog?: ComponentChildren;
  children: ComponentChildren;
}) {
  const { editor } = props;
  const root = useRef<HTMLFieldSetElement | null>(null);
  const count = Object.keys(editor.errors).length;
  useEffect(() => {
    window.scrollTo(0, 0);
    if (editor.focus !== null) {
      // 候補の一覧のように、欄の名前が並びの番号の画面では、最初の誤りの欄へ移る
      const named = (f: HTMLElement) => f.dataset.field === editor.focus;
      const hasNamed = [...root.current!.querySelectorAll<HTMLElement>('[data-field]')].some(named);
      focusField(root.current!, hasNamed ? named : (f) => f.dataset.invalid === 'true');
    }
  }, []);
  useEffect(() => {
    if (editor.rejected > 0) focusField(root.current!, (f) => f.dataset.invalid === 'true');
  }, [editor.rejected]);
  return (
    <Screen
      header={
        <TitleBar
          title={props.title}
          onBack={() => editor.leave(props.onClose)}
          close={props.sheet}
          disabled={editor.busy}
        >
          {props.header}
        </TitleBar>
      }
      footer={
        <button
          type="button"
          class="admin__button admin__button--primary admin__button--wide"
          disabled={editor.locked}
          onClick={editor.submit}
        >
          {editor.busy ? '保存中' : (props.saveLabel ?? SAVE_DRAFT)}
        </button>
      }
      dialog={
        editor.leaving ? (
          <DiscardDialog onStay={editor.stay} onLeave={editor.leaving} />
        ) : (
          props.dialog
        )
      }
    >
      <SaveFailureBand band={editor.band} onRetry={editor.submit} onReload={props.onReload} />
      {count > 0 ? (
        <p class="admin__summary" role="status">
          入力エラー {count}件
        </p>
      ) : null}
      <fieldset ref={root} class="admin__form" disabled={editor.busy}>
        {props.children}
      </fieldset>
    </Screen>
  );
}

const Label = (props: { id?: string; for?: string; text: string; required?: boolean }) => {
  const body = (
    <>
      {props.text}
      {props.required ? (
        <span class="admin__required" aria-hidden="true">
          *
        </span>
      ) : null}
    </>
  );
  return props.for ? (
    <label class="admin__label" for={props.for}>
      {body}
    </label>
  ) : (
    <span class="admin__label" id={props.id}>
      {body}
    </span>
  );
};

const ErrorText = (props: { id?: string; text: string | undefined }) =>
  props.text ? (
    <p id={props.id} class="admin__error">
      {props.text}
    </p>
  ) : null;

/** 文字と数の入力欄。labelHidden は、見出しや上の列の名前で何の欄か分かるとき。 */
export function TextField(props: {
  label: string;
  field: string;
  value: string;
  onInput: (value: string) => void;
  error?: string;
  required?: boolean;
  labelHidden?: boolean;
  multiline?: boolean;
  /** 数の入力欄の単位。 */
  unit?: string;
  hint?: string;
  placeholder?: string;
  onEnter?: () => void;
}) {
  const id = useId();
  const errorId = `${id}-error`;
  const common = {
    id,
    value: props.value,
    placeholder: props.placeholder,
    'aria-label': props.labelHidden ? props.label : undefined,
    'aria-required': props.required,
    'aria-invalid': props.error ? true : undefined,
    'aria-describedby': props.error ? errorId : undefined,
  };
  return (
    <div class="admin__input" data-field={props.field} data-invalid={Boolean(props.error)}>
      {props.labelHidden ? null : <Label for={id} text={props.label} required={props.required} />}
      {props.multiline ? (
        <textarea {...common} rows={4} onInput={(e) => props.onInput(e.currentTarget.value)} />
      ) : (
        <span class="admin__input-line">
          <input
            {...common}
            type="text"
            inputMode={props.unit ? 'numeric' : undefined}
            onInput={(e) => props.onInput(e.currentTarget.value)}
            onKeyDown={(e) => {
              // 日本語の変換を確定する Enter は除く（Safari は isComposing でなく keyCode 229 で分かる）
              if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) props.onEnter?.();
            }}
          />
          {props.unit ? <span class="admin__unit">{props.unit}</span> : null}
        </span>
      )}
      {props.hint ? <p class="admin__meta">{props.hint}</p> : null}
      <ErrorText id={errorId} text={props.error} />
    </div>
  );
}

/** 押しボタンの並び。段階評価の段の選択と、選択式のチップに使う。選んでいるものを押すと外す。 */
export function Choices(props: {
  label: string;
  field: string;
  options: readonly string[];
  selected: readonly string[];
  onToggle: (option: string) => void;
  look: 'segment' | 'chips';
  error?: string;
  /** 段の両端の名前。 */
  ends?: readonly [string, string];
  /** 選んでいる段の区分けの名前。 */
  note?: string;
  children?: ComponentChildren;
}) {
  const id = useId();
  return (
    <div
      class="admin__input"
      role="group"
      aria-labelledby={id}
      data-field={props.field}
      data-invalid={Boolean(props.error)}
    >
      <Label id={id} text={props.label} />
      {props.note ? <span class="admin__note-inline">{props.note}</span> : null}
      <div class={`admin__${props.look}`}>
        {props.options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={props.selected.includes(option)}
            onClick={() => props.onToggle(option)}
          >
            {option}
          </button>
        ))}
      </div>
      {props.ends ? (
        <p class="admin__split admin__meta">
          <span>{props.ends[0]}</span>
          <span>{props.ends[1]}</span>
        </p>
      ) : null}
      {props.children}
      <ErrorText text={props.error} />
    </div>
  );
}

export function RadioField<T extends string>(props: {
  label: string;
  field: string;
  options: readonly { value: T; text: string; note?: string }[];
  value: T | '';
  onSelect: (value: T) => void;
  error?: string;
  children?: ComponentChildren;
}) {
  const id = useId();
  return (
    <div
      class="admin__input"
      role="radiogroup"
      aria-labelledby={id}
      data-field={props.field}
      data-invalid={Boolean(props.error)}
    >
      <Label id={id} text={props.label} required />
      {props.options.map((o) => (
        <label key={o.value} class="admin__check admin__check--line">
          <input
            type="radio"
            name={id}
            checked={props.value === o.value}
            onChange={() => props.onSelect(o.value)}
          />
          <span>
            {o.text} {o.note ? <span class="admin__note-inline">{o.note}</span> : null}
          </span>
        </label>
      ))}
      <ErrorText text={props.error} />
      {props.children}
    </div>
  );
}

export function CheckField(props: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** 有無の項目と表示は、スイッチで出す。 */
  toggle?: boolean;
  disabled?: boolean;
  field?: string;
  error?: string;
  children?: ComponentChildren;
}) {
  return (
    <div class="admin__input" data-field={props.field} data-invalid={Boolean(props.error)}>
      <span class="admin__flags">
        <label class="admin__check">
          <input
            type="checkbox"
            role={props.toggle ? 'switch' : undefined}
            class={props.toggle ? 'admin__switch' : undefined}
            checked={props.checked}
            disabled={props.disabled}
            onChange={(e) => props.onChange(e.currentTarget.checked)}
          />
          {props.label}
        </label>
        {props.children}
      </span>
      <ErrorText text={props.error} />
    </div>
  );
}

/** 変えられない値。 */
export const FixedField = (props: { label: string; value: string }) => (
  <div class="admin__input">
    <Label text={props.label} />
    <p>{props.value}</p>
  </div>
);

/** 並びを1つ動かす2つのボタン。name は動かすものの名前。 */
export const MoveButtons = (props: {
  name: string;
  index: number;
  count: number;
  onMove: (delta: -1 | 1) => void;
}) => (
  <>
    <button
      type="button"
      class="admin__button admin__move admin__move--up"
      aria-label={`${props.name}を上へ`}
      disabled={props.index === 0}
      onClick={() => props.onMove(-1)}
    />
    <button
      type="button"
      class="admin__button admin__move admin__move--down"
      aria-label={`${props.name}を下へ`}
      disabled={props.index === props.count - 1}
      onClick={() => props.onMove(1)}
    />
  </>
);

export const AddLink = (props: { label: string; onClick: () => void }) => (
  <button type="button" class="admin__link admin__add" onClick={props.onClick}>
    {props.label}
  </button>
);

/** 編集の画面の下部の、赤い線で囲んだ削除のボタン。 */
export const DeleteButton = (props: { label: string; disabled: boolean; onClick: () => void }) => (
  <div class="admin__delete">
    <button
      type="button"
      class="admin__button admin__button--outline-danger"
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  </div>
);
