// ロックの補助。ロックのオブジェクトを引数で受け取り、GAS のグローバルを使わない（docs/to-be/spec/loader.md §9）。

/** LockService.getScriptLock() の返り値のうち、使うメソッド。 */
export type LockLike = {
  tryLock(timeoutInMillis: number): boolean;
  releaseLock(): void;
};

export type LockResult<T> = { ok: true; value: T } | { ok: false; code: 'BUSY' };

/** ロックが取れなければ BUSY。取れたら fn を呼び、例外でも releaseLock を呼ぶ。 */
export function withLock<T>(lock: LockLike, timeoutMs: number, fn: () => T): LockResult<T> {
  void lock;
  void timeoutMs;
  void fn;
  throw new Error('未実装');
}
