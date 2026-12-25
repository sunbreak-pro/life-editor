---
Status: COMPLETED # PR #2948 は 2026-12-01 に merge 済み。#2924 と #2934 は 2026-12-14 に close 済み
Created: 2026-12-01
Branch: claude/repeat-change-scope-2924
Owner-chat: main
---

# Plan: 繰り返しの設定の変更と「なし」で、3 択（この予定のみ / 以降 / すべて）を聞く（#2924）

仕様の元は Issue #2924 の本文と、本文の末尾にある「2026-11-30 の決定」です。この計画書は、その仕様をどういう仕組みで実装するかを決めます。Issue と食い違ったら Issue を優先し、食い違いを Worklog に書きます。

---

## Context

- **動機**: 繰り返しの設定の変更と「なし」は、聞かずに適用されます。その結果、消している途中の繰り返しに 3 択が出る、開いている予定が自分の変更で消える、効き始める日が今日になる、開いた画面と幅で結果が変わる、という 5 つの不具合が出ています（Issue の「いま何が起きているか」）。
- **制約**: DDL は足しません。DataService の境界（CLAUDE.md §3.1）を守り、書き込みはサービスか `useRoutinesAPI` を通します。実績（完了した行）は消しません（tier-1 の競合解決ルール 1）。
- **Non-goals**: 日付だけの変更・終日の切り替え・別の日へのドラッグ・リマインダーで聞くこと。Todo の繰り返し（#2674）。繰り返しの予定の Todo への変換（#2934。この計画の部品を使って次に作ります）。編集パネルの並びと見た目（#2936 で main に入っています。帯・下の行・変換のボタンの位置は変えません）。

### 仕組みの仮説（どういう順で動くか）

1. 編集パネル（`EventEditorPane`）は、繰り返しに入っている予定で繰り返しの欄が変わっていたら、保存の 1 回の押下をまるごと 1 回の呼び出し（`repeat.onSeriesSave`）でホストに渡します。繰り返しの変更、題名や時刻の変更、保留中のタグの書き込みが、同じ呼び出しに入ります。パネル自身は何も書きません。
2. ホスト（`useRepeatMutations`）は、その呼び出しを 3 択のダイアログに預けます。選ぶまで DataService への書き込みは 0 件です。キャンセルしたら預かったものを捨て、パネルは下書きを持ったまま開いています。
3. 選ばれたら、純粋な関数（`planRepeatScopeChoice`）が「3 つの範囲 × 2 つの操作」の 6 通りを書き込みの計画（データ）に直します。ホストは計画ごとの実行役を 1 つ呼びます。
4. 実行役は、サービスの 3 つの部品を順に呼びます。繰り返し全体を外す（今ある `detachRoutine`）、ある日で繰り返しを終わらせる（新しく足す）、1 件だけを繰り返しから外して飛ばす印を残す（新しく足す）、の 3 つです。設定の変更では、そのあとに今ある「予定から繰り返しを作る」（`convertEventToRoutine`）か、今ある設定の書き換え（`updateRoutine` と `reconcileRoutineScheduleItems`）をつなぎます。
5. 取り消しは、実行役が 1 回の保存につき 1 件だけ履歴に積みます。

---

## 検討した代替案（必須）

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| 「その日を飛ばす」を、その日のスキップ済みの行（`is_dismissed = true` で、元の繰り返しと `source_date` を持つ行）を 1 行足して表す | ✓ | — | — |
| 繰り返しに「飛ばす日の一覧」の列を足す | ✗ | DDL と db push が要り、merge と反映の順を誤ると本番の同期が止まります。今の生成の仕組みは「その繰り返しの行がある日は作らない」で動いていて、行で表せます | 飛ばす印の行が増えて一覧や集計に支障が出たとき |
| 「その日を飛ばす」ために、元の繰り返しをその日の前後で 2 本に分ける | ✗ | 「この予定のみ」を押すたびに繰り返しが 1 本増え、後ろの行をすべて付け替える書き込みが要ります | なし |
| 「以降」で元の繰り返しごと外す（今の削除の「以降」と同じ `detachRoutine(fromDate)`） | ✗ | 開いている予定より前の日の分が単発になり、「前の日までは元の繰り返しのまま」という表の結果になりません。終了日（`frequencyEndDate`、#2082）で終わらせれば、前の日の分は繰り返しのまま残ります | なし |
| パネルが今のまま `onDetach` / `onChange` / `onSave` を順に呼び、ホスト側で 1 つにまとめる | ✗ | 3 つの呼び出しが同じ押下のものだとホストが知る方法がなく、不具合 1 と 2（二重の質問、キャンセルしても半分入る）が残ります | なし |
| 設定の変更（すべて）の掃除を、今のまま見えている範囲に閉じる | ✗ | 範囲が Desktop・狭い幅・ほかの画面のパネルで違うので、結果が画面で変わります（不具合 5）。#2081 から、範囲の外の日は開いたときに作られるので、掃除を繰り返し全体に広げても穴は残りません | 掃除で消えた先の日が、開いても作り直されない例が見つかったとき |

- 2026-11-30 のこうだいさんの回答（Issue の「2026-11-30 の決定」）: 3 択の 6 マスは Issue の表のとおり。「すべて」で「なし」にしたとき過去の日の分は残す。設定の変更でも 3 択を出す。繰り返しを設定した最初の予定では 2 択にする。

---

## UI / UX の確認

- **デザインシステム**: Life Editor（https://claude.ai/artifact/KPdEWuLhoeL9MdzRRa43Aa）
- **採った案の場所**: 認識合わせのモックアップ https://claude.ai/artifact/UahRKo1yuk73JAFnZ6Mfm8 の「繰り返しを「なし」にして保存すると 3 択を聞き…」の節。手元の写しは main の checkout の `.claude/docs/reports/2026-11-30-schedule-repeat-and-panel-mockups.html`（git に入っていません）。
- **見せた範囲**: ダイアログ（題・質問・3 つの選択肢・キャンセル・反映する）と、選んだあとの週の表示の 3 通り。
- **こうだいさんの確認**: 2026-11-30。Issue の「2026-11-30 の決定」のとおりです。

ダイアログは今ある `RepeatScopeDialog` を使います。文言は次のとおりです。

| 場所 | 「なし」にした | 設定を変えた |
| --- | --- | --- |
| 題 | 繰り返しを「なし」にします | 繰り返しの設定を変えます |
| 質問 | どの範囲に反映しますか？（今の `scopeDescription`） | 同じ |
| 選択肢 | この予定のみ / この予定と今後の予定 / すべての予定 | 同じ |
| 確定のボタン | 反映する | 反映する |

- 3 つめの選択肢は「すべての予定」にします。今の `scopeAll`（「すべての予定（過去分も含む）」）は、題名・時刻の変更と削除のダイアログ用に残し、この 2 つの操作には新しいキーを足します。
- 繰り返しを設定した最初の予定を開いているときは、「この予定のみ」と「すべての予定」の 2 択にします。
- en の文言も足します（例: "Turn the repeat off" / "Change the repeat" / "All events" / "Apply"）。

---

## Scope (Touchable Paths)

Issue の Scope に、実装に要るファイルを足しています（足した行は、下の「Issue の Scope から足したもの」に理由を書きました）。

```
web/src/schedule/useRepeatEditorMutations.ts
web/src/schedule/useRepeatMutations.ts
web/src/schedule/useScheduleMutations.ts
web/src/schedule/repeatSeriesWrites.ts
web/src/schedule/ItemPanelHost.tsx
web/src/schedule/CalendarTab.tsx
web/src/schedule/ScheduleOverlays.tsx
web/src/schedule/useScheduleOverlays.ts
web/src/schedule/useScheduleWriteErrors.ts
web/src/schedule/useRepeatUndoGate.ts
shared/src/components/schedule/EventEditorPane.tsx
shared/src/components/schedule/RepeatScopeDialog.tsx
shared/src/utils/seriesEditSequence.ts
shared/src/utils/eventEditorSave.ts
shared/src/hooks/useScheduleItemsRoutineSync.ts
shared/src/hooks/useRoutinesAPI.ts
shared/src/services/SupabaseRoutinesService.ts
shared/src/services/DataService.ts
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
web/tests/**
shared/tests/**
.claude/docs/requirements/tier-1-core.md
.claude/decisions/**
.claude/docs/vision/plans/2026-12-01-repeat-change-scope-dialog.md
```

**Issue の Scope から足したもの**

- `shared/src/services/DataService.ts` と `shared/src/hooks/useRoutinesAPI.ts`: サービスに部品を足すと、インターフェースと、書き込みを包む hook も変わるためです。
- `web/src/schedule/ScheduleOverlays.tsx` と `useScheduleOverlays.ts`: ダイアログの題と選択肢の数を、預かった依頼の種類で切り替える場所です。
- `web/src/schedule/useScheduleWriteErrors.ts` と `useRepeatUndoGate.ts`: 失敗の文言の種類と、取り消しの前の確認の種類を足すときだけ触ります。
- i18n の 2 ファイル: Issue の「文言は en と ja の両方に入れます」に当たります。キーを足すだけで、今あるキーは書き換えません。
- テストは、Issue に挙げた 7 本のほかに、古い動きを固定しているテスト（聞かずに適用されることを確かめているもの）と、DataService のスタブを直します。直したファイルは Worklog に並べます。

この一覧の外のファイルを変える必要が出たら、実装せずに notes に書きます（方針「実装中スコープ凍結」）。

---

## 設計

### 1. 編集パネルからホストへの渡し方（shared）

`EventEditorRepeat`（`EventEditorPane.tsx`）に、任意のメンバーを 1 つ足します。

```ts
/**
 * A repeat change, or "none", on an item that ALREADY belongs to a series
 * (#2924). One call carries the whole save press. The host asks the scope
 * once and writes nothing until it is answered; a cancelled question leaves
 * the pane's draft as it is.
 */
onSeriesSave?: (press: {
  /** null = "none" was picked. */
  repeat: Partial<FrequencyEditorValue> | null;
  /** The same press's field patch; empty when only the repeat moved. */
  fields: EventEditorPatch;
  /** The staged tag write, to run only after the scope is chosen. */
  commitTags?: () => void;
}) => void;
```

- `save()` は、`repeatDirty` で、開いている予定が繰り返しに入っていて（`repeat.value != null`）、`onSeriesSave` があるときに、この 1 回だけを呼んで終わります。`onDetach`・`onChange`・`tagDraft.onSave`・`onSave` は呼びません。
- それ以外（単発の予定を繰り返しにする、繰り返しの欄を触っていない）は、今の順のままです。単発の予定を繰り返しにするときは聞きません。
- #2936 で入った帯・下の行・変換のボタンには触りません。触るのは `save()` と `EventEditorRepeat` の型だけです。

### 2. 預ける依頼と、計画への直し方（shared）

- `useRepeatMutations` の `scopeRequest` に、繰り返しの依頼を足します。形は `{ mode: "repeat"; item; patch; repeat: Partial<FrequencyEditorValue> | null; commitTags? }` を想定します（今ある `"edit"` / `"delete"` の依頼は変えません）。`useScheduleOverlays` が見ているのは `mode` だけなので、型を合わせます。
- `planRepeatScopeChoice`（`seriesEditSequence.ts`）に、繰り返しの依頼の分岐を足します。戻り値に 6 つの種類を足します。

| 範囲 | 設定を変えた | 「なし」にした |
| --- | --- | --- |
| すべて | `repeat-change-all` | `repeat-off-all` |
| 以降 | `repeat-change-future` | `repeat-off-future` |
| この予定のみ | `repeat-change-this` | `repeat-off-this` |

- **基準の日**は、開いている予定の、保存の前の日付（`item.date`）です。同じ保存で日付を動かしていても、分ける位置は動かす前の日で決めます。今日（`today`）は「すべて × なし」の境目だけに使います。
- **「以降」が「すべて」と同じになるとき**（基準の日が繰り返しの開始日 `frequencyStartDate` 以前）は、計画を「すべて」の種類に直します。ダイアログも、同じ条件で「以降」の選択肢を出しません。条件を判定する純粋な関数を 1 つ `seriesEditSequence.ts` に置き、計画とダイアログの両方がそれを使います。開始日を持たない古い繰り返しは 3 択のままにします。
- 繰り返しが一覧に無い（読み込まれていない）ときは、「設定を変えた」は今と同じく繰り返しの設定だけを書き、「なし」は「すべて」と同じに扱います。

### 3. サービスの部品（shared）

今ある `detachRoutine(id, today, { keepItemIds })` は変えません。「すべて × なし」は、これを基準の日ではなく今日で呼ぶ今の動きそのものです（開いている予定を `keepItemIds` に入れます）。新しく 2 つ足します。名前と引数は下のとおりを想定しますが、同じ結果になるなら `detachRoutine` の opts を広げる形でもかまいません（変えたら Worklog に書きます）。

**ある日で繰り返しを終わらせる: `endRoutineSeries(id, fromDate, { keepItemIds })`**

1. その繰り返しの、消えていない行をすべて読みます（`detachRoutine` と同じページ送り）。
2. `start_at >= fromDate` の行を分けます。未完了で、`keepItemIds` に無い行はソフトデリートします。完了した行と `keepItemIds` の行は、繰り返しとの結び付きを外します（`routine_item_id` と `source_date` を null にし、`items_meta.updated_at` を進めます）。`fromDate` より前の行には触りません。
3. 結び付きを外した行に、繰り返しのタグを**写します**。`handOverTagAssignments` は元のタグを消すので、繰り返しが残るこの部品では使えません。元を残す写し方を足します。
4. 繰り返しの終了日を `fromDate` の前日にします（`frequency_end_date`。`updated_at` も進めます）。繰り返しは消しません。
5. 戻り値は `{ deletedScheduleItemIds, detachedItems, previousEndDate }` です。

**1 件だけを繰り返しから外し、その日を飛ばす: `releaseRoutineOccurrence(itemId)`**

1. その行の `routine_item_id` と `source_date` を読みます。繰り返しに入っていなければ何もしません。
2. 結び付きを外し、繰り返しのタグを写します。
3. 同じ繰り返し・同じ `source_date` で、スキップ済み（`is_dismissed = true`）の行を 1 行足します。これが「飛ばす印」です。題名と時刻は繰り返しの値にします。生成の仕組みは、その繰り返しの行がある日には作らないので、その日は作り直されません。スキップ済みの行はカレンダーに出ません（`useVisibleRangeItems.ts` が外します）。今日の分だけ、右のパネルの「スキップした予定」の一覧に出ます。
4. 手順 2 と 3 のあいだに、いつも動いている今日の生成が同じ日の行を先に作ることがあります。足す行が一意制約（23505）で弾かれたら、その日を持っている行をスキップ済みにします。
5. 戻り値は `{ routineId, sourceDate, placeholderId }` です。

**戻すための部品**は今あるものを使います。ソフトデリートした行は `bulkRestoreScheduleItems`、結び付きは `reattachRoutineOccurrences`、終了日は `updateRoutine`、飛ばす印は `bulkSoftDeleteScheduleItems` です。順番は、今の `detachRoutine` の取り消しと同じく「行を戻す → 結び付きを戻す → 繰り返しを戻す」にします。飛ばす印を消すのは、結び付きを戻す前です（同じ日を 2 行が持てないためです）。

新しいメソッドは `DataService.ts` のインターフェースと `PHASE2_ROUTINES_METHOD_NAMES` に足し、`useRoutinesAPI` に包みを足します。テストのスタブ（`stubDataService` / `makeDS` など）も合わせます。

### 4. 作り直しの直し（shared）

`reconcilePass`（`useScheduleItemsRoutineSync.ts`）に、任意の 4 つめの引数 `opts?: { keepItemIds?: string[]; sweepWholeSeries?: boolean }` を足します。

- `keepItemIds` の行は、新しい設定で発火しない日にあっても消しません（不具合 3）。
- `sweepWholeSeries` が true のとき、消す側だけは `dateRange` で絞りません。作る側は今のまま `dateRange` の中だけです。範囲の外の日は、開いたときに `fillRoutineItemsForDateRange` が作ります。
- 引数を渡さない今の呼び出しの動きは変えません。関数の上のコメント（消す側を範囲に閉じる理由）は、新しい引数に合わせて直します。

### 5. 6 通りの実行（web）

実行役は `useRepeatMutations.ts` か `useRepeatEditorMutations.ts` に置きます。どちらも、書き込みを順に待ち、失敗を文言で知らせ、最後に必ず読み直します。ダイアログの答えが出る前に、画面の楽観的な書き換えをしません。

| 種類 | 書き込みの順 |
| --- | --- |
| `repeat-off-all` | `detachRoutine(routineId, 今日, keep = 開いている予定)`。今の `handleDetachRepeat` の中身です |
| `repeat-off-future` | `endRoutineSeries(routineId, 基準の日, keep = 開いている予定)` |
| `repeat-off-this` | `releaseRoutineOccurrence(開いている予定)` |
| `repeat-change-all` | `updateRoutine(新しい設定)` → `reconcileRoutineScheduleItems(…, { keepItemIds: [開いている予定], sweepWholeSeries: true })`。今の `runSeriesFrequencyEdit` の中身に引数を足したものです |
| `repeat-change-future` | `endRoutineSeries(routineId, 基準の日, keep = 開いている予定)` → 開いている予定から新しい繰り返しを作る（今の `convertSeed`。開始日は基準の日）→ 見えている範囲を埋める |
| `repeat-change-this` | `releaseRoutineOccurrence(開いている予定)` → 開いている予定から新しい繰り返しを作る（今の `convertSeed`）→ 見えている範囲を埋める |

- **新しい繰り返しの中身**（以降・この予定のみ）は、元の繰り返しの題名・時刻・リマインダーに、同じ保存の題名・時刻の変更を重ねたものです。設定は、元の設定に今回の変更を重ねます。終了日は、今回の変更に無ければ元の終了日を引き継ぎます。
- **同じ保存の題名・時刻・日付・メモ・終日の変更**は、選んだ範囲に合わせて 1 回で当てます。
  - 「なし」の 3 通り: 開いている予定は単発になるので、その 1 件に当てます。
  - 「設定を変えた × この予定のみ / 以降」: 開いている予定に当て、新しい繰り返しのひな形にもなります（上の「新しい繰り返しの中身」）。
  - 「設定を変えた × すべて」: 題名と時刻（`seriesPropagatableFields` が拾う分）は、今の「すべて」の編集と同じく、ひな形と、手で直していない行に当てます（今の `edit-series` の `fromDate = "0000-01-01"` と同じ書き込み）。残りは開いている 1 件に当てます。
- **タグ**: `commitTags` は、範囲が選ばれたあと、構造を変える書き込みの前に 1 回呼びます。タグの書き込み先は今のまま（繰り返しに入っている予定では繰り返し）です。結び付きを外す部品がタグを写すので、単発になった予定にも変えたあとのタグが付きます。
- **選択**: 開いている予定はどの種類でも残るので、選択は外しません。
- **取り消し**: 1 回の保存につき、`push` を 1 回だけ呼びます。中身は上の書き込みを逆の順に戻すものです（新しい繰り返しを作った種類は、今の `convertSeed` の戻し方 = 種の予定を残して外す、を先に行います）。同じ保存の題名・時刻の変更も同じ 1 件に入れ、`applyOccurrencePatch` には `skipUndo` を渡します。タグの取り消しは、今のままタグの層が持ちます。取り消しとやり直しの本体は、書き込みが届かなかったら投げます（今の決まり）。
- **失敗**: 1 つめの書き込みが届かなかったら、何も変わっていないことを文言で知らせて終わります。途中で届かなかったら、今ある `series-partial` と同じ考え方の文言を出します。種類が足りなければ `useScheduleWriteErrors.ts` に足します。
- **`ItemPanelHost` と `CalendarTab`** は、同じ hook から同じ `onSeriesSave` を配線します。違いは見えている範囲（埋める範囲）だけになり、消す側の結果は同じになります。今の `handleChangeRepeat`（単発から繰り返しへ）と、`handleDetachRepeat` を使うほかの入口は残します。

### 6. ダイアログ（shared と web）

- `RepeatScopeDialog` に、任意の `scopes?: RepeatScope[]` を足します。渡したものだけをラジオに出します。省いたら今の 3 つです。
- `ScheduleOverlays.tsx` は、依頼が繰り返しのとき、題・3 つめの選択肢・確定のボタンを新しいキーにし、最初の予定のときは `scopes` を `["this", "all"]` にします。「以降」の下の注意書き（タグは戻りません）は、削除のダイアログだけのままにします。

### 7. 文書

- 決定の記録 `.claude/decisions/2026-11-30-ask-scope-on-repeat-change.md` は、この PR ではなく、記録用の PR #2947 で先に main に入れます（`D-20260916-sched-2.md` の `superseded-by` と、回答の一覧表の行も同じ PR です）。回答の一覧表は記録用のブランチだけが書く決まりで、実装のブランチに決定の記録を載せると文書の検査を通せないためです。
- `tier-1-core.md` の Schedule の節で、3 択の対象の説明に、繰り返しの設定の変更と「なし」を足します。「掃除と再生成は表示中の範囲に閉じる」の文は、繰り返しの設定を変えたときの掃除が繰り返し全体に広がったことに合わせて直します。

---

## Steps

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | サービスの 2 つの部品と、`useRoutinesAPI` の包み、スタブ | 🤖 自律 | `shared/tests/detachRoutine.test.ts` か新しいテストが、分け方・終了日・飛ばす印・23505 のときの動きを確かめている |
| 2 | `reconcilePass` の `keepItemIds` と `sweepWholeSeries` | 🤖 自律 | `shared/tests/reconcileRoutine.test.tsx` に 2 本 |
| 3 | 計画の関数（6 種類、最初の予定の判定） | 🤖 自律 | `shared/tests/seriesEditSequence.test.ts` |
| 4 | `EventEditorPane` の `save()` と `onSeriesSave` | 🤖 自律 | `shared/tests/eventEditorRepeatDraft.test.tsx` |
| 5 | `RepeatScopeDialog` の `scopes` と文言 | 🤖 自律 | `shared/tests/repeatScopeDialog.test.tsx`、i18n のテスト |
| 6 | 実行役 6 つ、取り消し、失敗の知らせ | 🤖 自律 | `web/tests/useRepeatMutations.test.tsx`、`repeatSeriesWrites.test.tsx`、`useScheduleMutations.test.tsx` |
| 7 | `CalendarTab` と `ItemPanelHost` と `ScheduleOverlays` の配線 | 🤖 自律 | 2 つの入口で同じ書き込みになることを確かめるテスト |
| 8 | 決定の記録と `tier-1-core.md` | 🤖 自律 | `LC_ALL=C bash scripts/docs-lint.sh` exit 0 |
| 9 | 全体確認、別の目での確認、PR、merge | 🤖 自律 | `node scripts/local-ci.mjs` の全ステップが 0 |
| 10 | 画面の確認（Desktop と 768px 未満で 6 通り） | 👀 目視 | merge のあと、メインのチャットが行う |

- [x] 1 サービスの部品
- [x] 2 作り直しの直し
- [x] 3 計画の関数
- [x] 4 編集パネル
- [x] 5 ダイアログ
- [x] 6 実行役
- [x] 7 配線
- [x] 8 文書
- [x] 9 全体確認から merge まで（PR #2948 を 2026-12-01 に merge）
- [x] 10 画面の確認（#2924 のコメントに実ブラウザでの 6 通りの確認があり、2026-12-14 に close）

---

## Acceptance Criteria (機械検証可能)

Issue の完了条件を写し、テストの置き場を添えます。

- [x] 繰り返しに入っている予定で、繰り返しの設定を変えて保存すると `requestScope`（か同じ役目の預け口）が 1 回呼ばれ、選ぶまで DataService への書き込みが 0 件である。「なし」も同じ。
- [x] 3 択をキャンセルすると、繰り返しの更新も、行の更新も、タグの更新も呼ばれない。パネルの下書きは残る。
- [x] 繰り返しの変更と題名の変更を 1 回の保存で行ったとき、ダイアログが 1 回だけ出る。
- [x] 3 つの選択肢 × 2 つの操作の 6 通りで、Issue の表の結果になる。
- [x] 毎週火曜を水曜に変えて「すべて」を選んだとき、開いている火曜の行がソフトデリートされない。
- [x] 来月の予定を開いて「以降」で「なし」にしたとき、今日からその日の前日までの行が消えず、繰り返しに入ったままである。
- [x] 「すべて」で「なし」にしたとき、今日より前の日の分がソフトデリートされず、`routineId` が外れて残る。
- [x] 繰り返しの最初の予定を開いて保存したとき、ダイアログの選択肢が 2 つである。
- [x] 「この予定のみ」のあと、その日を含む範囲で `ensureRoutineItemsForDateRange` を走らせても、元の繰り返しの行がその日に増えない。
- [x] `ItemPanelHost` から同じ操作をしたときの DataService への書き込みが、`CalendarTab` と同じである（埋める範囲の引数を除く）。
- [x] 1 回の保存で、取り消しの履歴に積まれるのが 1 件である（タグの分を除く）。取り消すと、繰り返しと行が保存の前の状態に戻る。
- [x] `.claude/decisions/` に D-20260916-sched-2 を置き換える決定の記録があり、`tier-1-core.md` の 3 択の対象に、繰り返しの変更と「なし」が入っている。
- [x] `node scripts/local-ci.mjs` の全ステップが終了コード 0。（PR #2948 を全体確認のあとに merge）
- [x] PR の差分が ±2500 行以内（テストを含む）。超過を了承して merge した（PR #2948 は +3716 -248。下の Worklog 参照）。

---

## Risks / Known Issues 参照

- **今日の生成との競り合い**: 結び付きを外してから飛ばす印を足すまでのあいだに、今日の生成が同じ日の行を作ることがあります。設計 3 の手順 4 で受けます。テストで 23505 の枝を確かめます。
- **古い動きを固定しているテスト**: `web/tests/useRepeatMutations.test.tsx` などに、聞かずに適用されることを確かめているテストがあります。実装の前に grep で洗い出し、仕様の変更として直します（消しません）。
- **jsdom にはレイアウトが無い**: ダイアログと編集パネルのテストは、座標に頼らない形（role・名前・DOM の順）で書きます。
- **スキップ済みの行の見え方**: 飛ばす印は、今日の分だけ「スキップした予定」の一覧に出ます。そこから戻すと、同じ日に単発の予定と繰り返しの予定が並びます。画面の確認で見え方を確かめ、紛らわしければ別の Issue にします。
- **同じ保存でタグも変えたとき**: タグの変更は、今のまま元の繰り返しに入ります。「この予定のみ」でも、元の繰り返しのほかの日のタグが変わります。今の動きを保つための割り切りで、PR の「確かめていないこと」に書きます。

---

## References

- Issue #2924（仕様と 2026-11-30 の決定）、#2934（この部品を使う次の作業）
- 置き換える決定: `.claude/decisions/D-20260916-sched-2.md`
- 規約: `.claude/docs/vision/db-conventions.md` §10（`updated_at` を進める決まり）、`.claude/docs/requirements/tier-1-core.md` の Schedule の競合解決ルール
- related skills: `test-writing`、`add-feature`

---

## Worklog

### 2026-12-01 実装（wf-2924）

**計画と違えたところ**

- `endRoutineSeries` は、終了日を先に書いてから行を分けます。計画の手順は「行を分ける → タグを写す → 終了日」でした。先に行を消すと、終了日が入るまでのあいだに今日の生成が同じ日の行を作り直せるためです。終了日の書き込みが届かなければ、ほかに何も変わっていない状態で失敗します。すでに早い終了日を持つ繰り返しは、その日を延ばしません。
- 「以降」が「すべて」と同じになるかの判定（`futureIsWholeSeries`）は、`seriesEditSequence.ts` の中だけに置き、外へ出していません。`shared/src/index.ts` が Scope の外で、web から新しい関数を読めないためです。ダイアログの選択肢は、ホスト（`handleSeriesSave`）が `planRepeatScopeChoice` に「以降」を尋ね、「すべて」の計画が返ったら 2 択にします。計画とダイアログが同じ関数を通る点は、計画どおりです。
- 依頼の型は、`RepeatScopeRequest` を `mode: "repeat"` を足した和型にしました（`commitTags` と選択肢の一覧は、web の `ParkedScopeRequest` だけが持ちます）。計画の種類 6 つは、`RepeatOffPlan` と `RepeatChangePlan` の 2 つの形にまとめました。
- `useRoutinesAPI` の `endRoutineSeries` と `releaseRoutineOccurrence` は、書き込みのあとに戻し方（reversal）を返し、自分では履歴に積みません。Schedule の実行役が、1 回の保存を 1 件にまとめて積むためです。`detachRoutine` の `reversible` と同じ形です。
- `handleChangeRepeat` の繰り返しの側と `handleDetachRepeat` は、それぞれ「すべて」の実行役（`runChangeAll` / `runOffAll`）を呼ぶ形に直しました。どちらも `onSeriesSave` を配線しないホストのための入口として残っています。このため、配線しないホストでも、設定の変更で開いている予定を残し、掃除を繰り返し全体に広げます。
- 新しい繰り返しの開始日は、保存で開始日を変えていなければ、変換が予定の日（#2098）を使います。計画の「開始日は基準の日」と同じ結果になるのは、同じ保存で日付を動かしていないときです。日付も動かしたときは、動かした先の日から始まります。
- 新しい繰り返しを作れなかったとき（「以降」と「この予定のみ」）は、`attach` ではなく新しい種類 `split-partial` で知らせます。元の繰り返しはすでに分かれていて、「この予定は変更されていません」が成り立たないためです。分けた分は取り消しの履歴に 1 件で積みます。
- 取り消しの前の確認（`useRepeatUndoGate.ts`）は、今ある `this` / `future` / `all` の文言で足りたので、触っていません。
- 新しい文言のキーは `repeatOffScopeTitle` / `repeatChangeScopeTitle` / `repeatScopeAll` / `repeatScopeConfirm` / `repeatSplitPartialFailed` です（ja と en）。
- 決定の記録は、この PR から外しました。実装役は計画どおり `.claude/decisions/` に写しましたが、回答済みの決定には回答の一覧表（`.claude/comm/decisions/ANSWERS.md`）の行が要り、そのファイルは記録用のブランチだけが書く決まりです。全体確認が、行が無いと docs-lint で、行を足すと scope-overlap で落ちました。メインのチャットが、決定の記録・`D-20260916-sched-2.md` の `superseded-by`・一覧表の行を PR #2947 で先に main に入れ、このブランチからは外しました。ファイル名の日付は、決めた日の 2026-11-30 に直しています。

#### 2026-12-01 別の目での確認（role-qa）を受けた直し

- `releaseRoutineOccurrence` は、その日を飛ばす印を書けなかったとき、外した結び付きを戻してから投げます。`endRoutineSeries` は、行の処理に失敗したとき、ゴミ箱へ送った行・外した結び付き・終了日の順に戻してから投げます。どちらも戻せたときは「変更されていません」の文言が事実になります。
- 戻す書き込みも失敗したときは、新しい `RoutineSplitPartialError` を投げます。フックは新しい終了日を塗ったままにし、実行役は下の新しい種類で知らせます。web から判定の関数を読むため、`shared/src/index.ts` に 1 つの export を足しました（計画の Scope の外です）。印を書く部分は `holdSkippedDay` に分けたので、`scheduleMetaRoleGuard.test.ts` の一覧の行も `holdSkippedDay → event` に変わりました。
- タグの保存（`useEventTagDraft` の `save`）は、書き込みが終わると解決する Promise を返します。`runRepeatPlan` はそれを待ってから分割に進みます。タグの保存が失敗しても分割は続けます。タグの層が自分で知らせ、繰り返しの変更は別の操作だからです。
- 小さな直しを 3 つ足しました。変換中の行への 2 回目の保存と、繰り返しから外れた行への保存は、黙って捨てずに `update` で知らせます。設定の変更の分割の取り消しのラベルは `updateRoutine` にしました。「どの画面でも同じ書き込み」のテストは 6 通りすべてを表で回します。
- 戻す書き込みも失敗したときの知らせは、新しい種類 `split-rollback-failed`（文言のキー `repeatSplitRollbackFailed`、「繰り返しの変更を途中までしか保存できませんでした。画面を読み込み直して、予定を確かめてください。」）にしました。`split-partial` の文は新しい繰り返しを作れなかったときの文で、「なし」の経路では事実と合わないためです。`split-partial` は、その場合のために今のまま残しています。

**直した古いテスト**

- `shared/tests/eventEditorRepeatDraft.test.tsx`: 「commits the repeat and the fields in one press」「sends no field patch when only the repeat moved」「defers the detach to the button too」の 3 本を、`onSeriesSave` に 1 回で渡す形に書き直しました。`onSeriesSave` を配線しないホストの順を確かめる 1 本を足し、元の 1 本目の中身はそこに移しました。
- `web/tests/useRepeatMutations.test.tsx`: 「turning a repeat off」の 4 本、「edits the template and reconciles for a row that already repeats」、取り消しの「records turning a repeat OFF ...」「records a rhythm change ...」、失敗する取り消しの N-05 の 2 本と N-14（repeat-OFF）を、保存 → ダイアログの「すべて」を経る形に書き直しました。書き込みの中身の確かめ方は変えていません。
- `shared/tests/scheduleMetaRoleGuard.test.ts`: `SupabaseRoutinesService` の items_meta の DELETE の一覧に、`releaseRoutineOccurrence → event`（payload の INSERT が弾かれたときの後始末）を足しました。
- `web/tests/useScheduleMutations.test.tsx`・`web/tests/duplicateWithTags.test.tsx`・`web/tests/repeatSeriesWrites.test.tsx`: 新しい 2 つの書き込みを引数に足しただけです。

**Scope の外で気づいたこと**

- `tier-1-core.md` の「窓の外は自動では拾われない」（#408 の実測）は、#2081 で移動のたびに埋めるようになったので古くなっています。今回は掃除の範囲の文だけを直しました。
- PR の差分は、計画の目安の ±2500 行を超えます（コードとテストで約 2900 行、計画書と決定の記録を足すと約 3200 行）。内訳は、テスト（約 1300 行。うち 2 つのサービスを同じ表で動かすための `shared/tests/helpers/fakePostgrest.ts` が約 230 行）と、`useRepeatEditorMutations.ts` の書き直し（約 680 行。既存の 2 つの関数を引数つきに直した分のインデントの差も含みます）です。

### 2026-12-25 完了の整理

- 完了条件の未チェック 4 行を、PR #2948 の merge（2026-12-01）と #2924 の close（2026-12-14）を根拠に埋めた。差分の上限は超えたまま、超過を了承して merge している。
