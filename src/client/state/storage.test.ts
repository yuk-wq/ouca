// #33 端末の保存（createBrowserClientStorage / createMemoryClientStorage）の単体テスト。
// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { createBrowserClientStorage, createMemoryClientStorage } from './storage';

afterEach(() => {
  window.localStorage.clear();
});

describe('createBrowserClientStorage', () => {
  it('お気に入り・前回の名前・端末ID を読み書きできる', () => {
    const storage = createBrowserClientStorage();
    expect(storage.getFavorites()).toEqual([]);
    expect(storage.getLastName()).toBe('');
    expect(storage.getDeviceId()).toBe('');

    storage.setFavorites(['id-1', 'id-2']);
    storage.setLastName('山田');
    storage.setDeviceId('dev-123');

    expect(storage.getFavorites()).toEqual(['id-1', 'id-2']);
    expect(storage.getLastName()).toBe('山田');
    expect(storage.getDeviceId()).toBe('dev-123');
  });

  it('ouca:favorites が壊れた JSON や不正な配列なら空配列を返す', () => {
    const storage = createBrowserClientStorage();
    window.localStorage.setItem('ouca:favorites', '{broken');
    expect(storage.getFavorites()).toEqual([]);

    window.localStorage.setItem('ouca:favorites', JSON.stringify([1, 2, 3]));
    expect(storage.getFavorites()).toEqual([]);

    window.localStorage.setItem('ouca:favorites', JSON.stringify('not-array'));
    expect(storage.getFavorites()).toEqual([]);
  });

  it('localStorage の取得や読み書きが例外になっても落ちずに既定値を返す', () => {
    const orig = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    try {
      const storage = createBrowserClientStorage();
      expect(storage.getFavorites()).toEqual([]);
      expect(storage.getLastName()).toBe('');
      expect(storage.getDeviceId()).toBe('');
      expect(() => storage.setFavorites(['id-1'])).not.toThrow();
      expect(() => storage.setLastName('山田')).not.toThrow();
      expect(() => storage.setDeviceId('dev-123')).not.toThrow();
    } finally {
      if (orig) Object.defineProperty(window, 'localStorage', orig);
    }
  });
});

describe('createMemoryClientStorage', () => {
  it('ブラウザの localStorage を使わずに値を保持できる', () => {
    const storage = createMemoryClientStorage();
    storage.setFavorites(['a']);
    storage.setLastName('佐藤');
    storage.setDeviceId('mem-1');
    expect(storage.getFavorites()).toEqual(['a']);
    expect(storage.getLastName()).toBe('佐藤');
    expect(storage.getDeviceId()).toBe('mem-1');
    expect(window.localStorage.length).toBe(0);
  });
});
