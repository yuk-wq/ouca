// ロックの中でシートに書く手順（T4-8。#60。docs/to-be/spec/loader.md §9）。GAS のテストダブルで、呼び出しの順番を確かめる。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { installGas } from '../../../test/fakes/gas';
import { writeLocked } from './locked-write';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const run = (fn: () => unknown, acquired = true) => {
  const gas = installGas({ lockAcquired: acquired });
  gas.resetRecords();
  const lock = LockService.getScriptLock();
  return { gas, lock, result: () => writeLocked(lock, 3000, fn) };
};

describe('writeLocked', () => {
  it('正常の道: ロックを取る、書く、flush、ロックを外すの順', () => {
    const t = run(() => {
      t.gas.events.push('write');
      return 7;
    });
    expect(t.result()).toEqual({ ok: true, value: 7 });
    expect(t.gas.events).toEqual(['lock:tryLock', 'write', 'flush', 'lock:releaseLock']);
    expect(t.gas.lockCalls[0]).toBe('tryLock:3000');
  });

  it('例外の道: fn が例外を出しても、ロックを外す前に flush が呼ばれ、例外はそのまま伝わる', () => {
    const t = run(() => {
      t.gas.events.push('write');
      throw new Error('boom');
    });
    expect(() => t.result()).toThrow('boom');
    expect(t.gas.events).toEqual(['lock:tryLock', 'write', 'flush', 'lock:releaseLock']);
  });

  it('ロックが取れなければ BUSY。fn を呼ばず、flush もロックを外す呼び出しもしない', () => {
    const t = run(() => {
      t.gas.events.push('write');
    }, false);
    expect(t.result()).toEqual({ ok: false, code: 'BUSY' });
    expect(t.gas.events).toEqual(['lock:tryLock']);
  });
});
