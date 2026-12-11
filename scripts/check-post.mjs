// doPost の応答を確かめる（docs/to-be/spec/loader.md §10.3 の V4、V7）。開発者の手元で動かす。
// 使い方:
//   npm run check:post -- <デプロイの URL> [回数] --scene=before-setup|initial-code
//   npm run check:post -- --judge-size=<付けない中央値>,<3000 の中央値>,<V3 のキャッシュからの最大>
// 出力に、URL の ID、メールアドレス、例外の文を出さない。
import {
  formatLine,
  judgeLoaderSize,
  judgeScene,
  makePostBodies,
  parsePostArgs,
} from './check-post-plan.mjs';

const USAGE =
  '使い方: npm run check:post -- <デプロイの URL> [回数] --scene=before-setup|initial-code\n' +
  '        npm run check:post -- --judge-size=<付けない中央値>,<3000 の中央値>,<V3 のキャッシュからの最大>';

function fail(message) {
  console.error(message);
  console.error(USAGE);
  process.exit(1);
}

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('--'));
const positional = args.filter((a) => !a.startsWith('--'));

const sizeFlag = flags.find((f) => f.startsWith('--judge-size='));
if (sizeFlag) {
  const [base, pad, v3] = sizeFlag
    .slice('--judge-size='.length)
    .split(',')
    .map((s) => (s === '' ? NaN : Number(s)));
  try {
    const r = judgeLoaderSize({ baseMedianMs: base, pad3000MedianMs: pad, v3CacheMaxMs: v3 });
    console.log(`addedMs=${r.addedMs} verdict=${r.verdict}`);
    process.exit(r.verdict === 'keep' ? 0 : 1);
  } catch (e) {
    fail(e.message);
  }
}

const sceneFlag = flags.find((f) => f.startsWith('--scene='));
const scene = sceneFlag?.slice('--scene='.length);
if (scene !== 'before-setup' && scene !== 'initial-code') {
  fail('--scene=before-setup か --scene=initial-code を指定する');
}
let parsed;
try {
  parsed = parsePostArgs(positional);
} catch (e) {
  fail(e.message);
}

const times = [];
const entries = [];
for (const { label, body } of makePostBodies(parsed.count)) {
  const started = performance.now();
  let response = null;
  try {
    const res = await fetch(parsed.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
      redirect: 'follow',
    });
    const text = await res.text();
    try {
      response = JSON.parse(text);
    } catch {
      response = null;
    }
  } catch (e) {
    // 例外の文は出さない。種類だけ
    console.error(`送信に失敗した（${e?.name ?? 'Error'}）`);
  }
  const elapsed = Math.round(performance.now() - started);
  if (label === 'getCatalog') times.push(elapsed);
  entries.push({ label, response });
}
// 時間の集計は getCatalog の回だけ（V4 は NOT_SET_UP の経路の時間を測る）
const entriesForLine = [
  entries.find((e) => e.label === 'getCatalog'),
  ...entries.filter((e) => e.label !== 'getCatalog'),
];
const result = judgeScene(scene, entries);
console.log(formatLine({ url: parsed.url, scene, times, entries: entriesForLine, result }));
for (const p of result.problems) console.log(`問題: ${p}`);
process.exit(result.pass ? 0 : 1);
