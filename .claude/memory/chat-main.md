# MEMORY (chat-main)

## 進行中

### 🔧 残りの Issue の片付けと、配布のあとの確認（着手日: 2026-12-14）

**対象**: GitHub Issues（2026-12-14 の夕方に open は 53 件）・公開 Web・`.claude/memory/`・`.claude/skills/session-loader/SKILL.md`
**計画書**: なし。報告書は `.claude/docs/reports/2026-12-14-open-issues-and-context-load.html`（https://claude.ai/artifact/AiBTv3T3QoLrATWzfZNkyu）。決定の記録は `decisions/2026-12-14-memo-diet-deploy-close-and-routine-prs.md`

- 前回: open の 64 件を区分に分けて報告書にし、main（7403f4cf）を公開 Web に配った（Cloudflare の版 d0b273fc）。完了条件と PR を照らして 9 件、配った版の確認で 3 件（#2924 #2934 #2908）を閉じた。詳細 = history 2026-12-14 (2) と (3)
- 現在（2026-12-14 の夜）: 道具を呼ぶ確認と画面の確認で 3 件を閉じた（#2961 = 本番のスマホ用の MCP で 4 通り、#3043 = ビルドした MCP で読んで書き戻し、#2927 = タグの見出しとの見比べと 390px の枠）。編集画面に折りたたみのノードを足す直し（#3059 = PR #3097）と、CLAUDE.md の冒頭の書き換え（#3089 = PR #3090、Issue は close）を main に入れた（1fa440df）。#3059 は merge の前に dev server で確かめたが、公開 Web には未配布で、本番の編集画面は折りたたみ入りの本文を今も空で開く。殻の記述の直し（#2790 = PR #3098）は別の目での確認と手元の全体確認が緑で、承認が要るファイル（`.claude/issue-workflow.md`・`.github/workflows/ci.yml`）を含むので、こうだいさんの承認を待って open。後追いを 2 件起票した（#3099 = 折りたたみのキーボードと読み上げ、#3100 = 殻の記述の残り。#3098 のあと）
- 次: (1) main（1fa440df）を公開 Web に配る。未配布の画面の変更は #3097 の 1 本だけ。配ったら、本番で MCP の書いた折りたたみ入りのノートを 1 件開いて #3059 を閉じる。(2) PR #3098 は、承認が出たら merge-round で入れて #2790 を閉じる（回は 2 時間で切れるので、切れていたら plan から）。(3) 配った版で残る確認は #2925（タグの並びを横に送っても引き出しが閉じない）で、指の動きが要るので、こうだいさんの iPhone の確認に回す。(4) 直しがまだ無い後追いは 11 件（#3084 #3079 #3076 #3065 #3063 #3054 #3053 #3051 #3048 と、新しい #3099 #3100）。(5) 12/14 の定時の報告の PR #3091 は open。残る指摘は、朝刊の計画書（`2026-11-16-morning-briefing-on-api-credits.md`）の手順 15 の集計と、`2026-10-21-offline-cache.md` を SUPERSEDED にして archive へ移すこと。(6) ゴミ箱の確認用のデータ（題が `zz-check` で始まる）は、こうだいさんが 2026-12-14 に「このまま残す」と決めたので消さない。今回の確認でも、繰り返し 1 件・予定 3 件・ノート 2 件が増えた。(7) 編集の画面の説明文（`scheduleScreen` の `seriesEditHint`）に、繰り返しの変更と「なし」でも 3 択を聞くことが書かれていない。Issue は立てていない。(8) 画面から折りたたみを新しく作る入口（「/」のメニュー）は無い。作るかは未決。(9) スマホ用の MCP の Worker は 12/09 の版のままで、#3043 の直し（PR #3058）は Worker にはまだ出ていない。(10) 振り分けのラベルの無い Issue の指摘は、宛先の担当がどれも動いていないので手を付けていない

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

- [chat-main] **編集画面に折りたたみのノードを足す** ✅（2026-12-14）— #3059 = PR #3097。配布と本番の確認が残る。詳細 = history 2026-12-14 (4)
- [chat-main] **タイムチャートの「期間を過ぎた」帯を斜めの縞にする** ✅（2026-12-14）— #3074 = PR #3087。詳細 = history 2026-12-14
- [chat-main] **毎回読む分の削減** ✅（2026-12-13）— PR #3028 で 29,764 tok から 24,415 tok。詳細 = history 2026-12-13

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
- CLAUDE.md を軽くする計画（`docs/vision/plans/2026-12-12-claude-md-offload.md`）。手順 1 の PR #3090 は 2026-12-14 に main に入った。残りは 8 手順。別の目での確認が残した範囲の外の指摘（CLAUDE.md の 25・26・28・97・149 行の「移行 SSOT」の語、手順 1 の完了条件の文）は #3089 のコメントにある
- 2026-12-14 より前の進行中の節の原文は、history 2026-12-14 (2) の付録にある
