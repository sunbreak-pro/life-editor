---
Status: IN PROGRESS
Created: 2026-12-13
Branch: claude/settings-repeat-list-3040 → claude/schedule-side-column-2990 → claude/schedule-narrow-filter-drawer-3041 → claude/agenda-click-complete-3006
Owner-chat: main
---

# Plan: 予定の右の欄を「今日の流れ」だけにし、追加と絞り込みを欄の上へ移す

対象の Issue は #2990（絞り込みと追加を右の欄へ移す）・#3040（設定の「予定」に繰り返しの一覧を置く）・#3041（スマホ幅の絞り込みのボタンで左の欄を開く）・#3007（一覧のすぐ上に種類のタブを置く）・#3006（左クリックで完了・右クリックで編集）です。決定の記録は [`decisions/2026-12-13-schedule-side-column-homes.md`](../../../decisions/2026-12-13-schedule-side-column-homes.md) です。

---

## Context

- **動機**: こうだいさんが 2026-12-08〜10 に試作へのコメントで、予定の上の帯の絞り込みと追加を右の欄へ寄せ、右の欄の 3 つのタブを「今日の流れ」だけにするよう依頼しました。2026-12-13 に、タブをなくすと消える機能の行き先 4 点が決まったので、実装の順番と範囲を決めます。
- **仕組みの仮説**: 絞り込みの状態は今も `useScheduleGridFilters`（カレンダーに出す行を決めるフック）の 1 か所にあります。ここに種類（すべて・予定・Todo）の状態を足し、同じ絞り込みを今日の流れの行にも通します。右の欄は `ScheduleSidebar` が 3 つのタブの中身を切り替えているので、タブをやめて 1 本の並び（追加 → 絞り込み → 種類のタブ → 一覧）にします。Desktop の上の帯は、右の欄が開いているあいだだけ絞り込みと追加を出さないようにします。スマホ幅は同じ `ScheduleSidebar` を左から出る欄に描いているので、欄の中身は Desktop の作業で一緒に変わり、スマホ幅だけの作業は絞り込みのボタンの行き先と件数の印になります。
- **制約**:
  - 消える機能は、行き先を先に作ってから消します。繰り返しの一覧は、設定に置く PR を先に入れます。
  - 4 本の PR は、`CalendarTab.tsx`・`ScheduleSidebar.tsx`・文言の catalog（`ja.json` / `en.json`）を続けて触るので、並列にせず 1 本ずつ入れます。
  - 1 Issue = 1 ブランチ = 1 PR（CLAUDE.md §7.2）。#2990 を 3 本に分けるので、設定の一覧は #3040、スマホ幅の分は #3041 に分けました。
  - DDL はありません。
- **Non-goals**:
  - 今日の流れに祝日の行を足すこと（今も出していません）。
  - 繰り返しの編集の画面を設定に作ること（編集は、カレンダーに出ている回を開いて行います）。
  - #2980（繰り返しを隠したときのボタンの文言と件数の印）。右の欄を閉じているあいだの上の帯のボタンは、今の形のまま戻します。2026-12-13 の回答で、#2980 は帯のボタンだけを直す範囲に書き直し、この計画書の外の 1 本の PR で入れます。
  - 試作の Artifact の更新（下の「UI / UX の確認」の未対応の行）。

### この形にすると消えるもの

決定の形（右の欄は今日の流れだけ、Todo に絞ったときだけ「その他の Todo」）から、Todo タブにあった 4 つと、繰り返しタブにあった 1 つは行き先が無くなります。どれも 2026-12-13 の材料のページには書いていなかった細部なので、最終報告でこうだいさんに知らせます。

| 消えるもの | いまの場所 | 代わり |
| --- | --- | --- |
| Todo の一覧の日付を前後に動かす行（‹ 日付 › と「今日」） | Todo タブの上 | スマホ幅は月の日付を押すと今日の流れがその日になります。Desktop は代わりがありません（今日の流れは今日だけ）。 |
| Todo タブだけの絞り込み（今日 / その他・タグ） | Todo タブの絞り込みのボタン | 右の欄の「タグで絞り込む」が「その他の Todo」にも効きます。 |
| 今日の Todo の行の「その他へ移す」「編集」「削除」のアイコン | Todo タブの行（Desktop） | 編集と削除は行の右クリックで開くパネルから。日付を外す操作は Todo の詳細から。 |
| 「＋ 本日分に追加」（今日の Todo を作るリンク） | Todo タブの見出し | 欄の上の「予定を追加」から Todo を選びます。 |
| 繰り返しの一覧から「詳細を編集」に入る道（スマホ幅は行を押すと編集に入る） | 繰り返しタブの行と、行を押して開くパネル | 設定の一覧の「次の回を表示」で回を開き、そこから編集します。 |

---

## 検討した代替案（必須）

こうだいさんへの選択肢と回答（2026-12-13、AskUserQuestion）を転記します。

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| 「その他の Todo」は、種類のタブで Todo に絞ったときだけ下に出す | ✓ | — | — |
| 「その他の Todo」を今日の流れの下にいつも置く | ✗ | 欄が長くなり、今日の流れだけを並べる形から離れる | Todo に絞る 1 手間で使われなくなったとき |
| 「その他の Todo」を予定の画面からなくす | ✗ | ドラッグで日時を付ける操作と、ほかの日の Todo の一覧がなくなる | — |
| 繰り返しの一覧を設定の「予定」へ移す | ✓ | — | — |
| 繰り返しの一覧をなくす | ✗ | 回が 1 つも無い繰り返しを画面から消せなくなる | — |
| 繰り返しの一覧を右の欄の下に折りたたむ | ✗ | 「繰り返しタブはいらない」というコメントから離れる | — |
| スマホの絞り込みを左の欄にまとめる（#2981 は閉じる） | ✓ | — | — |
| スマホの絞り込みのダイアログも残す（#2981 を実装） | ✗ | 同じチェックが 2 か所に並ぶ | — |
| スマホの一覧はタップで完了・長押しで編集 | ✓ | — | — |
| スマホの一覧はいまのまま（タップで編集） | ✗ | こうだいさんがパソコンと同じ考え方にそろえるほうを選んだ（推奨はこちらだった） | 誤って完了を付ける事故が続いたとき |
| スマホの予定の行（Todo でない行）は、押すと今のとおり編集を開く | ✓ | — | — |
| スマホの予定の行は、押しても開かず、長押しで編集 | ✗ | 予定には完了が無く、押しても何も起きないように見える | — |
| Todo の行の右端の丸を残す | ✓ | — | — |
| Todo の行の右端の丸をなくす | ✗ | Todo に絞っているあいだ、行が Todo だと分かる目印が残らない | 丸が邪魔だという声が出たとき |
| 4 本を 1 本の PR にまとめる | ✗ | 差分が大きく、消える機能の行き先を先に作る順番を守れない | — |
| Desktop とスマホ幅を並列の 2 本にする | ✗ | 同じ `ScheduleSidebar.tsx` と catalog を書き換えるので必ず衝突する | — |

---

## UI / UX の確認

- **デザインシステム**: Life Editor（https://claude.ai/artifact/KPdEWuLhoeL9MdzRRa43Aa）
- **採った案の場所**:
  - 右の欄の並び: 試作（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu）の「アプリ全体（Desktop / スマホ）」の Tweaks の `schedulePanelPlan` =「絞り込みを右の欄へ」
  - 種類のタブ: 同じ試作の `scheduleKindTabsPlan` =「種類のタブを一覧のすぐ上へ」
  - 左クリックで完了: 同じ試作の `scheduleClickPlan` =「左クリックで完了・右クリックで編集」
  - 「その他の Todo」・設定の繰り返しの一覧・スマホの絞り込み: 材料のページ（https://claude.ai/artifact/W2Yr7dwiVo5DKWN4G4Thn7、`docs/reports/2026-12-13-schedule-side-column-decisions.html`）の各節の図
- **見せた範囲**: Desktop とスマホ幅の右の欄の並び（通常の状態）。読み込み中・空・エラーの 3 状態と、長押しの途中の画面は見せていません。今の部品の状態をそのまま使います。
- **こうだいさんの確認**: 2026-12-08〜10 に試作へのコメントで 3 つの案を依頼し、Issue にしました。2026-12-13 に材料のページの 4 点に回答しました（上の表）。同じ日に、#3006 のスマホ幅の細部 2 つを、実際の画面の撮影つきの質問のページ（https://claude.ai/artifact/XSfcTYrCcHmcYccF1fFXv6、`docs/reports/2026-12-13-agenda-row-press-questions.html`）で聞き、2 つとも推奨の選択肢で回答を受けました（上の表の「スマホの予定の行（Todo でない行）は、押すと今のとおり編集を開く」から「Todo の行の右端の丸をなくす」までの 4 行。決定の記録は [`decisions/2026-12-13-agenda-row-press-and-repeat-badge.md`](../../../decisions/2026-12-13-agenda-row-press-and-repeat-badge.md)）。
- **未対応**: 「その他の Todo」を Todo のタブの下に出す形、設定の繰り返しの一覧、スマホの長押しは、試作の Artifact には足していません。実装のあとに chat-main が実ブラウザで撮り、材料のページの図と比べます。

---

## Scope (Touchable Paths)

4 つの作業ごとに分けます。後ろの作業は、前の作業の PR が main に入ってから `origin/main` から切ります。

### 1. 設定の「予定」に繰り返しの一覧を足す（#3040）

```
shared/src/components/SettingsRepeatList.tsx
shared/src/components/SettingsSchedule.tsx
shared/src/components/schedule/RepeatListPanel.tsx
shared/src/components/index.ts
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
shared/tests/settingsRepeatList.test.tsx
shared/tests/repeatListPanel.test.tsx
web/src/settings/SettingsScreen.tsx
web/src/settings/useSettingsRepeats.ts
web/src/schedule/repeatRows.ts
web/src/schedule/useScheduleRepeats.ts
web/src/schedule/CalendarTab.tsx
web/src/hooks/useShellNavigation.ts
web/src/sectionDescriptors.tsx
web/tests/settingsRepeats.test.tsx
web/tests/settingsScreen.test.tsx
web/tests/settingsScreenActions.test.tsx
web/tests/useScheduleRepeats.test.tsx
web/tests/shellNavigationGuard.test.tsx
web/tests/shellTodoIntents.test.tsx
web/tests/repeatSeriesWrites.test.tsx
web/tests/repeatRows.test.ts
web/tests/settingsTabs.test.tsx
web/tests/helpers/calendarTabHarness.tsx
web/src/schedule/ScheduleScreen.tsx
web/src/schedule/useScheduleShellIntents.ts
web/src/MainScreen.tsx
shared/src/components/schedule/index.ts
shared/src/index.ts
shared/tests/settingsTapTargets.test.tsx
shared/tests/settingsScheduleHolidays.test.tsx
```

### 2. Desktop の右の欄を作り替える（#2990。#3007 の Desktop の分を含む）

```
shared/src/components/schedule/ScheduleFilterStack.tsx
shared/src/components/schedule/ScheduleSidebarTabs.tsx
shared/src/components/schedule/ScheduleToolbar.tsx
shared/src/components/schedule/CalendarLensRow.tsx
shared/src/components/schedule/AgendaList.tsx
shared/src/components/schedule/TodayTodoTray.tsx
shared/src/components/schedule/TodoFilterPanel.tsx
shared/src/components/schedule/RepeatListPanel.tsx
shared/src/components/index.ts
shared/src/utils/scheduleGridFilter.ts
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
shared/tests/scheduleFilterStack.test.tsx
shared/tests/scheduleSidebarTabs.test.tsx
shared/tests/scheduleToolbar.test.tsx
shared/tests/calendarLensRow.test.tsx
shared/tests/agendaList.test.tsx
shared/tests/todayTodoTray.test.tsx
shared/tests/scheduleGridFilter.test.ts
shared/tests/scheduleNarrowTapTargets.test.tsx
web/src/schedule/ScheduleSidebar.tsx
web/src/schedule/CalendarTab.tsx
web/src/schedule/CalendarDesktopLayout.tsx
web/src/schedule/useScheduleGridFilters.ts
web/src/schedule/useScheduleSelection.ts
web/src/schedule/useScheduleTodayAgenda.ts
web/src/schedule/useScheduleRepeats.ts
web/src/schedule/useScheduleLinkFocus.ts
web/src/schedule/useScheduleTodoChips.ts
web/src/schedule/useScheduleShellIntents.ts
web/src/schedule/useTodoTabFilter.ts
web/src/schedule/narrowDayTap.ts
web/src/schedule/scheduleCopy.ts
web/src/schedule/ScheduleOverlays.tsx
web/src/schedule/ScheduleOverlayHost.tsx
web/tests/scheduleSidebar.test.tsx
web/tests/calendarLayouts.test.tsx
web/tests/useScheduleGridFilters.test.tsx
web/tests/useScheduleSelection.test.tsx
web/tests/useScheduleTodayAgenda.test.tsx
web/tests/useScheduleRepeats.test.tsx
web/tests/useScheduleLinkFocus.test.tsx
web/tests/useScheduleTodoChips.test.tsx
web/tests/useTodoTabFilter.test.ts
web/tests/narrowDayTap.test.ts
web/tests/scheduleCopy.test.ts
web/tests/scheduleNarrowHost.test.tsx
web/tests/scheduleNarrowTodoTap.test.tsx
web/tests/scheduleNewTodoIntent.test.tsx
web/tests/scheduleEventIntentDrawer.test.tsx
web/tests/scheduleOverlays.test.tsx
web/tests/scheduleOverlayHost.test.tsx
web/tests/useScheduleOverlays.test.tsx
web/tests/shellTodoIntents.test.tsx
web/tests/linkOpenTargets.test.tsx
web/tests/repeatSeriesWrites.test.tsx
web/tests/monthCreatePanelRerender.test.tsx
web/tests/useScheduleDayLabels.test.tsx
web/tests/mainScreenPanelToggle.test.tsx
web/tests/itemPanelHost.test.tsx
web/tests/helpers/calendarTabHarness.tsx
web/src/schedule/ScheduleScreen.tsx
web/src/schedule/useTodoAddDialog.tsx
web/src/schedule/useScheduleDayLabels.ts
web/src/schedule/ItemPanelHost.tsx
shared/src/components/schedule/index.ts
shared/src/index.ts
shared/tests/repeatListPanel.test.tsx
web/tests/calendarTabRangeFillGate.test.tsx
shared/tests/holidayItems.test.tsx
shared/tests/selectCheckbox.test.tsx
shared/tests/linkFocusMark.test.tsx
shared/tests/todoCalendarDrag.test.tsx
shared/tests/i18n.test.ts
.claude/docs/requirements/tier-1-core.md
.claude/docs/requirements/mobile-scope.md
```

### 3. スマホ幅の絞り込みのボタンで左の欄を開く（#3041。#3007 のスマホ幅の分と、#2981 から移した 0.5rem を含む）

```
web/src/schedule/CalendarNarrowLayout.tsx
web/src/schedule/CalendarTab.tsx
web/src/schedule/ScheduleSidebar.tsx
web/src/schedule/useScheduleGridFilters.ts
web/src/schedule/scheduleCopy.ts
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
web/tests/scheduleNarrowFilter.test.tsx
web/tests/scheduleNarrowHost.test.tsx
web/tests/scheduleNarrowStepperTap.test.tsx
web/tests/calendarLayouts.test.tsx
web/tests/scheduleSidebar.test.tsx
web/tests/useScheduleGridFilters.test.tsx
web/tests/helpers/calendarTabHarness.tsx
.claude/docs/requirements/mobile-scope.md
```

### 4. 一覧の行を、クリックで完了・右クリックか長押しで編集にする（#3006）

```
shared/src/components/schedule/AgendaList.tsx
shared/src/hooks/useLongPress.ts
shared/src/index.ts
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
shared/tests/agendaList.test.tsx
shared/tests/useLongPress.test.tsx
web/src/schedule/ScheduleSidebar.tsx
web/src/schedule/CalendarTab.tsx
web/src/schedule/ScheduleOverlays.tsx
web/src/schedule/ScheduleOverlayHost.tsx
web/src/schedule/ItemPanelHost.tsx
web/src/schedule/useScheduleSelection.ts
web/tests/scheduleSidebar.test.tsx
web/tests/scheduleNarrowTodoTap.test.tsx
web/tests/scheduleOverlays.test.tsx
web/tests/scheduleOverlayHost.test.tsx
web/tests/useScheduleSelection.test.tsx
web/tests/itemPanelHost.test.tsx
web/tests/helpers/calendarTabHarness.tsx
.claude/docs/requirements/mobile-scope.md
```

### 計画書

```
.claude/docs/vision/plans/2026-12-13-schedule-side-column.md
```

スコープ外の変更が必要になった場合は、方針「実装中スコープ凍結」に従います。実装はせず、現計画を続け、最後の報告のあとに AskUserQuestion で聞きます。

---

## 作るものの詳細

### 1. 設定の「予定」に繰り返しの一覧を足す

- 設定の「予定」のタブに、カード「繰り返し」を足します。行は名前・頻度・次の回を出します。回がもう来ない繰り返しは、今の一覧と同じ文言（`scheduleScreen.repeatNeverFires`）を出します。0 件・読み込み中・読み込みの失敗の 3 状態を持ちます。
- 行の操作は「次の回を表示」と「削除」です。今の一覧では、この 2 つは行ではなく、行を押して開くパネル（`ScheduleOverlays.tsx` の `repeatBubble`。Desktop だけ）にあります。設定では行の中のボタンにし、文言は今のキー（`scheduleScreen.repeatShowNext`・`scheduleScreen.delete`）と同じ言葉を使います。「削除」は確認のダイアログを通し、今の一覧と同じ書き込み（`repeatSeriesWrites.ts` の `deleteRepeatSeries`）を使います。`deleteRepeatSeries` に渡す `deleteRoutine` は `RoutineProvider`（`useRoutinesAPI.ts`）の関数で、一覧の楽観的な更新・`softDeleteRoutine`・元に戻す操作の登録・失敗時の巻き戻しをまとめて持っています。`DataService.deleteRoutine`（物理削除）は使いません。`reload` は、設定には読み直すカレンダーが無いので、何もしない関数を渡します。スマホ幅では「削除」を出しません。繰り返しの全体の削除を指先の大きさの的に置かない、という今の決まり（#2569）を引き継ぐためです。
- 「次の回を表示」は、予定のセクションへ移り、その繰り返しの次の回の日を開きます。予定の側の今の処理（`useScheduleRepeats` の `requestReveal`。行き先の日の回を先に作ってから移る）をそのまま使います。セクションをまたぐので、`useShellNavigation` に「この繰り返しの次の回を見せる」依頼を 1 つ足し、`CalendarTab` が受け取って `requestReveal` を呼びます。
- 行の組み立て（頻度の文言と次の回の計算）は、`useScheduleRepeats` から純関数 `web/src/schedule/repeatRows.ts` に出し、設定と予定の両方が使います。
- 設定は予定の Provider（`RoutineProvider`）の外にあります。「繰り返し」のカードだけを `<RoutineProvider dataService={dataService}>` で包み、内側のホスト（`useSettingsRepeats`）が `useRoutineContext` から一覧と `deleteRoutine` を取ります。予定のセクションの外で同じ Provider を立てる先例は `ItemPanelHost.tsx` です。同期のドメインの宣言は Provider が持っています。タブを離れると Provider が外れ、繰り返しの「元に戻す」は期限切れになります（予定のセクションを離れたときと同じ動きです）。
- この PR では、予定の右の欄の繰り返しタブは消しません。

### 2. Desktop の右の欄を作り替える

- **状態**: `useScheduleGridFilters` に種類 `kind`（`"all" | "events" | "todos"`）を足します。`events` は Todo のチップを、`todos` は予定の行を、カレンダーから外します。祝日は種類に従わず、「祝日を表示」だけに従います。
- **今日の流れにも効かせる**: 同じフックに、1 日分の行に絞り込みを通す関数を足します。繰り返しの絞り込み（`applyRepeatFilter`）・タグ（`applyCalendarLens`）・種類の 3 つを、カレンダーと同じ順で通します。`CalendarTab` は、今日の流れに渡す前の行（Desktop は今日の行、スマホ幅は選んだ日の行と Todo のチップ）をこの関数に通します。スマホ幅で Todo のチップにタグの絞り込みが効いていない今のずれも、ここで直ります。
- **右の欄の並び**（新しい部品 `ScheduleFilterStack` と、`ScheduleSidebar` の作り替え）。上から次の順です。
  1. 「予定を追加」（幅いっぱい）
  2. 見出し「表示するもの」と「すべて表示」（何かを隠しているときだけ押せる。繰り返し・祝日・タグ・種類をすべて戻す）
  3. チェック「祝日を表示」「繰り返しを表示」（繰り返しは、隠している件数を添える）
  4. グループ（今の `CalendarLensRow` のチップ。グループが無ければ出さない）
  5. 「タグで絞り込む」（件数の印つき。今のダイアログを開く）
  6. 「この期間の N 件を隠しています」（N は繰り返し・祝日・タグ・種類で外した件数の合計。0 なら出さない）
  7. 種類のタブ「すべて・予定・Todo」（tablist。矢印キーで移れる。今の `ScheduleSidebarTabs` の帯を使う）
  8. 今日の流れの一覧（今の `AgendaList` と、スキップした予定を戻す一覧）
  - スマホ幅で今日の流れの見出しの行にある追加のボタン（`flow.onAdd`）は、欄の上の「予定を追加」と重なるので消します。
  9. 種類が Todo のときだけ: リンクから飛んだ先のカード（`TodoFocusCard`）と、「その他の Todo」（`TodayTodoTray` を `hideToday` で使う。ドラッグ・完了・今日へ移す・削除・「＋ 日付なしで追加」が残る）
- **タブをなくす**: `ScheduleSidebarTabId`（`flow` / `todo` / `repeats`）と `sidebarTab` の状態（`useScheduleSelection.ts`）をなくします。Todo タブへ飛ばしていた 3 つの入口は、種類を Todo にして欄を開く動きに変えます。3 つは、リンクの飛び先（`useScheduleLinkFocus.ts` の `showTodo`）、Todo の一覧を開くショートカット `nav:tasks`（`pendingTodoTray` → `useScheduleShellIntents.ts`）、Todo を作るショートカット `global:new-task`（`pendingNewTodo` → 同じファイルと `useTodoAddDialog.tsx`）です。繰り返しタブへ飛ぶ入口はありません。スマホ幅で日付を押したときにタブを今日の流れへ戻す処理（`narrowDayTap`）は、欄を開くだけにします。
- **消す部品**: Todo タブだけの絞り込み（`useTodoTabFilter`・`TodoFilterPanel`）と、Todo の一覧の日付を動かす行。繰り返しの一覧（`RepeatListPanel`）は設定の一覧が使っていれば残し、右の欄からの呼び出しだけを消します。繰り返しの行を押して開くパネル（`repeatBubble`）は、開く入口が無くなるので、`ScheduleOverlays.tsx`・`CalendarTab.tsx`・`ItemPanelHost.tsx` から消します。`useScheduleRepeats` の「タブが出ているあいだだけ一覧を作る」条件（`sidebarTab`）も消します。
- **上の帯**: `CalendarTab` は今、右の欄の開閉を読んでいません（`open` と `close` だけを使っています）。`useRightSidebarOptional` の `isOpen` を読んで、帯に渡すハンドラを出し分けます。右の欄が開いているあいだは、帯を「今日・‹ ›・期間・週 / 月」だけにし、帯の下のグループの行も出しません。閉じているあいだは、今の帯（祝日・繰り返し・絞り込み・予定を追加）とグループの行を戻します。閉じているあいだに種類で隠している行があるときも、グループの行の「N 件を隠しています / すべて表示」を出して、絞り込みが効いていることが分かるようにします。
- **文言**: 新しい文言は en / ja の両方に足し、使わなくなったキー（タブ名・Todo タブの絞り込み・日付の行）は消します。設定の祝日の説明（`settings.schedule.holidayDescription`）は「カレンダーのツールバーからも変えられます」と書いているので、右の欄に合わせて直します。
- **要件の文書**: `tier-1-core.md` の予定の節と `mobile-scope.md` の予定の表を、新しい形に直します。

### 3. スマホ幅の絞り込みのボタンで左の欄を開く

- 月の上の行の絞り込みのボタンは、タグのダイアログではなく左の欄を開きます。欄の中身は 2 で作った並びです（タグは欄の「タグで絞り込む」からダイアログを開く）。
- ボタンの件数の印と読み上げ名は、種類（すべて以外なら 1）・祝日（隠していれば 1）・繰り返し（隠していれば 1）・タグの数の合計にします。
- 絞り込みのボタンと ‹ › のあいだを 0.5rem あけます（#2981 から移した分）。
- 種類のタブが、欄の今日の流れの一覧のすぐ上に出て、押すと一覧と月の両方が絞られることを確かめます（#3007 のスマホ幅の完了条件）。タブの高さは 44px（`max-md:min-h-11` か `TAP_TARGET_TALL`）を満たします。

### 4. 一覧の行を、クリックで完了・右クリックか長押しで編集にする

- **Desktop**: Todo の行の左クリックは完了と未完了を切り替えます。予定の行の左クリックは選ぶだけにします。右クリック（`contextmenu`。Shift+F10 とメニューキーも同じイベントになります）で編集のパネルを開きます。キーボードでは、行にフォーカスして Enter で完了、Shift+F10 かメニューキーで編集です。ダブルクリックで詳細を開く動きはなくします。
- **パネルの場所**: 右の欄の左側に、カレンダーの上へはみ出す形で出します。上端は行にそろえ、幅は 360px です。座標は行の要素と欄の要素の `getBoundingClientRect()` からホストが決めます。jsdom には座標が無いので、テストは「右クリックで、行の要素を添えてハンドラが呼ばれる」ことを固定し、場所は実ブラウザで確かめます。
- **案内**: 一覧の上に「クリックで完了・右クリックで編集」（スマホ幅は「タップで完了・長押しで編集」）を 1 行出します。
- **Todo のアイコン**: 種類が Todo のとき、行の Todo のアイコンを出しません。
- **スマホ幅**: Todo の行はタップで完了、長押し（500ms）で編集です。長押しは新しいフック `useLongPress` に置きます。指が 10px より動いたとき・スクロールが始まったとき・`pointercancel` のときは取り消し、長押しが成立したあとの `click` は捨てます。iOS の長押しのメニューと文字の選択は、行に `-webkit-touch-callout: none` と `user-select: none` を付けて止めます。
- **スマホ幅の細部（2026-12-13 にこうだいさんが回答。2 つとも下の形で確定）**:
  - スマホ幅の予定（Todo でない行）は、タップで今のとおり編集の画面を開き、長押しでも開きます。予定には完了が無く、タップで「選ぶだけ」にするとスマホでは何も起きないように見えるためです。
  - 行の丸（チェックボックス）は残します。完了の状態を示す印を兼ねているためです。

---

## Steps

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | 決定の記録・`ANSWERS.md` の行・この計画書を記録用のブランチの PR で main に入れる | 🤖 自律 | `node .claude/scripts/records.mjs check` が OK、`LC_ALL=C bash scripts/docs-lint.sh` が exit 0 |
| 2 | 設定の一覧（#3040）とスマホ幅の分（#3041）を起票し、#2990・#3007・#3006 に分け方のコメントを付ける | 🤖 自律 | `gh issue view` で 2 件が open、本文に Scope と完了条件がある |
| 3 | 設定の「予定」に繰り返しの一覧を足す（#3040。実装 → 全体確認 → 判定役 → PR） | 🤖 自律 | `node scripts/local-ci.mjs` の全ステップが 0、判定役の Blocking が 0 件 |
| 4 | 3 の PR を merge-round で main に入れる | 🤖 自律 | `gh pr view --json state` が MERGED |
| 5 | Desktop の右の欄を作り替える（#2990。実装 → 全体確認 → 判定役 → PR → merge-round） | 🤖 自律 | 同上 |
| 6 | スマホ幅の絞り込みのボタンで左の欄を開く（#3041。実装 → 全体確認 → 判定役 → PR → merge-round） | 🤖 自律 | 同上 |
| 7 | 3・5・6 を main の dev server と Chrome で確かめる（Desktop とスマホ幅 390px） | 🤖 自律 | 下の「実ブラウザで確かめること」の全項目 |
| 8 | #3006 のスマホ幅の仮定 2 つをこうだいさんに聞く（2026-12-13 に回答済み。2 つとも仮定のとおり） | 👀 目視 | 回答を #3006 のコメントとこの計画書に書く |
| 9 | 一覧の行のクリックと長押し（#3006。実装 → 全体確認 → 判定役 → PR → merge-round） | 🤖 自律 | 3 と同じ |
| 10 | 9 を実ブラウザで確かめる。長押しは iPhone の実機でこうだいさんが確かめる | 👀 目視 | スクロールの途中で完了が付かない、長押しで編集が開く |
| 11 | 公開 Web への配布と、Issue の close | 🛑 人手 | こうだいさんの承認 |

### Gate 凡例

- **🤖 自律** — Claude Code が完結。応答前に検証（型・テスト）を回す
- **👀 目視** — こうだいさんが画面で確かめる
- **🛑 人手** — こうだいさんの操作か承認が必須

### 実ブラウザで確かめること（Step 7 と 10）

- Desktop: 上の帯に絞り込みと追加が無く、右の欄の上にある。欄を閉じると帯に戻る。
- 「予定 / Todo」を選ぶと、カレンダーと今日の流れの両方がその種類だけになる。
- 「繰り返しを表示」「祝日を表示」を外すと、カレンダーから消える。繰り返しは今日の流れからも消える。
- 種類が Todo のときだけ「その他の Todo」が出て、行をカレンダーへドラッグして日時を付けられる。
- 設定の「予定」に繰り返しの一覧が出て、「次を表示」で予定のその日に移る。
- スマホ幅 390px: 絞り込みのボタンで左の欄が開き、同じ並びが出る。ボタンと ‹ › のあいだが 0.5rem。件数の印が合う。
- 書き込みを伴う操作（削除・完了）は、確認用のデータで押すか、押さずに形だけを見る。

---

## Acceptance Criteria (機械検証可能)

- [x] 4 本の PR それぞれで `node scripts/local-ci.mjs` の全ステップが exit 0
- [-] 4 本の PR それぞれで `node ~/.claude/skills/worktree-policy/scripts/scope-overlap.mjs --scope-plan <この計画書>` が exit 0（このスクリプトは Scope の最初のコードブロックしか読まないので、2 本目からは偽の BLOCK が出る。`--scope-plan` なしで重なりなし（exit 0）を確かめ、Scope は変更したファイルの一覧を該当のブロックと突き合わせた）
- [x] `grep -rn "ScheduleSidebarTabId\|useTodoTabFilter\|TodoFilterPanel" web/src shared/src` が 0 件（Desktop の作り替えのあと）
- [x] `grep -n "tabTodo\|tabRepeats" shared/src/i18n/locales/ja.json shared/src/i18n/locales/en.json` が 0 件（同上）
- [x] 新しい文言のキーが `ja.json` と `en.json` の両方にある（catalog の対のテストが通る）
- [x] `web/tests/scheduleSidebar.test.tsx` に、種類のタブが tablist で矢印キーで移れること、種類が Todo のときだけ「その他の Todo」が出ることのテストがある
- [x] `shared/tests/agendaList.test.tsx` に、Todo の行のクリックと Enter で完了のハンドラが呼ばれること、右クリックで編集のハンドラが呼ばれることのテストがある（#3006 のあと）
- [ ] 完了時: この計画書と per-chat memory の Status を更新した

AC を満たせない見込みになったら、自己免除せず、方針「実装中スコープ凍結」に従います。

---

## Risks / Known Issues 参照

- **古い挙動を固定しているテストが多い。** Todo タブと繰り返しタブを固定しているテストは約 150 本あります。消すテストと書き換えるテストを、実装の前に `grep` で洗い出します（memory「Old tests pin the old behavior」）。
- **jsdom に座標が無い。** 右クリックのパネルの場所と、長押しの移動量の判定は、実ブラウザでしか確かめられません（CLAUDE.md §7.1）。長押しの時間と取り消しは、偽のタイマーで固定します。
- **`cn` は tailwind-merge ではない。** 同じプロパティのクラスを 2 つ載せても、後ろが勝つとは限りません（`rules/frontend.md` §Gotchas）。
- **catalog の衝突。** 4 本とも `ja.json` / `en.json` を触ります。古い open の PR が同じファイルを触っていると scope-overlap が BLOCK を返すので、着手の前に確かめます。
- **設定は予定の Provider の外にある。** 繰り返しの読み込みで、同期のドメインの宣言を漏らすと、一覧が古いままになります（`rules/frontend.md` の「Sync の再取得はドメイン単位」）。
- **祝日の表示は端末に保存される設定。** 「すべて表示」で祝日を戻すと、設定の「祝日を表示」も一緒に変わります（同じ値を読んでいるためです）。

---

## References

- 決定の記録: `.claude/decisions/2026-12-13-schedule-side-column-homes.md`
- 材料のページ: https://claude.ai/artifact/W2Yr7dwiVo5DKWN4G4Thn7 （手元の写しは `.claude/docs/reports/2026-12-13-schedule-side-column-decisions.html`。git には入りません）
- 画面別のスマホの範囲: `.claude/docs/requirements/mobile-scope.md`
- related skills: `add-component`・`frontend-react-designer`・`test-writing`・`merge-round`

---

## Worklog

- 2026-12-13: 4 点の回答を受けて計画書を書いた。#2981 は実装せずに閉じた。#3040 と #3041 は起票済み。#2990 と #3007 に分け方のコメント、#3006 に決定のコメントを付けた。
- 2026-12-13: 判定役の指摘で、設定の削除の書き込みを直した。設定は `RoutineProvider` の外なので、カードを Provider で包む形にした。
- 2026-12-13: 手順 1〜7 が終わった。PR #3042（計画書と決定の記録）・#3047（設定の繰り返しの一覧）・#3052（Desktop の右の欄）・#3055（スマホ幅の絞り込みのボタン）を main に入れた（main は 30aca8eb）。手順 3 のあとの実ブラウザの確認で、「次の回を表示」がカレンダーを動かさない不具合を見つけ、#3049 として起票して PR #3050 で直した。残りは手順 8〜11（#3006 と、配布・close）。
- 2026-12-13: 途中の乖離。(1) スコープ逸脱: なし（3 本とも、変更したファイルは該当の Scope のブロックの中）。計画書に無い決めごとが 5 つある。作成でタグと種類の絞り込みを戻す / 飛ぶときに種類を戻す / 欄を閉じた帯の件数に種類を含める / グループとタグの件数は種類で絞ったあとの数 / スマホ幅の件数の印でグループは写ったタグの数で数える。(2) AC 免除: `--scope-plan` の 1 行を上のとおり `[-]` にした。「その他の Todo」からのドラッグは、実データに書くので実ブラウザで試していない。(3) 途中で出た判断の行き先: 判定役の指摘は #3053（変換と空のときの文）・#3054（片付け・行番号・`aria-pressed`）・#3041 の完了条件へ。設定の一覧の小さな直しは #3048、読み込みフックの直しは #3051。
- 2026-12-13: 手順 8 と 9 が終わった。#3006 の細部 2 つは、質問のページで 2 つとも仮定のとおりに決まった。PR #3062（一覧の行のクリックで完了・右クリックか長押しで編集）を main に入れた（main は c0e603b2）。判定役の指摘のうち、長押しのあとに指を長く置いたままだと離したときの click が届く点は、同じ PR で直した。手順 10 のうち Desktop とスマホ幅 390px の実ブラウザの確認は済み（結果は #3006 のコメント）。PR #3062 は、2 つ目の commit を足したあとも、merge の前の確認（merge-round の事前確認）で全体確認を回して緑だった。残りは、iPhone の実機での長押しの確認と、手順 11 の公開 Web への配布。#3040・#3049・#2990・#3041・#3007 は、こうだいさんの回答で閉じた。
- 2026-12-13: 途中の乖離（手順 8〜9）。(1) スコープ逸脱: なし（PR #3062 の 16 ファイルは Scope の 4 つ目のブロックの中だけ。#2980 = PR #3064 は、この計画書の外の Issue）。(2) AC 免除: なし（`--scope-plan` の行は、上の理由つきの `[-]` のまま）。(3) 途中で出た判断の行き先: キーボードで開いたパネルを閉じたあとのフォーカス = #3063、帯の祝日と絞り込みのボタンの色 = #3065、案内の文言とダブルクリック = #3053 に追記、型の置き場・長押しの定数・印の定数の書き出し = #3054 に追記。
