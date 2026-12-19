// ロックの中でシートに書く手順（docs/to-be/spec/loader.md §9）。
import { withLock, type LockLike, type LockResult } from '../../shared/lock';

/** ロックを取って fn を呼ぶ。fn が例外でも、ロックを外す前に SpreadsheetApp.flush() を呼ぶ。 */
export function writeLocked<T>(lock: LockLike, timeoutMs: number, fn: () => T): LockResult<T> {
  return withLock(lock, timeoutMs, () => {
    try {
      return fn();
    } finally {
      SpreadsheetApp.flush();
    }
  });
}
