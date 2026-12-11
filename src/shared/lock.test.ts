// ロックの補助 withLock（docs/to-be/spec/loader.md §9）。D20。
import { describe, expect, it } from 'vitest';
import { withLock, type LockLike } from './lock';

function fakeLock(acquired: boolean) {
  const calls: string[] = [];
  const lock: LockLike = {
    tryLock(ms) {
      calls.push(`tryLock:${ms}`);
      return acquired;
    },
    releaseLock() {
      calls.push('releaseLock');
    },
  };
  return { lock, calls };
}

describe('D20 withLock', () => {
  it('D20 取れなければ BUSY を返し、fn を呼ばず、releaseLock も呼ばない', () => {
    const { lock, calls } = fakeLock(false);
    let called = 0;
    const result = withLock(lock, 3000, () => {
      called++;
      return 1;
    });
    expect(result).toEqual({ ok: false, code: 'BUSY' });
    expect(called).toBe(0);
    expect(calls).not.toContain('releaseLock');
  });

  it('D20 取れたら fn の値を { ok: true, value } で返し、releaseLock を1回呼ぶ', () => {
    const { lock, calls } = fakeLock(true);
    const result = withLock(lock, 3000, () => 'v');
    expect(result).toEqual({ ok: true, value: 'v' });
    expect(calls.filter((c) => c === 'releaseLock')).toHaveLength(1);
  });

  it('D20 fn が undefined を返しても ok: true', () => {
    const { lock } = fakeLock(true);
    expect(withLock(lock, 1, () => undefined)).toEqual({ ok: true, value: undefined });
  });

  it('D20 fn が例外でも releaseLock を呼び、例外はそのまま投げる', () => {
    const { lock, calls } = fakeLock(true);
    const error = new Error('boom');
    expect(() =>
      withLock(lock, 3000, () => {
        throw error;
      }),
    ).toThrow(error);
    expect(calls.filter((c) => c === 'releaseLock')).toHaveLength(1);
  });

  it('D20 fn は tryLock が成功した後に呼ばれ、releaseLock は fn の後', () => {
    const { lock, calls } = fakeLock(true);
    withLock(lock, 3000, () => calls.push('fn'));
    expect(calls).toEqual(['tryLock:3000', 'fn', 'releaseLock']);
  });

  it('D20 tryLock に timeoutMs が渡る', () => {
    const { lock, calls } = fakeLock(true);
    withLock(lock, 12345, () => 0);
    expect(calls[0]).toBe('tryLock:12345');
  });

  it('D20 tryLock が例外を出すと、fn を呼ばず、releaseLock も呼ばず、例外をそのまま投げる', () => {
    const error = new Error('service down');
    const calls: string[] = [];
    const lock: LockLike = {
      tryLock() {
        throw error;
      },
      releaseLock() {
        calls.push('releaseLock');
      },
    };
    expect(() =>
      withLock(lock, 3000, () => {
        calls.push('fn');
      }),
    ).toThrow(error);
    expect(calls).toEqual([]);
  });
});
