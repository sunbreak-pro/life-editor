-- events_payload.end_date — an event that runs over several days
-- (Issue #3181)
--
-- WHY: 予定の日付は start_at の 1 つだけで、10 日から 15 日までの予定や、夜行バス
--   のように日をまたぐ予定を作れなかった。最後の日を持つ列を 1 本足す。保存する
--   行は 1 つのままで、1 日ごとの行に分けるのは画面に出すときだけである
--   （shared/src/utils/scheduleSpan.ts の expandScheduleItems）。
--
--   採らなかった案:
--     - 1 日ごとに予定の行を作る → 1 か所を直すと残りの日がずれ、完了も日ごとに
--       割れる。
--     - start_at と end_at を日時 1 つずつに作り直す → 全部の予定の書き換えと、
--       時間帯の知識が要る。scheduleItemMapper は時間帯を知らない純粋関数である。
--     - date 型にする → start_at と source_date が text で（PostgREST が日付を時間帯
--       でずらさないため。0008）、比べる相手と型をそろえる。
--
-- 値の意味: NULL = 1 日の予定。値があれば、その日も期間に含む。終わりの時刻
--   （end_time）は最後の日の時刻として読む。開始日と同じ値は CHECK が断り、1 日の
--   予定の書き方を NULL だけにする。同じ日の行を許すと、画面には終了日なしに見える
--   のに、開始日だけを後ろへ動かす更新が毎回断られる。アプリと MCP は、1 日になる
--   ときに NULL を書く。
--
-- SCOPE: DDL だけ。列 1 本と CHECK 3 本。
--   1. events_payload_end_date_shape: YYYY-MM-DD の形。読み出しが start_at と
--      文字列のまま比べるので、形が崩れると期間の判定が黙って外れる。
--   2. events_payload_end_date_range: start_at があり、終了日が開始日より後に
--      なる。start_at が NULL の行を通さないように、IS NOT NULL を先に書く
--      （CHECK は式が NULL になる行を通す）。
--   3. events_payload_end_date_one_off: 繰り返しの回は終了日を持たない。1 つの回は
--      (routine_item_id, source_date) の 1 日を占める行で、日をまたぐ繰り返しは
--      作れない。
--   backfill は無い。既存の行はすべて NULL で、今までどおり 1 日の予定のままである。
--   索引も足さない。start_at にも索引は無く、1 人分の予定の行数で足りている。
--
--   CHECK は UPDATE ごとに行を見るので、次の書き込みは 1 回の UPDATE にまとめる:
--     - 開始日を終了日以後へ動かすときは、終了日も同じ UPDATE に入れる。
--     - 繰り返しにする・繰り返しへ戻すとき（routine_item_id を入れるとき）は、
--       同じ UPDATE で end_date を NULL にする（SupabaseRoutinesService の
--       attachSeed と reattachRoutineOccurrences）。
--
-- RLS は列単位ではないので、events_payload の既存の owner-only ポリシーが新しい列も
-- 覆う（作ったのは 0008。今の定義は、SELECT と DELETE が 0011、INSERT と UPDATE が
-- 0016）。Realtime も events_payload は加入済み。どちらもここでは重ねて書かない。
--
-- 同期（CLAUDE.md §3.3）: payload は updated_at を持たない。終了日だけの書き込みでも
--   items_meta.updated_at を上げる（scheduleItemUpdatesToPatches と MCP の
--   updatePayload が meta の patch を必ず作る — DB-Q2）。
--
-- ─────────────────────────────────────────────────────────────────────────
-- PLAN GATE (CLAUDE.md §7.3): 🛑 人手. LOCAL-FILE-FIRST. 実行はユーザーの
-- `supabase db push`。`apply_migration` MCP 単独使用は禁止（本ファイルは
-- ローカルに置くだけ・エージェントは DB へ適用しない）。
--
-- ⚠️ MERGE ORDER: この列は EVENTS_PAYLOAD_COLUMNS の SELECT 一覧に入り、日付で引く
-- 読み出しの絞り込みにも入る。本番に列が無い状態でコードだけ入ると、予定の読み込みと
-- 作成が全部 PostgREST 42703 で落ちる。**push が merge より先**であること。
-- MCP も scheduleHandlers / briefingHandlers / verificationHandlers が end_date を
-- 読み書きするので、Worker の deploy も push のあとにする。
-- 列を足したあとに古いコードが動いていても、読み込みは壊れない。古い画面で開始日だけを
-- 終了日以後へ動かすと、CHECK が断り、予定は元の日に残る。
-- CHECK が断らない形もある。古い画面や古い MCP が、終了日の付いた予定の開始日だけを
-- 終了日より前の日へ動かすと、CHECK を通り、予定の日数が知らせなしに変わる（3 日間の
-- 予定を 1 日早めると 4 日間になる）。**push のあとは、Web と Worker を続けて配布し、
-- 片方だけが新しい時間を作らない**こと。
-- ─────────────────────────────────────────────────────────────────────────
--
-- ATOMICITY: begin/commit でアトミック化。列は add column if not exists、CHECK は
--   名前で有無を見てから足すので、2 回流しても結果は変わらない。

begin;

alter table public.events_payload
  add column if not exists end_date text;

comment on column public.events_payload.end_date is
  '予定の最後の日 YYYY-MM-DD (#3181)。その日を含む。NULL = 1 日の予定。'
  'end_time はこの日の時刻として読む。繰り返しの回は持たない。';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'events_payload_end_date_shape'
       and conrelid = 'public.events_payload'::regclass
  ) then
    alter table public.events_payload
      add constraint events_payload_end_date_shape check (
        end_date is null
        or end_date ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
      );
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'events_payload_end_date_range'
       and conrelid = 'public.events_payload'::regclass
  ) then
    alter table public.events_payload
      add constraint events_payload_end_date_range check (
        end_date is null
        or (start_at is not null and end_date > start_at)
      );
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'events_payload_end_date_one_off'
       and conrelid = 'public.events_payload'::regclass
  ) then
    alter table public.events_payload
      add constraint events_payload_end_date_one_off check (
        end_date is null or routine_item_id is null
      );
  end if;
end
$$;

commit;
