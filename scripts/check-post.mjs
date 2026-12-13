// doPost の応答を確かめる（docs/to-be/spec/loader.md §10.3 の V4、V7）。開発者の手元で動かす。
// 使い方:
//   npm run check:post -- <デプロイの URL> [回数] --scene=before-setup|code-unreadable
//   npm run check:post -- --judge-size=<付けないもの1回目の中央値>,<付けないもの2回目の中央値>,<3000 のものの中央値>,<ローダーの大きさ KB>,<V3 キャッシュからの maxMs>
// 出力に、URL の ID、メールアドレス、例外の文を出さない。
import {
  formatLine,
  judgeLoaderSize,
  judgeScene,
  makePostBodies,
  parsePostArgs,
} from './check-post-plan.mjs';

const USAGE =
  '使い方: npm run check:post -- <デプロイの URL> [回数] --scene=before-setup|code-unreadable\n' +
  '        npm run check:post -- --judge-size=<付けないもの1回目の中央値>,<付けないもの2回目の中央値>,<3000 のものの中央値>,<ローダーの大きさ KB>,<V3 キャッシュからの maxMs>';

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
  const values = sizeFlag
    .slice('--judge-size='.length)
    .split(',')
    .map((s) => (s === '' ? NaN : Number(s)));
  if (values.length !== 5) fail('--judge-size には5つの値をコンマで区切って指定する');
  const [base1, base2, pad, loaderKb, v3] = values;
  try {
    const r = judgeLoaderSize({
      base1MedianMs: base1,
      base2MedianMs: base2,
      pad3000MedianMs: pad,
      loaderKb,
      v3CacheMaxMs: v3,
    });
    console.log(`addedMs=${r.addedMs} verdict=${r.verdict}`);
    process.exit(r.verdict === 'keep' ? 0 : 1);
  } catch (e) {
    fail(e.message);
  }
}

const sceneFlag = flags.find((f) => f.startsWith('--scene='));
const scene = sceneFlag?.slice('--scene='.length);
if (scene !== 'before-setup' && scene !== 'code-unreadable') {
  fail('--scene=before-setup か --scene=code-unreadable を指定する');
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
