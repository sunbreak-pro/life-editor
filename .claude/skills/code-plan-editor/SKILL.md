---
name: code-plan-editor
description: 実装の計画書を書いて保存し、進捗を追う。既存の計画書を先に探し、プロジェクトのテンプレートを優先する。機械で判定できる完了条件があれば /goal 用のコマンドも添える。Triggers include 「計画を立てて」「計画書にして」「プランを書いて」「段取りを決めて」「Steps に分けて」「実装計画」「計画の続き」, "plan", "implementation plan".
---

# code-plan-editor

計画書を Markdown ファイルとして書いて保存し、進捗を追う。完了時の archive は `task-tracker`（END フロー）に渡す。

## Path Resolution

計画書の置き場の決まりは、この節が元になる文書である。ほかのスキル（`task-tracker` など）は、この節を指す。

- **Plan dir**: プロジェクトの設定（`.claude/issue-workflow.md` の `## 設定値`）の `plansDir`。設定ファイルが無いか、項目が無いプロジェクトでは、標準の置き場（`docs/document-map.md` の「プロジェクトの置き場の標準」の表の「計画書」の行）。無ければ作る。`.claude/` 直下には置かない。
- **Archive dir**: 同じ設定の `plansArchiveDir`。無ければ、同じ表の「終えた計画書」の行。無ければ作る。
- **値の読み方**: `node ~/.claude/skills/issue-workflow/scripts/profile.mjs <プロジェクトのフォルダ>` が、設定の値か標準の値を絶対パスにして出す（出力の `values.plansDir` と `values.plansArchiveDir`）。
- **Template**: plan dir に `_TEMPLATE.md` があればそれが正（節構成 / Status 語彙 / Scope・Gate の必須項目に従う）。無ければ本スキルの `references/plan-template.md`。プロジェクトの `_TEMPLATE.md` を内蔵テンプレで上書きしない。
- **claude-dotfiles の例外**: このリポジトリの `.claude/` には作業の記録（MEMORY.md・HISTORY.md）だけを置き、文書は `claude/docs/` に置いている。計画書は `claude/docs/plans/`、archive は `claude/docs/plans/archive/` に置く（標準の表の claude-dotfiles の列と同じ）。`harness-reflect` の記録先も同じ。

## Workflow

### 0. 既存の計画を探す

1. plan dir の `IN PROGRESS` と archive の関連計画を走査し、既存があれば「再開するか新規か」を判断する（再開ならそれを読んで 2 へ）
2. task-tracker の memory で関連する進行中タスクを確認し、あれば新計画をそのタスクに紐づける

### 1. 書く

1. 材料は会話の内容と、読んだコード。Plan mode を使っていたら `~/.claude/plans/` の直近 5 分のファイルも取り込む
2. テンプレートの節構成（Context / 検討した代替案 / Scope / Steps / Files / Verification）で書く。欠けている節は補い、補った節を報告する
3. `<plan-dir>/YYYY-MM-DD-<slug>.md` に保存し（slug は小文字ハイフン 50 字以内）、パスを報告する
4. Verification に機械で判定できる完了条件（テストが通る、lint が 0 件、など）があれば、`/goal` に貼るコマンド文字列を報告に添える（書き方は `execution-router`）
5. task-tracker への登録を提案する

### 2. 進捗更新

実装に応じて `[ ]` → `[x]`。実際に終えたものだけ更新する。やらないと決めた項目は `[-]` にして、同じ行に理由を書く。全部終わったら task-tracker（END）へ渡す。archive・Status 更新・乖離レビューの記入は task-tracker の仕事で、本スキルは行わない。

### 3. 終わったかどうかの判定

計画書が終わったかどうかは、ここの決まりだけで決める。`task-tracker` とテンプレートは、この節を指す。

- **COMPLETED**: Steps と Verification のチェック欄が、すべて `[x]` か、理由つきの `[-]` になった。
- **SUPERSEDED**: 別の計画書か決定の記録に置き換えられた。置き換えた先のパスを Status の行に書く。
- archive dir へ移すのは、この 2 つだけにする。Draft・IN PROGRESS・BLOCKED・DEFERRED は plan dir に残す。
- Status の行は、状態の 1 語と、かっこの中の 1 文（100 字まで）にする。経過は `## Worklog` の節に書く。Status の行に経過を書き足すと、読む人が今の状態を探せなくなるためである。

## Rules

- 保存先は常に、Path Resolution で決めたプロジェクトの中のフォルダ。グローバル `~/.claude/` には書かない
- 取り込んだ手順とファイル一覧は忠実に保つ（要約で落とさない）
- ファイル移動は `mv`（Bash）
- 計画書は、メインか `sonnet` 以上のサブエージェントが書く。`haiku` には書かせない（元は `docs/development-flow.md` の「役とモデル」）。計画の質が、実装と検証の手戻りの量を決めるためである
