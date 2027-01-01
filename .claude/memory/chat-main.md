# MEMORY (chat-main)

## 進行中

### 🔧 ノートの見出し 4・囲み、タグの絵文字、日をまたぐ予定（#3155 #3148 #3168 #3181）と、前の 2 件の目視（#3165）（着手日: 2027-01-01）

**対象**: 公開 Web・MCP の Worker・`supabase/migrations/0049_event_end_date.sql`・Issue 5 件
**計画書**: `.claude/docs/vision/plans/2027-01-01-quiet-note-table.md`・`2027-01-02-tag-emoji-and-shared-pickers.md`・`2027-01-02-note-callout-block.md`（3 本とも IN PROGRESS。残りは配布と目視）と、PR #3277 の中の `2027-01-02-event-end-date.md`

- 前回（2027-01-01）: #3254 と #3165 を main に入れた（PR #3267、PR #3268）
- 現在（2027-01-02）: #3254 と #3165 を公開 Web に配り（Cloudflare の版 84ca0d00）、#3254 を閉じた。#3155（PR #3274）・#3168（PR #3275）・#3148（PR #3276）を main に入れた。配布はまだ。#3181 は PR #3277（1ce30ac6c）を開いたところで、`supabase db push` を待っている。起票は #3270〜#3273
- 次: (1) こうだいさんが 0049 を `supabase db push` する → PR #3277 を merge する（マイグレーション入りなので、こうだいさんの 1 行）→ 公開 Web と MCP の Worker を続けて配る（承認のあと）。**片方だけを配らない**: Worker が古いままだと、スマホの Claude が警告なしに囲みの絵文字と灰色を消し、予定の日数も変えうる。(2) 配ったら本番の画面で見て、#3155 #3148 #3168 #3181 を閉じる。#3165 は、並べ替えた順が保存されて残ることを本番で確かめた。残りはこうだいさんの目視だけで、済んだら閉じる。(3) 起票していない気づきは history 2027-01-02 の「残した気づき」

### 🔧 open の Issue 8 件の実装のあとの、実機の確認と続きの直し（#3238 #3176 #3210〜#3215、#3251〜#3256）（着手日: 2026-12-28）

**対象**: 公開 Web・Issue 8 件・#3256
**計画書**: `.claude/docs/vision/plans/2026-12-28-open-issues-round.md` と `2026-12-28-mobile-control-height.md`（どちらも IN PROGRESS）

- 前回: 8 件と #3251 #3252 を main に入れて配った（Cloudflare の版 aafcb45b）。判断の回答の写しは計画書の Worklog。#2951 #3164 #2627 #2285 #3252 #3251 #3256 は閉じた
- 現在（2026-12-29）: #3256 を配って閉じた（Cloudflare の版 0fb15ef7）。#3255 も main に入れ（PR #3262、2601e101a）、配って（Cloudflare の版 b7ab090f）閉じた。残りは iPhone の確認と、下のこうだいさんの作業
- 現在（2026-12-31）: #3253 を main に入れ（PR #3264、26b0b8e9）、配って（Cloudflare の版 057cee54）閉じた。12/31 を待つ決まりは、こうだいさんの 2026-12-30 の「今進めて」で早めた。残りは iPhone の確認と、下のこうだいさんの作業
- 次: (1) #3256 で残した弱いところと、変換を待つあいだ画面に何も出ない件は、Issue のコメントにある（起票していない）。(2) iPhone で見てもらう: 帯の 1 行目が読めるか（#3238）、キーボードを出したまま「追加」に届くか（#3212）、タイムチャートの行の長押し（#3213）、「予定を追加」の帯とホームの帯の間（#3214）、33px の部品の押し間違いと日付の欄の収まり（#3215）。(3) #2585 は、こうだいさんが確認用のノートでパスワードの設定と解除を試す。(4) #3254 は 2027-01-02 に配って閉じた（上の節）。(5) `SUPABASE_ACCESS_TOKEN` に日本語の仮の文字が入っていて、Supabase の MCP が動かない

### 🔧 残りの Issue の片付けと、配布のあとの確認（着手日: 2026-12-14）

**対象**: GitHub Issues（2026-12-29 に open は 43 件）・公開 Web・`.claude/memory/`
**計画書**: なし。報告書は `.claude/docs/reports/2026-12-20-issue-rounds-result.html`（https://claude.ai/artifact/77s4m9ypB4gKnWgViJ6ArR。判断 5 つは 2026-12-20 に回答済み）と、回答のあとの結果 `.claude/docs/reports/2026-12-20-issue-rounds-after-answers.html`（https://claude.ai/artifact/LjGQk2ft84kRYN8crgookm。起票するかを選ぶ気づき 12 個の回答欄つき）。残りの作業の報告書は `.claude/docs/reports/2026-12-20-remaining-issues-and-open-work.html`（https://claude.ai/artifact/NUVAG18bYdW6JyrtpMUjNt。判断 7 つは 2026-12-25 に回答済み）、入力が途切れる原因の調査は `.claude/docs/reports/2026-12-25-weak-network-typing.html`（https://claude.ai/artifact/7CThcKpuYgotpCYDShZTGu。判断 1 つの回答待ち）。決定の記録は `decisions/2026-12-14-memo-diet-deploy-close-and-routine-prs.md` と `decisions/2026-12-25-defer-features-remove-offline-and-stop-report-prs.md`、#2762 の 3 点の回答は `decisions/2026-12-25-offline-removal-scope-and-offline-entry.md`、配る順番と圏外で開く動きの回答は `decisions/2026-12-25-save-failure-notices-before-deploy-and-offline-open.md`、知らせが出ない残りの 2 つの場合を起票しない回答は `decisions/2026-12-25-skip-issues-for-two-notice-gaps.md`

- 前回: 2026-12-25 に残りの作業の判断 7 つを進め、圏外の読み書きの削除（#2762）と保存の失敗の知らせ（#3227 #3228）を実装して PR にした。詳細 = history 2026-12-25 と 2026-12-25 (2)〜(4)
- 現在（2026-12-28）: open の PR を 4 本とも main に入れ（#3235 #3226 #3231 #3232。main 909317bb）、公開 Web に配った（Cloudflare の版 cc3b2587。フォーカスの枠の #3236 もこの配布で出た）。本番で帯と知らせ 2 つを見て、Issue を 12 件閉じた。圏外で開くと、サインインの情報の期限（1 時間）の内は前回の一覧が出る。詳細 = history 2026-12-28
- 次: DB の関数 `upsert_daily_content` は、リポジトリのコードに呼び手が無い（消すかは未決）。`shared/src/services/supabaseClient.ts:27` のコメントと `web/src/briefing/hooks/useBriefingWrites.ts:240` に、消した仕組みの名残がある（Issue は立てていない）。残りの作業の報告書のスレッドの解決と、報告書索引の行を `判断済み` にする作業が残る（#2762 は 2026-12-28 に閉じた）。#2929 の再現と直しの起票は、調査の報告書の回答のあと。#3163 は配布済みで、スマホ幅の字下げ 56px が広すぎないかをこうだいさんが iPhone で見る。Todo の行の中に入れ子にした点のリストは点の印が出ない（main でも同じ。Issue は立てていない）。後回しの新機能 5 件（#3181 #3168 #3165 #3155 #3148）は 12/30 のあと。回答の範囲の外で残る候補は、本番の画面を測る #2936 #2935 #2627。#3176 は 2026-12-28 に配った。一覧の下端の行が固定の帯の下に隠れる件は PR #3241 で main に入った（配布はまだ）。日次の報告の残りの指摘（セッション名 `chat-routine` の改名、`routine-ids.md` の古い記述、宛先のラベルの無い Issue 7 件、親 Issue #2561 #2575）は手を付けていない。claude-dotfiles の `claude/docs/reports/index.json` は未 commit。以下は 2026-12-20 から残る分。(0) 報告書（回答のあとの結果）のページで、起票するかを選ぶ気づき 12 個の回答を待つ（Tab の字下げで本文の外へ出られない・字下げした段落をリストに変えると段が残る・Todo のリストの字が 8.5px 右・「/」メニューを開いたままの Tab・デイリーから開く編集パネルに戻るボタンが出ない、と前の報告書の 7 つ）。こうだいさんの確認は、画像の幅の保存の通し（手順は #3171 のコメント）と、iPhone の実機の #3180（「/」メニューのタップ）・#3179（追加のシート）・#3178（月の滑り）・#3166（375px 幅での保存とキャンセルの並び）。(1) 古い版を開いたままの端末は、画面の「再読み込み」を押すまで、折りたたみ入りのノートを空で開く（本番で再現した。文字を打つと空の本文が保存される）。こうだいさんに各端末の「再読み込み」を頼んである。(2) 配った版で残る確認は #2925（タグの並びを横に送っても引き出しが閉じない）で、指の動きが要るので、こうだいさんの iPhone の確認に回す。(3) #3002 は open で、残るのは iPhone の実機での指の動き（こうだいさんの作業）。#2882 と #3013 は閉じた。予定の編集でタグだけを変えて「保存」を押すと、パネルは開いたままで「保存」が押せない状態に変わる（#2447 のころからの動き。Issue は立てていない）。#2929 の調査は 2026-12-25 に終え、実ブラウザでは再現していない。#3144 #3146 #3147 は 2026-12-19 に main に入った（history 2026-12-20）。#3148 は 12/30 のあとに着手する。月の表示では「次の回を表示」で選んだ回に印が付かない（前からの動き。Issue は立てていない）。使われていない部品 `AddPill` が `shared/src/components/index.ts` の export とテストだけに残っている（Issue は立てていない）。(4) 定時の報告の PR は 2026-12-25 に 11 本とも閉じ、計画書 3 本の Status と #2361 の件数も直した。残る指摘は、朝刊の計画書（`2026-11-16-morning-briefing-on-api-credits.md`）の手順 15 の集計。(5) ゴミ箱の確認用のデータ（題が `zz-check` で始まる）は、こうだいさんが 2026-12-14 に「このまま残す」と決めたので消さない。確認のたびに増える。(6) 編集の画面の説明文（`scheduleScreen` の `seriesEditHint`）に、繰り返しの変更と「なし」でも 3 択を聞くことが書かれていない。Issue は立てていない。(7) 画面から折りたたみを新しく作る入口（「/」のメニュー）は無い。作るかは未決。(8) スマホ用の MCP の Worker は 12/09 の版のままで、#3043 の直し（PR #3058）は Worker にはまだ出ていない。(9) 振り分けのラベルの無い Issue の指摘は、宛先の担当がどれも動いていないので手を付けていない。(10) デイリーの ★ を取り消すと、知らせに内部の名前（`setDailyMood`）がそのまま出る。`undoRedo.labels` に文言が無いためで、Issue は立てていない。(11) 3 件の実装で気づいた範囲の外の点のうち、画面が変わらない 3 点（`motionAllowed` の写し、`NoteListRows.tsx` のコメント、`01-screens.md` の古い落とし先の説明）は、こうだいさんの回答で #3160 に起票し（2026-12-19）、PR #3186 で main に入った。そのとき消えた「ここで離すと付きます」の説明は #3197（PR #3199）で書き戻した。`shared/src/utils/scheduleTagColor.ts` のコメントは、指している `TagColorControls.tsx` の冒頭が今も同じことを説明しているので、古くないと確かめて外した。残りは Issue を立てていない: `useHorizontalSwipe` は指が 2 本のときに押した記録が残るおそれがある。色を選ぶ札の「×」は幅が 40px（高さは 44px 以上）。#3002 と #2882 の新しい動きは `docs/requirements` に書いていない

### ⏸️ アプリ内チャット（Issue #2955 #2983 #2984）— Claude Duet を先に試すあいだは保留（着手日: 2026-12-01）

**対象**: 保留中は触らない（土台は `mcp-server/src/ai/`）
**計画書**: `.claude/docs/vision/plans/2026-12-02-in-app-claude-foundation.md`（DEFERRED）。決定の記録は `decisions/2026-12-16-hold-in-app-chat-and-try-duet.md`

- 前回: 土台の PR #2996 が main に入った（2026-12-09）。Worker は配布していない
- 現在（2026-12-16）: こうだいさんが、残りの 2 本を止めて Duet を先に試すと決めた。#2983 と #2984 に `status:frozen` を付けた
- 次: こうだいさんの試しの結果を聞く。読めたら 2 週間使ってもらい、2026-12-30 ごろに、再開するか、閉じて土台も消すかを聞く。読めなければ #2983 の再開を聞く

### 🔧 つながりから外した「目標と Todo」、期間を自由に決められる目標、チャートの一覧（#3005 #3123 #3004）（着手日: 2026-12-15）

**対象**: `shared/src/components/timechart/`・`shared/src/components/goalTree/`・`web/src/schedule/`・`web/src/connect/`
**計画書**: `.claude/docs/vision/plans/2026-12-15-timechart-list-and-free-period-goals.md`（IN PROGRESS。残りはこうだいさんの目視）。決定の記録は `decisions/2026-12-16-free-period-goals-on-top-and-timechart-list-entry.md`

- 前回: 3 件を実装し、0047 を本番のデータベースへ反映して、main に入れた（2026-12-16。PR #3124・#3125・#3128）
- 現在（2026-12-17）: こうだいさんが「今配る」「3 件とも閉じる」と決めた。公開 Web に配り（main a6eacd9d、Cloudflare の版 4d9d46e0）、本番で一覧・全体のチャート・「期間を決める」の欄・つながりがタグだけであることを確かめて、3 件を閉じた
- 次: (1) こうだいさんが画面を見る（計画書の手順 9）。済んだら計画書を COMPLETED にして archive へ移す。(2) 区切りの無い目標を作り始めたら、スマホ用の MCP の Worker も配り直す（今の版は区切りの無い目標を知らない）。(3) 道具の食い違いが 2 つ残っている。`supabase/scripts/db-push.sh` と `check-rls.sh` が Supabase CLI 3 系で止まる件と、merge-round の `plan` がマイグレーションを含む PR を必ず見送るので、hook の確認（ask）まで届かない件（claude-dotfiles の側）。どちらも Issue は立てていない

### 🔧 予定の右の欄とタイムチャート（Claude Project から起票された 13 件の残り）（着手日: 2026-12-11）

**対象**: `shared/src/components/schedule/`・`shared/src/components/timechart/`・`web/src/schedule/`・試作の Artifact（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu）
**計画書**: `.claude/docs/vision/plans/2026-12-13-schedule-side-column.md` と `2026-12-13-schedule-timechart.md`（どちらも IN PROGRESS）

- 前回: 右の欄の作り替えとタイムチャートの 5 本を main に入れ、書き込みの通り道を確認用のデータで確かめた（2026-12-13）
- 現在（2026-12-15）: 列の幅の変更（#3117）と「もっと見る」（#3118）まで main に入り、12/15 の配布で本番に出た。2 本の計画書は、こうだいさんの目視（Desktop と iPhone）が残るので IN PROGRESS のまま
- 次: 止めていた 2 件（#3002 と #3013）は 2026-12-17 に main に入り、同じ日に配った（#3013 は close、#3002 は iPhone の確認待ち。上の「残りの Issue の片付け」の節）。#3004 と #3005 は 2026-12-16 に main に入った（上の節）。試作の Artifact に、右の欄の新しい形とタイムチャートの実装の形を写し、採らなかった上の帯の 3 案を外す。見ていないのは、スマホ幅でのタイムチャートの書き込みと、つながりの木の期間の表示

## 直近の完了

- [chat-main] **タグの絞り込みで隠れた Todo を知らせるようにし、配って閉じた（#3254、PR #3267）** ✅（2027-01-02）— 詳細 = history 2027-01-02
- [chat-main] **「元に戻す」の実行中に履歴が変わっても、その操作を失わないようにし、配って閉じた（#3253、PR #3264）** ✅（2026-12-31）— 詳細 = history 2026-12-31
- [chat-main] **右パネルの読み込み中の帯をダークでも見えるようにし、配って閉じた（#3255、PR #3262）** ✅（2026-12-29）— 詳細 = history 2026-12-29 (3)

## 予定

### こうだいさんの作業（Claude Code は実行できない）

- **Claude Duet に「life-editor の今日の予定を読んで」と頼む**（読むだけ）。結果で、アプリ内チャットの続きが決まる
- **スマホ用の MCP の Worker を配る**（`cd mcp-server && npm run deploy`）。12/13 の MCP の直し（#3043 #3044 #3045）と、12/17 の見出しの直し（#3116）がスマホ側に届いていない。チャットの保留とは関係なく要る。配るとチャットの入口 `/app/chat` も本番に出るが、通すのは本人のログインのトークンだけで、呼ぶ画面はまだ無い
- **iPhone の実機で見る**（画面の「再読み込み」を押してから）。ノートの引き出しの一番下の隙間（#2966 #2928 #2940）、ヘッダー行（#2978）、Todo の行の長押し、タイムチャートの帯の横のドラッグ、月のカレンダーを指で横に送る動き（#3002。指に付いて動くか、離す速さで月が替わるか、縦のスクロールと混ざらないか。2026-12-17 に配った。済んだら #3002 を閉じる）、URL バーの出入り・編集シートの上端・キーボードの裏のカーソルの 3 点。2026-12-20 に main に入った 3 件は、配ったあとに見る: 「/」メニューの項目をタップしたあとそのまま打てるか（#3180）、追加のシートの上の見え方と下へ払う操作（#3179）、月のカレンダーの 0.5 秒の滑りにちらつきが無いか（#3178）
- **Windows 実機で、実アカウントのログインと Todo の追加・編集・削除を確かめる**。Desktop 配布の計画書（`plans/2026-08-30-desktop-app-packaging.md`）の最後の 1 項目
- **ローカルブランチ約 349 本と、`workspaces/life-editor/` の直下の作業ログ約 130 個を片付ける**。消してよい一覧は `finished-work` スキルで Claude Code が出す

### Claude Code の作業

- 期日までにやる分は、計画書 `docs/vision/plans/2026-11-16-completion-scope-and-schedule.md`（#2714）の週ごとの予定で進める。12/21〜12/30 は目視の週（#2361 の一覧）
- CLAUDE.md を軽くする作業は 2026-12-19 に終えた（前の計画書 `archive/2026-12-12-claude-md-offload.md` は、2 回目の計画書に置き換えて COMPLETED）。`rules/human-in-the-loop.md` の `paths` は、こうだいさんが完了報告のページで「残して案内を 1 行足す」を選び、CLAUDE.md §7.0 に案内の 1 行を足した（PR #3177、main 51abe4f5）。範囲の外に残した点は 3 つある。(1) コードのコメントが「CLAUDE.md §4」「§3.3」で ID の決まりと同期の決まりを指している（2026-12-19 に数えて §4 が 24 か所、§3.3 が 10 か所。`grep -rnoE 'CLAUDE\.md ?§[0-9.]+' shared web mcp-server desktop supabase scripts` で `.ts`・`.tsx`・`.mjs`・`.sql`・`.sh` を数えた）。節の番号は変えていないので行き先の節は残るが、中身は 1 段先の `rules/data-model.md` にある。反映済みのマイグレーションの中のコメントは直せない。(2) 親の計画書 `docs/vision/plans/2026-08-04-context-cost-reduction-harness.md` の Status 行と、決定の記録の `refs`・`comm/decisions/ANSWERS.md` に、前の計画書の古いパスが残る。(3) claude-dotfiles の `harness-map/pinned-ids.json`（全体像のボードが指す id の写し）に、ボードへ足した 5 個の id が入っていない
- 2026-12-14 より前の進行中の節の原文は、history 2026-12-14 (2) の付録にある
