# Autonomous Development Routine

> life-editor の半自律運転（定期ルーチン）の SSOT。設計の正本 = [`../docs/vision/plans/2026-07-28-loop-engineering-harness.md`](../docs/vision/plans/2026-07-28-loop-engineering-harness.md)（Loop Engineering ハーネス親計画）。
> 旧 Mac 時代の Cloud Routine（`/schedule`・`trig_` 台帳）前提の設計は退役済み（親計画 Non-goals・2026-08-04 Phase 1 改訂）。旧本文は git 履歴を参照。

---

## ファイル構成

| ファイル                | 用途                                                               | 状態                          |
| ----------------------- | ------------------------------------------------------------------ | ----------------------------- |
| `README.md`             | このファイル。全体構造の入口                                       | 現行                          |
| `routine-digest.md`     | 昼 12:43 JST — 采配ダイジェスト生成（dev-digest スキルの薄い外枠） | **Phase 1・稼働中**（2026-09-02 登録・2026-10-17 時刻変更） |
| `routine-night-safe.md` | 昼 12:13 JST — 読み取り中心の安全レーン（docs / Issue / PR 監査）。名前は旧 22:33 枠の名残  | **Phase 1・稼働中**（2026-09-02 登録・2026-10-17 時刻変更） |
| `run-routine.ps1`       | headless 起動スクリプト（Task Scheduler / 手動の共通入口）。専用 worktree で走らせ、報告をメインのチェックアウトの `reports/` に書く | 現行（2026-12-25 改訂） |
| `register-routines.ps1` | Task Scheduler への登録（スリープ解除つき・何度流しても同じ状態になる） | 現行（2026-09-26 新設） |
| `reports/YYYY-MM-DD.md` | 当日の報告。launcher がメインのチェックアウトに追記する。git 非追跡で、PR にはしない（2026-11-29 までの分だけ追跡済み） | 現行（2026-09-26 新設・2026-12-25 に PR をやめた） |
| `settings-unattended-readonly.json`  | 無人レーンの permissions（digest / night-safe 用・commit も禁止） | 現行 |
| `settings-unattended-implement.json` | 無人レーンの permissions（night 用・commit 可 / push・PR・Issue 禁止） | 現行 |
| `routine-ids.md`        | 定期実行の登録台帳（何が・どこで・いつ動くか）                     | 現行                          |
| `routine-night.md`      | 夜 — 実装レーン（`/loop-implement` の薄い殻。commit までを claude、push と draft PR を launcher が行う） | **Phase 2・未登録**（手動起動のみ） |
| `goals.md`              | 夜のレーンの選定基準（今夜の 1 件をどう選ぶか。一覧は持たない）    | 現行                          |
| `briefing/`             | 毎朝、今日の朝刊を Claude API で書いて `write_briefing` で書き込む（下の「朝刊の自動化」）。`claude -p` ではなく API を直接呼ぶ | 実装済み・**タスク未登録**（2026-11-16 作成。登録は `briefing/register-briefing.ps1`） |
| `routine-morning.md`    | 退役（後継 = `routine-digest.md`）                                 | **退役 — 2026-08-06**         |
| `dev-schedule.md`       | 週次開発スケジュール（schedule-management スキルが管理）           | 休止中（2026-06-21 週を最後に更新なし。本ハーネスとは独立） |

---

## 動作モデル（Phase 1）

```
昼 12:13 JST（PC をスリープから起こす）: routine-night-safe.md
  → 読み取り中心の監査 4 本（docs 整合 / Issue 台帳 / PR conflict / 検証準備）
  → 検出は修正せず、最終メッセージとして出す
  → launcher がメインのチェックアウトの reports/YYYY-MM-DD.md へ追記する（commit・push・PR はしない）

昼 12:43 JST（同上）: routine-digest.md
  → dev-digest スキルの手順で digest 生成
  → 当日の reports/YYYY-MM-DD.md（直前の監査）と前日の reports/ のファイルも収集源に含める
  → launcher が同じ報告ファイルに追記する
  → 控えを .claude/comm/digest/YYYY-MM-DD.md（git 非追跡）にも置く

こうだいさん: digest を読む → 起票依頼は chat-main で裁く（報告の全文はメインのチェックアウトの reports/ にある）
```

**報告ファイルを書くのは launcher であってレーンではない**（2026-09-02 実測）: headless の claude は `.claude/` 配下へ Write できず、allow ルールを足しても通らない。そのため各レーンは報告を**最終メッセージとして出力**し、`run-routine.ps1` が `--output-format json` の `result` を当日の報告ファイルへ追記する。ログも launcher が UTF-8 で保存する（PowerShell の `>` は UTF-16 で書くため）。

**報告はメインのチェックアウトのファイルに残す**（2026-12-25 ユーザー決定。2026-09-26 から報告を日次の PR にしていたが、読まれないまま溜まったのでやめた）: launcher はレーン専用の worktree（`<repos-parent>/workspaces/life-editor/routine`、night は `routine-night`）を毎回 origin/main の detached HEAD へ合わせ、メインのチェックアウトの `reports/` の直近 3 本を worktree へ写してから claude を走らせる。claude が同じ日の前の節と前日の報告を読めるようにするためである。終わったら、最終メッセージをメインのチェックアウトの当日の `reports/YYYY-MM-DD.md` へ追記する。報告のフォルダは `.gitignore` に入っているので、chat-main の `git status` は汚れない。報告が空だった回も `FAILED` の節として報告ファイルに載るので、失敗が黙って消えない。1 回 1 行の実行台帳は `logs/runs.log`（git 非追跡）。

実装の自走（夜 1 Issue → commit まで = `routine-night.md`）は **Phase 2**。文書整備は 2026-08-06 に完了（ループカタログ定着の待ちはユーザー指示で前倒し・試験運用 0 件のまま着手）。**Phase 1 の 2 本（digest / night-safe）は 2026-09-02 に発火を有効化した**（#1335 — 台帳 = `routine-ids.md`）。Phase 2 の `night` は未登録で手動起動のみ。

**claude 自身は commit で止まり、push と draft PR 作成は launcher が行う**（2026-09-26 ユーザー決定「報告を PR にする」— `2026-08-06-autonomous-operation-endpoint.md` §3 第 1 段の push / draft PR 解放を、claude ではなく決定論的な launcher に持たせる形で実施）。merge は引き続き人の手番。**claude 側の抑止は runner 側 settings で担保している** — 2026-08-10 に対話セッション側の `permissions.ask` から `Bash(git push*)` / `Bash(gh pr create*)` を外した（ユーザー裁定 = #618）ため、プロンプトの禁止文だけでは止まらない。`run-routine.ps1` が routine ごとにプロファイルを選び `claude -p --settings` で渡す（2026-09-01 実測: readonly は `git commit` を拒否 / implement は commit 可・`git push` を拒否）。

### 実行基盤（D-20260804-main-1 = A・2026-09-02 登録済み・2026-09-26 スリープ解除つきで再登録）

採用 = **Windows Task Scheduler + `claude -p`（headless）**。2026-09-02〜25 の実測で、06:03 の digest は 24 日中 22 日、22:33 の night-safe は 14 日が PC のスリープ中で発火していなかった（タスクの WakeToRun が False・電源ログにタイマー復帰 0 件）。claude 本体は起動した回はすべて完走していた。そこで夜中を避けて朝 07:13 / 07:43 に PC を起こす設定へ切り替えた（`register-routines.ps1`）。2026-10-17 に、夜に起動しないよう昼 12:13 / 12:43 へ移し、逃した回を追う設定も外した。セッション常駐が不要で、2026-07-16 の朝刊プロトタイプ（2026-11-22 に計画書を削除。git の履歴から読める）で同型を E2E 検証済み。セッション内の CronCreate（scheduled tasks）は**セッション限定・7 日で期限切れ**（2026-08-04 実測）のため、常駐運用にしない限り使わない。

---

## 朝刊の自動化（`briefing/`）

毎朝 05:30 に、今日の朝刊（フォーカスの 1 行と AI のコメント）を書く。計画 = [`../docs/vision/plans/2026-11-16-morning-briefing-on-api-credits.md`](../docs/vision/plans/2026-11-16-morning-briefing-on-api-credits.md)。上の `claude -p` の定期実行とは別の仕組みで、Ultra プランに付く毎月の API クレジットで払う。

- **流れ**: `context.mjs` が MCP の `get_today_context` で材料を取り → `compose.mjs` が Claude API（`claude-sonnet-5-5`・サーバー側の Web 検索つき）を呼んで（検査に落ちたときだけ 1 回作り直す）決まった形の JSON を受け取り → `validate.mjs` が検査し → `briefing.mjs` が `write_briefing` で書く。エージェントではなく、Claude はファイルにもコマンドにも触らない
- **書かない日**: 朝刊が既にある日（こうだいさんが書いた朝刊を含む）、鍵のかかった日、同じ日に書けた印（`%LOCALAPPDATA%\life-briefing\done\<日付>`）がある日
- **鍵**: `%LOCALAPPDATA%\life-briefing\key.bin`（DPAPI）。`run-briefing.ps1` が復号して node のプロセスの環境にだけ渡す。**ユーザー環境変数 `ANTHROPIC_API_KEY` には置かない**（置くと対話型の Claude Code と上の定期実行まで API 払いになる）。しまい直すのは `set-key.ps1`
- **やり直す**: こうだいさんが朝刊を消して書き直したい日は、`%LOCALAPPDATA%\life-briefing\done\<日付>` の印を消してから `run-briefing.ps1 -Date <日付>` を流す。印があると何も書かない
- **既知の穴**: 上書きを避ける判定は日記のコメントの有無（`hasBriefing`）だけで、フォーカスの行は見ない。こうだいさんがフォーカスだけを書いた日に手で再実行すると、その 1 行が置き換わる。05:30 の定時の実行では起きにくい
- **設定**: 話題・学びの題材・モデル・上限は `config.json`。文面の指示は `prompt.md`
- **試す**: `run-briefing.ps1 -DryRun -Date YYYY-MM-DD`（書き込まず、JSON と費用を出す）。ログは `%LOCALAPPDATA%\life-briefing\logs\`（`briefing.log` に結果と費用、`runs.log` に終了コード）
- **テスト**: `cd .claude/automation/briefing && npm ci && node --test`
- **Windows PowerShell から呼ぶとき**: PowerShell 7 の端末から `powershell.exe` を呼ぶと、`PSModulePath` が引き継がれて `ConvertTo-SecureString` を読み込めないことがある。そのときは `pwsh` で直接流すか、`PSModulePath` を外して呼ぶ（タスクスケジューラ経由は影響を受けない）
- **前提**: PC が起きていないと動かない。電源が切れている日は朝刊が出ない（逃した回は追わない）

---

## 安全則

- **権限の二層**（親計画 §6）: 書き込みは acceptEdits で通し、**push / PR 作成は無人レーンでのみ抑止**する（担保は runner 側 settings — 2026-08-10 以降、repo の `permissions.ask` に残るのは `Bash(gh pr merge*)` だけ。#618）。main 保護の deny list は据え置き
- **時間 / 反復上限は bash で明示計測**（cap 設定だけでは信用しない — 親計画 §3 の暴走実例）。超過は失敗ではなく「スキップして報告」
- **ログ・長出力は会話に流さずファイルへ**（`.claude/automation/logs/` — git 非追跡）
- **質問経路は decision キュー / digest の要判断欄のみ**（headless では AskUserQuestion 不可）
- **無人の実行は merge しない**。merge と main への取り込みは POLICY の方針「merge と main への取り込み」（共通の決まり）に従い、chat-main か、issue-workflow の仕上げ役 work-finishers が、対話のセッションで共通の `merge-round` を回して入れる。定時の実行と無人ループには、どの Phase でも載せない
- **`.mcp.json` の `${...}` 参照維持**は共通の hook（`bash-guards.mjs`）が commit 時に機械チェック

---

## 人間の責務

1. **朝**: digest を読む → 要判断に `ANSWERS.md` で答える → 起票依頼を chat-main で裁く
2. **発火の有効化 / 停止**: Task Scheduler の登録・解除（`routine-ids.md` の手順）
3. **方針調整**: ルーチン本文への違和感は直接編集（PR 経由）

---

## 関連

- 設計の正本: `../docs/vision/plans/2026-07-28-loop-engineering-harness.md`
- ループカタログ（Phase 2 の前提）: `../docs/vision/plans/2026-08-04-loop-catalog.md`
- digest 手順の正本: `../skills/dev-digest/SKILL.md`
- CLAUDE.md §7.3 Plan Gate Convention / §7.4 Multi-chat Worktree Policy
