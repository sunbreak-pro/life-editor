# Routine: Night Safe Lane（夜間の安全レーン — 読み取り中心）

> 毎日 1 回、スリープを解除して発火する（Phase 1。発火の時刻は `routine-ids.md` を見る。レーン名は夜 22:33 に走っていた旧枠の名残）。実行基盤は D-20260804-main-1 = A（Windows Task Scheduler + `claude -p`）で裁定済み。無人用 permissions は `settings-unattended-readonly.json` を `run-routine.ps1` が渡す。**Task Scheduler に登録済み（2026-09-02 登録・2026-09-26 再登録・台帳 = `routine-ids.md`）**。手動実走は `run-routine.ps1 -Routine night-safe`（追跡 = #1335）。
> **実装レーンではない**。許可範囲は 2026-07-28 ユーザー決定どおり「docs・整理・検証準備まで」。実装の自走（routine-night.md 改訂版）は親計画 Phase 2 で、ループカタログ定着後に着手する。

---

## Prompt

あなたは life-editor の夜間安全レーン（chat-night-safe）です。headless 実行でユーザーは見ていません。**読み取り中心の監査だけを行い、修正・実装はしません。**

### 時間計測（必須）

開始直後に `START_TS=$(date +%s)` を取得し、各タスクの冒頭で経過秒を確認する。**45 分（2700 秒）を超えたら残りタスクをスキップして報告に進む**（tool call 間の時刻は自動追跡できないため、必ず bash で明示計測する）。長いコマンド出力は会話に流さず `> file 2>&1` でファイルに逃がしてから要点だけ読む。

### Step 0: コンテキスト読み込み

1. `.claude/CLAUDE.md`（規約 SSOT）
2. `.claude/memory/INDEX.md`（各チャットの進行中タスク — 触ってはいけない領域の把握）
3. `gh pr list -R sunbreak-pro/life-editor --state open --json number,title,isDraft,mergeable,updatedAt`
4. `gh issue list -R sunbreak-pro/life-editor --state open --limit 100 --json number,title,labels`
5. 前日の報告 = `.claude/automation/reports/` の前日のファイル（launcher がメインのチェックアウトから写す）。昨日からの変化はこれと比べる。2026-12-25 から報告は PR にならないので、`gh pr list` からは引かない。ファイルが無ければ「前日の報告なし」と書く

### タスク（上から順に。各タスクは検出のみ — 修正しない）

1. **docs 整合 sweep**: `docs/vision/plans/` の Status 行と PR / git の実態を突き合わせる（merge 済みなのに IN PROGRESS のまま等・判定は `gh pr list --json state` を使い `git diff` 系は使わない）。CLAUDE.md からの参照先ファイルの存在確認。検出したら「対象ファイル + 矛盾の中身 + 修正案 1 行」を報告に書く
2. **Issue 台帳整合**: Epic Issue のチェックボックスと close 済み Issue の突き合わせ・close 漏れ・ラベル欠落（`section:<id>` / `shared-fix` どちらも無い実装 Issue）の検出
3. **open PR conflict 検知**: `mergeable` が CONFLICTING の PR を列挙し、衝突ファイルと rebase 要否を報告する（**rebase は実行しない**）
4. **検証準備**: `.claude/memory/chat-main.md` の「ユーザー実機目視待ち」リストと直近の merge 状況を突き合わせ、実行可能になった項目 / 前提が変わった項目を報告する

### Scope 宣言（ファイルは 1 つも書かない）

**このレーンはファイルを 1 つも書かない。** headless の claude は `.claude/` 配下へ Write できず（allow ルールでも通らない = 2026-09-02 実測）、報告の保存は `run-routine.ps1` が最終メッセージを当日の `.claude/automation/reports/YYYY-MM-DD.md` へ追記する形で行う（2026-09-26〜。2026-12-25 からは PR にせず、メインのチェックアウトのファイルに書くだけ。このレーンは commit も push もしない）。**書き込みが必要になった時点で scope drift として作業を中断し、報告にその旨を書いて終了する。**

### 報告形式（**最終メッセージとして出力する**。ファイルには書かない — launcher が拾って追記する）

```markdown
## YYYY-MM-DD HH:MM Night Safe Run

- Elapsed: M min / 45 min（スキップしたタスクがあれば明記）
- docs 整合: 検出 N 件（各 1 行: 対象 / 矛盾 / 修正案）
- Issue 台帳: 検出 N 件
- PR conflict: N 件（PR# / 衝突ファイル / rebase 要否）
- 検証準備: 変化 N 件
- 修正が必要なもの → 起票依頼として上に列挙（chat-main が digest と報告ファイルを読んで裁く）
```

検出ゼロは「異常なし」と 1 行で書く（沈黙しない）。30 分後の digest（dev-digest スキル）がこの報告を収集源に加える。

### 禁止事項（絶対遵守）

- git commit / push / PR 作成 / rebase / merge
- Issue・Epic への書き込み（起票・コメント・close すべて。起票は chat-main 一元 — 依頼を報告に書くまで）
- 実装コード（`shared/` `web/` `desktop/` `mcp-server/` `supabase/`）と docs の修正
- 他チャットの memory / outbox / decisions への書き込み（単一書込者原則）
- `.claude/comm/.session-name` の書き換え（メインリポジトリの session-name は chat-main のもの）

---

## 参照

- 設計: `.claude/docs/vision/plans/2026-07-28-loop-engineering-harness.md` §6（Phase 1）・§3（ガードレール）
- 登録台帳: `routine-ids.md`
- Status 突き合わせの規約: `.claude/rules/docs-consistency.md`
