// 3つのデプロイ（A: v1 だけ、B: v2 だけ、C: v1 と v2）の URL からパスを取得し、判定して、ジョブの要約に書く。
// URL は環境変数 DEPLOY_A、DEPLOY_B、DEPLOY_C。API の URL は使わず、出さない。
// 判定が「開けない」などでも失敗にしない。取得そのものが失敗したときだけ失敗にする。
import { appendFileSync } from 'node:fs';
import { judgeDeployments, judgePath } from './deploy-check.mjs';

const PLAN = {
  A: [
    ['/', 'html', ''],
    ['/entry.js', 'js', ''],
    ['/v1/', 'html', 'v1'],
    ['/v1/probe.js', 'js', 'v1'],
  ],
  B: [['/v1/probe.js', 'js', 'v1']],
  C: [
    ['/', 'html', ''],
    ['/entry.js', 'js', ''],
    ['/v1/', 'html', 'v1'],
    ['/v1/probe.js', 'js', 'v1'],
    ['/v2/', 'html', 'v2'],
    ['/v2/probe.js', 'js', 'v2'],
    ['/v9/probe.js', 'js', 'v9'],
  ],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      return {
        status: res.status,
        contentType: res.headers.get('content-type') ?? '',
        body: await res.text(),
      };
    } catch (err) {
      last = err;
      await sleep(2000);
    }
  }
  throw new Error(`取得に失敗: ${url} (${last?.message ?? last})`);
}

const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');

async function main() {
  const urls = { A: process.env.DEPLOY_A, B: process.env.DEPLOY_B, C: process.env.DEPLOY_C };
  for (const [k, u] of Object.entries(urls)) {
    if (!u || !/^https:\/\//.test(u)) throw new Error(`DEPLOY_${k} の URL がありません`);
  }
  const results = {};
  const lines = ['## T1-7 デプロイの検証', '', '### 取得したパス', ''];
  lines.push(
    '| デプロイ | URL | パス | status | Content-Type | 判定 |',
    '| --- | --- | --- | --- | --- | --- |',
  );
  for (const [name, plan] of Object.entries(PLAN)) {
    results[name] = {};
    for (const [path, type, version] of plan) {
      const got = await get(new URL(path, urls[name]).href);
      const judge = judgePath(got, { type, version });
      results[name][path] = { judge, status: got.status, contentType: got.contentType };
      lines.push(
        `| ${name} | ${urls[name]} | ${path} | ${got.status} | ${cell(got.contentType)} | ${judge} |`,
      );
    }
  }
  lines.push(
    '',
    '### 判定',
    '',
    '| シナリオ | 判定 | 根拠 | 設計への影響 |',
    '| --- | --- | --- | --- |',
  );
  for (const r of judgeDeployments(results)) {
    lines.push(`| ${r.scenario} | ${r.verdict} | ${cell(r.basis)} | ${cell(r.impact)} |`);
  }
  const text = lines.join('\n') + '\n';
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  console.log(text);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
