// U-2 の Web アプリの確認（DESIGN.md §3 の C）。開発者の手元で動かす。
// 使い方: node spikes/U-2-app-write/web-check.mjs <デプロイの URL>
// 出力に、URL の ID と例外の文を出さない。
import { randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { parsePostArgs } from '../../scripts/check-post-plan.mjs';
import { runWebCheck } from './web-check-run.mjs';

let url;
try {
  url = parsePostArgs(process.argv.slice(2, 3)).url;
} catch (error) {
  console.error(error.message);
  console.error('使い方: node spikes/U-2-app-write/web-check.mjs <デプロイの URL>');
  process.exit(1);
}

async function send(body) {
  const started = performance.now();
  let response = null;
  let chars = 0;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
      redirect: 'follow',
    });
    const text = await res.text();
    chars = text.length;
    response = JSON.parse(text);
  } catch (error) {
    // 例外の文は出さない。種類だけ
    console.error(`送信か応答の読み取りに失敗した（${error?.name ?? 'Error'}）`);
  }
  return { response, chars, ms: Math.round(performance.now() - started) };
}

const passed = await runWebCheck({
  send,
  sleep,
  now: () => Date.now(),
  log: (line) => console.log(line),
  runId: randomBytes(3).toString('hex'),
  uuid: randomUUID,
});
process.exit(passed ? 0 : 1);
