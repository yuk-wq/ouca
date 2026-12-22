// #33 スプラッシュの表示時間と再訪判定のテスト。
// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SPLASH_LAST_SEEN_KEY,
  SPLASH_LOADING_DELAY_MS,
  SPLASH_MIN_DURATION_MS,
  SPLASH_REVISIT_WINDOW_MS,
  SPLASH_TIMEOUT_MS,
  isSplashRevisit,
  readSplashLastSeenAt,
  writeSplashLastSeenAt,
} from './splash-timing';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('スプラッシュの時間と再訪判定', () => {
  it('確定した時間設定を持つ（設計書 §4.1）', () => {
    expect(SPLASH_MIN_DURATION_MS).toBe(800);
    expect(SPLASH_REVISIT_WINDOW_MS).toBe(5 * 60 * 1000);
    expect(SPLASH_LOADING_DELAY_MS).toBe(1500);
    expect(SPLASH_TIMEOUT_MS).toBe(15000);
    expect(SPLASH_TIMEOUT_MS).toBeGreaterThan(3700);
  });

  it('5分ちょうどは再訪扱い、5分1ミリ秒超過と不正値は初回扱い', () => {
    const now = 1_000_000;
    expect(isSplashRevisit(now - SPLASH_REVISIT_WINDOW_MS, now)).toBe(true);
    expect(isSplashRevisit(now - SPLASH_REVISIT_WINDOW_MS - 1, now)).toBe(false);
    expect(isSplashRevisit(now + 1000, now)).toBe(false);
    expect(isSplashRevisit(null, now)).toBe(false);
    expect(isSplashRevisit(Number.NaN, now)).toBe(false);
  });

  it('localStorage に時刻を保存・読み込みでき、壊れた文字列は null を返す', () => {
    writeSplashLastSeenAt(123456);
    expect(window.localStorage.getItem(SPLASH_LAST_SEEN_KEY)).toBe('123456');
    expect(readSplashLastSeenAt()).toBe(123456);

    window.localStorage.setItem(SPLASH_LAST_SEEN_KEY, 'not-a-number');
    expect(readSplashLastSeenAt()).toBeNull();
  });

  it('localStorage のプロパティ取得や読み書きが例外になっても落ちない', () => {
    const orig = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    try {
      expect(readSplashLastSeenAt()).toBeNull();
      expect(() => writeSplashLastSeenAt(999)).not.toThrow();
    } finally {
      if (orig) Object.defineProperty(window, 'localStorage', orig);
    }
  });
});
