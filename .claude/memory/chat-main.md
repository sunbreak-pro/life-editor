# MEMORY (chat-main)

## 進行中

### 🔧 残りの Issue の片付けと、配布のあとの確認（着手日: 2026-12-14）

**対象**: GitHub Issues（2026-12-14 の夕方に open は 53 件）・公開 Web・`.claude/memory/`・`.claude/skills/session-loader/SKILL.md`
**計画書**: なし。報告書は `.claude/docs/reports/2026-12-14-open-issues-and-context-load.html`（https://claude.ai/artifact/AiBTv3T3QoLrATWzfZNkyu）。決定の記録は `decisions/2026-12-14-memo-diet-deploy-close-and-routine-prs.md`

- 前回: —
- 現在（2026-12-14）: open の 64 件を区分に分けて報告書にし、4 点の回答（どれも推奨）を受けた。main（7403f4cf）を全体確認 19 / 19 のあと公開 Web に配った（Cloudflare の版 d0b273fc。本番の index の JS は手元のビルドと同じ名前）。完了条件と PR を照らして 9 件を閉じた（#2963 #2903 #2902 #2917 #2918 #2959 #2952 と、親の #2598 #2615）。定時の報告の PR 11 本（11/30〜12/13 の分）を merge せずに閉じた。動いていない担当のメモ 12 個に `> RETIRED:` の行を足し、進捗の索引は 73,396 バイトから約 5,000 バイトになった。開始のスキルが自分のメモだけを読む直し（PR #3092）と記録（PR #3094）は main に入った。12/05 の上の帯の回答を記録し（`decisions/2026-12-05-narrow-header-stays-undo-when-available.md`）、実装を #3093 に起票した。配った版の本番で、確認用のデータ（題が `zz-check` で始まる）を作って 3 件を確かめ、閉じた: #2924 の 6 通りと #2934 の 3 通りは、Desktop（1864px）とスマホ幅（390px の枠）で同じ結果。#2908 は、ボタンが出た瞬間に完了を押して「元に戻す」が効いた
- 次: (1) 配った版で残る確認は 2 件。#2927（「ピン留め」「すべて」の折りたたみ）は広い幅で開閉と見出しの位置を見た。768px 未満と、タグのグループの見出しとの見比べが残る。#2925（タグの並びを横に送っても引き出しが閉じない）は指の動きが要るので、こうだいさんの iPhone の確認に回す。(2) #2961 は道具を実際に呼ぶ確認、#3043 は PR #3058 の確認が残る。(3) 直しがまだ無い後追い 10 件（#3084 #3079 #3076 #3065 #3063 #3059 #3054 #3053 #3051 #3048）。重要度が important なのは #3059。#2790 は着手できる。(4) 12/14 の定時の報告の PR #3091 は open。残る指摘は、朝刊の計画書（`2026-11-16-morning-briefing-on-api-credits.md`）の手順 15 の集計と、`2026-10-21-offline-cache.md` を SUPERSEDED にして archive へ移すこと。後者は移行の文書が指しているので PR #3090 のあとにする。(5) ゴミ箱に、確認用のデータ（題が `zz-check` で始まる予定・繰り返し・Todo・目標）が 300 件ほど残っている（件数は推定）。こうだいさんが 2026-12-14 にチャットの選択式の質問で「このまま残す」と決めたので、消さない。(6) 編集の画面の説明文（`scheduleScreen` の `seriesEditHint`）に、繰り返しの変更と「なし」でも 3 択を聞くことが書かれていない。#2924 のコメントに書いただけで、Issue は立てていない。(7) 振り分けのラベルの無い Issue の指摘は、宛先の担当がどれも動いていないので手を付けていない

### 🔧 アプリの中から Claude を呼ぶ土台と、チャット専用のセクション（Issue #2955 #2983 #2984）（着手日: 2026-12-01）

**対象**: `mcp-server/src/worker.ts`・`mcp-server/src/ai/`・`mcp-server/scripts/measure-chat.mjs`・`shared/src/components/chat/`・`web/src/chat/`
**計画書**: `.claude/docs/vision/plans/2026-12-02-in-app-claude-foundation.md`（手順 5 まで済み。次は手順 8 の配布と手順 9 の実測）

- 前回: 土台の PR #2996 が main に入った（2026-12-09）。Worker に `POST /app/chat` が足された
- 現在（2026-12-14）: 本番の Worker にチャットの入口はまだ無い。こうだいさんの `cd mcp-server && npm run deploy` を待っている。API キーの登録は済み
- 次: 配布のあと、`measure-chat.mjs` で 3 往復を実測し、繰り返しの上限と会話の記録の上限を決めて計画書の Worklog に書く。そのあとチャットの画面 #2983 に着手する。期日は 12/20 の締めで、書き込みの確認 #2984 が収まらない見込みになったら、範囲を自分で削らずに聞く

### 🔧 予定の右の欄とタイムチャート（Claude Project から起票された 13 件の残り）（着手日: 2026-12-11）

**対象**: `shared/src/components/schedule/`・`shared/src/components/timechart/`・`web/src/schedule/`・試作の Artifact（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu）
**計画書**: `.claude/docs/vision/plans/2026-12-13-schedule-side-column.md` と `2026-12-13-schedule-timechart.md`（どちらも IN PROGRESS）

- 前回: 右の欄の作り替えとタイムチャートの 5 本を main に入れ、書き込みの通り道を確認用のデータで確かめた（2026-12-13）
- 現在（2026-12-14）: 期間を過ぎた帯の縞（#3074 = PR #3087）まで main に入り、12/14 の配布で本番に出た。2 本の計画書は、こうだいさんの目視（Desktop と iPhone）が残るので IN PROGRESS のまま
- 次: 止めている 4 件 = #3004（決めることが 2 点。区切りなしの目標の持ち方は DB の変更が要る）・#3005（#3004 のあと）・#3002 と #3013（試作が先）。試作の Artifact に、右の欄の新しい形とタイムチャートの実装の形を写し、採らなかった上の帯の 3 案を外す。見ていないのは、スマホ幅でのタイムチャートの書き込みと、つながりの木の期間の表示

## 直近の完了

- [chat-main] **タイムチャートの「期間を過ぎた」帯を斜めの縞にする** ✅（2026-12-14）— #3074 = PR #3087。詳細 = history 2026-12-14
- [chat-main] **毎回読む分の削減** ✅（2026-12-13）— PR #3028 で 29,764 tok から 24,415 tok。詳細 = history 2026-12-13
- [chat-main] **共通のハーネスの取り込み** ✅（2026-11-16）— #2715 は close 済み。詳細 = history 2026-11-16

## 予定

### こうだいさんの作業（Claude Code は実行できない）

- **スマホ用の MCP の Worker を配る**（`cd mcp-server && npm run deploy`）。#2955 の実測と #2983 が待っている
- **iPhone の実機で見る**（画面の「再読み込み」を押してから）。ノートの引き出しの一番下の隙間（#2966 #2928 #2940）、ヘッダー行（#2978）、Todo の行の長押し、タイムチャートの帯の横のドラッグ、URL バーの出入り・編集シートの上端・キーボードの裏のカーソルの 3 点
- **Windows 実機で、実アカウントのログインと Todo の追加・編集・削除を確かめる**。Desktop 配布の計画書（`plans/2026-08-30-desktop-app-packaging.md`）の最後の 1 項目
- **各端末の送信待ちの箱を確かめる**（#2762 の前提）
- **Release の下書き `desktop-v0.1.0` を消すか決める**
- **ローカルブランチ約 349 本と、`workspaces/life-editor/` の直下の作業ログ約 130 個を片付ける**。消してよい一覧は `finished-work` スキルで Claude Code が出す

### Claude Code の作業

- 期日までにやる分は、計画書 `docs/vision/plans/2026-11-16-completion-scope-and-schedule.md`（#2714）の週ごとの予定で進める。12/21〜12/30 は目視の週（#2361 の一覧）
- CLAUDE.md を軽くする計画（`docs/vision/plans/2026-12-12-claude-md-offload.md`）。手順 1 の PR #3090 が merge 待ちで、残りは 8 手順
- 2026-12-14 より前の進行中の節の原文は、history 2026-12-14 (2) の付録にある
