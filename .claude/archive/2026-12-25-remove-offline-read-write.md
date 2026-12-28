---
Status: COMPLETED
Created: 2026-12-25
Branch: claude/remove-offline-rw-2762
Owner-chat: wf-2762
Parent: (なし。Issue #2716 の子)
---

# Plan: 圏外で読み書きする機能（送信待ちの箱とピン付きノートの先読み）を消す

> 保存先は `.claude/archive/2026-12-25-remove-offline-read-write.md` です（2026-12-28 に終えて archive へ移しました）。Issue は #2762（親は #2716）、期日は 2026-12-30 です。こうだいさんは 2026-12-25 に「期日までに消す」と回答しました。決定の記録は `.claude/decisions/2026-11-16-remove-offline-read-write.md` です。コードの行番号は origin/main の bfa214c9 時点で、着手時に打ち直します。

## Context

- **動機**: 使っていない圏外の読み書きを消します。いまは `getDataService()` が `createOfflineDataService` で `DataService` 全体を包んでおり（`shared/src/services/dataServiceFactory.ts`）、ノート・デイリー・Todo の hook と画面の多くが、箱（端末の IndexedDB に書き込みを取っておく仕組み）と圏外の判定を読んでいます。
- **仕組みの仮説**: 入口は今も生きています。通信の失敗（`isOfflineFailure`。`navigator.onLine` が偽か、メッセージが「Failed to fetch」などのとき）を捕まえると、Todo の新規作成と一括同期（`offlineDataService.ts`）、デイリーの保存（`offlineDaily.ts`）、ノートの新規作成と本文保存（`offlineNotes.ts`）が、端末の `life-editor-outbox:<userId>` に書き込みを取ります。流す処理は `SyncContext.tsx` のマウント直後・画面に戻ったとき・online・箱の送信要求と、`dataServiceFactory.ts` の `nudge` にあります。`getDataService()` が `createSupabaseDataService()` だけを返し、`SyncContext.tsx` の流す処理を外せば、書き込みは通常の経路だけになります。依存の #2757・#2760・#2761 と PR #2785 は、箱の入口を消していません（#2785 が消したのは `deleteOutbox` の呼び手だけです）。
- **制約**: 再読み込みを速くする保存（一覧のスナップショット。`persistentCache.ts` と `domainSnapshotStore.ts`）、Service Worker、回線が戻ったときの再読み込み（#2329）、ノート本文のメモリ内の保存（直前に開いたノートを開き直すための 12 件の LRU。#1407）は残します。DB の関数・表は変えず、マイグレーションは足しません。
- **Non-goals**: #2929 の調査と修理（`DailyView.tsx` と `useBodySyncSession.ts` の、箱と関係しない経路）。Service Worker と一覧の保存の変更。
- **画面の確認**: 部品を消して帯の文言を縮めるだけで、新しい画面も操作の流れも作りません。そのため、試作での UI / UX の確認（`rules/design-first-planning.md`）は対象外です。帯の文言は、決定の記録の指定（「接続がありません」の表示だけに縮める）に従います。

## 検討した代替案（必須）

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| 1 本の PR で消し、`merge:hold` を付けて開き、端末の確認が済むまで merge しない | ✓ | — | — |
| 箱の本体・ピン先読み・帯の縮小の 3 本の PR に分ける | ✗ | `DataService.ts` の口、`index.ts` の export、`OfflineBanner` の件数表示が型でつながり、途中の PR は型が通らないか死んだコードを抱えます。子の Issue の起票も要り、期日まで 5 日で足りません。Step ごとに型が通る順にして、commit 単位で読めるようにします。 | 1 本の差分がレビューできない量になり、こうだいさんが分割を求めたとき |
| 端末の箱の DB（`life-editor-outbox:<userId>`）を消さずに残す | ✓ | — | — |
| 起動時に `indexedDB.deleteDatabase` で箱の DB を消す後始末を残す | ✗ | 消したい語とコードが残ります。送信待ちが残っていた端末では、消すと書き込みを取り出す道が無くなります。残したままなら、merge 前の commit の版を起動すれば読めます。 | 空の DB が端末に残ることを、こうだいさんが困ると判断したとき |
| 起動時に箱の残りを一度だけ流してから消す 1 版を出す | ✗ | 消す Issue の中で、消したい仕組みを 1 版ぶん延命します。端末の確認（人の作業）が同じ目的を満たします。 | 端末の確認で送信待ちが残る端末が見つかり、人の手で送り切れないとき |
| 圏外で開く入口（`readOfflineEntry`）を残す | ✗ | Issue の「圏外では読めず」と食い違います。入口が使う `hasPersistedSnapshots` と、箱の持ち主を引く `readStoredOwnerId` も、消す層に入っています。 | 圏外の起動がサインイン画面になることを、こうだいさんが困ると判断したとき |
| `CACHE_SCHEMA_VERSION` を上げて古い本文ストアを消す | ✗ | 上げると一覧のスナップショットも一度消え、再読み込みの直後の表示が 1 回遅くなります。しかも本文ストアを消す側のコードを消すので、上げても本文ストアは消えません。 | 本文ストアの容量が問題になったとき |
| `IDB_VERSION` を上げ、`onupgradeneeded` で `noteBodies` ストアを消す | ✗ | 古い版を開いたままのタブが VersionError になり、一覧の保存を失います（`persistentCache.ts` の `IDB_VERSION` のコメントにある理由）。残る本文ストアは、サインアウトで DB ごと消えます。 | 孤児の本文ストアが問題になったとき |

- 圏外の入口の扱いは、Issue 本文の「圏外では読めず、書けません」を読み取った仮定です。こうだいさんの 2026-12-25 の回答は「期日までに消す」だけで、この点に触れていません。最後の報告で確認します。
- Issue の「着手の前に」の確認は、この計画書では merge の前の関門に移します。コードを消す作業は端末のデータを動かさず、merge の前の PR は公開 Web に届かないためです。移したことも最後の報告で確認します。

## 端末の箱に関する手当て（データが失われる筋書き）

筋書きは次のとおりです。電波が弱いときにデイリーを編集すると、通信の失敗が圏外と読まれ、書き込みが端末の箱に入ります。回線が戻る前にタブを閉じ、箱を読まない版へ更新すると、その書き込みは誰にも読まれません。サーバーに届かず、画面にも出ません。サーバーが拒否して失敗のストアへ移った本文も同じで、帯のコピーの導線が消えるため取り出せません。サインアウトでも箱は消えません（サインアウトで消えるのは `life-editor-cache` の DB だけです）。iPhone は PWA のキャッシュ更新で、気づかないうちに新しい版へ切り替わる可能性があります。

手当ては次の 6 つです。

- **箱の DB は消さずに残す。** 消すと、残っていた書き込みを取り出す道が無くなります。空の DB が端末に残るだけで、害はありません。残りがあっても、merge 前の commit の版を起動すれば読めます。
- **merge の前の関門。** PR は `merge:hold` のラベルを付けて開きます。こうだいさんが各端末（Mac のブラウザ・iPhone のブラウザ・Desktop）で送信待ちが 0 であることを、Issue #2762 のコメントに決まった書式で書くまで、merge しません。手順は下の「こうだいさんの作業」、確認のコマンドは「Gate」です。
- **圏外で開く入口（`readOfflineEntry`）も消す。** この入口は箱の持ち主を引く部品を使うため、残すと箱の層が残ります。
- **Scope を、箱の判定を読むファイルがある範囲まで広げる。** 下の Scope に書きます。広げる分は、着手前にこうだいさんの了解が要ります。了解が出るまでは、広げた分に触れる Step を保留します。
- **`CACHE_SCHEMA_VERSION` は据え置く。** コードを読んだ結果です（Step 9）。古い端末に本文のストアが残っても、読む処理が無いので害がありません。
- **DB の関数 `upsert_daily_content`（マイグレーション 0046）は残す。** 呼び手は `saveDailyIfUnchanged` だけで、この口を外すと呼び手が無くなります。DB の関数は残し、`supabase/` は触りません。

## Scope (Touchable Paths)

Issue の Scope に、洗い出しで見つかった周辺を足します。足した分は、`shared/src/types/**` の 2 ファイル、`shared/src/components/materials/NoteDetailPanel.tsx`、`shared/src/i18n/locales/` の 2 ファイル、`shared/src/services/sessionRead.ts`（新規）、`shared/src/state/connectionNotice.ts`（コメントのみ）、`web/src/daily/**`、`web/src/connect/useConnectItemWrites.ts`、`.claude/scripts/lane-ownership.json`、`.claude/docs/vision/core.md`、`.claude/docs/design/prototype/` の 2 ファイルです。Issue の Scope にある `.claude/docs/requirements/**` は、機能の記述に当たる行が無かったので触りません。

```
shared/src/state/outbox.ts
shared/src/state/noteBodyStore.ts
shared/src/state/noteSendEvents.ts
shared/src/state/dailyMerges.ts
shared/src/state/connectivity.ts
shared/src/state/connectionNotice.ts
shared/src/state/domainSnapshotStore.ts
shared/src/state/persistentCache.ts
shared/src/services/offline*.ts
shared/src/services/sessionRead.ts
shared/src/services/dataServiceFactory.ts
shared/src/services/DataService.ts
shared/src/services/Supabase*.ts
shared/src/components/PinnedNotesReadAhead.tsx
shared/src/components/materials/NoteDetailPanel.tsx
shared/src/context/SyncContext.tsx
shared/src/hooks/**
shared/src/types/note.ts
shared/src/types/daily.ts
shared/src/index.ts
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
shared/tests/**
web/src/App.tsx
web/src/AppProviders.tsx
web/src/MainScreen.tsx
web/src/components/**
web/src/hooks/**
web/src/notes/**
web/src/daily/**
web/src/connect/useConnectItemWrites.ts
web/src/settings/SettingsScreen.tsx
web/tests/**
.claude/scripts/lane-ownership.json
.claude/docs/vision/core.md
.claude/docs/design/prototype/01-screens.md
.claude/docs/design/prototype/02-interactions.md
.claude/docs/vision/plans/2026-12-25-remove-offline-read-write.md
```

触らないもの: `supabase/**`、`web/src/pwa/serviceWorker.ts`、`.claude/decisions/**`（決定の記録の `implemented-by` は merge のあとに chat-main が書く）、`.claude/comm/**`・`.claude/memory/**`・`.claude/history/**`、`.claude/docs/vision/plans/2026-10-21-offline-cache.md`（別の PR が archive へ移す）、`.claude/docs/reports/**` の過去の報告書、`persistentCache.ts` の一覧のスナップショットの部分、`shared/src/components/NoticePanel.tsx`（次の節）。

スコープ外の変更が要るとわかったら、実装せず、方針「実装中スコープ凍結」に従って notes に書きます。

### 洗い出しで当たったが Scope に入れないもの

- `shared/src/components/NoticePanel.tsx`: origin/main で `outbox` の語に当たらず、箱の件数を読む行がありません。当たるのは、帯の例として「オフライン」をコメントで挙げた行だけです。箱の件数・コピー・削除の部品は `web/src/components/OfflineBanner.tsx` にあります。下書きの Scope と Step は、ここを誤って含めていました。
- `.claude/scripts/records.mjs:373`、`.claude/issue-workflow.md`、`.claude/comm/decisions/POLICY.md`: `comm/outbox`（チャット間の連絡の置き場）か `chore/outbox-*` のブランチ名の語です。機能の箱ではありません。
- `.claude/docs/design/IA.md:59` と `.claude/docs/design/briefs/shell.md`: 帯の部品（`OfflineBanner`）は残るため、記述は成り立ちます。帯の文言が古いのは今回の前からの差で、この計画書では直しません。
- `.claude/docs/requirements/tier-1-core.md:531`: 消えた Tauri・SQLite の時代の同期層の記述で、この機能とは別です。`:225` の「前回の控え（IndexedDB）」は一覧のスナップショットで、残します。

## Steps

各 Step の終わりに、次の「型の確認」を通します。1 つでも落ちる Step は、次へ進みません。

1. `cd shared && npx tsc -b`
2. `cd shared && npm run typecheck:tests`
3. `cd web && npx tsc -b`
4. `cd web && npm run typecheck:tests`

加えて、触ったテストを `npx vitest run <ファイル名>` で回します。web の確認の前に、shared で `npm ci` と `npm run build` を打ちます（web の型検査は shared の出力を見るためです）。各 Step を 1 commit にします。中身は表の下の「Step の中身」に書きます。

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | 着手前の確認 | 🤖 自律 | `scope-overlap` の `結論:` の行が BLOCK でない |
| 2 | 箱を通さない入口の切り離しと、通信失敗を箱に入れないことを固定するテスト | 🤖 自律 | 型の確認が exit 0。新しい 4 件が緑で、Step の前の状態では赤だった記録がある |
| 3 | Todo とデイリーの読み手を外す | 🤖 自律 | 型の確認が exit 0。Step 3 の語の確認が 0 件 |
| 4 | ノートの読み手と、圏外の先回りの断りを外す | 🤖 自律 | 型の確認が exit 0。Step 4 の語の確認が 0 件。i18n の ja・en のキー一致の既存テストが緑 |
| 5 | 帯・サインアウト・件数の読み手を外す | 🤖 自律 | 型の確認が exit 0。Step 5 の語の確認が 0 件 |
| 6 | 箱の包みと送り手を消す | 🤖 自律 | 型の確認が exit 0。Step 6 のファイルの確認が 0 行 |
| 7 | `DataService` の箱専用の口と `Supabase*Service` の実装を外す | 🤖 自律 | 型の確認が exit 0。`shared/tests/dataServiceRouting.test.ts` が緑 |
| 8 | `outbox.ts` を消す | 🤖 自律 | 型の確認が exit 0。Step 8 の語の確認が 0 件 |
| 9 | ピン付き本文の端末保存を消す | 🤖 自律 | 型の確認が exit 0。`persistentCache.ts` の export が「残す名前」と一致する。`noteBodyCache.test.tsx` と `noteOpenFetchesOnce.test.tsx` が緑 |
| 10 | 圏外で開く入口を消す | 🤖 自律 | 型の確認が exit 0。Step 10 の語の確認が 0 件 |
| 11 | 文書・担当表・コメントを直す | 🤖 自律 | `LC_ALL=C bash scripts/docs-lint.sh` が exit 0 |
| 12 | 全体の確認と PR（`merge:hold` を付ける） | 🤖 自律 | `node scripts/local-ci.mjs` が exit 0。PR に `merge:hold` が付いている |
| 13 | 端末の送信待ちが 0 であることを確かめる。Step 1 のあとすぐ頼み、実装と並行して進める | 🛑 人手 | Gate の確認 1 が 3 端末とも 1 以上 |
| 14 | 実ブラウザの確認（書き込みの種類ごとの 4 項目と、帯・再読み込み・圏外の起動の 3 項目） | 👀 目視 | 7 項目の結果が Issue #2762 のコメントにある |
| 15 | PR の merge（`POLICY.md` の方針「merge と main への取り込み」に従う） | 🛑 人手 | Gate の確認 1 と 2 が条件を満たす |

### Step の順番の理由

上流の `outbox.ts` と `DataService` の口は、それを使う側が全部消えてから消します。下書きは `outbox.ts` を、`Supabase*Service` の import を外す前に消す順で、Step の途中で型が落ちていました。

- Step 2 で、箱を呼ぶ入口（`dataServiceFactory.ts` と `SyncContext.tsx`）を切ります。`offline*.ts` は呼び手が無いまま残りますが、型は通ります。
- Step 3 から 5 で、箱の状態・印・判定を読む側（hook・画面・帯）を外します。読む先の `outbox.ts`・`dailyMerges.ts`・`noteSendEvents.ts` と印の型（`createdOffline`・`queued`）は、書く側の `offline*.ts` が残っているので、まだ消しません。
- Step 6 で `offline*.ts` を消します。これで `DataService` の箱専用の口を呼ぶ側が無くなります。
- Step 7 で口と `Supabase*Service` の実装を外します。これで `OutboxSendError` と `classifySendFailure` を import する側が無くなります。
- Step 8 で `outbox.ts` を消します。
- Step 9 と 10 は箱と独立で、ピンの本文と圏外の入口を消します。

### Step の中身

**Step 1 着手前の確認。** `node ~/.claude/skills/worktree-policy/scripts/scope-overlap.mjs` を打ちます。Scope のファイルの `git log` を見て、他の PR や別の Issue の commit で、既に変わっていないかを確かめます（特に `web/src/notes/**`・`DailyView.tsx`・`useBodySyncSession.ts`）。`.claude/comm/.session-branch` に `claude/remove-offline-rw-2762` を、`.session-name` に `wf-2762` を書きます。

**Step 2 入口の切り離しと、固定するテスト。**

- `dataServiceFactory.ts` を `createSupabaseDataService()` を 1 つ返すだけの形にします。`sendOutbox`・`outboxSender`・`lastOnSent`・`landed`・`dropped`・`known` と、`offlineDataService`・`offlineDaily`・`offlineSession` の import を外します。
- `SyncContext.tsx` から `flushOutbox`・`OUTBOX_SEND_REQUEST_DELAY_MS`・`subscribeOutboxSendRequests`・サインアウト時の `refreshOutboxCounts(null)` を外します。`resume`・online・visibility の再読み込み（#2329）は残します。
- `shared/tests/outboxWiring.test.tsx` を消します。
- **先に**新しいテスト `shared/tests/dataServiceFactoryWriteFailure.test.ts` を書き、この Step の前の状態で落ちることを確かめます（落ちた出力を notes に写します）。書き込みの種類ごとに 1 件、計 4 件です。`SupabaseDataService` の `createSupabaseDataService` を、Todo の新規作成（`syncTodoTree` と `createTodo`）・デイリーの保存（`upsertDailyByDateUnified`）・ノートの新規作成（`createNoteUnified`）・ノートの本文（`saveNoteBodyUnified`）が `TypeError("Failed to fetch")` で落ちる偽物に差し替えます。`navigator.onLine` を偽にして、`getDataService()` 経由で呼びます。期待は 3 つです。同じエラーで reject する。`"queued"` や保留の印を返さない。`indexedDB.databases()` に `life-editor-outbox:` で始まる名前が無い（`domainSnapshotPersist.test.tsx` が同じ道具を使っています）。

**Step 3 Todo とデイリーの読み手。**

- `useTodoTreeAPI.ts` の `outcome === "queued"` の処理と `onSettled` の判定、`useTodoTreeCRUD.ts` の箱のコメントと分岐を直します。
- `useDailiesUnifiedAPI.ts` の `subscribeDailyMerges`・`lastMerge`・`queued` のコメント、`DailyView.tsx` の `lastMerge`・`seenMergeSeq` と `saved.queued` の 4 か所（`:416`・`:704`・`:758`・`:773` 付近）、`useDailySaveNotice.ts` の `queued` の説明を直します。
- `web/src/components/DailyMergeNotice.tsx` と `AppProviders.tsx` の配置を消します。
- テスト: `web/tests/dailyMergeNotice.test.tsx` を消します。`web/tests/dailyView.test.tsx` の `a merge from the outbox` の describe と `publishDailyMerge` の import を消します。`shared/tests/dailiesUpsertPromise.test.tsx` の「箱が取った版を、null でなく保留の node で返す」1 件（`resolves with the held node, not null, for a save the outbox took`）を消します。
- Todo の失敗を固定するテストを `shared/tests/todoTreePersistSettled.test.tsx` に足します。`syncTodoTree` が `TypeError("Failed to fetch")` で落ちたとき、`persistSilent` と `persistWithHistory` が reject し、`onSettled(false)` が呼ばれ、次の書き込みが落ちた行を含めて送り直します。既存の `todoTreeDiffSync.test.tsx` の `a failed write is sent again by the next one` は送り直しだけを見ていて、報告と reject を見ていないため足します。
- `types/daily.ts` の `queued` と `DataService.ts` の `"queued"` は、書く側の `offline*.ts` が残っているので、この Step では触りません。

**Step 4 ノートの読み手と、圏外の先回りの断り。**

- `createdOffline` の読み手: `useNotesUnifiedCRUD.ts` の印、`notesUnifiedHelpers.ts` の `isNoteKeptOffline`、`useConnectItemWrites.ts`、`web/src/notes/` の `NoteListRows.tsx`・`NotesSidebarList.tsx`・`NotesView.tsx`・`useSidebarContextMenus.tsx`。
- 圏外のあいだ題の変更・ピン・削除を先回りで断る仕組み: `notesWriteError.ts` の `notesWritesBlockedOffline`・`NoteWriteBlockedError`・`NoteWriteBlock`、`useNotesUnifiedCRUD.ts:59` の先回りの reject、`useConnectItemWrites.ts` の `notesOffline`、`NotesUnifiedHost.tsx` の `offline`・`unsent` の対応表。外したあと、圏外の書き込みは通信の失敗と同じ扱いになります（Issue の「書こうとしたときは、これまでの通信の失敗と同じ扱いにします」の読み取りです）。
- `offlineReason` の受け渡し: `NoteDetailPanel.tsx` の読み取り専用と `disabled`、`NoteDetailSurface.tsx:113,141,161`、`NotesSidebarList.tsx`・`NotesView.tsx`・`useSidebarContextMenus.tsx`。
- `useNoteListState.tsx` の圏外のときの絞り込み、`useBodySyncSession.ts` の `raiseConflict` と `NoteBodyEditor.tsx` の `subscribeNoteConflicts`、`OutboxNoticeHost.tsx` と `AppProviders.tsx` の配置を消します。
- 呼び手が無くなった `web/src/hooks/useOnlineStatus.ts` は、grep で 0 件を確かめてから消します。
- i18n は `materials.notes` の `offlineLocked`・`unsentLocked`・`createdOffline`・`offlineEmpty` と、`offline` の `separateNoteConflict`・`separateNoteGone` を ja・en の両方から外します。
- テスト: `web/tests/notesOfflineLock.test.tsx`・`web/tests/noteListOffline.test.tsx`・`shared/tests/noteSendConflictSession.test.tsx` を消します。`shared/tests/notesUnifiedCRUD.test.ts` の `while offline` と `a note still waiting to be sent` の describe を消します。`shared/tests/noteTitleClamp.test.tsx:161` と `shared/tests/noteDetailPanel.test.tsx` の `offlineReason`、`web/tests/noteRowPinSlot.test.tsx` の `createdOffline` を直します。
- ノート本文の失敗を固定するテストを `shared/tests/bodySyncSession.test.tsx` に足します。保存が `TypeError("Failed to fetch")` で落ちたとき、`onError` にそのエラーが渡り、本文が保存済みの印にならず、書いた本文が残ります。既存の `NOTE-SYNC-4` の describe は版の食い違いの拒否を見ていて、通信の失敗を見ていないため足します。ノートの新規作成の失敗は、既存の `shared/tests/notesUnifiedCRUD.test.ts` の `write failures reach the host` の `reports a refused create` が固定しているので、足しません。

**Step 5 帯・サインアウト・件数の読み手。**

- `OfflineBanner.tsx` から箱の件数・コピー・削除の部分を外し、「接続がありません」と「接続が不安定です」の 2 つだけを出す部品に縮めます。ja の `offline.message` を「接続がありません。」に、en を「No connection.」に変えます。`offline.unstable` は残します。
- `useShellChrome.tsx` の `outboxPending` と `signOutPromptPending` の分岐、`SettingsScreen.tsx` の `handleSignOut` の件数の確認、`App.tsx` の失敗の帯の高さの上限のコメント（`:338`）を直します。件数が 0 のときのサインアウトの動きは変えません。
- i18n は `offline` の `pending`・`failed`・`failedCopyManual`・`failedCopied`・`copy`・`remove` と `nav.signOutPromptPending` を、ja・en の両方から外します。
- テスト: `web/tests/offlineBanner.test.tsx` を縮めます（箱の件数・コピー・削除の 5 件と、`the sidebar's sign-out prompt` の件数の 1 件を消し、`names what is kept and what is not, in both catalogs` を新しい文言に直します）。`web/tests/signOutFailureNotice.test.tsx:94` のソース文字列と、`web/tests/appProvidersOrder.test.tsx` の順序の期待を、新しい形に直します。`web/tests/pwaConfig.test.ts:156-165` に文面を固定している箇所があれば直します。

**Step 6 箱の包みと送り手を消す。**

- `shared/src/services/offlineDataService.ts`・`offlineDaily.ts`・`offlineNotes.ts` と、`shared/src/state/noteSendEvents.ts`・`dailyMerges.ts` を消し、`index.ts` のそれらの export を外します。
- 呼び手が `offline*.ts` だけになった `domainSnapshotStore.ts` の `patchDomainSnapshot` を消し、`shared/tests/domainLoadDelta.test.tsx` の `patchDomainSnapshot` を使う 1 件も消します。
- テスト: `shared/tests/offlineDaily.test.tsx`・`offlineDataService.test.tsx`・`offlineNotes.test.tsx` を消します。

**Step 7 `DataService` の口と実装。**

- `DataService.ts` から `createTodoIfAbsent`・`removeTodoMetaIfOrphan`・`createNoteIfAbsent`・`sendNoteBody`・`saveDailyIfUnchanged`・`DailySaveAnswer` を外し、`syncTodoTree` の戻り値を `Promise<void>` にします。
- `SupabaseTodosService.ts`・`SupabaseNotesUnifiedService.ts`・`SupabaseDailiesUnifiedService.ts` の同じ口と、メソッド名の一覧（`SupabaseTodosService.ts:620`・`SupabaseNotesUnifiedService.ts:447`・`SupabaseDailiesUnifiedService.ts:680` 付近）の該当の名前を外します。
- **`SupabaseNotesUnifiedBodySave.ts` の 5 か所の `OutboxSendError`（`:69,117,133,180,193`）は、通常の `saveNoteBodyUnified` と `getNoteBodySnapshotUnified` の中にあります。** 下書きは「箱向けの部分を外す」と書いていましたが、部品ごとは消せません。`Error` に置き換えます。`OutboxSendError` を `instanceof` で読むのは `outbox.ts` だけで、`status` と `code` を読む呼び手が無いことを、grep で確かめてから置き換えます。
- `types/note.ts` の `createdOffline` と `types/daily.ts` の `queued` を外します。
- テスト: `shared/tests/createTodoIfAbsent.test.ts`・`createNoteIfAbsent.test.ts` を消します。`shared/tests/todoMetaRoleGuard.test.ts` の 3 つの期待（`createTodoIfAbsent → task`・`removeTodoMetaIfOrphan → task`・`createTodoIfAbsent → upsert`。`:841-879` 付近）を消します。

**Step 8 `outbox.ts` を消す。**

- `shared/src/state/outbox.ts` と `shared/tests/outbox.test.ts`（`deleteOutbox` の唯一の呼び手）を消し、`index.ts` の `./state/outbox` の export を外します。
- `persistentCache.ts` の `committed`・`factory`・`settle` は、呼び手が `outbox.ts` だけだったので、export を外して内部の関数に戻します。
- `connectionNotice.ts` の `classifySendFailure` と「send-later box」を指すコメント（`:10` と `:238` 付近）を、箱に触れない文に直します。

**Step 9 ピン付き本文の端末保存。**

- `PinnedNotesReadAhead.tsx` と、`MainScreen.tsx` の配置（`:16`・`:499` 付近）を消します。
- `noteBodyStore.ts` から `PINNED_BODY_LIMIT`・`PINNED_BODY_BYTE_LIMIT`・`deviceBodies`・`deviceOwner`・`hydrateNoteBodies`・`forgetStoredNoteBodies`・`syncPinnedNoteBodies`・`PinnableNote`・`NoteFullRead`・端末側の保存の呼び出しと、ヘッダの説明（`:34-45`）を外します。メモリの LRU（`NOTE_BODY_CACHE_LIMIT`・`readNoteBody`・`rememberNoteBody`・`forgetNoteBody`・`clearNoteBodies`）は残します。`readNoteBody` は `useNoteHydrationLedger.ts:435` の開き直しでも使われています。
- `domainSnapshotStore.ts` の `hydrateNoteBodies` と `forgetStoredNoteBodies` の呼び出し（`:8`・`:246` 付近・`forgetDomainSnapshots`）、`useNotesUnifiedAPI.ts` の `syncPinnedNoteBodies`（`:33`・`:352` 付近）を外します。
- `useNoteHydrationLedger.ts:293` の圏外の分岐（端末の本文を読む部分）を外します。外すと、圏外では通常の読みに進み、通信の失敗として `false` を返します。`useNoteBodySearch.ts:69` の圏外の分岐を外すと、圏外でも検索を送り、失敗は既存の `catch` が受けます。`useNotesUnifiedTrash.ts` の `forgetNoteBody` はメモリの LRU に残るので変えません。
- `persistentCache.ts` から `NOTE_BODY_STORE` のストアの作成と全消去、`PersistedNoteBody`、`readPersistedNoteBodies`、`readPersistedNoteBodyIds`、`writePersistedNoteBody`、`deletePersistedNoteBodies` を外します。開くときのトランザクションの対象は `META_STORE` と `SNAPSHOT_STORE` の 2 つにします。
- **`CACHE_SCHEMA_VERSION`（2）と `IDB_VERSION`（2）は据え置きます。** 理由は 4 つです。上げると一覧のスナップショットが一度消えて、再読み込みの直後が遅くなります。本文ストアを消す側のコードを消すので、上げても古い本文ストアは消えません。`IDB_VERSION` を上げると、古い版を開いたままのタブが VersionError になります。古い端末に残る本文ストアは、読む処理が無く害がなく、サインアウトの DB の削除で消えます。
- テスト: `shared/tests/pinnedNotesReadAhead.test.tsx` を消します。`shared/tests/noteBodyPersist.test.ts` を端末保存の describe ごと消します。`shared/tests/noteHydrationLedger.test.ts` の `useNoteHydrationLedger offline` の describe（`:487` 以降）と、`shared/tests/noteBodySearch.test.tsx` の `useNoteBodySearch offline` の describe を消します。`shared/tests/persistentCacheShape.test.ts` と `persistentCache.test.ts` の本文ストアの期待を直します。

**Step 10 圏外で開く入口。**

- `shared/src/services/offlineSession.ts` を消し、`readSession`・`SessionRead`・`SESSION_GATE_ONLINE_MS` だけを新しい `shared/src/services/sessionRead.ts` に移します（`readSession` は `App.tsx` が使います）。
- `App.tsx` から `readOfflineEntry`・`enterOffline`・`offlineEntered`・`OFFLINE_READ_TIMEOUT_MS`・`SESSION_GATE_OFFLINE_MS`・`requestPersistentStorage` を外します。セッションが取れなかった（`unreachable`）ときは、30 秒ごとの再試行と online イベントの再試行を残し、サインイン画面を出します。
- `connectivity.ts` の `setSessionUnreachable` と対応する変数を外します。`persistentCache.ts` から `hasPersistedSnapshots`・`OFFLINE_READ_TIMEOUT_MS`・`requestPersistentStorage` を外し、`index.ts` の export を直します。
- テスト: `shared/tests/offlineSession.test.ts` と `web/tests/appOfflineEntry.test.tsx` を消します。`web/tests/appRecoveryGate.test.tsx` と `appSnapshotHydration.test.tsx` の `readSession` などのモックを、新しい export に合わせます。`shared/tests/domainLoadOffline.test.tsx:160` の `session cannot refresh` の 1 件を消します（同じファイルのほかの 9 件は、一覧の保存と #2329 の再読み込みを見ているので残します）。

**Step 11 文書・担当表・コメント。**

- `.claude/scripts/lane-ownership.json` から、消えて何にも当たらなくなる 3 つの glob（`shared/src/state/outbox.ts`・`shared/tests/offline*`・`shared/tests/outbox*`）を外します。`docs-lint` の担当表の検査が、何にも当たらない glob を失敗にするためです。
- 下の「文書の直し」の一覧を直します。
- `shared/src` と `web/src` で `offline` と `送信待ち` を grep し、消した仕組みを説明するコメントが残っていないかを読みます。

**Step 12 全体の確認と PR。** `node scripts/local-ci.mjs` を回します。PR は `merge:hold` のラベルを付けて開き、本文は `Refs #2762`（`Closes` は使いません）です。確認の表・`scope-overlap` の結論・「確かめたこと / 確かめていないこと」・「読む順」は、`.claude/issue-workflow.md` の「PR の決まり」に従います。push は work-finishers が行います。

## Step ごとの語の確認

出力が 0 行であることが条件です。Step 3 から 5 は、箱を書く側（`offline*.ts`・`outbox.ts`・`dailyMerges.ts`・`noteSendEvents.ts`・型）がまだ残っているので、読む側のフォルダだけに絞ります。テストは型の確認と `vitest` で見ます。

```
# Step 3
git grep -nE "lastMerge|saved\.queued|seenMergeSeq|DailyMergeNotice" -- shared/src/hooks shared/src/components shared/src/context web/src

# Step 4
git grep -nE "createdOffline|offlineReason|isNoteKeptOffline|notesWritesBlockedOffline|NoteWriteBlockedError|subscribeNoteConflicts|raiseConflict|OutboxNoticeHost|useOnlineStatus|offlineLocked|unsentLocked|offlineEmpty|separateNote" -- shared/src/hooks shared/src/components shared/src/context web/src

# Step 5
git grep -nE "getOutboxCounts|subscribeOutbox|readFailedOutboxCopy|removeFailedOutboxEntries|signOutPromptPending|failedCopy|outboxPending" -- shared/src/hooks shared/src/components shared/src/context web/src

# Step 6
git ls-files shared web | grep -E "offlineDataService|offlineDaily|offlineNotes|noteSendEvents|dailyMerges"

# Step 8
git grep -nE "outbox|Outbox|classifySendFailure|OutboxSendError|isOfflineFailure|createTodoIfAbsent|createNoteIfAbsent|saveDailyIfUnchanged|sendNoteBody|removeTodoMetaIfOrphan|DailySaveAnswer" -- shared/src web/src shared/tests web/tests

# Step 10
git grep -nE "readOfflineEntry|offlineSession|readStoredOwnerId|readStoredSession|hasPersistedSnapshots|setSessionUnreachable|SESSION_GATE_OFFLINE_MS|OFFLINE_READ_TIMEOUT_MS|requestPersistentStorage" -- shared/src web/src shared/tests web/tests
```

## 完了条件の語の一覧（言い換えで抜けない）

対象は `shared/src web/src shared/tests web/tests` に限ります。`.claude/comm/outbox`（チャット間の連絡）は、このパスの外にあるため数えません。Issue の完了条件は 3 語（`outbox`・`createOfflineDataService`・`PinnedNotesReadAhead`）だけで、`OutboxSendError` のような別の名前で箱の口が残っても通ってしまいます。次の一覧が 0 行であることを完了の条件にします。

```
git grep -nE "outbox|Outbox|createOfflineDataService|PinnedNotesReadAhead|OutboxSendError|classifySendFailure|isOfflineFailure|createdOffline|offlineReason|createTodoIfAbsent|createNoteIfAbsent|saveDailyIfUnchanged|sendNoteBody|removeTodoMetaIfOrphan|DailySaveAnswer|dailyMerge|DailyMerge|lastMerge|noteSendEvents|subscribeNoteConflicts|reportNoteSeparated|readOfflineEntry|readStoredOwnerId|readStoredSession|offlineSession|syncPinnedNoteBodies|hydrateNoteBodies|forgetStoredNoteBodies|PersistedNoteBod|NOTE_BODY_STORE|PINNED_BODY|hasPersistedSnapshots|OFFLINE_READ_TIMEOUT_MS|SESSION_GATE_OFFLINE_MS|setSessionUnreachable|requestPersistentStorage|patchDomainSnapshot|isNoteKeptOffline|notesWritesBlockedOffline|NoteWriteBlockedError|offlineLocked|offlineEmpty|unsentLocked|signOutPromptPending|separateNote|failedCopy|saved\.queued|\"queued\"|queued\?: true" -- shared/src web/src shared/tests web/tests
```

変数名を言い換えて残す書き換えは、この一覧に無い名前で起きます。次の 2 つで補います。

- `git ls-files shared web | grep -E "outbox|offlineDataService|offlineDaily|offlineNotes|offlineSession|PinnedNotesReadAhead|noteSendEvents|dailyMerges|OutboxNoticeHost|DailyMergeNotice"` が 0 行。
- `git grep -nE "isOffline|offline|Offline" -- shared/src web/src` の出力を読み、残った箇所が下の「残すもの」に当たることを、PR 本文の「確かめたこと」に書く。

### `persistentCache.ts` に残す名前

`git grep -nE "^export " -- shared/src/state/persistentCache.ts` の出力が、次の名前だけです。

- `CACHE_SCHEMA_VERSION`
- `PersistedSnapshot`（型）
- `cacheDbName`
- `readPersistedSnapshots`
- `writePersistedSnapshots`
- `deletePersistedSnapshot`
- `deletePersistentCache`

### 残すもの（圏外に関わるが消さない）

- `connectivity.ts` の `isOffline`・`subscribeConnectivity`・`isBrowserOffline`
- `connectionNotice.ts` の帯の出し分けと、`offline.unstable` の文言
- `useDomainLoad.ts` の、圏外のあいだ読みを止めて回線が戻ったら読み直す動き（#2329。一覧のスナップショットのカーソルを守ります）
- `domainSnapshotStore.ts` の一覧の保存と復元
- `noteBodyStore.ts` のメモリの LRU

## Acceptance Criteria (機械検証可能)

- [x] 上の「完了条件の語の一覧」の `git grep` が 0 行
- [x] 上の `git ls-files` の確認が 0 行
- [x] `persistentCache.ts` の export が「残す名前」の 7 つだけ
- [x] 各 Step の終わりの型の確認（shared・web の `tsc -b` と `typecheck:tests`）が exit 0。PR 本文の表に Step ごとの終了コードを書く
- [x] `node scripts/local-ci.mjs` が exit 0
- [x] 新しいテストが緑。`shared/tests/dataServiceFactoryWriteFailure.test.ts` の 4 件（Todo・デイリー・ノートの新規・ノートの本文）、`shared/tests/todoTreePersistSettled.test.tsx` の Todo の失敗の 1 件、`shared/tests/bodySyncSession.test.tsx` の本文の失敗の 1 件です
- [x] 既存のテストが次を固定している。ノートの新規作成の失敗は `shared/tests/notesUnifiedCRUD.test.ts` の `reports a refused create`、デイリーの失敗は `shared/tests/dailiesUpsertPromise.test.tsx` の `resolves with null instead of rejecting when the write fails` と `web/tests/dailySaveNotice.test.tsx`
- [x] `dataServiceFactoryWriteFailure.test.ts` の 4 件が、Step 2 の前の状態では赤だった記録が、PR 本文にある
- [x] `git diff --stat origin/main..HEAD -- supabase` が空
- [x] 削除行の合計が 6,000 行以上。下限の根拠は、洗い出しで消すと決まっているファイルだけの行数（本体 2,713 行、テスト 4,407 行）です
- [ ] 追加行の合計が、テストと `.claude/` の文書を除いて 150 行以内。根拠は、移すだけの `sessionRead.ts`（約 25 行）、縮める `OfflineBanner.tsx`（約 40 行）、`App.tsx` の再配線（約 30 行）、型と文言の置き換え（約 30 行）の足し合わせに、余裕を持たせた値です。超えたら、Scope 逸脱を疑って理由を PR 本文に書きます。**満たしていません**: 198 行です。理由は PR #3226 の本文にあります
- [ ] 追加するテストが 400 行以内（新しい 6 件と準備）。超えたら、準備を `shared/tests/helpers/` に寄せます。**満たしていません**: 510 行です。理由は PR #3226 の本文にあります
- [ ] Gate の確認 1 と 2 が、merge の直前に条件を満たす。**確認 1 は書式どおりではありません**: Issue に 3 行は書かれず、こうだいさんが 2026-12-28 に、merge の前にチャットで「確認し問題ない」、配布の前に選択式の質問で「3 端末とも確認済み」と答えました。確認 2（`merge:hold` が無い）は満たしました
- [x] 完了・退役時: この計画書と per-chat memory の Status を更新した（記録は chat-main が行う）

追加行と削除行は、`git diff --numstat origin/main..HEAD | awk '{a+=$1; d+=$2} END {print a, d}'` で数えます。テストと文書を除く追加行は、`-- . ':!shared/tests' ':!web/tests' ':!.claude'` を足して数えます。

AC を満たせない見込みになったら、自己免除せず、方針「実装中スコープ凍結」に従います。

## Gate（merge の前の機械の確認）

merge の担当（chat-main と `merge-round`）は、merge の直前に次の 2 つを打ち、どちらも条件を満たすときだけ merge します。

**確認 1。** 送信待ちが 0 の確認が 3 端末ぶんあること。3 行の出力がすべて 1 以上です。

```
for d in "Mac のブラウザ" "iPhone のブラウザ" "Desktop"; do
  gh -R sunbreak-pro/life-editor issue view 2762 --json comments --jq '[.comments[].body] | join("\n")' | grep -cE "^送信待ち 0 確認: ${d} [0-9]{4}-[0-9]{2}-[0-9]{2}"
done
```

**確認 2。** PR に `merge:hold` が付いていないこと。出力が 0 です。

```
gh -R sunbreak-pro/life-editor pr view <PR の番号> --json labels --jq '[.labels[].name] | map(select(. == "merge:hold")) | length'
```

`merge:hold` を外すのは、確認 1 の 3 つが揃い、Step 14 の結果が Issue にあるのを確かめた chat-main です。実装役は外しません。書式の行は、こうだいさんが書きます。日付を入れるのは、merge の担当が確認の古さを読むためです。

## こうだいさんの作業（端末の送信待ちが 0 であることを確かめる）

Mac のブラウザ・iPhone のブラウザ・Desktop のそれぞれで、次を 1 台ずつ行います。確認は、いま公開されている版（箱を流す版）で行います。この版は、開いた直後に箱を読んで送るので、回線のある状態で開けば、残りを送り切れます。

1. 回線のある状態で、普段使うアカウントでサインインして開きます。開いたまま、約 1 分待ちます。起動直後に、箱を読んで送るためです。
2. 画面の最上部の帯を見ます。次の 2 つの文のどちらも出ていなければ、箱は空です。
   - 青い帯「送信待ちの変更が n 件あります。」（まだ送れていない書き込みの件数です）
   - 赤い帯「送信できなかった変更が n 件あります。本文をコピーして残してください。」（サーバーが拒否して、箱の別のストアへ移った本文の件数です）
3. 青い帯が出ているときは、開いたまま回線を保ち、帯が消えるまで待ちます。消えたら、再読み込みして、もう一度 2 を見ます。
4. 赤い帯が出ているときは、帯の「本文をコピー」を押し、コピーした本文を消えない場所（ノートなど）に貼って残します。そのあとに「この端末から削除」を押します。自動でコピーできなかったときは、帯に出る本文を手で選んでコピーします。
5. Mac のブラウザと Desktop だけは、2 つ目の確認ができます。サイドバーの下の、メールアドレスの近くにある「サインアウト」を押し、出てくる小窓の文を読みます。「送信待ちの変更が n 件あります。」と出れば、箱は空ではありません。**文が通常の「サインアウトしますか？」なら空です。どちらでも、必ず「キャンセル」を押します（サインアウトしません）。** iPhone の幅の画面には、この小窓が出ません。
6. **設定画面の「サインアウト」は押しません。** 送信待ちが 0 のときは、確認の小窓を出さずに、そのままサインアウトします。
7. Mac のブラウザと Desktop は、開発者ツールを開けるなら、さらに確かめられます。「Application」→「IndexedDB」→ `life-editor-outbox:<userId>` を開き、ストア `outbox` と `failed` の件数が 0 であれば、箱は空です。iPhone には開発者ツールが無いので、2 の帯だけで判断します。
8. 3 端末の結果を、Issue #2762 のコメントに、1 端末 1 行で次の書式で書きます。日付は確認した日です。

```
送信待ち 0 確認: Mac のブラウザ 2026-12-26
送信待ち 0 確認: iPhone のブラウザ 2026-12-26
送信待ち 0 確認: Desktop 2026-12-26
```

注意が 4 つあります。

- 帯の件数は、サインインしているアカウントの箱だけです。端末で別のアカウントを使ったことがあれば、そのアカウントでもサインインして確かめます。
- iPhone で「ホーム画面に追加」したアプリと、Safari のタブは、保存先が別です。普段使うほうで確かめ、両方使っていれば両方で確かめます。
- 確認のあとに、同じ端末で電波の弱い所で編集すると、その書き込みが箱に入ります。merge の日に近いところで確認し、新しい版へ更新するまでは、電波の弱い所での編集を避けます。
- 確かめられない端末があるときは、その端末と理由を Issue に書いてください。箱の DB は消さずに残すので、あとから取り出す道は残ります（merge 前の commit の版を起動します）。

## 実ブラウザの確認（Step 14。chat-main が行う）

実装役は実ブラウザを使いません（`issue-workflow.md` の決まり）。chat-main が、PR のブランチを worktree の vite で起動して確かめます。env は main の値を環境変数で渡します。回線を切るには、開発者ツールの「Network」を「Offline」にします。電波が弱い状態は「Slow 3G」で作ります。4 つの書き込みの入口は別々の経路なので、1 つだけ見て通ったことにしません。

書き込みの種類ごとの 4 項目です。

1. **Todo の新規作成**: 回線を切って Todo を 1 件足し、5 秒待ちます。期待は 4 つです。送信待ちの青い帯が出ない。帯が「接続がありません。」を出す。開発者ツールの IndexedDB に `life-editor-outbox:` の DB が作られない。回線を戻して再読み込みしたとき、サーバーに無い Todo が勝手に現れない（送り直されない）。
2. **デイリーの本文**: 回線を切って、今日のデイリーに文字を打ちます。期待は 4 つです。青い帯が出ない。保存の失敗の知らせ（`useDailySaveNotice`。#3071）が出る。IndexedDB に箱の DB が作られない。回線を戻して再読み込みしたあと、打った文字がサーバーに無いまま残り、送り直されない。
3. **ノートの新規作成**: 回線を切ってノートを 1 件足します。期待は 3 つです。「オフラインで作成」の印が行に付かない。書き込みの失敗の知らせ（`reports a refused create` と同じ経路）が出る。箱の DB が作られない。
4. **ノートの本文**: 回線を切って、ピン留めしたノートと、していないノートの本文を、それぞれ編集します。期待は 3 つです。どちらも箱に入らない。書いた本文が画面に残り、保存の失敗が知らされる（`useBodySyncSession` の `onError` の経路）。回線を戻したとき、勝手に送られない。

あわせて 3 項目です。

5. **帯**: 回線を切って 5 秒待つと、帯が「接続がありません。」だけを出します（件数もコピーのボタンも無い）。回線を戻すと帯が消え、画面が回線の戻りで読み直されます（#2329）。
6. **再読み込みの直後**: 回線のある状態で再読み込みして、前回の一覧が最初の 1 フレームで出ます（骨組みの表示にならない）。
7. **圏外で開く**: 回線を切った状態で再読み込みして、どの画面が出るかを Issue に書きます。期待はサインイン画面か読み込み中の表示で、前回のデータの画面ではありません（仮定）。回線を戻すと、30 秒以内か online のイベントで、アプリの画面へ移ります。

通信の失敗の見え方は、これまでと変わります。電波が弱いだけの失敗が、箱に入らず、通常の書き込みの失敗として画面に出ます。#2929 の再現の条件が変わるため、項目 2 の結果を #2929 にも写します。Todo の失敗は、`useTodoTreeAPI.ts` の `persistError` が画面に出ない作り（#1682 のコメント）なので、画面に出る表示は帯と、元に戻す操作の知らせだけです。表示の文言は、実機で読んで Issue に写します。

## 文書の直し（機能の記述に当たるものだけ）

- `.claude/docs/vision/core.md:9` と `:77`: 「2026-10-21 に一部オフライン対応へ再転換した。圏外では前回までのデータを見られ、Daily・Todo の追加・Note の一部を書ける」の部分を、「2026-11-16 に圏外の読み書きを消した。いまは再読み込みを速くする一覧の保存だけが残る」に直し、決定の記録（`decisions/2026-11-16-remove-offline-read-write.md`）を指します。
- `.claude/docs/design/prototype/01-screens.md:36`: オフラインの帯の文を「接続がありません。」に直します。`:37` の「送信待ち」の帯の項目を消します。`:57` のサインアウトの小窓の「送信待ちの変更があるときは、文が長い注意に変わります」を消します。
- `.claude/docs/design/prototype/02-interactions.md:21`: 帯の切り替えから「送信待ち / 送信の失敗」を外し、「アプリの更新」だけにします。
- `.claude/scripts/lane-ownership.json`: Step 11 のとおりです。
- 決定の記録の `implemented-by` は、merge のあとに chat-main が書きます（実装役は `.claude/decisions/` を触りません）。
- `.claude/docs/vision/plans/2026-10-21-offline-cache.md` は、別の PR が archive へ移すので、この計画書では触りません。

## 実装の進め方

- worktree は `C:/Users/user/orca/workspaces/life-editor/wf-2762` です。ブランチは `claude/remove-offline-rw-2762` で、`origin/main` から切ってあります。`.claude/comm/.session-branch` に同じ名前を書いてあり、`.session-name` には `wf-2762` を書きます。main の checkout（`C:/Users/user/orca/life-editor`）ではブランチを切り替えません。
- PR は 1 本です。本文は `Refs #2762` で、`Closes`・`Fixes`・`Resolves` は使いません。merge で Issue が勝手に close されると、実ブラウザの確認と端末の確認が残っていても、終わったように見えるためです。
- Step ごとに commit します。題は `<type>(<area>): <subject> (refs #2762)` の英語で、`git commit --cleanup=verbatim -F <file>` を使い、本文の行を `#` で始めません。
- テストは触ったパッケージだけで回します（shared と web の書き方は `test-writing` スキル）。全体の確認（`scripts/local-ci.mjs`）は Step 12 で 1 回回します。Bash で終了コードを `cmd | tail` から取りません。
- `.claude/memory/`・`.claude/history/`・`.claude/comm/`・`.claude/decisions/` は、実装の PR に載せません。
- PR 本文の「確かめたこと / 確かめていないこと」には、実ブラウザ待ち（Step 14）と端末の確認待ち（Step 13）を書きます。「読む順」は、`dataServiceFactory.ts`、`SyncContext.tsx`、`OfflineBanner.tsx`、`App.tsx`、新しいテストの順です。
- #2929 の着手は、この PR の merge のあとにします。`DailyView.tsx` と `useBodySyncSession.ts` が重なり、箱の経路が消えたあとのほうが調べる範囲が狭いためです。

## Risks / Known Issues 参照

- **端末の箱の書き込みが失われる。** 「端末の箱に関する手当て」と Gate で対処します。確かめた端末の外（使っていない端末・別のアカウント）は確認できません。
- **圏外で開いたときの画面が変わる。** 前回のデータが見える画面から、サインイン画面か読み込み中の表示になります。サインイン画面が続くと使う人が困るので、実ブラウザの項目 7 で確かめて Issue に書きます。
- **圏外のあいだのノートの題・ピン・削除が、先回りの断りから通信の失敗に変わる。** 押せるが失敗する、という見え方になります。
- **電波が弱い失敗の見え方。** 実ブラウザの確認のとおりです。
- **`CACHE_SCHEMA_VERSION` の据え置き。** 古い端末に残る `noteBodies` のストアは、サインアウトの DB の削除まで残ります。ピン留めしたノートの本文が端末に残り続けるので、端末の紛失を心配するなら、サインアウトで消えることを知っておいてください。
- **`SupabaseNotesUnifiedBodySave.ts` の `OutboxSendError` は通常の保存の中にある。** `Error` への置き換えで失われるのは `status` と `code` で、読む呼び手が無いことを Step 7 で確かめます。
- `noteBodyStore.ts`・`useNoteHydrationLedger.ts`・`domainSnapshotStore.ts` は、層の境目がファイルの中にあります。Step 9 で呼び手を数えてから外します。メモリの LRU は #1407 の機能で、この Issue の対象ではありません。
- `web/tests/pwaConfig.test.ts` と `signOutFailureNotice.test.tsx` は、文面とソース文字列の形を数えます。縮めると落ちるので、期待を新しい形に直します。
- 直近の main でも `web/src/notes/**` の PR が続いています。Step 1 の `scope-overlap` と、merge 前の `git fetch` と取り込みで重なりを避けます。
- known-issues の該当: 「Merge before db push」と「Migration PR merge needs user command」は、マイグレーションを足さないため該当しません。「Stacked branch squash phantom conflict」と「Green PRs break main when paired」は、merge 前の main の取り込みで確かめます。

## 確かめていないこと（着手時に潰す）

- 各端末の送信待ちの有無（端末の IndexedDB は読めません）。
- Desktop が、web と同じ帯とサインアウトの小窓を使うか。
- 開いて約 1 分で、箱を流す版が帯を確実に更新するか（件数は流す処理の中で更新されます）。
- `dataServiceFactoryWriteFailure.test.ts` の偽物が、`createSupabaseDataService` を差し替える形で書けるか（`dataServiceRouting.test.ts` は `supabaseClient` を差し替えています）。
- `NoteWriteBlockedError` と `useOnlineStatus` の呼び手が、grep の当たりの外に無いか。
- `web/tests` と `shared/tests` に、語に当たらずに箱の挙動を固定しているテストが無いか（Step ごとの `vitest` で分かります）。
- `en.json` のキーの並びが `ja.json` と同じか。
- `docs-lint` の担当表の検査は、共通の道具の無い CI では飛ばされます。手元の `local-ci.mjs` では回ります。
- 削除 6,000 行以上と追加 150 行以内の数は、洗い出しからの見積りです。外れたら理由を書いて直します。

## References

- Issue #2762、親 #2716、依存 #2757・#2760・#2761（着地済み）、PR #2785（`deleteOutbox` の呼び手を消した）、関連 #2335・#2336・#2337・#2334・#2331・#2329・#1407・#2929・#3071
- `.claude/decisions/2026-11-16-remove-offline-read-write.md`
- `.claude/docs/vision/plans/2026-10-21-offline-cache.md`（別の PR が archive へ移す）
- `.claude/rules/human-in-the-loop.md`、`.claude/issue-workflow.md`
- related skills: `test-writing`、`worktree-policy`、`session-verifier`

## Worklog

完了時に、乖離レビュー 3 行（スコープ逸脱の有無・AC 免除の有無・途中の判断の行き先）を書いて archive へ移します。

- 2026-12-25 Step 1 と Step 2 を終えました。Step 1 の scope-overlap は、merge 済みのブランチを開いた worktree の見かけの BLOCK 1 件だけでした。Step 2 の新しいテスト 4 件は、変える前の状態で 4 件とも赤でした。
- 2026-12-25 Step 3 を終えました。計画書の挙げたテストに加えて、DailyView の保留の保存を見ていた 2 件と、hook の lastMerge を読んでいた offlineDaily.test.tsx の 1 件も外しました。
- 2026-12-25 Step 4 を終えました。NoteRenameField の disabled と NoteDetailPanel の読み取り専用の題も、呼び手が無くなったので外しました。Step 3 で回し漏れた offlineDataService.test.tsx の 2 件（hook の queued の扱いを見ていたもの）と、connectItemMenu.test.tsx の圏外の 1 件も、この commit で外しました。
- 2026-12-25 Step 5 を終えました。読み手が無くなった `offline.dailyMerged` も ja と en から外しました。`signOutFailureNotice.test.tsx` の `PinnedNotesReadAhead` の配置の 1 件は、配置を消す Step 9 で直します。設定画面のサインアウトは確認を出さずにそのまま進みます（件数が 0 のときの今の動きと同じです）。
- 2026-12-25 Step 6 を終えました。Step 6 のファイルの確認は 0 行です。
- 2026-12-25 Step 7 を終えました。`OutboxSendError` の `status` と `code` を読む呼び手は `outbox.ts` だけだったので、`SupabaseNotesUnifiedBodySave.ts` の 5 か所を `Error` に置き換えました。`dataServiceFactoryWriteFailure.test.ts` の `"queued"` を見る 1 行は、`syncTodoTree` の戻り値が `void` になり、直前の reject の確認と同じことを見るだけになったので外しました。
- 2026-12-25 Step 8 を終えました。Step 8 の語の確認は 0 件です。`dataServiceFactoryWriteFailure.test.ts` は箱の DB の名前を書かず、一覧の保存の DB 以外の DB が端末に無いことを確かめる形に直しました（完了条件の語の一覧が `shared/tests` の `outbox` を 0 件と求めるためです）。この時点で shared と web のテストは全部緑です。
- 2026-12-25 Step 9 を終えました。呼び手が `PinnedNotesReadAhead` だけだった `isDomainSnapshotRead` も消しました。サインアウトでメモリの本文を消す動き（#2334 で足されたもの）は、`forgetDomainSnapshots` から `clearNoteBodies` を呼ぶ形で残し、`noteBodyCache.test.tsx` に 1 件足しました。`persistentCache.ts` の export には、Step 10 で消す 3 つ（`hasPersistedSnapshots`・`OFFLINE_READ_TIMEOUT_MS`・`requestPersistentStorage`）がまだ残ります。
- 2026-12-25 Step 10 を終えました。Step 10 の語の確認は 0 件で、`persistentCache.ts` の export は「残す名前」の 7 つだけです。`appOfflineEntry.test.tsx` は消し、残る振る舞い（圏外ではサインイン画面を出す・30 秒ごとと online で聞き直す・SIGNED_OUT の後の答えを捨てる・パスワード再設定の印）を、新しい `web/tests/appSessionGate.test.tsx` の 11 件で固定しました。`offlineSession.test.ts` の `readSession` と `signOut` と `authStorageKey` の件は、`shared/tests/sessionRead.test.ts` に移しました。`setSessionUnreachable` で圏外を作っていた 5 つのテストは、`navigator.onLine` と online・offline のイベントで作る形に直しました。
- 2026-12-25 Step 11 を終えました。`docs-lint` は exit 0 です。担当表から 3 つの glob を外し、`core.md`・`01-screens.md`・`02-interactions.md` を直しました。`01-screens.md` は、計画書の挙げた行に加えて、消えた「送信の失敗」の帯の行も消しました。`useTodoTreeAPI.ts` の先頭のコメントから、圏外で足した Todo を後で流す話を外しました。この時点で、完了条件の語の一覧と `git ls-files` の確認は 0 行で、shared と web のテストは全部緑です。
- 2026-12-28 PR #3226 を main に入れ（`f346b716`）、続けて PR #3231（`ce85136e`）と PR #3232（`909317bb`）を入れました。main `909317bb` を公開 Web に配り（Cloudflare の版 `cc3b2587`）、本番の画面で帯と保存の失敗の知らせ 2 つを見て、#2762 #3227 #3228 を閉じました。完了条件の語の一覧と `git ls-files` の確認は、main で打ち直して 0 行です。

乖離レビュー:

1. スコープ逸脱: ありません。計画書に無い動き 3 つ（パスワード再設定の印・圏外で開いたときの待ち時間・サインアウトでメモリの本文を消す動き）は、PR #3226 の本文に書いてあります。
2. AC 免除: 追加行の目安 2 つ（150 行と 400 行）を超えました（198 行と 510 行）。Gate の確認 1 は、Issue の 3 行の代わりに、チャットでの回答で進めました。
3. 途中の判断の行き先: 知らせが出ない 2 つの書き込みは #3227 と #3228 で直しました。残る 2 つの場合は起票しないと決めました（`decisions/2026-12-25-skip-issues-for-two-notice-gaps.md`）。呼び手の無くなった DB の関数 `upsert_daily_content` を消すかは未決で、`memory/chat-main.md` にあります。
