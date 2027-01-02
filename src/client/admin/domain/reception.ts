// 受付の停止・再開の結果の判定と、失敗の帯の文言（docs/to-be/spec/admin-api.md §5.4、validation.md §5）。純粋関数。
import type { Reception } from '../../../shared/types';
import type { Failure } from '../api/attempt';
import { BUSY, failureText, NETWORK, UPDATED_ELSEWHERE } from './messages';

export type ReceptionAction = 'stop' | 'resume' | 'texts';
/** オーナーが入力した文。入力していなければ null。 */
export type EditedTexts = { closedMessage: string | null; notice: string | null };

const same = (edited: string | null, now: string): boolean =>
  edited === null || edited.trim() === now.trim();

/** 読み直した受付の値から、失敗した操作を返す。変えようとしたとおりなら null。 */
export function failedAction(
  action: ReceptionAction,
  edited: EditedTexts,
  fresh: Reception,
): ReceptionAction | null {
  if (action !== 'texts' && fresh.accepting !== (action === 'resume')) return action;
  const applied =
    same(edited.closedMessage, fresh.closedMessage) && same(edited.notice, fresh.notice);
  return applied ? null : 'texts';
}

const LABELS: Record<ReceptionAction, { title: string; again: string }> = {
  stop: { title: '受付の停止失敗', again: '停止' },
  resume: { title: '受付の再開失敗', again: '再開' },
  texts: { title: '案内文の反映失敗', again: '反映' },
};

/** reload が true なら、ボタン「再読み込み」を出す。 */
export function receptionBand(
  action: ReceptionAction,
  failure: Failure,
): { title: string; body: string; reload: boolean } {
  const { title, again } = LABELS[action];
  switch (failure.code) {
    case 'NETWORK':
      return { title, body: NETWORK, reload: false };
    case 'BUSY':
      return { title, body: BUSY, reload: false };
    case 'CONFLICT':
      return { title, body: UPDATED_ELSEWHERE, reload: false };
    case 'FAILED':
      return {
        title,
        body: `もう一度${again}してください。続くときは、開発者に連絡してください`,
        reload: false,
      };
    case 'INVALID':
      return {
        title,
        body: failureText(failure),
        reload: failure.errors.some((e) => e.places.length === 0),
      };
    default:
      return { title, body: failureText(failure), reload: failure.code !== 'OUTDATED' };
  }
}
