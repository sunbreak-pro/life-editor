---
Status: IN PROGRESS
Created: 2026-12-15
Branch: claude/goal-optional-period-3123 → claude/timechart-list-3004
Owner-chat: main
Previous: .claude/docs/vision/plans/2026-12-13-schedule-timechart.md
---

# Plan: タイムチャートを一覧から開く形にし、期間を自由に決められる目標を作れるようにする

対象の Issue は #3123（目標の区切りを任意にする。DB の変更を含む）と #3004（チャートの一覧と、目標ごとのチャート）です。#3005（つながりの「目標と Todo」をタイムチャートへ移す）が main に入ってから始めます。

---

## Context

- **動機**: 2026-12-09 にこうだいさんが、試作のタイムチャートへのコメントで依頼しました。年の目標ごとに別のチャートを作れること、目標の期間を年・月・週に縛られず決められること、年・月・週は任意で選べることの 3 つです。
- **制約**: マイグレーションの反映（`supabase db push`）はこうだいさんの作業です。画面のコードは新しい列を名前で読むので、反映が merge より先です。
- **Non-goals**: Todo に期間を持たせること、チャートごとの絞り込みの保存、チャートの並べ替え。

### 仕組みの仮説

- **区切りの無い目標**: `goals_payload` の `period_kind` と `period_key` を両方 NULL にした行です。期間は、今もある `start_date` と `end_date` が持ちます。
- **達成の判定**: `judgeGoals` は「週なら子を数えない」だけを区切りで分けているので、NULL は月や年と同じく子の目標と Todo で判定されます。式は変わらず、型だけが広がります。
- **朝刊と夕刊**: 今年・今月・今週の鍵と一致する目標だけを出しているので、NULL の目標は出ません。
- **チャートの一覧**: 目標の印 `has_timechart` が真の目標をカードにします。「全体」のカードは保存せず、いつも先頭に出します。
- **目標ごとのチャート**: `buildTimechartRows` に「根にする目標」を渡し、その目標と下の目標・Todo だけを行にします。

---

## 検討した代替案

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| `period_kind` と `period_key` を NULL 可にし、区切りの無い目標を一番上に置く | ✓ | — | — |
| `period_kind` に `custom` を足す | ✗ | 鍵（`period_key`）に入れる値が無く、形の CHECK と鍵で引く読み取りを全部書き換えることになる | 区切りの無い目標を、さらに種類で分けたくなったとき |
| 区切りの無い目標も、年の目標の下に置けるようにする | ✗ | Issue の推奨（一番上に置く）と違う。期間が年をまたぐと、どの年の下か決められない | こうだいさんが、年の目標の下にまとめたいと言ったとき |
| チャートの一覧を新しい表に持つ | ✗ | 目標 1 つにチャート 1 つなので、印の列 1 本で足りる | 1 つの目標に複数のチャートや、目標をまたぐチャートが要るとき |
| 目標の行からチャートを開いたときに、一覧にも足す（試作の動き） | ✗ | 見ただけで保存が走り、一覧がカードで埋まる | 一覧へ足す手間が多いと分かったとき |
| 日付を変えたら区切りを自動で外す（試作の詳細の欄の動き） | ✗ | 2026-12-13 の回答「帯を動かしたときは開始日と終了日だけを書く」と食い違う | 帯を動かした目標が元の区切りに残ることが使いにくいと分かったとき |

---

## UI / UX の確認

- **採った案の場所**: https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu の枠「Timechart」。Tweaks の `plan` =「一覧から開く案」（アプリ全体の枠では `timechartPlan`）。
- **こうだいさんの確認**: 2026-12-09 に試作を見て、この案を Issue にするよう依頼しました（#3004）。一覧へ戻るボタンを大きくする追加のコメントも、試作に入っています。
- **試作に無く、この計画で足すもの**: チャートの題の行の「一覧から外す」。印を付けるだけで外せないと、カードを消すのに目標を消すしかなくなるためです。

### 試作から読み取った形

- **一覧**: 題「タイムチャート」と説明の 1 文、右に「タイムチャートを作る」。「全体」と「目標ごとのタイムチャート」の 2 つの見出しの下に、幅 15rem 以上のカードを並べます。2 つ目の見出しの最後に、点線の枠の「タイムチャートを作る」を置きます。
- **カード**: 種類の札、題（2 行まで）、期間、進み具合の帯と今日の印、「目標 n · Todo n」と「Todo n/m 完了」。
- **チャートの題の行**: 「← 一覧」、題、種類の札。「← 一覧」は Desktop で高さ 36px・15px の太字・濃い色の枠と薄い色の地の丸いボタンで、カーソルを載せると濃い色で塗ります。スマホ幅は高さ 44px です。
- **開いたときの目盛り**: 期間が 120 日を超えると年、35 日を超えると月、それ以下は週。今日が期間の外なら、期間の始まりから出します。
- **作るダイアログ**: もとにする目標（選ばないと新しい目標）・名前・区切り（なし・年・月・週）・期間。Desktop は中央のダイアログ、スマホ幅は下からのシート。

---

## Scope (Touchable Paths)

2 本は直列で進めます。1 本目（#3123）は Issue の Scope のとおりです。`scope-overlap.mjs --scope-plan` は最初のコードブロックしか読まないので、2 本目は手で突き合わせます。

### 1. 区切りを任意にする（#3123）

```
supabase/migrations/0047_goal_optional_period.sql
shared/src/types/goal.ts
shared/src/utils/goalAchievement.ts
shared/src/services/goalMapper.ts
shared/src/services/SupabaseGoalsService.ts
shared/src/services/DataService.ts
shared/src/components/goalTree/**
shared/src/components/timechart/**
shared/src/components/briefing/**
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
shared/src/generated/mcpToolCatalog.json
shared/tests/**
web/src/schedule/**
web/src/goals/**
web/src/briefing/**
web/tests/**
mcp-server/src/handlers/goalHandlers.ts
mcp-server/src/tools/goal.ts
mcp-server/src/utils/goalAchievement.ts
mcp-server/tests/**
.claude/docs/vision/db-conventions.md
.claude/docs/vision/plans/2026-12-15-timechart-list-and-free-period-goals.md
.claude/docs/requirements/tier-1-core.md
.claude/docs/requirements/mobile-scope.md
```

### 2. 一覧と、目標ごとのチャート（#3004）

```
shared/src/components/timechart/**
shared/src/components/goalTree/GoalDetailPanel.tsx
shared/src/components/index.ts
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
shared/tests/**
web/src/schedule/**
web/tests/**
.claude/docs/requirements/tier-1-core.md
.claude/docs/requirements/mobile-scope.md
```

---

## 作るものの詳細

### 1. 区切りを任意にする（#3123）

- **マイグレーション 0047**:
  - `period_kind` と `period_key` の NOT NULL を外す。
  - CHECK `goals_payload_period_pair`: 2 列は両方あるか両方無い。両方無いときは `start_date` がある（`end_date` は 0044 の CHECK が対で求める）。
  - `has_timechart boolean not null default false` を足す。
  - 今ある行は変わらない。RLS と Realtime は 0034 のまま効く。
- **型**: `Goal.periodKind` と `Goal.periodKey` を `| null` にします。型の誤りが出た所が、直す所の一覧になります。両方の `goalAchievement.ts` は、目印の行より下が同じ文であることをテストが見ているので、同じに直します。
- **親子の決まり**（アプリの `goalMapper` と MCP の `goalHandlers` の両方）:
  - 区切りの無い目標は、上の目標を持てない。
  - 年・月・週の目標は、区切りの無い目標を上の目標にできる。候補に出すのは、期間が重なるものだけ。
- **区切りを変える**: `GoalUpdates` に `periodKind` と `periodKey` を対で足します。
  - 「なし」にすると、今の期間（範囲が無ければ区切りの初日と末日）を開始日と終了日に書き、上の目標を外す。
  - 年・月・週にすると、開始日を含む区切りの鍵を書き、開始日と終了日を消す。上の目標が決まりに合わなくなるときだけ外す。
  - 下の目標が決まりに合わなくなる区切りは、選べなくして理由を 1 文で出す（例: 下に月の目標があるとき、月と週は選べない）。
  - 1 回の更新で書き、Undo の 1 手にする。
- **日付を変える・帯を動かす**: 区切りは変えず、開始日と終了日だけを書きます（2026-12-13 の回答のまま）。区切りの無い目標では「期間に戻す」を出しません。
- **追加の箱**: 区切りの選択に「期間を決める」を足し、選ぶと開始日（既定は今日）と終了日（既定は 30 日後）の欄が出ます。終了日が開始日より前なら追加できません。
- **絞り込み**: 種類に「期間を決めた目標」を足します。
- **Todo から目標を選ぶ欄**: 期間が今日を含む、区切りの無い目標も候補に出します。
- **MCP**: 区切りの無い目標が子や親に混ざっても失敗しないようにします。期間末の答えは、終了日を過ぎたら受け付けます。一覧の道具に出すことと、作る道具の引数は足しません。

### 2. 一覧と、目標ごとのチャート（#3004）

- **純関数 `timechartCharts.ts`**: カードの並び（「全体」、印のある目標を期間の始まりの順）、カードごとの期間・目標と Todo の数・進み具合・今日の位置、開くときの目盛りと基準の日。
- **`buildTimechartRows` の `rootGoalId`**: その目標と下の目標・Todo だけを、表示の範囲に関わらず行にします。「どの目標にもつながらない Todo」は出しません。
- **画面の状態**: 一覧か、開いているチャート（「全体」か目標）を `TimechartTab` が持ちます。タブを開き直すと一覧から始まります。開いている目標が消えたら一覧へ戻ります。
- **開く入口**: カード、目標の行のボタン、目標の詳細のボタン。行と詳細から開いても、一覧には足しません。
- **作る**: 既存の目標を選ぶと印を付け、選ばないと目標を作って印を付けます。作ったらそのチャートを開きます。どちらも Undo の 1 手です。
- **4 つの状態**: 読み込み中（カードの骨組み）、空（目標が 0 件のときは「全体」と「作る」の点線のカード）、エラー（再試行）、通常。

---

## Steps

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | #3005 が main に入る | 🤖 自律 | merge 済み |
| 2 | #3123 を実装する | 🤖 自律 | `node scripts/local-ci.mjs` が全ステップ通る。Scope の 1 つ目の外が 0 件 |
| 3 | マイグレーションを監査し、別の役が確かめる | 🤖 自律 | 直さないと通せない指摘 0 件 |
| 4 | #3004 を、#3123 のブランチの上に実装する | 🤖 自律 | 2 と同じ（Scope は 2 つ目） |
| 5 | #3004 を別の役が確かめる | 🤖 自律 | 3 と同じ |
| 6 | `supabase db push` | 🛑 人手 | `supabase migration list` で 0047 の Remote が埋まる |
| 7 | 2 本を下から順に merge する | 🤖 自律 | `merge-round` の事前確認が緑 |
| 8 | 実ブラウザで確かめる（Desktop と 390px） | 🤖 自律 | 一覧・作る・開く・戻る・区切りの変更・取り消しが動く。確認用の目標は消す |
| 9 | こうだいさんが画面を見る | 👀 目視 | 試作と見比べて、直すところを返す |

---

## Acceptance Criteria (機械検証可能)

- [x] 2 本の PR それぞれで `node scripts/local-ci.mjs` が exit 0
- [x] `shared/tests/goalMapper.test.ts`: 区切りの無い目標の読み書き、期間の無い区切りなしを断る、区切りの変更が 1 つの patch になる
- [x] `mcp-server/tests/goalAchievement.test.ts` の 2 つの文の一致と、区切りの無い目標を含む判定
- [x] 朝刊と夕刊の今のテストが変えずに通り、区切りの無い目標が欄に出ない
- [x] 区切りの変更と、追加の箱の「期間を決める」が、目標の作成と更新を 1 回ずつ正しい値で呼ぶ
- [x] `shared/tests/timechartCharts.test.ts`: カードの並び・数・進み具合・開くときの目盛り
- [x] 一覧 → カード → 「← 一覧」で戻れる。行と詳細からその目標のチャートを開ける
- [x] 作ったチャートが、読み直しのあとも一覧に残る
- [x] 文言のキーが en / ja の両方にある
- [ ] 完了時: この計画書の Status と `memory/chat-main.md` を、記録用のブランチで更新した

---

## Worklog

### 2026-12-16 — 手順 1〜8 が終わり、こうだいさんの目視だけが残っている

- **main に入ったもの**: #3005 = PR #3124（4075af5b）、#3123 = PR #3125（b130bf03）、#3004 = PR #3128（93524535）。0047 は merge の前に本番へ反映した。
- **スコープ逸脱**: なし。
- **AC 免除**: なし。朝刊の今のテストは、型が広がった分の 1 行（試験用の目標を作る関数の引数）だけを直した。期待する値は変えていない。
- **途中で出た判断の行き先**: 区切りの無い目標の置き場と朝刊の行き先は、`decisions/2026-12-16-free-period-goals-on-top-and-timechart-list-entry.md` に書いた。
- **画面で見つけて直したこと**: 390px 幅で目標のチャートを開くと、チャートの名前が幅 0 になっていた。スマホ幅では名前を 2 行目に出す。

---

## DB Migration Notes

1. ファイルは `supabase/migrations/0047_goal_optional_period.sql`。Claude Code は反映しません。
2. こうだいさんが、#3123 の worktree のフォルダで `supabase db push` を打ちます。
3. 反映のあと `supabase migration list` で確かめ、PR にコメントしてから merge します。

戻すときは、区切りの無い目標に鍵を入れてから NOT NULL を付け直す新しいファイルを足します。

---

## Risks

- **古い版のアプリ**: 配布の前に開いたままの画面は、区切りの無い目標を読むと期間の計算で失敗しえます。区切りの無い目標は新しい画面でしか作れず、使うのは 1 人なので、配布のあとに再読み込みすれば済みます。
- **スマホ用の MCP の Worker**: 12/09 の版のままです。区切りの無い目標を作ったあと、配り直すまでは、その目標を親に持つ目標を読む道具の表示が崩れることがあります。
- **jsdom で見えない所**: カードの並び、「← 一覧」の高さと色、スマホ幅のシート。実ブラウザで確かめます。

---

## References

- 目標の列: `supabase/migrations/0034_goals.sql`・`0044_goal_date_range.sql`
- 帯を動かしたときに書く範囲: `.claude/decisions/2026-12-13-quiet-save-status-and-timechart-range.md`

---

## Worklog

- 2026-12-15: 計画書を書いた。#3004 を 2 本に分け、1 本目を #3123 として起票した。「決めること」の 2 点は、Issue の推奨のとおりに置いた（こうだいさんの確認は、`supabase db push` の前に取る）。
