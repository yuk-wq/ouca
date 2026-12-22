// placeOrder 系のテスト（src/server/order/place-order.test.ts ほか）で共有するヘルパー。
import type { Gas } from '../fakes/gas';
import { NOW_JST_1121, SERVER_VERSION } from './order-book';
import { ctxOf } from './sheet-book';
import type { OrderResult } from '../../src/shared/types';
import { placeOrder } from '../../src/server/order/place-order';

export const run = (input: unknown, now: Date = NOW_JST_1121): OrderResult =>
  placeOrder(ctxOf(SERVER_VERSION), input, now);

/** 成功の結果であることを確かめて返す */
export function succeeded(result: OrderResult) {
  if (!result.ok) throw new Error(`成功のはずが ${result.code}: ${result.message}`);
  return result;
}

export const MESSAGES = {
  busy: 'ただいま注文が混み合っています。少し待ってから、もう一度注文してください。',
  changed: 'メニューが更新されました。内容を確認して、もう一度注文してください。',
  outdated: '画面が古くなっています。ページを開き直してから、もう一度注文してください。',
  closed: '現在、ご注文の受付を停止しています。再開まで、しばらくお待ちください。',
  read: '注文の内容を読み取れませんでした。ページを開き直して、もう一度注文してください。',
} as const;

/** ロックを取った後から外すまでの、シートの書き込みの呼び出し（イベントの文字） */
export const eventsBetween = (gas: Gas, from: number, to: number) => gas.events.slice(from, to);

/** 注文のためにロックを取ったときの位置と、外したときの位置 */
export function lockSpan(gas: Gas, nth = 0) {
  const lock = gas.events
    .map((e, i) => [e, i] as const)
    .filter(([e]) => e === 'lock:tryLock')
    .map(([, i]) => i);
  const release = gas.events
    .map((e, i) => [e, i] as const)
    .filter(([e]) => e === 'lock:releaseLock')
    .map(([, i]) => i);
  return {
    lock: lock[nth]!,
    release: release[nth]!,
    count: { lock: lock.length, release: release.length },
  };
}

export const cellsWithFormula = (gas: Gas, tab: string, columns: number): string[] => {
  const t = gas.tab(tab)!;
  const out: string[] = [];
  for (let r = 1; r <= t.lastRow(); r++) {
    for (let c = 1; c <= columns; c++) if (t.formula(r, c) !== '') out.push(`${tab}:${r},${c}`);
  }
  return out;
};
