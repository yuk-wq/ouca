// #211 PR の番号を渡すだけでレビュー役を起動し、結果を PR に残す（scripts/review-pr.mjs）
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  OWN_FILES,
  agentDefinitionRef,
  buildClaudeArgs,
  buildMarker,
  classifyChecks,
  buildAgentsJson,
  exitCodeForVerdict,
  findPreviousReview,
  parseMarker,
  parseReviewOutput,
  reviewScriptChanged,
  // @ts-expect-error .mjs には型がない
} from '../scripts/review-pr.mjs';
import { AGENT_MD, HEAD, OLD, callArg, comment, deps, out, run } from './helpers/review-pr';

describe('シナリオ: PR の先頭と違うフォルダではレビューを始めない', () => {
  it('HEAD が PR の先頭と違えば、起動せず終了コード 2', async () => {
    const { d } = deps({ headSha: vi.fn(async () => OLD) });
    const r = await run(d);
    expect(r.exitCode).toBe(2);
    expect(d.runClaude).not.toHaveBeenCalled();
    expect(r.lines.join('\n')).toContain('コミット');
  });

  it('未コミットの変更があれば、起動せず終了コード 2', async () => {
    const { d } = deps({ status: vi.fn(async () => ' M a.ts') });
    const r = await run(d);
    expect(r.exitCode).toBe(2);
    expect(d.runClaude).not.toHaveBeenCalled();
  });

  it('PR が開いていなければ終了コード 2', async () => {
    const { d } = deps();
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: '',
      state: 'MERGED',
      headRefOid: HEAD,
      comments: [],
    });
    expect((await run(d)).exitCode).toBe(2);
  });

  it('起動の後に HEAD か作業フォルダが変わっていれば、コメントを書かず終了コード 2', async () => {
    const heads = [HEAD, OLD];
    const { d } = deps({ headSha: vi.fn(async () => heads.shift() ?? OLD) });
    const r = await run(d);
    expect(r.exitCode).toBe(2);
    expect(d.postComment).not.toHaveBeenCalled();
  });

  it('起動の後に未コミットの変更が増えていれば、コメントを書かず終了コード 2', async () => {
    const st = ['', ' M a.ts'];
    const { d } = deps({ status: vi.fn(async () => st.shift() ?? ' M a.ts') });
    const r = await run(d);
    expect(r.exitCode).toBe(2);
    expect(d.postComment).not.toHaveBeenCalled();
  });
});

describe('シナリオ: CI が通っていない PR はレビューを始めない', () => {
  it('CI が落ちていれば、起動せず終了コード 2', async () => {
    const { d } = deps({ watchChecks: vi.fn(async () => ({ ok: false, none: false })) });
    const r = await run(d);
    expect(r.exitCode).toBe(2);
    expect(d.runClaude).not.toHaveBeenCalled();
  });

  it('チェックが1つもなければ、起動せず終了コード 2', async () => {
    const { d } = deps({ watchChecks: vi.fn(async () => ({ ok: false, none: true })) });
    expect((await run(d)).exitCode).toBe(2);
    expect(d.runClaude).not.toHaveBeenCalled();
  });
});

describe('シナリオ: 同じコミットを2回レビューしない', () => {
  it('前回の sha が HEAD と同じなら、起動せず区分と結論とコメントの URL を出し、結論に従う終了コード', async () => {
    const c = comment(HEAD, 'reviewer', '直してからマージ');
    const { d } = deps();
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: 'Closes #1',
      state: 'OPEN',
      headRefOid: HEAD,
      comments: [c],
    });
    const r = await run(d);
    expect(d.runClaude).not.toHaveBeenCalled();
    expect(d.watchChecks).not.toHaveBeenCalled();
    expect(r.exitCode).toBe(1);
    const text = r.lines.join('\n');
    expect(text).toContain('reviewer');
    expect(text).toContain('直してからマージ');
    expect(text).toContain(c.url);
  });

  it('--again なら、同じコミットでも前回の指摘を渡して起動する（PR の本文か Issue だけを直したとき）', async () => {
    const { d } = deps();
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: 'Closes #1',
      state: 'OPEN',
      headRefOid: HEAD,
      comments: [comment(HEAD, 'reviewer', '直してからマージ')],
    });
    const r = await run(d, { again: true });
    expect(r.exitCode).toBe(0);
    const { prompt, tier } = callArg(d, 0);
    expect(tier).toBe('reviewer');
    expect(prompt).toContain('Previous report');
    expect(prompt).toContain('PR body and Issue');
  });

  it('別の人のコメントの印は、前回として使わない', async () => {
    const c = comment(HEAD, 'reviewer', 'マージしてよい', false);
    const { d } = deps();
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: 'Closes #1',
      state: 'OPEN',
      headRefOid: HEAD,
      comments: [c],
    });
    await run(d);
    expect(d.runClaude).toHaveBeenCalledTimes(1);
  });
});

describe('シナリオ: 再レビューでは、前回の指摘と前回からの差分だけを渡す', () => {
  it('前回の sha が HEAD の祖先なら、前回の報告と前回からの差分の範囲を依頼文に入れる', async () => {
    const c = comment(OLD, 'reviewer-lite', '直してからマージ');
    const { d } = deps();
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: 'Closes #1',
      state: 'OPEN',
      headRefOid: HEAD,
      comments: [c],
    });
    await run(d);
    const arg = callArg(d, 0);
    expect(arg.prompt).toContain(`git diff ${OLD}..HEAD`);
    expect(arg.prompt).toContain('Previous report');
    expect(arg.prompt).toContain('レビューの指摘への対応');
    expect(arg.prompt).toContain('same issue kind');
  });

  it('祖先でなければ、初回と同じ範囲を渡す', async () => {
    const c = comment(OLD, 'reviewer-lite', '直してからマージ');
    const { d } = deps({ isAncestor: vi.fn(async () => false) });
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: 'Closes #1',
      state: 'OPEN',
      headRefOid: HEAD,
      comments: [c],
    });
    await run(d);
    const p = callArg(d, 0).prompt;
    expect(p).toContain('git diff origin/main...HEAD');
    expect(p).not.toContain(`${OLD}..HEAD`);
  });

  it('前回の区分が reviewer なら、パスが reviewer-lite でも reviewer で起動する', async () => {
    const c = comment(OLD, 'reviewer', '直してからマージ');
    const { d } = deps();
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: 'Closes #1',
      state: 'OPEN',
      headRefOid: HEAD,
      comments: [c],
    });
    await run(d);
    expect(callArg(d, 0).tier).toBe('reviewer');
  });
});

describe('シナリオ: レビュー役の定義は main のものを使う', () => {
  it('定義は origin/main の同じパスから読む', () => {
    expect(agentDefinitionRef('reviewer')).toBe('origin/main:.claude/agents/reviewer.md');
  });

  it('main から読んだ定義を、名前 pr-reviewer の frontmatter 付きで渡す', async () => {
    const a = buildAgentsJson(AGENT_MD)['pr-reviewer'];
    expect(a).toMatchObject({
      description: '説明',
      model: 'opus',
      tools: ['Read', 'Grep', 'Bash'],
    });
    expect(a.prompt).toContain('本文');
    const { d } = deps({ changedFiles: vi.fn(async () => ['.claude/agents/reviewer.md']) });
    await run(d);
    expect(d.showAgent).toHaveBeenCalledWith('reviewer');
    expect(callArg(d, 0).agentMd).toBe(AGENT_MD);
  });

  it('PR のフォルダの設定（hooks と権限）と CLAUDE.md を読み込ませず、決まりは origin/main から読ませる', async () => {
    const args: string[] = buildClaudeArgs({ agents: {} });
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('user');
    const { d } = deps();
    await run(d);
    expect(callArg(d, 0).prompt).toContain('git show origin/main:CLAUDE.md');
  });

  it.each([
    'scripts/review-pr.mjs',
    'scripts/review-tiers.mjs',
    'scripts/check-trace.mjs',
    'scripts/test-files.mjs',
    '.npmrc',
  ])('%s を変える PR は、その PR の中のコマンドではレビューしない', async (file) => {
    const { d } = deps({ changedFiles: vi.fn(async () => [file]), runsInsideDir: () => true });
    const r = await run(d);
    expect(r.exitCode).toBe(2);
    expect(d.runClaude).not.toHaveBeenCalled();
    const outside = deps({ changedFiles: vi.fn(async () => [file]) });
    expect((await run(outside.d)).exitCode).toBe(0);
  });

  // #214
  it('シナリオ: レビュー役は、移した先の決まりを main から読む', async () => {
    const { d } = deps();
    await run(d);
    for (const f of ['review.md', 'engineering.md']) {
      expect(callArg(d, 0).prompt).toContain(`git show origin/main:docs/to-be/rules/${f}`);
    }
  });

  // #253
  it('シナリオ: review:pr が英語化したプロンプトでレビュー役を起動し、1行目の結論を読み取れる', async () => {
    const { d, calls } = deps();
    const r = await run(d);
    expect(r.exitCode).toBe(0);
    const prompt = callArg(d, 0).prompt;
    expect(prompt).toContain('git show origin/main:CLAUDE.md');
    expect(prompt).toContain('git show origin/main:docs/to-be/rules/review.md');
    expect(prompt).toContain('git show origin/main:docs/to-be/rules/engineering.md');
    expect(prompt).toContain('結論:');
    expect(calls[0]).toContain('結論: マージしてよい');
  });

  it('コマンドが読み込むリポジトリの中のファイルは、すべて止める対象に入っている', () => {
    const seen = new Set<string>();
    const visit = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/from '(\.[^']+)'/g))
        visit(join(dirname(file), m[1] as string));
    };
    visit('scripts/review-pr.mjs');
    expect([...seen].filter((f) => !(OWN_FILES as string[]).includes(f))).toEqual([]);
  });

  it('package.json の review:pr の行を変える PR も、その PR の中のコマンドではレビューしない', async () => {
    const json = (cmd: string, dep = '1') =>
      JSON.stringify({ scripts: { 'review:pr': cmd }, devDependencies: { a: dep } });
    expect(reviewScriptChanged(json('node a.mjs'), json('node b.mjs'))).toBe(true);
    expect(reviewScriptChanged(json('node a.mjs'), json('node a.mjs', '2'))).toBe(false);
    const hook = (name: string) =>
      JSON.stringify({ scripts: { [name]: 'x', 'review:pr': 'node a.mjs' } });
    expect(reviewScriptChanged(json('node a.mjs'), hook('prereview:pr'))).toBe(true);
    expect(reviewScriptChanged(json('node a.mjs'), hook('postreview:pr'))).toBe(true);
    const { d } = deps({ runsInsideDir: () => true, reviewScriptChanged: vi.fn(async () => true) });
    expect((await run(d)).exitCode).toBe(2);
    expect(d.runClaude).not.toHaveBeenCalled();
  });

  it('claude の引数に、権限と拒否する Bash が入る', () => {
    const args: string[] = buildClaudeArgs({ agents: {} });
    expect(args).toEqual(
      expect.arrayContaining(['-p', '--agent', 'pr-reviewer', '--strict-mcp-config']),
    );
    const denied = args.join(' ');
    for (const c of [
      'git push',
      'git commit',
      'git merge',
      'gh pr merge',
      'gh pr comment',
      'gh pr review',
      'gh api',
      'git stash',
      'clasp',
    ]) {
      expect(denied).toContain(c);
    }
  });
});

describe('シナリオ: reviewer-lite が「reviewer へ回す」と結論したら、続けて reviewer を起動する', () => {
  it('reviewer の結論を結果にし、コメントは1つだけで、reviewer-lite の報告を依頼文に入れる', async () => {
    const { d, calls } = deps();
    d.runClaude
      .mockResolvedValueOnce({ status: 0, stdout: out('reviewer へ回す', '金額の型を変えている') })
      .mockResolvedValueOnce({ status: 0, stdout: out('マージしてよい') });
    const r = await run(d);
    expect(d.runClaude).toHaveBeenCalledTimes(2);
    expect(callArg(d, 1).tier).toBe('reviewer');
    expect(d.showAgent.mock.calls).toEqual([['reviewer-lite'], ['reviewer']]);
    const second = callArg(d, 1).prompt;
    expect(second).toContain('金額の型を変えている');
    expect(second).toContain('Tier: reviewer.');
    expect(second).toContain('"設計の判断が要る"');
    expect(second).not.toContain('"reviewer へ回す"');
    expect(calls).toHaveLength(1);
    expect(parseMarker(calls[0])).toMatchObject({ tier: 'reviewer', verdict: 'マージしてよい' });
    expect(r.exitCode).toBe(0);
  });
});

describe('シナリオ: 結論を読み取れないときは、マージしてよいと扱わない', () => {
  it.each([
    ['is_error が true', JSON.stringify({ is_error: true, result: '結論: マージしてよい\n\nx' })],
    ['is_error がない', JSON.stringify({ result: '結論: マージしてよい\n\nx' })],
    ['結論が決めた値でない', out('たぶんよい')],
    [
      '1行目に結論がない',
      JSON.stringify({ is_error: false, result: '確認した。\n結論: マージしてよい' }),
    ],
    ['結論の後に条件が付いている', out('マージしてよい（ただし直してから）')],
    ['報告が空', out('マージしてよい', '')],
    ['JSON でない', 'エラー'],
  ])('%s のとき、コメントを書かず終了コード 2', async (_n, stdout) => {
    const { d } = deps({ runClaude: vi.fn(async () => ({ status: 0, stdout })) });
    const r = await run(d);
    expect(r.exitCode).toBe(2);
    expect(d.postComment).not.toHaveBeenCalled();
  });

  it('結論を読めなくても、レビュー役が書いた文は画面に出す', async () => {
    const stdout = JSON.stringify({ is_error: false, result: '指摘は3件' });
    const { d } = deps({ runClaude: vi.fn(async () => ({ status: 0, stdout })) });
    expect((await run(d)).lines.join('\n')).toContain('指摘は3件');
  });

  it.each(['結論: 直してからマージ', '**結論: 直してからマージ**', '## 結論: 直してからマージ'])(
    '1行目が「%s」なら結論として読む',
    (first) => {
      const stdout = JSON.stringify({ is_error: false, result: `${first}\n\n指摘` });
      expect(parseReviewOutput(stdout, 'reviewer')).toMatchObject({
        ok: true,
        verdict: '直してからマージ',
        report: '指摘',
      });
    },
  );

  it('claude の終了コードが 0 でなければ、コメントを書かず終了コード 2', async () => {
    const { d } = deps({ runClaude: vi.fn(async () => ({ status: 1, stdout: '' })) });
    expect((await run(d)).exitCode).toBe(2);
    expect(d.postComment).not.toHaveBeenCalled();
  });

  it('出力が配列のときは最後の要素を使う', () => {
    const arr = JSON.stringify([{ is_error: false }, JSON.parse(out('直してからマージ', '指摘'))]);
    expect(parseReviewOutput(arr, 'reviewer')).toMatchObject({
      ok: true,
      verdict: '直してからマージ',
    });
  });

  it('reviewer-lite の「reviewer へ回す」は reviewer では結論として読めない', () => {
    expect(parseReviewOutput(out('reviewer へ回す'), 'reviewer').ok).toBe(false);
  });
});

describe('結果の印と終了コード', () => {
  it('印を作って読み戻せる', () => {
    const m = buildMarker({ sha: HEAD, tier: 'reviewer', verdict: '設計の判断が要る' });
    expect(parseMarker(`${m}\n本文`)).toEqual({
      sha: HEAD,
      tier: 'reviewer',
      verdict: '設計の判断が要る',
    });
    expect(parseMarker('印なし')).toBeNull();
  });

  it('終了コードは、マージしてよいが 0、ほかの結論が 1', () => {
    expect(exitCodeForVerdict('マージしてよい')).toBe(0);
    expect(exitCodeForVerdict('直してからマージ')).toBe(1);
    expect(exitCodeForVerdict('設計の判断が要る')).toBe(1);
  });

  it('前回は、自分が書いたコメントのうち一番新しい印', () => {
    const cs = [
      comment(HEAD, 'reviewer', 'マージしてよい', true, '2026-01-03'),
      comment(OLD, 'reviewer-lite', '直してからマージ', true, '2026-01-01'),
      comment(OLD, 'reviewer', '直してからマージ', false, '2026-01-05'),
    ];
    expect(findPreviousReview(cs)).toMatchObject({ sha: HEAD, tier: 'reviewer' });
    expect(findPreviousReview([])).toBeNull();
  });

  it('コメントは、印を1行目に置き、区分と理由（当たったパス）と報告を含む', async () => {
    const { d, calls } = deps({ changedFiles: vi.fn(async () => ['CLAUDE.md']) });
    await run(d);
    const lines = (calls[0] ?? '').split('\n');
    expect(lines[0]).toBe(buildMarker({ sha: HEAD, tier: 'reviewer', verdict: 'マージしてよい' }));
    expect(calls[0]).toContain('CLAUDE.md');
    expect(calls[0]).toContain('指摘なし');
  });
});

describe('依頼文と --dry-run', () => {
  it('PR の番号、閉じる Issue、区分、固定の決まりを入れる', async () => {
    const { d } = deps();
    await run(d);
    const p: string = callArg(d, 0).prompt;
    expect(p).toContain('#7');
    expect(p).toContain('#211');
    expect(p).toContain('reviewer-lite');
    expect(p).toContain('npm run verify');
    expect(p).toContain('git diff origin/main...HEAD');
  });

  it('--dry-run は、区分と理由と依頼文を出し、claude を起動せず、コメントも書かない', async () => {
    const { d } = deps({ changedFiles: vi.fn(async () => ['CLAUDE.md']) });
    const r = await run(d, { dryRun: true });
    expect(d.runClaude).not.toHaveBeenCalled();
    expect(d.postComment).not.toHaveBeenCalled();
    const text = r.lines.join('\n');
    expect(text).toContain('reviewer');
    expect(text).toContain('CLAUDE.md');
    expect(text).toContain('git diff origin/main...HEAD');
    expect(r.exitCode).toBe(3);
  });
});

describe('gh pr checks の結果の判定', () => {
  it('終了コード 0 だけが ok で、落ちた（1）も待ち中（8）も不明も ok ではない', () => {
    expect(classifyChecks({ status: 0, output: '' })).toEqual({ ok: true, none: false });
    expect(classifyChecks({ status: 1, output: 'build fail' })).toEqual({ ok: false, none: false });
    expect(classifyChecks({ status: 8, output: '' }).ok).toBe(false);
    expect(classifyChecks({ status: null, output: '' }).ok).toBe(false);
  });

  it('チェックがない出力は none', () => {
    expect(classifyChecks({ status: 1, output: "no checks reported on the 'x' branch" })).toEqual({
      ok: false,
      none: true,
    });
  });

  it('none のときだけ、10 秒おきに最大 6 回待って判定し直す', async () => {
    const { d } = deps({ watchChecks: vi.fn(async () => ({ ok: false, none: true })) });
    const r = await run(d);
    expect(d.sleep).toHaveBeenCalledTimes(6);
    expect(d.sleep).toHaveBeenCalledWith(10000);
    expect(d.watchChecks).toHaveBeenCalledTimes(7);
    expect(r.exitCode).toBe(2);
  });

  it('待っている間に登録されれば、続けてレビューを起動する', async () => {
    const seq = [
      { ok: false, none: true },
      { ok: true, none: false },
    ];
    const { d } = deps({
      watchChecks: vi.fn(async () => seq.shift() ?? { ok: false, none: true }),
    });
    expect((await run(d)).exitCode).toBe(0);
    expect(d.sleep).toHaveBeenCalledTimes(1);
  });

  it('落ちているときは待たない', async () => {
    const { d } = deps({ watchChecks: vi.fn(async () => ({ ok: false, none: false })) });
    await run(d);
    expect(d.sleep).not.toHaveBeenCalled();
  });
});

describe('コメントの投稿と再レビューの依頼文', () => {
  it('コメントの投稿に失敗したら終了コード 2 にし、結論と報告を出す', async () => {
    const { d } = deps({
      postComment: vi.fn(async () => {
        throw new Error('network');
      }),
    });
    const r = await run(d);
    expect(r.exitCode).toBe(2);
    const text = r.lines.join('\n');
    expect(text).toContain('マージしてよい');
    expect(text).toContain('指摘なし');
  });

  it('再レビューの依頼文に、残っている前回の指摘を report に書き直すよう入れる', async () => {
    const c = comment(OLD, 'reviewer-lite', '直してからマージ');
    const { d } = deps();
    d.viewPr.mockResolvedValue({
      number: 7,
      title: '',
      body: 'Closes #1',
      state: 'OPEN',
      headRefOid: HEAD,
      comments: [c],
    });
    await run(d);
    expect(callArg(d, 0).prompt).toContain('Carry forward any unresolved prior findings');
  });
});
