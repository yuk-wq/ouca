# Roles, Assignment, and Rule Changes

Canonical authority rules. `CLAUDE.md` keeps only a summary.

## 1. Roles & Authority
- **Decider (開発者 / Developer)**: The four ask items in `CLAUDE.md` ("Decide or Ask"), role-table adoption, role-experiment adoption, and Judge proposals.
- **Judge (判定役 / Claude Main or Judge worker)**: Issue order/priority, rule-change proposals, acceptance judgment including `reviewer`-tier merges, recording decisions, adopting Coordinator proposals, doubts escalated by Implementers, decisions that conflict with another Issue. Never prescribe implementation steps to Implementers.
- **Coordinator (進行役 / Gemini)**: Developer communication, Issue breakdown/scope proposals, investigation, dispatch prompts, progress synthesis, question routing. Never finalize specs, priority, or acceptance criteria. (Kept separate from the Judge so that only one role holds final judgment.)
- **Implementer (実装者 / Claude, or Gemini when appointed)**: Technical decisions (including Issue 論点), spec interpretation, updating `design.md`/`spec/`, TDD implementation, PR creation, fixing findings, merging `reviewer-lite` PRs.
- **Reviewer (レビュワー)**: Independent merge judgment via `npm run review:pr` without implementation history (`reviewer-lite` Sonnet / `reviewer` Opus, or `--by gemini` for `reviewer-lite`). Never fixes the diff.
- **Auditor (第三者監査 / Muse)**: On-demand investigation and proposals only.

**Who interprets specs**
- The Implementer (Claude, or appointed Gemini) decides every interpretation outside the four ask items in `CLAUDE.md` ("Decide or Ask"), reflects it in `design.md` or `spec/`, and reports the interpretation, its basis, and rejected options in the PR ("何を変えたか").
- The Reviewer receives that report and verifies that it is valid (`docs/to-be/rules/review.md` §2, criterion 3).
- The Implementer escalates to the Judge only doubts it cannot settle, and choices that change priority, acceptance criteria, or another Issue.

**Who merges**
- `reviewer-lite`: the Implementer. `reviewer`: the Judge.
- An implementation worker started by the Coordinator never merges a `reviewer`-tier PR, even though the command prints `Claude のメインのセッション`. It reports the result and stops; a Judge worker merges.
- A Claude session that the developer uses directly counts as Claude Main and may merge its own `reviewer`-tier PR after `マージしてよい`.

## 2. Implementer Assignment

| Work | Assignee |
|---|---|
| Code, tests, `design.md`, `spec/`, rule docs (`CLAUDE.md`, `docs/to-be/rules/`, `GEMINI.md`), GAS entrypoints/loader/self-update/PII/orders/pricing | Claude is the first choice. Gemini may implement when the developer or Judge appoints it for the Issue |
| Research, Japanese copy, summaries, option lists, Issue breakdown proposals | Gemini (Coordinator); specs and criteria are finalized by the Implementer and Judge per §1 |
| Terminology/formatting edits on non-spec docs (`docs/to-be/glossary.md`, etc.) | Gemini or Claude (`reviewer` paths still require Claude review) |
| Unclear | Coordinator lists options & impacts; the Judge decides (never adopt Coordinator proposals unilaterally) |

## 3. Changing These Rules
- Keep each rule in one canonical file and reference it elsewhere. Rules needed only for specific work go in `docs/to-be/rules/`, never in `CLAUDE.md` or `GEMINI.md`.
- When a rule changes, update the summaries in `CLAUDE.md`, `GEMINI.md`, `.claude/agents/`, and templates in the same PR.
- Put rule files directly under `docs/to-be/rules/` (`check:docs` does not read subfolders) and keep existing section numbers, because other docs cite them.
