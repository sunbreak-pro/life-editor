# CLAUDE.md — Life Editor

<!--
保守する人向けの注記です。ブロックの HTML コメントは、読み込み時に取り除かれます（公式ドキュメント memory の「How CLAUDE.md files load」）。
- 置くのは「ファイルを読む前の判断に要る行」だけです。特定のパスでだけ要る行は rules/、手順はスキル、経緯は decisions/ に置きます。基準 = docs/vision/claude-md-layering.md
- 大きさの上限は scripts/docs-lint.sh の (h) が見ます。実装の変更と同じ PR で更新します。
- 節の番号は、コードのコメント・スキル・エージェントから参照されています。番号を振り直しません。
-->

Electron + Web + Supabase の個人用ツール。本体は `shared/`、画面は `web/`、殻は `desktop/`、MCP は `mcp-server/`。完成の条件と段階の元は [`2026-05-04-cross-platform-migration.md`](./2026-05-04-cross-platform-migration.md)（以下「移行の計画書」）。

## 0. 記録の場所

- 個数と一覧は、元になる文書 1 か所だけに書き、ほかは参照にする。
- 設計 = `docs/vision/`・要件 = `docs/requirements/`・決定の理由 = [`decisions/`](./decisions/README.md)・障害の知見 = [`docs/known-issues/INDEX.md`](./docs/known-issues/INDEX.md)・終えた計画 = `archive/`

## 1. Vision（詳細 → [`docs/vision/core.md`](./docs/vision/core.md)）

- AI と会話しながら生活を設計・記録・運用するパーソナル OS。**作者本人（macOS + iOS）だけが使う**。リポジトリは公開だが All rights reserved で、配布向けの機能（ツアー・規約・サインアップなど）は消した（[決定](./decisions/2026-11-16-remove-distribution-features.md)）。
- **やらないこと**: 他人への配布 / 組織・共有・権限管理 / 特化専用アプリ / モバイル単独起動 / 現金の支出（Claude API はプランに付くクレジットの範囲だけ = [決定](./decisions/2026-12-02-use-granted-api-credits-in-app.md)）

## 2. Platform

- Desktop = 全機能。スマホ = 閲覧と素早い記録で、公開 Web URL をブラウザで開く（アプリの殻は作らない。画面幅 `useMediaQuery` で出し分ける）。画面別の取捨の元は [`mobile-scope.md`](./docs/requirements/mobile-scope.md)。

## 3. Architecture

- **3.1 DataService 境界（不変式）**: フロントは `getDataService()` 経由でだけデータに触る。コンポーネントからバックエンドを直接呼ばない。
- **3.2 Section**: React Router は使わない。セクションの定義の元は `shared/src/sections.ts`。
- **3.3 Sync**: LWW の基準は `items_meta.updated_at`。詳細は [`rules/data-model.md`](./rules/data-model.md)。

## 4. Data Model

`items_meta` + `<role>_payload` の 2 行分割。規約の元は [`docs/vision/db-conventions.md`](./docs/vision/db-conventions.md)、要点は [`rules/data-model.md`](./rules/data-model.md)（`supabase/`・`shared/src/services/`・`mcp-server/` を触ると読まれる）。Routine は Event の生成テンプレートで、画面には「Event + 繰り返し設定」として見せる。汎用 Database は凍結中。

## 5. AI Integration

MCP の入口は stdio（Desktop）と Cloudflare Worker（スマホ）の 2 本で、ツールの元は `mcp-server/src/remoteTools.ts`。決まりは [`rules/mcp-server.md`](./rules/mcp-server.md)。

## 6. Coding Standards

- `shared/`・`web/` の規約は [`rules/frontend.md`](./rules/frontend.md)。
- 画面が変わる新機能と改修は、計画書を確定する前に試作の Artifact で UI / UX を確かめてもらう（[`rules/design-first-planning.md`](./rules/design-first-planning.md)）。

## 7. Development Workflows

### 7.0 進め方

- 実装の起点は `lead-pipeline` スキル。commit の前に `session-verifier`、作業の区切りで `task-tracker` を通す。
- 中くらいと重い作業は、着手の前に [`rules/human-in-the-loop.md`](./rules/human-in-the-loop.md) を開く。
- **作業場所は 2 つ**（[決定](./decisions/2026-12-09-split-roles-between-orca-and-claude-project.md)）: Orca（手元の PC）は Issue の並列処理・DB の操作・merge・配布。Claude Project（クラウドのスレッド）は UI/UX の評価と微調整だけで、PR を開くところで止まり、merge・起票・DB の変更・tracker の更新をしない。スレッドには hook も `permissions` も効かないので、本ファイルの禁止を文面のとおり守る。
- 過去の記録は `life-editor-record-scout` に探させ、メインで全文を読まない。

### 7.1 検証

PR の前に **`node scripts/local-ci.mjs`** を回す（`ci.yml` を読み、触っていないパッケージも含めて全部回す）。個別に回すときの罠は [`rules/verification.md`](./rules/verification.md)。画面の起動は `cd web && npm run dev`。

jsdom にはレイアウトが無い（座標はすべて 0）ので、座標に依存する入力経路を作らない。

### 7.2 コミットと PR

- `<type>: <subject>`。本文の行を `#` で始めない（git が無警告で捨てる）。`git commit -F` には `--cleanup=verbatim` を付ける。
- **PR 本文は `Refs #N`。`Closes` / `Fixes` / `Resolves` を使わない**（グローバルの決まりよりこちらが優先）。close は実ブラウザの確認と db push のあとに人が行う。
- **1 Issue = 1 ブランチ = 1 PR**。ブランチは `claude/<slug>-<issue>`。
- merge は [`POLICY.md`](./comm/decisions/POLICY.md) と `merge-round` スキルに従う。担当の worktree と無人の実行は merge しない。

### 7.3 計画と DB の変更

- 計画書は [`_TEMPLATE.md`](./docs/vision/plans/_TEMPLATE.md) で書く（Scope・Gate・機械で判定できる完了条件が必須）。
- **DDL はローカルのファイルを先に書き、`supabase db push` はユーザーが打つ。MCP の `apply_migration` は使わない。**
- **反映済みのマイグレーションは、空白やコメントも含めて編集しない。** 直すときは次の番号で足す。

### 7.4 Multi-chat Worktree Policy（worktree に触る前に `worktree-policy` スキルを開く）

1 チャット = 1 worktree で、ブランチは課題ごとに切り替える。

- リポジトリ直下は chat-main 専有で `main` のみ。`git checkout <feature>` 禁止。
- worktree は `../workspaces/life-editor/<slug>/` に絶対パスで作る。ブランチを切り替えるたびに `.claude/comm/.session-branch` と `.session-name` を書き換える。
- 着手前と PR 前に `node ~/.claude/skills/worktree-policy/scripts/scope-overlap.mjs` を打ち、BLOCK なら直列にする。
- tracker（`memory/`・`history/`）と `comm/outbox/` は実装ブランチに載せず、`chore/tracker-<chat>-YYYYMMDD` に分ける。
- playwright MCP と dev server は chat-main だけが起動する（例外は `work-finishers` の動作確認）。

## 8. 機能の一覧（元 = `docs/requirements/`）

[Tier 1 コア](./docs/requirements/tier-1-core.md) / [Tier 2 補助](./docs/requirements/tier-2-supporting.md) / [Tier 3 実験・凍結](./docs/requirements/tier-3-experimental.md)。機能を足す・消すときは同じ PR で直す。**退役した機能は提案も復活もさせない**: Terminal / File Explorer / Audio・Playlist・Pomodoro / 拡張アプリ / Analytics / Connect の力学グラフ。

## 9. 文書と課題（元 = [`docs-workflow`](./skills/docs-workflow/SKILL.md) スキル。文書を書く・起票する前に開く）

- 課題は GitHub Issues（`gh -R sunbreak-pro/life-editor`）。**起票は chat-main だけ**で、ほかのチャットは outbox に依頼を書く。life-editor のコードを直しても直らないものは Issue にしない。
- 進捗と履歴は `memory/chat-<self>.md` と `history/chat-<self>.md`（`task-tracker` が書く）。
- **バイナリをリポジトリに置かない。API キーをフロントエンドに書かない。`.mcp.json` のトークンは `${SUPABASE_ACCESS_TOKEN}` などの参照のままにし、平文にしない。**
