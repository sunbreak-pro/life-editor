-- chart_order on goals_payload / goal_todo_links / tasks_payload — the order
-- the user gave the timechart's rows by hand (Issue #3213)
--
-- WHY: タイムチャートの左の列の並びは、目標の種類と日付から毎回計算していて、
--   自分で変えられなかった。#3213 で、同じ親の兄弟の中を手で並べ替えられる
--   ようにする。Desktop とスマホで同じ順にするため、順番を DB に持つ
--   （2026-12-28 のこうだいさんの回答。
--   .claude/decisions/2026-12-28-open-issues-round-answers.md）。
--
--   採らなかった案:
--     - 今ある sort_order を使う → 朝刊の目標と Todo の木の順もこの列で決まる
--       ので、ほかの画面の並びまで変わる。
--     - 端末ごとに保存する → Desktop で並べた順がスマホに出ない。
--     - 順番だけの新しい表 → 1 行に順番 1 つなので、行を分ける理由が無い。
--
--   列が 3 つの表に要る理由（並べる兄弟の組ごとに、順番の持ち主が違う）:
--     - goals_payload    最上位の目標どうしと、同じ目標の下の子目標どうし。
--                        目標の親は 1 つなので、目標の行が持つ。
--     - goal_todo_links  同じ目標につながる Todo どうし。1 つの Todo は複数の
--                        目標につながり、目標ごとに順番が違うので、つながりの
--                        行が持つ。
--     - tasks_payload    どの目標にもつながらない Todo どうし。つながりの行が
--                        無いので、Todo の行が持つ。
--
-- 値の意味: NULL = 手で並べていない。並べた行を chart_order の小さい順に先に
--   出し、NULL の行はそのあとに今までの順（種類と日付）で続ける。既定の値は
--   付けない。0 などを入れると、全部の行が「並べた」ことになるためである。
--
-- SCOPE: DDL だけ。3 つの表に NULL を許す integer を 1 列ずつ足す。
--   backfill は無い。既存の行はすべて NULL になり、画面の並びは変わらない。
--
-- DB で守らないこと: 兄弟の中で番号が重ならないこと。複数の行を順に書き換える
--   途中で一時的に重なるので UNIQUE は張らない。重なった行は、画面が今までの順
--   で並べる（shared/src/components/timechart/buildTimechartRows.ts）。
--
-- RLS は列単位ではないので、3 つの表の既存の owner-only ポリシー（0008〜0010 /
-- 0034）が新しい列も覆う。Realtime も 3 つの表は加入済み。どちらもここでは重ねて
-- 書かない。
--
-- 同期（CLAUDE.md §3.3）: 2 つの payload は updated_at を持たない。順番だけの
--   書き込みでも items_meta.updated_at を上げる（goalUpdatesToPatches と
--   todoUpdatesToPatches が meta の patch を必ず作る — DB-Q2）。
--   goal_todo_links は自分の updated_at を持ち、setGoalTodoLinkOrder が上げる。
--
-- ─────────────────────────────────────────────────────────────────────────
-- PLAN GATE (CLAUDE.md §7.3): 🛑 人手. LOCAL-FILE-FIRST. 実行はユーザーの
-- `supabase db push`。`apply_migration` MCP 単独使用は禁止（本ファイルは
-- ローカルに置くだけ・エージェントは DB へ適用しない）。
--
-- ⚠️ MERGE ORDER: shared の GOALS_PAYLOAD_COLUMNS / GOAL_TODO_LINK_COLUMNS /
-- TASKS_PAYLOAD_COLUMNS は列名を明示した select で、同じ PR で chart_order を
-- 読むようになる。本番に列が無い状態でコードだけ入ると、目標と Todo の読み込みと
-- 作成が 42703 で失敗する。更新は、書き込みが済んだあとの読み直しで失敗するので、
-- 画面はエラーなのに DB は変わっている。**push が merge より先**であること。
-- MCP は、goalHandlers / todoHandlers が chart_order を読まない。
-- verificationHandlers は select("*") で読むが、返す項目が 1 つ増えるだけである。
-- Worker の deploy の順は問わない。
-- ─────────────────────────────────────────────────────────────────────────
--
-- ATOMICITY: begin/commit でアトミック化。add column if not exists なので、
--   2 回流しても結果は変わらない。

begin;

alter table public.goals_payload
  add column if not exists chart_order integer;

alter table public.goal_todo_links
  add column if not exists chart_order integer;

alter table public.tasks_payload
  add column if not exists chart_order integer;

commit;
