---
name: lead-pipeline
description: 外来の実装タスクを作業の重さ（軽い・中くらい・重い）で分け、必要工程だけをメインチャットから一気通貫で進めるプレイブック（ultracode 検出時は references/ultracode-mode.md の並列の進め方へ切替）。質問・調査・雑談では使わない。Triggers include "実装して", "作って", "機能追加", "直して", "修正", "implement", "fix", "refactor", "一気通貫", "ultracode".
---

# Lead Pipeline — 実装タスクの進め方の表

メインチャットが現場監督。サブエージェントは他のサブエージェントを起動できないので、全工程の起動と統合はメインが行う。監督は指示を出して待つ人ではなく、**自分も手を動かして**、作業員（サブエージェント）の報告が届いたら統合する。

## 作業の重さの判定（最初にこれ）

軽い・中くらい・重いの目安の元は `docs/development-flow.md` の「作業の重さと計画書」である。ここには、重さごとに使うスキルとエージェントの順を書く。

| 重さ           | 工程                                                           |
| --------------- | -------------------------------------------------------------- |
| **軽い**       | 1 行のスコープ宣言 → 実装して終了（merge まで進めるなら role-qa） |
| **中くらい**   | スコープ宣言 → 計画書 → 実装 → session-verifier → task-tracker |
| **重い**       | 下記フルチェーン                                               |

`ultracode` キーワードがあれば重さの判定を省いて `references/ultracode-mode.md`（並列最大化）へ。

## 中くらいの作業

0. **スコープ宣言** — 「触るファイル / 完了条件 / 触らないもの」を 1〜3 行チャットに書く。外に手を出したくなったら直さず報告へ回す
0.5 **計画書** — `code-plan-editor` で計画書を書いてから実装に入る。書き手の決まりは `docs/development-flow.md` の「役とモデル」に従う。計画書は 4 の task-tracker (END) が archive に移す
1. 実装（コードを書く部分は role-engineer に任せる。1 ファイルの小さな直しだけはメインが直接書く。並列に割れるなら、その部分だけ role-engineer を並べる）
2. **session-verifier** — 型 / lint / test / プロジェクト固有規約。失敗したら止めて修正
3. **playwright-ui-verifier** — UI に見える変更のみ。実ブラウザで runtime 検証。BLOCKING はメインが修正して再検証
3.5 **role-qa** — merge まで進めるときだけ。別コンテキストで確かめ、Blocking ゼロまで 1 に戻す（merge の条件の 1 つ）
4. **task-tracker (END)** — 検証が緑になったらそのまま実行する。ユーザー確認も PR の merge も待たない
5. PR と merge は `docs/development-flow.md` の「PR」「merge」に従う。コマンドは git-workflow

## 重い作業

```
0. task-tracker (START)          ← 並行チャットの競合チェック込み
1. role-pm                       ← 要件分解・スコープ・並列 unit 分割表。仮定は置いて進める
1.5 code-plan-editor             ← role-pm の分割表を計画書にする（書くのはメイン）
2. role-engineer × unit          ← 互いに素な unit は 1 メッセージで並列起動。メインも 1 unit を担当する
3. session-verifier              ← メインが 1 回だけ回す統合検証。失敗 unit だけ修正サイクル
3.5 playwright-ui-verifier       ← UI に見える変更のみ（同時 1 体まで）
4. role-qa                       ← 別コンテキストで監査（判定役は 1 体だけ）。Blocking ゼロまで 2 に戻す
5. task-tracker (END)            ← 記録 + commit
6. git-workflow                  ← PR と merge。可否は docs/development-flow.md の「merge」の条件
```

- 差分が認証・認可・秘密情報・入力の検証・SQL・外部との通信・OS コマンド・ファイルのパスに触れるときは、role-qa の起動プロンプトにその旨を書き、`~/.claude/skills/code-review/references/security.md` を読ませてセキュリティの観点も判定させる。
- 依存があるのは `role-pm → 計画書 → role-engineer → session-verifier → role-qa` の鎖だけ。それ以外は並列。
- **待たない。** サブエージェントを起動したら、メインは次に自分ができる工程（自分の unit の実装、検証コマンドの準備、報告の下書き）に進む。完了通知が来てから統合する。
- `/goal` `/batch` `/loop` `/schedule` が向いていると判断したら、execution-router に従う（`/loop` `/schedule` は頼まれたときだけ起動し、`/goal` `/batch` はコマンド文字列を提示する）。

## 安全則

- 同時に動かす数と空きメモリの上限は、グローバル CLAUDE.md の「並列で進める」に従う。unit は 2〜5 個で、メインが 1 個持つ。unit が 5 を超えるときは `/batch` に戻す（`execution-router`）。
- サブエージェントから サブエージェントを呼ばない。全起動はメイン。
- 計画書は、品質と、開発と検証の手戻りを減らすために書く。Issue の本文を計画書とみなす条件は `docs/development-flow.md` の「流れの種類ごとの対応」にある。
- 同一ファイルを 2 つの unit に渡さない。競合したら unit を統合して逐次にする。
- session-verifier 失敗時は task-tracker を呼ばず修正へ。role-qa は必ず実装と別コンテキスト。
- commit / PR は branch 保護に従う（main 直 push 禁止）。破壊的 git 操作は実行直前に再確認。

## role-qa が外した判定を記録する

role-qa は最初に、外した判定の記録 `~/.claude/skills/code-review/references/calibration.md` を読んで判定に使う。記録を育てるのはメインで、次の 2 つに当たったら 1 件書き足す。1 件の書き方は calibration.md に従う。

- **見逃し。** 不具合を直す作業で、原因の変更が role-qa の通した PR だったとき。
- **誤判定。** role-qa が Blocking とした指摘を、メインかこうだいさんが「問題ではない」と覆したとき。

role-qa が通したかどうかは、その PR の本文の別の目での確認の欄か、その PR のリポジトリの `.git/merge-round/reviews/<PR 番号>.json`（blocking が 0 の記録）で確かめる。書き足し先は、どのプロジェクトの作業でも claude-dotfiles の main のチェックアウトの `claude/skills/code-review/references/calibration.md`（`~/.claude/skills` のリンク先）である。書き足した変更は、報告書の一覧表の写しと同じく、次の claude-dotfiles の PR に写して入れる。

## role-engineer が外したことを記録する

role-engineer は最初に、外した記録 `~/.claude/skills/session-verifier/references/engineer-misses.md` を読んで実装に使う。記録を育てるのはメインで、role-engineer が書いたコードで次の 3 つに当たったら 1 件書き足す。1 件の書き方は engineer-misses.md に従う。

- **差し戻し。** role-qa が Blocking を出したとき。「問題ではない」と覆した指摘は、上の誤判定として記録する。
- **範囲の外。** メインが、渡した範囲の外の変更を見つけたとき。
- **検証。** 検証を飛ばしたのに理由がないか、ゲート別の結果が丸められていたとき。

書き足し先は、どのプロジェクトの作業でも claude-dotfiles の main のチェックアウトの `claude/skills/session-verifier/references/engineer-misses.md`（`~/.claude/skills` のリンク先）である。PR への写し方は、role-qa の記録と同じにする。

## Worktree Policy（プロジェクトが採用している場合）

プロジェクトの CLAUDE.md に Multi-chat Worktree Policy があれば、重さの判定の前に `git rev-parse --show-toplevel` と `git branch --show-current` を読み、メインリポジトリ上で feature 作業を始めようとしていたら worktree 作成へ誘導する（手順は git-workflow §4。プロジェクト側に worktree スキルがあればそちら）。

## hook

`hooks/pipeline-gate.mjs`（UserPromptSubmit）が実装系キーワードと `ultracode` を検出して、`docs/development-flow.md` と本スキルへのポインタを注入する。hook は注入のみで、判断と起動はメイン。
