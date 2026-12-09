---
id: 2026-12-07-copy-shared-skills-into-repo
type: decision
status: answered
asked: 2026-12-07
answered: 2026-12-07
chat: main
answer: A
topics: [harness, skills, portability, shared-rules, cloud]
refs: ["CLAUDE.md §7.0", "https://github.com/sunbreak-pro/life-editor/pull/2977"]
supersedes: ["2026-11-15-use-shared-tools-on-dotfiles-pcs"]
superseded-by: ["2026-12-09-narrow-skill-copies-to-ui-role"]
implemented-by: []
promoted-to: null
---

# 共通のスキルを、リポジトリにも写して置くか

## 背景

- **何が起きているか。** Claude Projects（クラウドのセッション）でも共通のスキルを使えるように、こうだいさんが claude-dotfiles の `claude/skills/` を life-editor の `.claude/skills/` に作るよう頼みました。2026-11-15 の決定は、`merge-round`・`worktree-policy`・`issue-dispatch`・`issue-workflow` をリポジトリに置かないと決めていたので、頼みと食い違いました。
- **なぜ決める必要があるか。** 写しを置いたまま決まりの文面を残すと、あとのセッションがどちらに従うか迷います。
- **推奨と根拠。** 決まりを改めて全部置く案を推奨しました。クラウドでも同じ手順書を読めることが今回の目的だからです。

## 選択肢と裁定

- A: 決まりを改めて全部置く（**採用** — ユーザー回答 2026-12-07）。claude-dotfiles の `claude/skills/` の全スキルを、実体ファイルの写しとして `.claude/skills/` に置きます。
- B: 4 つ（`merge-round`・`worktree-policy`・`issue-dispatch`・`issue-workflow`）を除いて置く（却下）。クラウドでそれらの手順書が読めないままになるためです。
- C: 決まりの文面を直さずに置く（却下）。文面と実態が食い違うためです。

## 変わらない点

- 元は claude-dotfiles です。リポジトリの写しは読むための控えで、直すときは claude-dotfiles を直してから写し直します。
- hook はリポジトリに置きません。claude-dotfiles の無い PC・クラウドのセッションでは、commit・起票・merge を止める hook は動かず、`permissions.deny` だけが残ります。手元の PC では、これまでどおり `install.mjs` を流します。
- repo の外を指す symlink を作らない決まり（known-issues 031）も残ります。

## 波及

- 写しのスクリプトは `~/.claude/skills/...` のパスで書かれているので、クラウドでは `.claude/skills/...` に読み替えて呼びます。`~/.claude/agents` のエージェントは写していません。
- 2026-11-15 の B を却下した理由（同じ名前の写しとの食い違い）は残るので、写し直しの手順を決めるまでは、claude-dotfiles を直した日に手で写し直します。
