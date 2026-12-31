// 後に回した作業の送り先の Issue を調べる（npm run check:deferred）。ネットワークを使う。CI には入れない。
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listDeferredProblems } from './check-deferred-plan.mjs';
import { gh, rel, termTargets } from './check-docs.mjs';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fetchIssue = async (number) =>
  JSON.parse(
    await gh(['api', `repos/yuk-wq/ouca/issues/${number}`, '--jq', '{state, body: (.body // "")}']),
  );

const docs = termTargets(root).map((f) => ({ file: rel(root, f), text: readFileSync(f, 'utf8') }));
try {
  const found = await listDeferredProblems(docs, fetchIssue);
  for (const v of found) console.log(`${v.file}:${v.line} [${v.rule}] ${v.message}`);
  if (found.length > 0) process.exitCode = 1;
  console.log(found.length > 0 ? `${found.length} 件` : '一覧に出すものなし');
} catch (e) {
  console.error(`Issue を取得できない（${e.message}）`);
  process.exitCode = 2;
}
