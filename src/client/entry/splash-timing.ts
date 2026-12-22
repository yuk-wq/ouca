// スプラッシュの表示時間と再訪判定（設計書 §4.1、docs/to-be/spec/client-entry.md §3）。

export const SPLASH_MIN_DURATION_MS = 800;
export const SPLASH_REVISIT_WINDOW_MS = 5 * 60 * 1000;
export const SPLASH_LOADING_DELAY_MS = 1500;
export const SPLASH_TIMEOUT_MS = 15000;

/** 最終表示時刻だけを記録する。メニューは一切保存しない。 */
export const SPLASH_LAST_SEEN_KEY = 'ouca:splashLastSeenAt';

export function isSplashRevisit(lastSeenAt: number | null, now: number): boolean {
  if (lastSeenAt === null || !Number.isFinite(lastSeenAt)) return false;
  const elapsed = now - lastSeenAt;
  return elapsed >= 0 && elapsed <= SPLASH_REVISIT_WINDOW_MS;
}

export function readSplashLastSeenAt(): number | null {
  try {
    const raw = window.localStorage.getItem(SPLASH_LAST_SEEN_KEY);
    if (raw === null || raw.trim() === '') return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeSplashLastSeenAt(timestamp: number): void {
  try {
    window.localStorage.setItem(SPLASH_LAST_SEEN_KEY, String(timestamp));
  } catch {
    // 端末の保存が使えない環境でも画面を動かす
  }
}
