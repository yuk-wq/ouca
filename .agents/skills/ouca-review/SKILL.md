---
name: ouca-review
description: >-
  Run an OUCA pull request or branch review using a read-only Gemini Neon (Medium)
  subagent. Use when the user asks to review changes, an Issue branch, or a PR
  before asking Claude (main session) to merge or perform an Opus review.
---

# OUCA レビュー手順（Gemini Neon Medium）

`CLAUDE.md` の「レビューの区分」「確認の観点」と `.claude/agents/reviewer-lite.md` に従って、読み取り専用のサブエージェント（`research`、`Model: "Gemini Neon (Medium)"`）で差分を確認する手順。

## 前提

- `reviewer-lite` 区分（`CLAUDE.md` の「レビューの区分」で `reviewer` に当たらない変更）は、このレビューで完了してよい
- `reviewer` 区分に当たる変更（GAS の入口、スプレッドシート構成、個人情報・注文・金額、設計書、作業の決まり、点検の道具）は、このレビューを事前の確認として使ってよいが、最終の `reviewer` レビューは Claude（メインのセッション）に残す

## 手順

1. 親エージェントが次の情報を集める（レビューの文脈を小さく保ち、`git`・`gh` や検証コマンドの結果をそのまま渡すため）
   - 対象 Issue の番号と本文（`gh issue view <番号> --repo yuk-wq/ouca --json title,body`）
   - 差分（`git diff origin/main...HEAD`）と変更ファイル一覧（`git diff --stat origin/main...HEAD`）
   - 自己点検の結果（`npm run verify` と `npm run check:trace -- <番号> --markdown` の出力の要点）
2. `invoke_subagent` で次の指定を使ってサブエージェントを起動する
   - `TypeName`: `"research"`
   - `Model`: `"Gemini Neon (Medium)"`
   - `Role`: `"OUCA Code Reviewer"`
   - `Prompt`: 次の内容を含める
     - 読む対象（Issue 本文、差分、変更ファイル、`docs/to-be/design.md` と `docs/to-be/spec/` の関連節、`CLAUDE.md` の「レビューの区分」「確認の観点」「判断の根拠」、`.claude/agents/reviewer-lite.md`）
     - `verify` と `check:trace` の結果（1行ずつ）
     - ファイルは変更しないこと
     - 報告の形式（`.claude/agents/reviewer-lite.md` のとおり。結論は「マージしてよい」「直してからマージ」「reviewer へ回す」のどれか、指摘は重大 / 中 / 軽微で場所・観点番号・問題・直し方を 1〜2 文、確認したこと）
3. サブエージェントの報告を受けたら、差分と実コマンドの結果に照らして妥当性を確認する
4. 結論に応じた対応を取る
   - 「マージしてよい」かつ `reviewer-lite` 区分: レビュー結果を PR 本文または報告に記録し、Claude（メインのセッション）へマージ依頼できる状態にする
   - 「直してからマージ」: 指摘を直して `npm run verify` を再実行し、再度手順 1〜3 を通す
   - 「reviewer へ回す」: 該当理由を PR 本文またはコメントに書き、Claude（メインのセッション）の `reviewer`（Opus）に回す
