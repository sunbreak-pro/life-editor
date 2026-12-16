# MEMORY (chat-main)

## 進行中

### 🔧 残りの Issue の片付けと、配布のあとの確認（着手日: 2026-12-14）

**対象**: GitHub Issues（2026-12-15 の夕方に open は 44 件）・公開 Web・`.claude/memory/`
**計画書**: なし。報告書は `.claude/docs/reports/2026-12-14-open-issues-and-context-load.html`（https://claude.ai/artifact/AiBTv3T3QoLrATWzfZNkyu）。決定の記録は `decisions/2026-12-14-memo-diet-deploy-close-and-routine-prs.md`

- 前回: 操作で困る 3 件（#3099 #3076 #3084）を main に入れ、こうだいさんが「今配る」と決めたので公開 Web に配った（2026-12-15、main 15312f21、Cloudflare の版 8a6937ec）。本番で 3 件とも直っていることを確かめた。詳細 = history 2026-12-15 (3) と (4)
- 現在（2026-12-15 の夕方）: 試作のコメントから起票した 2 件を main に入れ、実ブラウザで確かめて閉じた（列の幅 #3117 = PR #3119、「もっと見る」 #3118 = PR #3120。main は e9638268、2 件の前の地点は 15312f21）。こうだいさんが「今配る」と決めたので公開 Web に配り（main 3e11a22c、Cloudflare の版 fcaccf52）、本番で 2 件とも動くことを確かめた。main にあって配っていないコードの変更は無い
- 次: (1) 古い版を開いたままの端末は、画面の「再読み込み」を押すまで、折りたたみ入りのノートを空で開く（本番で再現した。文字を打つと空の本文が保存される）。こうだいさんに各端末の「再読み込み」を頼んである。(2) 配った版で残る確認は #2925（タグの並びを横に送っても引き出しが閉じない）で、指の動きが要るので、こうだいさんの iPhone の確認に回す。(3) 直しがまだ無い後追いは 6 件（#3065 #3063 #3054 #3051 #3048 #3100）。#3054 と #3100 は、待っていた変更が main に入ったので着手できる。(4) 12/14 と 12/15 の定時の報告の PR #3091 #3102 は open。merge はせず、指摘を処理してから閉じる（上の決定の記録）。残る指摘は、計画書 3 本の Status の直し（`2026-12-01-repeat-change-scope-dialog.md` を COMPLETED、`2026-10-21-offline-cache.md` を SUPERSEDED にしてどちらも archive へ、`2026-12-12-claude-md-offload.md` は注記だけ）と、#2361 の本文の件数、朝刊の計画書（`2026-11-16-morning-briefing-on-api-credits.md`）の手順 15 の集計。(5) ゴミ箱の確認用のデータ（題が `zz-check` で始まる）は、こうだいさんが 2026-12-14 に「このまま残す」と決めたので消さない。確認のたびに増える。(6) 編集の画面の説明文（`scheduleScreen` の `seriesEditHint`）に、繰り返しの変更と「なし」でも 3 択を聞くことが書かれていない。Issue は立てていない。(7) 画面から折りたたみを新しく作る入口（「/」のメニュー）は無い。作るかは未決。(8) スマホ用の MCP の Worker は 12/09 の版のままで、#3043 の直し（PR #3058）は Worker にはまだ出ていない。(9) 振り分けのラベルの無い Issue の指摘は、宛先の担当がどれも動いていないので手を付けていない。(10) デイリーの ★ を取り消すと、知らせに内部の名前（`setDailyMood`）がそのまま出る。`undoRedo.labels` に文言が無いためで、Issue は立てていない

### ⏸️ アプリ内チャット（Issue #2955 #2983 #2984）— Claude Duet を先に試すあいだは保留（着手日: 2026-12-01）

**対象**: 保留中は触らない（土台は `mcp-server/src/ai/`）
**計画書**: `.claude/docs/vision/plans/2026-12-02-in-app-claude-foundation.md`（DEFERRED）。決定の記録は `decisions/2026-12-16-hold-in-app-chat-and-try-duet.md`

- 前回: 土台の PR #2996 が main に入った（2026-12-09）。Worker は配布していない
- 現在（2026-12-16）: こうだいさんが、残りの 2 本を止めて Duet を先に試すと決めた。#2983 と #2984 に `status:frozen` を付けた
- 次: こうだいさんの試しの結果を聞く。読めたら 2 週間使ってもらい、2026-12-30 ごろに、再開するか、閉じて土台も消すかを聞く。読めなければ #2983 の再開を聞く

### 🔧 つながりから外した「目標と Todo」、期間を自由に決められる目標、チャートの一覧（#3005 #3123 #3004）（着手日: 2026-12-15）

**対象**: `shared/src/components/timechart/`・`shared/src/components/goalTree/`・`web/src/schedule/`・`web/src/connect/`
**計画書**: `.claude/docs/vision/plans/2026-12-15-timechart-list-and-free-period-goals.md`（IN PROGRESS。残りはこうだいさんの目視）。決定の記録は `decisions/2026-12-16-free-period-goals-on-top-and-timechart-list-entry.md`

- 前回: 3 件を実装し、0047 を本番のデータベースへ反映した（2026-12-16）
- 現在（2026-12-16）: 3 件とも main に入った（PR #3124・#3125・#3128、main は 93524535）。Desktop と 390px 幅の実ブラウザで確かめた。Issue は 3 件とも open のまま。公開 Web・デスクトップのアプリ・スマホ用の MCP の Worker には配っていない
- 次: (1) 公開 Web に配るかと、3 件を閉じるかを、こうだいさんに聞く。(2) 区切りの無い目標を作ったら、スマホ用の MCP の Worker も配り直す（今の版は区切りの無い目標を知らない）。(3) 道具の食い違いが 2 つ残っている。`supabase/scripts/db-push.sh` と `check-rls.sh` が Supabase CLI 3 系で止まる件と、merge-round の `plan` がマイグレーションを含む PR を必ず見送るので、hook の確認（ask）まで届かない件（claude-dotfiles の側）。どちらも Issue は立てていない

### 🔧 予定の右の欄とタイムチャート（Claude Project から起票された 13 件の残り）（着手日: 2026-12-11）

**対象**: `shared/src/components/schedule/`・`shared/src/components/timechart/`・`web/src/schedule/`・試作の Artifact（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu）
**計画書**: `.claude/docs/vision/plans/2026-12-13-schedule-side-column.md` と `2026-12-13-schedule-timechart.md`（どちらも IN PROGRESS）

- 前回: 右の欄の作り替えとタイムチャートの 5 本を main に入れ、書き込みの通り道を確認用のデータで確かめた（2026-12-13）
- 現在（2026-12-15）: 列の幅の変更（#3117）と「もっと見る」（#3118）まで main に入り、12/15 の配布で本番に出た。2 本の計画書は、こうだいさんの目視（Desktop と iPhone）が残るので IN PROGRESS のまま
- 次: 止めている 2 件 = #3002 と #3013（試作が先）。#3004 と #3005 は 2026-12-16 に main に入った（上の節）。試作の Artifact に、右の欄の新しい形とタイムチャートの実装の形を写し、採らなかった上の帯の 3 案を外す。見ていないのは、スマホ幅でのタイムチャートの書き込みと、つながりの木の期間の表示

## 直近の完了

- [chat-main] **タイムチャートの列の幅の変更と、前の期間だけを広げる「もっと見る」** ✅（2026-12-15）— #3117 = PR #3119、#3118 = PR #3120。配布と本番の確認まで済み、close 済み。詳細 = history 2026-12-15 (4)
- [chat-main] **ノートの折りたたみの後追い、タイムチャートの帯の動き、デイリーの保存を断られた日の見せ方** ✅（2026-12-15）— #3099 = PR #3112、#3076 = PR #3113、#3084 = PR #3114。配布と本番の確認まで済み、close 済み。詳細 = history 2026-12-15 (3) と (4)
- [chat-main] **スマホ幅の「元に戻す」、種類を絞ったままの変換、タイムチャートの編集パネルの取り消しの直し** ✅（2026-12-15）— #3093 = PR #3103 と #3107、#3053 = PR #3104、#3079 = PR #3105。配布と本番の確認まで済み、close 済み。詳細 = history 2026-12-15・(2)・(3)

## 予定

### こうだいさんの作業（Claude Code は実行できない）

- **Claude Duet に「life-editor の今日の予定を読んで」と頼む**（読むだけ）。結果で、アプリ内チャットの続きが決まる
- **スマホ用の MCP の Worker を配る**（`cd mcp-server && npm run deploy`）。12/13 の MCP の直し（#3043 #3044 #3045）がスマホ側に届いていない。チャットの保留とは関係なく要る。配るとチャットの入口 `/app/chat` も本番に出るが、通すのは本人のログインのトークンだけで、呼ぶ画面はまだ無い
- **iPhone の実機で見る**（画面の「再読み込み」を押してから）。ノートの引き出しの一番下の隙間（#2966 #2928 #2940）、ヘッダー行（#2978）、Todo の行の長押し、タイムチャートの帯の横のドラッグ、URL バーの出入り・編集シートの上端・キーボードの裏のカーソルの 3 点
- **Windows 実機で、実アカウントのログインと Todo の追加・編集・削除を確かめる**。Desktop 配布の計画書（`plans/2026-08-30-desktop-app-packaging.md`）の最後の 1 項目
- **各端末の送信待ちの箱を確かめる**（#2762 の前提）
- **Release の下書き `desktop-v0.1.0` を消すか決める**
- **ローカルブランチ約 349 本と、`workspaces/life-editor/` の直下の作業ログ約 130 個を片付ける**。消してよい一覧は `finished-work` スキルで Claude Code が出す

### Claude Code の作業

- 期日までにやる分は、計画書 `docs/vision/plans/2026-11-16-completion-scope-and-schedule.md`（#2714）の週ごとの予定で進める。12/21〜12/30 は目視の週（#2361 の一覧）
- CLAUDE.md を軽くする計画（`docs/vision/plans/2026-12-12-claude-md-offload.md`）。手順 1 の PR #3090 は 2026-12-14 に main に入った。残りは 8 手順。別の目での確認が残した範囲の外の指摘（CLAUDE.md の 25・26・28・97・149 行の「移行 SSOT」の語、手順 1 の完了条件の文）は #3089 のコメントにある
- 2026-12-14 より前の進行中の節の原文は、history 2026-12-14 (2) の付録にある
