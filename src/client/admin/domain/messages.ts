// 管理画面の文言（docs/to-be/spec/validation.md §5）。拒否の code から選ぶ文は、ここだけで決める。
import type { Failure } from '../api/attempt';

/** 所有アカウント認証が通らないとき。復旧用のページ（src/loader/texts.ts）と同じ文。 */
export const NOT_OWNER = {
  heading: 'このページを使えません。次のことを確認してください。',
  guides: [
    'このページは、お店のスプレッドシートを持っている Google アカウントでログインしたときだけ使えます',
    'Google アカウントを複数使っている場合は、お店のスプレッドシートを持っているアカウントだけでログインしたブラウザ（PC なら管理画面用の Chrome のプロフィール）で開いてください',
    'LINE の中で開いた場合は、Safari か Chrome で開き直してください',
  ],
} as const;

export const NOT_SET_UP =
  '初期設定が済んでいないため、使えません。お店のスプレッドシートを開いて、「OUCA ▸ 初期設定」を押してください。';

export const NETWORK = '通信エラー';
export const BUSY = 'ほかの操作の処理中です';
export const OUTDATED = 'この画面のシステムが古くなっています。画面を再読み込みしてください。';
const REFUSED = '操作を受け付けられませんでした。画面を再読み込みして、もう一度操作してください。';
const FAILED =
  '操作を完了できませんでした。画面を再読み込みして、もう一度操作してください。解決しないときは、開発者に連絡してください。';
export const UPDATED_ELSEWHERE = '他端末で更新済み';
export const DRAFT_CHANGED = '確認の後に変更があったため、内容を更新しました';

/** action は「保存」「公開」「削除」「集計」。読み込みの失敗では省く。 */
export function failureText(failure: Failure, action?: '保存' | '公開' | '削除' | '集計'): string {
  switch (failure.code) {
    case 'NETWORK':
      return NETWORK;
    case 'BUSY':
      return action ? `${BUSY}。少し待ってから、もう一度${action}してください` : BUSY;
    case 'OUTDATED':
      return OUTDATED;
    case 'CONFLICT':
      return UPDATED_ELSEWHERE;
    case 'INVALID':
      return failure.errors.map((e) => e.content).join('\n');
    case 'FAILED':
      return action === '公開'
        ? 'もう一度公開してください。続くときは、開発者に連絡してください'
        : FAILED;
    default:
      return REFUSED;
  }
}

/** 同じ操作を送り直して直せる失敗か。 */
export const canRetry = (failure: Failure): boolean =>
  failure.code === 'NETWORK' || failure.code === 'BUSY';

/** 読み直しのボタンを出すか。システムのバージョンの違いは、画面の中の読み直しでは直らない。 */
export const canReload = (failure: Failure): boolean => failure.code !== 'OUTDATED';

/** 編集の画面の失敗の帯。action は帯のボタン。null なら出さない。 */
export type SaveBand = { title: string; body: string; action: 'retry' | 'reload' | null };

/** appSettings は、注文・アプリの設定の画面か。FAILED のときに、読み直さずに送り直せる（admin-api.md §5.4）。 */
export function saveBand(failure: Failure, kind: '保存' | '削除', appSettings: boolean): SaveBand {
  if (failure.code === 'CONFLICT') {
    return { title: UPDATED_ELSEWHERE, body: '再読み込みで入力破棄', action: 'reload' };
  }
  const title = `${kind}失敗`;
  if (failure.code === 'FAILED' && appSettings && kind === '保存') {
    const body = 'もう一度保存してください。続くときは、開発者に連絡してください';
    return { title, body, action: 'retry' };
  }
  const body = failureText(failure, kind);
  // 削除は、確認のダイアログからやり直す
  if (canRetry(failure)) return { title, body, action: kind === '保存' ? 'retry' : null };
  if (failure.code === 'INVALID') {
    const gone = failure.errors.some((e) => e.places.length === 0);
    return { title, body, action: gone ? 'reload' : null };
  }
  return { title, body, action: canReload(failure) ? 'reload' : null };
}
