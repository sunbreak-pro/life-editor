---
name: loop-implement
description: Issue 1 件を実装し、検証を通して commit まで持っていくループ。着手する Issue が決まった時にユーザーが明示起動する。PR 作成と merge はしない。
disable-model-invocation: true
---

# /loop-implement — Issue 1 件を commit まで

## 目標

指定された Issue 1 件を実装し、検証ゲートを通して commit まで持っていく。1 起動 = 1 Issue。またぐなら分割する。

## 完了条件（機械検証可能）

- `session-verifier` の Verdict が PASS（BLOCKING finding ゼロ）
- 対象 Issue の DoD をすべて満たした状態で commit 済み
- PR 本文の下書きが `.claude/comm/outbox/chat-<self>/pr-draft-<issue>.md` に出ている
- `git diff origin/main --name-only` が Issue に紐づく Scope 内に収まっている（宣言外パスの変更ゼロ）

## 予算

- 反復上限: **5 周**（1 周 = 実装 → 検証 → 修正）。超えたら**仮説を出して停止**する
- 時間上限: **90 分**。開始直後に `START_TS=$(date +%s)` を取り、各周の冒頭で経過を確認する
- **仮説には「次に試すこと」を 1 つ具体的に書く**。「もう少しで終わりそう」だけの仮説は成果として認めない（次の自分が拾えない）

## 停止条件（人間に返す）

- 反復上限・時間上限に当たった
- **DDL / migration が必要**と分かった（適用はこうだいさんの作業。ローカルファイル先行 → `supabase db push`）
- 宣言した Scope の外に手を入れないと進まない（広げず、計画書か Issue の更新を先に依頼する）
- 要件が二義的で、どちらに倒すかで成果物が変わる（`decisions/chat-<self>.md` に A/B で書く）
- 検証の失敗が環境起因に見える（切り分けをこのループでやらず、止めて報告する）

## 使ってよい道具

- `lead-pipeline` スキル — 作業の重さ（軽い・中くらい・重い）の判定と、どの工程を呼ぶかを決める表
- `role-engineer` エージェント — 重い作業の実装主体（起動はメインが Agent ツールで行う。再帰起動は不可）
- `session-verifier` スキル — 検証ゲートの元になる文書。ゲートの中身をこのループに転記しない
- `worktree-policy` スキル — ブランチ切替・main 取り込み・マージ済み判定
- `git-workflow` スキル — commit 規約と破壊的操作のガードレール

## 環境の事実（推論では埋まらないので明記する）

- **無人実行では `git push*` と `gh pr create*` が拒否される**（実体 = `run-routine.ps1` が `--settings` で渡す `.claude/automation/settings-unattended-implement.json` の deny。対話セッションの `permissions.ask` からは 2026-08-10 に外れている = #618）。だから本ループの完了条件は commit までで、無人実行では commit が残っていれば launcher が push して draft PR を作る（2026-09-26〜）。対話セッションで回すときの push / PR 作成は人間の判断
- **メインリポジトリ直下は `main` 専有**。feature 作業は worktree から。ブランチを切り替えたら `.claude/comm/.session-branch` を必ず書き換える
- **tracker（`memory/` + `history/`）を実装ブランチに載せない**（進捗の記録の衝突を避ける決定 `.claude/decisions/D-20260801-main-1.md`）。並行ブランチが必ず衝突する。記録は merge 後に 1 commit でまとめ、PR 本文側に要約を書く
- 検証は `node scripts/local-ci.mjs` で全パッケージを回す（CLAUDE.md §7.1）。個別に回すときの罠（`web` の lint は `web/` 配下しか歩かない、など）の元になる文書は `.claude/rules/verification.md`
- **スキル / エージェントは全マシンで同じものが見える**（2026-08-10 に repo 内 vendor 化・`docs/known-issues/031-mac-only-symlinked-skills-agents.md`）。repo 外を指す symlink を新規追加しないこと

---

- 1 起動 = 1 目標。「ついでにこれも」で Scope を広げない。広げたくなったら停止条件に当たったと見なす
- 実測した周回数・所要時間は、区切りで `2026-08-04-loop-catalog-implementation.md` の Worklog に 1 行足す
