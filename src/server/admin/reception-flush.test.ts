// #273
// 書き込みの失敗が flush で出たときに、受付の古いキャッシュを残さないこと。ダミーデータだけを使う。
// テストダブルの違い得る点: flush が例外になっても、それまでの書き込みは残る（本物で残るかは未確認）。
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Gas } from '../../../test/fakes/gas';
import {
  CLOSED,
  adminPublish,
  d1,
  editSetting,
  getMenu,
  menuPublish,
  receptionBook,
  resume,
  setD1,
  stop,
} from '../../../test/helpers/reception';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const RECEPTION_REMOVE = 'cache:remove:OUCA_M_RECEPTION';
const HEAD_REMOVE = 'cache:remove:OUCA_M_CATALOG_HEAD';

/** action の中の flush を例外にし、flush の後でロックを外す前に keys を消したことと、次の取得が D1 と同じことを確かめる */
function expectRemovedOnFlushError(gas: Gas, action: () => unknown, keys: readonly string[]): void {
  gas.resetRecords();
  gas.config.flushThrowsOnce = true;
  expect(action).toThrow('(flush)');
  const flushed = gas.events.indexOf('flush');
  const released = gas.events.lastIndexOf('lock:releaseLock');
  expect(flushed).toBeGreaterThanOrEqual(0);
  for (const key of keys) {
    const removed = gas.events.indexOf(key, flushed);
    expect(removed, key).toBeGreaterThan(flushed);
    expect(removed, key).toBeLessThan(released);
  }
  expect(getMenu().settings.accepting).toBe(JSON.parse(d1(gas)).accepting);
}

describe('flush が例外になったとき', () => {
  it('saveReception の停止は、受付のキャッシュを消してから例外を伝える', () => {
    const gas = receptionBook();
    getMenu();
    expectRemovedOnFlushError(gas, stop, [RECEPTION_REMOVE]);
    expect(getMenu().settings.accepting).toBe(false);
  });

  it('saveReception の再開は、受付のキャッシュを消してから例外を伝える', () => {
    const gas = receptionBook();
    stop();
    getMenu();
    expectRemovedOnFlushError(gas, resume, [RECEPTION_REMOVE]);
    expect(getMenu().settings.accepting).toBe(true);
  });

  it('管理画面の公開は、メニューの見出しと受付のキャッシュを消してから例外を伝える', () => {
    const gas = receptionBook();
    getMenu();
    // キャッシュには受付中の値が残り、D1 は停止の状態
    setD1(JSON.stringify(CLOSED));
    expectRemovedOnFlushError(gas, adminPublish, [HEAD_REMOVE, RECEPTION_REMOVE]);
    expect(getMenu().settings.accepting).toBe(false);
  });

  it('メニュー OUCA の公開は、メニューの見出しと受付のキャッシュを消してから例外を伝える', () => {
    const gas = receptionBook();
    getMenu();
    editSetting('accepting', false);
    expectRemovedOnFlushError(gas, menuPublish, [HEAD_REMOVE, RECEPTION_REMOVE]);
    expect(getMenu().settings.accepting).toBe(false);
  });
});
