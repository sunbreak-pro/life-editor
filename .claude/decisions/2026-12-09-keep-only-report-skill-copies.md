---
id: 2026-12-09-keep-only-report-skill-copies
type: decision
status: answered
asked: 2026-12-09
answered: 2026-12-09
chat: claude-project
answer: A
topics: [harness, skills, cloud, claude-project, reports]
refs: ["CLAUDE.md §7.0", "https://github.com/sunbreak-pro/life-editor/pull/2977", "https://github.com/sunbreak-pro/life-editor/pull/2995"]
supersedes: ["2026-12-09-narrow-skill-copies-to-ui-role"]
superseded-by: []
implemented-by: []
promoted-to: null
---

# リポジトリに写した共通のスキルのうち、報告書の分だけを残す

## 背景

- **何が起きているか。** PR #2977 が claude-dotfiles の共通のスキルをリポジトリに写し、PR #2995 がそれを 9 個に絞りました。残った 9 個のうち 6 個は、commit・PR・検証・計画など開発の進め方を決める道具（ハーネス）でした。
- **ユーザーの指示。** 2026-12-09 に、こうだいさんが Claude Project のスレッドで「claude-dotfiles のハーネス部分はいらないので削除してよい。報告書と、それに関連するスキルは残してほしい」と指示しました。
- **仕分けの仮定。** 報告書を作る `html-report`、報告書の回答を受け取る `report-answers`、報告書の画面案の確認で `html-report` が呼ぶ `visual-inspect` を「報告書に関連するスキル」とし、残りをハーネスとしました。

## 選択肢と裁定

- A: 報告書の分だけを残し、ハーネスの写しを消す（**採用** — ユーザー指示 2026-12-09）。
- B: 9 個を残す（却下）。ユーザーがハーネス部分は不要と指示したためです。

## 残す写し

写す一覧の元は、この節です。

- `html-report`
- `report-answers`
- `visual-inspect`

## 消した写し

- `git-workflow`・`session-verifier`・`code-review`・`lead-pipeline`・`code-plan-editor`・`git-conflict-resolver`

## 変わらない点

- 元は claude-dotfiles です。写しは読むための控えで、直すときは claude-dotfiles を直してから写し直します。
- 手元の PC（Orca）では `~/.claude/skills` の同名のスキルが使われるので、Orca の動きは変わりません。CLAUDE.md の `lead-pipeline`・`session-verifier` などへの言及は、Orca での使い方として残ります。
- life-editor 自身のスキル（`add-component`・`design-critique`・`frontend-react-designer` など）と `.claude/settings.json` は、claude-dotfiles からの写しではないので触りません。

## 却下案が復活する条件

- Claude Project で commit と PR の手順書を読む必要が出たときは、該当の写しを claude-dotfiles から写し直します。
