# DB Conventions — Life Editor (Post-Data-Unification era)

> Supabase Postgres + RLS + Realtime 上で動く `items_meta + <role>_payload` 2 行分割モデル用の規約集。
> 設計原則（なぜ）と遵守ルール（どう書くか）の両方を保持する。実装コードの規約部分は CLAUDE.md §4 / §6 の SSOT 章からもリンクされる。

> 📦 **旧 Tauri SQLite + Cloud D1 時代の §1-§9 規約は [`.claude/archive/db-conventions-tauri-era.md`](../../archive/db-conventions-tauri-era.md) に移管済（main `1cfdc62`）**。Tauri ランタイムは Phase 2 で停止済で、現行 `shared/` + `supabase/` コードに対しては適用されない。歴史的経緯の参照のみに留める。
>
> 本ファイル (v2) は Data Unification (DU-A 〜 DU-F) で発見された規約を蓄積する位置づけ（DU 系レーンは完了済み。新規約は §11 以降に追記する）。章番号 §10 は DU-B-6 で確立済の知見を維持するため温存（plan / known-issues から `§10.X` でリンクされている）。

---

## 10. Payload Mapper 規約（Data Unification 後 / Postgres + RLS 系）

> 注: 旧 Tauri 時代の「全テーブルに version カラム」は遺物で未使用。LWW cursor は `items_meta.updated_at` が正（CLAUDE.md §3.3）。
>
> 適用対象: `shared/src/services/*Mapper.ts` + `supabase/migrations/0008+` で導入された `items_meta + <role>_payload` 2 行分割モデル。DU-B (Todos) で確立した規約を、DU-C/D/E/F に向けて先に固定する。

### 10.1 2 行分割マッピング（全 role 共通）

`tasks` / `notes` / `dailies` / `routines` / `events` / `goals`（0034 で追加 = §15）/ `tables`（0040 で追加 = §16。#2761 からコードは読み書きしない）のすべての role で、TS の 1 ドメイン型は **`items_meta` 1 行 + `<role>_payload` 1 行**にマップされる。mapper は次の 3 関数だけで構成し、I/O は一切持たない（`@supabase/supabase-js` 依存ゼロ）:

- `rowsToType(meta, payload): Type` — SELECT した 2 行 → TS 型
- `typeToRows(node, userId): { meta, payload }` — TS 型 → 2 行（INSERT 用）
- `typeUpdatesToPatches(updates, userId, now): { metaPatch, payloadPatch }` — Partial 更新

実装例: `shared/src/services/todoMapper.ts`（DU-B-2 で確立）。

### 10.2 DB-Q2: `updated_at` bump は mapper の責務

`items_meta.updated_at` は Cloud Sync の LWW cursor（`<role>_payload` には `updated_at` 列を持たせない＝単一所有）。**payload 単独更新でも必ず `items_meta.updated_at` を bump する**。`typeUpdatesToPatches` は `metaPatch.updated_at = now` を**無条件**注入する設計にする（`now` は呼び出し側から注入 → mapper の純粋性 + テスト可能性）。

**UPSERT 経路の落とし穴**: `typeToRows` の `metaInsertRow` は `updated_at` を含めない（DB DEFAULT `now()` 任せ）。これは fresh INSERT 専用の前提で、PostgREST `.upsert()` が既存行に当たって UPDATE に転じる経路では UPDATE-side trigger が無いため `updated_at` が古いまま残る。`syncTodoTree` 系の bulk upsert では caller 側で `{ ...meta, updated_at: now }` を spread して bump を強制する（`SupabaseDataService.syncTodoTree` 参照）。

### 10.3 Generated 列の書き込み禁止

`<role>_payload.parent_item_role` は `generated always as ('<role>') stored` で固定値を持つ生成列。PG は INSERT/UPDATE に値を指定すると SQLSTATE 42601 で reject する。Write 用型（例: `TasksPayloadWriteRow = Omit<TasksPayloadRow, "parent_item_role">`）で**型レベルから除外**し、ランタイムでも mapper の `todoNodeToRows().payload` が `hasOwnProperty("parent_item_role") === false` になることをテストで確認する（`shared/tests/todoMapper.test.ts` 参照）。

### 10.4 同 role 内親子の DB-level 強制（composite FK）

`items_meta.(id, role)` を UNIQUE にし、`<role>_payload` 側で `(parent_item_id, parent_item_role)` の composite FK を `items_meta(id, role)` に張ることで「親は同 role のみ」を物理的に保証する（cross-role parent を不可能化）。FK の `ON DELETE` 動作:

- `ON DELETE CASCADE` (`tasks_payload.item_id -> items_meta.id`): meta hard-delete で payload も自動消去
- `ON DELETE NO ACTION` (`tasks_payload.(parent_item_id, parent_item_role) -> items_meta(id, role)`): 子がいる親の DELETE は PG が拒否 → caller 側で**子から先に DELETE** する descendants-first ordering が必須。SET NULL は generated 列の制約と衝突するため使えない（known-issue 021 参照）

### 10.5 R2 orphan recovery（hard delete on payload INSERT failure）

`createX` メソッドは `items_meta` INSERT 成功後に `<role>_payload` INSERT を別ステートメントで投げる（PostgREST にトランザクションが無いため）。payload INSERT 失敗時は try/catch で `items_meta` を **hard delete**（soft-delete ではない — 他デバイスの TrashView を汚染しないため）。catch 内 delete もまた失敗するケース（NW 断線等）は、別途運用の R2 検出 SQL でスイープする:

```sql
-- R2: 孤児 items_meta (meta あり payload なし)
select m.id, m.role, m.created_at
from items_meta m
left join tasks_payload p on p.item_id = m.id and m.role = 'task'
where m.role = 'task' and p.item_id is null;
-- expected: 0 rows
```

`fetchX` 系の SELECT は payload が無い meta 行を silent skip して UI に出さない（防御的）。

**逆向きの残骸（#625 Event↔Todo 変換）**: role 付け替えは「新 payload UPSERT → `items_meta.role` UPDATE → 旧 payload DELETE」の順で走る（`SupabaseItemConversionService`）。孤児 meta を絶対に作らない代わりに、最後の DELETE が落ちると **role と一致しない payload 行**が残る。読み取りは role で絞ってから join するので UI からは完全に不可視・無害（meta の hard delete で CASCADE 消滅する）が、放置量は把握しておきたいので検出クエリを持つ:

> **「無害」は 2026-08-28 に条件付きから無条件になった**（#1140）。それまでは 1 本だけ悪用経路があり、`convertEventToRoutine` の seed meta bump が 0 行ヒットを検査していなかったため、role='task' に化けた行の events_payload 残骸へルーチンを繋げてしまえた。繋がると 0011 composite FK（NO ACTION）が purge を永久に拒否する。bump が行数を読み戻すようになって塞がった経路なので、**この残骸に role を見ずに書き込む新しい経路を足さないこと**。

```sql
-- #625: role と一致しない payload 行（変換の中断残骸）
select p.item_id, m.role from tasks_payload  p join items_meta m on m.id = p.item_id where m.role <> 'task';
select p.item_id, m.role from events_payload p join items_meta m on m.id = p.item_id where m.role <> 'event';
-- expected: 0 rows
```

### 10.6 DU-B 確定 3 件サマリ

| ID    | 確定事項                                                                                                                                       |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| DB-Q1 | createX で payload INSERT 失敗時は items_meta を **hard delete**（孤児防止 / sync 汚染防止）                                                   |
| DB-Q2 | `updated_at` bump は mapper の `typeUpdatesToPatches` で無条件注入。UPSERT 経路は caller 側 spread 補完が必須                                  |
| DB-Q3 | composite FK は `ON DELETE NO ACTION`。`permanentDeleteX` は live + trashed 全 pool で descendants を集め、深さ降順 (子→親) で 1 件ずつ DELETE |

### 10.7 events_payload 案 A 完成（DU-C-1 / 0011）

`events_payload` に対する 2-row 化 + 同期 trigger 構成（案 A）が DU-C-1 (`supabase/migrations/0011_du_c_events_payload_fk.sql`) で完成。

- **composite FK**: `(routine_item_id, routine_item_role)` → `items_meta(id, role)` を `routine_item_role text GENERATED ALWAYS AS ('routine') STORED` 列で実現。`routine_item_id` が指せるのは `role='routine'` の items_meta のみ。`ON DELETE NO ACTION`（KI-021 generated 列に SET NULL/CASCADE 不可）。
- **同期トリガ 2 種**:
  - `trg_sync_event_deleted_cache` (AFTER UPDATE OF is_deleted, 0008 既存): items_meta の `is_deleted` 変化を `events_payload.is_deleted_cache` に伝播。Issue 011 partial UNIQUE フィルタ用ミラーを維持。
  - `trg_events_payload_init_cache` (BEFORE INSERT, 0011 新規): items_meta から現在の is_deleted を読んで cache 初期化。「soft-delete 済 items_meta → 後から events_payload INSERT」の保険。
- **Routine→Event cascade はアプリ層責務**: trigger は events_payload.item_id 単位でしかミラーしない。Routine soft-delete → 由来 events 全体の soft-delete は `SupabaseRoutinesService.softDeleteRoutine` が events_payload WHERE routine_item_id=X の items_meta を `.in()` で一括 UPDATE。戻り値 `{ deletedScheduleItemIds }` で UI が in-memory 同期。

### 10.8 bulkCreate の冪等化戦略（partial UNIQUE 系）

partial UNIQUE 制約 (`uq_events_payload_routine_date` 等) を持つ relation/event テーブルへの bulk INSERT は、**事前 SELECT でアプリ層 dedup してから素の INSERT を撃つ**。

- **`upsert(rows, { onConflict, ignoreDuplicates: true })` は使えない**（2026-08-16 に #897 で実測・旧記述を訂正）: PG の `ON CONFLICT` は partial unique index を狙えるが、**index の WHERE 述語を渡す必要がある**（planner が「その index が新しい行を覆う」ことを証明できないため）。Supabase JS の `onConflict` は PostgREST に**列名リストしか送れない**ので述語を渡す口が無く、PG は 400 `there is no unique or exclusion constraint matching the ON CONFLICT specification` で拒否する。非 partial な UNIQUE を足せば通るが、それは「soft-delete 後に同じ (routine, date) を作り直せる」という設計を壊すので採らない
- 手順: ① 投入予定の (routine_item_ids, source_dates) について**既存の live ペアを事前 SELECT** ② 衝突する行を落とす（silent idempotent skip）③ items_meta → events_payload の順に素の INSERT を 2 本
- 対象: `events_payload` の `(routine_item_id, source_date) WHERE routine_item_id IS NOT NULL AND is_deleted_cache = false`
- ⚠️ `source_date` は generator 経路でのみ populate (routine_item_id 非 null の時 `start_at` から patch)。手動 event は source_date=null で partial UNIQUE は発火しない
- ⚠️ **事前 SELECT の liveness フィルタは `is_deleted_cache = false` だけ**にする。`is_dismissed = false` を足すのは一見「絞り込みの強化」に見えるが、**ユーザーが skip した日を再生成させない唯一の担保がこれ**（dismissed なオカレンスも (routine, date) を占有している）
- ⚠️ レース窓: 事前 SELECT と INSERT の間に別パスが同じペアを入れると partial UNIQUE が 23505 を投げる → R2 cleanup（書いたばかりの items_meta を hard delete）にフォールバックする。**silent skip は throw しない**ので cleanup 対象外
- R2 cleanup: payload INSERT が例外 (NW / RLS / 23505) で throw した場合のみ、INSERT 済 items_meta 群を `.in("id", ids)` で hard delete (孤児防止)

### 10.9 差分の読み出し: `changed_at` と `items_meta_tombstones`（0045・#2333）

`items_meta.changed_at` は BEFORE INSERT OR UPDATE のトリガーが `clock_timestamp()` で書きます。`updated_at` は端末の時計で書かれるので、差分の基準にしません（LWW と版の比較は今までどおり `updated_at` です）。物理削除は AFTER DELETE のトリガーが `items_meta_tombstones` に残します。読み手は `shared/src/services/itemChanges.ts` で、対象は Daily・Notes・Todo です。

- **全件の読み出しは `changed_at` を選ばない**: web は merge で自動配布されるので、`db push` 前の本番でも一覧が動く必要があります。基準時刻は別の小さなクエリで取り、失敗したら全件読み出しのままにします。
- **基準時刻と一覧は同じ snapshot の枠に入れる**: 別々に保存すると、基準時刻だけが一覧より新しくなり、その間の変更を失います。基準時刻は全件読み出しの**前**に取り、行と削除記録の新しいほうを取ります。
- **payload だけを書くと `changed_at` は動かない**: §10.2 の bump を守っても、meta → payload の順の 2 リクエストのあいだに読むと古い payload を掴みます。そのため、この端末がその行の `changed_at` を初めて見てから、端末の時計で 15 秒たつまで読み直します。測るのは端末の時計どうしの差で、サーバーの時刻とは比べないので、端末の時計がずれていても長さは変わりません。payload がまだ無い行は、15 秒を過ぎても読み直しを続けます。§10.2 に反する経路は、前回の全件読み出しから 7 日たったときと起動 20 回に 1 回の全件読み出しで回収します。差分の読み出しではこの 7 日の起点が動かないので、毎日使う端末でも 7 日に 1 回は全件を読みます。
- **差分が 1 ページに収まらなければ全件を読む**: ページ送りは位置（offset）で進むので、読むあいだの書き込みで行がページの境目を越えると取りこぼします。基準時刻はその行より先へ進み、取り戻せません。行か削除記録が `POSTGREST_PAGE_SIZE` 件以上あるときは、その回を全件読み出しにします。
- **migration が無いと判断するのは 4 つのコードだけ**: `42703`・`42P01`・`PGRST204`・`PGRST205` のときだけ、そのセッションの差分を止めます。JWT の期限切れ（`PGRST301`）などは、その回だけ全件読み出しにします。
- **同じ id の作り直し**は、削除記録と生きている行を並べます。`changed_at` が `deleted_at` より新しければ行が勝ちます。作り直された行の `changed_at` は必ず同じ読み出しの範囲に入るので、変更の中に無い id は記録が勝ちます。端末の時計で書かれた一覧の `updatedAt` とは比べません。
- **`user_id` を持つ同期の帳簿で、アカウント削除の関数の対象に入っている**: 0045 は `delete_my_account()` の消す対象にもこの表を入れました（`items_meta` を消すと記録が書かれるので、順番は `items_meta` の後）。その関数は今は画面から呼びません（§18）。

### 10.10 予定の終了日: `events_payload.end_date`（0049・#3181）

日をまたぐ予定は、行を 1 つのまま、最後の日を `end_date`（text・`YYYY-MM-DD`）に持ちます。1 日ごとの行に分けるのは画面に出すときだけで、分けた行は保存しません（`shared/src/utils/scheduleSpan.ts`）。

- **NULL は 1 日の予定です。** 値の日も期間に含み、`end_time` はその日の時刻として読みます。1 日の予定の書き方は NULL だけで、開始日と同じ終了日は CHECK が断ります。1 日になるときは、書く側が NULL を入れます（`scheduleSpan.ts` の `laterEndDate`、MCP は `scheduleHandlers.ts` の `storedEndDate`）。
- **CHECK は 3 本です。** 日付の形（`events_payload_end_date_shape`）、`start_at` があって終了日がそれより後であること（`..._range`）、繰り返しの回（`routine_item_id` あり）は終了日を持たないこと（`..._one_off`）を見ます。
- **CHECK は UPDATE ごとに見るので、組になる列は 1 回の UPDATE で書きます。** 開始日を終了日以後へ動かすときは終了日も一緒に書きます。`routine_item_id` を入れるときは、同じ UPDATE で `end_date` を NULL にします。
- **日付で引く読み出しは「期間が重なるか」で絞ります。** 条件は `start_at <= 最後の日` と `start_at >= 最初の日 または end_date >= 最初の日` です。`.or()` は値を引用符で囲まずに送るので、日付の形を確かめてから組み立てます。0:00 ちょうどに終わる予定は最後の日に出さないので、取ったあとにもう一度絞ります（`scheduleItemOverlaps`、MCP は `mcp-server/src/utils/eventSpan.ts` の `eventOverlaps`）。

---

## 11. PostgREST list read のページ分割規約（#172）

PostgREST は全 SELECT をサーバ側 `max-rows`（Supabase 既定 1000）で**無音切り捨て**する（known-issue 012 と同型の failure shape）。全件系の list read は `shared/src/services/postgrestFetchAll.ts` の helper 経由で書く。

- **fetchAllPages**: 全件 read は `.order(一意カラム末尾)` + `.range()` の追い pull。末尾 order が一意でないとページ跨ぎで重複/取りこぼしが出る
- **fetchByIdChunks / forEachIdChunk**: `.in(col, ids)` の id リストは 200 件ずつに分割（URL 長 + max-rows の両対策）。write の部分適用は Realtime では自己修復しない（caller の retry / 冪等パッチ前提）
- **有界 read は適用不要**: 単一 item の join・1 routine のグループ所属など、入力で件数が構造的に抑えられる read はそのままでよい。ただし `.in().in()` の直積フィルタは「バッチで有界」に見えて既存行数でスケールするため対象（bulkCreate pre-check の実例）
- ⚠️ **運用注意**: Supabase 側で `db.max_rows` を `POSTGREST_PAGE_SIZE`（=1000）未満に下げると short-page 停止条件が壊れ、全 paginated read が再び無音切り捨てに戻る（012 再来）。max-rows を変更する場合は先に POSTGREST_PAGE_SIZE を追随させること

---

## 12. PostgREST 埋め込み join の FK 名指し規約（#365 / #431）

「関連テーブルの列を条件に使いたいだけ」の read は、埋め込み join でサーバ側に押し込むと 1 往復で済む。実例が `listAllTagAssignments`（`shared/src/services/SupabaseWikiTagsUnifiedService.ts:154-169`）で、`items_meta!inner(is_deleted)` + `.eq("items_meta.is_deleted", false)` によって「ゴミ箱に入った item に紐づく assignment」を DB 側で落としている（クライアント側で id を集めて 2 回目の sweep を撃つと、syncVersion が上がるたび = 打鍵が止まるたびに再実行されてしまう）。

⚠️ **同じ書き方をコピーできない相手がある**。埋め込み先テーブルへの FK が **2 本以上ある**場合、素の `items_meta!inner(...)` は「どちらの FK を辿るか」が決まらず、PostgREST が **PGRST201（400）**を返す。

- **踏む相手の実例**: `wiki_tag_connections` は `from_item_id` / `to_item_id` の 2 本が `items_meta` を参照する（DDL = `supabase/migrations/0008_data_unification_schema.sql:922-931`）。したがって `listAllTagConnections`（同ファイル `:235-247`）に `items_meta!inner(is_deleted)` をそのまま足すと 400 になる
- **回避**: FK 制約名（または列名）で辿る側を名指しする — `items_meta!wiki_tag_connections_from_item_id_fkey(is_deleted)` のように書く。0008 の FK はインライン `references` で張られており制約名を明示していないため、Postgres 既定の `<table>_<column>_fkey` が名前になる（**書く前に実物を確認すること**）。**両端の liveness を見たいなら埋め込みも 2 つ必要**（別名で 2 回埋め込む）
- **判断の目安**: 埋め込みを足す前に、対象テーブルから埋め込み先への FK が何本あるかを確認する。1 本なら素の `!inner` でよい。2 本以上なら必ず名指しする
- 埋め込んだ列は join 専用で、行 → ドメイン型の mapper は余分なキーを無視してよい（`rowToWikiTagAssignment` がその形）

---

## 13. migration 0013 は欠番（埋めない・振り直さない）

`supabase/migrations/` は `0012_drop_calendar_tags.sql` の次が `0014_notes_payload_parent_fk.sql` で、**0013 が無い**。これは失くしたのでも、適用に失敗して巻き戻したのでもなく、**一度も存在しなかった番号**。ホテルに 13 階が無いのと同じで、抜けているのは番号だけで中身は欠けていない。

実測（2026-08-11 / #669）:

- `git log --all --full-history -- '*0013*'` が 0 件。どのブランチにも 0013 という名前のファイルがあった履歴が無い
- 0012（DU-C+）と 0014（DU-D）は**同じ commit で入っている**（`fe2c7d86` / PR #17）。並行して書かれた 2 本の子計画書がそれぞれ先に番号を確保し、間の 1 つを誰も使わないまま両方が着地した
- リモートの適用台帳（`supabase_migrations.schema_migrations`）も 0012 → 0014 で飛んでおり、ローカルのファイル列と完全に一致している

したがって **DB に足りない DDL は無い**。運用上の帰結が 2 つある:

- **空いた 0013 を後から埋めない**。0014 以降は適用済みなので、いま 0013 を足すと「番号は 0014 より前、実際に流れるのは後」という食い違いが生まれる。新しい DDL は常に末尾の次の番号を取る
- **既存 migration のファイル名を振り直さない**。適用済みの version 文字列は台帳に記録済みで、リネームは Supabase CLI から「未適用の新規 migration」に見える。既に当たっている DDL を再実行しにいく

番号の連番性を見る監査（`life-editor-migration-validator` 等）が 0013 を欠番として挙げた場合、それは想定どおりで対処不要。

**0036 も欠番です**（2026-10-10 / #2094）。0036 は #2094（ノートの表のアイテム化）に予約されていましたが、その migration を書く前に 0037（#2118）と 0038（#2147）が入りました。上の規則どおり、#2094 は末尾の次の番号を取りました（0039 は #2161 が先に取ったので 0040）。0036 は埋めません。`0038_items_meta_origin.sql` のヘッダーにある「0036 は #2094 の予約」という記述は、適用済みのファイルなので書き換えずに残しています。

---

## 14. 検証データの規約（#700 / [`D-20260812-shared-fix-3`](../../decisions/D-20260812-shared-fix-3.md)）

MCP の検証ツール（`seed_verification_state` / `read_verification_state` / `cleanup_verification_state`）が撒くデータの置き場所と後始末。実装 = `mcp-server/src/utils/verification.ts` + `mcp-server/src/handlers/verificationHandlers.ts`。

- **撒き先は検証専用アカウント 1 つ。分離は RLS が担う** — 全テーブルのポリシーが `auth.uid() = user_id` で `user_id` はサーバ側既定（`supabase/migrations/0002_rls_tasks.sql`）。MCP Server は anon key + `signInWithPassword` の一般ユーザーとして繋ぐ（service_role を使わない）ので、撒き先の切替は env の差し替えだけで済む。**id の接頭辞やタイトルの `[verify]` は目印であって分離ではない**（接頭辞方式は #700 の案 B として却下済み）
- **3 ツールは `LIFE_EDITOR_VERIFICATION_MODE=1` のときしか動かない**。推奨形は `.mcp.json` に検証用エントリをもう 1 本立て、その `env` ブロックでだけ検証アカウントの認証情報とフラグを渡すこと（下記）。日常の接続からはツールに到達できなくなる。認証情報は `${VAR}` 参照のまま・平文展開禁止（CLAUDE.md §9）

```jsonc
"life-editor-verify": {
  "command": "node",
  "args": ["<repo>/mcp-server/dist/index.js"],
  "env": {
    "LIFE_EDITOR_SUPABASE_URL": "${LIFE_EDITOR_SUPABASE_URL}",
    "LIFE_EDITOR_SUPABASE_ANON_KEY": "${LIFE_EDITOR_SUPABASE_ANON_KEY}",
    "LIFE_EDITOR_SUPABASE_EMAIL": "${LIFE_EDITOR_VERIFY_SUPABASE_EMAIL}",
    "LIFE_EDITOR_SUPABASE_PASSWORD": "${LIFE_EDITOR_VERIFY_SUPABASE_PASSWORD}",
    "LIFE_EDITOR_VERIFICATION_MODE": "1"
  }
}
```

- **撒いた行はツール側の台帳が覚える** — `mcp-server/.verification-ledger.json`（git 非追跡）。cleanup はこの台帳の id しか消さず、削除に失敗した行は台帳に残るので再実行が復旧手順になる。撒く途中で落ちた場合も、既に書けた行は台帳に載る
- **daily は撒けない** — DailyNode の id は日付由来（`daily-<YYYY-MM-DD>`）で実データと区別できず、id で消す cleanup が本物の日記を巻き込む。task / event / note はランダム id なので衝突しない
- **cleanup は hard delete で、payload → `items_meta` の順**。soft delete では TrashView に残って「片付いていない」ため。順序は composite FK が NO ACTION（§10.4）だから
- **後片付けはアカウントより先に行**。`user_id` から `auth.users` への FK が無いため、アカウントを先に消すと行が誰にも見えないまま残る。cleanup の応答は台帳が空になったときだけ「アカウントを消してよい」と言う

---

## 15. 目標の表と、日ごとの朝刊・夕刊の列（0034 / 0035・#2101 / #2107）

Briefing の作り直し（計画書 = `archive/2026-10-03-briefing-goals-redesign.md`）で足した DDL の規約です。目標は新しい role `goal` のアイテムで、Todo とのつながりは専用の関係の表に持ちます。

- **role の CHECK は名前付きになった**: 0008 の `check (role in (...))` は名前の無いインライン制約でした。0034 は `pg_constraint` から role を見る CHECK を引いて落とし、`items_meta_role_check` として張り直しています。次に role を足す migration は、この名前を落として張り直すだけで済みます
- **`goals_payload` は §10.1 の 2 行分割に従う**: `updated_at` とソフトデリートの列は持たず、どちらも `items_meta` 側が持ちます（DB-Q2 の bump は `goalMapper.ts` の責務）。親の目標は `(parent_goal_id, parent_goal_role)` → `items_meta(id, role)` の複合 FK（`ON DELETE NO ACTION` = §10.4 と同じ）で、親は `goal` に限られます
- **`carried_from_goal_id` だけは単一列の FK（`ON DELETE SET NULL`）**: 生成列を足して複合 FK にすると SET NULL が使えず（known-issue 021）、持ち越し元の目標を消せなくなるためです
- **目標の期間は `start_date` / `end_date` で自由に決められる（0044・#2366）**: 2 列は両方あるか両方無く、終了日は開始日より前になりません（CHECK `goals_payload_date_range`）。無い目標は今までどおり `period_kind` / `period_key` の期間に従います。期間の種類と鍵は親子の段と達成の判定に使うので残し、範囲は「今日その目標を木に出すか」だけを変えます。1 期間 3 件の上限は DB に元から無く、#2366 で画面と MCP の側からも外しました
- **区切り（`period_kind` / `period_key`）は任意（0047・#3123）**: 2 列は両方あるか両方 NULL で、両方 NULL の目標は `start_date` と `end_date` を必ず持ち、上の目標を持ちません（CHECK `goals_payload_period_pair` と `goals_payload_free_period_no_parent`）。0034 の `goals_payload_period_key_shape` は片方だけ NULL の行も通すので、対を守るのは `goals_payload_period_pair` だけです。区切りの無い目標は年・月・週のどれの目標も下に持てます。親の区切りが子より長いことは行をまたぐので、アプリ（`goalMapper.ts` の `GOAL_PARENT_KINDS` と `SupabaseGoalsService`）と MCP（`goalHandlers.ts` の `PARENT_KINDS`）が書き込みの前に守ります。親と子の期間が重なることは、画面の候補（`goalParentOptions`）が絞るだけで、書き込みでは確かめません。CHECK は UPDATE のたびに行を見るので、区切り・鍵・開始日・終了日・上の目標を変える書き込みは、取り消しも含めて 1 回の UPDATE にまとめます。鍵で期間を引く読み取り（朝刊・夕刊の今年・今月・今週、期間の終わりの見直し、MCP の `list_goals`）には、区切りの無い目標は出ません
- **`has_timechart` はタイムチャートの一覧にカードで出す印（0047・#3004）**: 目標 1 つにチャート 1 つなので、表は作らず `boolean not null default false` の列 1 本で持ちます
- **`chart_order` はタイムチャートで手で並べた順（0048・#3213）**: 並べる兄弟の組ごとに持ち主が違うので、3 つの表に `integer` の列を 1 本ずつ持ちます。目標どうしの順は `goals_payload`、1 つの目標につながる Todo どうしの順は `goal_todo_links`、どの目標にもつながらない Todo どうしの順は `tasks_payload` です。NULL は「手で並べていない」の意味で、画面は番号のある行を小さい順に先に出し、NULL の行をそのあとに今までの順（種類と日付）で続けます。既定の値は付けません。番号の重なりは DB では防がず、重なった行は今までの順で並びます。朝刊の目標と Todo の木の順（`sort_order`）とは別です。行をまとめて書く経路（`goalCreateToRows` と `todoNodeToRows`）には入れません。入れると、古い一覧をまとめて書き戻したときに、並べた順が消えるためです
- **`legacy_key` は部分 UNIQUE**（`(user_id, legacy_key) WHERE legacy_key IS NOT NULL`）: `note-goals` の文章を目標へ移すときに、同じ節を二重に移さないための印です
- **`goal_todo_links` は関係の表なので `updated_at` とソフトデリートを自分で持つ**（`wiki_tag_connections` / `routine_group_assignments` と同じ形）。両端は `(goal_id, 'goal')` と `(todo_id, 'task')` の生成列つき複合 FK で、目標と Todo を取り違えた行を DB が拒否します。生きている行だけに部分 UNIQUE（`(goal_id, todo_id) WHERE is_deleted = false`）を張るので、外したつながりを後からつなぎ直せます。アイテム間リンクの `wiki_tag_connections` には入れません（入れると Connect のリンク一覧にノートのリンクと同じチップとして混ざるためです）
- **Todo を予定に変換するときだけ、`goal_todo_links` の行を物理削除する**（#3256）: この複合 FK は `(todo_id, 'task')` を指すので、行が 1 つでも残っていると `items_meta.role` を `event` に書き換えられません。ソフトデリート済みの行も同じように止めます。`SupabaseItemConversionService.convertTodoToEvent` が、role を書き換える直前に消します。生きている行を消すのは、画面で目標の名前を見せて了承を得たときだけです。role の書き換えに失敗したら、生きていた行を同じ id で書き戻します。削除と書き換えは別の要求なので、そのあいだに画面が閉じると、Todo は残り、つながりだけが外れます
- **`dailies_payload` に足した 3 列**: `evening_published_at`（夕刊を★で発行した時刻）と `evening_notes`（出来事の行に足した一言。jsonb のオブジェクト = 行の鍵 → 文）が 0034、`morning_comment`（Claude の朝刊の講評。jsonb の配列）が 0035 です。どれも型を CHECK で縛っています。講評は Daily の本文に書かず列に書き、列が無い古い日だけ本文の「朝刊」の節を読みます（D-20261007-briefing-1）
- 新しい 2 表とも owner-only の RLS と `supabase_realtime` への加入を 0034 の中で済ませています。同期のドメインは `goals`（`shared/src/context/syncDomains.ts`）です

## 16. ノートの表のアイテム（0040・#2094。機能は #2761 で消した）

ノート本文の中の表にタグを付けるために作った DDL の規約です（計画書 = `archive/2026-10-10-note-table-items.md`）。表は role `table` のアイテムで、タグの割り当て（`wiki_tag_assignments`）は role を区別しないので、表の id にそのまま付いていました。

> 2026-11-19（#2761）: ノートの表にタグを付ける機能を消しました。使っていなかったためで、本番には role `table` の行も `tables_payload` の行もありませんでした。表 `tables_payload`・`items_meta_role_check` の `table`・`supabase_realtime` への加入は、DDL を打たずに残しています。画面・DataService・MCP の道具から読み書きするコードは消し、Realtime の購読も外しました。Connect が表を親のノートとして開く分岐と、role `table` の表示（種類のアイコン・色・ラベル）も #2797 で消しました。本文に残る `tableId` 属性は、エディタが宣言しなくなったので開くときに黙って落ち、次の保存で消えます。下の規約は、表を使い直すときと、表を消す DDL を書くときのために残します。

いまも DB に残っている DDL の決まりです。

- **セルの元はノート本文のまま**: `tables_payload` が持つのは親のノート（`parent_note_id`）だけです。本文の表ノードが `tableId` 属性でアイテムを指し、表の名前は `items_meta.title` に写す形でした（名前のない表は `''`）。セルを payload に写すと元が 2 つになるためです
- **親はノートだけ**: `(parent_note_id, parent_note_role)` → `items_meta(id, role)` の複合 FK（`parent_note_role` は `'note'` 固定の生成列・`ON DELETE NO ACTION`）です
- owner-only の RLS と `supabase_realtime` への加入は 0040 の中で済ませています。同期のドメインの対応は `notes` です（`shared/src/context/syncDomains.ts`）

表を使い直すときに戻すアプリ側の処理です。どれも #2761 で消したので、今のコードにはありません。

- **アイテムにするのはタグを初めて付けたときだけにする**: backfill は作りませんでした。`tableId` の無い表は普通の表のままです
- **ノートの物理削除の前に、そのノートの表のアイテムを消す**（§10.4）: `permanentDeleteNoteUnified` は、#2761 までノート 1 件ごとに `purgeNoteTablesOf`（消した関数）を呼んでいました。戻さずに表のアイテムを作り始めると、表のあるノートの物理削除を複合 FK（NO ACTION）が 23503 で断ります
- **本文と行のずれを保存のたびに直す**: 消した `syncNoteTables` は、ノートを保存するたびに本文の `tableId` とそのノートの表のアイテムを比べ、本文から消えた表をソフトデリートし、戻った表（Undo）を復元し、名前をそろえていました。本文を JSON として読めないときは何もせず、貼り付けた表からは `tableId` を外していました（2 つの表が 1 つのアイテムを指さないようにするためです）
- **表を単独でゴミ箱に出さない**: 親のノートがゴミ箱にある表は、Connect と MCP の `search_by_tag` が読むときに外していました。表のアイテム自体はソフトデリートしないので、ノートを戻せば表も戻ります。MCP の `list_trash` も表を出していませんでした

## 17. 拡張アプリの記録と台帳の独立テーブル（0039・#2161）

拡張アプリが送る数値の記録 `app_records` と、拡張アプリの台帳 `extension_apps` の規約です（計画書 = [`2026-10-08-extension-app-records-and-apps-section.md`](../../archive/2026-10-08-extension-app-records-and-apps-section.md)・[`D-20261008-main-1`](../../decisions/D-20261008-main-1.md)）。

> 2026-11-16（#2720）: 拡張アプリの機能（Apps セクション・Analytics の「記録」タブ・記録の道具・窓口の Worker）を消しました。`app_records`・`extension_apps`・`record_views` の 3 表と、`items_meta` の作成元の列（`origin_app`・`origin_key`・`origin_request_hash`、0038）は、DDL を打たずにわざと残しています。#2720 のあとも読んでいたのはデータの書き出しだけで、それも 2026-11-19 に #2759 で消しました。今は読むコードも書くコードもありません。Realtime の購読と同期のドメインも外しました。下の規約は、表を使い直すときと、表を消す DDL を書くときのために残します。

- **`items_meta` の外に置く**: 2 表とも 0018 の timer 系や 0037 の `ai_*` と同じ独立テーブルで、各表が自分の `updated_at` を持ちます。§10 の 2 行分割と複合 FK は当てません。記録は Todo やノートのような項目ではなく、階層もタグもゴミ箱も持たないためです。件数が多い記録を `items_meta` に混ぜると、項目の一覧と同期の cursor（CLAUDE.md §3.3）に記録の行が入り込みます
- **記録の id は `record-<timestamp+counter>`**: `record-` は `items_meta.role` の値ではありません。「`id` は role を跨いで一意」は `items_meta` の中の不変式なので、独立テーブルの id は抵触しません
- **記録は追記が中心で、ソフトデリートを持たない**: 消すときは物理削除します。画面は記録を読むだけで、作るのは MCP の道具（拡張アプリは窓口経由）です
- **重複防止は部分 UNIQUE**: `(user_id, source_app, external_id) WHERE external_id IS NOT NULL` です。拡張アプリの再送は同じ行に落ち、`external_id` の無い記録（MCP から手で入れたもの）は何件でも入ります。同じキーで中身が違う再送は、MCP のハンドラが `idempotency_key_reused` の code で断ります（D-20261007-main-6 と同じ決まり）
- **`source_app` は台帳への FK にしない**: 値は `extension_apps.slug` か予約語 `claude`（オーナーの MCP からの記録）で、`claude` は台帳に行がありません。台帳に登録する前に記録だけ届くことがあり、台帳の行を消しても記録は残します（Apps の「記録だけ届いているアプリ」がそれを拾います）
- **DB が検査するのは形だけ**: `kind` は `^[a-z][a-z0-9_]{0,31}$`、`extension_apps.slug` は `^[a-z][a-z0-9-]{1,31}$`、`dims` は jsonb の object であることだけを CHECK します。`dims` の値の型とキーの数（20 個まで）は MCP のハンドラが検査します
- **`value` の `numeric` は 15 桁までを扱う**: mapper は `numeric` を JS の `number` に写します（`appRecordMapper.ts`）。金額（円の整数）や体重（小数 1 桁）の範囲では落ちませんが、15 桁を超える値は精度が落ちるので扱いません
- **台帳の引き当てのキーは `(user_id, slug)` の UNIQUE で、主キーは乱数の `id`**（0042・#2271）: slug は登録後に変えません。`app_records.source_app` と窓口の鍵が指すアプリの id が、この slug だからです。画面と MCP は `id` を読まず、更新と削除も slug で絞ります。`id` を主キーにしたのは、Realtime が行の削除の通知を RLS で絞らずに主キーの列を付けて全購読者へ送るためで、主キーが `(user_id, slug)` のままだと、消した人の uuid と slug が他人に届きます（0037 の `ai_rules`・0041 の `record_views` と同じ理由）。「最後の記録」と「30 日の件数」は保存せず、`app_records` から数えます
- **記録の見せ方は `record_views`（0041・#2260）**: 記録の種類ごとに、値の出し方（合計 / 平均 / 最新 / 件数）とグラフの形（棒 / 折れ線）を 1 行ずつ持ちます。`(user_id, kind, unit)` は UNIQUE で、`unit` なしは空文字です（null を入れると「null 同士は別物」になり、同じ種類の行が何本でも入るため）。主キーは乱数の `id` で、Realtime が削除の通知に主キーの列を付けて全購読者へ送るため、uuid と種類が他人に届かないようにしています（D-20261017-main-2。`ai_rules`・`extension_apps` と同じ理由）。選んだ内容を端末の `localStorage` ではなく DB に置くのは、公開 Web URL が主導線で、Desktop と Mobile で選択が揃わないと「選んだのに戻っている」と見えるためです（D-20261017-main-1）。行が無い種類は初期値（合計・棒）で出し、DB に空行を作りません
- owner-only の RLS（`(select auth.uid())` の INITPLAN 形の 4 ポリシー）と `supabase_realtime` への加入、`delete_my_account` への 2 表の追加は 0039 の中で済ませています。同期のドメイン `appRecords` と `extensionApps` は #2720 で外しました（`supabase_realtime` への加入は DB に残っています）

---

## 18. アカウント削除の関数 `delete_my_account()` は残してあり、呼ばない（#2753）

> 2026-11-19（#2753）: アカウント削除の画面（Settings の削除の入口と確認のダイアログ）と、それを呼んでいた Edge Function `delete-account` をリポジトリから消しました。配布向けの機能を消す決定（[`2026-11-16-remove-distribution-features.md`](../../decisions/2026-11-16-remove-distribution-features.md)）に従っています。DB の関数 `public.delete_my_account()` は、こうだいさんの決定で DROP せずに残しました。DDL を足さずに済むためです。

- **関数は残してあり、画面からは呼ばない**: 最後の定義は 0045 です。アプリにも MCP にも、この関数を呼ぶコードはありません。
- **新しい表を足しても、関数は作り直さない**: 0034 から 0045 までは、`user_id` を持つ表を足すたびに `create or replace` で消す対象を足していました。これからは足しません。そのため、0045 より後に足した表の行が残っていると、関数は最後の残りの検査で例外を出し、削除は失敗します。関数を使い直すときは、その時点の表を数え直して作り直します。
- **消す対象が今の表と合っているかを見る検査は無い**: 以前はデータの書き出しのテストが、書き出しの表の一覧を関数の消す対象と突き合わせていました。書き出しはそのテストとともに #2759 で消しました。関数を使い直すときは、migration に残っている `user_id` を持つ表を数え直します。
