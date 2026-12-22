// レビューのコマンド（scripts/review-pr.mjs）のテストで使う、偽の git・gh・claude・agy
import { vi } from 'vitest';
import {
  buildMarker,
  runReview,
  // @ts-expect-error .mjs には型がない
} from '../../scripts/review-pr.mjs';

export const HEAD = 'a'.repeat(40);
export const OLD = 'b'.repeat(40);
export const AGENT_MD =
  '---\nname: reviewer\ndescription: 説明\nmodel: opus\ntools: Read, Grep, Bash\n---\n本文';

export type Comment = { body: string; viewerDidAuthor: boolean; url: string; createdAt: string };
export const comment = (
  sha: string,
  tier: string,
  verdict: string,
  mine = true,
  at = '2026-01-01',
): Comment => ({
  body: `${buildMarker({ sha, tier, verdict })}\n報告`,
  viewerDidAuthor: mine,
  url: `https://example.test/c/${sha.slice(0, 3)}${at}`,
  createdAt: at,
});
export const out = (verdict: string, report = '指摘なし') =>
  JSON.stringify({ is_error: false, result: `結論: ${verdict}\n\n${report}` });

// 偽の git・gh・claude。引数で渡し、何が呼ばれたかを記録する
export function deps(over: Record<string, unknown> = {}) {
  const calls: string[] = [];
  const d = {
    viewPr: vi.fn(async () => ({
      number: 7,
      title: 't',
      body: 'Closes #211\n本文',
      state: 'OPEN',
      headRefOid: HEAD,
      comments: [] as Comment[],
    })),
    headSha: vi.fn(async () => HEAD),
    status: vi.fn(async () => ''),
    fetchMain: vi.fn(async () => {}),
    changedFiles: vi.fn(async () => ['src/client/domain/filter.ts']),
    showAgent: vi.fn(async () => AGENT_MD),
    isAncestor: vi.fn(async () => true),
    watchChecks: vi.fn(async () => ({ ok: true, none: false })),
    sleep: vi.fn(async () => {}),
    runClaude: vi.fn(async () => ({ status: 0, stdout: out('マージしてよい') })),
    runGemini: vi.fn(async () => ({ status: 0, stdout: out('マージしてよい') })),
    runsInsideDir: () => false,
    reviewScriptChanged: vi.fn(async () => false),
    postComment: vi.fn(async (_n: number, body: string) => {
      calls.push(body);
    }),
    ...over,
  };
  return { d, calls };
}
export type ClaudeArg = { tier: string; agentMd: string; prompt: string };
export const callArg = (d: { runClaude: { mock: { calls: unknown[][] } } }, i: number) =>
  d.runClaude.mock.calls[i]?.[0] as ClaudeArg;
export const run = (d: unknown, opts = {}) => runReview({ number: 7, dryRun: false, ...opts }, d);
