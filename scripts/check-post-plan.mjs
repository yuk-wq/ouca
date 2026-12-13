// check:post の補助の純粋関数（docs/to-be/spec/loader.md §7.2、§10.3 の V4、V7）。

const URL_PATTERN = /^https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]+)\/exec$/;
const CODES = ['BAD_REQUEST', 'UNKNOWN_OP', 'NOT_SET_UP', 'FAILED'];
// _コード が読めないとき、稼働中のバンドルを本文の検証より先に決めるので、3つとも同じ失敗になる（§7.2）
const CODE_UNREADABLE_DETAIL = 'failed: bundle CodeUnreadable';
const LABELS = ['getCatalog', 'notJson', 'unknownOp'];
const LOADER_ADDED_MAX_MS = 250;
const PADDED_KB = 3000;
const DEFAULT_COUNT = 10;

/** argv は [URL, 回数?]。URL は https://script.google.com/macros/s/<ID>/exec だけ。回数は1以上の整数で既定は10。違えば理由を含む例外。 */
export function parsePostArgs(argv) {
  const url = argv[0];
  if (typeof url !== 'string' || !URL_PATTERN.test(url)) {
    throw new Error('URL は https://script.google.com/macros/s/<ID>/exec の形で指定する');
  }
  let count = DEFAULT_COUNT;
  if (argv.length > 1) {
    if (!/^[1-9][0-9]*$/.test(argv[1])) throw new Error('回数は1以上の整数で指定する');
    count = Number(argv[1]);
  }
  return { url, count };
}

/** 送る本文の一覧 [{ label, body }]。getCatalog を count 回、JSON でない本文（notJson）を1回、一覧にない操作（unknownOp）を1回。 */
export function makePostBodies(count) {
  const bodies = [];
  for (let i = 0; i < count; i++) bodies.push({ label: 'getCatalog', body: '{"op":"getCatalog"}' });
  bodies.push({ label: 'notJson', body: 'this is not json' });
  bodies.push({ label: 'unknownOp', body: '{"op":"getHome"}' });
  return bodies;
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** §7.2 の応答の形の問題の一覧（空なら形は合う）。systemVersion が文字列か null かは、場面ごとの判定で見る。 */
function responseShapeProblems(label, r) {
  if (!isObject(r)) return [`${label}: 応答がオブジェクトでない`];
  const p = [];
  if (r.ok !== false) p.push(`${label}: ok が false でない`);
  if (!CODES.includes(r.code)) p.push(`${label}: code が4つのどれでもない`);
  if (typeof r.detail !== 'string') p.push(`${label}: detail が文字列でない`);
  return p;
}

/** scene は 'before-setup' か 'code-unreadable'。entries は [{ label, response }]（response は JSON として読んだ値）。{ pass, problems } を返す。 */
export function judgeScene(scene, entries) {
  const problems = [];
  if (scene !== 'before-setup' && scene !== 'code-unreadable') {
    throw new Error('scene は before-setup か code-unreadable');
  }
  for (const label of LABELS) {
    if (!entries.some((e) => e.label === label)) problems.push(`${label}: 応答がない`);
  }
  for (const { label, response } of entries) {
    problems.push(...responseShapeProblems(label, response));
    if (!isObject(response)) continue;
    if (scene === 'before-setup') {
      if (response.code !== 'NOT_SET_UP') problems.push(`${label}: code が NOT_SET_UP でない`);
    } else if (response.code !== 'FAILED') {
      problems.push(`${label}: code が FAILED でない`);
    } else if (response.detail !== CODE_UNREADABLE_DETAIL) {
      problems.push(`${label}: detail が ${CODE_UNREADABLE_DETAIL} でない`);
    }
    if (response.systemVersion !== null) {
      problems.push(`${label}: systemVersion が null でない`);
    }
  }
  return { pass: problems.length === 0, problems };
}

/** 時間（ms）の中央値と最大。空なら例外。 */
export function summarizeTimes(times) {
  if (!Array.isArray(times) || times.length === 0) throw new Error('時間の一覧が空');
  const s = [...times].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return { median: s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2, max: s[s.length - 1] };
}

/**
 * V4 の判定。ファイルの大きさの分 = max(0, pad3000MedianMs - min(base1MedianMs, base2MedianMs)) × loaderKb ÷ 3000。
 * addedMs = ファイルの大きさの分 + v3CacheMaxMs。250 以下は 'keep'、超えれば 'over'。数でない値は理由を含む例外。
 */
export function judgeLoaderSize(input) {
  for (const key of [
    'base1MedianMs',
    'base2MedianMs',
    'pad3000MedianMs',
    'loaderKb',
    'v3CacheMaxMs',
  ]) {
    if (typeof input?.[key] !== 'number' || !Number.isFinite(input[key]) || input[key] < 0) {
      throw new Error(`${key} は 0 以上の有限の数で指定する`);
    }
  }
  const base = Math.min(input.base1MedianMs, input.base2MedianMs);
  const fileSizeMs = (Math.max(0, input.pad3000MedianMs - base) * input.loaderKb) / PADDED_KB;
  const addedMs = fileSizeMs + input.v3CacheMaxMs;
  return { addedMs, verdict: addedMs <= LOADER_ADDED_MAX_MS ? 'keep' : 'over' };
}

const oneLine = (s) => s.replace(/\s+/g, ' ').trim();

/** 出力の1行。URL の ID とメールアドレスを出さない。応答は code、systemVersion、detail だけを出す。 */
export function formatLine(input) {
  const { url, scene, times, entries, result } = input;
  const id = URL_PATTERN.exec(url)?.[1];
  const s = summarizeTimes(times);
  const parts = entries.map(({ label, response }) => {
    const r = isObject(response) ? response : {};
    const show = (v) => (typeof v === 'string' ? JSON.stringify(v) : String(v));
    return `${label}=${show(r.code)}/v${show(r.systemVersion)}/${show(r.detail)}`;
  });
  let line = [
    url.replace(/\/s\/[^/]+\/exec$/, '/s/<ID>/exec'),
    `scene=${scene}`,
    `n=${times.length}`,
    `median=${s.median}ms`,
    `max=${s.max}ms`,
    ...parts,
    `pass=${result?.pass === true}`,
  ].join(' ');
  line = oneLine(line).replace(/[^\s"@]+@[^\s"@]+/g, '<EMAIL>');
  if (id) line = line.split(id).join('<ID>');
  return line;
}
