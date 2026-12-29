// A9（注文の記録と、通知の失敗）。
import { inputText } from '../../../src/server/sheets/io';
import {
  ERROR_LOG_TAB,
  ORDERS_TAB,
  PUBLISHED_DATA_CELLS,
  PUBLISHED_DATA_TAB,
} from '../../../src/server/sheets/schema';
import type { OrderResult } from '../../../src/shared/types';
import {
  catalogReply,
  columnOf,
  columnValues,
  dataRows,
  flush,
  publish,
  restore,
  sendOrder,
  settingCell,
  sheetOf,
} from './gas';
import { handTotal, judgeA9, type A9Input } from './judge-order';
import type { Judgement } from './judgement';

/** 注文の結果のキャッシュの鍵（src/server/order/place-order.ts と同じ形） */
const resultKey = (requestId: string) => `OUCA_M_ORDER_${requestId}`;

function send(order: object): A9Input['reply'] {
  const reply = sendOrder<OrderResult>(order);
  flush();
  return reply.ok && reply.data ? reply.data : { ok: false, code: reply.code };
}

function orderRow(requestId: string) {
  const at = columnValues(ORDERS_TAB, 'requestId').indexOf(requestId);
  if (at < 0) return { name: { value: '', formula: '', display: '' }, orderNo: '', receivedAt: '' };
  const cell = (field: string) => sheetOf(ORDERS_TAB).getRange(at + 2, columnOf(ORDERS_TAB, field));
  return {
    name: {
      value: cell('name').getValue(),
      formula: cell('name').getFormula(),
      display: cell('name').getDisplayValues()[0]?.[0] ?? '',
    },
    orderNo: cell('orderNo').getValue(),
    receivedAt: cell('receivedAt').getValue(),
  };
}

/** `_記録` の最後の行 */
function lastLog(): A9Input['log'] {
  if (dataRows(ERROR_LOG_TAB) === 0) return null;
  const sheet = sheetOf(ERROR_LOG_TAB);
  const [at, , orderNo, content] = sheet.getRange(sheet.getLastRow(), 1, 1, 4).getValues()[0]!;
  return { at, orderNo, content };
}

export function stepA9(): Judgement {
  const mailCell = settingCell('通知先メール');
  const savedMail = mailCell.getValue();
  const serverCell = sheetOf(PUBLISHED_DATA_TAB).getRange(PUBLISHED_DATA_CELLS.serverSettings);
  let savedServer: unknown;
  try {
    mailCell.setValue(inputText(Session.getEffectiveUser().getEmail()));
    flush();
    publish();
    const { data: catalog, systemVersion } = catalogReply();
    if (!catalog) return { verdict: 'NG', actual: '公開済みのメニューがない' };
    const { minGrams, stepGrams } = catalog.settings.limits;
    const products = catalog.products.filter((p) => !p.soldOut).slice(0, 2);
    const lines = products.map((p, i) => ({
      productId: p.id,
      grams: minGrams + (i === 0 ? stepGrams : 0),
    }));
    const delivery = catalog.deliveries.find((d) => d.fee > 0) ?? catalog.deliveries[0]!;
    const expected = handTotal(
      lines.map((l, i) => ({ price100g: products[i]!.price100g, grams: l.grams })),
      delivery,
    );
    const order = {
      requestId: Utilities.getUuid(),
      systemVersion,
      catalogVersion: catalog.version,
      name: '=1+1',
      delivery: delivery.name,
      note: '',
      lines,
      favorites: [],
      deviceId: Utilities.getUuid(),
    };

    const reply = send(order);
    const row = orderRow(order.requestId);
    const cache = CacheService.getScriptCache()!;
    const hadCache = cache.get(resultKey(order.requestId)) !== null;
    cache.remove(resultKey(order.requestId));
    const rowsBefore = dataRows(ORDERS_TAB);
    const again = send(order);
    const rowsAfter = dataRows(ORDERS_TAB);

    savedServer = serverCell.getValue();
    const server = JSON.parse(String(savedServer)) as object;
    serverCell.setValue(JSON.stringify({ ...server, notifyEmail: 'a@' }));
    flush();
    const second = send({ ...order, requestId: Utilities.getUuid(), name: 'U-2 確認' });

    return judgeA9({
      expected,
      reply,
      name: row.name,
      orderNoCell: row.orderNo,
      receivedAtCell: row.receivedAt,
      resend: { orderNo: again.orderNo, rowsBefore, rowsAfter, hadCache },
      secondOrderNo: second.orderNo,
      log: lastLog(),
    });
  } finally {
    if (savedServer !== undefined) restore(serverCell, savedServer);
    restore(mailCell, savedMail);
    flush();
  }
}
