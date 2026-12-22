// アプリの入口のページの固定文言（docs/to-be/spec/validation.md §7.1）。
// メニュー取得前・取得失敗時に出すため文言タブを使えない。変えるにはリリースが要る。
import type { AppApiRejectionCode } from '../../shared/app-api';

export const ENTRY_MESSAGES = {
  loading: 'メニューを読み込んでいます…',
  networkError: 'メニューを読み込めませんでした。通信状態をご確認のうえ、もう一度お試しください。',
  notSetUp: 'ただいま準備中です。しばらくしてから、もう一度お試しください。',
  rejected: 'メニューを読み込めませんでした。しばらくしてから、もう一度お試しください。',
  versionMissing: '画面を読み込めませんでした。しばらくしてから、もう一度お試しください。',
  retry: 'もう一度読み込む',
} as const;

export function messageForApiRejection(code: AppApiRejectionCode | null): string {
  if (code === 'NOT_SET_UP') return ENTRY_MESSAGES.notSetUp;
  return ENTRY_MESSAGES.rejected;
}
