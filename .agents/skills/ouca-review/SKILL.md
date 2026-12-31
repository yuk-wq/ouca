---
name: ouca-review
description: >-
  Run an OUCA pull request or branch review using a read-only Gemini Neon (Medium)
  subagent. Use when the user asks to review changes, an Issue branch, or a PR
  as a self-check before opening the PR.
---

# OUCA Pre-PR Self-Review (Gemini Neon Medium)

Always respond to the user in Japanese.
Run a read-only `research` subagent (`Model: "Gemini Neon (Medium)"`) against `docs/to-be/rules/review.md` and `.claude/agents/reviewer-lite.md` before opening a PR. (`npm run review:pr` handles official PR review and tiering.)

## Steps

1. Parent agent collects minimal inputs:
   - Issue title/body: `gh issue view <N> --repo yuk-wq/ouca --json title,body`
   - Diff & file stats: `git diff origin/main...HEAD` and `git diff --stat origin/main...HEAD`
   - Self-check 1-line summaries: `npm run verify -- --issue <N>` and `npm run check:trace -- <N> --markdown`
2. Call `invoke_subagent` (`TypeName: "research"`, `Model: "Gemini Neon (Medium)"`, `Role: "OUCA Code Reviewer"`) with:
   - Target paths: Issue body, diff, relevant `§` sections of `docs/to-be/design.md` and `docs/to-be/spec/`, `docs/to-be/rules/review.md`, `docs/to-be/rules/engineering.md`, `.claude/agents/reviewer-lite.md`
   - The `verify` and `check:trace` 1-line summaries, instruction not to edit files, the `.claude/agents/reviewer-lite.md` report format (`結論:` line 1), and the instruction to check criteria 1-9 to the end even when `reviewer` paths are changed.
3. Verify the subagent report against the actual diff and command results:
   - `マージしてよい`: open PR and post self-review result as a PR comment.
   - `直してからマージ`: fix findings, re-run `npm run verify`, and repeat steps 1-3.
   - `reviewer へ回す`: fix the listed findings, open the PR, note the reason in PR comment and run `npm run review:pr`.
