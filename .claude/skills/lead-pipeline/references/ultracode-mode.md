# ultracode モード — Workflow で役を並べる進め方

`ultracode` はユーザーがプロンプトに含めるオプトインの語で、Claude Code 本体も同じ語に反応して、そのターンを Workflow（台本を書いて複数のエージェントを動かす機能）で進める。そこで役割を分ける。手段は本体の Workflow が持ち、台本の書き方はハーネスの決まりに従う。セッション全体で続ける `/effort ultracode` がオンのときも、台本の書き方は同じである。検出したターンは作業の重さの判定を省いて重い作業として扱う。安全則は lead-pipeline 本文に従う。

## 発動と非対象

- 発動: プロンプトに `ultracode` がある（`pipeline-gate.mjs` が注入）。または、重量級で並列分解が効くとメインが判断した。このときは採用を提案して待たない。メインが採用を決め、理由を報告に書く
- Workflow を起動するのは、本体の合図（ultracode を知らせる system のメッセージ）が届いたときだけにする。本体は、ユーザーが頼んだときだけ Workflow を使えるためである。語がなくメインが採用を決めたときと、語があっても合図が届いていないときは、下の段の並びを Agent ツールで進める。`agentType` は `subagent_type` と読み替え、並列の段は 1 メッセージで複数起動する。モデルの別名と同時に動かす数の上限は同じである
- 質問・調査のみに付いていたら偵察の段だけ実施して報告
- 語に触れただけの依頼（`ultracode` の設定を直すなど）では使わず、作業の重さを決めて進める
- 並列分解が効かない依存鎖のタスクは lead-pipeline の重い作業（逐次）へ

## 台本の書き方

- 起動の前に `execution-router` の「Workflow を回す前」を済ませる（エージェント数とモデルの書き出し）。
- `agent()` の全部に `model` を付ける。本体の案内は省くのを既定にしているが、ハーネスの決まりを優先する。値は `docs/development-flow.md` の「役の表」の別名にする。役の定義は `agentType` で指す。
- 同時に動かす数は、グローバル CLAUDE.md の「並列で進める」の上限（全体の数・テストを回す役の数・空きメモリ）に、台本の側で絞る。本体のランタイムの上限はこれより大きい。`settings.json` の `workflowSizeGuideline` は規模の目安で、上限ではない。
- コードを書く役とほかの役には、別々の枠を持たせる。理由と配り方は `rules/harness-management.md` と `docs/development-flow.md` の「同時に動かす数の配り方」にある。

## 段の並び

台本は、調べる台本・実装の台本・確認の台本の 3 本に分ける。計画書と統合検証はメインの仕事で、台本の中に置けないためである。段の中は並列、段の間は前段の出力が後段の入力になるときだけ逐次にする。台本が動いている間も、メインは待たずに自分の分を進める。

```
メイン       開始の記録   task-tracker (START)
調べる台本   偵察         agent() ×2〜4。agentType は Explore、model は調べる役の別名（対象領域 / 影響範囲 / 既存実装 / known-issues）。メインは並行して要件の整理を始める
             要件分解     agent() ×1。agentType は role-pm、model は計画する役の別名。偵察の結果を全部渡し、要件分解と unit 分割表を返させる
メイン       計画書       code-plan-editor。role-pm の分割表を計画書にする（重い作業では必須）
実装の台本   実装         agent() × unit。agentType は role-engineer、model はコードを書く役の別名。unit は 2〜5 個で、メインが 1 個を自分で実装する
メイン       統合検証     session-verifier。落ちた unit だけを実装の台本に戻す
確認の台本   画面の確認   agent() ×1。agentType は playwright-ui-verifier、model は確かめる役の別名。UI に見える変更があるときだけ（同時 1 体まで）
             監査         agent() ×1。agentType は role-qa、model は確かめる役の別名。実装と別コンテキストで監査する判定役は 1 体だけ。セキュリティに触れる差分は ~/.claude/skills/code-review/references/security.md も読ませる。Blocking があれば実装の台本に戻す
メイン       終了の記録   task-tracker (END) → git-workflow
```

## unit 分割の基準（要件分解の段で role-pm に課す）

- 分け方の基準の元は `agents/role-pm.md` の「並列実装 unit の分割基準」である。ここには写さない
- 6 以上に割れるなら `/batch`（worktree + PR 分割）の領分なので execution-router に戻す
- 各 unit を PR 化したいなら `/batch`、1 ブランチ 1 PR に統合するなら ultracode
