// 注文の一覧の1件と、キャンセルの確認（docs/to-be/admin-requirements.md §5.6）。お客さんの入力は文字としてだけ出す。
import { useState } from 'preact/hooks';
import type { AdminOrder } from '../../../shared/admin-api';
import type { OrderStatus } from '../../../shared/types';
import { orderDateTime, yen } from '../domain/format';
import { canReload, canRetry, failureText } from '../domain/messages';
import type { CardSave } from './OrdersScreen';
import { Dialog, FailureBand } from './parts';

export type OrderChange = { status: OrderStatus } | { paymentConfirmed: boolean };

/** これを超える備考とお気に入りは閉じて出す。 */
const LONG_CHARS = 120;
const LONG_LINES = 5;

const FAILURE_TITLES: Record<OrderStatus, string> = {
  新規: '新規への変更失敗',
  完了: '完了への変更失敗',
  キャンセル: 'キャンセル失敗',
};

export function OrderCard(props: {
  order: AdminOrder;
  now: Date;
  save: CardSave | undefined;
  /** どれかの注文の保存中か。 */
  busy: boolean;
  onChange: (change: OrderChange) => void;
  onCancel: () => void;
  onReload: () => void;
}) {
  const { order, save, onChange } = props;
  const [open, setOpen] = useState(order.status === '新規');
  const saving = save?.kind === 'saving';
  return (
    <article class="admin__card" aria-label={`${order.name} ${order.orderNo}`}>
      <div class="admin__split">
        <div>
          <h2 class="admin__card-name">{order.name}</h2>
          <p class="admin__meta">
            {orderDateTime(order.receivedAt, props.now) ?? '受付日時を読めません'}　{order.delivery}
          </p>
        </div>
        <p class="admin__total">{yen(order.total)}</p>
      </div>
      <button type="button" class="admin__link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '内訳を閉じる' : '内訳を見る'}
      </button>
      {open ? <Details order={order} /> : null}
      {order.note === '' ? null : <LongText label="備考" text={order.note} />}
      {save?.kind === 'failed' ? (
        <FailureBand
          title={
            'status' in save.change ? FAILURE_TITLES[save.change.status] : '入金確認の保存失敗'
          }
          body={failureText(save.failure, '保存')}
          action={
            canRetry(save.failure)
              ? { label: '再保存', run: () => onChange(save.change) }
              : canReload(save.failure)
                ? { label: '再読み込み', run: props.onReload, disabled: props.busy }
                : undefined
          }
        />
      ) : null}
      <div class="admin__split">
        <span class="admin__meta">{order.orderNo}</span>
        {order.status === 'キャンセル' ? (
          order.paymentConfirmed ? (
            <span>入金確認済み</span>
          ) : null
        ) : (
          <label class="admin__check">
            入金を確認
            <input
              type="checkbox"
              checked={order.paymentConfirmed}
              disabled={saving}
              onChange={() => onChange({ paymentConfirmed: !order.paymentConfirmed })}
            />
          </label>
        )}
      </div>
      <div class="admin__split">
        {order.status === '新規' ? (
          <button type="button" class="admin__button" disabled={saving} onClick={props.onCancel}>
            注文をキャンセル
          </button>
        ) : (
          <button
            type="button"
            class="admin__button"
            disabled={saving}
            onClick={() => onChange({ status: '新規' })}
          >
            新規に戻す
          </button>
        )}
        {saving ? (
          <span role="status">保存中</span>
        ) : order.status === '新規' ? (
          <button
            type="button"
            class="admin__button admin__button--primary"
            onClick={() => onChange({ status: '完了' })}
          >
            発送・手渡しを完了
          </button>
        ) : (
          <span>{order.status}</span>
        )}
      </div>
    </article>
  );
}

/** 選んだ候補と、その明細の選択肢の料金の合計。どちらもなければ null。 */
function choicesText({ choices, choicesFee }: AdminOrder['lines'][number]): string | null {
  const names = Object.entries(choices).map(([name, value]) => `${name}: ${value}`);
  const fee = choicesFee > 0 ? `（+${yen(choicesFee)}）` : '';
  if (names.length > 0) return `${names.join('、')}${fee}`;
  return fee === '' ? null : `選択肢の料金${fee}`;
}

function Details({ order }: { order: AdminOrder }) {
  return (
    <div class="admin__details">
      <h3 class="admin__details-title">明細</h3>
      {order.lines.map((line, i) => {
        const choices = choicesText(line);
        return (
          <div key={i}>
            <div class="admin__split">
              <span>{line.productName}</span>
              <span class="admin__numbers">
                <span>{line.grams.toLocaleString('ja-JP')}g</span>
                <span>{yen(line.lineTotal)}</span>
              </span>
            </div>
            {choices ? <p class="admin__meta">{choices}</p> : null}
          </div>
        );
      })}
      <div class="admin__split">
        <span>送料</span>
        <span>{yen(order.shipping)}</span>
      </div>
      <div class="admin__split admin__sum">
        <span>合計</span>
        <span>{yen(order.total)}</span>
      </div>
      {order.favoriteNames.length > 0 ? (
        <LongText label="お気に入り" text={order.favoriteNames.join('、')} />
      ) : null}
    </div>
  );
}

function LongText({ label, text }: { label: string; text: string }) {
  const [full, setFull] = useState(
    text.length <= LONG_CHARS && text.split('\n').length <= LONG_LINES,
  );
  return (
    <div class="admin__note">
      <p class="admin__meta">{label}</p>
      <p class={full ? 'admin__text' : 'admin__text admin__text--short'}>{text}</p>
      {full ? null : (
        <button type="button" class="admin__link" onClick={() => setFull(true)}>
          {label}をすべて表示
        </button>
      )}
    </div>
  );
}

export function CancelDialog(props: {
  order: AdminOrder;
  onClose: () => void;
  onCancelOrder: () => void;
}) {
  const { order } = props;
  return (
    <Dialog title="注文をキャンセルしますか" onClose={props.onClose}>
      <p>{`${order.name}（${order.orderNo}）`}</p>
      <p>合計 {yen(order.total)}</p>
      <p>自動通知なし</p>
      {order.paymentConfirmed ? <p class="admin__danger">入金確認済み（要返金確認）</p> : null}
      <div class="admin__actions">
        <button type="button" class="admin__button" onClick={props.onClose}>
          閉じる
        </button>
        <button
          type="button"
          class="admin__button admin__button--danger"
          onClick={props.onCancelOrder}
        >
          注文をキャンセル
        </button>
      </div>
    </Dialog>
  );
}
