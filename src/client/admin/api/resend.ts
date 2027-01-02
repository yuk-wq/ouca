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

/** 結果が分からない保存は、次の保存の前に読み直して確かめる。間に入力の誤りや読み直しの失敗を挟んでも忘れない。 */
export function createResend<Value, Base, Now>(options: Options<Value, Base, Now>) {
  let { base } = options;
  /** 送ったが、保存されたか分からない内容。 */
  let unsettled: Value | null = null;
  return async (value: Value): Promise<Attempt<unknown>> => {
    if (unsettled !== null) {
      const now = await options.read();
      if (!now.ok) return now;
      const saved = options.savedAs(now.data, unsettled, base);
      if (saved !== null) {
        base = saved;
        if (JSON.stringify(unsettled) === JSON.stringify(value)) return { ok: true, data: null };
      } else if (!options.isUnchanged(now.data, base, unsettled)) {
        return { ok: false, failure: CONFLICT };
      }
      unsettled = null;
    }
    const result = await options.send(value, base);
    // ほかの拒否では、何も書かれていない
    if (!result.ok && ['NETWORK', 'FAILED'].includes(result.failure.code)) unsettled = value;
    return result;
  };
}
