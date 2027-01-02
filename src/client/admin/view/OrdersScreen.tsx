// 注文の一覧（docs/to-be/admin-requirements.md §5.6）。
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AdminOrder, ModuleOpMap } from '../../../shared/admin-api';
import type { OrderStatus } from '../../../shared/types';
import { attempt, type Failure } from '../api/attempt';
import { jstToday, periodLabel, recentPeriod } from '../domain/format';
import type { ScreenProps } from './AdminRoot';
import { CancelDialog, OrderCard, type OrderChange } from './OrderCard';
import { Dialog, Loading, LoadFailure, Screen, Section, TitleBar, useLoad } from './parts';

type Filter = OrderStatus | 'すべて';
type Period = { from: string | null; to: string | null };
type ListData = ModuleOpMap['listOrders']['data'];
export type CardSave =
  { kind: 'saving' } | { kind: 'failed'; change: OrderChange; failure: Failure };

const FILTERS: readonly Filter[] = ['新規', '完了', 'キャンセル', 'すべて'];
const MAX_ORDERS = 100;
const RECENT: Period = { from: null, to: null };

export function OrdersScreen({ api, nav, now }: ScreenProps) {
  const [filter, setFilter] = useState<Filter>('新規');
  const [period, setPeriod] = useState<Period>(RECENT);
  const [newCount, setNewCount] = useState(0);
  const [saves, setSaves] = useState<Record<string, CardSave>>({});
  const [canceling, setCanceling] = useState<AdminOrder | null>(null);
  const [editingPeriod, setEditingPeriod] = useState(false);

  const { state, setState, reload } = useLoad(async () => {
    const result = await attempt(
      api.call('listOrders', {
        // 「新規」は対応漏れを防ぐため、期間で区切らない
        ...(filter === '新規' ? { from: null, to: jstToday(now()) } : period),
        status: filter === 'すべて' ? null : filter,
      }),
    );
    if (result.ok && filter === '新規') setNewCount(result.data.matchedCount);
    return result;
  });
  const first = useRef(true);
  useEffect(() => {
    // 開いたときの読み込みは useLoad が行う
    if (first.current) first.current = false;
    else void refresh();
  }, [filter, period]);

  function refresh(): Promise<void> {
    setSaves({});
    return reload();
  }

  async function change(order: AdminOrder, next: OrderChange): Promise<void> {
    const { orderNo } = order;
    setSaves((s) => ({ ...s, [orderNo]: { kind: 'saving' } }));
    const result = await attempt<unknown>(
      'status' in next
        ? api.call('setOrderStatus', { orderNo, ...next })
        : api.call('setOrderPayment', { orderNo, ...next }),
    );
    if (!result.ok) {
      const { failure } = result;
      setSaves((s) => ({ ...s, [orderNo]: { kind: 'failed', change: next, failure } }));
      return;
    }
    setSaves(({ [orderNo]: _done, ...rest }) => rest);
    if ('status' in next) {
      setNewCount((n) => n + Number(next.status === '新規') - Number(order.status === '新規'));
    }
    setState((s) =>
      s.kind === 'ready' ? { kind: 'ready', data: applyChange(s.data, orderNo, next) } : s,
    );
  }

  const data = state.kind === 'ready' ? state.data : null;
  // 保存中は、画面を離れる操作と読み直しを止める。失敗を見落とすことと、件数と状態の食い違いを防ぐ
  const saving = Object.values(saves).some((s) => s.kind === 'saving');
  const isNewList = filter === '新規';
  const isRecent = period.from === null && period.to === null;
  const periodButton = (
    <button
      type="button"
      class="admin__button"
      disabled={saving}
      onClick={() => setEditingPeriod(true)}
    >
      期間を変更
    </button>
  );
  const renderCards = (orders: AdminOrder[]) =>
    orders.map((order) => (
      <OrderCard
        key={order.orderNo}
        order={order}
        now={now()}
        save={saves[order.orderNo]}
        busy={saving}
        onChange={(next) => void change(order, next)}
        onCancel={() => setCanceling(order)}
        onReload={() => void refresh()}
      />
    ));

  return (
    <Screen
      header={
        <>
          <TitleBar title="注文を見る" onBack={nav.back} disabled={saving} />
          <div class="admin__tabs" role="group" aria-label="絞り込み">
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                class="admin__tab"
                aria-pressed={f === filter}
                disabled={saving}
                onClick={() => setFilter(f)}
              >
                {f}
                {f === '新規' && newCount > 0 ? <span class="admin__pill">{newCount}</span> : null}
              </button>
            ))}
          </div>
        </>
      }
      dialog={
        canceling ? (
          <CancelDialog
            order={canceling}
            onClose={() => setCanceling(null)}
            onCancelOrder={() => {
              setCanceling(null);
              void change(canceling, { status: 'キャンセル' });
            }}
          />
        ) : editingPeriod ? (
          <PeriodDialog
            initial={isRecent ? recentPeriod(now()) : period}
            onClose={() => setEditingPeriod(false)}
            onApply={(next) => {
              setEditingPeriod(false);
              setPeriod(next);
            }}
          />
        ) : null
      }
    >
      {state.kind === 'loading' ? <Loading /> : null}
      {state.kind === 'failed' ? (
        <LoadFailure failure={state.failure} onReload={() => void refresh()} />
      ) : null}
      {data && !isNewList ? (
        <div class="admin__period">
          <span>
            {periodLabel(period.from, period.to, now())}　{data.matchedCount}件
          </span>
          {periodButton}
        </div>
      ) : null}
      {data && data.orders.length === 0 ? (
        <div class="admin__empty">
          <p>{isNewList ? '新規注文なし' : '該当する注文なし'}</p>
          {isNewList ? (
            <button type="button" class="admin__button" onClick={() => setFilter('すべて')}>
              すべての注文を表示
            </button>
          ) : isRecent ? (
            periodButton
          ) : (
            <button type="button" class="admin__button" onClick={() => setPeriod(RECENT)}>
              直近8週間に戻す
            </button>
          )}
        </div>
      ) : null}
      {data && data.orders.length > 0
        ? paymentSections(data).map(({ name, count, orders }) =>
            name === null ? (
              renderCards(orders)
            ) : (
              <Section key={name} name={name} count={count}>
                {renderCards(orders)}
              </Section>
            ),
          )
        : null}
      {data && data.matchedCount > MAX_ORDERS ? (
        <div class="admin__period">
          <span>
            {isNewList || filter === '完了' ? '100件表示' : '新しい 100件'} / 全 {data.matchedCount}
            件
          </span>
          {isNewList ? null : periodButton}
        </div>
      ) : null}
    </Screen>
  );
}

/** 「完了」は入金の確認で2つの区分に分ける。件数は、100件に入らない注文も数える。 */
function paymentSections(
  data: ListData,
): { name: string | null; count?: number; orders: AdminOrder[] }[] {
  const unpaid = data.unconfirmedPaymentCount;
  if (unpaid === null) return [{ name: null, orders: data.orders }];
  return [
    {
      name: '入金未確認',
      count: unpaid,
      orders: data.orders.filter((o) => !o.paymentConfirmed),
    },
    {
      name: '入金確認済み',
      count: data.matchedCount - unpaid,
      orders: data.orders.filter((o) => o.paymentConfirmed),
    },
  ].filter((s) => s.count > 0);
}

/** 状態を変えた注文は、読み直すまで一覧に残す（すぐに戻せるようにするため）。 */
function applyChange(data: ListData, orderNo: string, next: OrderChange): ListData {
  const unpaid = data.unconfirmedPaymentCount;
  return {
    ...data,
    orders: data.orders.map((o) => (o.orderNo === orderNo ? { ...o, ...next } : o)),
    unconfirmedPaymentCount:
      unpaid !== null && 'paymentConfirmed' in next
        ? unpaid + (next.paymentConfirmed ? -1 : 1)
        : unpaid,
  };
}

function PeriodDialog(props: {
  initial: Period;
  onClose: () => void;
  onApply: (period: Period) => void;
}) {
  const [from, setFrom] = useState(props.initial.from ?? '');
  const [to, setTo] = useState(props.initial.to ?? '');
  const reversed = from !== '' && to !== '' && to < from;
  return (
    <Dialog title="期間を変更" onClose={props.onClose}>
      <label class="admin__field">
        開始日
        <input type="date" value={from} onInput={(e) => setFrom(e.currentTarget.value)} />
      </label>
      <label class="admin__field">
        終了日
        <input
          type="date"
          value={to}
          aria-invalid={reversed}
          onInput={(e) => setTo(e.currentTarget.value)}
        />
      </label>
      {reversed ? (
        <p class="admin__danger" role="alert">
          開始日以降の日付
        </p>
      ) : null}
      <button type="button" class="admin__link" onClick={() => props.onApply(RECENT)}>
        直近8週間に戻す
      </button>
      <div class="admin__actions">
        <button type="button" class="admin__button" onClick={props.onClose}>
          閉じる
        </button>
        <button
          type="button"
          class="admin__button admin__button--primary"
          disabled={reversed}
          onClick={() => props.onApply({ from: from || null, to: to || null })}
        >
          この期間で表示
        </button>
      </div>
    </Dialog>
  );
}
