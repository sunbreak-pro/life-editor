-- goals_payload — a goal's period kind becomes optional, plus the mark that
-- lists a goal as a timechart (Issue #3123 / #3004)
--
-- WHY: 目標の期間は年・月・週のどれかに必ず属していた（0034）。0044 で開始日と
--   終了日を自由に決められるようにしたが、区切りそのものは必須のままだった。
--   #3004 / #3123 で「年・月・週は任意で選ぶ」ようにする。
--
--   0044 は「period_kind に 'custom' を足す」案を、木のどこにも付かない目標が
--   できるとして採らなかった。この migration はその判断を見直し、区切りの無い
--   目標を「上の目標を持たず、年・月・週の目標を下に持てる目標」として木の
--   一番上に置く。値は 'custom' ではなく NULL にする:
--     - 'custom' → 対になる period_key に入れる値が無く、形の CHECK
--       （goals_payload_period_key_shape）と、鍵で期間を引く読み取り
--       （fetchGoalsInPeriod・MCP の list_goals・朝刊の目標）を書き換えること
--       になる。NULL なら鍵の一致に当たらないので、どれもそのまま動く。
--     - 新しい表 → 目標 1 つに期間 1 つなので、行を分ける理由が無い。
--
--   has_timechart は「この目標のチャートを、タイムチャートの一覧にカードで出す」
--   印。目標 1 つにチャート 1 つなので、チャートの表は作らず列 1 本で持つ。
--
-- SCOPE:
--   1. period_kind / period_key の NOT NULL を外す。
--   2. CHECK goals_payload_period_pair。2 列は両方あるか両方無く、両方無い
--      ときは start_date がある（end_date は 0044 の goals_payload_date_range
--      が対で求める）。
--   3. CHECK goals_payload_free_period_no_parent。区切りの無い目標は上の目標を
--      持たない。行の中で決まることなので、DB でも守る。
--   4. has_timechart（boolean・NOT NULL・既定 false）を足す。
--   backfill は無い。既存の行は区切りを持ったままで、has_timechart は false。
--
--   0034 の 2 本の CHECK は触らない。列の
--   `period_kind in ('year','month','week')` と
--   goals_payload_period_key_shape は、式が NULL と評価される行を通す（CHECK が
--   断るのは false だけ）。period_key_shape は、両方 NULL の行だけでなく、
--   片方だけ NULL の行（'year' と NULL、NULL と '2026'）も通す。片方だけ NULL
--   の行を断るのは、新しい goals_payload_period_pair だけである。
--
--   区切り・鍵・開始日・終了日・上の目標を変える更新は、アプリでも MCP でも
--   1 回の UPDATE にまとめる。CHECK は UPDATE ごとに行を見るので、たとえば
--   区切りを外す UPDATE と日付を入れる UPDATE に分けると、1 回目で断られる。
--   区切りを外すときは、上の目標を外すのも同じ UPDATE に入れる。
--
-- DB で守らないこと（どちらも行をまたぐので、0034 と同じく DB には置かない）:
--   - 親の区切りが子より長いこと。アプリ（goalMapper / SupabaseGoalsService）と
--     MCP の goalHandlers が、書き込みの前に守る。
--   - 親と子の期間が重なること。画面の候補（goalParentOptions）が絞るだけで、
--     アプリも MCP も書き込みでは確かめない。
--
-- RLS は列単位ではないので、goals_payload の既存の owner-only ポリシー（0034）が
-- そのまま新しい列も覆う。Realtime も goals_payload は 0034 で加入済み。
--
-- ─────────────────────────────────────────────────────────────────────────
-- PLAN GATE (CLAUDE.md §7.3): 🛑 人手. LOCAL-FILE-FIRST. 実行はユーザーの
-- `supabase db push`。`apply_migration` MCP 単独使用は禁止（本ファイルは
-- ローカルに置くだけ・エージェントは DB へ適用しない）。
--
-- ⚠️ MERGE ORDER: shared の GOALS_PAYLOAD_COLUMNS は列名を明示した select で、
-- #3123 の PR から has_timechart を select する（mapper が読み書きを通す）。
-- 画面で印として使い始めるのは #3004 の PR である。本番に列が無い状態で
-- どちらかのコードが入ると、目標の読み込みと作成が 42703 で失敗する。
-- また #3123 の画面は区切りの無い目標を作るので、NOT NULL が残ったままだと
-- 作成が 23502 で失敗する。
-- **#3123 と #3004 のどちらの PR も、db push の後に merge する**こと。
-- ─────────────────────────────────────────────────────────────────────────
--
-- 同期（CLAUDE.md §3.3）: payload は updated_at を持たない。区切りや印だけを
--   書き換えるときも items_meta.updated_at を上げる（goalUpdatesToPatches が
--   meta の patch を必ず作る — DB-Q2）。
--
-- ATOMICITY: begin/commit でアトミック化。再実行安全: drop not null は既に
--   外れていても通る / 列は add column if not exists / CHECK は pg_constraint で
--   確かめてから足す。

begin;

alter table public.goals_payload
  alter column period_kind drop not null,
  alter column period_key  drop not null;

alter table public.goals_payload
  add column if not exists has_timechart boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'goals_payload_period_pair'
       and conrelid = 'public.goals_payload'::regclass
  ) then
    alter table public.goals_payload
      add constraint goals_payload_period_pair check (
        (period_kind is null) = (period_key is null)
        and (period_kind is not null or start_date is not null)
      );
  end if;
  if not exists (
    select 1 from pg_constraint
     where conname = 'goals_payload_free_period_no_parent'
       and conrelid = 'public.goals_payload'::regclass
  ) then
    alter table public.goals_payload
      add constraint goals_payload_free_period_no_parent check (
        period_kind is not null or parent_goal_id is null
      );
  end if;
end
$$;

commit;

-- ─────────────────────────────────────────────────────────────────────────
-- 反映後の確かめ方（SQL Editor で 1 つずつ流す）
-- ─────────────────────────────────────────────────────────────────────────
--
-- A. 2 列の NOT NULL が外れ、has_timechart が NOT NULL・既定 false である
--    select column_name, is_nullable, column_default
--      from information_schema.columns
--     where table_schema = 'public' and table_name = 'goals_payload'
--       and column_name in ('period_kind', 'period_key', 'has_timechart')
--     order by column_name;
--    -- expect: 3 rows
--    --   has_timechart | NO  | false
--    --   period_key    | YES |
--    --   period_kind   | YES |
--
-- B. goals_payload の CHECK の一覧（0034 の 5 本、0044 の 1 本、この 2 本）
--    select conname from pg_constraint
--     where conrelid = 'public.goals_payload'::regclass and contype = 'c'
--     order by conname;
--    -- expect: 8 rows
--    --   goals_payload_date_range
--    --   goals_payload_decision_pair
--    --   goals_payload_free_period_no_parent
--    --   goals_payload_not_own_parent
--    --   goals_payload_period_end_decision_check
--    --   goals_payload_period_key_shape
--    --   goals_payload_period_kind_check
--    --   goals_payload_period_pair
--
-- C. 片方だけ NULL の行と、日付の無い区切りなしの行と、上の目標を持つ区切り
--    なしの行が断られる。1 つの DO ブロックで試し、結果を詰めた例外で全体を
--    巻き戻す（rollback は不要。書いた行は残らない）。items_meta の行が要る
--    ので、同じブロックの中で目標の行を作る。
--    do $$
--    declare r text := '';
--    begin
--      insert into public.items_meta (id, role, title, user_id)
--        values ('goal-0047-parent', 'goal', 'check', gen_random_uuid()),
--               ('goal-0047-a', 'goal', 'check', gen_random_uuid()),
--               ('goal-0047-b', 'goal', 'check', gen_random_uuid()),
--               ('goal-0047-c', 'goal', 'check', gen_random_uuid()),
--               ('goal-0047-d', 'goal', 'check', gen_random_uuid());
--      insert into public.goals_payload (item_id, user_id, period_kind, period_key)
--        select 'goal-0047-parent', user_id, 'year', '2026'
--          from public.items_meta where id = 'goal-0047-parent';
--      begin
--        insert into public.goals_payload (item_id, user_id, period_kind, period_key)
--          select 'goal-0047-a', user_id, 'year', null
--            from public.items_meta where id = 'goal-0047-a';
--        r := r || 'half-null=accepted ';
--      exception when check_violation then r := r || 'half-null=refused ';
--      end;
--      begin
--        insert into public.goals_payload (item_id, user_id, period_kind, period_key)
--          select 'goal-0047-b', user_id, null, null
--            from public.items_meta where id = 'goal-0047-b';
--        r := r || 'free-no-range=accepted ';
--      exception when check_violation then r := r || 'free-no-range=refused ';
--      end;
--      begin
--        insert into public.goals_payload
--          (item_id, user_id, period_kind, period_key, start_date, end_date,
--           parent_goal_id)
--          select 'goal-0047-c', user_id, null, null, '2026-12-01',
--                 '2026-12-31', 'goal-0047-parent'
--            from public.items_meta where id = 'goal-0047-c';
--        r := r || 'free-with-parent=accepted ';
--      exception when check_violation then r := r || 'free-with-parent=refused ';
--      end;
--      insert into public.goals_payload
--        (item_id, user_id, period_kind, period_key, start_date, end_date)
--        select 'goal-0047-d', user_id, null, null, '2026-12-01', '2026-12-31'
--          from public.items_meta where id = 'goal-0047-d';
--      r := r || 'free-with-range=accepted';
--      raise exception 'goal period check (rolled back): %', r;
--    end $$;
--    -- expect: ERROR P0001: goal period check (rolled back): half-null=refused
--    --   free-no-range=refused free-with-parent=refused free-with-range=accepted
