---
Status: IN PROGRESS # Scope の外だった 3 ファイルも main に入り、残りは iPhone の確認です
Created: 2026-12-28
Branch: claude/mobile-control-height-3215
Owner-chat: main
Parent: .claude/docs/vision/plans/2026-12-28-open-issues-round.md
---

# Plan: スマホの 1 行の部品の高さを、ヘッダーのタブと同じ 33px にそろえる（#3215）

## Context

- **動機**: 2026-12-22 に、こうだいさんから、スマホのボタン・タブ・入力欄を全体的に小さくし、下のタブをアイコンだけにする依頼がありました。
- **仕組みの仮説**: 高さを決めている値は、部品ごとの `min-h-11`・`h-11`・`h-12` と、共通の変数 `--spacing-lumen-tap-touch` です。下限（`min-*`）を下げるだけでは、描かれる大きさが別に決まっている部品は縮みません。スマホ幅の高さの変数を 1 つ作り、部品がその変数で高さそのものを決める形にします。
- **制約**
  - 触るファイルが約 200 本あり、この回のほかの Issue のほとんどと重なります。ほかがすべて main に入ってから、単独で始めます。
  - `cn` はクラスを単純につなぐだけです。同じプロパティは、足し重ねずに `max-md:` の前置きで上書きします。
- **Non-goals**: Desktop の高さは変えません。2 行の部品、カレンダーの日付、一覧の行、複数行の入力欄も変えません。

---

## 検討した代替案

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| スマホ幅の高さの変数を作り、部品ごとに置き換える | ✓ | — | — |
| `index.css` の 1 つの規則で、`button` と `input` の高さをまとめて決める | ✗ | 2 行のボタン・カレンダーの日・一覧の行を、CSS の選択子では除けません | 部品の側に除外の印を付けると決めたとき |
| 試作と同じく、描いたあとに高さを測って印を付ける | ✗ | 描画のたびに測るので表示がずれ、jsdom でも確かめられません | なし |
| 下限の値（`--spacing-lumen-tap-touch`）だけを下げる | ✗ | `size-8`（36px）や `h-12`（54px）で決まる部品が縮みません | なし |

**こうだいさんの答え（2026-12-28）**: 見た目も押せる範囲も 33px にします（`decisions/2026-12-28-mobile-control-height.md`）。見た目だけ 33px にして押せる範囲を上下に 40px 残す案は、採りません。入力欄と選択の欄に透明な余白を直接付けられず、包む要素が増えるためです。押し間違いは実機で見て、増えたら共通の定数の側で押せる範囲を広げます。

Issue の「決めること」の 2 つめ（文書にある下限の決まりを書き換えるか）は、書き換えます。`rules/frontend.md` と `mobile-scope.md` を同じ PR で直します。

---

## UI / UX の確認

- **デザインシステム**: Life Editor（https://claude.ai/artifact/KPdEWuLhoeL9MdzRRa43Aa）
- **採った案の場所**: https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu の末尾に `#play-Mobile` / 切り替え `tapSizePlan` の「ヘッダーのタブと同じ高さ」（version `1797943982-04f8`）
- **見せた範囲**: スマホの枠の全画面。Desktop は変わりません。
- **こうだいさんの確認**: 2026-12-22 の依頼が元です。2026-12-28 に、押せる範囲も 33px と決まりました。

### 試作の値

基準の高さは `1.8333rem`（文字の基準 18px で 33px）です。

| 対象 | 形 |
| --- | --- |
| 1 行のボタン・タブ・選択の欄・リンク | 高さ 1.8333rem、上下の余白 0 |
| アイコンだけのボタン | 1.8333rem の正方形 |
| 1 行の入力欄 | 高さ 1.8333rem。枠に入った入力欄は、親の枠も同じ高さ |
| 下のタブ | 高さ 1.8333rem、横並びの中央、名前の文字を消してアイコンだけ |
| 元に戻す・やり直す | あいだに 0.375rem の隙間 |

縮めないものは、中身が 2 行の部品（朝刊の「次へ」など）、縦に積む部品、カレンダーの日付、背景も枠も無い一覧の行です。同じ段の選択肢の 1 つが 2 行なら、隣もそろえて縮めません。

---

## Steps

`issue-workflow` の台本では回しません。台本には、1 体が土台を先に終えてから分担する段が無いためです。メインのチャットが 1 つの worktree を作り、土台の役を 1 体起動します。その commit のあとに、分担の 3 体を起動します。全体確認・別の目での確認・PR は、台本と同じ順で進めます。

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | 押せる範囲の答えを Issue #3215 のコメントに残す | 🤖 自律 | コメントがある |
| 2 | 決定の記録で `2026-11-22-icon-buttons-40px.md` を置き換える（文書の PR で先に入れる） | 🤖 自律 | `records.mjs check` が OK |
| 3 | 土台を直す（下の「土台」） | 🤖 自律 | `tokensSteps.test.ts`・`bottomTabBar.test.tsx`・`undoRedoButtons.test.tsx` が exit 0 |
| 4 | 部品を置き換える（下の「分担」。ファイルを重ねない） | 🤖 自律 | 担当ごとのテストが exit 0 |
| 5 | 残りを grep し、残した理由を PR 本文に 1 件ずつ書く。文書を直す | 🤖 自律 | 下の grep の残りが、理由を書いた行だけ |
| 6 | 実ブラウザの 375px 幅で、文字の大きさ 14・18・22px の 3 通りを見る | 🤖 自律 | 高さの差が 1px 以内（18px のとき） |
| 7 | merge のあと配布し、iPhone で押し間違いが増えていないかを見る | 👀 目視 | こうだいさんの返事 |

### 土台（1 体で、先に終える）

1. `tokens.css` に `--spacing-lumen-control-narrow: 1.8333rem` を足します。`--spacing-lumen-tap-touch` の値は変えません。これを直に使っているスマホ幅の部品は、新しい変数に置き換えます。
2. `styleTokens.ts` の `ICON_TAP_NARROW` と `CARD_BTN_TAP` を、この変数で高さそのものを決める定数にします。
3. `Button`・`Input`・`IconButton`・`SegmentedControl` に、スマホ幅の高さを足します。`Button` の大きさの表は Desktop にも効くので、`max-md:` を足すだけにします。
4. `BottomTabBar` の名前の文字を消します。`aria-label` は残します。下の安全領域の引き算も、新しい高さに合わせて直します。
5. `Toast.tsx` は下のタブの高さを `3.75rem` と直に書いているので、同じ変数を使う計算に直します。
6. `UndoRedoButtons` の `max-md:gap-0` を `max-md:gap-1.5` にします。ほかのボタンの並びの間は変えません。
7. `max-md:` はそのまま使います。メディアクエリの rem はブラウザの初期の文字の大きさ（ふつう 16px）が基準で、アプリの文字の大きさの設定には連動しません。48rem は画面の切り替えと同じ 768px になる見込みです。`UndoRedoButtons.tsx` と `tokens.css` のコメントは「文字の設定で境目がずれる」と書いているので、800px 幅の画面で Desktop の高さが変わらないことを先に確かめ、合わないほうのコメントを直します。

### 分担（土台のあと、同時に 3 体まで）

| 担当 | フォルダ |
| --- | --- |
| 予定 | `shared/src/components/schedule/`・`shared/src/components/timechart/`・`web/src/schedule/` |
| 朝刊・目標・素材 | `shared/src/components/{briefing,goalTree,materials}/`・`web/src/{briefing,daily,notes}/`・`web/src/index.css` |
| タグ・設定・ゴミ箱・認証・共通 | `shared/src/components/` の直下（土台を除く）・`shared/src/components/{TagHub,items,itemActions}/`・`web/src/{components,settings,trash,wikitag}/` |

テストは、部品を直した担当が直します。`sharedTapTargets`・`materialsTapTargets`・`settingsTapTargets` のように複数の担当にまたがるテストは、最後のまとめ役が直します。

前置きの無い `min-h-11` は、その部品がスマホ専用かを先に確かめます。Desktop と共用なら `max-md:` を付けます。ログインとパスワードの画面も対象に入れます。依頼が「すべて」で、除くものの一覧に無いためです。

---

## Acceptance Criteria (機械検証可能)

- [x] `gh issue view 3215 -R sunbreak-pro/life-editor --json comments` に、押せる範囲の答えがある
- [x] `shared/tests/bottomTabBar.test.tsx` で、タブに見える名前の文字が無く、`getByRole("button", { name })` で各セクションと「その他」が取れる
- [x] テストで、`UndoRedoButtons` の枠が `max-md:gap-1.5` を持ち、`max-md:gap-0` を持たない
- [x] `shared/tests/tokensSteps.test.ts` が、高さの変数 `1.8333rem` を固定する
- [x] `git grep -n -E "min-h-11|min-w-11|max-md:(h|size)-11|[^-]h-12|lumen-tap-touch|3\.75rem\+env" -- shared/src/components web/src` の残りが、PR 本文に理由を書いた行だけになる
- [x] `node scripts/local-ci.mjs` が exit 0
- [x] 👀 375px 幅で、朝刊・予定・素材・つながり・設定の 1 行の部品の高さが、ヘッダーのタブと 1px 以内で一致する（Scope に入れていなかった `NotePasswordDialog.tsx`・`TemplateSavedPanel.tsx`・`ColorPicker.tsx` は #3252 で直した）
- [x] 👀 800px 幅の画面で、Desktop の部品の高さが今と変わらない
- [ ] この計画書の Status を更新し、終えたら `.claude/archive/` へ移した
- [ ] 👀 iPhone で、下のタブのアイコンがホームの帯に近すぎず、押し間違いが増えていない

---

## Risks / Known Issues 参照

- `1.8333rem` は文字の大きさに比例します。スマホの「小」（14px）では約 25.7px になり、16px が下限の入力欄の文字が欄いっぱいになります。
- iOS の Safari の日付・時刻・選択の欄は、固有の高さを持つことがあります。33px にならない可能性があり、実機で見ます。
- `BriefingView.tsx`・`TodayTodoTray.tsx`・`TagIconPicker.tsx` は、40px を使って字下げや格子を計算しています。変数を変えると並びも動きます。
- 余白だけで高さが決まる部品は、grep で拾えません。375px 幅の計測で探します。

---

## References

- 決定の記録: `decisions/2026-11-22-icon-buttons-40px.md`（`decisions/2026-12-28-mobile-control-height.md` で置き換えました）
- 決まりの文書: `rules/frontend.md` の Gotchas、`docs/requirements/mobile-scope.md`

---

## Scope (Touchable Paths)

この計画書と決定の記録は、文書の PR で先に入れます。実装のブランチで触るのは次のファイルです。

```
shared/src/components/AddPill.tsx
shared/src/components/AttachmentCleanupPanel.tsx
shared/src/components/AuthCard.tsx
shared/src/components/BottomSheet.tsx
shared/src/components/BottomTabBar.tsx
shared/src/components/Button.tsx
shared/src/components/ConfirmDialog.tsx
shared/src/components/EmptyState.tsx
shared/src/components/ErrorBoundary.tsx
shared/src/components/IconButton.tsx
shared/src/components/Input.tsx
shared/src/components/LoadErrorCard.tsx
shared/src/components/MobileDrawer.tsx
shared/src/components/Modal.tsx
shared/src/components/NavItem.tsx
shared/src/components/NoticePanel.tsx
shared/src/components/PasswordField.tsx
shared/src/components/PasswordResetRequestCard.tsx
shared/src/components/PasswordUpdateForm.tsx
shared/src/components/ResponsiveDetailFrame.tsx
shared/src/components/RightSidebarToggle.tsx
shared/src/components/SegmentedControl.tsx
shared/src/components/SegmentedToggle.tsx
shared/src/components/SettingsAccount.tsx
shared/src/components/SettingsAiCustomization.tsx
shared/src/components/SettingsAiIntegration.tsx
shared/src/components/SettingsDayStart.tsx
shared/src/components/SettingsGeneral.tsx
shared/src/components/SettingsLanguage.tsx
shared/src/components/SettingsProfile.tsx
shared/src/components/SettingsRepeatList.tsx
shared/src/components/SettingsReset.tsx
shared/src/components/SettingsSchedule.tsx
shared/src/components/SettingsSegment.tsx
shared/src/components/SettingsShortcuts.tsx
shared/src/components/SettingsTabsNav.tsx
shared/src/components/ShortcutEditModal.tsx
shared/src/components/SteppedSlider.tsx
shared/src/components/TagHub/RelationPanel.tsx
shared/src/components/TagHub/TagHubActionSheet.tsx
shared/src/components/TagHub/TagHubDetailPanel.tsx
shared/src/components/TagHub/TagHubEditBlock.tsx
shared/src/components/TagHub/TagHubItemGroups.tsx
shared/src/components/TagHub/TagHubSelectionBar.tsx
shared/src/components/TagHub/TagHubTagPickerPopover.tsx
shared/src/components/TagHub/TagHubTagRail.tsx
shared/src/components/TagHub/TagHubView.tsx
shared/src/components/TagHub/TagIconPicker.tsx
shared/src/components/TagHub/TagQuickEditPopover.tsx
shared/src/components/TagPill.tsx
shared/src/components/TimeRangeField.tsx
shared/src/components/Toast.tsx
shared/src/components/TodoAddDialog.tsx
shared/src/components/TodoStatusCheckbox.tsx
shared/src/components/TodoStatusChoices.tsx
shared/src/components/TrashView.tsx
shared/src/components/UndoRedoButtons.tsx
shared/src/components/briefing/BriefingSidePanels.tsx
shared/src/components/briefing/BriefingView.tsx
shared/src/components/briefing/EveningRows.tsx
shared/src/components/briefing/EveningView.tsx
shared/src/components/briefing/GoalPickerField.tsx
shared/src/components/briefing/GoalTodoLinkScreen.tsx
shared/src/components/briefing/MorningGoalsBlock.tsx
shared/src/components/briefing/MorningGoalsPanel.tsx
shared/src/components/goalTree/GoalDeleteDialog.tsx
shared/src/components/goalTree/GoalDetailPanel.tsx
shared/src/components/itemActions/ItemActionPopover.tsx
shared/src/components/items/ItemLinkPreviewCard.tsx
shared/src/components/materials/DailyDayFooter.tsx
shared/src/components/materials/DailyEntriesPanel.tsx
shared/src/components/materials/DailyMonthCalendar.tsx
shared/src/components/materials/LockedBodyGate.tsx
shared/src/components/materials/NoteConflictBanner.tsx
shared/src/components/materials/NoteDetailPanel.tsx
shared/src/components/materials/SidebarFilterField.tsx
shared/src/components/materials/SidebarListControls.tsx
shared/src/components/materials/StatusFilterChips.tsx
shared/src/components/materials/TemplateApplyPanel.tsx
shared/src/components/materials/TemplateEditPanel.tsx
shared/src/components/materials/TemplateListPanel.tsx
shared/src/components/schedule/AllDayCheck.tsx
shared/src/components/schedule/AllDaySwitch.tsx
shared/src/components/schedule/EventEditorPane.tsx
shared/src/components/schedule/FrequencyEditor.tsx
shared/src/components/schedule/ItemCreatePanel.tsx
shared/src/components/schedule/ItemNoteAttach.tsx
shared/src/components/schedule/QuickCaptureSheet.tsx
shared/src/components/schedule/RepeatScopeDialog.tsx
shared/src/components/schedule/ScheduleFilterScreen.tsx
shared/src/components/schedule/ScheduleFilterStack.tsx
shared/src/components/schedule/ScheduleStateCards.tsx
shared/src/components/schedule/TagFilterPanel.tsx
shared/src/components/schedule/TodayTodoTray.tsx
shared/src/components/schedule/TodoFocusCard.tsx
shared/src/components/styleTokens.ts
shared/src/components/timechart/TimechartAddMenu.tsx
shared/src/components/timechart/TimechartChartHeading.tsx
shared/src/components/timechart/TimechartChartList.tsx
shared/src/components/timechart/TimechartCreateDialog.tsx
shared/src/components/timechart/TimechartEarlierBand.tsx
shared/src/components/timechart/TimechartFilterPanel.tsx
shared/src/components/timechart/TimechartView.tsx
shared/src/styles/tokens.css
web/src/briefing/BriefingScreen.tsx
web/src/components/AppUpdateBanner.tsx
web/src/daily/DailyView.tsx
web/src/index.css
web/src/notes/FormatToolbar.tsx
web/src/notes/ItemLinkMenu.tsx
web/src/notes/NoteListRows.tsx
web/src/notes/NoteRenameField.tsx
web/src/notes/NoteTagFilterPanel.tsx
web/src/notes/NotesSidebarList.tsx
web/src/notes/NotesView.tsx
web/src/notes/OtherNotesPanel.tsx
web/src/notes/SlashMenu.tsx
web/src/notes/TableControls.tsx
web/src/notes/useSidebarContextMenus.tsx
web/src/schedule/CalendarNarrowLayout.tsx
web/src/schedule/OpenInScheduleButton.tsx
web/src/schedule/ScheduleSidebar.tsx
web/src/schedule/TimechartTab.tsx
web/src/settings/SettingsScreen.tsx
web/src/trash/TrashScreen.tsx
web/src/wikitag/LinkPanel.tsx
web/src/wikitag/TagColorControls.tsx
web/src/wikitag/TagPicker.tsx
shared/tests/bottomSheetFullScreen.test.tsx
shared/tests/bottomTabBar.test.tsx
shared/tests/briefingPurposeIndent.test.tsx
shared/tests/briefingRowWrap.test.tsx
shared/tests/briefingSidePanels.test.tsx
shared/tests/briefingSteps.test.tsx
shared/tests/briefingTapTargets.test.tsx
shared/tests/briefingView.test.tsx
shared/tests/createPanelTapTargets.test.tsx
shared/tests/detailFrameSaveReachable.test.tsx
shared/tests/eveningPaper.test.tsx
shared/tests/eventEditorPane.test.tsx
shared/tests/goalDeleteDialog.test.tsx
shared/tests/goalPickerField.test.tsx
shared/tests/loadErrorCard.test.tsx
shared/tests/materialsTapTargets.test.tsx
shared/tests/morningGoalsBlock.test.tsx
shared/tests/noteDetailStickyHeader.test.tsx
shared/tests/noteMobilePolish.test.tsx
shared/tests/noteTagLinkRows.test.tsx
shared/tests/quickCaptureSheet.test.tsx
shared/tests/rightSidebar.test.tsx
shared/tests/scheduleFilterScreen.test.tsx
shared/tests/scheduleFilterStack.test.tsx
shared/tests/scheduleNarrowTapTargets.test.tsx
shared/tests/segmentedControl.test.tsx
shared/tests/selectionBarNarrowColumn.test.tsx
shared/tests/settingsAiIntegration.test.tsx
shared/tests/settingsSegment.test.tsx
shared/tests/settingsTapTargets.test.tsx
shared/tests/sharedTapTargets.test.tsx
shared/tests/sidebarFilterField.test.tsx
shared/tests/tagFilterPanel.test.tsx
shared/tests/tagHubEditBlockNarrow.test.tsx
shared/tests/tagHubMobile.test.tsx
shared/tests/tagHubNarrowRows.test.tsx
shared/tests/tagHubView.test.tsx
shared/tests/tagIconPickerClose.test.tsx
shared/tests/tagIconPickerPanel.test.tsx
shared/tests/tagPillColorChoice.test.tsx
shared/tests/tagQuickEditSwatches.test.tsx
shared/tests/tagRailRowCountAndMenu.test.tsx
shared/tests/titleLineField.test.tsx
shared/tests/todayTodoTray.test.tsx
shared/tests/todoDetailPanel.test.tsx
shared/tests/todoStatusCheckbox.test.tsx
shared/tests/tokensSteps.test.ts
shared/tests/trashView.test.tsx
shared/tests/undoRedoButtons.test.tsx
web/tests/attachmentDelete.test.tsx
web/tests/dailyView.test.tsx
web/tests/formatToolbar.test.tsx
web/tests/itemLinkMenu.test.tsx
web/tests/linkCardNode.test.tsx
web/tests/linkPanel.test.tsx
web/tests/materialsTapTargets.test.tsx
web/tests/noteMobilePolish.test.tsx
web/tests/noteTagFilterPanel.test.tsx
web/tests/noteTitleTagContextMenu.test.tsx
web/tests/notesSidebarRowEdit.test.tsx
web/tests/notesView.test.tsx
web/tests/offlineBanner.test.tsx
web/tests/scheduleNarrowFilter.test.tsx
web/tests/scheduleNarrowStepperTap.test.tsx
web/tests/scheduleOverlays.test.tsx
web/tests/scheduleSidebar.test.tsx
web/tests/slashMenuWidth.test.tsx
web/tests/tableControls.test.tsx
web/tests/tagDisplayColorPick.test.tsx
web/tests/taskListCheckboxSize.test.ts
web/tests/timechartBarMove.test.tsx
web/tests/timechartChartList.test.tsx
.claude/docs/design/prototype/00-context.md
.claude/docs/design/prototype/01-screens.md
.claude/docs/requirements/mobile-scope.md
.claude/rules/frontend.md
```

`shared/tests/bottomTabBar.test.tsx` は新しく作ります。`ScheduleFilterScreen.tsx` とそのテストは、先に入る #3214 が作るファイルです。Scope に無い `SidebarNav.tsx` と `MonthGridParts.tsx` は、grep に当たる行がどちらもコメントなので外しました。着手の前に、ほかの 7 件が入った main でもう一度 grep します。増えたファイルを足してから、Issue の本文へ写します。

---

## Worklog

- 2026-12-28: main `909317bb` で、新しく作るものを除く一覧のファイルがすべてあることを確かめました。

- 2026-12-28: PR #3249 を main に入れました（`58d79ed0`、188 ファイル）。375px 幅の 20 画面で 1 行の部品のべ 1,903 個が 33px から 1px 以内、800px と 1280px は直す前と同じ寸法でした。土台の指示文に「溝を含めた外側を 33px に」と書いた誤りで、ヘッダーのタブが一度 28.5px に縮み、溝を外した高さに直しました。

- 2026-12-28: Scope の外に残っていた 3 ファイルを、こうだいさんの回答を受けて #3252 で直し、main に入れました（PR #3257、`28ec36e66`）。色の見本は、間を 4px 残す形から、先行例（`TagHubEditBlock`）と同じ「見える色は前の大きさ、押せる範囲だけ 33px」に直しました。決まりの例外（間をあけるアイコンの並び）を増やさないためです。

乖離レビュー（2026-12-28 時点）:

1. スコープ逸脱: この計画書の一覧に無い `shared/src/index.ts`（定数の export）と `web/src/MainScreen.tsx`（ヘッダーの高さが画面ごとに 4.5px 違う件）を、Issue の Scope に足して触りました。
2. AC 免除: なし。375px 幅の高さの条件は、Scope の外の 3 ファイルが残るので、印を付けていません。検索に残る 61 行の理由は、PR #3249 の本文に 1 行ずつあります。
3. 途中で出た判断とその行き先: 別の役の指摘（長いタグ名が札からはみ出す件）は、同じ PR で直しました。Scope の外で 33px にならない 3 ファイルと、古い 44px の記述は、最後の報告書で、続きの PR にするかを聞きます。
