---
id: 2026-12-09-narrow-skill-copies-to-ui-role
type: decision
status: answered
asked: 2026-12-09
answered: 2026-12-09
chat: main
answer: A
topics: [harness, skills, portability, shared-rules, cloud, claude-project]
refs: ["CLAUDE.md §7.0", "https://github.com/sunbreak-pro/life-editor/pull/2977", "https://claude.ai/artifact/6qD7xBzz9X7179aZKnp3aH"]
supersedes: ["2026-12-07-copy-shared-skills-into-repo"]
superseded-by: ["2026-12-09-keep-only-report-skill-copies"]
implemented-by: []
promoted-to: null
---

# リポジトリに写す共通のスキルを、Claude Project の役割の分に絞るか

## 背景

- **何が起きているか。** PR #2977 が、claude-dotfiles の共通のスキルを全部、life-editor の `.claude/skills/` に写しました。そのあと 2026-12-09 に、Claude Project の役割が UI/UX の評価と微調整に決まりました（[Orca と Claude Project の役割を分ける決定](./2026-12-09-split-roles-between-orca-and-claude-project.md)）。写しのうち、この役割で使うのは一部です。残りは、並列の実装・merge・片付けなど Orca の役割のものか、起票のように main のチャットだけが行うものです。
- **なぜ決める必要があるか。** 写しは、claude-dotfiles を直すたびに手で写し直します。範囲を決めないと、写し直しの対象が決まりません。加えて、Claude Project のスレッドには merge を止める hook も permissions も届かないのに、merge の手順書が置かれていました。
- **公開の範囲。** claude-dotfiles は非公開で、life-editor は公開です。写した手順書とスクリプトは、だれでも読めます。秘密の値の形の文字列は、写しの中に見つかりませんでした。消した写しも Git の履歴には残ります。
- **推奨と根拠。** 役割で使う分に絞る案を推奨しました。写し直しの手間が減り、止める仕組みの無いクラウドから merge の手順書が無くなるためです。

## 選択肢と裁定

- A: 役割で使う分に絞る（**採用** — ユーザー回答 2026-12-09）。下の「残す写し」だけを置き、残りを消します。
- B: 全部置いたままにする（却下）。Orca の役割の手順書がクラウドに残り、写し直しの対象も広いままになるためです。
- C: 写しを全部消す（却下）。Claude Project が、commit と PR の手順書も読めなくなるためです。

## 残す写し

小さな直しを commit して PR にする流れで使うものです。写す一覧の元は、この節です。

- `git-workflow`
- `session-verifier`
- `code-review`
- `lead-pipeline`
- `visual-inspect`
- `html-report`
- `report-answers`
- `code-plan-editor`
- `git-conflict-resolver`

## 消した写し

- Orca の役割のもの: `issue-workflow`・`merge-round`・`worktree-policy`・`finished-work`・`pdca-loop`・`harness-reflect`・`execution-router`・`playwright-verify`
- main のチャットだけが行うことと、接続の設定が要るもの: `task-tracker`・`issue-dispatch`・`life-editor-bridge`・`life-editor-note`

## 変わらない点

- 元は claude-dotfiles です。写しは読むための控えで、直すときは claude-dotfiles を直してから写し直します。
- hook とエージェントは、リポジトリに置きません。残した写しは、届いていないエージェント（`role-qa` など）を名前で呼びます。クラウドでは、その工程を自分で行うか、飛ばした旨を PR の本文に書きます。
- 手元の PC では、同じ名前のスキルは `~/.claude/skills` のほうが使われます。写しは Orca の動きを変えません。
- repo の外を指す symlink を作らない決まり（known-issues 031）も残ります。

## 却下案が復活する条件

- Claude Project の役割を広げ、並列の実装や merge も受け持たせると決めたときは、B を選び直します。その前に、クラウドで merge を止める仕組み（GitHub の branch protection など）を用意します。

## 波及

- `.claude/skills/` から 12 個の写しを消しました。
- CLAUDE.md §7.0 の写しの行を書き換えました。
- 写し直しの方法（手で写す / スクリプトにする）は、前の決定と同じく未定です。当面は、claude-dotfiles の残す 9 個を直した日に手で写し直します。
