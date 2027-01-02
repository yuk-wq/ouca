// 編集の画面の入力、保存の前の検証、保存、失敗、閉じる確認の状態。
import { useRef, useState } from 'preact/hooks';
import type { ValidationError } from '../../../shared/types';
import type { Attempt, Failure } from '../api/attempt';
import { fieldErrors, type FieldErrors } from '../domain/form-errors';
import { failureText, saveBand, type SaveBand } from '../domain/messages';

export type EditorOptions<V> = {
  initial: V;
  validate: (value: V) => FieldErrors;
  /** サーバーの誤りを、欄の下に出せる欄の名前。 */
  known: readonly string[];
  save: (value: V) => Promise<Attempt<unknown>>;
  /** changed は、保存した内容があるか。 */
  onDone: (changed: boolean) => void;
  /** 保存の前に確認のダイアログを出すか。 */
  needsConfirm?: (value: V) => boolean;
  /** 変更内容の確認の誤りから開いたとき、移る欄の名前。 */
  focus?: string | null;
  appSettings?: boolean;
  /** 変更がなくても送るか。 */
  always?: boolean;
};

export type Editor<V> = {
  value: V;
  set: (patch: Partial<V>) => void;
  errors: FieldErrors;
  band: SaveBand | null;
  busy: boolean;
  /** 保存と削除を止めるか。 */
  locked: boolean;
  submit: () => void;
  confirming: boolean;
  closeConfirm: () => void;
  commit: () => Promise<void>;
  /** 保存していない入力があれば、閉じる確認を出してから run を行う。 */
  leave: (run: () => void) => void;
  leaving: (() => void) | null;
  stay: () => void;
  focus: string | null;
  /** 誤りを出した回数。増えるたびに、最初の誤りの欄へ移る。 */
  rejected: number;
  /** 削除を行う。使っているので削除できないときは、その誤りを返す。行の ID の重なりなど、ほかの失敗は帯に出す。 */
  remove: (run: () => Promise<Attempt<unknown>>) => Promise<ValidationError[] | null>;
};

export function useEditor<V extends object>(options: EditorOptions<V>): Editor<V> {
  const {
    initial,
    validate,
    save,
    onDone,
    focus = null,
    appSettings = false,
    always = false,
  } = options;
  const [value, setValue] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>(() =>
    focus === null ? {} : validate(initial),
  );
  const [failure, setFailure] = useState<{ failure: Failure; band: SaveBand | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const [rejected, setRejected] = useState(0);
  const start = useRef(JSON.stringify(initial));
  /** 一度でも送ったか。結果が分からない保存があり得るので、入力を元に戻しても送る。 */
  const sent = useRef(false);
  const dirty = JSON.stringify(value) !== start.current;

  function fail(next: Failure): void {
    const whole = saveBand(next, '保存', appSettings);
    if (next.code !== 'INVALID') {
      setFailure({ failure: next, band: whole });
      return;
    }
    const { fields, rest } = fieldErrors(next.errors, options.known);
    setErrors(fields);
    const band =
      rest.length > 0 ? { ...whole, body: failureText({ ...next, errors: rest }) } : null;
    setFailure({ failure: next, band });
    setRejected((n) => n + 1);
  }

  async function commit(): Promise<void> {
    setConfirming(false);
    setBusy(true);
    setFailure(null);
    const result = await save(value);
    setBusy(false);
    sent.current = true;
    if (result.ok) onDone(true);
    else fail(result.failure);
  }

  function submit(): void {
    const found = validate(value);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFailure(null);
      setRejected((n) => n + 1);
    } else if (!dirty && !sent.current && !always) onDone(false);
    else if (options.needsConfirm?.(value)) setConfirming(true);
    else void commit();
  }

  return {
    value,
    set: (patch) => setValue((v) => ({ ...v, ...patch })),
    errors,
    band: failure?.band ?? null,
    busy,
    locked: busy || failure?.failure.code === 'CONFLICT',
    submit,
    confirming,
    closeConfirm: () => setConfirming(false),
    commit,
    leave: (run) => {
      if (dirty) setLeaving(() => run);
      else run();
    },
    leaving,
    stay: () => setLeaving(null),
    focus,
    rejected,
    remove: async (run) => {
      setBusy(true);
      setFailure(null);
      const result = await run();
      setBusy(false);
      if (result.ok) {
        onDone(true);
        return null;
      }
      const { failure: refused } = result;
      const inUse =
        refused.code === 'INVALID' &&
        refused.errors.every((e) => e.places.length > 0 && e.column !== 'ID');
      if (inUse) return refused.errors;
      setFailure({ failure: refused, band: saveBand(refused, '削除', appSettings) });
      return null;
    },
  };
}
