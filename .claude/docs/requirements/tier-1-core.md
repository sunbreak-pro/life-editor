# Tier 1 — Core Features

> Value Proposition (CLAUDE.md §1) を直接支える、無いと Life Editor として成立しない機能群。
> Phase B-1 で各機能の要件を記入する。テンプレ・記入手順は [README.md](./README.md) 参照。

**Tier 1 機能数**: 実効稼働の一覧・個数は CLAUDE.md §8 が正（数値の非複製原則）。本文は履歴として退役・凍結分（Terminal = 2026-07-05 RETIRED / Database = 凍結）も保持する。Briefing の requirements 節は 2026-07-17 追加済み（#257・正本 = [`2026-07-15-briefing-loop.md`](../vision/plans/2026-07-15-briefing-loop.md)）

> ⚠️ **退役スタック注記 (2026-07-04 doc-sync)**: 本ファイルの一部 Owner 記述は退役スタック（旧 Tauri `src-tauri/` / `portable-pty` / Cloudflare D1）を指す。`cloud/` は #110 で退役済・`frontend/` + `src-tauri/` は 2026-07-11 削除済み（#197・復元 = git tag `pre-tauri-removal`）・現行本流は `shared/` + `web/`。Owner 行の全面改訂は Phase 5。

> ⚠️ **旧構成の歴史参照注記 (2026-07-07 consistency-cleanup)**: 本ファイル中の `.claude/archive/adr/` / `.claude/docs/adr/` / `.claude/archive/dropped/` などのパス参照は旧ディレクトリ構成時点のもので、現存しないパスを含む（ADR は作らない方針へ移行済 → `docs/vision/coding-principles.md §5`）。個別リンクは追わず歴史参照として残す。

---

## Feature: Briefing（朝刊 — ホーム面）

**Tier**: 1
**Status**: △Step 1（読む面）出荷済み（#249）— ループ全体は進行中。**テーマ正本 = [`2026-07-15-briefing-loop.md`](../vision/plans/2026-07-15-briefing-loop.md)**（Steps 索引・決定録・完成判定 = 同書 §Acceptance「ループが平日 5 日連続で回る」）。**2026-10 に目標（role `goal`）と Todo をつなぐ朝刊・夕刊へ作り直した**（D-20260928-briefing-4・計画書 = [`2026-10-03-briefing-goals-redesign.md`](../../archive/2026-10-03-briefing-goals-redesign.md)。朝刊 = #2106、夕刊 = #2107、Daily = #2123）
**Owner Provider/Module**: `shared/src/components/briefing/`（`BriefingView` / `extractBriefing`）+ `web/src/briefing/BriefingScreen.tsx`（ホスト = fetch / i18n 解決）。セクション定義・デフォルト起動 = `shared/src/sections.ts`
**MCP Coverage**: あり（`get_today_context` / `get_week_context` / `write_briefing` 実装済み — 一覧はコード `mcp-server/src/tools.ts` が正）
**Supports Value Prop**: V1
**Stack**: `shared/` + `web/` 本流のみ（Supabase Postgres。旧 Tauri 期の実装を持たない）

### Purpose

1 日 1 周ループ（朝刊 = 読む → Schedule = 組む → 夕刊 = 閉じる → Claude 分析 → 翌朝刊。Work = 没入の面は 2026-11 #2717 で削除）の「読む」面。今日の文脈を新聞の紙面のように読み下せるホーム面で、Schedule から閲覧責務を移譲した（`2026-07-14-schedule-redesign.md` §1）。朝刊の講評は 2026-10 から `dailies_payload.morning_comment` 列に保存し、書き手は Claude（`write_briefing`）です（D-20261007-briefing-1）。それより前の日は、当日 DailyNode content 内の「朝刊」見出しセクションに残っていて、列が無い日だけそちらを読みます。

### Boundary

- やる:
  - **紙面表示（Step 1 出荷済み）**: 今日の約束（= ScheduleItem）・今日のタスク（= TodoNode）・持ち越し・フォーカス・AI 講評の各ブロック（列挙の出典 = briefing-loop §1。実装上の全ブロック構成は `BriefingView.tsx` が正 — 右の詳細パネルの「きのうまでの自分」の Todo 完了の推移を含む）。2026-10 から、今日の約束と今日のタスクは時刻ごとに並べる 1 つの表になり（#2223）、持ち越しは右の詳細パネルの「きのうまでの自分」の下へ移った（#2285・`shared/src/components/briefing/BriefingSidePanels.tsx`）
  - **朝刊の講評の読み方（2026-10〜）**: 列 `dailies_payload.morning_comment` を先に読み、列が無い日だけ下の本文の規約で読む。読む関数は `shared/src/components/briefing/dailyMorning.ts` の `readMorningRecord`（講評と、古い日の宣言の文章を返す）。MCP の `write_briefing` も列に書き、本文には書かない（D-20261007-briefing-1）
  - **朝刊の目標（#2106 → #2286）**: 紙面のブロックは今年・今月・今週を 1 行ずつ並べる要約で、各行に最初の目標・「その他 N」・期間の進み具合を出す（`shared/src/components/briefing/MorningGoalsBlock.tsx`）。見る・足す・Todo をつなぐ・直すは、ブロックの「目標」ボタンから開くパネルで行う（`MorningGoalsPanel.tsx`。Desktop は中央のダイアログ、Mobile は下からのシート）。今日の Todo の行には、つながった目標の印が出る。いちばん上には前の晩の「明日の自分へ」が出る。期間が終わって未達の目標は、紙面に「終わった期間の目標が N 件あります」の 1 行を出し、パネルの先頭のカードで「持ち越す / やめる / 達成にする」を 1 つずつ聞く。1 期間の件数に上限はない（#2366）。目標ノートから目標へ移す 1 回きりの処理（`goalNoteMigration.ts`）は、ノートに残る行が終わった期間のものだけになって何も移さなくなったので、#2757 で消した。保存先・達成の判定は計画書 §設計 が正
  - **朝刊の保存規約（`extractBriefing`。2026-10 からは列の無い古い日の読み口）**: TipTap JSON の `heading` ノード（レベル不問）でテキストが「朝刊」/「Briefing」（大文字小文字不問・trim 後完全一致）のセクションを抽出。段落 1 = フォーカス行・段落 2 以降 = AI 講評。次の heading（テキスト不問）でセクション終了。content が欠落・パース不能・セクション無しは `null` → 紙面は空状態表示
  - **夕刊規約（Step 3・決定録 1 + 6）**: Daily 内「夕刊」見出しセクション（英 alias: Evening）・朝刊と同じ規約・DDL ゼロ。**1 行でも成立**（書くハードルを上げない）。気分（五段階）はテキスト規約「気分: n/5」で夕刊セクション内に保存。入力 UI = Briefing 内ヘッダータブ（朝刊 / 夕刊）の専用ページ（loop-friction-fixes F-6 — 保存先は Daily のまま・Daily 側から直接書いても同じ場所に落ちる）
  - **夕刊の作り直し（#2107）**: ★を付けると発行済みになり、`dailies_payload.evening_published_at` に時刻が入る。号数は「気分: n/5」の行がある Daily の数で、連続した日数を添える。ほかに、今日進んだ目標・時間順の今日の出来事（行ごとの一言 = `evening_notes`）・目標から明日の予定に置く Todo・「明日の自分へ」（旧「明日のフォーカス」。保存先は予約ノート `note-focus` の翌日の節のまま）・「Daily に移動」を持つ。一日の締めくくりの欄は、Daily と同じ「1 本の文章」を編集する（`shared/src/components/briefing/dailyText.ts` の `readDailyText` / `writeDailyText`。定義は計画書 §Daily と夕刊の文章を 1 本にする）
  - ~~**宣言規約（Step 4・DDL ゼロ）**~~ → **退役（2026-10・#2106 / #2107）**: 朝刊・夕刊から入力欄を外し、目標につながった Todo が宣言の代わりになった（D-20260928-briefing-4）。古い日の本文に残る「宣言」の節は消さず、`readMorningRecord` が読み返す。以下は当時の規約の記録: Daily 内「宣言」見出しセクション（英 alias: Intention / Intentions）。朝刊紙面の「今日の宣言」欄で編集（保存 = 行ごと段落のセクション差し替えマージ — 朝刊・夕刊セクションを壊さない）・夕刊タブは同セクションを再掲するが、wide は「今朝の宣言」として表示専用・narrow（<768px）は「今日の宣言」の編集欄（#391 — モバイルの取捨の正本は `docs/requirements/mobile-scope.md` #3）。講評は翌朝刊の朝刊セクションが担う（`get_today_context` は Daily 本文を素で読むため MCP 変更なし）
  - ~~約束行の名称タップ = 完了トグル~~ → 予定から完了が無くなり、#1373 で約束行の完了の印を外した。今は表の予定と Todo のタイトルを押すと、その場で編集パネルが開く（#2223）。Todo の完了は行の先頭の丸で切り替える。タスク行への同型追加 + 各行からの移動ボタンは loop-friction-fixes F-2
  - **rightSidebar「今日の Todo」トレイ（#413）**: **#2223 から夕刊の右パネルだけに出る**。朝刊は表が今日の Todo を持つため、朝刊の右パネルは「きのうまでの自分」と「持ち越し」になった（`web/src/briefing/BriefingScreen.tsx` の `todoTrayPortal`）。夕刊ではトレイの下に「残りの Todo」「今後の予定」が並ぶ（#2285）。以下はトレイ自体の規約: 詳細パネルに配置済み / 未配置の 2 群 + 「タスクから追加」ピッカーを出し、残っているタスクをその場で今日の候補へ配置する。部品は Schedule の `TodayTodoTray`（#298）を**流用**（複製しない）・追加の書き込みは Schedule と同じ「`scheduledAt` = 今日 0:00 + 終日」。「今日」は Briefing 側の `todayDateKey()`（日付変更時刻 #373 準拠）で、紙面の「今日の Todo」と同じ基準（#413 で紙面側の日付判定を UTC 文字列スライスから `dateKeyOfInstant()` = ローカル日付に修正。JST では終日タスクが常に前日扱いになり持ち越しへ落ちていた）。ただし Schedule 側トレイは `todayCalendarKey()`（暦日）のままなので、日付変更時刻を 0 以外にすると深夜〜設定時刻の窓だけ両者の「今日」がずれる。~~wide 限定（narrow は Briefing に詳細パネルの開閉導線が無い）~~ → #609 から narrow でも帯の左端のハンバーガーからドロワーで開ける（mobile-scope.md #1）
- やらない:
  - ~~Claude API 直課金の生成経路~~ → 2026-12-02 に改めた。プランに付く毎月の API クレジットの範囲では、Claude API で生成する（[付与クレジットの範囲で Claude API を使う決定](../../decisions/2026-12-02-use-granted-api-credits-in-app.md)）。朝刊の自動化は 2026-11-20 からこの経路で動いている。現金を払う経路は、やらないまま
  - ~~朝刊・夕刊のための新テーブル / DDL~~ → 2026-10 の作り直しで撤回。目標の表（`goals_payload` / `goal_todo_links`）と `dailies_payload` の 3 列を足した（0034 / 0035・規約 = `docs/vision/db-conventions.md` §15）
  - 多人数向け配信（N=1・§1 Non-Goals）
  - 講評品質の UI 的解決（プロンプト / Routine 指示の運用領域 — briefing-loop Risks）
  - Google Calendar 連携（凍結 — 再開条件は `tier-3-experimental.md` 参照）

### Acceptance Criteria

> ループ全体の完成判定は briefing-loop §Acceptance Criteria が正（本節は「読む」面と保存規約の機能 AC のみ）。

- [ ] AC1: アプリ起動時のデフォルトセクションが Briefing で、紙面ブロック（今日の約束・タスク・持ち越し・フォーカス・AI 講評 — 構成の正 = `BriefingView.tsx`）が表示される
- [ ] AC2: 当日 DailyNode content に「朝刊」（or Briefing）見出し + 段落があると、段落 1 がフォーカス行・段落 2 以降が AI 講評として紙面に出る。セクションが無い / パース不能な日は空状態が出てクラッシュしない
- [ ] ~~AC3: 約束行の名称タップで完了トグル（取り消し線）が働き、Schedule 側と同じ完了状態を共有する~~ → 予定の完了の印を外した #1373 で対象外。Todo の完了は Schedule と同じ状態を共有する
- [ ] AC4: （Step 3 実装後）夕刊タブで書いた内容が Daily の「夕刊」見出しセクションとして保存され、Daily 側でも読める。1 行だけでも成立し、「気分: n/5」行が規約どおり記録される
- [ ] AC5: （Step 2 実装後）MCP `write_briefing` で当日 Daily に朝刊セクションを書き込むと、次回表示時に紙面へ反映される
- [ ] ~~AC6: （Step 4 実装後）朝刊の宣言欄で書いた内容が Daily の「宣言」見出しセクションとして保存され、夕刊タブに「今朝の宣言」として表示される。宣言の保存で朝刊・夕刊セクションが壊れない~~ → 宣言の退役（2026-10）で対象外。作り直し後の AC は計画書 §Acceptance Criteria が正

### Dependencies

- DB Tables: `goals_payload` / `goal_todo_links`（目標）と `dailies_payload` の `morning_comment` / `evening_published_at` / `evening_notes`（2026-10〜）。夕刊の文章と気分は今も `dailies_payload.content_json` 内の見出しセクション
- 読み取り: ScheduleItem（今日の約束）/ TodoNode（今日のタスク・持ち越し）/ タスクツリー（視覚ゾーンの完了推移。連続記録と作業・休憩の割合は #2717 で外し、`timer_sessions` は読まない）/ WikiTagsUnified リンク（タスク行の purposes）
- 他機能: Daily（朝刊・夕刊の保存先）/ Schedule（閲覧責務の移譲元）/ Todos / MCP Server（Step 2 の書き込み経路）
- 子計画: `2026-07-14-schedule-redesign.md`（「組む」）/ `2026-07-16-loop-friction-fixes.md`（F-1 / F-2 / F-6 — COMPLETED・`archive/` 移動済）

### Known Issues / Tech Debt

- **手書きの朝刊・夕刊は現状不成立**（Daily 本文が平文 textarea・パーサは TipTap `heading` ノード必須 — 2026-07-16 実測）。前提工事 = loop-friction-fixes F-1（Daily の TipTap 化）。F-1 と Step 2 がループ開通の 2 大前提（briefing-loop Risks）
- ~~MCP schedule handler が旧 SQLite のまま Supabase 未接続~~ → **解消**（schedule / briefing = #256、残る全 handler = #360）
- 表示ラベルは F-4 で改名予定（「タスク」→「Todo」・「約束」→「予定」— i18n catalog のみ・識別子は不変）

### Future Enhancements

- ~~Step 4: 宣言（intentions）— 朝刊で今日の宣言 → 夕刊・翌朝刊で講評の 1 往復~~ → 2026-10 に退役。往復は「明日の自分へ」と目標が担う（D-20260928-briefing-4）
- Step 5: 定時自動化（経路候補 = briefing-loop Risks。アプリ内ボタンは後続候補）

### Related Plans

- ACTIVE: `docs/vision/plans/2026-07-15-briefing-loop.md`(テーマ正本)
- COMPLETED: `archive/2026-10-03-briefing-goals-redesign.md`（目標と Todo をつなぐ作り直し。2026-11-03 に実画面の確認 = Step 12 が済んで archive 移動）
- COMPLETED: `archive/2026-07-14-schedule-redesign.md`（2026-08-10 #591 で archive 移動）
- COMPLETED: `archive/2026-07-16-loop-friction-fixes.md`（2026-07-19 archive 移動）

---

## Feature: Todos (TodoTree)

**Tier**: 1
**Status**: ◎完成（基本機能）— 旧称 Tasks / TaskTree（#831 で Todo へ改名。`items_meta.role` と id 接頭辞の `task` は据え置き）
**Owner Provider/Module**: `TodoTreeProvider` / `frontend/src/components/Tasks/` / `src-tauri/src/commands/task_commands.rs` / `src-tauri/src/db/task_repository.rs`
**MCP Coverage**: `list_todos` / `get_todo` / `create_todo` / `update_todo` / `delete_todo` / `get_todo_tree`
**Supports Value Prop**: V1 / V2 / V3
**Stack** (2026-05-24 並立期): Tauri SQLite (`frontend/` + `src-tauri/`) → Supabase Postgres (`shared/` + `web/`, 移行 SSOT Phase 2 + DU-B 進行中)

### Purpose

TodoTree を SSOT として、日次実行対象（Schedule）と長期構造（プロジェクト / ルーチン素材）を同一モデルで扱う。すべての特化機能（タイマー・スケジュール・テンプレート）が TodoNode を起点に繋がる。（フォルダノードは 2026-07-11 life-tags 統一 #225 で退役 — 整理はタグ、進捗はステータスの役割分担。**入れ子（親子）は 2026-07-27 #418 でユーザー判断により退役** — `parentId` はデータモデルとして残り MCP `create_todo(parent_id)` 等からは書けるが、UI から親子を作る導線は無い）

### Boundary

- やる:
  - フラットなタスクリスト（`task` 単一種、`parentId` + `order` で順序管理。旧 `folder` 種は 2026-07-11 #225 で退役・整理は life-tags へ。**入れ子は 2026-07-27 #418 で退役** — `parentId` 列と legacy な親子行は残るが、UI 側の階層移動 API（`moveNodeInto` / `moveNode` の親変更分岐）と DnD hook は撤去済み）
  - 2 値ステータス（`NOT_STARTED` / `DONE`）+ DONE 時の紙吹雪演出 + `completedAt` 記録（3 段階の中間値 `IN_PROGRESS` は 2026-08-16 #873 で退役 = D-20260815-materials-1 = B。DB の CHECK は旧値を許したままなので、#873 以前に書かれた行は読み出し時に `NOT_STARTED` へ畳まれる）
  - DnD による並び替え（同一階層内のみ）+ 無限ループ検出と拒否通知。~~中央ドロップ → 階層移動~~ → **Retired (2026-07-27 #418)**
  - ~~`folderType='complete'` による DONE タスク自動集約フォルダ~~ → **Retired (2026-07-11 #225)**: status=DONE の沈み込み並べ替えが後継
  - `scheduledAt` / `scheduledEndAt` / `isAllDay` / `priority` / `reminder*` / `timeMemo` / `color` / `icon` / `content` を保持
  - ~~実働時間（`workDurationMinutes`）と、編集面で手入力する実績時間~~ → **Retired (2026-11 #2718)**: Todo と予定の両方から消した。`tasks_payload.work_duration_minutes` 列は残し、読み書きだけをやめている
  - ソフトデリート（`is_deleted` + `deleted_at`）+ ゴミ箱からの復元 / 完全削除
  - UndoRedo（`useTodoTreeHistory` 経由、Cmd+Z / Cmd+Shift+Z）
  - MCP 6 ツールによる Claude からの CRUD + ツリー取得
- やらない:
  - 複数ユーザーでの共有 / コメント / 権限管理（§1 Non-Goals）
  - Gantt / 依存グラフ等の高度プロジェクト管理 UI（汎用 Database で別表現）
  - 期限切れ自動エスカレーション（Claude の内省サイクル ADR-0005 で扱う想定）

### Acceptance Criteria

- [ ] AC1: タスクを作成すると `parentId`（UI からは常に root = `null`）と `order` が DB に即時保存される（アプリ再起動後も順序維持。旧「フォルダ配下」表現は 2026-07-11 #225 で置換。~~任意のタスク配下にサブタスクを作成できる~~ → UI 導線は 2026-07-27 #418 で退役 — MCP `create_todo(parent_id)` は依然 parentId を書ける）
- [ ] AC2: タスク行のチェックボックスを押すと `NOT_STARTED ⇄ DONE` が切り替わり、DONE への遷移時のみ紙吹雪が発火して `completedAt` が記録される（2026-08-16 #873 まではクリックごとに `NOT_STARTED → IN_PROGRESS → DONE` を巡回していた）
- [ ] ~~AC3: TodoNode を別ノード中央にドロップすると子として階層移動し、上部 25% / 下部 25% にドロップすると兄弟として並び替わる。自ノード配下への移動は拒否され Toast で通知される~~ → **Retired (2026-07-27 #418)**: 入れ子の退役に伴い「中央ドロップ = 階層移動」は達成対象外。並び替えは同一階層内のみで、非兄弟へのドロップは拒否される（循環ガード `isDescendantOf` は存続）
- [ ] ~~AC4: `folderType='complete'` のフォルダは、DONE になったタスクが自動的に収集され、未完了タスクは常にその上に並ぶ~~ → **Retired (2026-07-11 #225)**: DONE タスクは status 並べ替えで兄弟の最下部へ沈む（`applyStatusChange`）
- [ ] AC5: 任意のタスクを削除するとゴミ箱に移動（`is_deleted=1`）、TrashView から復元または完全削除できる（旧フォルダ行は 2026-07-11 #225 以降 fetch 時に除外され UI に出ない）
- [ ] AC6: Cmd+Z で直前の作成 / 移動 / 削除 / ステータス変更を 1 ステップずつ取り消し、Cmd+Shift+Z でやり直せる
- [ ] AC7: タスクに `scheduledAt` を設定すると Schedule ビュー（Calendar / DayFlow）に同じアイテムとして表示され、どちらで編集しても双方に反映される（2026-07-14 注記: **未達** — `scheduledAt` / `scheduledEndAt` / `isAllDay` は型・Mapper・MCP に存在するが UI 出現 0 件。旧 DayFlow は退役済みのため表示先は Calendar（Week / Day / Month / 今日の流れ）に読み替え。Schedule 再設計 Step 1–3 で実装予定 → [`2026-07-14-schedule-redesign.md`](../../archive/2026-07-14-schedule-redesign.md)（COMPLETED で archive 済））
- [ ] ~~AC8: 実行中タスクには TodoTree 行に残り時間 + ミニプログレスバーが表示され、Work 画面 / サイドバーのタイマー表示と同じ値を示す~~（#2717 でタイマーごと削除）
- [ ] AC9: Claude Code が MCP `get_todo_tree` を呼ぶと、現在のアプリ UI に表示されているツリー構造と一致する階層（`max_depth` / `include_done` で絞込可）が返る
- [ ] ~~AC10: フォルダに `color` を設定すると配下の新規タスクに継承され、フォルダ自身は `getColorByIndex` により自動で割当色を持つ~~ → **Retired (2026-07-11 #225)**: 色はタグ（life-tags）側が保持 — folder→tag 変換で色は tag へ継承済み

### Dependencies

- DB Tables: `tasks` / `task_templates`（旧 `task_tags` / `task_tag_definitions` は V60 で撤去済）
- IPC Commands: `db_tasks_fetch_tree` / `db_tasks_fetch_deleted` / `db_tasks_create` / `db_tasks_update` / `db_tasks_sync_tree` / `db_tasks_soft_delete` / `db_tasks_restore` / `db_tasks_permanent_delete` / `app_migrate_from_local_storage`
- 他機能: Schedule（`scheduledAt` 経由で双方向同期）/ Templates（タスクツリー構造の保存 / 展開）/ CalendarTags（単一タグ付与・フィルタ）/ UndoRedo（履歴統合）/ Timer（実行中残り時間表示）
- 非対応: WikiTags は対象外。Todo は RichTextEditor を持たないため `#tag` インライン記法による付与経路がなく、UI 経由のタグ付与も提供しない（タグ管理は CalendarTags に集約）

### Known Issues / Tech Debt

- ~~保留 S-4: `computeFolderProgress` パフォーマンス~~ → **Drop (2026-04-18)**: F=100 × T=50 (5100 nodes) で全フォルダ再計算 max 4.58ms。全サイズで 50ms しきい値を大幅に下回るため Compiler 有効化も不要。再計測トリガーは `.claude/archive/dropped/2026-04-18-folder-progress-batch-memo.md` 参照
- ~~保留 I-1: 数百件超の scheduled range 取得が全件 fetch になる~~ → **Drop (2026-04-18)**: `fetch_tree` を n=500/1000/3000 で計測、release ビルドで avg 3-19ms / max 3-25ms（M1 Mac）。iOS 5x 補正 + IPC/JS parse 込みでも 500ms しきい値未達。再計測トリガーは `.claude/archive/dropped/2026-04-18-tasks-fetch-by-range.md` 参照

### Future Enhancements

- 短期: `reminder_enabled` + `reminder_offset` に基づくデスクトップ通知（現状 UI のみで発火未実装の場合は補完）
- 中期: `priority` を使った Eisenhower 的ビュー、Claude による自動並べ替え提案（ADR-0005 Phase 2 の `reflect_on_day` 連携）

### Related Plans

- DROPPED: `dropped/2026-04-18-tasks-fetch-by-range`（I-1, 計測結果で Drop）/ `dropped/2026-04-18-folder-progress-batch-memo`（S-4, 計測結果で Drop）
- COMPLETED: `024-task-memo-tree-refactor`
- 上記 3 本のファイル実体は 2026-05-16 の archive 統合（3b4715cc）で削除済み。要約は [`archive/SUMMARY.md`](../../archive/SUMMARY.md) の同名セクションが持つ

---

## Feature: Schedule (Routine + ScheduleItems + CalendarTags)

**Tier**: 1
**Status**: ○基本完成 → 再設計中（2026-07-14 —「今日を組む場所」化）→ **再設計完了（2026-08-10 #591 実測。正本 = `archive/2026-07-14-schedule-redesign.md` — 全 Step + 並走 α 完了で archive 移動済み）**
**Owner Provider/Module**: `RoutineProvider` / `ScheduleItemsProvider` / `CalendarTagsProvider` / `frontend/src/components/Tasks/Schedule/` / `src-tauri/src/commands/{routine,schedule_item,calendar,calendar_tag,routine_tag,routine_group}_commands.rs`
**MCP Coverage**: `list_schedule` / `create_schedule_item` / `update_schedule_item` / `delete_schedule_item` / `set_schedule_complete` / `set_schedule_dismissed`
**Supports Value Prop**: V1 / V2
**Stack** (2026-05-24 並立期): Tauri SQLite → Supabase Postgres (Phase 2 S4 完了 / DU-C 着手予定)

### Purpose

1 日の運用（Day）と反復パターン（Routine）とカテゴリ分類（Calendar Tag）を独立した Provider で管理しつつ、Routine → ScheduleItems の自動同期 / backfill によって「ルーチン定義 1 回で日々の予定が自動展開される」状態を作る。Todos / Notes / WikiTags とも紐付き、1 日の運用中枢として機能する。

> 2026-07-11 #185 決定（現行仕様）: UI 上は「単一アイテム型（Event）+ 繰り返し設定」として提示し、Routine は生成テンプレートという実装詳細に位置づける。詳細 = `archive/2026-07-11-event-routine-unification.md`（COMPLETED・#474 で archive 移動。本節の Provider / IPC / backfill 記述は Tauri 期の履歴）。
>
> 2026-07-14 再設計（正本 = [`2026-07-14-schedule-redesign.md`](../../archive/2026-07-14-schedule-redesign.md)・COMPLETED で archive 済）: Schedule は「今日を見る場所」から**「今日を組む場所」（タイムブロッキング特化）**へ再定義し、閲覧責務は Briefing（朝刊）へ移譲する。あわせて実測訂正: 現行で配線済みの自動生成は表示中日付の `ensureRoutineItemsForDate`（materialise のみ — 当日 diff 更新は 2026-07-19 #279 で停止: done / 手動編集済み行を巻き戻すため creation-only 化。既存行への伝播は範囲選択ダイアログ経由の明示操作のみ）で、「1 週間先まで backfill」「Routine 変更の reconciliation」は未配線（デッドコード — 再設計 Step 4 で `reconcileRoutineScheduleItems` のみ配線し、他の未配線生成器は削除予定）。3 サブタブのうち DayFlow は退役済み（Day ビュー + 右サイドバー「今日の流れ」+ Mobile List に分散吸収）、Repeats（旧 Routine）タブは単一 Calendar タブ + 「繰り返しのみ表示」フィルタへ畳む決定（案 B・再設計 Step 5）。

### Boundary

- やる:
  - **Routine**: `frequencyType`（`daily` / `weekdays` / `interval`）+ `frequencyDays` / `frequencyInterval` / `frequencyStartDate` による反復定義と、シリーズの終了日 `frequencyEndDate`（その日を含む。null = 終わりなし。#2082 / migration 0033）、リマインダー、タグ付与（`group` 頻度 = RoutineGroup は **2026-07-26 #352 でコード撤去済み**（2026-07-14 決定の実施） — グループ管理 UI が存在せず割当対象が常に空で実質機能していなかったため。DB テーブルと 0008 CHECK の `'group'` は DDL ルールに従い残置し、読み込み時は `normaliseFrequency` が「発火しない routine」へ正規化する。**リマインダーは凍結を明記**: `reminderEnabled` / `reminderOffset` は型 + 作成 API のみで UI / 通知発火なし — 再開 = 通知基盤（Electron 包装 Phase 3）以降）
  - **ScheduleItem**: 日次アイテム CRUD（`date` / `startTime` / `endTime` / `isAllDay` / `completed` / `content` / `memo` / `reminderEnabled`）、Routine 由来（`routineId`）と個別作成の両方
  - **終了日（2027-01-02 #3181）**: 予定は終了日を持てます。追加のシート・追加のページ・編集パネルで選び、開始日から終了日までの毎日に出ます（時刻のある予定は、途中の日を終日で出し、終了が 0:00 ちょうどの最終日は出しません）。どの日の札を動かしても期間ごと動き、繰り返しの予定と Todo は終了日を持ちません。
  - **Routine backfill**: 1 週間先まで未生成の ScheduleItem を自動生成（`ensureRoutineItemsForWeek`）→ **やらない（2026-07-26 #352 で撤去）**: `ensureRoutineItemsForWeek` / `backfillMissedRoutineItems` / `syncScheduleItemsWithRoutines` は一度も配線されないデッドコードだったため削除した。現行の materialise は表示中日付の `ensureRoutineItemsForDate`（2026-07-19 #279 で creation-only 化 — 既存行の diff 更新は行わない）と可視範囲の `ensureRoutineItemsForDateRange` の 2 本
  - **Routine 変更の反映**: **頻度**を変更したときに materialise 済みの未来 occurrence へ reconciliation → **配線済み（2026-07-26 #352）**: `reconcileRoutineScheduleItems` が繰り返し設定の編集（Calendar のイベント詳細）で発火し、発火日から外れた未来行を soft-delete / 新たに発火する日を生成する。done / dismissed / 過去 / 手動編集済みの行は対象外（下記「競合解決ルール」1-3・vitest = `shared/tests/reconcileRoutine.test.tsx`）。**再生成は表示中の範囲に閉じる。掃除は、繰り返しの設定の変更を「すべての予定」に反映したときだけ繰り返し全体に広げ、開いている予定は消さない**（2026-12-01 #2924。開いた画面と幅で結果が変わらないようにするため。範囲の外の日は、開いたときに `fillRoutineItemsForDateRange` が作る）。**窓の外は自動では拾われない**（2026-07-28 #408 で実測 — ナビゲーションは `loadDateRange` で取得するだけで生成しない）ので、設定の「予定」にある繰り返しの一覧の「次の回を表示」（#3040）から次回オカレンスへ飛ぶ経路だけが `ensureRoutineItemsForDateRange` を明示的に打つ（右の欄の繰り返しの一覧は #2990 で消し、一覧は設定へ移った）。**タイトル / 時刻**の系列伝播は範囲選択ダイアログ → `updateFutureScheduleItemsByRoutine`（#279）。旧 Routines タブ（今日から 6 週間の固定窓・同ダイアログ無し）は #408 で退役
  - **カスケード削除**: Routine 削除時に紐づく ScheduleItem も削除（配線済み。繰り返し解除 = `detachRoutine` は過去実績を保全 — #185 実装済み）
  - **Calendar Tag**: 色・名前の CRUD、ScheduleItem への複数付与 → CalendarTags は DU-F で全プラットフォーム撤去済み（履歴）。分類の後継 = カレンダー台帳（calendars）のタグフィルタ配線（再設計 Step 6）+ life-tags。**2026-08-29 #1173 で台帳ごと退役**: 「カレンダー」は 1 タグのフィルタに名前を付けただけだったので、多タグの**グループ**（`wiki_tag_groups` + `wiki_tag_group_assignments` — DDL 追加なし）へ置換し、ツールバーの歯車をフィルタアイコン + タグのマルチセレクトに差し替えた。`public.calendars` テーブルは残置（DROP は 🛑 ユーザー push ゲート）
  - **3 サブタブ UI**: Calendar（月 / 週 / 日）/ DayFlow（1 日の時系列）/ Routine（定義一覧 + 達成率）→ 本行は Tauri 期の履歴（2026-07-14 注記）: DayFlow は退役済み（Day ビュー + 右サイドバー「今日の流れ」+ Mobile List に分散吸収）、Routine（Repeats）タブは単一 Calendar タブ + 「繰り返しのみ表示」フィルタへ畳む決定（案 B・再設計 Step 5）
  - **右の欄（2026-12-13 #2990。#3007 の Desktop の分を含む。2026-12-28 #3214 で絞り込みを別の画面へ移した）**: 右の欄のタブ（今日の流れ / Todo / 繰り返し）は無くした。欄の上から「予定を追加」、「表示と絞り込み」の 1 行（今の絞り込みの要約と件数の印。下に、この期間に隠している件数）、種類のタブ（すべて / 予定 / Todo）、その日の一覧の順に並ぶ。種類のタブはカレンダーとその日の一覧の両方を絞り込み、祝日は種類に関係なく「祝日を表示」だけに従う。その日の一覧は Desktop では今日、スマホ幅では選んだ日で、祝日の行は足さない。種類が Todo のときだけ、一覧の下に「その他の Todo」（日付の無い Todo と別の日の Todo。タグの絞り込みが効く）が出て、Desktop では行をカレンダーへドラッグして日時を付けられる。欄を開いているあいだ、上の帯は今日・‹ ›・期間・週 / 月だけになり、欄を閉じると絞り込みと追加が帯に戻る。「すべて表示」は祝日も表示に戻すので、設定の「祝日を表示」も変わる（同じ値を読むため）。種類・繰り返し・タグの絞り込みは、ほかのセクションやタイムチャートへ移っても残り、再読み込みで消える（#3210。持ち主は `web/src/schedule/ScheduleFilterStateContext.tsx`）。繰り返しの一覧は設定の「予定」へ移した（#3040）。スマホ幅は同じ欄を左の引き出しで出し、「予定を追加」だけは一覧の長さによらず引き出しの最下部に固定する（#3214）。決定 = `decisions/2026-12-13-schedule-side-column-homes.md`、計画 = `docs/vision/plans/2026-12-13-schedule-side-column.md`
  - **表示と絞り込みの画面（2026-12-28 #3214）**: カレンダーの絞り込みは 1 つの画面にまとまっている（`shared/src/components/schedule/ScheduleFilterScreen.tsx`）。上から、種類、表示するもの（祝日を表示・繰り返しを表示のチェック）、タグ、保存したグループ（適用・保存・編集・削除）、「すべて表示」の順に並ぶ。押すとすぐにカレンダーと一覧へ効き、適用のボタンは無い。Desktop では中央のパネル（幅 30rem）、スマホ幅では全画面で開く。入口は、右の欄の「表示と絞り込み」の 1 行と、カレンダーの上の絞り込みのボタンである。ボタンの名前は両幅とも「絞り込み」で、効いているあいだの件数は、Desktop ではタグだけ、スマホ幅では種類・祝日・繰り返し・タグの合計を数える
  - **ヘッダーのタブ「カレンダー / タイムチャート」（2026-12-13 #3003）**: 予定のヘッダーを 2 つのタブにしました。開いたときはカレンダーで、上に書いたカレンダーの中身と動きは変わりません。タブの状態は web の殻（`useShellNavigation`）が持ち、戻るボタンの履歴にも入ります。選んでいないタブは外します。ほかの画面から予定宛ての依頼（Todo の追加・Todo の一覧・Todo や予定を開く・リンクから開く・繰り返しの次の回）が届いたときは、受け取るのがカレンダーだけなので、カレンダーのタブへ切り替えます
  - **タブを行き来してもカレンダーの場所を保つ（2026-12-13 #3081）**: カレンダーで別の月や週を開いてからタイムチャートへ切り替え、カレンダーに戻ると、開いていた日と表示（月・週）のまま出ます。保つのは予定の画面を開いているあいだだけで、ほかの画面へ移って戻ると今日から始まります。今日を開いたまま切り替えたときは、戻ったときの今日に合わせます。ほかの画面から「この予定を開く」の依頼が届いたときは、依頼の日が優先です。
  - **タイムチャート（2026-12-13 #3003）**: 目標を期間の帯で、Todo を日付の位置の ◆ で並べます。目盛りは週（先週の日曜から 5 週間）・月（先月から 4 か月）・年（1 月から 15 か月）で、「今日」と前後のボタンで動かします。帯の期間は、開始日と終了日があればそれ、無ければ区切り（年・月・週）から出します。帯は 4 つの見た目（取り組み中・これから・期間を過ぎた・達成）で、取り組み中と期間を過ぎた帯は進み具合を塗ります。達成の判定は朝刊の目標と同じ `judgeGoals` です。行は、表示の範囲に重なる目標とその親の木、各目標に結び付いた Todo、最後に「どの目標にもつながらない Todo」（未完了のものと、範囲の中の日に完了したもの）です。表示の範囲の外の目標にだけ結び付いた Todo も、この最後の並びに入れます。日付の無い Todo は、今日の線の右に「日付なし」の札で出します。今日は縦の点線と札で示し、チャートは枠で囲みません。**目標の帯は動かせます（2026-12-13 #3067）**: 帯の中ほどをドラッグすると期間ごと、左右の端をドラッグするとその日だけが 1 日単位で動きます。表示の範囲で切れた端はつかめません。どの動かし方でも、帯は 1 日分は表示の範囲に残ります。それより先へは、チャートを前後に動かしてから動かします。帯にフォーカスがあるときは ← / → で期間ごと 1 日、Shift + ← / → で終了日だけが動き、押し終えて 600ms たつかフォーカスが外れたときに 1 回だけ保存します。Esc で動かす前に戻ります。保存するのは目標の開始日と終了日の 2 つだけで、区切りの鍵（`period_key`）は動かしません。開始日と終了日の無い目標は、動かしたあとの 2 つの日付を持つようになります。動かした 1 回はヘッダーの取り消しの 1 手で、取り消すと前の値（範囲の無かった目標は範囲なし）に戻ります。保存に失敗すると帯は元の位置に戻り、エラーを知らせます。Todo の ◆ は動きません。**右の欄・絞り込み・追加（2026-12-13 #3068）**: 行の題・帯・◆ を押すと、その目標か Todo を選び、行の見た目が変わります。もう一度押すか詳細を閉じると選択を外し、帯をドラッグした直後のクリックでは選びません。目標を選ぶと、右の欄（narrow では下から出るシート）に、目標の詳細（`GoalDetailPanel`）が出ます。詳細には開始日と終了日の欄を足し、2 つがそろっていて終了日が開始日より前でないときだけ、2 つを組で保存します。2 つとも空にすると、区切りから出す期間に戻ります。保存は帯を動かしたときと同じ道で、取り消しの 1 手になります。Todo を選ぶと、アプリに 1 つの Todo の編集パネル（ItemPanel）が開きます。何も選んでいないときの右の欄（narrow では左のドロワー）は、凡例と絞り込みです。絞り込みは、種類（年・月・週の目標と Todo）・達成済みを出すか・タグで、このタブだけの状態として持ち、保存しません。隠した目標の下の目標は 1 段上がり、隠した目標に結び付いた Todo は隠れます。タグを選ぶと、そのタグが付いた目標と Todo、それを下に持つ目標だけが残ります。絞り込み中はツールバーのボタンに件数の札が付きます。「どの目標にもつながらない Todo」の見出しは畳めます。ツールバーの「追加」から、目標（題・区切りの種類・上の目標。区切りは今日を含むもの）と Todo（題・任意の日付。目標を選んでいればその目標に結び付けます）を足せます。足した行は選んだ状態になり、取り消しの 1 手になります。チャートの幅は枠の幅まで広がり、右の欄の開け閉めで余白は残りません。**題の列の幅を変えられます（2026-12-15 #3117）**: 「目標と Todo」の見出しの右端の取っ手をドラッグすると、列の幅が 180〜560px のあいだで変わり、ダブルクリックで 300px に戻ります。取っ手にフォーカスがあるときは ← / → で 16px、Shift を付けると 64px ずつ変わり、Home で最小、End で最大になります。幅は端末に覚えさせ（`life-editor.timechart.label-width`）、チャートの枠が狭いときは日付の側に 240px を残すように描く幅だけを縮めます。スマホ幅には題の列が無いので、取っ手も出しません。**前の期間だけを広げられます（2026-12-15 #3118）**: 題の列と日付のあいだにある幅 28px の縦のボタン「もっと見る」を押すと、期間の終わりはそのままで、開始だけが週は 28 日・月は 2 か月・年は 6 か月ずつ前へ広がります。見ていた日付の位置を保ってから左へ滑り、動きを減らす設定では滑らせずに移します。ボタンは PC の幅の読み込み後だけに出し、「今日」「前へ」「次へ」と目盛りの切り替えで広げた分は元に戻ります。**目標の管理はここだけです（2026-12-15 #3005）**: つながりの「目標と Todo」タブを消し、その役目をここへ移しました。目標の詳細の「Todo をつなぐ」は、Todo を検索して選び、結び付けと外しをまとめて保存する画面を中央のダイアログで開きます。narrow ではシートの上に重ね、Esc と外側のクリックで閉じて、保存していない選択は捨てます。保存の途中と、保存の前に始まった読み直しは、保存した結び付きを消しません。途中で失敗した保存も、済んだ分を取り消しの 1 手にします。右の欄の「並び替え」では、目標の並びを標準・進み具合（達成した割合の高い順）・名前（数字は数として比べます）から選べます。並べるのは同じ親の目標どうしで、差の無い目標は標準の順を保ちます。並び替えはこのタブだけの状態で、絞り込みの件数には数えません。詳細で Todo の完了を切り替えると、保存を待たずに印と帯の進み具合が変わります。朝刊の目標のパネルの「タイムチャートで開く」は、このタブを開きます。木の行のドラッグでの組み替え・Todo の付け替え・「達成だけ」での絞り込み・完了した項目の折り畳みは移していません（絞り込みは「種類」と「達成・完了したもの」の切り替えで足ります）。上の目標は詳細の選択で変えます。計画 = `docs/vision/plans/2026-12-13-schedule-timechart.md`
  - **区切りを任意にする（2026-12-16 #3123）**: 目標の区切り（年・月・週）は「なし」にもできます。区切りの無い目標は開始日と終了日を必ず持ち、上の目標を持たず、年・月・週の目標を下に持てます（DB の決まりは `db-conventions.md` §15）。タイムチャートでは自分の期間の帯で出し、並びは年の目標より前です。絞り込みの種類に「期間を決めた目標」があります。目標の詳細に「区切り」の選択（なし・年・月・週）があり、選ぶと区切り・鍵・開始日・終了日・上の目標を 1 回の更新で書き、取り消しの 1 手で全部戻ります。「なし」にすると今の期間が目標の期間になり、上の目標を外します。年・月・週にすると開始日を含む区切りの期間になり、開始日と終了日を消し、上の目標がその区切りを持てなくなったときだけ外します。下の目標が乗れなくなる区切り（下に月の目標があるときの月と週）は選べず、理由を 1 文で出します。帯を動かす操作と日付の欄は区切りを変えません。区切りの無い目標では、日付の欄を両方空にして保存できません。追加の箱の区切りには「期間を決める」があり、選ぶと開始日（今日）と終了日（30 日後）の欄が出て、上の目標の選択は消えます。終了日が開始日より前なら追加できません。上の目標の候補には、期間が重なる区切りの無い目標も出ます。Todo の「目標につなぐ」の候補には、期間が今日を含む区切りの無い目標も「期間を決めた目標」の見出しで出ます。朝刊と夕刊の今年・今月・今週の欄、夕刊の「今日進んだ目標」、期間の終わりの見直しには出ません。MCP の目標の道具は区切りの無い目標を親や子に含んでも動き、`list_goals` には出さず、`update_goal` は上の目標を付けるのを断り、期間の終わりの答えを終了日を過ぎてから受け付けます
  - **チャートの一覧と、目標ごとのチャート（2026-12-16 #3004）**: タイムチャートのタブは、チャートの一覧から始まります。一覧の先頭は「すべての目標と Todo」のカードで、すべての目標と Todo を出す今までのチャートを開きます。その下に、一覧に載せた目標（`has_timechart`）のカードを、期間の始まりの早い順に並べます。カードには題・区切りの種類・期間・目標と Todo の数・完了した Todo の割合の帯・今日の位置を出します。目標のチャートは、その目標と下の目標（週の目標の下は辿りません）、それらに結び付いた Todo だけを出し、表示の範囲の外の目標も出して、「どの目標にもつながらない Todo」は出しません。目盛りは目標の長さで決め、120 日を超えると年、35 日を超えると月、それ以外は週で開きます。今日が目標の期間の外なら、期間の始まりのまわりで開きます。目標のチャートは、カードのほか、チャートの行の「タイムチャートで開く」ボタン（PC では行に乗ったときに出ます）と、目標の詳細の「タイムチャートで開く」からも開けます。行と詳細から開いても一覧には載りません。題の行の「← 一覧」で一覧へ戻り、目標のチャートでは同じ行の「一覧から外す」「一覧に足す」で載せ外しします。「すべての目標と Todo」には載せ外しがありません。「タイムチャートを作る」のダイアログでは、一覧に無い目標を選んで載せるか、題と区切り（期間を決める・年・月・週）で新しい目標を作って載せます。期間を決めるときは、開始日（今日）と終了日（30 日後）を選びます。新しい目標は 1 回の作成で一覧に載ります。載せる・外す・作るは、どれも取り消しの 1 手です。載せ外しは保存を待たずに画面に出し、保存の前に始まった読み直しは元に戻しません。目標のチャートの追加の箱では、目標はチャートの中の目標の下にだけ足せます。Todo は、選んだ目標が無ければチャートの目標に結び付きます。開いているチャートはタブの中だけの状態で、保存しません。タブを開き直すと、どこから来ても一覧から始まります。朝刊の目標のパネルの「タイムチャートで開く」も一覧に着きます。開いている目標が消えると一覧に戻ります。一覧では右の欄に何も出しません。計画 = `docs/vision/plans/2026-12-15-timechart-list-and-free-period-goals.md`
  - **タイムチャートの行を手で並べ替える（2026-12-28 #3213）**: 並びが「標準」のとき、行をつまみのドラッグか上下の矢印キーで動かせます。動かせるのは同じ親の、同じ種類の行の中だけです。組は、最上位の目標、ある目標の下の目標、ある目標の Todo、どの目標にもつながらない Todo の 4 つです。目標を動かすと、下の目標と Todo も付いて動きます。目標のつまみは種類の札で、wide ではマウスを乗せるとつまみの絵に変わります。Todo のつまみは行の左端にあります。同じ組の行がほかに無いときは、つまみを出しません。手で並べた行は、種類と日付の順より先に出て、並べていない行はそのあとに今までの順で続きます。「進み具合」「名前」の並びでは、つまみを出しません。目標は選んだ並びで出し、Todo は手で並べた順のままです。矢印キーで動かした分は、600ms 止まったとき、つまみから離れたとき、どこかを押したとき、ほかのキーを押したとき、チャートを離れたときのうち、いちばん早いときに 1 回だけ保存します。`Esc` は保存せずに元の順へ戻します。ドラッグは `Esc` で取り消せます。保存は「元に戻す」の 1 手で戻り、並べたことの無い行は「並べていない」に戻ります。保存に失敗すると、知らせを出して順を戻します。順は DB に持つので、Desktop とスマホで同じです（列は `db-conventions.md` §15 の `chart_order`）。朝刊の目標と Todo の一覧の順は変わりません。計画 = `docs/vision/plans/2026-12-28-open-issues-round.md`
  - Preview 編集 UI（編集内容の即時プレビュー）、タイムドラッグによる時刻変更
  - MCP 5 ツール（個別 ScheduleItem の CRUD + toggle 完了）
- やらない:
  - Google Calendar 連携（**2026-07-14 路線変更**: アプリ内蔵・Claude 側ミラーとも当面しない。tier-3 凍結のまま — 再開条件 = 朝刊（Briefing）ループが安定運用に入った後、ユーザーが改めて望んだ場合のみ。旧記述「まずは ICS 購読で片方向」は見送り）
  - 複数ユーザーでの予定共有 / 招待（§1 Non-Goals）
  - Mobile での Calendar Tag 管理（CalendarTagsProvider は §2 Platform 参照。現行は CalendarTags 自体が全プラットフォーム撤去済 — 詳細は Owner 全面改訂 Phase 5）
  - ~~Routine 自体の MCP 操作~~ → **2026-09-14 #1620 で作成 / 一覧 / 取得 / 削除を公開**。発生分の生成はアプリに残し、頻度変更（update）と Event からの昇格は MCP に出さない（理由 = #1620 のコメント）

### Acceptance Criteria

- [ ] AC1: `frequencyType=weekdays` + `frequencyDays=[1,3,5]` のルーチンを作成すると、今後 1 週間の月水金に ScheduleItem が自動生成され Calendar / DayFlow に表示される（2026-07-14 訂正: 現行の実挙動は「該当日を Calendar で表示した時点で materialise」— 週先行 backfill は未配線。DayFlow は退役済み）
- [ ] AC2: 既存 Routine の `startTime` を変更すると、未完了の関連 ScheduleItem の時刻が追従し、完了済みアイテムは影響を受けない（**Calendar 経由は成立**: 時刻 / タイトルは範囲選択ダイアログ → `updateFutureScheduleItemsByRoutine`（#279）、頻度は `reconcileRoutineScheduleItems`（2026-07-26 #352）。どちらも done / dismissed / 手動編集済みを除外する。**旧「未達 = Routines タブ経由の時刻変更」は 2026-07-28 #408 で解消**: 同タブごと退役し、時刻変更の経路が Calendar の範囲選択ダイアログ 1 本に集約された。詳細は下記「競合解決ルール」）
- [ ] AC3: Routine を削除（ソフトデリート）すると、その `routineId` を持つ未完了 ScheduleItem が同時に削除される（カスケード）
- [ ] AC4: `set_schedule_complete(id, completed: true)` で ScheduleItem を完了すると `completed=true` + `completedAt` が保存され、`routineId` がある場合は `routine_logs` に日次完了が記録される
- [ ] AC5: Calendar ビューの月 / 週 / 日表示が同じデータを一貫して表示し、どの画面で編集しても即時相互反映される（`useScheduleItemsContext` 共有）
- [ ] AC6: ScheduleItem を編集モードに入ると編集内容がリアルタイムでプレビュー表示され、キャンセル時は変更前の状態に戻る
- [ ] ~~AC7: Calendar Tag を作成して ScheduleItem に複数付与すると、Calendar / DayFlow 上でタグ色がアイテムの縁取り / バッジに反映される~~ → **Retired (2026-07-14 再設計 Step 0)**: CalendarTags は DU-F で全プラットフォーム撤去済みのため形骸化。分類の後継 = カレンダー台帳（calendars）のタグフィルタ（再設計 Step 6 で配線）→ さらに 2026-08-29 #1173 で台帳も退役し、後継は**タググループ**のマルチセレクトフィルタ
- [ ] AC8: Claude Code が MCP `list_schedule` を呼ぶと、指定日 / 日付範囲の ScheduleItem（Routine 由来含む）が UI と同じ内容で返る（handler の Supabase 化は #256 で完了 — 実データでの一致確認は未実施）
- [ ] ~~AC9: Mobile（iOS）では CalendarTagsProvider は hydrate されず、タグ関連 UI が出現せず、他機能（Calendar 月表示 / Routine）は動作する~~ → **Retired (2026-07-14 再設計 Step 0)**: CalendarTags 全撤去により前提が消滅。Mobile の責務は再設計 Step 5 で List（今日）+ FAB に絞る
- [ ] AC10: ドラッグで ScheduleItem の時間 / 日付を変更すると DB に永続化され、Todos (`scheduledAt`) と双方向同期される（2026-07-14 注記: 前段のドラッグ永続化は実装済み。Todos 双方向同期は**未達** — 再設計 Step 2 で実装予定）

### 競合解決ルール（Routine 自動生成 × 手動編集 — 2026-07-14 文書化）

同一 Routine から materialise 済みの occurrence（Event 行）と、Routine 定義の変更・再生成との競合は次のルールで解決する（vitest = `shared/tests/reconcileRoutine.test.tsx`（頻度伝播 / #352）+ `shared/tests/ensureRangeCleanup.test.tsx`（生成器の掃除 / #296））:

1. **実績は不可侵**: 完了（`done`）または dismiss 済みの occurrence は、再生成・reconcile・カスケード削除のいずれからも上書き / 削除されない（生活記録の保全）。dismiss 済み行は live 扱いで同日の再生成もブロックする（`uq_events_payload_routine_date` の意味論 — #185 計画書 Risks 参照）
2. **手動編集は Routine 変更に勝つ**: occurrence 単位で個別編集された行は、Routine の頻度 / 時刻変更の未来伝播（reconcile）が上書きしない。伝播対象は「未完了・未 dismiss・手動未編集」の materialise 済み未来行のみ。**手動編集の判定（2026-07-26 #352 で確定・DDL ゼロ）= 編集前の Routine テンプレート値（title / startTime / endTime）との一致比較**: 一致する行だけが「未編集」。時刻 null の Routine は生成デフォルト（09:00 / 09:30）を実効値として比較する（null をワイルドカード扱いすると手動時刻の行が保護を失う）。日付が `source_date` からずれた行（手動移動）も編集扱いで対象外（#296）。**memo は判定に含まない**（テンプレートに対応概念が無く、Routine 側に比較対象が存在しないため）— タイトルも時刻も既定のままメモだけ書いた行は「未編集」扱いで掃除対象になる
3. **頻度変更で発火日から外れた未来行**: 未完了・手動未編集の行のみ掃除（soft-delete）する。完了 / dismiss 済みはルール 1 のとおり残す
4. **繰り返し解除（`detachRoutine`）**: 今日以降の未完了 occurrence のみ soft-delete し、それ以外の生存 occurrence（過去分の完了 / 未完了、および未来の完了済み分）は残す。残す occurrence は `routine_item_id` を NULL 化して Routine から真に切り離す（#185 の 2026-07-12 S-1 — 「detach → ゴミ箱を空にする」が過去実績を巻き込む事故経路の封鎖。detach 後は過去分の routine variant 表示が外れるトレードオフは受容済み）
5. **範囲選択ダイアログ（2026-07-19 #279 — #185 の「編集は常に系列全体・この回のみは Non-goal」決定を SUPERSEDE）**: 繰り返し由来 occurrence のタイトル / 時刻の編集、および削除は、画面中央の範囲選択ダイアログ（この予定のみ / この予定と今後の予定 / すべての予定）を経由する。編集 = この予定のみ → 当該行のみ patch（以後ルール 2 の手動編集扱い）／今後・すべて → Routine テンプレート更新 + `updateFutureScheduleItemsByRoutine`（ルール 1・2 準拠: done / dismiss / 手動編集済み行は伝播対象外。anchor = 当該 occurrence 日付、すべて = epoch）。削除 = この予定のみ → dismiss（Issue 017 の再生成防止意味論）／今後 → `detachRoutine(id, 当該日)` ／すべて → `softDeleteRoutine`（全 live occurrence をゴミ箱へ = ユーザーの明示選択・Trash から復元可）。日付をまたぐドラッグ移動と memo 編集はテンプレートに対応概念が無いため常に occurrence 単位（ダイアログなし）
6. **繰り返しの設定の変更と「なし」も範囲選択ダイアログを経由する（2026-12-01 #2924 — D-20260916-sched-2 を置き換える決定 `decisions/2026-11-30-ask-scope-on-repeat-change.md`）**: すでに繰り返しに入っている予定で、繰り返しの設定を変えるか「なし」にして保存すると、1 回の保存につき 1 回だけダイアログを出す。同じ保存のタイトル・時刻・タグの変更も、選んだ範囲に合わせて当てる。キャンセルすると何も書かない。基準の日は開いている予定の（保存の前の）日付で、開いている予定はどの選択肢でも消さない。単発の予定を繰り返しにするときは聞かない。繰り返しを設定した最初の予定では「この予定と今後の予定」を出さない（「すべての予定」と同じ結果になるため）
   - 「なし」: すべて → `detachRoutine`（今日より前の日の分と開いている予定は単発として残る）／今後 → `endRoutineSeries`（繰り返しを前日で終わらせ、開いている予定を単発にし、その日以降の未完了の行をゴミ箱へ）／この予定のみ → `releaseRoutineOccurrence`（その 1 件だけを外し、繰り返しはその日を飛ばして続く）
   - 設定の変更: すべて → テンプレート更新 + 繰り返し全体の reconcile（開いている予定は残す）／今後 → `endRoutineSeries` のあと、開いている予定から新しい設定の繰り返しを作る／この予定のみ → `releaseRoutineOccurrence` のあと、その 1 件から新しい設定の繰り返しを作る
   - 「その日を飛ばす」は DDL を足さず、同じ繰り返し・同じ `source_date` の dismiss 済みの行（飛ばす印）で表す。ルール 1 のとおり dismiss 済みの行は同じ日の再生成を止める
   - 取り消しは 1 回の保存を 1 件として戻す。タグの写しは取り消しても残る
7. **繰り返しの予定も Todo に変換できる（2026-12-02 #2934 — D-20260810-sched-5 を置き換える決定 `decisions/2026-11-30-convert-repeating-event-to-todo.md`）**: 繰り返しに入っている予定で「Todo に変換」を押すと、範囲選択ダイアログを 1 回出す（題は「「<題名>」を Todo に変換します」、確定のボタンは「Todo に変換」）。選ぶまで何も書かず、キャンセルしても何も書かない。Todo には繰り返しが無いので、どの選択肢でも Todo になるのは開いている 1 件だけになる
   - 書き込みは 2 段で、先に開いている予定をルール 6 の「なし」と同じ書き込みで繰り返しから外し（すべて → `detachRoutine`／今後 → `endRoutineSeries`／この予定のみ → `releaseRoutineOccurrence`）、そのあと単発になった予定を今までの変換（`convertEventToTodo`）に通す。変換の本体は、繰り返しに結び付いた行を今までどおり断る
   - 「この予定のみ」では、ルール 6 の飛ばす印がその日の再生成を止める
   - 2 段目が失敗したら 1 段目を戻して「変換に失敗しました」と出す。戻せなかったときは、繰り返しが元の形に戻っていないことを伝える
   - 取り消しは 1 回の変換を 1 件として戻す。予定を先に戻し、そのあと繰り返しを戻す
8. **自動の生成は、サーバーから読み直した繰り返しの一覧だけで走る（2026-12-03 #2951）**: 起動のとき、繰り返しの一覧は前回の控え（IndexedDB）から先に入る。控えには、別の端末でゴミ箱へ入れた繰り返しや、終了日を書いた繰り返しが古い形で残っていることがある。そのため、今日の分を作る処理（`RoutineScheduleSync`）と見えている範囲の分を作る処理（`useRoutineRangeFill`）は、この画面を開いてからサーバーの読み直しが届くまで何も書かない。届いたら、その一覧で 1 回走る。同じページで読んだ一覧に、そのあと変更の知らせが来ていなければ、読み直しを省いてもその一覧で走る（#2328 の読み直しの省略）。合図は `useDomainLoad` の `confirmed` で、繰り返しの文脈では `routinesConfirmed` として渡る。オフラインで起動したときは読み直しが届かないので、つながるまで予定を作らない。vitest = `web/tests/routineGenerationGate.test.tsx`・`shared/tests/routinesServerConfirmed.test.tsx`

### Dependencies

- DB Tables: `schedule_items` / `routines` / `routine_logs` / `routine_groups` / `routine_tag_definitions` / `routine_tag_assignments` / `calendars` / `calendar_tag_definitions` / `calendar_tag_assignments`
- IPC Commands: `db_schedule_items_fetch_by_date[_all|_range]` / `db_schedule_items_create|update|delete|soft_delete|restore` / `db_routines_fetch_all|create|update|delete|soft_delete|restore|permanent_delete` / `db_routine_tags_*` / `db_routine_groups_*` / `db_calendar_tags_*`
- 他機能: Todos（`scheduledAt` 経由で双方向同期）/ Notes（`noteId` 連携）/ WikiTags / Reminders
- 外部サービス（将来）: Google Calendar (ICS 購読 → OAuth) → **見送り（2026-07-14 路線変更 — ICS 経路含む）**: 再開条件は上記 Boundary「やらない」/ `tier-3-experimental.md` §Google Calendar 連携を参照

### Known Issues / Tech Debt

- ADR-0003 統合済み（3 Provider 分割でパフォーマンス改善）
- CalendarTags は DU-F で全撤去済み。当時の iOS / Android の殻で CalendarTagsProvider を省いていた分岐も、殻とともに #2760 で消した（ホストごとに省く Provider は無い — CLAUDE.md §2）
- Routine の頻度は MCP から変更できない（#1620 で `update_routine` を見送り — 生成済みの未来の発生分を揃える reconcile がアプリ側にしか無いため）
- ~~conflict: 同じ Routine から手動編集された ScheduleItem と自動再生成の競合解決ルールが未文書化~~ → **解消 (2026-07-14 文書化 / 2026-07-26 #352 でテスト化)**: 上記「競合解決ルール」+ `shared/tests/reconcileRoutine.test.tsx`

### Future Enhancements

- ~~短期: Routine の MCP ツール化~~ → **完了（2026-09-14 #1620）**: create / list / get / delete の 4 本
- 中期: Routine 未達成通知、Claude による「今日のスケジュール提案」（ADR-0005 Phase 2）
- ~~Google Calendar 連携（ICS 購読 / OAuth 双方向）~~ → **見送り（2026-07-14 路線変更）**: 再開条件 = 朝刊（Briefing）ループの安定運用後にユーザーが改めて望んだ場合のみ（→ `tier-3-experimental.md` §Google Calendar 連携）

### Related Plans

- COMPLETED: `archive/2026-07-14-schedule-redesign.md`（Schedule 再設計 — 本節 2026-07-14 現行化の出典。#466〜#469 も close 済み・2026-08-10 #591 で archive 移動）
- COMPLETED: `archive/2026-07-11-event-routine-unification.md`（#185 — Event/Routine UI 統合。#474 で archive 移動）
- 関連 ADR: `.claude/archive/adr/0003-schedule-provider-decomposition.md` / `.claude/archive/adr/0004-schedule-shared-components.md`

---

## Feature: Notes

**Tier**: 1
**Status**: ◎完成
**Owner Provider/Module**: `NoteProvider` / `frontend/src/components/Materials/Notes/` / `src-tauri/src/commands/{note,note_connection}_commands.rs`
**MCP Coverage**: あり（一覧はコード `mcp-server/src/tools.ts` が正）
**Supports Value Prop**: V1 / V3
**Stack** (2026-05-24 並立期): Tauri SQLite → Supabase Postgres (Phase 2 S3 完了)

### Purpose

ツリー階層で構造化された長文ナレッジベース。TipTap リッチテキスト + スラッシュコマンドで自由に書け、note_connections により別ノートと双方向リンクでき、ピン留め・パスワード保護を持つ「Life Editor 版 Obsidian / Notion ページ」。

### Boundary

- やる:
  - `parentId` + `order` による順序管理 — **folder 退役済み (2026-07-27 #375)**: フォルダツリー UI は S1 でタグ見出しグルーピングに置換され、`createFolder` は撤去・legacy `note_type='folder'` 行は fetch 時に除外（`isLegacyNoteFolderRow`）。**`NoteNodeType` は 2026-08-18 #1047 で `"note" | "template"` に再拡張**（テンプレートは `note_type='template'` の notes 行。一覧 / 検索 / 件数 / ゴミ箱からは同じ `keep` 節で除外され、`listNoteTemplatesUnified` だけが返す）。まとまりの表現は life-tag が担う（Connect グラフの project ノードも同時退役）。**ノートのネストも 2026-07-27 #418 で Todos と対称に退役**（`moveNodeInto` と `moveNode` の親変更分岐を撤去。`createNote({ parentId })` は API として残るが呼び出し側は常に未指定）
  - TipTap エディタ（`content` は TipTap JSON）+ スラッシュコマンド + バブルツールバー
  - **表（2027-01-01 #3165）**: スラッシュコマンドの「テーブル」で入れる。表の上に名前を付けられる（無くてもよい）。見た目は行の下線と列の間の縦線だけで、見出しの行は背景を持たない。操作は画面で分かれる。幅 768px 以上でマウスのある画面では、行・列・表の横のつまみのメニュー（挿入・複製・中身を消す・削除・列の名前・昇順と降順）と、行と列のドラッグの並べ替え、末尾に足す帯を使う。スマホ幅とマウスの無い画面では、表の上の操作のバー（行と列の追加・削除、表の削除、名前）を使う。つまみの操作では、見出しの行は動かず、見出しを除いた最後の 1 行と最後の 1 列は消せない。結合したセルのある表では、つまみの操作のうち行と列の複製・並べ替え・ドラッグが使えない
  - **コールアウト（2027-01-02 #3148）**: 背景の色と絵文字の付いた囲み。スラッシュコマンドの「コールアウト」か、ノートの本文で文字を選ぶと出るバーの「コールアウトで囲む」で作る。新しい囲みは灰色と 💡 で始まる。中には見出し・リスト・表のほか、別の囲みも入る。最後の空の行で Enter を押すと外に出る。左上の絵文字を押すと小さな箱（スマホでは下からのシート）が開き、絵文字（よく使う 14 個と、全部の絵文字の一覧。「絵文字なし」も選べる）と背景の 6 色（灰・青・緑・黄・赤・紫）を変えられる。同じ箱で、囲みだけを外すことも、中身ごと消すこともできる。MCP の `> [!NOTE]` などの記法で書いた囲みも同じ見た目で開く。Markdown に戻すと絵文字と灰色は消えるので、それを持つ本文には `contentTextLossy` が付く
  - **画像 / ファイルの添付・埋め込み（2026-09-01 #1404）**: スラッシュコマンドの `image` / `file` から。Notes の本文に加え、2026-10-07 から Daily の本文でも使える（夕刊の振り返り欄は対象外 — 閉じた状態が文字だけのプレビューで添付を描けないため）。実体は**非公開** Storage バケット `attachments` の `<uid>/<uuid>.<ext>`（migration 0027 のポリシーが第 1 セグメント = `auth.uid()` で認可）で、ドキュメントが持つのは**パスだけ** — バケットが非公開なので URL は署名付き・1 時間で失効し、ノートに焼き込めない。描画時に `attachment` ノードが毎回署名 URL を引く。$0 厳守のため 1 ファイル 10 MB 上限（無料枠 = 1 GB / 月 5 GB egress / 1 アップロード 50 MB。クライアントとバケット両方で担保）
  - 相互接続（`note_connections` テーブル、1 対 1 で delete_by_note_pair をサポート）
  - ピン留め（`isPinned`）/ 全文検索（`db_notes_search`）/ パスワード保護（`hasPassword` + set/remove/verify）
  - **編集ロックは退役（#2757）**: 切り替えの処理と画面は消した。DB の列 `is_edit_locked` と型の `isEditLocked` は、DDL を打たずに残してある（読むだけで、書く画面は無い）
  - ソフトデリート + 復元 + 完全削除（UI からのみ実行可能）
  - `icon` / `color` のカスタマイズ
  - WikiTags 経由でのタグ付与（`note_tags` / `note_tag_definitions`）
- やらない:
  - 複数ユーザーでの共有・コメント（§1 Non-Goals）
  - MCP 経由の削除（安全性配慮により UI 限定、安易な Claude オペミス防止）
  - note_connections の多対多リレーション UI（Paper Boards で別途扱う）
  - **Note ⇄ Todo / Event の相互変換（2026-08-18 ユーザー確定 #1043）** — ノートを Todo / 予定に変える路線も、その逆も取らない。ノートと予定・Todo の結び付けは item link（`[[`）とタグが担う。**Todo ⇄ Event のロール変換（#625 `itemConvert.*` / `SupabaseItemConversionService`）はこの決定の対象外で、そのまま残る**。着手時点（#1043）でノート側の変換入口・変換ロジック・i18n キーはいずれも実在せず、撤去対象は無かった — この行は「今後も作らない」ことの記録

### Acceptance Criteria

- [ ] AC1: note を作成して TipTap で編集すると、`content` が TipTap JSON として DB に保存される（旧「Note フォルダ配下」前提は 2026-07-11 #225 で退役 — 整理はタグ見出しグルーピング）
- [ ] AC2: スラッシュコマンド（`/heading` / `/bullet` 等）とバブルツールバーが TipTap エディタ内で動作する
- [ ] AC3: 2 つの既存ノートを選択して接続すると `note_connections` にレコードが追加され、双方のノート詳細に相互リンクが表示される（解除で両方向から消える）
- [ ] AC4: Note を Pin すると一覧の先頭（Pinned セクション）に固定され、再起動後も維持される
- [ ] AC5: Note にパスワードを設定すると、開く前に verify が要求され、失敗時は `content` が表示されない
- [ ] AC6: 全文検索（`db_notes_search`）で本文 / タイトル両方にマッチし、UI の検索結果が DB 結果と一致する
- [ ] AC7: Claude Code が MCP `list_notes` を呼ぶと現在の UI に表示されているノート一覧が返る。`update_note` で編集すると UI 側にも即時反映される（再読込で）
- [ ] AC8: Note を削除するとゴミ箱に移動し、TrashView から復元 / 完全削除できる（MCP からも `delete_note` で削除・`restore_item` で復元できる — #782 ①。完全削除は TrashView のみ）

### Dependencies

- DB Tables: `notes` / `note_connections` / `note_tags` / `note_tag_definitions`
- IPC Commands: `db_notes_fetch_all` / `db_notes_create|update|soft_delete|restore|permanent_delete` / `db_notes_search` / `db_notes_{set,remove,verify}_password` / `db_note_connections_create|delete|delete_by_note_pair`
- 他機能: WikiTags（タグ付与・検索）/ Memo（日次メモとの位置付け分離）/ Templates（将来的なテンプレート展開）
- ライブラリ: TipTap (`@tiptap/react`)
- Storage: 非公開バケット `attachments`（#1404。バケット作成・ポリシー投入は DDL push と同枠の人手ゲート）

### Known Issues / Tech Debt

- MCP 経由でノートを削除できない（安全性重視の設計判断だが、Claude が大量整理する用途には不向き）
- `note_connections` の UI が現状ペア単位で、ネットワーク的な関係性可視化がない（Paper Boards で別途）
- 添付の**孤児回収が無い**（#1404）: ノートから画像ノードを消しても Storage の実体は残る。undo で復活しうる以上、編集のたびに消すのは正しくないため意図的に未実装。容量が問題になったら「全ノートを走査して参照されていないオブジェクトを消す」掃除を別途用意する
- 添付の**アップロード進捗が出ない**（#1404）: ノード挿入はアップロード完了後（途中で保存されると存在しないパスを指すノードが永続化されるため）。10 MB 上限が待ち時間の歯止め

### Future Enhancements

- 短期: NotebookLM / Gemini からのリッチペースト強化、Claude による関連ノート提案（接続候補レコメンド）
- 中期: `note_connections` を活用したグラフビュー、WikiTag 変更時の bulk 更新

### Related Plans

- IN_PROGRESS: なし

---

## Feature: Daily (Memo)

**Tier**: 1
**Status**: ◎完成
**Owner Provider/Module**: `MemoProvider` / `frontend/src/components/Materials/Memos/` / `src-tauri/src/commands/{memo,time_memo}_commands.rs`
**MCP Coverage**: `get_memo` / `upsert_memo`
**Supports Value Prop**: V1 / V3
**Stack** (2026-05-24 並立期): Tauri SQLite → Supabase Postgres (Phase 2 S2 完了 / Memo は dailies テーブルとして移行済)

### Purpose

日付（YYYY-MM-DD）に 1 エントリ対応する「その日の思考ログ」。Schedule DayFlow と Connect セクション（DailyMemoView）から参照でき、TimeMemo は時刻ベース（date + hour）の補助記録として Schedule タイムグリッド上に埋め込む。Note との違いは「日付主軸、階層なし、常に 1 日 1 エントリ」。

### Boundary

- やる:
  - **Memo**: 日次 1 エントリ（`id='memo-<date>'`）、TipTap コンテンツ、ピン留め、パスワード保護（編集ロックは #2757 で退役 — Notes と同じ）
  - **本文 = その日の 1 本の文章（2026-10・#2123）**: Daily の本文から朝刊の節・宣言の節・「夕刊」の見出し・「気分: n/5」の行を除いた残りを 1 本の文章として編集する。夕刊の締めくくりの欄と同じ `readDailyText` / `writeDailyText` を使い、開いただけの日は保存し直さない。朝刊の講評と古い宣言は `readMorningRecord` で本文とは別の欄に読み取り専用で出す。本文の下は気分の★と評価の数字 4 つ（予定の数・Todo の達成率・作業時間・今日進んだ目標の数）だけで、★は夕刊の★と同じく発行時刻も入れる（D-20261006-main-5〜8・実装 = `web/src/daily/DailyView.tsx`）
  - **TimeMemo**: 時刻付き短文メモ（`date` + `hour` + `content`）、Schedule タイムグリッドに埋め込まれる補助記録
  - MCP `get_memo` / `upsert_memo` による Claude からの読み書き（日記自動記入 / 過去分検索）
  - ソフトデリート + 復元 + 完全削除（UI 限定）
  - WikiTags 経由でのタグ付与
- やらない:
  - 1 日に複数 Memo 作成（それは Notes で扱う）
  - MCP 経由での削除（安全性重視）
  - Memo 間の相互リンク（Note と用途を分離）

### Acceptance Criteria

- [ ] AC1: Schedule DayFlow / Connect > DailyMemoView から特定日を開くと、その日の Memo エントリがインライン編集可能な状態で表示される（存在しなければ upsert で作成）
- [ ] AC2: `upsert_memo(date, content)` を MCP 経由で呼ぶと、同じ日の UI 表示が次回ロード時に更新される（同じ日付で 2 回呼ぶと上書きされ重複は作られない）
- [ ] AC3: Memo にパスワードを設定すると、verify 前は `content` が UI に表示されず、MCP `get_memo` でも本文が返らない
- AC4（退役 — #2757）: 編集ロックの切り替えは消したので、この項目は検証しない
- [ ] AC5: Schedule タイムグリッド上で時刻セルをクリックすると、その時刻の TimeMemo（`date` + `hour`）が編集でき、空内容保存で自動削除される
- [ ] AC6: ピン留めした Memo は Memos 一覧の先頭に固定表示される
- [ ] AC7: Memo を削除すると `is_deleted=1` になり、TrashView で復元 / 完全削除できる（MCP 経由では不可）

### Dependencies

- DB Tables: `memos` / `time_memos`
- IPC Commands: `db_memo_fetch_all|by_date` / `db_memo_upsert|delete|restore|permanent_delete` / `db_memo_toggle_pin|toggle_edit_lock` / `db_memo_{set,remove,verify}_password` / `db_time_memos_fetch_by_date|upsert|delete`
- 他機能: Schedule（DayFlow / タイムグリッドに埋め込み）/ Notes（用途分離の対比）/ WikiTags（タグ付与）

### Known Issues / Tech Debt

- MCP ツールが `get_memo` / `upsert_memo` のみ（TimeMemo / ロック / パスワード対応なし）
- 日付を跨ぐ思考（週次振り返り等）を扱う専用 UI がない → Notes で代替

### Future Enhancements

- 短期: MCP `list_memos` 追加（日付範囲取得、Claude の reflect_on_day 連携）
- 中期: 感情 / 集中度ラベル付け（Claude Cognitive Architecture の Episodic Memory 入力）

### Related Plans

- IN_PROGRESS: なし

---

## Feature: Database (Notion 風汎用 DB)

**Tier**: 1
**Status**: ✗凍結 (2026-07-04 D-20260704-main-1・移行 SSOT Phase 5-A) — 汎用 Database は凍結し、**現行スタック（Electron + Supabase）に実装は無い**。以下の本文（○基本完成 = PropertyType 5 種 / フィルタ / ソート / 集計）は退役した Tauri 期の履歴として保持する。再開するなら移行 SSOT の Phase 5 完了後に MCP 拡張と合わせて再検討 → CLAUDE.md §4 / §8
**Owner Provider/Module**: `frontend/src/components/Database/` / `src-tauri/src/commands/database_commands.rs`
**MCP Coverage**: — （Phase 1 で `list_databases` / `query_database` / `add_database_row` / `update_database_cell` 追加予定、ADR-0005 関連）
**Supports Value Prop**: V3
**Stack** (2026-05-24 並立期): Tauri SQLite → Supabase Postgres (**移行 Phase 1 で延期**、Phase 5 後に MCP 拡張と合わせて再開予定)

### Purpose

家計簿・読書記録・習慣トラッカー・連絡先など、Todos / Schedule / Notes で表現しきれない「ユーザー固有スキーマのリスト + フィルタ + 集計」用途を、汎用 DB として提供する。特化 UI を作らずに済ませることで「1 アプリで生活データ全網羅」を実現する（§1 V3）。

### Boundary

- やる:
  - Database / Property / Row / Cell の CRUD（Row の reorder、Property の型変更・順序変更）
  - 実装済み PropertyType 5 種: `text` / `number` / `select`（10 色オプション + 動的追加）/ `date` / `checkbox`
  - フィルタ（型別演算子、複数 AND）/ ソート（複数プロパティ、昇降順）/ 集計（型ごと: count / sum / avg / min / max / countChecked 等）
  - Inline セル編集 + Undo 対応
  - テーブルビュー（DnD で Row 並び替え）
  - ソフトデリート + 完全削除
- やらない:
  - 特定用途専用 UI（家計簿 / レシピ専用画面、§1 Non-Goals）
  - 未実装 PropertyType: `relation` / `formula` / `rollup` / `url` / `email` / `attachment`（Future Enhancements）
  - テーブル以外のビュー（Board / Gallery / Calendar、短中期で追加検討）
  - 現時点での MCP 操作（Phase 1 で追加予定）

### Acceptance Criteria

- [ ] AC1: 新規 Database を作成し、任意の順で 5 種の PropertyType（text / number / select / date / checkbox）を追加でき、`config_json` に色・オプション等が保存される
- [ ] AC2: 各 PropertyType に対応した Inline エディタが表示され、セルの値が `database_cells` の `value` に永続化される（UNIQUE(row_id, property_id) 制約が機能）
- [ ] AC3: 複数プロパティに対してフィルタ（型別演算子）を AND 条件で適用でき、マッチする Row のみが表示される
- [ ] AC4: Select プロパティのオプションはインラインで新規追加でき、10 色プリセットから色を選択するとバッジに反映される
- [ ] AC5: 各プロパティフッターから集計タイプ（number: sum/avg/min/max/count、checkbox: countChecked/countUnchecked 等）を選ぶと即時計算結果が表示される
- [ ] AC6: Row を DnD すると `order_index` が更新され、再起動後も順序が維持される
- [ ] AC7: Database を削除するとソフトデリートされ、ゴミ箱から復元 / 完全削除できる
- [ ] AC8: Property の型を後から変更しても既存セルが失われず、新型にキャスト可能なものは表示される（不可なものは空で表示）

### Dependencies

- DB Tables: `databases` / `database_properties` / `database_rows` / `database_cells`
- IPC Commands: `db_database_fetch_all|fetch_full|create|update|soft_delete|permanent_delete` / `db_database_{add,update,remove}_property` / `db_database_{add,reorder,remove}_row` / `db_database_upsert_cell`
- 他機能: WikiTags（将来 relation と二重管理回避判断必要）/ Templates（将来の Database テンプレート）

### Known Issues / Tech Debt

- 未実装 PropertyType: relation / formula / rollup / url / email / attachment
- MCP 未対応（CLAUDE.md §4「汎用 DB は MCP 未対応」参照、Phase 1 で対応予定）
- ビュー切替（Board / Gallery / Calendar）未実装
- 大規模データ（数千行）でのソート / フィルタパフォーマンス未計測

### Future Enhancements

- 短期: relation / formula PropertyType 追加 + MCP 4 ツール（list_databases / query_database / add_database_row / update_database_cell）対応
- 中期: rollup PropertyType + ビュー切替 + Database テンプレート（家計簿 / 読書記録 / 習慣トラッカーの雛形）

### Related Plans

- IN_PROGRESS: なし

---

## Feature: MCP Server

**Tier**: 1
**Status**: ◎完成（全ツール Supabase 稼働 — #360 で legacy SQLite 参照を解消）
**Owner Provider/Module**: `mcp-server/` (独立 Node.js プロセス、`@modelcontextprotocol/sdk` + `@supabase/supabase-js`)
**MCP Coverage**: 全ツール（一覧はコード `mcp-server/src/tools.ts` が正）
**Supports Value Prop**: V1

### Purpose

Claude Code に対し life-editor データを CRUD させるための MCP インターフェース（入口は stdio と Remote MCP の 2 本 — 下記 Boundary / CLAUDE.md §5。拡張アプリ用の窓口は 2026-11-16 #2720 で削除）。Claude Code Max サブスクのラッピングにより追加コスト $0 で「自然言語で全生活データを操作できる」を成立させる（§1 V1）。アプリの中から Claude を呼ぶ経路は、付与クレジットの範囲の Claude API を使い、MCP の道具の処理を再利用する（2026-12-02 = [付与クレジットの範囲で Claude API を使う決定](../../decisions/2026-12-02-use-granted-api-credits-in-app.md)。実装は #2955 から）。起動導線だったアプリ内ターミナルは 2026-07-05 に退役した（→ §Terminal）。常設の起動導線は Desktop の殻にある（→ 下記 Boundary）。MCP Server 自体は存続。

### Boundary

- やる:
  - Todos / Daily / Notes / Note context / Schedule / Wiki Tags / Item links / Content / Search / Trash の各ドメインツール（内訳・総数はコード `mcp-server/src/tools.ts` が正）
  - 稼働時間（`timer_sessions`）を読む道具 `list_work_sessions` は #2717 で外した。表は残っている
  - 拡張アプリの記録の道具（`create_record` / `list_records` / `delete_record` / `list_extension_apps`）と、`get_today_context` / `get_week_context` が返していた記録の要約は、2026-11-16 #2720 で外した。表 `app_records` / `extension_apps` / `record_views` は DB に残っている（db-conventions §17）
  - Supabase Postgres へ owner 資格（env のメール + パスワード）でサインインし、統合スキーマ（`items_meta` + `<role>_payload`）に RLS 越しでアクセス（web クライアントと同じ権限モデル）
  - stdio JSON-RPC 通信（Claude Code の `claude` コマンドが自動接続）。同じハンドラを Remote MCP（Cloudflare Workers 上の Streamable HTTP・スマホの Claude アプリのカスタムコネクタ用・D-20260909-mcp-mobile-1）でも出す。ツール集合の正本は `mcp-server/src/remoteTools.ts`、`tools.ts` はそれに verification harness（`node:fs` の台帳）を足したもの
  - 引数スキーマの型安全性（各 handler で zod / JSON Schema 検証）
  - **Claude Code の常設の起動導線（Desktop の殻）**: サイドバー下部の常設行と、Settings の AI 連携カードの 2 つ。どちらからでも、Settings のパス欄で指定したフォルダを起動ディレクトリにして、素の `claude` を立てる（プロンプトは渡さない）。`claude` が起動すると MCP Server に自動で接続する。根拠 = [起動導線の置き場・起動形態・起動フォルダの決定](../../decisions/D-20260831-settings-1.md)
- やらない:
  - 認知系 / 分析系ツール（`reflect_on_day` / `analyze_patterns` 等）— 別 Server `mcp-server-cognitive/` として ADR-0005 Phase 1 で分離実装
  - Database (Notion 風 DB) 系ツール — 現状未対応、Phase 1 で追加予定
  - 破壊的操作のうち Notes / Daily(Memo) の削除（UI 限定、§Notes / §Daily (Memo) Boundary 参照）
  - **ファイル操作**（`list_files` / `read_file` / `write_file` / `create_directory` / `rename_file` / `delete_file` / `search_files` は 2026-07-26 #362 で退役）: File Explorer の UI 退役と運命共同体という整理。Claude Code 自身がファイル操作手段を持つため MCP 側に二重に持たない
  - 外部 HTTP（Supabase 以外への外向きの通信は持たない）。ツール呼び出しの受け口は、stdio（Desktop 専用）と Remote MCP（Cloudflare Workers・共有シークレットの URL 認証）の 2 本で、verification harness は `node:fs` が要るので stdio だけに出す
  - 拡張アプリ（別リポジトリ）の受け口: ~~専用の Worker を 3 本目の入口として別に立てる（D-20261007-main-3 = A）~~ → **退役（2026-11-16 #2720）**。拡張アプリを使わないと決めたため（2026-11-12 こうだいさんの決定・A 案）、窓口の Worker（`gatewayWorker.ts` など）・重複防止のキー・外部の参照 id の道具をまとめて消した。経緯は計画書 [`2026-10-07-extension-app-gateway.md`](../../archive/2026-10-07-extension-app-gateway.md)（archive 済み）。Cloudflare に立てた窓口の Worker の停止は、こうだいさんの作業
  - Event 本文への構造化コンテンツ書き込み（`generate_content` / `format_content` の `schedule` ターゲットは #360 で退役 — 統合スキーマの `events_payload` に content 列が無いため。Event のテキストは `update_schedule_item` の `memo`）
  - `generate_content` / `format_content` の 2 本: **退役（2026-12-13 #3044）**。表・注記・折りたたみは、本文を Markdown で受け取るツール（`create_note`・`update_note`・`create_todo`・`update_todo`・`upsert_daily`）で書く。書式を保った編集は `get_note` / `get_todo` の `contentText`（Markdown）を直して書き戻す（#3043）
  - タグ付与元の区別（legacy の `source` 列は統合スキーマに無く、#360 で出力から削除）

### Acceptance Criteria

- [ ] AC1: Life Editor 起動中に `claude` コマンドを実行すると、MCP Server `life-editor` が自動接続され、`/mcp` コマンドで全ツールが列挙される（起動導線だったアプリ内ターミナルは 2026-07-05 退役 → §Terminal。常設の起動導線は Desktop の殻にある → Boundary）
- [ ] AC2: Claude に「今日の Todo 一覧を見せて」と指示すると MCP `list_todos` が呼ばれ、UI で表示されている内容と同じ Todo が返る
- [ ] AC3: Claude が `create_todo` でタスクを作成すると、Life Editor UI の TodoTree に新規タスクが表示される（リロード後に即時反映）
- [ ] AC4: `search_all` で複数ドメイン（todos / notes / memos / schedule）を横断検索でき、マッチ結果が正しいドメイン情報付きで返る
- [ ] AC5: `tag_entity` で WikiTag を任意エンティティに付与し、`search_by_tag` / `get_entity_tags` で取得できる（UI 側のタグ一覧と一致）
- ~~AC6: ファイル系ツールが life-editor 管理下のディレクトリで動作し、不正パスは拒否される~~ → **撤回（2026-07-26 #362 でファイル系ツールを退役）**
- [ ] AC7: MCP Server が異常終了しても Life Editor 本体は影響を受けず、再起動で再接続できる
- [ ] AC8: どのツールも、失敗時に JSON-RPC error を返し、Claude 側でエラー内容が分かる形で表示される
- [ ] AC9: 全ツールが現行スキーマ（`items_meta` + `<role>_payload`）に対して動作する（#360 — DROP 済み legacy テーブルへのクエリが残っていない）

### Dependencies

- DB: Supabase Postgres（統合スキーマ `items_meta` + `<role>_payload`。web クライアントと同一プロジェクト / 同一 RLS）
- 資格情報: `LIFE_EDITOR_SUPABASE_URL` / `_ANON_KEY`（`VITE_*` でも可）/ `_EMAIL` / `_PASSWORD` を env 供給（平文コミット禁止 — CLAUDE.md §9 鉄則）
- 通信: stdio JSON-RPC（Claude Code から呼び出し）/ Remote MCP（Streamable HTTP・スマホの Claude アプリから呼び出し）
- 他機能: Terminal（起動経路 — 2026-07-05 退役 → §Terminal。MCP Server 自体は存続・常設の起動導線は Desktop の殻にある → Boundary）/ 全 Tier 1 / Tier 2 機能（対象データ）
- ライブラリ: `@modelcontextprotocol/sdk` / `@supabase/supabase-js`

### Known Issues / Tech Debt

- Database (Notion 風 DB) 系ツール未対応 → Phase 1 で対応予定（ADR-0005 関連）
- Cognitive ツール（analyze / reflect / suggest）は別 Server `mcp-server-cognitive/` で実装予定（ADR-0005）
- notes / dailies の本文検索は in-app 照合（`content_json` が jsonb で PostgREST の `ilike` が使えない）。件数が増えたら全文検索インデックスの検討が要る

### Future Enhancements

- 短期: `list_databases` / `query_database` / `add_database_row` / `update_database_cell` 追加
- 中期: `mcp-server-cognitive/` 新設（ADR-0005 Phase 1）— `save_memory` / `recall_memory` / `retire_memory` の 3 ツールから着手

### Related Plans

- IN_PROGRESS: なし
- 関連 ADR: `.claude/docs/adr/ADR-0005-claude-cognitive-architecture.md`

---

## Feature: Cloud Sync

**Tier**: 1
**Status**: ○基本完成 (Tauri 時代の実装、Cloudflare Workers + D1 ベース) — **移行 SSOT Phase 5 で `cloud/` 一式削除予定。Supabase Realtime + RLS で再実装（Phase 2 で基盤は完了済、対応テーブル拡張は Phase 5 で全面再設計）**
**Owner Provider/Module**: `SyncProvider` / `frontend/src/context/SyncContext.tsx` / `src-tauri/src/commands/sync_commands.rs` / `src-tauri/src/sync/{sync_engine,http_client,types}.rs` / Cloudflare Workers + D1（外部）
**MCP Coverage**: —
**Supports Value Prop**: V2
**Stack** (2026-05-24 並立期): Cloudflare Workers + D1 (`cloud/`) → Supabase Realtime + RLS (`shared/` + `supabase/`, 移行 SSOT Phase 2 完了 — `cloud/` は Phase 5 で削除予定)

### 差分の読み出し（#2333 — Supabase 側の現行）

Daily・Notes・Todo の再読み込みは、前回から変わった行だけを取ります（`shared/src/services/itemChanges.ts`）。基準はサーバーの時計で書く `items_meta.changed_at` と、物理削除の記録 `items_meta_tombstones` です。60 秒さかのぼって読み、新しい行の読み直しが落ち着いたあとは、変更がなければ payload へのリクエストは 0 本です。前回の全件の取得から 7 日たったときと、起動 20 回に 1 回は全件を取ります。migration が未適用の環境でも全件の取得に戻ります。予定・タグ・タイマーは対象外です。規約は `db-conventions.md` §10.9 にあります。

### Purpose

Desktop（primary creation device）↔ iOS（consumption + quick capture）間で同じ SQLite 状態を保つための双方向同期層。オフライン完全動作を維持しつつ、ネット復帰時に差分を Cloudflare Workers + D1 経由でマージする。バックアップは副次効果であり主眼ではない。

### Boundary

- やる:
  - **Push / Pull サイクル**: `sync_trigger` で `since=last_synced_at` 以降のローカル変更をサーバに push → リモート変更を pull
  - **Device ID 管理**: 初回接続時に UUID 生成して `app_settings.sync_device_id` に保存
  - **認証**: `sync_configure(url, token)` で Workers 側の auth 検証、成功時のみ有効化
  - **対応テーブル**: `tasks` / `memos` / `notes` / `schedule_items` / `routines` / `wiki_tags` / `time_memos` / `calendars` / `templates` / `routine_groups`（versioned）+ `wiki_tag_assignments` / `wiki_tag_connections` / `note_connections`（updated_at）
  - **競合解決**: `version` カラム + `updated_at` による last-write-wins
  - **Full Download**: 新デバイスセットアップ時の全件取得 `sync_full_download`
  - **状態取得**: `sync_get_status` で `last_synced_at` / `pending_changes` 表示
- やらない:
  - Web UI / 認証 UI（§2 Platform の Cloud Sync 方針、OAuth はネイティブクライアント側で完結）
  - 未対応テーブルの同期（sound*\* / pomodoro_presets / timer_sessions / databases / database*\_ / task*tags / paper_boards / ai_settings / app_settings / playlists / routine_tag*\_ / calendar*tag*\*）— 順次追加
  - 3 way merge / フィールド単位 merge（last-write-wins のみ）
  - claude\_\* テーブルの同期（ADR-0005 Phase 3 で対応）

### Acceptance Criteria

- [ ] AC1: `sync_configure(url, token)` が成功すると `sync_enabled=true` / `sync_url` / `sync_token` / `sync_device_id` が `app_settings` に保存され、次回以降の `sync_trigger` が利用可能
- [ ] AC2: Desktop で Todo を作成 → `sync_trigger` → iOS で `sync_trigger` すると iOS 側の UI に同じ Todo が表示される（逆も成立）
- [ ] AC3: 同一レコードを 2 デバイスで同時編集した場合、`version` + `updated_at` による last-write-wins で新しい方が保持される
- [ ] AC4: 新規デバイスで `sync_full_download` を呼ぶと、対応 13 テーブルの全レコードがダウンロードされ、以降は差分同期に切り替わる
- [ ] AC5: 未対応テーブル（例: `databases`）の変更は同期対象外で、ローカルのみに残る（将来対応時に import 必要）
- [ ] AC6: `sync_disconnect` で sync 設定をクリアすると以降 `sync_trigger` は `NotConfigured` エラーを返す
- [ ] AC7: ネットワーク切断中に変更を加えても Life Editor は完全動作し、復帰後に `sync_trigger` で差分がサーバに push される
- [ ] AC8: UI 上で `sync_get_status` の `last_synced_at` と `pending_changes` 件数が表示され、同期中はプログレス表示される

### Dependencies

- 対応 DB Tables: `tasks` / `memos` / `notes` / `schedule_items` / `routines` / `wiki_tags` / `time_memos` / `calendars` / `templates` / `routine_groups` / `wiki_tag_assignments` / `wiki_tag_connections` / `note_connections`
- IPC Commands: `sync_configure` / `sync_trigger` / `sync_get_status` / `sync_disconnect` / `sync_full_download`
- 外部: Cloudflare Workers + D1（HTTP / bearer token）
- 他機能: 全 Tier 1 / Tier 2 特化テーブルが Sync 対象に順次追加されていく

### Known Issues / Tech Debt

- 対応テーブル数が少ない: 約 30 テーブル（sound*\* / database*\* / pomodoro_presets 等）が未対応
- conflict resolution が last-write-wins のみ（フィールド単位の merge なし、Cell 単位編集で 1 秒違いの上書きが起きる可能性）
- mobile-phase2-realtime-sync.md / mobile-phase3-offline-standalone.md と統合検討（Phase C で Merge 判定予定）
- リアルタイム push（SSE / WebSocket）未対応 → 現状は手動 / 定期トリガー

### Future Enhancements

- 短期: 未対応テーブルのバッチ追加（`database_*` / `sound_*` / `pomodoro_presets` 等）、リアルタイム push（SSE / WebSocket）
- 中期: `claude_*` テーブル対応（ADR-0005 Phase 3）、CloudCLI セルフホスト化、フィールド単位 merge

### Related Plans

- MERGED（2026-04-18 Phase C で archive）: `2026-03-16-mobile-phase2-realtime-sync` / `2026-03-16-mobile-phase3-offline-standalone` — リアルタイム push / オフラインキュー / conflict resolution の概念は本機能の Future Enhancements に吸収済。ファイル実体は 2026-05-16 の archive 統合（3b4715cc）で削除済みで、要約は [`archive/SUMMARY.md`](../../archive/SUMMARY.md) の同名セクションが持つ

---

## Feature: Terminal + Claude Code 起動

**Tier**: 1
**Status**: ✗RETIRED (2026-07-05) — 機能ごと廃止をユーザー決定（Terminal を機能ごと退役する決定 = [`decisions/D-20260705-main-1.md`](../../decisions/D-20260705-main-1.md)）。以下の本文は履歴として保持。⚠️ 退役するのは Terminal（Claude Code の起動導線）のみで、**MCP Server（別 Feature・存続）ではない**。`SectionId` の `terminal` と i18n 残骸は現行本流（shared / web）から除去済み（#146・app-integration 計画 Step 1）。`TerminalPanel` / `portable-pty` 系コマンドは FROZEN `frontend/` / 旧 Tauri 側の遺物で、Phase 5 の frontend 破棄で消滅予定（→ CLAUDE.md §3.2 / §8）
**Owner Provider/Module**: `TerminalPanel` / `frontend/src/components/Terminal/` / `src-tauri/src/commands/terminal_commands.rs` (portable-pty)
**MCP Coverage**: — （ターミナル経由で Claude Code が MCP Server を呼び出す）
**Supports Value Prop**: V1

### Purpose

Life Editor 内に VSCode 相当の PTY ターミナルを下部パネルとして常駐させ、`claude` コマンドで Claude Code を起動 → MCP Server が自動接続される導線を作る。「AI と会話しながら生活を設計する」というテーマ（§1 V1）の物理的な入口であり、Desktop 専用機能。

### Boundary

- やる:
  - 複数 PTY セッション管理（`terminal_create` / `terminal_write` / `terminal_resize` / `terminal_destroy`）
  - xterm.js レンダリング + Catppuccin Mocha テーマ
  - Ctrl+` による開閉、ドラッグでの高さ調整
  - 全 6 SectionId で共通表示される下部パネル
  - Tauri Events `terminal_data` による stdout/stderr ストリーミング
  - Claude Code 起動状態の検出（`terminal_claude_state`）
- やらない:
  - GUI 経由のチャット UI（ADR-0005 Phase 3 で別途実装、PTY 出力パース経由）
  - Mobile (iOS) での Terminal 利用（PTY 実装制約、§2 Platform で恒久除外）
  - 独自のリッチ出力レンダリング（xterm.js 標準の範囲で完結）
  - シェル履歴の DB 永続化（シェル側の ~/.zsh_history に委譲）

### Acceptance Criteria

- [ ] AC1: Ctrl+` で下部パネルが開閉し、開いた状態でどの SectionId（schedule / materials / connect / work / analytics / settings）に切り替えても表示が維持される
- [ ] AC2: パネル境界をドラッグすると高さが変更され、設定が次回起動時に復元される
- [ ] AC3: `terminal_create` で新規セッションが作成され、xterm.js に接続されて zsh プロンプトが表示される
- [ ] AC4: ターミナル内で `claude` コマンドを実行すると Claude Code が起動し、MCP Server `life-editor` が自動認識される（`/mcp` で 32 ツール確認）
- [ ] AC5: 複数セッション（タブ）を作成でき、それぞれ独立して入出力が処理される
- [ ] AC6: `terminal_claude_state` が Claude Code 実行中か否かを返し、UI（タブアイコン等）に状態が反映される
- [ ] AC7: セッション終了（`terminal_destroy`）で PTY プロセスが確実に kill され、残留プロセスが発生しない
- [ ] AC8: Mobile ビルドでは `terminal_create` 系が `Err("Terminal is not available on mobile")` を返し、UI 上で Terminal パネルが表示されない

### Dependencies

- IPC Commands: `terminal_create` / `terminal_write` / `terminal_resize` / `terminal_destroy` / `terminal_claude_state`（Mobile では常時エラー返却）
- ライブラリ: `portable-pty` (Rust) / `xterm.js` (Frontend)
- 通信: Tauri Events (`terminal_data`)
- 他機能: MCP Server（`claude` コマンド経由の自動接続先）

### Known Issues / Tech Debt

- Mobile (iOS) では Terminal 不可（PTY 実装制約） → Platform Strategy で恒久的に省略
- Windows での zsh 存在前提になっていないか要検証（pwsh / cmd fallback 未確認）
- 023-cmux-terminal-features で提案された分割ペイン / タブ機能が未実装（Phase C で Merge 判定）

### Future Enhancements

- 短期: タブ UI の充実（名前変更 / 並び替え）、コピー選択時の自動スタイル
- 中期: Claude Code PTY 出力パース → チャットバブル UI（ADR-0005 Phase 3）、分割ペイン（023-cmux-terminal-features Merge 後）

### Related Plans

- MERGED（2026-04-18 Phase C）: `023-cmux-terminal-features`（ファイル実体は 2026-05-16 の archive 統合 = 3b4715cc で削除済み・要約は [`archive/SUMMARY.md`](../../archive/SUMMARY.md)）— 分割ペイン / タブ UI のアイデアは本機能の Future Enhancements に吸収、Socket API / マルチエージェント / ブラウザペインは Tier 1 Terminal の Boundary と矛盾するため不採用
