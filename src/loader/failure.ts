// 失敗の記録（docs/to-be/spec/loader.md §8.1）。止まった所を付け、detail を作り、console.error に1行を書くのはここだけ。
import { CodeUnreadableError, describeError } from './codec';

/** 止まった所を持つ例外。元の例外の文は持たない（メールアドレスが入り得る）。 */
export class StageError extends Error {
  readonly stage: string;
  readonly kind: string;
  /** 稼働中のバンドルが読めない失敗か（§5）。入口が専用の固定の文を出す */
  readonly codeUnreadable: boolean;
  constructor(stage: string, cause: unknown) {
    super(stage);
    this.stage = stage;
    this.kind = describeError(cause);
    this.codeUnreadable = cause instanceof CodeUnreadableError;
  }
}

export const isCodeUnreadable = (error: unknown): boolean =>
  error instanceof StageError && error.codeUnreadable;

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
