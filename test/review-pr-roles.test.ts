// #216 レビュワーの選択と、マージする人の表示（scripts/review-pr.mjs）
import { describe, expect, it, vi } from 'vitest';
import {
  DENIED_BASH,
  buildClaudeArgs,
  buildGeminiPrompt,
  geminiArgs,
  geminiCopySteps,
  geminiEnv,
  geminiOutput,
  parseReviewOutput,
  // @ts-expect-error .mjs には型がない
} from '../scripts/review-pr.mjs';
import { type Comment, HEAD, OLD, callArg, comment, deps, out, run } from './helpers/review-pr';

describe('シナリオ: 区分 reviewer-lite の PR は、Gemini をレビュワーに選べる', () => {
  it('Gemini だけを起動し、コメントにレビュワーを書く', async () => {
    const { d, calls } = deps();
    const r = await run(d, { by: 'gemini' });
    expect(d.runGemini).toHaveBeenCalledTimes(1);
    expect(d.runClaude).not.toHaveBeenCalled();
    expect(d.showAgent.mock.calls).toEqual([['reviewer-lite']]);
    expect(calls[0]).toContain('レビュワー: Gemini');
    expect(r.exitCode).toBe(0);
  });

  it('選ばなければ Claude を起動する', async () => {
    const { d, calls } = deps();
    await run(d);
    expect(d.runGemini).not.toHaveBeenCalled();
    expect(calls[0]).toContain('レビュワー: Claude');
  });

  it('写しは、PR の先頭を取り出し、push できない状態で作る', () => {
    const steps: string[][] = geminiCopySteps({ dir: '/pr', copy: '/tmp/x/ouca', sha: HEAD });
    expect(steps[0]).toEqual(['clone', '--quiet', '--no-checkout', '/pr', '/tmp/x/ouca']);
    expect(steps).toContainEqual(['checkout', '--quiet', '--detach', HEAD]);
    expect(steps).toContainEqual(['remote', 'set-url', '--push', 'origin', 'no-push']);
  });

  it('GitHub の認証に関わる環境変数をすべて外すか無効にし、サンドボックスの中で動かす', () => {
    const before = {
      PATH: '/bin',
      GH_TOKEN: 'secret',
      GITHUB_TOKEN: 'secret',
      GH_ENTERPRISE_TOKEN: 'secret',
      GH_CONFIG_DIR: 'secret',
      SSH_AUTH_SOCK: 'secret',
      GIT_SSH_COMMAND: 'secret',
    };
    const env = geminiEnv(before, '/tmp/x/gh');
    expect(env.PATH).toBe('/bin');
    expect(JSON.stringify(env)).not.toContain('secret');
    expect(env).toMatchObject({
      GH_TOKEN: 'no-access',
      GH_CONFIG_DIR: '/tmp/x/gh',
      GIT_SSH_COMMAND: 'false',
      GIT_CONFIG_KEY_0: 'credential.helper',
      GIT_CONFIG_VALUE_0: '',
    });
    expect(geminiArgs('依頼')).toContain('--sandbox');
  });

  it('禁止するコマンドの一覧は、Claude と Gemini の両方に渡る', () => {
    const claude = buildClaudeArgs({ agents: {} }).join(' ');
    const gemini: string = buildGeminiPrompt({
      role: '役',
      prompt: '依頼',
      pr: { body: '' },
      issues: [],
    });
    expect(DENIED_BASH.length).toBeGreaterThan(0);
    for (const c of DENIED_BASH as string[]) {
      expect(claude).toContain(c);
      expect(gemini).toContain(c);
    }
  });

  it('PR と Issue の本文は、引用として依頼文に入れる', () => {
    const p: string = buildGeminiPrompt({
      role: '役の定義',
      prompt: '依頼',
      pr: { body: 'PRの本文\n2行目' },
      issues: [{ number: 5, body: 'Issueの本文' }],
    });
    expect(p).toContain('役の定義');
    expect(p).toContain('> 2行目');
    expect(p).toContain('Issue #5');
    expect(p).toContain('> Issueの本文');
  });

  it('Gemini の出力を、結論を読む形に直す', () => {
    const ok = JSON.stringify({ status: 'SUCCESS', response: '結論: マージしてよい\n\n指摘なし' });
    expect(parseReviewOutput(geminiOutput(ok), 'reviewer-lite')).toMatchObject({
      ok: true,
      verdict: 'マージしてよい',
    });
    const failed = JSON.stringify({
      status: 'ERROR',
      response: '結論: マージしてよい\n\n指摘なし',
    });
    expect(parseReviewOutput(geminiOutput(failed), 'reviewer-lite').ok).toBe(false);
    expect(parseReviewOutput(geminiOutput('エラー'), 'reviewer-lite').ok).toBe(false);
  });
});

describe('シナリオ: 区分 reviewer の PR は、Gemini をレビュワーに選べない', () => {
  it.each([
    ['パスで reviewer になる', ['src/loader/texts.ts'], [] as Comment[]],
    [
      '前回の区分が reviewer である',
      ['src/client/domain/filter.ts'],
      [comment(OLD, 'reviewer', '直してからマージ')],
    ],
  ])('%s ときは、起動せず終了コード 2', async (_n, files, comments) => {
    const { d } = deps({ changedFiles: vi.fn(async () => files) });
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: 'Closes #1',
      state: 'OPEN',
      headRefOid: HEAD,
      comments,
    });
    const r = await run(d, { by: 'gemini' });
    expect(r.exitCode).toBe(2);
    expect(d.runGemini).not.toHaveBeenCalled();
    expect(d.runClaude).not.toHaveBeenCalled();
    expect(r.lines.join('\n')).toContain('Claude');
  });
});

describe('シナリオ: Gemini が「reviewer へ回す」と結論したら、Claude の reviewer を起動する', () => {
  it('reviewer の結論を結果にし、コメントのレビュワーは Claude になる', async () => {
    const { d, calls } = deps();
    d.runGemini.mockResolvedValueOnce({ status: 0, stdout: out('reviewer へ回す', '型の変更') });
    d.runClaude.mockResolvedValueOnce({ status: 0, stdout: out('直してからマージ') });
    const r = await run(d, { by: 'gemini' });
    expect(callArg(d, 0).tier).toBe('reviewer');
    expect(callArg(d, 0).prompt).toContain('型の変更');
    expect(calls[0]).toContain('レビュワー: Claude');
    expect(r.exitCode).toBe(1);
  });
});

describe('シナリオアウトライン: 「マージしてよい」のとき、誰がマージするかを出す', () => {
  it.each([
    ['reviewer-lite', 'src/client/domain/filter.ts', '実装者'],
    ['reviewer', 'CLAUDE.md', 'Claude のメインのセッション'],
  ])('区分 %s（%s）は %s', async (tier, file, merger) => {
    const { d } = deps({ changedFiles: vi.fn(async () => [file]) });
    const line = `マージする人: ${merger}`;
    expect((await run(d)).lines).toContain(line);
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: 'Closes #1',
      state: 'OPEN',
      headRefOid: HEAD,
      comments: [comment(HEAD, tier, 'マージしてよい')],
    });
    expect((await run(d)).lines).toContain(line);
  });

  it('ほかの結論のときは出さない', async () => {
    const { d } = deps({
      runClaude: vi.fn(async () => ({ status: 0, stdout: out('直してからマージ') })),
    });
    expect((await run(d)).lines.join('\n')).not.toContain('マージする人');
  });
});
