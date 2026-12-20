# MEMORY (chat-main)

## 進行中

### 🔧 残りの Issue の片付けと、配布のあとの確認（着手日: 2026-12-14）

**対象**: GitHub Issues（2026-12-20 の昼に open は 57 件）・公開 Web・`.claude/memory/`
**計画書**: なし。報告書は `.claude/docs/reports/2026-12-20-issue-rounds-result.html`（https://claude.ai/artifact/77s4m9ypB4gKnWgViJ6ArR。判断 5 つの回答欄つき）。決定の記録は `decisions/2026-12-14-memo-diet-deploy-close-and-routine-prs.md`

- 前回: 試作で決まった 3 件を公開 Web に配って本番で確かめ、#2882 と #3013 を閉じた（2026-12-17）。詳細 = history 2026-12-17 (5)
- 現在（2026-12-20）: 実装の回を 6 回まわし、PR 15 本を main に入れた（main 705c7e28。回の前は 5850eb22）。Issue は #3146 #3167 #3147 #3160 #3144 #3162 #3178 #3179 #3180 #3171 #3172 #3169 と、確認で見つけて起票した #3195 #3196 #3197。実ブラウザ（Chrome と main の dev server。本番のデータには書き込んでいない）で確かめ、結果を各 Issue のコメントに書いた。どの Issue も close していない。公開 Web にはまだ配っていない。DDL は無い。詳細 = history 2026-12-20
- 次: (0) 上の報告書の判断 5 つの回答を待つ。①止まっている 3 件の Scope を広げるか（#3170 は `web/src/notes/NotesView.tsx`、#3166 は今の並びを固定するテスト 5 本と `ScheduleEventEditor.tsx`・`ScheduleTodoDetail.tsx`、#3164 は `web/src/notes/NoteBodyEditor.tsx`。#3170 はブランチ `claude/format-toolbar-list-toggles-3170` に commit 済みで push なし、#3166 は worktree `wf-3166` に未コミットの 8 ファイル）、②公開 Web への配布の時期、③確認用のノートで画像の幅の保存を通しで確かめてよいか、④押せない保存の文字の薄さ（#3167。ダーク 2.47:1、ライト 1.92:1）を直すか、⑤取り込み済みの worktree 15 個（wf-3144 ほか）の片付け。起票していない気づき 7 つも同じ報告書で聞いている。iPhone の実機の確認は #3180（「/」メニューのタップ）・#3179（追加のシート）・#3178（月の滑り）が残る。(1) 古い版を開いたままの端末は、画面の「再読み込み」を押すまで、折りたたみ入りのノートを空で開く（本番で再現した。文字を打つと空の本文が保存される）。こうだいさんに各端末の「再読み込み」を頼んである。(2) 配った版で残る確認は #2925（タグの並びを横に送っても引き出しが閉じない）で、指の動きが要るので、こうだいさんの iPhone の確認に回す。(3) #3002 は open で、残るのは iPhone の実機での指の動き（こうだいさんの作業）。#2882 と #3013 は閉じた。予定の編集でタグだけを変えて「保存」を押すと、パネルは開いたままで「保存」が押せない状態に変わる（#2447 のころからの動き。Issue は立てていない）。実ブラウザでの調査は #2929。#3144 #3146 #3147 は 2026-12-19 に main に入った（上の「現在」）。#3148 は判断待ち。月の表示では「次の回を表示」で選んだ回に印が付かない（前からの動き。Issue は立てていない）。使われていない部品 `AddPill` が `shared/src/components/index.ts` の export とテストだけに残っている（Issue は立てていない）。(4) 12/14 と 12/15 の定時の報告の PR #3091 #3102 は open。merge はせず、指摘を処理してから閉じる（上の決定の記録）。残る指摘は、計画書 3 本の Status の直し（`2026-12-01-repeat-change-scope-dialog.md` を COMPLETED、`2026-10-21-offline-cache.md` を SUPERSEDED にしてどちらも archive へ、`2026-12-12-claude-md-offload.md` は注記だけ）と、#2361 の本文の件数、朝刊の計画書（`2026-11-16-morning-briefing-on-api-credits.md`）の手順 15 の集計。(5) ゴミ箱の確認用のデータ（題が `zz-check` で始まる）は、こうだいさんが 2026-12-14 に「このまま残す」と決めたので消さない。確認のたびに増える。(6) 編集の画面の説明文（`scheduleScreen` の `seriesEditHint`）に、繰り返しの変更と「なし」でも 3 択を聞くことが書かれていない。Issue は立てていない。(7) 画面から折りたたみを新しく作る入口（「/」のメニュー）は無い。作るかは未決。(8) スマホ用の MCP の Worker は 12/09 の版のままで、#3043 の直し（PR #3058）は Worker にはまだ出ていない。(9) 振り分けのラベルの無い Issue の指摘は、宛先の担当がどれも動いていないので手を付けていない。(10) デイリーの ★ を取り消すと、知らせに内部の名前（`setDailyMood`）がそのまま出る。`undoRedo.labels` に文言が無いためで、Issue は立てていない。(11) 3 件の実装で気づいた範囲の外の点のうち、画面が変わらない 3 点（`motionAllowed` の写し、`NoteListRows.tsx` のコメント、`01-screens.md` の古い落とし先の説明）は、こうだいさんの回答で #3160 に起票し（2026-12-19）、PR #3186 で main に入った。そのとき消えた「ここで離すと付きます」の説明は #3197（PR #3199）で書き戻した。`shared/src/utils/scheduleTagColor.ts` のコメントは、指している `TagColorControls.tsx` の冒頭が今も同じことを説明しているので、古くないと確かめて外した。残りは Issue を立てていない: `useHorizontalSwipe` は指が 2 本のときに押した記録が残るおそれがある。色を選ぶ札の「×」は幅が 40px（高さは 44px 以上）。#3002 と #2882 の新しい動きは `docs/requirements` に書いていない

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

- [chat-main] **open の Issue を 6 回の並列実装で 15 本 main へ** ✅（2026-12-20）— PR #3183〜#3194 と #3199〜#3201。配布と close は未実施で、判断 5 つは報告書（https://claude.ai/artifact/77s4m9ypB4gKnWgViJ6ArR）で聞いている。詳細 = history 2026-12-20
- [chat-main] **CLAUDE.md を「ファイルを読む前の判断に要る行」だけにする（7,654 tok → 2,161 tok）** ✅（2026-12-19）— 移し先の rules = PR #3173、CLAUDE.md の置き換えと検査 = PR #3174。どちらも main に入った。計画書は `archive/2026-12-17-claude-md-slim-second-pass.md`。詳細 = history 2026-12-19 (2)
- [chat-main] **月のカレンダーの横に滑る動き・タグの大きな札・タグの行にまとめた色の 3 件** ✅（2026-12-17）— #2882 = PR #3152、#3002 = PR #3153、#3013 = PR #3154。配布済み。#2882 と #3013 は close、#3002 は iPhone の確認待ち。詳細 = history 2026-12-17 (4)・(5)

## 予定

### こうだいさんの作業（Claude Code は実行できない）

- **Claude Duet に「life-editor の今日の予定を読んで」と頼む**（読むだけ）。結果で、アプリ内チャットの続きが決まる
- **スマホ用の MCP の Worker を配る**（`cd mcp-server && npm run deploy`）。12/13 の MCP の直し（#3043 #3044 #3045）と、12/17 の見出しの直し（#3116）がスマホ側に届いていない。チャットの保留とは関係なく要る。配るとチャットの入口 `/app/chat` も本番に出るが、通すのは本人のログインのトークンだけで、呼ぶ画面はまだ無い
- **iPhone の実機で見る**（画面の「再読み込み」を押してから）。ノートの引き出しの一番下の隙間（#2966 #2928 #2940）、ヘッダー行（#2978）、Todo の行の長押し、タイムチャートの帯の横のドラッグ、月のカレンダーを指で横に送る動き（#3002。指に付いて動くか、離す速さで月が替わるか、縦のスクロールと混ざらないか。2026-12-17 に配った。済んだら #3002 を閉じる）、URL バーの出入り・編集シートの上端・キーボードの裏のカーソルの 3 点。2026-12-20 に main に入った 3 件は、配ったあとに見る: 「/」メニューの項目をタップしたあとそのまま打てるか（#3180）、追加のシートの上の見え方と下へ払う操作（#3179）、月のカレンダーの 0.5 秒の滑りにちらつきが無いか（#3178）
- **Windows 実機で、実アカウントのログインと Todo の追加・編集・削除を確かめる**。Desktop 配布の計画書（`plans/2026-08-30-desktop-app-packaging.md`）の最後の 1 項目
- **各端末の送信待ちの箱を確かめる**（#2762 の前提）
- **Release の下書き `desktop-v0.1.0` を消すか決める**
- **ローカルブランチ約 349 本と、`workspaces/life-editor/` の直下の作業ログ約 130 個を片付ける**。消してよい一覧は `finished-work` スキルで Claude Code が出す

### Claude Code の作業

- 期日までにやる分は、計画書 `docs/vision/plans/2026-11-16-completion-scope-and-schedule.md`（#2714）の週ごとの予定で進める。12/21〜12/30 は目視の週（#2361 の一覧）
- CLAUDE.md を軽くする作業は 2026-12-19 に終えた（前の計画書 `archive/2026-12-12-claude-md-offload.md` は、2 回目の計画書に置き換えて COMPLETED）。`rules/human-in-the-loop.md` の `paths` は、こうだいさんが完了報告のページで「残して案内を 1 行足す」を選び、CLAUDE.md §7.0 に案内の 1 行を足した（PR #3177、main 51abe4f5）。範囲の外に残した点は 3 つある。(1) コードのコメントが「CLAUDE.md §4」「§3.3」で ID の決まりと同期の決まりを指している（2026-12-19 に数えて §4 が 24 か所、§3.3 が 10 か所。`grep -rnoE 'CLAUDE\.md ?§[0-9.]+' shared web mcp-server desktop supabase scripts` で `.ts`・`.tsx`・`.mjs`・`.sql`・`.sh` を数えた）。節の番号は変えていないので行き先の節は残るが、中身は 1 段先の `rules/data-model.md` にある。反映済みのマイグレーションの中のコメントは直せない。(2) 親の計画書 `docs/vision/plans/2026-08-04-context-cost-reduction-harness.md` の Status 行と、決定の記録の `refs`・`comm/decisions/ANSWERS.md` に、前の計画書の古いパスが残る。(3) claude-dotfiles の `harness-map/pinned-ids.json`（全体像のボードが指す id の写し）に、ボードへ足した 5 個の id が入っていない
- 2026-12-14 より前の進行中の節の原文は、history 2026-12-14 (2) の付録にある
