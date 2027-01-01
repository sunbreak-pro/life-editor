# Tier 2 — Supporting Features

> 補助機能 / Tier 1 の補完。Phase B-2 で各機能の要件を記入する。
> テンプレ・記入手順は [README.md](./README.md) 参照。Tier 2 は AC を 3-5 件に簡略化可。

**Tier 2 機能一覧**: 本文の Feature 見出しが正（うち File Explorer は退役 = 移行 SSOT Phase 5-A 決定、Audio Mixer / Playlist / Pomodoro Timer は 2026-11 #2717 で退役、Apps は 2026-11-16 #2720 で退役。本文は履歴として保持）

> ⚠️ **退役スタック注記 (2026-07-04 doc-sync)**: 本ファイルの一部 Owner 記述は退役スタック（旧 Tauri `src-tauri/` / `portable-pty` / Cloudflare D1）を指す。`cloud/` は #110 で退役済・`frontend/` + `src-tauri/` は 2026-07-11 削除済み（#197・復元 = git tag `pre-tauri-removal`）・現行本流は `shared/` + `web/`。Owner 行の全面改訂は Phase 5。

> **Stack 一括注記 (cleanup-and-consolidation Phase 3-2, 2026-05-24)**: Tier 2 機能の大半は **Frontend 完結** であり、移行は「`frontend/src/components/<Feature>/` → `web/src/<feature>/` への UI コピー」が中心。Provider が DB に書き込む場合のみ DataService 層を差し替える（移行 SSOT Phase 2-5 の web/ 横展開で実施）。例外:
>
> - **Audio Mixer / File Explorer / Shortcuts**: Desktop 向けの機能です。スマホのブラウザでは画面幅（`useMediaQuery`）で隠します。iOS / Android の殻でこれらの Provider を省く分岐は、殻とともに #2760 で消しました（⚠️ **File Explorer は退役 = 移行 SSOT Phase 5-A 決定・以下の本文は履歴として保持**）。
> - **WikiTags**: Data Unification 計画 (`2026-05-21-data-unification-items-meta.md`) で `items_meta` 統合の対象。S5 WikiTags 旧計画は DU に吸収済。
> - **Templates / UndoRedo / Trash**: Tier 1 機能（Todos / Notes / Schedule）の移行と同タイミングで shared/ + web/ に並行移植。
>
> Phase 5 完了時に本注記は廃止し、各 Feature に新スタック向けの単一 Stack 行を残す。

---

## Feature: Audio Mixer

**Tier**: 2
**Status**: ✗RETIRED（2026-11 #2717 で Work 画面とともに削除。[Work 画面と音まわりを消す決定](../../decisions/2026-11-16-remove-audio-with-work-screen.md)。DB の表は残す。以下の本文は履歴として保持 → CLAUDE.md §8）
**Owner Provider/Module**: `AudioProvider` / `frontend/src/components/Work/Music/` / `src-tauri/src/commands/{sound,custom_sound}_commands.rs`
**MCP Coverage**: —
**Supports Value Prop**: 補助（V1/V2/V3 直接支えず）
**Platform**: Desktop only（当時は iOS / Android の殻で AudioProvider を省いていた。殻は #2760 で消した）

### Purpose

集中作業中の環境音ミキサー。6 種プリセット（Rain / Thunder / Wind / Ocean / Birds / Fire）+ カスタムサウンドを個別にミックスし、Pomodoro Timer / Playlist と連動して「没入型ワークフロー」を形成する。Tier 1 機能には寄与しないが、V2 Target User の特性（「環境音 + ポモドーロタイマーの没入型」志向）を直接満たす補助機能。

### Boundary

- やる:
  - 6 種環境音の on/off + 個別ボリューム（0-100）
  - カスタムサウンドアップロード（MP3 / WAV / OGG、20MB 制限、magic bytes 検証）
  - サウンドへのタグ付与（色付きドット、最大 4 個表示）
  - プレビュー再生（個別サウンドの試聴）
  - プリセット保存（複数音の組合せ + ボリューム）
  - Work 画面での「favorites」選択（workscreen_selections）
  - カスタム表示名（`update_sound_display_meta`）
- やらない:
  - 楽曲ストリーミング（Spotify / Apple Music 連携なし）
  - 外部サウンドライブラリ連携
  - Mobile での Audio Mixer（当時は殻で AudioProvider を省いていた。殻は #2760 で消した）

### Acceptance Criteria

- [ ] AC1: 6 種環境音の on/off + ボリュームを個別に変更でき、設定は `sound_settings` に即時保存されて再起動後も復元される
- [ ] AC2: MP3 / WAV / OGG ファイル（20MB 以下）をカスタムサウンドとしてアップロードでき、magic bytes 検証により不正ファイルは拒否される
- [ ] AC3: 複数音 + ボリューム組合せをプリセットとして保存 / 削除でき、ワンタップで呼び戻せる
- [ ] AC4: 各サウンドにタグを付与すると、サウンド行に色付きドット（最大 4 個）が表示され、タグでフィルタ可能
- [ ] AC5: ユーザー操作（ボタンクリック）以降に `AudioContext` が resume され、初回ロード直後の無音状態が解消される

### Dependencies

- DB Tables: `sound_settings` / `sound_presets` / `sound_tag_definitions` / `sound_tag_assignments` / `sound_workscreen_selections`
- IPC Commands: `db_sound_{fetch_settings,update_setting}` / `db_sound_{fetch,create,delete}_preset` / `db_sound_{fetch_all,create,delete}_sound_tag` / `db_sound_set_tags_for_sound` / `db_sound_update_sound_display_meta` / `db_sound_set_workscreen_selections` / `db_custom_sound_*`
- 他機能: Pomodoro Timer（連動再生）/ Playlist（カスタムサウンドを含むトラック再生）
- ファイル: `public/sounds/`（gitignore 対象）+ カスタムサウンドは data_dir に blob 保存

### Known Issues / Tech Debt

- `AudioContext` state suspended → ユーザー操作後 `resume()` 必要（CLAUDE.md §3 gotcha）
- カスタムサウンドは attachments と同じくファイルベース（DB テーブルなし）

---

## Feature: Playlist

**Tier**: 2
**Status**: ✗RETIRED（2026-11 #2717 で Work 画面とともに削除。[Work 画面と音まわりを消す決定](../../decisions/2026-11-16-remove-audio-with-work-screen.md)。DB の表は残す。以下の本文は履歴として保持 → CLAUDE.md §8）
**Owner Provider/Module**: `frontend/src/components/Work/Music/Playlist/` / `src-tauri/src/commands/playlist_commands.rs`
**MCP Coverage**: —
**Platform**: Desktop only（AudioProvider 依存）

### Purpose

Audio Mixer のサウンド（プリセット / カスタム）を任意の順序でリスト化し、Pomodoro Timer と連動してシーケンシャル / シャッフル / リピート再生する。作業開始時に手動でサウンドを組み合わせる手間を削減し、タスクごとに異なる音環境を使い分けられるようにする。

### Boundary

- やる:
  - 複数プレイリスト管理（作成 / 名前変更 / 削除）
  - アイテム追加 / DnD 並び替え（dnd-kit、activationConstraint: 5px）
  - トラックごとのタグ付与
  - タイマー連動再生（`timer.isRunning && timerPlaylistId` で自動開始）
  - 再生モード: シーケンシャル / シャッフル / リピート
  - シークバー / ボリューム調整
  - インラインでのトラック名編集（Enter 確定 / Escape キャンセル）
- やらない:
  - 外部ストリーミングサービスからのトラック追加（Audio Mixer と同じく楽曲未対応）
  - Mobile での Playlist 利用

### Acceptance Criteria

- [ ] AC1: 複数プレイリストを作成し、Audio Mixer 側に登録済みのサウンド（プリセット + カスタム）をアイテムとして追加 / 削除できる
- [ ] AC2: DnD でアイテム順序を変更すると `db_playlists_reorder_items` が呼ばれ、再起動後も順序が維持される
- [ ] AC3: Pomodoro Timer を開始し、そのタイマーに紐付けたプレイリストがあれば自動的に先頭トラックから再生される（シャッフル ON のときはランダム）
- [ ] AC4: リピート ON のときはリスト末尾で先頭に戻り、OFF のときは停止する
- [ ] AC5: タイマーを Pause / Resume するとプレイリストも追従して停止 / 再開する

### Dependencies

- DB Tables: `playlists` / `playlist_items`
- IPC Commands: `db_playlists_fetch_all|create|update|delete` / `db_playlists_fetch_items|add_item|remove_item|reorder_items`
- 他機能: Audio Mixer（サウンド供給）/ Pomodoro Timer（連動開始 / 停止）

---

## Feature: Pomodoro Timer

**Tier**: 2
**Status**: ✗RETIRED（2026-11 #2717 で Work 画面とともに削除。[Work 画面と音まわりを消す決定](../../decisions/2026-11-16-remove-audio-with-work-screen.md)。DB の表は残す。以下の本文は履歴として保持 → CLAUDE.md §8）
**Owner Provider/Module**: `TimerProvider` / `frontend/src/components/Work/Timer/` / `src-tauri/src/commands/timer_commands.rs`
**MCP Coverage**: —

### Purpose

集中作業サイクルを WORK / BREAK / LONG_BREAK の 3 モードで管理し、プリセット + 自動休憩 + 完了モーダル + セッション DB 記録を提供する。Todo と紐付けると `timer_sessions` に task_id が記録され、Analytics / サイドバー / TodoTree 各所に残り時間が同期表示される。

### Boundary

- やる:
  - 3 モード（`WORK` / `BREAK` / `LONG_BREAK`）の切替、`sessionsBeforeLongBreak` で長休憩タイミング決定
  - 複数プリセット（WORK 分 / BREAK 分 / LONG_BREAK 分 / sessionsBeforeLongBreak を保存）
  - ドットインジケーター（`currentSession = (completedSessions % sessionsBeforeLongBreak) + 1`）
  - 一時停止中のみ ±5 分調整ボタン
  - WORK 完了時: 完了音 + デスクトップ通知 + `SessionCompletionModal`
  - `autoStartBreaks: true` で休憩自動開始
  - タスク紐付け（`startForTask(id, title)`）で `timer_sessions.task_id` 記録
  - 予定の編集パネルで手入力した実績時間は、`event_id` 付きの閉じた WORK 行 1 本（`label` = `MANUAL_SESSION_LABEL`）で持つ。作業時間の合計には入れ、ポモドーロ数とセッション数には数えない（#2407）。入力欄は 2026-11 #2718 で Todo と予定の両方から消した。書き込み済みの行は残り、Analytics は `MANUAL_SESSION_LABEL` で見分け続ける
  - サイドバー / TodoTree 行 / Work 画面の残り時間が一致表示
  - Mobile（iOS）でもタイマー自体は動作（§2 Mobile 対応）
- やらない:
  - Mobile トレイアイコン（`updateTrayTimer` は Desktop 限定、Mobile では skip）
  - タイマー完了時の紙吹雪（タスク完了時のみ fire、§Todos AC2 参照）
  - 複数タイマー並列実行

### Acceptance Criteria

- [ ] AC1: プリセットを作成 / 選択すると WORK / BREAK / LONG_BREAK 分数と `sessionsBeforeLongBreak` が保存され、次回起動時も復元される
- [ ] AC2: WORK 完了時に完了音 + デスクトップ通知 + `SessionCompletionModal` が表示され、`autoStartBreaks: true` なら自動で BREAK が開始される
- [ ] AC3: `startForTask` で起動したタイマーの残り時間が Work 画面 / サイドバー / TodoTree 行の 3 箇所で同じ値として表示される
- [ ] AC4: 一時停止中のみ ±5 分ボタンが有効化され、タイマー稼働中は無効化される
- [ ] AC5: 完了したセッションは `timer_sessions` に `task_id` / `session_type` / 開始 / 終了時刻付きで記録され、Analytics で集計される
- [ ] AC6: `sessionsBeforeLongBreak=4` のとき、4 セッション目の WORK 完了後に `LONG_BREAK` が開始される

### Dependencies

- DB Tables: `timer_settings`（シングルトン）/ `timer_sessions` / `pomodoro_presets`
- IPC Commands: `db_timer_fetch_settings|update_settings` / `db_timer_{start,end,fetch}_session[s]` / `db_timer_{fetch,create,update,delete}_pomodoro_preset[s]`
- 他機能: Todos（task_id 紐付け）/ Audio Mixer（完了音）/ Playlist（timerPlaylistId 連動開始）/ Analytics（セッション集計）

### Known Issues / Tech Debt

- モバイルで `updateTrayTimer` を skip（`isTauriMobile()` ガード、2026-04-18 修正済み）
- 複数タイマー並列実行未対応（1 タスク = 1 タイマー前提）

---

## Feature: WikiTags

**Tier**: 2
**Status**: ◎完成
**Owner Provider/Module**: `WikiTagProvider` / `frontend/src/components/WikiTags/` / `src-tauri/src/commands/{wiki_tag,wiki_tag_group,wiki_tag_connection}_commands.rs`
**MCP Coverage**: あり（一覧はコード `mcp-server/src/tools.ts` が正）
**Platform**: Desktop + Mobile（WikiTag はスマホのブラウザでも有効）

### Purpose

Notes / Dailies / Schedule Items など RichTextEditor を持つエンティティを横断して単一のタグ体系で束ねる「wiki-style」タグシステム。インラインタグ（`#tag` 記法）による自動認識と、タグの有向接続 / グルーピングで知識の構造化を支援する。~~Todos は RichTextEditor を持たないため対象外（タグ付けは CalendarTags が担当）~~ → **2026-07-11 life-tags 統一（#225）**: WikiTag 基盤は全セクション共通の整理概念 **life-tags** の実体に昇格し Todos も対象（Kanban tag ビュー・folder→tag 変換・calendars の tag バインド）。CalendarTags は DU-F で撤去済み。方向の正本 = `archive/2026-07-11-life-tags-unification.md`（COMPLETED・#474 で archive 移動）。

### Boundary

- やる:
  - エンティティ横断のタグ付与（`entity_type` + `entity_id` ベース）
  - インラインタグ（content 内の `#tag` を `sync_inline_tags` で自動抽出・assign、`source='inline'` 記録）
  - タグの色管理（UI カラーピッカー）
  - タググループ（note 集合の統計・フィルタ用、`filter_tags` 指定可）
  - タグ接続（source → target の有向グラフ、semantics / hierarchy 表現）
  - ~~タグのマージ（`merge` コマンドで重複統合）~~ → **2026-09-23 #1886 で機能ごと削除**: Connect の「別のタグへ統合」（#1644）を撤去した。統合は「付け替え → 元タグをソフトデリート」で動いており専用の DDL は無かったため、スキーマは変えていない。一括の「移動」（`moveItemsToTag`）は残る
  - MCP 4 ツール（Claude から横断検索・タグ付与）
  - ~~**ノートの表へのタグ付与**（2026-10 #2094 = D-20260927-materials-1 = A）: 表の操作パネルの「タグを付ける」で表が role `table` のアイテムになり、ほかのアイテムと同じようにタグが付く。Connect のタグ別一覧に出て、押すと親のノートが開く。MCP の `tag_entity` / `search_by_tag` も `table` を扱う（`search_by_tag` は親のノートの id を添える）。Daily の本文の表は対象外（計画書 Q1）。規約 → db-conventions §16~~ → **2026-11-19 #2761 で機能ごと削除**: 使っていなかったため。表の作成と編集は残し、DB の表と role `table` も DDL を打たずに残す（db-conventions §16）
  - **管理 UI の所在は Connect セクション**（2026-09-16 #1643 = `D-20260912-main-1` Q1-A。専用モーダルは退役）
- やらない:
  - **タグ / リンクのグラフ可視化（力学グラフ）は 2026-08-29 退役**（#1152 — 旧 Connect セクション）。「約 3,700 行の描画層を維持するほどには、検索・タグ・バックリンクと役割が重複していた」が理由で、**データ側（`wiki_tag_connections` / inline リンク sync）は無傷**。関係をたどる導線は Notes の `LinkPanel`（双方向リンク一覧）・~~コマンドパレット検索~~（2026-11-16 #2719 で削除）・MCP `search_by_tag` / `search_all` が引き継ぐ。当初は再利用可能な部品（`shared/src/components/Backlinks/BacklinkView.tsx` + `shared/src/utils/itemLinks.ts`）を残したが、呼び出し元ゼロの実測により #1239 で削除（D-20260829-connect-1 = B）。リンク一覧は `web/src/wikitag/LinkPanel.tsx` が unified link cache から自前描画する。**2026-08-29 #1171 で「やる」側に移ったのはタグ軸の閲覧だけ** — Connect セクションは Tag hub（タグ一覧 → 種類別のアイテム一覧、`shared/src/components/TagHub/`）として再新設された。力学グラフはこの行のとおり退役のまま
  - 複数 entity_type を跨ぐリレーション型タグ（Database の relation プロパティで別対応）
  - 権限管理（個人利用前提、§1 Non-Goals）
  - ~~Todos へのタグ付与（Todo は RichTextEditor を持たないため UI 上で付与経路がなく、タグ管理は CalendarTags に集約。MCP `tag_entity` の entity_type='task' も将来要件として保留）~~ → **2026-07-11 #225 で解除**: life-tags 統一により Todos へのタグ付与は「やる」側（Kanban tag ビュー / assignments）

### Acceptance Criteria

- [ ] AC1: Note / Daily / Schedule Item のいずれのエンティティにも同じ WikiTag を付与でき、`search_by_tag` で 3 ドメイン横断結果が返る（Todos は対象外）
- [ ] AC2: Note や Memo の本文に `#tag` を書いて保存すると、`sync_inline_tags` により自動で assign が作られ `source='inline'` が記録される。タグを本文から消すと assign も自動削除される
- [ ] AC3: WikiTagManager UI でタグを作成 / 色変更 / 削除でき、削除時は関連 assignments / group members / connections がカスケードで整理される
- [ ] AC4: タグ A → タグ B の接続を作成し、`list_wiki_tags` に hierarchy 情報が含まれる（1 対多の有向グラフ）
- [ ] AC5: MCP `tag_entity(entity_type, entity_id, tag_name)` でタグ付与 → UI 側に即時反映される（再読込後）
- ~~AC6: ノートの表にタグを付けると Connect のそのタグの一覧に「表」として出て、押すと親のノートが開く。親のノートがゴミ箱にある表は Connect にも `search_by_tag` にも出ない（#2094）~~ → 2026-11-19 #2761 で機能ごと削除

### Dependencies

- DB Tables: `wiki_tags` / `wiki_tag_assignments` / `wiki_tag_connections` / `wiki_tag_groups` / `wiki_tag_group_members`
- IPC Commands: `db_wiki_tags_*`（fetch*all / search / create / update / delete / merge / fetch_for_entity / set_for_entity / sync_inline / restore_assignment 11 件）/ `db_wiki_tag_groups*_`6 件 /`db*wiki_tag_connections*_` 4 件
- 他機能: Notes / Dailies / Schedule / Database（entity_type を拡張すれば対応可。Todos は本仕様で対象外）

---

## Feature: File Explorer

**Tier**: 2
**Status**: ✗RETIRED（移行 SSOT Phase 5-A 決定・機能ごと退役。汎用 Database を凍結し File Explorer を退役する決定 = [`decisions/D-20260704-main-1.md`](../../decisions/D-20260704-main-1.md)。以下の本文は履歴として保持 → CLAUDE.md §8）
**Owner Provider/Module**: `FileExplorerProvider` / `frontend/src/components/Materials/Files/` / `src-tauri/src/commands/{files,attachment}_commands.rs`
**MCP Coverage**: —（旧 `list_files` / `read_file` / `write_file` / `create_directory` / `rename_file` / `delete_file` / `search_files` は 2026-07-26 #362 で退役。UI 退役後も残っていた分の後始末 → `tier-1-core.md` §MCP Server Boundary）
**Platform**: Desktop only（当時は iOS / Android の殻で FileExplorerProvider を省いていた。殻は #2760 で消した）

### Purpose

ユーザー指定の単一ルートフォルダ配下でファイル / ディレクトリを管理する Materials セクション。Life Editor 内で完結する作業素材（スクリプト / ドラフト / 参考資料）を SSOT と同じアプリ内に置くことで、Claude が MCP `read_file` / `write_file` で対話的に扱える状態を作る。

### Boundary

- やる:
  - ユーザー選択のルートフォルダ（`files_select_folder` / `app_settings` に保存）
  - 相対パスベースのファイル / ディレクトリ CRUD（パストラバーサル検証、MAX 50MB）
  - テキストファイルの Inline 編集（FileEditor + FileEditorToolbar）
  - ファイルプレビュー（FileExplorerView）
  - Attachments（FS ベース、data_dir に blob 保存、DB テーブルなし）
  - `open_in_system` で OS ファイラ / 既定アプリ起動
  - MCP 7 ツールによる Claude 経由の読み書き
- やらない:
  - Mobile での File Explorer 利用（当時は殻で FileExplorerProvider を省いていた。殻は #2760 で消した）
  - クラウドストレージ連携（Google Drive は MCP 経由で将来対応）
  - 50MB 超のファイル読み込み
  - バイナリエディタ

### Acceptance Criteria

- [ ] AC1: 初回起動時に `files_select_folder` でルートフォルダを選択すると `app_settings` に保存され、次回起動時に復元される
- [ ] AC2: ルート配下でファイル作成 / リネーム / 移動 / 削除 / ディレクトリ作成が UI と MCP の両方から実行でき、ルート外へのパストラバーサル（`../../...`）は拒否される
- [ ] AC3: テキストファイルを FileEditor で編集して保存すると、`write_text_file` により永続化され、MCP `read_file` で同じ内容が取得できる
- [ ] AC4: Attachment（`attachment_save`）でバイナリを保存するとメタ + blob が data_dir に書き込まれ、`attachment_load` で取り出せる
- [ ] AC5: Mobile ビルドでは FileExplorerProvider が hydrate されず、Materials セクションの Files サブビューが表示されない

### Dependencies

- ファイルシステム: ユーザー選択ルートフォルダ + `data_dir`（attachments）
- DB Tables: なし（`app_settings` にルートパスのみ保存、attachments は FS ベース）
- IPC Commands: `files_*` 13 件（`select_folder` / `get_root_path` / `list_directory` / `get_file_info` / `read_text_file` / `read_file` / `create_directory` / `create_file` / `write_text_file` / `rename` / `move` / `delete` / `open_in_system`）/ `attachment_*` 4 件（`save` / `load` / `delete` / `fetch_metas`）
- 他機能: Notes（リッチペースト時の画像添付）/ MCP Server（7 ツール経由 Claude アクセス）

---

## Feature: Templates

**Tier**: 2
**Status**: ◎完成
**Owner Provider/Module**: `TemplateProvider` / `frontend/src/components/Templates/` / `src-tauri/src/commands/template_commands.rs`
**MCP Coverage**: —

### Purpose

タスクツリー構造を丸ごと保存 / 展開して、定型プロジェクトや週次ルーチンの立ち上げコストをゼロにする。現状は `templates` テーブル単一で運用され、`content` カラムに JSON として構造を格納する。

### Boundary

- やる:
  - タスクツリー構造の JSON シリアライズ保存（`name` + `content`）
  - テンプレート一覧 / 作成 / 更新 / ソフトデリート / 完全削除
  - 展開時: 選択した配置先（フォルダ / ルート）に新規 ID で再生成
- やらない:
  - Database (Notion 風 DB) のテンプレート（Database 機能側の Future Enhancements で別対応）
  - Memo テンプレート（現状未対応、Future で検討）
  - テンプレートのバージョニング / 差分管理
  - テンプレート自体へのタグ / リンク付与（#1047 — テンプレートはスタンプであってグラフ上のアイテムではない。タグとリンクは、そこから作られたノート側に付ける）
  - 削除したテンプレートの TrashView 復元（#1047 — ソフトデリートはするが、Trash はテンプレート行も除外するので UI からは戻せない）

### Note テンプレート（2026-08-18 #1047 で追加・上の Todo ツリー版とは別系統）

Tauri 時代の Todo ツリー版（本節の本文）は `frontend/` + `src-tauri/` ごと削除済みで、再利用できる資産は残っていない。#1047 の Note テンプレートは新スタック上に別途組んだもので、**専用テーブルを持たず `notes_payload.note_type='template'` の notes 行**として表現する（migration `0024_notes_template_type.sql`）。

- 入口 = ノート詳細の 3 点メニュー「テンプレートを作成する」→ パネル（Mobile は全画面シート = 画面遷移）
- UI はノート詳細とほぼ同じ（タイトル部分がテンプレート名 + TipTap 本文）。タグ行・リンク行は無く、本文エディタにも `[[` の loader を渡さない（機能ごと不在）
- 「このテンプレートからノートを作成」で、名前と本文を引き継いだ**通常のノート**を作る。以降はタグもリンクも普通に付く
- テンプレート行は一覧 / 検索 / タブのバッジ件数 / ゴミ箱から除外され、`listNoteTemplatesUnified` だけが返す

### Acceptance Criteria

- [ ] AC1: 既存の TodoTree から選択したサブツリーを「Save as Template」でテンプレート保存すると、`templates` テーブルに `name` + JSON `content` として記録される
- [ ] AC2: テンプレート一覧から「Insert」すると、指定配置先にツリー構造が新規 ID で展開される（元のテンプレートは変更されない）
- [ ] AC3: テンプレートをソフトデリートすると一覧から消え、Trash から復元 / 完全削除できる
- [ ] AC4: テンプレート名を変更すると `db_templates_update` で保存され、再起動後も反映される

### Dependencies

- DB Tables: `templates`（アクティブ運用中）/ `task_templates`（レガシーテーブル、migrations.rs で作成されるが CRUD コマンドなし、data_io_commands.rs のリセット時のみ DELETE 対象）
- IPC Commands: `db_templates_fetch_all|fetch_by_id|create|update|soft_delete|permanent_delete`
- 他機能: Todos（主対象）/ Trash（復元）

### Known Issues / Tech Debt

- `task_templates` テーブルがレガシー残留（V2 マイグレーションで作成されたが現行 Templates 機能は `templates` のみ使用）。将来の DB クリーンアップで削除検討

---

## Feature: UndoRedo

**Tier**: 2
**Status**: ◎完成
**Owner Provider/Module**: `UndoRedoProvider` / `frontend/src/utils/undoRedo/` / `frontend/src/context/UndoRedoContext.tsx`
**MCP Coverage**: —

### Purpose

コマンドパターン + ドメイン別スタックで、破壊的操作の即時取り消しを全ドメイン（Todos / Notes / Memo / Schedule 等）で統一的に提供する。`Cmd+Z` / `Cmd+Shift+Z` とヘッダーボタンの 2 経路から同じ履歴を操作できる。

### Boundary

- やる:
  - ドメイン別スタック（Todos / Notes / Memo / Schedule / Database / etc. が独立して履歴保持）
  - Cmd+Z / Cmd+Shift+Z（macOS）/ Ctrl+Z / Ctrl+Shift+Z（Windows/Linux）対応
  - 各セクションヘッダーの Undo/Redo ボタン
  - 複合操作の 1 ステップ化（例: 削除カスケードを単一 Undo で巻き戻し）
- やらない:
  - アプリ再起動を跨いだ履歴永続化（セッション内メモリのみ）
  - MCP 経由の操作の Undo（Claude の操作は UI 側履歴に含まれない）
  - IME 入力中の Undo 乗っ取り（`isComposing` で抑止）

### Acceptance Criteria

- [ ] AC1: Todos / Notes / Memo / Schedule の任意 CRUD を実行後、Cmd+Z で 1 ステップずつ取り消せる。続けて Cmd+Shift+Z でやり直せる
- [ ] AC2: ドメインごとの履歴が独立しており、Todos で Undo しても Notes の編集履歴には影響しない
- [ ] AC3: セクションヘッダーの Undo/Redo ボタンが履歴状態に応じて有効 / 無効化され、キーボード経路と同じ操作を実行する
- [ ] AC4: IME 入力中（`nativeEvent.isComposing`）の Cmd+Z は Undo ではなく変換キャンセルとして扱われる
- [ ] AC5: アプリ再起動後は履歴スタックが空（前セッションの Undo は不可）

### Dependencies

- 他機能: Todos / Notes / Memo / Schedule（全 CRUD ドメイン）/ Database

---

## Feature: Theme

**Tier**: 2
**Status**: ◎完成
**Owner Provider/Module**: `ThemeProvider` / `frontend/src/context/ThemeContext.tsx`
**MCP Coverage**: —

### Purpose

ダーク / ライトモードとフォントサイズ（12-25px の 10 段階スライダー）を Settings から切替可能にする。Tailwind デザイントークン（`lumen-*`）経由で全 UI コンポーネントに一貫適用される。

### Boundary

- やる:
  - ダーク / ライト 2 モード切替（Settings > General）
  - フォントサイズ 10 段階（12px / 14px / … / 25px）
  - システムテーマ自動追従（OS ダークモード検出）
  - 設定の DB 永続化（`app_settings`）
- やらない:
  - 任意カスタムカラー / アクセント色（デザイントークンで固定）
  - Terminal のテーマ変更（Catppuccin Mocha 固定、§Terminal Boundary）

### Acceptance Criteria

- [ ] AC1: Settings でダーク / ライトを切り替えると全 UI が即時更新され、再起動後も選択が維持される
- [ ] AC2: フォントサイズスライダーで 10 段階選択でき、テキストのみが拡大 / 縮小され、レイアウト崩れが発生しない
- [ ] AC3: System モードを選ぶと OS ダークモード変更（macOS の Appearance 設定等）に自動追従する

### Dependencies

- DB Tables: `app_settings`
- ライブラリ: Tailwind CSS v4 デザイントークン（`lumen-*`）

---

## Feature: i18n

**Tier**: 2
**Status**: ◎完成
**Owner Provider/Module**: `react-i18next` / `frontend/src/i18n/locales/{en,ja}.json`
**MCP Coverage**: —

### Purpose

Life Editor の全 UI を en / ja で切替可能にする。Settings からいつでも言語変更でき、TipTap / Schedule / Toast 等のコンポーネントも全て翻訳に追従する。

### Boundary

- やる:
  - en / ja 2 言語対応
  - 全 UI テキストの `useTranslation()` 化（プレースホルダ `{{var}}` 含む）
  - Settings からの即時切替 + `app_settings` への永続化
  - 共有コンポーネントは props で i18n テキストを受け取り、自身では `useTranslation` を呼ばない（CLAUDE.md §6 Coding Standards / rules/frontend.md）
- やらない:
  - 他言語追加（必要時に検討）
  - LTR 以外のレイアウト（RTL 等、現状未対応）
  - 日付 / 数値フォーマットのロケール分離（将来 Intl API 導入検討）

### Acceptance Criteria

- [ ] AC1: Settings で en / ja を切り替えると全 UI（メニュー / ボタン / モーダル / Toast）が即時言語変更される
- [ ] AC2: 新規 UI テキストは `en.json` / `ja.json` 両方にキー追加必須（CLAUDE.md §6 Coding Standards 準拠）
- [ ] AC3: i18n キー未定義の場合は `keys.path.fallback` が画面に現れず、最低限英語フォールバックが表示される

### Dependencies

- DB Tables: `app_settings`（選択言語保存）
- 全 UI コンポーネント

---

## Feature: Shortcuts

**Tier**: 2
**Status**: ◎完成
**Owner Provider/Module**: `ShortcutConfigProvider` / `frontend/src/context/ShortcutConfigContext.tsx`
**MCP Coverage**: —
**Platform**: Desktop 向け（ShortcutConfigProvider はどの画面幅でも同じ鎖に入る。スマホのブラウザでは Settings のショートカットのカードを画面幅で隠す = `web/src/settings/SettingsScreen.tsx` の `isWide`。iOS / Android の殻で Provider を省いていた分岐は、殻とともに #2760 で消した — CLAUDE.md §2）

### Purpose

29 件のキーボードショートカット（6 カテゴリ: Navigation / Todos / Schedule / Timer / Editor / System）を集中管理し、Tips 画面で一覧 / Settings でカスタマイズ可能にする。ユーザー操作の大半をマウス無しで完結させる生産性の基盤。

### Boundary

- やる:
  - 6 カテゴリ × 計 29 ショートカットの定義 + Tips 画面での一覧表示
  - ユーザーカスタマイズ（キー割当変更、DB 永続化）
  - 重複検出（同一キーを複数アクションに割当できない）
  - ~~Cmd+K（コマンドパレット 16 コマンド）~~（2026-11-16 #2719 でパレットごと削除）/ Ctrl+` （Terminal）/ Cmd+Z（Undo）等の標準キー
- やらない:
  - Mobile でのショートカットの設定（Settings のカードを画面幅で隠す。OS キーボード非前提）
  - アプリ外からのグローバルショートカット登録（Tauri global-shortcut 未導入）

### Acceptance Criteria

- [ ] AC1: Tips 画面で 29 件 / 6 カテゴリのショートカット一覧が表示され、各カテゴリが折りたたみ可能
- [ ] AC2: Settings > Advanced でショートカットを別キーに再割当でき、重複は保存時に警告される
- [ ] AC3: ~~Cmd+K でコマンドパレット~~（#2719 で削除）、Ctrl+` で Terminal、Cmd+Z で Undo がアプリ全体で動作する
- [ ] AC4: 再割当は DB に永続化され、再起動後も反映される

### Dependencies

- DB Tables: `app_settings`（ショートカット設定保存）
- 他機能: Todos / Schedule / Timer / Settings / Terminal / UndoRedo（CommandPalette は #2719 で削除）

---

## Feature: Toast

**Tier**: 2
**Status**: ◎完成
**Owner Provider/Module**: `ToastProvider` / `frontend/src/context/ToastContext.tsx`
**MCP Coverage**: —

### Purpose

軽量な一時通知 UI。CRUD 成功 / エラー / 情報 / 警告を非破壊的に伝える（ユーザーの入力を邪魔しない）。永続的な通知は Settings の構造化ログに任せる。

### Boundary

- やる:
  - 4 種トースト（`success` / `error` / `info` / `warning`）
  - 自動消滅（デフォルト数秒）+ 明示クローズ
  - スタック表示（複数トースト同時表示）
  - ドメインエラーの共通表示パターン（現状は各 Provider が try/catch → showToast を個別実装）
- やらない:
  - 永続的な通知履歴（Settings の構造化ログで対応）
  - ユーザー応答を要求する確認ダイアログ（Modal で別対応）
  - プッシュ通知（OS 通知は Timer のみ）

### Acceptance Criteria

- [ ] AC1: `showToast(type, message)` を呼ぶと対応する色 + アイコンのトーストが画面右下等に表示され、数秒で自動消滅する
- [ ] AC2: 複数トーストが短時間に連続発火した場合にスタック表示され、古いものから順に消える
- [ ] AC3: 明示的な × ボタンで即時クローズできる
- [ ] AC4: Routine 削除カスケード等のドメイン操作成功時にも成功トーストが表示される

### Known Issues / Tech Debt

- ~~保留 S-5: `useServiceErrorHandler` 共通ヘルパ未実装~~ → **解消 (2026-04-18)**: `frontend/src/hooks/useServiceErrorHandler.ts` を新設し、`errors.*` i18n キー + rate-limit (5s) を統合。TimerContext / SyncContext / MobileCalendarView の silent failure を toast 化済み

### Related Plans

- COMPLETED: `2026-04-18-service-error-handler-hook`（S-5 実装完了）— ファイル実体は 2026-05-16 の archive 統合（3b4715cc）で削除済み・要約は [`archive/SUMMARY.md`](../../archive/SUMMARY.md)

---

## Feature: Trash (ソフトデリート復元)

**Tier**: 2
**Status**: ◎完成（**2026-08-30 #1293 で入口を Settings 配下へ移設** — nav の独立セクションを畳み `SectionId` からも除外した。ビュー実体は不変で、変わったのは入口だけ → CLAUDE.md §8）
**Owner Provider/Module**: `shared/src/components/TrashView.tsx` + `web/src/trash/TrashScreen.tsx`（入口 = `web/src/settings/SettingsScreen.tsx` のカテゴリ行）/ 全 Repository（`is_deleted` + `deleted_at` カラム）
**MCP Coverage**: —

### Purpose

全ドメインで共通のソフトデリート（`is_deleted=1` + `deleted_at`）モデルを、単一の TrashView UI で復元 / 完全削除できるようにする。誤削除からの復旧窓口。

### Boundary

- やる:
  - Todos / Notes / Memos / Routines / Databases / Templates / ScheduleItems の復元 / 完全削除
  - カスタムサウンドは FS ベースだが TrashView に相当する復元窓口を提供
  - ドメイン別タブ切替（削除済み Todos / Notes 等を別々に表示）
  - 一括完全削除
  - 添付の孤児回収（#1438）: どのノート / デイリーからも参照されなくなった `attachments` バケットのオブジェクトを、dry-run の一覧 → 確認ダイアログ → 削除の順で掃除する（入口は Settings の Trash 配下）
- やらない:
  - 削除からの自動パージ（30 日経過等の自動完全削除は未実装）
  - MCP 経由での完全削除（安全性配慮）
  - 削除前のバックアップ自動作成（Export/Import で補完）

### Acceptance Criteria

- [ ] AC1: Todos / Notes / Memos / Routines / Databases / Templates を削除した後、TrashView のそれぞれのタブに表示され、`deleted_at` 降順で並ぶ
- [ ] AC2: Trash 画面から「復元」を選ぶと該当レコードが元の位置 / 親に戻り、`is_deleted=0` + `deleted_at=NULL` に更新される
- [ ] AC3: 「完全削除」を選ぶと確認ダイアログ経由で `permanent_delete` が呼ばれ、関連レコード（子タスク / assignments 等）もカスケード削除される
- [ ] AC4: カスタムサウンドの削除 / 復元は FS ベースでも TrashView に統合され、他ドメインと同じ UI で扱える
- [ ] AC5: 添付の掃除は対象一覧（dry-run）を出してからでないと削除できず、ゴミ箱内のノートが参照する添付は対象に含まれない（#1438）

### Dependencies

- 全ソフトデリート対象テーブル（対象リストの正は CLAUDE.md §4 Data Model・本表は参考）: Todos / Notes / Memos / Routines / Databases / Templates / ScheduleItems + CustomSounds（FS）
- IPC Commands: 各ドメインの `*_restore` / `*_permanent_delete` コマンド

---

## Feature: Connect (Tag hub)

**Tier**: 2
**Status**: ◎稼働中（2026-08-29 新設 = #1171）。2026-10 に「目標と Todo」のタブを足しましたが（#2108）、2026-12-15 にその役目を予定のタイムチャートへ移し、タブを消しました（#3005）。今はタグの管理だけの画面で、ヘッダーは設定と同じく題だけです。narrow のヘッダーにはメニュー・右の欄・取り消しのボタンが残ります
**Owner Provider/Module**: `shared/src/components/TagHub/` + `web/src/connect/ConnectScreen.tsx`
**MCP Coverage**: —（データは WikiTags / リンクと共有。MCP 側の入口は `search_by_tag` / `search_all`）
**Supports Value Prop**: 補助（タグ軸の閲覧導線 + タグマスタの編集所）
**Platform**: Web ホスト共通（Desktop / Mobile）

### Purpose

タグを入口に Note / Todo / Event / Daily を種類別に読む「トピック軸の入口」。時間軸の入口 = Calendar との役割分担は #1153 の決定。旧 Connect の力学グラフは #1152 で退役済み（WikiTags 節「やらない」参照）で、本 Feature はその跡地に別物として再新設された。

**2026-09-16（#1643）でタグマスタの編集所を兼ねる**（[`D-20260912-main-1`](../../decisions/D-20260912-main-1.md) Q1-A）。同じタグ一覧が本セクションのレールとタグ編集モーダルの 2 画面にあり、行の形まで揃えてあるのに編集できるのはモーダル側だけ、という二重保守を畳んだもの。モーダル（`shared/src/components/tagEdit/`）と、それを開いていた `web/src/tags/TagEditorHost.tsx` は削除済みで、レールの「…」と `TagHubEditBlock` が作成 / 改名 / アイコン / 色 / 削除を持つ。Mobile「その他」シートの「タグを編集」は本セクションへの遷移（`setSection("connect")`）に差し替わったが、その後 #1851（修正は #1968）で行ごと消した。同じシートに Connect がセクションとして並んでいて、2 行が同じ画面に着くためである（`web/src/MobileShellActions.tsx` の冒頭のコメント）。wide 側のサイドバー footer 行も同じ遷移にしたが、nav の「つながり」と行き先が同じで重複するため後に削除し、`SidebarNav` / `AppShell` から `onOpenTagEditor` ごと落ちている。

### Boundary

- やる:
  - タグ一覧 → タグ選択 → 種類別（Note / Todo / Event / Daily）のアイテム一覧
  - タグ無しアイテムは「未分類」疑似タグで拾う
  - **タグマスタの作成・改名・アイコン / 色・削除**（#1643。保存ボタンだけが書き込む = #715 の下書きモデルを踏襲・削除は ConfirmDialog で確認）。アイコンの欄では、線のアイコンのほかに絵文字も選べます（#3168）。絵文字と色の両方を持つタグの札は、背景に薄くその色が付きます
  - 件数 0 のタグはレール末尾の折り畳み「使われていないタグ」にまとめる
- やらない:
  - タグ / リンクの力学グラフ可視化（#1152 退役・復活させない）
  - 目標と Todo の管理（#3005 で予定のタイムチャートへ移しました。tier-1-core.md の Schedule の節）
  - タグのマージ（#1644 で選択バーとともに実装予定）
  - アイテム単位のタグ外し（#1644 の複数選択 + 一括操作の領分。それまでは各詳細の `TagPicker` が経路）

---

## Feature: Apps（拡張アプリの台帳）

**Tier**: 2
**Status**: ✗RETIRED（2026-11-16 #2720 で削除。拡張アプリを使わないと決めたため（2026-11-12 こうだいさんの決定・A 案）。Apps セクション・Analytics の記録タブ・記録の道具・窓口の Worker をまとめて消した。DB の表 `app_records` / `extension_apps` / `record_views` は残した。読むコードも書くコードも無い（最後に読んでいたデータの書き出しは #2759 で消した）。以下の本文は履歴として保持 → CLAUDE.md §8）
**Owner Provider/Module**: `shared/src/components/Apps/` + `web/src/apps/AppsScreen.tsx`（データは `shared/src/services/SupabaseAppRecordsService.ts`）。いずれも #2720 で削除済み
**MCP Coverage**: —（旧 `list_extension_apps` と、記録の `create_record` / `list_records` / `delete_record` は #2720 で削除。`get_today_context` / `get_week_context` の記録の要約も外した）
**Supports Value Prop**: 補助（Briefing ループの「分析」の材料を太くする拡張アプリの入口 = [`D-20261008-main-1`](../../decisions/D-20261008-main-1.md)）
**Platform**: Web ホスト共通（Desktop / Mobile）。登録 / 編集 / 削除は wide だけ（mobile-scope.md の Apps の行）

### Purpose

家計簿や体重のような数値を集める小さな拡張アプリ（別リポジトリ）を登録し、一覧から開き、その記録を読む場所です。拡張アプリは窓口（専用 Worker）を通して記録を `app_records` に送り、life-editor は読むだけです。台帳 `extension_apps` と記録の規約は db-conventions §17 にあります。

### Boundary

- やる:
  - 拡張アプリの登録（slug / 名前 / URL / アイコン / 説明）・編集・削除。slug は登録後に変えられません。記録の `source_app` と窓口の鍵が slug を指すためです
  - 一覧のカードに、URL を開くリンク、「最後の記録: n 日前・30 日で m 件」、「記録を見る」を出す。「記録を見る」は Analytics の記録タブへアプリの絞り込みつきで移ります
  - 記録の見せ方: Analytics の記録タブとスマホの直近 7 日の「記録」ブロックで、記録の種類ごとに値の出し方（合計 / 平均 / 最新 / 件数）とグラフの形（棒 / 折れ線）を選べる。選んだ内容は `record_views` に保存され、Desktop と Mobile で揃う。選んでいない種類は合計・棒で出る。種類を 1 つに絞らない数字の行は、単位の違う値を足さないよう「-」を出す（D-20261017-main-1・#2263 / #2264）
  - 「記録だけ届いているアプリ」: 記録の `source_app` にあって台帳に無い値（予約語 `claude` は除く）を並べ、slug を埋めた登録ダイアログを開けます
  - 削除は台帳の行だけを消します。記録は残り、「記録だけ届いているアプリ」に戻ります。確認ダイアログを挟みます
- やらない:
  - 画面からの記録の作成（記録は MCP の道具と窓口からだけ入ります）
  - 窓口の鍵の発行と取り消しの画面（鍵の保存先が決まってから別 Issue で扱います）

### Acceptance Criteria

- 登録したアプリが一覧に出て、「記録を見る」で Analytics の記録タブにアプリの絞り込みつきで着地する（`web/tests/` の Testing Library）
- 「記録だけ届いているアプリ」が台帳に無い `source_app` だけを出し、`claude` を出さない（vitest）
- narrow では一覧・URL を開く・記録を見る、までで、登録 / 編集 / 削除のボタンは出ない

### Dependencies

- 他機能: Analytics の記録タブ（tier-3 の Analytics 節）/ MCP Server の record 系の道具 / 拡張アプリ用の窓口（[`2026-10-07-extension-app-gateway.md`](../../archive/2026-10-07-extension-app-gateway.md)）。いずれも #2720 で削除済み
- 計画書: [`2026-10-08-extension-app-records-and-apps-section.md`](../../archive/2026-10-08-extension-app-records-and-apps-section.md)（SUPERSEDED・archive 済み）
