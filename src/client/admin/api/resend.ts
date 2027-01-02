// 注文・アプリの設定の保存。応答が届かなかった後は、今の値を読み直してから送り直すかを決める（docs/to-be/spec/admin-api.md §5.4）。
import type { Attempt, Failure } from './attempt';

type Options<Value, Base, Now> = {
  /** 読んだときの行と更新番号。 */
  base: Base;
  send: (value: Value, base: Base) => Promise<Attempt<unknown>>;
  read: () => Promise<Attempt<Now>>;
  /** 送った内容が保存されていれば、今の行と更新番号。違えば null。 */
  savedAs: (now: Now, sent: Value, base: Base) => Base | null;
  /** 読んだときから変わっていないか。 */
  isUnchanged: (now: Now, base: Base, sent: Value) => boolean;
};

const CONFLICT: Failure = { ok: false, code: 'CONFLICT', detail: 'reread', currentRevisions: {} };

/** previous は前の保存の失敗。通信の失敗と FAILED のほかは、何も書かれていないので、そのまま送る。 */
export function createResend<Value, Base, Now>(options: Options<Value, Base, Now>) {
  let { base } = options;
  let sent: Value | null = null;
  return async (value: Value, previous: Failure | null): Promise<Attempt<unknown>> => {
    const before = sent;
    sent = value;
    if (before !== null && (previous?.code === 'NETWORK' || previous?.code === 'FAILED')) {
      const now = await options.read();
      if (!now.ok) {
        sent = before;
        return now;
      }
      const saved = options.savedAs(now.data, before, base);
      if (saved !== null) {
        base = saved;
        if (JSON.stringify(before) === JSON.stringify(value)) return { ok: true, data: null };
      } else if (!options.isUnchanged(now.data, base, before)) {
        return { ok: false, failure: CONFLICT };
      }
    }
    return options.send(value, base);
  };
}
