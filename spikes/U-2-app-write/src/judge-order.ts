// A9、D1 の判定と、注文の金額の手計算（DESIGN.md §3）。GAS を呼ばない純粋関数。
// 手計算は、src/shared/pricing.ts を使わずに、ここで行う。
import { failures, judged, type Judgement } from './judgement';

export function handTotal(
  lines: readonly { price100g: number; grams: number }[],
  delivery: { fee: number; freeShippingFrom: number | null },
): { subtotal: number; shipping: number; total: number } {
  const subtotal = lines.reduce((sum, l) => sum + Math.round((l.price100g * l.grams) / 100), 0);
  const free = delivery.freeShippingFrom !== null && subtotal >= delivery.freeShippingFrom;
  const shipping = free ? 0 : delivery.fee;
  return { subtotal, shipping, total: subtotal + shipping };
}

/** 日本時間の ISO の文字のままか（日付の値に変わると、文字でなくなる） */
const isWrittenTime = (v: unknown): boolean =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+09:00$/.test(v);

export type A9Input = {
  expected: { subtotal: number; shipping: number; total: number };
  reply: {
    ok: boolean;
    code?: string;
    orderNo?: string;
    subtotal?: number;
    shipping?: number;
    total?: number;
  };
  name: { value: unknown; formula: string; display: string };
  orderNoCell: unknown;
  receivedAtCell: unknown;
  resend: { orderNo?: string; rowsBefore: number; rowsAfter: number; hadCache: boolean };
  secondOrderNo?: string;
  log: { at: unknown; orderNo: unknown; content: unknown } | null;
};

export function judgeA9(i: A9Input): Judgement {
  const { expected, reply, resend, log } = i;
  return judged(
    failures([
      [`注文が失敗 ${reply.code ?? ''}`, reply.ok],
      [
        '金額が手計算と違う',
        reply.subtotal === expected.subtotal &&
          reply.shipping === expected.shipping &&
          reply.total === expected.total,
      ],
      ['名前が文字の =1+1 でない', i.name.value === '=1+1' && i.name.formula === ''],
      ["名前の表示が =1+1 でない（' が付くなど）", i.name.display === '=1+1'],
      [
        '受付番号が書いた文字でない',
        typeof i.orderNoCell === 'string' && i.orderNoCell === reply.orderNo,
      ],
      ['受付日時が書いた文字でない', isWrittenTime(i.receivedAtCell)],
      ['送り直しで受付番号が違う', resend.orderNo === reply.orderNo],
      ['送り直しで行が増える', resend.rowsAfter === resend.rowsBefore],
      ['_記録 の行がない', log !== null],
      ['理由が「宛先の形式が正しくない」でない', log?.content === '宛先の形式が正しくない'],
      ['_記録 の受付番号が違う', log?.orderNo === i.secondOrderNo],
      ['_記録 の日時が書いた文字でない', isWrittenTime(log?.at)],
    ]),
    `合計 ${reply.total}（手計算 ${expected.total}）、名前の表示 ${i.name.display}、受付番号 ${reply.orderNo}、送り直しの前のキャッシュ ${resend.hadCache ? 'あり' : 'なし'}、理由 ${String(log?.content ?? 'なし')}`,
  );
}

/** web-check の C3 の注文の名前（web-check-judge.mjs の c3Name と同じ形） */
const C3_NAME = /^U-2 C3 ([0-9a-z]+)-[12]$/;

export function judgeD1(input: {
  orders: { orderNo: string; requestId: string; name: string }[];
  lineOrderNos: string[];
}): Judgement {
  const { orders, lineOrderNos } = input;
  const unique = (list: string[]) => list.every(Boolean) && new Set(list).size === list.length;
  const orderNos = new Set(orders.map((o) => o.orderNo));
  const runs = orders.flatMap((o) => C3_NAME.exec(o.name)?.[1] ?? []);
  // web-check を何回か動かしたときは、最後の回の行を数える
  const c3 = runs.filter((r) => r === runs.at(-1)).length;
  return judged(
    failures([
      ['受付番号が重なるか空', unique(orders.map((o) => o.orderNo))],
      ['リクエストID が重なるか空', unique(orders.map((o) => o.requestId))],
      ['DB にない受付番号の明細がある', lineOrderNos.every((n) => orderNos.has(n))],
      [`C3 の行が ${c3} つ`, c3 === 2],
    ]),
    `注文 ${orders.length} 件、明細 ${lineOrderNos.length} 行、C3 の行 ${c3}`,
  );
}
