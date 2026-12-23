// web-check の順番（DESIGN.md §3 の C）。通信、待ち、時計は引数で受け取る。出力に URL とメニューの中身を出さない。
import { c3Name, judgeC1, judgeC2, judgeC3, judgeC4, makeOrder } from './web-check-judge.mjs';

const C2_WORKERS = 3;
const C2_PRESS_LIMIT_MS = 180_000;
const C2_AFTER_NEW_MS = 15_000;
const C2_INTERVAL_MS = 500;

/**
 * send(body) は { response, chars, ms }（response は応答の JSON、読めなければ null）を返す。
 * 4つの判定がすべて OK なら true
 */
export async function runWebCheck({ send, sleep, now, log, runId, uuid }) {
  const getCatalog = async () => {
    const { response, chars, ms } = await send('{"op":"getCatalog"}');
    const ok = response?.ok === true && response.data !== null;
    return {
      ok,
      chars,
      ms,
      systemVersion: response?.systemVersion,
      catalog: ok ? response.data : null,
      version: ok ? response.data.version : '',
    };
  };
  const verdicts = [];
  const report = (no, judgement) => {
    verdicts.push(judgement.verdict);
    log(`${no} ${judgement.verdict} ${judgement.actual}`);
  };

  const samples = [];
  for (let i = 0; i < 10; i++) samples.push(await getCatalog());
  report('C1', judgeC1(samples));

  const initial = samples.findLast((s) => s.ok);
  if (!initial) {
    log('公開済みのメニューを取得できないので、C2 から後は行いません');
    return false;
  }
  log(`スプレッドシートで「U-2 確認 ▸ 3. 受付を再開して公開」を押してください`);
  const calls = [];
  let latest = initial;
  let deadline = now() + C2_PRESS_LIMIT_MS;
  let seenNew = false;
  const worker = async () => {
    while (now() < deadline) {
      const startedAt = now();
      const got = await getCatalog();
      calls.push({ startedAt, endedAt: now(), ok: got.ok, version: got.version });
      if (got.ok && got.version !== initial.version) {
        latest = got;
        if (!seenNew) {
          seenNew = true;
          deadline = now() + C2_AFTER_NEW_MS;
          log('新しいメニューが返りました。15秒ほど呼び続けます');
        }
      }
      await sleep(C2_INTERVAL_MS);
    }
  };
  await Promise.all(Array.from({ length: C2_WORKERS }, worker));
  report('C2', judgeC2(initial.version, calls));

  const place = async (order) => {
    const { response } = await send(JSON.stringify({ op: 'placeOrder', order }));
    if (response?.ok !== true) return { ok: false, code: response?.code ?? '応答なし' };
    return response.data.ok
      ? { ok: true, orderNo: response.data.orderNo }
      : { ok: false, code: response.data.code };
  };
  const deviceId = uuid();
  const orders = [1, 2].map((n) =>
    makeOrder({
      catalog: latest.catalog,
      systemVersion: latest.systemVersion,
      name: c3Name(runId, n),
      requestId: uuid(),
      deviceId,
    }),
  );
  const replies = await Promise.all(orders.map(place));
  report('C3', judgeC3(replies));
  report('C4', judgeC4(replies[0], await place(orders[0])));
  return verdicts.every((v) => v === 'OK');
}
