---
paths:
  - ".claude/settings.json"
  - ".claude/skills/**"
  - ".claude/agents/**"
  - ".claude/rules/**"
---

# ハーネスの置き場

- **共通の道具の元は claude-dotfiles**: リポジトリに置く写しは `html-report`・`report-answers`・`visual-inspect` だけです。直すときは元を直してから写し直します（[報告書の分だけを残す決定](../decisions/2026-12-09-keep-only-report-skill-copies.md)）。写しの中の `~/.claude/skills/` は、クラウドでは `.claude/skills/` に読み替えます。claude-dotfiles の無い PC と clone では、先にその `install.mjs` を流します。
- **プロジェクト固有のスキルとエージェントの実体は、リポジトリの中に置く**: `.claude/skills/` と `.claude/agents/` に、リポジトリの外を指す symlink を作りません（[known-issues 031](../docs/known-issues/031-mac-only-symlinked-skills-agents.md)）。
- **hook はこのリポジトリに置かない**: claude-dotfiles の `project-session-start.mjs`（SessionStart）と `bash-guards.mjs`（PreToolUse の Bash）を使います。`bash-guards.mjs` は、`.mcp.json` のトークンの平文・生成物 `INDEX.md` の commit・tracker と実装の同梱（逃がし道は `[tracker-ok]`）・main 以外の起票・条件の欠けた merge を止めます。どちらも `.claude/issue-workflow.md` の設定値を main の checkout から読みます。`.claude/settings.json` に残す hook は `records.mjs index` の 1 本だけです。
