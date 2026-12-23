// web-check の判定と、送る注文の作り方（DESIGN.md §3 の C）。通信をしない純粋関数。
const judged = (problems, record) =>
  problems.length === 0
    ? { verdict: 'OK', actual: record }
    : { verdict: 'NG', actual: `違う: ${problems.join('、')}。${record}` };

const CALLS = 10;

const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

/** samples は { ok, ms, chars } の一覧 */
export function judgeC1(samples) {
  const ok = samples.filter((s) => s.ok);
  const problems = ok.length === CALLS ? [] : [`成功 ${ok.length}/${CALLS}`];
  const times = samples.map((s) => s.ms);
  return judged(
    problems,
    `成功 ${ok.length}/${samples.length}、中央値 ${median(times)}ms、最大 ${Math.max(...times)}ms、応答 ${ok.at(-1)?.chars ?? 0}字`,
  );
}

/** calls は { startedAt, endedAt, ok, version } の一覧。initial は押す前のメニューのバージョン */
export function judgeC2(initial, calls) {
  const news = calls.filter((c) => c.ok && c.version !== initial);
  const firstNewAt = Math.min(...news.map((c) => c.endedAt));
  const after = calls.filter((c) => c.startedAt > firstNewAt);
  const stale = after.filter((c) => c.ok && c.version === initial).length;
  const failed = calls.filter((c) => !c.ok).length;
  const problems = [
    ...(news.length === 0 ? ['新しいメニューが返らない'] : []),
    ...(news.length > 0 && after.length === 0 ? ['受け取った後の呼び出しがない'] : []),
    ...(stale > 0 ? ['古いメニューが返った'] : []),
    ...(failed > 0 ? ['失敗した呼び出しがある'] : []),
  ];
  return judged(
    problems,
    `呼び出し ${calls.length} 回（新しいメニューの後に始めた ${after.length} 回、古いメニュー ${stale} 回、失敗 ${failed} 回）`,
  );
}

const replyText = (r) => (r.ok ? r.orderNo : `失敗 ${r.code}`);

export function judgeC3(replies) {
  const ok = replies.filter((r) => r.ok);
  const problems = [
    ...(ok.length === 2 ? [] : [`成功 ${ok.length}/2`]),
    ...(ok.length === 2 && ok[0].orderNo === ok[1].orderNo ? ['受付番号が同じ'] : []),
  ];
  return judged(problems, `受付番号 ${replies.map(replyText).join(' と ')}`);
}

export function judgeC4(first, again) {
  const problems = first.ok && again.ok && first.orderNo === again.orderNo ? [] : ['番号が違う'];
  return judged(problems, `1回目 ${replyText(first)}、送り直し ${replyText(again)}`);
}

/** C3 の注文の名前。runId は回ごとに違う文字（D1 が最後の回を数える） */
export const c3Name = (runId, n) => `U-2 C3 ${runId}-${n}`;

/** 公開中のメニューの、売り切れでない最初の豆を、最小の量で1つ頼む注文 */
export function makeOrder({ catalog, systemVersion, name, requestId, deviceId }) {
  const product = catalog.products.find((p) => !p.soldOut);
  return {
    requestId,
    systemVersion,
    catalogVersion: catalog.version,
    name,
    delivery: catalog.deliveries[0]?.name ?? '',
    note: '',
    lines: [{ productId: product?.id ?? '', grams: catalog.settings.limits.minGrams }],
    favorites: [],
    deviceId,
  };
}
