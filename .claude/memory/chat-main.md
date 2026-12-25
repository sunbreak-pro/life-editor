# MEMORY (chat-main)

## 進行中

### 🔧 残りの Issue の片付けと、配布のあとの確認（着手日: 2026-12-14）

**対象**: GitHub Issues（2026-12-25 の夜に open は 61 件、open の PR は 3 本 = #3226 と、その上に積んだ #3231 #3232。どれも `merge:hold` 付き）・公開 Web・`.claude/memory/`
**計画書**: なし。報告書は `.claude/docs/reports/2026-12-20-issue-rounds-result.html`（https://claude.ai/artifact/77s4m9ypB4gKnWgViJ6ArR。判断 5 つは 2026-12-20 に回答済み）と、回答のあとの結果 `.claude/docs/reports/2026-12-20-issue-rounds-after-answers.html`（https://claude.ai/artifact/LjGQk2ft84kRYN8crgookm。起票するかを選ぶ気づき 12 個の回答欄つき）。残りの作業の報告書は `.claude/docs/reports/2026-12-20-remaining-issues-and-open-work.html`（https://claude.ai/artifact/NUVAG18bYdW6JyrtpMUjNt。判断 7 つは 2026-12-25 に回答済み）、入力が途切れる原因の調査は `.claude/docs/reports/2026-12-25-weak-network-typing.html`（https://claude.ai/artifact/7CThcKpuYgotpCYDShZTGu。判断 1 つの回答待ち）。決定の記録は `decisions/2026-12-14-memo-diet-deploy-close-and-routine-prs.md` と `decisions/2026-12-25-defer-features-remove-offline-and-stop-report-prs.md`、#2762 の 3 点の回答は `decisions/2026-12-25-offline-removal-scope-and-offline-entry.md`、配る順番と圏外で開く動きの回答は `decisions/2026-12-25-save-failure-notices-before-deploy-and-offline-open.md`、知らせが出ない残りの 2 つの場合を起票しない回答は `decisions/2026-12-25-skip-issues-for-two-notice-gaps.md`

- 前回: 実装の回を 8 回まわして PR 19 本を main に入れ、公開 Web に 2 回配った（2026-12-20。main 42b383bc、Cloudflare の版 b19b9107）。詳細 = history 2026-12-20 と 2026-12-20 (2)
- 現在（2026-12-25）: こうだいさんが、残りの作業の報告書の判断 7 つに答えた（新機能 5 件は 12/30 のあと・#2762 は期日までに消す・#2929 は調査だけ・確認が済んだ Issue は Claude Code が閉じる・#1642 は閉じて残りを起票・日次の報告は PR にしない・Release の下書きは消す）。進めた分は次のとおり。Release の下書き `desktop-v0.1.0` を消した（タグは残した）。完了条件と PR を照らして #3197 #3160 #3167 #2928 #2914 #1642 を閉じ、#2933 は公開 Web の幅 390px で残り 2 点を測ってから閉じた。#1642 の残りの 1 点は #3219 に起票した。#2361 は題と件数を直した（残りは #2285 #2289 #2290 #2291）。#3163（リストの字の始まりを Todo の行にそろえる）を実装して main に入れた（PR #3222、f0e1498c。2026-12-25 に公開 Web へ配った = main 04168285、Cloudflare の版 217be72c。実ブラウザで 1 段目 34px・2 段目 68px、幅 390px で 56px・112px）。終えた計画書 3 本を archive へ移した（PR #3223）。日次の報告は、PR にせず main のチェックアウトの `.claude/automation/reports/` に書く形に変え（PR #3221、main 302843d7）、報告の PR 11 本を merge せずに閉じた。#2929 はコードを読む調査を終えて報告書にした（実ブラウザでは再現していない）。#2762 は、こうだいさんが 3 点（Scope を広げる・圏外で開く入口も消す・圏外の先回りの断りも消す）と #3163 の配布に答えたので実装し、PR #3226 を `merge:hold` 付きで開いた（ブランチ `claude/remove-offline-rw-2762`、9721c4ac。103 ファイル、追加 1,152 行、削除 11,207 行。全体確認 19 ステップは緑、別の役の確認は直さないと通せない指摘 0 件）。3 点の決定の記録は PR #3225 で main に入れた（91328699）。実ブラウザの確認（計画書の 7 項目）は済ませ、結果を Issue #2762 に書いた。デイリーの本文・ノートの新規作成・帯・再読み込みの直後の一覧は期待どおり。Todo の追加とノートの本文は、保存の失敗の知らせが出ない（#3227 と #3228 に起票した）。この 2 件は同じ日の夜に実装し、PR #3226 のブランチの上に積んだ PR #3231（Todo。6dd41d07）と PR #3232（ノートの本文。11a7db4f）を `merge:hold` 付きで開いた。積んだ先頭での全体確認 19 ステップは緑、別の役の確認はどちらも直さないと通せない指摘 0 件。実ブラウザで、回線を切って Todo を足したときと、ノートの本文を打ったときに、知らせが 1 回だけ出ることを見た。回線を切ったままアプリを開き直した直後に Todo を足しても、知らせは出る。圏外で開くと、サインインの情報の期限（1 時間）の内はアプリの画面が開いて前回の一覧が出る。サインイン画面になるのは期限が切れたあとで、この経路はテストだけで確かめた。DDL は無い。詳細 = history 2026-12-25 と 2026-12-25 (2)〜(4)
- 次: #2762（期日 2026-12-30）は、こうだいさんの 3 端末の「送信待ち 0 確認」が Issue #2762 に揃うのを待つ。揃ったら、計画書の Gate の確認 1 を打ち、PR #3226 の `merge:hold` を外して merge-round で入れる（確認の記録は 9721c4ac で書いてある。main が進んでいたら、merge の前の全体確認が確かめ直す）。merge のあとに、決定の記録 2 本（`2026-11-16-remove-offline-read-write.md` と `2026-12-25-offline-removal-scope-and-offline-entry.md`）の `implemented-by` に #3226 を足し、計画書を archive へ移し、#2762 を閉じる前に公開 Web で帯と失敗の知らせを見る。#3227（Todo の保存の失敗の知らせ）と #3228（ノートの本文の保存の失敗の知らせ）は実装済みで、PR #3231 と PR #3232 が PR #3226 のブランチの上に積んである（確認の記録は 6dd41d07 と 11a7db4f で書いてある）。PR #3226 が main に入ったら、PR #3231 の宛先を main に付け替えて差分の 2 commit だけを載せ直し、入れたあとに PR #3232 も同じようにする（`-s ours` は使わない。載せ直したら確認の記録を新しい commit で書き直す）。こうだいさんは 2026-12-25 に、この 2 件を main に入れてから 3 本をまとめて公開 Web に配ると決めた。圏外で開いたときに前回の一覧が見える動きは、そのままにすると決めた（決定の記録は `decisions/2026-12-25-save-failure-notices-before-deploy-and-offline-open.md`）。配るまで、公開 Web は箱がある版のままにする。3 本が main に入ったら、まとめて公開 Web に配り、Todo とノートの本文の知らせを公開 Web で見てから #3227 と #3228 を閉じる。PR #3231 と PR #3232 が main に入ったら、決定の記録 `2026-12-25-save-failure-notices-before-deploy-and-offline-open.md` の `implemented-by` に、この 2 本と #3226 を足す。DB の関数 `upsert_daily_content` は、#3226 のあと、リポジトリのコードに呼び手が無くなる（消すかは未決）。`shared/src/services/supabaseClient.ts:27` のコメントと `web/src/briefing/hooks/useBriefingWrites.ts:240` に、消した仕組みの名残がある（Issue は立てていない）。残りの作業の報告書のスレッドの解決と、報告書索引の行を `判断済み` にする作業は、#2762 が閉じたあとに行う。#2929 の再現と直しの起票は、調査の報告書の回答のあと。#3163 は配布済みで、スマホ幅の字下げ 56px が広すぎないかをこうだいさんが iPhone で見る。worktree `wf-2762`・`wf-3227`・`wf-3228` は PR が open なので残す。Todo の行の中に入れ子にした点のリストは点の印が出ない（main でも同じ。Issue は立てていない）。後回しの新機能 5 件（#3181 #3168 #3165 #3155 #3148）は 12/30 のあと。回答の範囲の外で残る候補は、#3176 の実装と、本番の画面を測る #2936 #2935 #2627。日次の報告の残りの指摘（セッション名 `chat-routine` の改名、`routine-ids.md` の古い記述、宛先のラベルの無い Issue 7 件、親 Issue #2561 #2575、12/22 起票の #3210〜#3216 の扱い）は手を付けていない。merge 済みの worktree `wf-3163`・`wf-plan-status`・`wf-routine-launcher` は片付けていない。claude-dotfiles の `claude/docs/reports/index.json` は未 commit。以下は 2026-12-20 から残る分。(0) 報告書（回答のあとの結果）のページで、起票するかを選ぶ気づき 12 個の回答を待つ（Tab の字下げで本文の外へ出られない・字下げした段落をリストに変えると段が残る・Todo のリストの字が 8.5px 右・「/」メニューを開いたままの Tab・デイリーから開く編集パネルに戻るボタンが出ない、と前の報告書の 7 つ）。こうだいさんの確認は、画像の幅の保存の通し（手順は #3171 のコメント）と、iPhone の実機の #3180（「/」メニューのタップ）・#3179（追加のシート）・#3178（月の滑り）・#3166（375px 幅での保存とキャンセルの並び）。(1) 古い版を開いたままの端末は、画面の「再読み込み」を押すまで、折りたたみ入りのノートを空で開く（本番で再現した。文字を打つと空の本文が保存される）。こうだいさんに各端末の「再読み込み」を頼んである。(2) 配った版で残る確認は #2925（タグの並びを横に送っても引き出しが閉じない）で、指の動きが要るので、こうだいさんの iPhone の確認に回す。(3) #3002 は open で、残るのは iPhone の実機での指の動き（こうだいさんの作業）。#2882 と #3013 は閉じた。予定の編集でタグだけを変えて「保存」を押すと、パネルは開いたままで「保存」が押せない状態に変わる（#2447 のころからの動き。Issue は立てていない）。#2929 の調査は 2026-12-25 に終え、実ブラウザでは再現していない。#3144 #3146 #3147 は 2026-12-19 に main に入った（history 2026-12-20）。#3148 は 12/30 のあとに着手する。月の表示では「次の回を表示」で選んだ回に印が付かない（前からの動き。Issue は立てていない）。使われていない部品 `AddPill` が `shared/src/components/index.ts` の export とテストだけに残っている（Issue は立てていない）。(4) 定時の報告の PR は 2026-12-25 に 11 本とも閉じ、計画書 3 本の Status と #2361 の件数も直した。残る指摘は、朝刊の計画書（`2026-11-16-morning-briefing-on-api-credits.md`）の手順 15 の集計。(5) ゴミ箱の確認用のデータ（題が `zz-check` で始まる）は、こうだいさんが 2026-12-14 に「このまま残す」と決めたので消さない。確認のたびに増える。(6) 編集の画面の説明文（`scheduleScreen` の `seriesEditHint`）に、繰り返しの変更と「なし」でも 3 択を聞くことが書かれていない。Issue は立てていない。(7) 画面から折りたたみを新しく作る入口（「/」のメニュー）は無い。作るかは未決。(8) スマホ用の MCP の Worker は 12/09 の版のままで、#3043 の直し（PR #3058）は Worker にはまだ出ていない。(9) 振り分けのラベルの無い Issue の指摘は、宛先の担当がどれも動いていないので手を付けていない。(10) デイリーの ★ を取り消すと、知らせに内部の名前（`setDailyMood`）がそのまま出る。`undoRedo.labels` に文言が無いためで、Issue は立てていない。(11) 3 件の実装で気づいた範囲の外の点のうち、画面が変わらない 3 点（`motionAllowed` の写し、`NoteListRows.tsx` のコメント、`01-screens.md` の古い落とし先の説明）は、こうだいさんの回答で #3160 に起票し（2026-12-19）、PR #3186 で main に入った。そのとき消えた「ここで離すと付きます」の説明は #3197（PR #3199）で書き戻した。`shared/src/utils/scheduleTagColor.ts` のコメントは、指している `TagColorControls.tsx` の冒頭が今も同じことを説明しているので、古くないと確かめて外した。残りは Issue を立てていない: `useHorizontalSwipe` は指が 2 本のときに押した記録が残るおそれがある。色を選ぶ札の「×」は幅が 40px（高さは 44px 以上）。#3002 と #2882 の新しい動きは `docs/requirements` に書いていない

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

- [chat-main] **保存の失敗の知らせ 2 件を実装し、PR #3226 の上に積んだ（#3231 #3232、`merge:hold`）** ✅（2026-12-25）— 配る順番と圏外で開く動きの決定の記録は PR #3230。実ブラウザの確認は済み。merge は PR #3226 のあと。詳細 = history 2026-12-25 (3)
- [chat-main] **圏外の読み書きを消す実装を PR にし（#3226、`merge:hold`）、#3163 を公開 Web に配った** ✅（2026-12-25）— 決定の記録は PR #3225。実ブラウザの確認は済み。merge は 3 端末の確認待ち。後追いは #3227 #3228。詳細 = history 2026-12-25 (2)
- [chat-main] **残りの作業の判断 7 つを進めた（Issue 7 件を close、#3163 を main へ、日次の報告を PR にしない形へ）** ✅（2026-12-25）— PR #3220〜#3224。#2929 の再現は回答待ち。詳細 = history 2026-12-25

## 予定

### こうだいさんの作業（Claude Code は実行できない）

- **Claude Duet に「life-editor の今日の予定を読んで」と頼む**（読むだけ）。結果で、アプリ内チャットの続きが決まる
- **スマホ用の MCP の Worker を配る**（`cd mcp-server && npm run deploy`）。12/13 の MCP の直し（#3043 #3044 #3045）と、12/17 の見出しの直し（#3116）がスマホ側に届いていない。チャットの保留とは関係なく要る。配るとチャットの入口 `/app/chat` も本番に出るが、通すのは本人のログインのトークンだけで、呼ぶ画面はまだ無い
- **iPhone の実機で見る**（画面の「再読み込み」を押してから）。ノートの引き出しの一番下の隙間（#2966 #2928 #2940）、ヘッダー行（#2978）、Todo の行の長押し、タイムチャートの帯の横のドラッグ、月のカレンダーを指で横に送る動き（#3002。指に付いて動くか、離す速さで月が替わるか、縦のスクロールと混ざらないか。2026-12-17 に配った。済んだら #3002 を閉じる）、URL バーの出入り・編集シートの上端・キーボードの裏のカーソルの 3 点。2026-12-20 に main に入った 3 件は、配ったあとに見る: 「/」メニューの項目をタップしたあとそのまま打てるか（#3180）、追加のシートの上の見え方と下へ払う操作（#3179）、月のカレンダーの 0.5 秒の滑りにちらつきが無いか（#3178）
- **Windows 実機で、実アカウントのログインと Todo の追加・編集・削除を確かめる**。Desktop 配布の計画書（`plans/2026-08-30-desktop-app-packaging.md`）の最後の 1 項目
- **各端末の送信待ちの箱を確かめる**（#2762 の merge の前の関門。PR #3226 と、その上に積んだ PR #3231 #3232 は、これを待っている。期日は 2026-12-30）。手順は Issue #2762 の 2026-12-25 の最初のコメントにある。確認は、いま公開されている版で行う。Mac のブラウザ・iPhone のブラウザ・Desktop のそれぞれで確かめ、「送信待ち 0 確認: <端末> <日付>」を 1 行ずつ書く
- **ローカルブランチ約 349 本と、`workspaces/life-editor/` の直下の作業ログ約 130 個を片付ける**。消してよい一覧は `finished-work` スキルで Claude Code が出す

### Claude Code の作業

- 期日までにやる分は、計画書 `docs/vision/plans/2026-11-16-completion-scope-and-schedule.md`（#2714）の週ごとの予定で進める。12/21〜12/30 は目視の週（#2361 の一覧）
- CLAUDE.md を軽くする作業は 2026-12-19 に終えた（前の計画書 `archive/2026-12-12-claude-md-offload.md` は、2 回目の計画書に置き換えて COMPLETED）。`rules/human-in-the-loop.md` の `paths` は、こうだいさんが完了報告のページで「残して案内を 1 行足す」を選び、CLAUDE.md §7.0 に案内の 1 行を足した（PR #3177、main 51abe4f5）。範囲の外に残した点は 3 つある。(1) コードのコメントが「CLAUDE.md §4」「§3.3」で ID の決まりと同期の決まりを指している（2026-12-19 に数えて §4 が 24 か所、§3.3 が 10 か所。`grep -rnoE 'CLAUDE\.md ?§[0-9.]+' shared web mcp-server desktop supabase scripts` で `.ts`・`.tsx`・`.mjs`・`.sql`・`.sh` を数えた）。節の番号は変えていないので行き先の節は残るが、中身は 1 段先の `rules/data-model.md` にある。反映済みのマイグレーションの中のコメントは直せない。(2) 親の計画書 `docs/vision/plans/2026-08-04-context-cost-reduction-harness.md` の Status 行と、決定の記録の `refs`・`comm/decisions/ANSWERS.md` に、前の計画書の古いパスが残る。(3) claude-dotfiles の `harness-map/pinned-ids.json`（全体像のボードが指す id の写し）に、ボードへ足した 5 個の id が入っていない
- 2026-12-14 より前の進行中の節の原文は、history 2026-12-14 (2) の付録にある
