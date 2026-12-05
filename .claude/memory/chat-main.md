# MEMORY (chat-main)

## 進行中

### 🔧 スマホの隙間・試作の手直し・上の帯の案（Issue #2966）（着手日: 2026-12-05）

**対象**: `shared/src/components/RightSidebarContents.tsx`・`web/src/notes/NotesSidebarList.tsx`・試作の Artifact（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu）・`web/src/NarrowHeaderRow.tsx`（案の段階で、まだ変えていない）
**計画書**: Issue #2966 の本文（完了条件と Scope あり）

- 前回: なし
- 現在（2026-12-05）: 隙間の直しの PR #2967 を main に入れた（main は c3cb32d9、戻る地点は da20710e）。公開 Web への配布はしていない。main には 12/02 の予定の 4 件（#2945 #2946 #2948 #2950）も未配布で残っている。試作は、本番とのずれを全部直して発行した。上の帯の 3 つの案（帯の右を整理 / 追加を下に浮かせる / 帯を下へ移す）を試作に足し、選ぶページ「スマホの上の帯の案」（https://claude.ai/artifact/CaGnE6fMcAGYDnhS2okQu5）で回答を待っている
- 次: (1) 配布の形をこうだいさんに聞く（隙間の直しだけを配るか、main をそのまま配るか、#2951 のあとまで待つか）。(2) 配布のあと、chat-main が本番で端の差を測り、こうだいさんが iPhone でノートの引き出しの一番下を見る。0px なら #2966・#2928・#2940 を閉じる確認を取る。(3) 上の帯のページの回答が届いたら、計画書と Issue を書く（`.claude/rules/design-first-planning.md` の手順 4）

### 🔧 共通のハーネスの取り込み（Issue #2715）（着手日: 2026-11-15）

**対象**: `.claude/skills/`・`.claude/agents/`・`.claude/rules/`・`.claude/settings.json`・`.claude/CLAUDE.md`・`.claude/issue-workflow.md`
**計画書**: `.claude/archive/2026-11-15-align-with-shared-rules.md`（archive 済み）

- 前回: 2026-11-15 に、merge・worktree・Issue の道具と hook を claude-dotfiles の共通のものへ切り替えた（PR #2721〜#2742）。計画書は archive へ移した
- 現在（2026-11-16）: ハーネスを点検し、直しを PR 3 本にした。PR #2743（並列で作る PR の本文に「確かめたこと / 確かめていないこと」と「読む順」を足す）・PR #2744（定時の実行が空のフォルダで止まるのを直す）・claude-dotfiles の PR #119（main の checkout で名前の古さの警告を出さない）。報告書 = `docs/reports/2026-11-15-harness-check-and-issue-prompts.html`
- 次: 3 本を merge する（PR #119 は merge のあと `node install.mjs`、PR #2744 は merge のあと main で `git pull`）。次の 12:13 の定時の実行が `automation/logs/runs.log` に `exit=0` を書くかを見る。Issue #2715 の「中身が届いたときに確かめること」を今の main と照らし、close をこうだいさんに聞く

### 🔧 2026-12-30 に完成させる範囲と予定を決める（Issue #2714・最優先）（着手日: 2026-11-12）

**対象**: `.claude/docs/requirements/`・`.claude/docs/vision/plans/`・GitHub Issues（#2714 #2716 #2717 #2718 #2719 #2720）

- 現在（2026-12-01）: main は 7d3310c4 で、公開 Web に配布済み（Cloudflare の版 9390a2ad）。スマホ用の MCP も配り直した（版 49548b39）。11-30 の夜から 12-01 に、#2937（#2918 = MCP のタグ一覧の件数からゴミ箱のアイテムを外す）・#2939（#2917 = 朝刊のテストの部品の先読みと、web のテストの上限 20 秒）・#2938（#2933 = スマホのノートの作成ボタンを、上のバーから引き出しの一覧の下へ移す）・#2943（#2940 = その作成ボタンがテンプレートの行に隠れる件の直し）が入った。#2938 は、配布のあとで、作成ボタンの帯がテンプレートの行（どちらも `sticky bottom-0`）の後ろに隠れる作りだと分かった（#2940）。#2943 で 2 つを 1 つの入れ物にまとめて配布し直した。同じ CSS を再現した小さなページでは、直したあと、一覧の途中でもテンプレートを開いてもボタンに当たる。実物の画面（幅 390px）では、直す前も直したあとも見ていない（Chrome の拡張が 12-01 の 0 時台から切れたまま）。#2919 と #2920 は 11-30 に本番（幅 2321px、ダーク）で確かめて close 済み。#2914 は削除確認の本文まで確かめ、Undo のトーストが残り。#2918 は、配り直した MCP でゴミ箱のあるタグの件数が減ったことを確かめた（`proj/life-editor` 6 → 0 など）。決定の記録は `decisions/2026-11-30-mobile-note-create-in-drawer.md`（2026-11-22 の決定を置き換えた）
- 前回（2026-11-30）: main は 94dcfb04 で、公開 Web に配布済み（Cloudflare の版 bb8a9fd5）。11-29 の夜から 11-30 に、#2922（記録）・#2923（#2919 = 最後の 1 つの期間チップに「期間は 1 つ以上選びます。」の案内と点線）・#2930（#2920 = デイリーとノートのピン留めボタンに、ピン留め中だけ薄い背景と枠）が入った。#2883 は close 済み。配布された JS に、#2914 の新しい文言・#2919 の案内の文・#2920 のピン留めボタンの class が入っていて、古い文言（「(無題)」「つなぎ替え」「付け替え」）が 0 件なのを確かめた。本番の画面は、Chrome の拡張がつながらず見ていない。スマホのノートの作成ボタンの確認のページ（https://claude.ai/artifact/KovNrwYQjCGDxGKAdoBy9q）は回答が 0 件
- 次: **最初に、本番の幅 390px でノートの引き出しを開いて見る。** 作成ボタンがテンプレートの行と重ならないこと、一覧の途中でもボタンの真ん中を叩くとボタンに当たること、テンプレートを開いても同じこと、上のバーの右端が「元に戻す」「やり直す」だけになっていることを確かめる（公開 Web は、画面の「新しいバージョンがあります」の「再読み込み」を押すまで古い版が出る）。再現したページでは、固定した入れ物の下に 12px の帯が残って一覧の行が見えたので、実物でどう見えるかも見る。済んだら #2933 と #2940 の close をこうだいさんに聞く。#2908 は、確認用の目標と Todo を作って、ツリーが描かれた直後のチェックで Undo が積まれるかを見る（こうだいさんの了承済み。12-01 に作った `zz-check-2908-goal` と `zz-check-2908-todo` はゴミ箱に入れてある。確かめたら完全に削除する）。同じデータで #2914 の Undo のトーストの文言も見る。#2917 は、次の何回かの merge-round の事前確認で朝刊のテストが落ちないことを見てから close を聞く。#2918 は、この PC の `mcp-server` をビルドし直して stdio の側の件数を見てから close を聞く。#2902 #2903 の close は別のセッションの分で、まだ。別のセッションが起票した #2934 #2935 #2936 は、こうだいさんの回答待ちなので Workflow に入れない。見ていないのは、#2910 の英語の表示、#2871 と #2582 の読み込み失敗のカード（本番で出せない）、#2880 #2881 の Undo / Redo、#2587 の削除確認。open の 5 件（#2604 #2850 #2851 #2585 #2624）の確かめ方を決める。ゴミ箱に 11-28 の確認の `zz-kakunin-todo` と `zz-kakunin-two` が残っている。worktree は、merge-round の確認用（`merge-verify`）と定時の報告用（`routine`）だけが残っている。夜に Workflow を回すと、PC のスリープで役が数時間止まる（11-30 に 2 回）。3 件を同時に実装させると、空きメモリが 2.31GB まで下がった（11-30 23:17）。次は同時に実装させる数を 2 件までにする。Workflow の全体確認の役は、結果を待たずに返すことが 3 回続いた（#2920 #2917）。確認役が「未完了」を返して PR が開かれなかったら、役が scratchpad に残した `results.txt` を見て、メインが PR を開き merge-round で入れる。報告書索引には、11-29 の報告書 2 本（UI の 6 点、作成ボタンの置き場）が未登録で、claude-dotfiles のセッションで `report-index.mjs export` が種類「質問」の 2 件で止まるのを直してから登録する。同じ main の checkout に別のセッションがいる日は、着手前に `ListAgents` で探し、merge-round を回す側を SendMessage で 1 つに決める。引き継ぎ文の「open のまま」「未起票」は書いた時点の話なので、`gh` で実測してから始める。#2882 は `rules/design-first-planning.md` の手順で、試作の案をこうだいさんが確かめてから実装する。#2627 は #2717 と #2720 の人の作業待ち、#2594 は #2762 待ち、#2790 は merge に承認が要る。Chrome のウィンドウが最大化されていて幅を変えられないときは、ページに置いた一時のボタンから `window.open` で幅 390px の小さなウィンドウを開き、開いた側の DOM を読む（撮影はできない）。Claude Design の色見本 `foundations/colors.html` の送り直しは、こうだいさんの `/design-login` を待つ。人の作業待ちは #2289 #2291 = iPhone、#2285 = 書き込みの要る確認、#2762 = 各端末の送信待ちの箱、#2753 = Edge Function `delete-account`、#2717 #2720 #2758 = 手順 1 の人の作業

### 🔧 予定の画面の 4 件（#2935 #2936 #2924 #2934）（着手日: 2026-12-01）

**対象**: `shared/src/components/schedule/`・`web/src/schedule/`・`shared/src/services/SupabaseRoutinesService.ts`・GitHub Issues（#2924 #2934 #2935 #2936 #2951 #2952）
**計画書**: `.claude/docs/vision/plans/2026-12-01-repeat-change-scope-dialog.md`（#2924。画面の確認の手順が残っているので IN PROGRESS のまま）

- 前回: —
- 現在（2026-12-02）: 4 件とも main に入った（PR #2945 #2946 #2948 #2950 と、決定の記録の #2947。main は a599e69e）。公開 Web への配布はしていない。実ブラウザでは、パネルの形と種類の帯までを手元の dev server で確かめた。3 択のダイアログは書き込みを伴うので押していない。Issue は 4 件とも open のまま
- 次: **最初に、こうだいさんの答えを待つ 4 点を片付ける。** (1) ゴミ箱の繰り返し「ワンパンマンチャレンジ」に結び付いた予定 32 件（11/30〜12/31）を消すか。(2) 3 択のダイアログ（#2924 の 6 通りと #2934 の 3 通り）を、だれがどのデータで確かめるか。(3) #2934 の配線を、モジュールの対応表から明示の配線（ホストの 3 ファイル）に戻すか。(4) `.claude/issue-workflow.md` への 3 つの追記を PR にするか。そのあと #2951（消した繰り返しの予定が作り直される不具合）を先に直す。#2924 の「この予定と今後の予定」も同じ経路で崩れうるため。配布は #2951 のあとがよい

### ⏸️ アプリの中から Claude を呼ぶ土台と、朝刊の講評ボタン（Issue #2955）（着手日: 2026-12-01）

**対象**: `mcp-server/src/worker.ts`・`mcp-server/src/ai/`・`shared/src/components/briefing/`・`web/src/briefing/`・`web/public/_headers`・GitHub Issues（#2953 #2955）
**計画書**: まだ無い（画面の案の回答のあとに `.claude/docs/vision/plans/2026-12-02-in-app-claude-foundation.md` を書く）

- 前回: —
- 現在（2026-12-02）: こうだいさんが 3 つを決めた。Claude API をプランに付く毎月の API クレジットの範囲で使う（現金は払わない）。12/20 までは段階で進め、最初は土台と講評ボタン、12/13 に続きを決める。モデルは、チャットが Opus 5.5、定型の処理が Sonnet 5.5。決定の記録は `decisions/2026-12-02-use-granted-api-credits-in-app.md`。文書 9 本の直しは #2953 = PR #2956 で main に入った（main は da20710e）。#2953 は閉じた。実装の親は #2955。画面の案を見比べるページ（https://claude.ai/artifact/B7RaghMU9n9MsnkSwtfV8d）を出し、回答を待っている。試作（Claude Design）に頼むための Chrome の拡張がつながっていないので、実物の朝刊の色と並びをコードから写した HTML で代えた
- 次: **最初に、画面の案のページの回答を読む**（`ArtifactData` の `answers`。案・講評が無い日の扱い・費用の出し方の 3 つ）。回答が付いたら計画書を書き、#2955 のコメントに確定を書いて、土台（Worker の入口・Supabase のトークンの検証と本人の ID の照合・鍵）から実装する。最初に、実際の Worker で 1 往復の外部への通信の回数を数える（無料枠は 1 回の実行で 50 回まで）。講評を保存する欄は 1 日に 1 つで、`writeCommentIntoDaily` は確かめずに上書きするので、案の回答に合わせて扱いを決める。`shared/src/components/SettingsAiIntegration.tsx:96` と `shared/src/components/index.ts:284` のコメントの古い理由づけも #2955 で直す。こうだいさんの作業は、Console で作業場所と API キーを新しく作る・`wrangler secret put ANTHROPIC_API_KEY`・mcp-server と Web の配布。12/13 の見直しで、読み取りのチャットを 12/20 までに入れるかを聞く。決定の記録の `implemented-by` は、実装が入ったときに足す

### ⏸️ merge 済みで open のままの Issue を確かめて閉じる（Issue #2361）（着手日: 2026-10-28）

**対象**: GitHub Issues（2026-11-16 の実測で 69 件。Issue #2361 が挙げる 22 件を含む）

- 前回: —
- 現在（2026-11-16）: こうだいさんが着地済みの Issue の close を認めたので、50 件を閉じた。目視が済んでいない 43 件と、残りがある 20 件の一覧は、Issue #2361 の 2026-11-16 のコメントにある
- 次: 43 件の目視は、計画書の手順 6（12/21〜12/30）でまとめて行う。Work 画面と実績時間の分（#2553 #2428）は、機能ごと消えるので見ない

## 直近の完了

- [chat-main] **Claude API を付与クレジットの範囲で使う方針への改訂** ✅（2026-12-02）— #2953 = PR #2956。決定の記録 = `decisions/2026-12-02-use-granted-api-credits-in-app.md`。詳細 = history 2026-12-02 (2)
- [chat-main] **ハーネスの点検と進捗メモの棚卸し** ✅（2026-11-16）— 13 の見出しを実測して履歴へ移し、進行中を 3 件に絞った。定時の実行が 2026-11-02 から止まっていた原因を突き止めた。詳細 = history 2026-11-16
- [chat-main] **共通の道具への切り替えと、CLAUDE.md・ルール・スキルの語の言い換え** ✅（2026-11-15）— PR #2721〜#2742。計画書 = `archive/2026-11-15-align-with-shared-rules.md`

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
