---
Status: COMPLETED
Created: 2026-12-27
Branch: claude/inset-focus-ring-3176
Owner-chat: focus-ring
---

# Plan: 強調の枠を全部品で内側に描く（#3176）

## Context

- **動機**: フォーカスの枠とキーボードのカーソルの枠は、部品の 2px 外側に描かれます。スクロールする箱の端や、隣の部品の背景に隠れて欠けます。
- **仕組みの仮説**: Tailwind v4 の `ring-*` は `box-shadow` で、`--tw-ring-inset` が `inset` のとき内側に描かれます。`:focus-visible` にこの変数を立てる規則を共通の CSS に 1 つ置けば、`focus-visible:ring-2` を書いた約 130 か所が、クラスを変えずに内側へ移ります。
- **制約**: PR #3226・#3231・#3232・#3235 が merge 待ちなので、それらが触るファイルは変えません。
- **Non-goals**: 枠の色と太さの変更、選択中を示す枠（フォーカスではない枠）の見た目の変更、`web/src/index.css` のエディタの中の枠（ProseMirror の節の選択とチェックの枠）。

## 検討した代替案

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| 共通の CSS の規則 1 つ + 例外だけ部品側 | ✓ | — | — |
| 約 130 か所に `ring-inset` を書き足す | ✗ | merge 待ちの PR と衝突し、新しい部品で書き忘れると元に戻る | Tailwind が `--tw-ring-inset` をやめたとき |
| 欠ける所だけ直す | ✗ | 2026-12-27 にこうだいさんが「全部品を直す」を選んだ | なし |

## UI / UX の確認

- **採った案の場所**: https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu / `le-base.css` のフォーカスの枠
- **こうだいさんの確認**: 2026-12-19 に試作を直す依頼、2026-12-27 に全部品へ広げる回答

## Scope (Touchable Paths)

```
shared/src/styles/tokens.css
shared/src/components/styleTokens.ts
shared/src/components/Button.tsx
shared/src/components/AddPill.tsx
shared/src/components/SelectCheckbox.tsx
shared/src/components/TodoAddDialog.tsx
shared/src/components/TodoDetailPanel.tsx
shared/src/components/ColorPicker.tsx
shared/src/components/TagHub/TagHubTagRail.tsx
shared/src/components/TagHub/TagHubEditBlock.tsx
shared/src/components/TagHub/TagIconPicker.tsx
shared/src/components/TagHub/TagQuickEditPopover.tsx
shared/src/components/briefing/BriefingView.tsx
shared/src/components/itemActions/ItemActionPopover.tsx
shared/src/components/materials/TemplateApplyPanel.tsx
shared/src/components/materials/TemplateEditPanel.tsx
shared/src/components/schedule/ItemNoteAttach.tsx
shared/src/components/schedule/FrequencyEditor.tsx
shared/src/components/briefing/BriefingSidePanels.tsx
shared/src/components/materials/SidebarFilterField.tsx
web/src/notes/NoteListRows.tsx
web/src/wikitag/TagPicker.tsx
shared/src/components/TagPill.tsx
shared/src/components/timechart/TimechartChartHeading.tsx
shared/src/components/timechart/TimechartView.tsx
shared/tests/fieldFocusRing.test.tsx
shared/tests/addPill.test.tsx
shared/tests/focusRingInset.test.ts
.claude/rules/frontend.md
.claude/docs/vision/plans/2026-12-27-inset-focus-ring.md
```

## Steps

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | `tokens.css` の `@layer base` に、`:focus-visible` へ `--tw-ring-inset: inset` を立てる規則を置く。`input[type=checkbox]`・`input[type=radio]`・`.focus-ring-outside` は除く | 🤖 | `focusRingInset.test.ts` 緑 |
| 2 | `FOCUS_RING` から `ring-offset` を外す。`FOCUS_RING_ON_ACCENT` を on-accent の色の outline（2px、offset -4px）にする | 🤖 | `fieldFocusRing.test.tsx` 緑 |
| 3 | アクセント色・危険色で塗ったボタンを `FOCUS_RING_ON_ACCENT` に替える。`Button` は variant で出し分ける | 🤖 | 型と該当テスト緑 |
| 4 | `TagIconPicker` のカーソルの枠を `ring-inset` にする | 🤖 | 該当テスト緑 |
| 5 | 外側に残す部品（`SelectCheckbox`・色見本・保存できる印の枠・タイムチャートの棒）に `focus-ring-outside` を付ける | 🤖 | 該当テスト緑 |
| 6 | 決まりを `frontend.md` のデザイン規約に書く | 🤖 | 記述がある |
| 7 | 実ブラウザで Tab で一巡し、枠が欠ける部品と、子の背景に隠れる部品を探す（ライト / ダーク、Desktop / 390px） | 👀 | 欠けが 0 件 |

## Acceptance Criteria

- [x] `ci.yml` の全ステップが exit 0（`local-ci.mjs` は使わず、同じコマンドを手で同時に回した）
- [x] `git grep -n 'focus-visible:ring-offset' -- shared/src web/src` が 0 件
- [x] `.claude/rules/frontend.md` に枠の決まりがある
- [x] 実ブラウザの確認で、枠が欠ける部品が 0 件（残っていたノートの一覧の下端の行は、PR #3241 で直した）

## Worklog

- 2026-12-27: 繰り返しの曜日ボタン（`FrequencyEditor.tsx`）を Scope に足しました。選択中は全体がアクセント色で、内側の枠が塗りに溶けるためです。Issue #3176 の Scope と「全部品を直す」という回答の範囲に入ります。
- 2026-12-27: 実ブラウザの計測で、余白のない行（ノートの一覧・朝刊の今後の予定）の文字に枠が重なり、入れ物側で枠を描く検索欄が外側のまま残ると分かったので、3 ファイルを Scope に足しました。`NoteListRows.tsx` は PR #3226 と同じファイルですが、「全部品を直す」の選択肢に重なりの可能性を書いて選ばれています。
- 2026-12-27: 判定役の指摘で、中の部品やタグの色に枠が隠れる `TagPicker.tsx`・`BriefingView.tsx`・`TagPill.tsx` を外側の枠に戻しました。前の 2 件と同じ理由で Scope に足しました。
- 2026-12-27: PR #3236 を main に入れました（57983706）。残りはノートの一覧の下端の行の件だけなので、IN PROGRESS のままにします。
- 2026-12-28: ノートの一覧の行が固定の帯の下に隠れる件を、PR #3241 で main に入れました（df688a8b）。本物の Tab と Shift+Tab で、Desktop の往復 45 か所ずつと、スマホ幅の引き出しの 31 か所が帯の外に出ます。公開 Web への配布と #3176 の close は、進捗メモに残します。

乖離レビュー:

1. スコープ逸脱: 着手時の Scope に 6 ファイルを足しました。Issue #3176 の Scope の中で、merge の前にこうだいさんへ伝えて承認を得ました。
2. AC 免除: なし。「欠けが 0 件」は未達のまま残しています。
3. 途中で出た判断の行き先: 下端の行の件は進捗メモの「次」に置きました。タイムチャートの「一覧へ戻る」ボタンの枠がホバー中に溶ける件は、PR #3236 の本文に書き、直していません。
