// check:post の補助の純粋関数（docs/to-be/spec/loader.md §7.2、§10.3 の V4、V7）。

const URL_PATTERN = /^https:\/\/script\.google\.com\/macros\/s\/([A-Za-z0-9_-]+)\/exec$/;
const CODES = ['BAD_REQUEST', 'UNKNOWN_OP', 'NOT_SET_UP', 'FAILED'];
const INITIAL_CODE_EXPECTED = {
  getCatalog: 'FAILED',
  notJson: 'BAD_REQUEST',
  unknownOp: 'UNKNOWN_OP',
};
const LABELS = ['getCatalog', 'notJson', 'unknownOp'];
const LOADER_ADDED_MAX_MS = 250;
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

/** §7.2 の応答の形の問題の一覧（空なら形は合う）。 */
function responseShapeProblems(label, r) {
  if (!isObject(r)) return [`${label}: 応答がオブジェクトでない`];
  const p = [];
  if (r.ok !== false) p.push(`${label}: ok が false でない`);
  if (!CODES.includes(r.code)) p.push(`${label}: code が4つのどれでもない`);
  if (typeof r.detail !== 'string') p.push(`${label}: detail が文字列でない`);
  if (r.code === 'NOT_SET_UP') {
    if (r.systemVersion !== null)
      p.push(`${label}: NOT_SET_UP なのに systemVersion が null でない`);
  } else if (typeof r.systemVersion !== 'string' || r.systemVersion === '') {
    p.push(`${label}: systemVersion が空でない文字列でない`);
  }
  return p;
}

/** scene は 'before-setup' か 'initial-code'。entries は [{ label, response }]（response は JSON として読んだ値）。{ pass, problems } を返す。 */
export function judgeScene(scene, entries) {
  const problems = [];
  if (scene !== 'before-setup' && scene !== 'initial-code') {
    throw new Error('scene は before-setup か initial-code');
  }
  for (const label of LABELS) {
    if (!entries.some((e) => e.label === label)) problems.push(`${label}: 応答がない`);
  }
  for (const { label, response } of entries) {
    problems.push(...responseShapeProblems(label, response));
    if (!isObject(response)) continue;
    if (scene === 'before-setup') {
      if (response.code !== 'NOT_SET_UP') problems.push(`${label}: code が NOT_SET_UP でない`);
    } else if (response.code !== INITIAL_CODE_EXPECTED[label]) {
      problems.push(`${label}: code が ${INITIAL_CODE_EXPECTED[label]} でない`);
    }
  }
  if (scene === 'initial-code') {
    const versions = new Set(
      entries.filter((e) => isObject(e.response)).map((e) => e.response.systemVersion),
    );
    if (versions.size > 1) problems.push('systemVersion が応答ごとに違う');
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

/** V4 の判定。addedMs = max(0, pad3000MedianMs - min(base1MedianMs, base2MedianMs)) + v3CacheMaxMs。250 以下は 'keep'、超えれば 'over'。数でない値は理由を含む例外。 */
export function judgeLoaderSize(input) {
  for (const key of ['base1MedianMs', 'base2MedianMs', 'pad3000MedianMs', 'v3CacheMaxMs']) {
    if (typeof input?.[key] !== 'number' || !Number.isFinite(input[key]) || input[key] < 0) {
      throw new Error(`${key} は 0 以上の有限の数で指定する`);
    }
  }
  const base = Math.min(input.base1MedianMs, input.base2MedianMs);
  const addedMs = Math.max(0, input.pad3000MedianMs - base) + input.v3CacheMaxMs;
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
