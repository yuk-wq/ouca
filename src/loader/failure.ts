// 失敗の記録（docs/to-be/spec/loader.md §8.1）。止まった所を付け、detail を作り、console.error に1行を書くのはここだけ。
import { describeError } from './codec';

/** 止まった所を持つ例外。元の例外の文は持たない（メールアドレスが入り得る）。 */
export class StageError extends Error {
  readonly stage: string;
  readonly kind: string;
  constructor(stage: string, cause: unknown) {
    super(stage);
    this.stage = stage;
    this.kind = describeError(cause);
  }
}

/** fn の例外に止まった所を付けて投げ直す。すでに止まった所がある例外は、そのまま（内側の所を残す）。 */
export function stage<T>(name: string, fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    throw error instanceof StageError ? error : new StageError(name, error);
  }
}

/** `failed: <止まった所> <例外の種類>`。 */
export function failedDetail(error: unknown): string {
  return error instanceof StageError
    ? `failed: ${error.stage} ${error.kind}`
    : `failed: unknown ${describeError(error)}`;
}

/** 入口の失敗を console.error に1行（`<入口の名前>: <detail>`）書き、detail を返す。例外を投げない。 */
export function recordFailure(entry: string, error: unknown): string {
  const detail = failedDetail(error);
  try {
    console.error(`${entry}: ${detail}`);
  } catch {
    // 書けなくても続ける
  }
  return detail;
}

/** 拒否や止まったときのログ（onTimer_ の1〜3）。 */
export function logStop(entry: string, reason: string): void {
  try {
    console.error(`${entry}: ${reason}`);
  } catch {
    // 書けなくても続ける
  }
}
