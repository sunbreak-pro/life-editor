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
--   2. CHECK を 1 本。2 列は両方あるか両方無く、両方無いときは start_date が
--      ある（end_date は 0044 の goals_payload_date_range が対で求める）。
--   3. has_timechart（boolean・NOT NULL・既定 false）を足す。
--   backfill は無い。既存の行は区切りを持ったままで、has_timechart は false。
--
--   0034 の 2 本の CHECK は触らない。列の
--   `period_kind in ('year','month','week')` と
--   goals_payload_period_key_shape は、どちらも NULL のとき NULL と評価されて
--   通る（CHECK が断るのは false だけ）。
--
-- DB で守らないこと（アプリ側 = goalMapper / SupabaseGoalsService と MCP の
-- goalHandlers が守る）:
--   - 区切りの無い目標が上の目標を持たないこと、親の区切りが子より長いこと。
--     親子の決まりは行をまたぐので、0034 と同じくアプリ側に置く。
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
-- 同じ PR で has_timechart を読むようになる。本番に列が無い状態でコードだけ
-- 入ると、目標の読み込みと作成が 42703 で失敗する。
-- **push が merge より先**であること。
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
end
$$;

commit;
