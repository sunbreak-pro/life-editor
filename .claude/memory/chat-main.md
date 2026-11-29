# MEMORY (chat-main)

## 進行中

### 🔧 共通のハーネスの取り込み（Issue #2715）（着手日: 2026-11-15）

**対象**: `.claude/skills/`・`.claude/agents/`・`.claude/rules/`・`.claude/settings.json`・`.claude/CLAUDE.md`・`.claude/issue-workflow.md`
**計画書**: `.claude/archive/2026-11-15-align-with-shared-rules.md`（archive 済み）

- 前回: 2026-11-15 に、merge・worktree・Issue の道具と hook を claude-dotfiles の共通のものへ切り替えた（PR #2721〜#2742）。計画書は archive へ移した
- 現在（2026-11-16）: ハーネスを点検し、直しを PR 3 本にした。PR #2743（並列で作る PR の本文に「確かめたこと / 確かめていないこと」と「読む順」を足す）・PR #2744（定時の実行が空のフォルダで止まるのを直す）・claude-dotfiles の PR #119（main の checkout で名前の古さの警告を出さない）。報告書 = `docs/reports/2026-11-15-harness-check-and-issue-prompts.html`
- 次: 3 本を merge する（PR #119 は merge のあと `node install.mjs`、PR #2744 は merge のあと main で `git pull`）。次の 12:13 の定時の実行が `automation/logs/runs.log` に `exit=0` を書くかを見る。Issue #2715 の「中身が届いたときに確かめること」を今の main と照らし、close をこうだいさんに聞く

### 🔧 2026-12-30 に完成させる範囲と予定を決める（Issue #2714・最優先）（着手日: 2026-11-12）

**対象**: `.claude/docs/requirements/`・`.claude/docs/vision/plans/`・GitHub Issues（#2714 #2716 #2717 #2718 #2719 #2720）

- 現在（2026-11-29 夕）: main は 61529a3e。この日の午後に 6 本が入った。回 20261129T092956Z（同じ checkout の別のセッションが回した）で #2913（#2902 = 試作のプロンプトの文言をタップの下限 2 段に合わせる）・#2915（#2903 = mobile-scope の 4 行の測り直しと、「繰り返しの一覧は編集・削除も可」の決定）・#2916（#2908 = `GoalsTodosScreen.tsx` の sourcesRef を useLayoutEffect で更新する）・#2909（定時の報告）・#2912（記録）。回 20261129T095654Z で #2921（#2914 = 空タイトルのノートの呼び名「無題のノート」と、Undo のトーストの「つなぐ Todo の変更」「Todo を別の目標へ移動」）。#2916 と #2921 は公開 Web に未配布。起票は #2914 #2917（朝刊のテストが全件並列で 5000ms を超えて落ちる）#2918（MCP のタグ一覧の件数がゴミ箱のアイテムへの付与も数える）#2919 #2920。#2910 は close 済み。本番で確かめたのは、Desktop の幅（2321px）の #2910 #2890 #2872、#2883（ノートをゴミ箱に入れると、読み込み直さなくてもタグの件数が 1 から 0 になる。close の了承待ち）、#2624（幅 398px のウィンドウでクイック追加が 1 件入る。iPhone の実機が残り）。書き込みの要る確認は、`zz-` で始まる確認用のデータを作って完全に消す形だけ、こうだいさんが認めた。UI の 6 点は報告書の回答欄で決まった（`decisions/2026-11-29-ui-six-small-points.md`）。今の形のままは #2589 #2614 #2581、直すのは #2610 → #2919 と #2596 → #2920。#2795 の作成ボタンは「ヘッダーではなくサイドバーへ。ヘッダーの形は全セクションで共通に」の回答で、置き場の細部を確認のページ（https://claude.ai/artifact/KovNrwYQjCGDxGKAdoBy9q）で聞いている
- 前回（2026-11-29 昼）: 11-28 の 10 件と #2910（PR #2911）を公開 Web に配布した（main d40ce35f、Cloudflare の版 ba995c46）。送信ボタンの幅は #2890 の形のままにすると、こうだいさんが決めた（`decisions/2026-11-28-keep-nowrap-add-footer-and-short-place-label.md`）。11-28 の 10 件のうち #2910 を除く 9 件は、11-28 のうちに close 済みだった
- 次: #2919 と #2920 を issue-workflow で実装する（起動の前にこうだいさんに確かめる。#2920 は画面の確認つき）。#2917 と #2918 は起票だけで未着手。公開 Web への配布（`node scripts/deploy-web.mjs`。打つ前に聞く）のあと、#2914 の文言を本番で見る（ノートの削除確認の本文、行の「…」メニューの見出し、Mobile のシートの見出し、Undo のトースト）。#2908 の公開 Web での確認と、#2902 #2903 #2908 の close はまだ。作成ボタンの確認のページに回答が付いたら、Issue を 1 件起票し、`2026-11-22-mobile-note-create-in-top-bar` を新しい決定の記録で置き換える。見ていないのは、#2910 の英語の表示、#2871 と #2582 の読み込み失敗のカード（本番で出せない）、#2880 #2881 の Undo / Redo、#2587 の削除確認。open の 5 件（#2604 #2850 #2851 #2585 #2624）の確かめ方を決める。ゴミ箱に 11-28 の確認の `zz-kakunin-todo` と `zz-kakunin-two` が残っている。worktree は `wf-2914`（merge 済み）・`design-capture-2886`・`flaky-undo-2908`（どちらも別のセッションが使った。ブランチは merge 済み）・`tracker-main` が残っている。報告書索引には、11-29 の報告書 2 本（UI の 6 点、作成ボタンの置き場）が未登録で、claude-dotfiles のセッションで `report-index.mjs export` が種類「質問」の 2 件で止まるのを直してから登録する。同じ main の checkout に別のセッションがいる日は、着手前に `ListAgents` で探し、merge-round を回す側を SendMessage で 1 つに決める。引き継ぎ文の「open のまま」「未起票」は書いた時点の話なので、`gh` で実測してから始める。#2882 は `rules/design-first-planning.md` の手順で、試作の案をこうだいさんが確かめてから実装する。#2627 は #2717 と #2720 の人の作業待ち、#2594 は #2762 待ち、#2790 は merge に承認が要る。Chrome のウィンドウが最大化されていて幅を変えられないときは、ページに置いた一時のボタンから `window.open` で幅 390px の小さなウィンドウを開き、開いた側の DOM を読む（撮影はできない）。Claude Design の色見本 `foundations/colors.html` の送り直しは、こうだいさんの `/design-login` を待つ。人の作業待ちは #2289 #2291 = iPhone、#2285 = 書き込みの要る確認、#2762 = 各端末の送信待ちの箱、#2753 = Edge Function `delete-account`、#2717 #2720 #2758 = 手順 1 の人の作業

### ⏸️ merge 済みで open のままの Issue を確かめて閉じる（Issue #2361）（着手日: 2026-10-28）

**対象**: GitHub Issues（2026-11-16 の実測で 69 件。Issue #2361 が挙げる 22 件を含む）

- 前回: —
- 現在（2026-11-16）: こうだいさんが着地済みの Issue の close を認めたので、50 件を閉じた。目視が済んでいない 43 件と、残りがある 20 件の一覧は、Issue #2361 の 2026-11-16 のコメントにある
- 次: 43 件の目視は、計画書の手順 6（12/21〜12/30）でまとめて行う。Work 画面と実績時間の分（#2553 #2428）は、機能ごと消えるので見ない

## 直近の完了

- [chat-main] **ハーネスの点検と進捗メモの棚卸し** ✅（2026-11-16）— 13 の見出しを実測して履歴へ移し、進行中を 3 件に絞った。定時の実行が 2026-11-02 から止まっていた原因を突き止めた。詳細 = history 2026-11-16
- [chat-main] **共通の道具への切り替えと、CLAUDE.md・ルール・スキルの語の言い換え** ✅（2026-11-15）— PR #2721〜#2742。計画書 = `archive/2026-11-15-align-with-shared-rules.md`
- [chat-main] **worktree の片付け・並列 PR の重なり検査（#2492）・PR 46 本の merge・main の CI 修理** ✅（2026-11-03）— 詳細 = history 2026-11-03

## 予定

### こうだいさんの作業（Claude Code は実行できない）

- **Windows 実機で、実アカウントのログインと Todo の追加・編集・削除を確かめる。** Desktop 配布の計画書（`plans/2026-08-30-desktop-app-packaging.md`）に残る最後の 1 項目。済んだら Claude Code が計画書を閉じて archive へ移す
- **Release の下書き `desktop-v0.1.0` を消すか決める。** v0.2.1 が公開済みで、下書きだけが残っている
- **iPhone の実機で 3 点を見る。** URL バーの出入りで本文がボトムタブバーに潜らないか、Schedule の編集シートの上端が隠れないか、背の高いシートでカーソルがキーボードの裏に回らないか
- **検証用の MCP を使うなら、検証アカウントの値を環境変数に入れ、`.mcp.json` に `life-editor-verify` を足す。** 今は無く、検証用の 3 つの道具は動かない。要らなければこの行を消す
- **ローカルブランチ 349 本を片付ける。** `git branch -D` は Claude Code に禁止されている。消してよい一覧は `finished-work` スキルで Claude Code が出す
- **`workspaces/life-editor/` の直下に残る作業ログ約 130 個（2026-11-02〜08 の `ci-*.log` など）を消すか決める**

### Claude Code の作業

- Issue #2664: GitHub Actions を止め、Web の配布を手元から打てるスクリプトに移す。PR #2667 は merge 済みで、残りは確認と close
- 期日までにやる 65 件は、計画書 `docs/vision/plans/2026-11-16-completion-scope-and-schedule.md` の週ごとの予定で進める
- `plans/` に残る古い計画書の Status を今の実態に合わせる。Issue #2714 の仕分けと一緒にやる
