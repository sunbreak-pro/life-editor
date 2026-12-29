---
Status: IN PROGRESS # 8 件とも公開 Web に配り、#3251・#3252・#3256 の続きの直しも配りました。残りは iPhone の確認です
Created: 2026-12-28
Branch: chore/tracker-main-20261228-open-issues（この計画書と決定の記録だけ。実装は Issue ごとのブランチ）
Owner-chat: main
Parent: .claude/docs/vision/plans/2026-11-16-completion-scope-and-schedule.md
---

# Plan: いま open の Issue を、直せるものから順に実装する

## Context

- **動機**: 2026-12-28 に、こうだいさんから「現在の Issue を解決するための計画を立ててから実装を開始する」という依頼がありました。open の Issue のうち、コードを変えれば進むものを選び、触るファイルが重ならない順に並べます。
- **起点**: main の `909317bb` です。圏外の機能を消す PR #3226 と、保存の失敗を知らせる PR #3231・#3232 が入り、公開 Web にも配られたあとです。元の Issue（#2762 #3227 #3228）は close 済みで、open の PR は 0 件です。
- **仕組みの仮説**: 実装は `issue-workflow` の台本で回します。Issue ごとに worktree とブランチを作り、実装、全体確認（`node scripts/local-ci.mjs`）、別の目での確認（`role-qa`）、PR の順に進みます。同じファイルを触る Issue は、同じ回に入れません。#3176 の残りと #3215 は台本に合わないので、メインのチャットが進めます（理由は「回の分け方」）。
- **制約**
  - 計画書 `2026-11-16-completion-scope-and-schedule.md` は、12/20 で新しい機能の追加を止めると決めています。#3210〜#3215 はそのあとに起票された画面の改善なので、この決まりとぶつかります。2026-12-28 のダイジェストも「12/30 のあとに回す」を勧めていました。2026-12-28 に、こうだいさんが 8 件とも始めると決めました。
  - `shared/src/i18n/locales/{ja,en}.json` は複数の Issue が追記します。追記の重なりは止める理由にしませんが、PR の前に検査し直します。
  - マイグレーションを含む PR は、`supabase db push` のあとに merge します。
- **Non-goals**
  - 12/30 のあとに回すと決めた #3181 #3168 #3165 #3155 #3148 には着手しません（`decisions/2026-12-25-defer-features-remove-offline-and-stop-report-prs.md`）。
  - `status:frozen` の #677 #898 #2983 #2984 には着手しません。
  - 公開 Web への配布と Issue の close は、この計画の実装の中では行いません。どちらも最後に、こうだいさんに聞きます。例外は #3216 で、2026-12-28 の回答どおりに閉じます。

---

## 対象の仕分け（2026-12-28 時点）

| 扱い | Issue |
| --- | --- |
| この計画で実装する | #3238 #3176（残り）#3210 #3211 #3212 #3213 #3214 #3215 |
| コードを変えずに閉じる | #3216 |
| 2026-12-20 にブラウザで合格し、こうだいさんの目での確認と close だけが残る | #3147 #3146 |
| ブラウザで読むだけで確認が進む | #2936 #2935 |
| 確認用のデータを書けばブラウザで確認が進む | #3164 #2951 #2627 #2585 #2285 |
| 実装の完了条件は済み、iPhone の目視が残る | #3163 |
| こうだいさんの実機・配布・判断が要る | #3180 #3179 #3178 #3171 #3166 #3116 #3002 #2978 #2966 #2929 #2925 #2758 #2624 #2291 #2289 |
| 12/30 のあとに回すと決定済み | #3181 #3168 #3165 #3155 #3148 |
| 凍結・親の Issue・期日のあと | #2983 #2984 #898 #677 #2955 #2674 #2290 #2361 #2575 #2561 #2714 |

確認用のデータは、題を `zz-check` で始めて作り、確認のあとにゴミ箱へ移します。

---

## 着手の前に決めたこと

2026-12-28 に、こうだいさんが選択式の質問で答えました。4 つとも推奨の選択肢です。記録は `decisions/2026-12-28-open-issues-round-answers.md` と `decisions/2026-12-28-mobile-control-height.md` にあります。

| 決めたこと | 対象 | 答え | 理由 |
| --- | --- | --- | --- |
| #3210〜#3215 を、下の試作の案のまま、12/30 の前に始めるか | #3210〜#3215 | 始める | 今回の依頼が「実装を開始する」で、#3210・#3211・#3212 は DB を変えません |
| #3213 の並び順をどこに保存するか | #3213 | DB に列を足す | Desktop とスマホで同じ順になります。端末ごとの保存では順がずれます。既存の `sort_order` は朝刊と Todo の木の順も決めているので、使い回すとほかの画面の順まで変わります |
| #3215 の押せる範囲も 33px にするか | #3215 | 見た目も押せる範囲も 33px | 試作がこの形です。押せる範囲だけ 40px に残すと、入力欄に透明な余白を直接付けられず、包む要素が増えます |
| #3216 を閉じるか | #3216 | 閉じる | 3 つの形は 2026-12-05 に全部却下され、「元に戻す」「やり直す」は使えるときだけ出る形が入っています（経緯は #3216 の節） |

---

## 検討した代替案

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| 触るファイルが重ならない順に、3 つの回に分ける | ✓ | — | — |
| 8 件を 1 回でまとめて起動する | ✗ | #3214 は #3210・#3211・#3212 と、#3215 はほぼ全件と同じファイルを触るので、PR が衝突します | なし |
| #3210・#3211・#3214 を 1 本の PR にまとめる | ✗ | 1 Issue = 1 ブランチ = 1 PR の決まりに反し、戻すときに 3 件とも戻ります | なし |
| #3215 を最初に入れ、ほかを新しい高さの上に作る | ✗ | 約 200 ファイルを変えるので、ほかの 7 件を全部待たせます | なし（2026-12-28 に、最後に入れる順番で決まりました） |
| #3210: 絞り込みをモジュールの変数に持つ | ✗ | サインアウトしても値が残り、テスト同士でも値が漏れます | Provider の外から値を読む必要が出たとき |
| #3213: `sort_order` を流用する | ✗ | 朝刊と Todo の木の順も同時に変わります | 並び順をアプリ全体で 1 つにすると決めたとき |
| #3213: 端末ごとの localStorage に持つ | ✗ | Desktop とスマホで順がずれます | こうだいさんが「端末ごとでよい」と答えたとき |
| #3212: 追加のダイアログと編集パネルにも同じ枠を入れる | ✗ | Issue の範囲は短いシートだけで、ほかの画面へ広がります | こうだいさんが望んだら別の Issue にします（試作は編集パネルにも当てています） |

---

## UI / UX の確認

- **デザインシステム**: Life Editor（https://claude.ai/artifact/KPdEWuLhoeL9MdzRRa43Aa）
- **採った案の場所**: Life Editor 現行版の試作（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu 、version `1797943982-04f8`）。末尾に `#play-Mobile`（スマホ）か `#play-Main`（Desktop）を付けて開き、右上の調整の「微調整」で切り替えます。

| Issue | 切り替えの名前 | 採る案 | 見る枠 |
| --- | --- | --- | --- |
| #3211 | `scheduleNavBtnPlan` | 今日の高さと色・前後の間隔をそろえる | スマホ |
| #3212 | `scheduleQuickFormPlan` | タイトルを上に・日時を 1 つの欄に | スマホ |
| #3213 | `timechartDragPlan` | つまみで並べ替える | Desktop とスマホ |
| #3214 | `scheduleSideFilterPlan` | 追加を下に・絞り込みを別の画面へ | Desktop とスマホ |
| #3215 | `tapSizePlan` | ヘッダーのタブと同じ高さ | スマホ |

- **見せた範囲**: 通常の画面と、#3213 のドラッグ中の画面は試作にあります。読み込み中とエラーの画面は、今の画面のまま変えません。
- **こうだいさんの確認**: #3211 と #3212 は 2026-12-19 の試作へのコメント、#3213 は 2026-12-17 のコメントと 12-22 の「試作に入れる」という決定、#3214 と #3215 は 2026-12-22 の依頼が元です。2026-12-28 に「8 件とも始める」という答えで、試作の案のまま作ると確定しました。
- #3238 と #3176 は不具合の直しで、画面の案はありません。#3210 は見た目が変わらないので、試作に案がありません（本文に明記されています）。

---

## 回の分け方

| 回 | Issue | 始める条件 | 実装役 |
| --- | --- | --- | --- |
| 先に 1 件 | #3176 の残り | なし | メインのチャット |
| 最初 | #3238 #3210 #3211 #3212 #3213 | この計画書と決定の記録が main に入っている | 台本で 3 体まで |
| 次 | #3214 | #3210・#3211・#3212・#3213 が main に入っている | 台本で 1 体 |
| 最後 | #3215 | ほかの実装がすべて main に入っている | 土台を 1 体、そのあと分担で 3 体まで |

- **#3176 の残りを台本に入れない理由**: 台本は、merge 済みの PR（#3236）と既存のブランチ（`claude/inset-focus-ring-3176`）がある Issue を「着地済み」として外します。メインのチャットが `claude/note-list-scroll-band-3176` を作って直します。
- **#3215 を台本に入れない理由**: 台本には、土台を 1 体で先に終えてから分担する段がありません。メインのチャットが、1 つの worktree でこの順に進めます。

- モデルは、実装が `opus`、確認が `sonnet` です。テストを回す役は合わせて 4 体まで、全体で 9 体までにします。
- 台本の `merge` と `runtime` は `false` にします。画面が変わる PR なので、メインのチャットが merge の前に worktree の画面を見てから `merge-round` で入れます。
- #3214 は、#3213 と `tier-1-core.md`・`mobile-scope.md` が重なります。検査が BLOCK を出すので、#3213 が main に入ってから始めます。db push を待つ時間が長くなるときは、#3213 の PR から 2 つの文書の変更を外して #3214 を先に進めます。外した分は、#3213 を merge する直前に足します。

---

## Scope (Touchable Paths)

最初のコードブロックは、この計画書を載せる文書の PR の分です。`scope-overlap.mjs --scope-plan` は最初のブロックしか読まないので、実装のブランチは Issue の本文の Scope で検査します。着手の前に、下の一覧を各 Issue の本文へ写します。

```
.claude/docs/vision/plans/2026-12-28-open-issues-round.md
.claude/docs/vision/plans/2026-11-16-completion-scope-and-schedule.md
.claude/docs/vision/plans/2026-12-28-mobile-control-height.md
.claude/decisions/2026-12-28-open-issues-round-answers.md
.claude/decisions/2026-12-28-mobile-control-height.md
.claude/decisions/2026-11-22-icon-buttons-40px.md
.claude/comm/decisions/ANSWERS.md
```

Issue ごとの Scope は、下の各節に書きます。（新）は新しく作るファイルです。Scope の外の変更が要ると分かったら、方針「実装中スコープ凍結」に従い、実装せずに報告します。

---

## #3238 iPhone のホーム画面アプリで、上の帯がステータスバーに隠れる（軽い）

**いまの動き**: 圏外のお知らせと「再読み込み」の帯は、`App.tsx` の帯の箱に入っています。この箱は上端の安全領域を空けないので、帯の文字が時計の裏に入ります。圏外の機能を消したあとに残る帯は、圏外・不安定・新しい版の 3 つです。

**直し方**

1. `App.tsx` の帯の箱に `peer` と `not-empty:pt-[var(--app-top-inset)]` を足します。帯が無いときは箱が `:empty` なので、今と同じ見た目です。
2. すぐ下の本体の箱に `peer-not-empty:[--app-top-inset:0px]` と `peer-not-empty:[--auth-top-inset:0px]` を足します。帯が出ているあいだだけ、本体の上の空きを 0 にします。
3. `AuthScreen.tsx` の上の余白を `pt-[max(2rem,var(--auth-top-inset,env(safe-area-inset-top)))]` にします。
4. `tokens.css` の `--app-top-inset` のコメントに、帯の箱も読むことを足します。コメントに `--app-top-inset: calc(` の文字列は書きません。`tokensAppTopInset.test.ts` が、その文字列の数を数えるためです。

`MobileDrawer` と `BottomSheet` は `body` の直下に描かれるので、影響を受けません。帯の有無を JS で App に知らせる形は、状態が二重になるので採りません。

```
web/src/App.tsx
web/src/AuthScreen.tsx
shared/src/styles/tokens.css
web/tests/appBannerTopInset.test.tsx            （新）
```

**完了条件**

- [x] `cd web && npx vitest run tests/appBannerTopInset.test.tsx` が exit 0（帯なしで箱が `:empty`、帯ありで上の余白のクラスが付く）
- [x] `cd web && npx vitest run tests/appSessionGate.test.tsx tests/appRecoveryGate.test.tsx tests/shellHeightLockstep.test.ts tests/authScreenSignIn.test.tsx` が exit 0
- [x] `cd shared && npx vitest run tests/appShell.test.tsx tests/tokensAppTopInset.test.ts tests/tokensAppShellHeight.test.ts` が exit 0
- [x] web を build したあとの CSS に、`--app-top-inset:0px` と `--auth-top-inset:0px` の規則がある
- [ ] 👀 配布のあと、iPhone の縦向きで帯の 1 行目から読め、「再読み込み」が押せる。帯とヘッダーのあいだに余分な空きが無く、下のタブが切れない
- [ ] 👀 帯が出ていないときのヘッダーの位置と、Safari のタブ・Desktop の幅での帯の位置が、今と変わらない

**Issue の手順と変える点**: Issue は、直す前に iPhone で `env(safe-area-inset-top)` の値を見るように求めています。`web/index.html` のコメントは「0」と書いていて、報告の画面と合わない可能性があるためです。値を見るには配布が要るので、この計画では先に直し、配布のあとに画面で確かめます。値が 0 なら上の空きは 32px だけになります。それでも帯が隠れるときは、空きの大きさを直します。

---

## #3176 の残り: ノートの一覧の下端の行が、固定の帯に隠れる（軽い）

**いまの動き**: 枠を内側に描く直しは PR #3236 で入りました。残りは、Tab で一覧の下端へ移ったときに、行が固定の帯の下へ入る件です。固定されているのは「他のアイテム」ではありません。Desktop では `TemplateListPanel` のテンプレートの帯、スマホ幅ではテンプレートと作成ボタンをまとめた箱です。タイムチャートの「一覧へ戻る」ボタンの枠が、マウスを乗せたままだと塗りに溶ける件（PR #3236 の本文）は、今回は直しません。

**直し方**

1. 固定の帯に目印の属性を付け、`NotesSidebarList.tsx` で高さを測ります。`useLayoutEffect` と `ResizeObserver` を使い、`typeof ResizeObserver` を先に確かめます。
2. 測った高さを、一覧の根元の CSS 変数 `--note-list-bottom-band` に書きます。帯が無ければ `0px` です。
3. 行の一覧の箱に `[&_*]:scroll-mb-[var(--note-list-bottom-band,0px)]` を付けます。
4. 上の固定の見出しに隠れる件も、同じ形（`scroll-mt`）で直します。
5. 実ブラウザで効かなければ、`:focus-visible` のときだけ `scrollIntoView({ block: "nearest" })` を呼びます。条件は外しません。マウスで押した行が動いて、押し損ねるためです。

帯を `div` で包むと `sticky` が効かなくなるので、包みません。全セクションで共有する `RightSidebarContents` は変えません。

```
web/src/notes/NotesSidebarList.tsx
shared/src/components/materials/TemplateListPanel.tsx
web/tests/notesSidebarScrollBand.test.tsx       （新）
web/tests/notesSidebarPinnedCreate.test.tsx
web/tests/notesView.test.tsx
web/tests/noteRowPinSlot.test.tsx
shared/tests/templateListPanel.test.tsx
```

**完了条件**

- [x] `cd web && npx vitest run tests/notesSidebarScrollBand.test.tsx tests/notesSidebarPinnedCreate.test.tsx tests/notesView.test.tsx tests/noteRowPinSlot.test.tsx` が exit 0（帯の高さを差し替えると変数がその px になり、帯が無いと `0px` になる）
- [x] 👀 Desktop で、テンプレートを閉じた状態と開いた状態の両方で、Tab で移った行の全体が帯の上に出る
- [x] 👀 幅 390px の引き出しでも、行と「他のアイテム」が隠れない
- [x] 画面の確認のあと、計画書 `2026-12-27-inset-focus-ring.md` を COMPLETED にして `.claude/archive/` へ移した（実装のブランチには載せず、記録の PR で行う）

---

## #3210 ほかのセクションへ移って戻っても、予定の絞り込みを保つ（中くらい）

**いまの動き**: 「繰り返しを隠す」・選んだタグ・種類の 3 つは、`useScheduleGridFilters` の中の state です。画面が外れると消えます。Issue は「タイムチャートのタブとの行き来でも保たれることを確かめる」と書いていますが、いまはその行き来でも消えています。これも直します。

**直し方**

1. `ScheduleFilterStateContext.tsx` を作り、`repeatsHidden`・`pickedTagIds`・`kind` と setter を持たせます。state に持ち主の `userId` を一緒に入れ、違う人なら初期値を返します。
2. Provider は `AppProviders.tsx` に足し、`userId` を渡します。`key` は付けません。アカウントが変わるたびに外枠を作り直すことになるためです。
3. `useScheduleGridFilters` は任意の `filterState` を受け取ります。渡されなければ、今と同じローカルの state を使います。`CalendarTab` が値を読むフックは `createOptionalContextHook` で作り、Provider が無くても例外を投げないようにします。Provider を置かずに `CalendarTab` を描くテストが 7 本あるためです。
4. setter は `useCallback` で固定します。`revealOnGrid` などの依存に入っていて、作り直すと effect がもう一度動くためです。
5. ファイルの冒頭の「None of the three is persisted」の段落を、「開いているあいだは保ち、再読み込みで戻す」に直します。

localStorage には書きません。表示中の週・月と日付は、一緒に保ちません。`tier-1-core.md` の 1 文は、#3214 の PR でまとめて直します。

```
web/src/schedule/ScheduleFilterStateContext.tsx （新）
web/src/schedule/useScheduleGridFilters.ts
web/src/schedule/CalendarTab.tsx
web/src/AppProviders.tsx
web/tests/scheduleFilterState.test.tsx          （新）
web/tests/appProvidersOrder.test.tsx
```

**完了条件**

- [x] `cd web && npx vitest run tests/scheduleFilterState.test.tsx` が exit 0（フックを外して付け直すと 3 つとも残る。Provider を作り直すか `userId` を変えると初期値に戻る）
- [x] `web/tests/useScheduleGridFilters.test.tsx` を変えずに、同じテストが exit 0
- [x] `cd web && npx vitest run tests/calendarTabRangeFillGate.test.tsx tests/itemPanelHost.test.tsx tests/monthSlideRangeFill.test.tsx tests/scheduleNarrowHost.test.tsx tests/scheduleNewTodoIntent.test.tsx tests/scheduleSheetDuplicate.test.tsx tests/scheduleTodoDetailReturn.test.tsx` が exit 0
- [x] 差分に `localStorage` と `sessionStorage` の追加が無い
- [ ] 👀 Desktop とスマホの実機で、セクションとタブを行き来しても絞り込みが残る（merge の前は、スマホ幅の画面で確かめる）

**危ない点**: リンクから Todo を開くと、種類が「Todo だけ」になります。直したあとは、この状態もセクションをまたいで残ります。件数の印と「すべて表示」で解除できます。

---

## #3211 スマホの「今日」ボタンの高さと色、前後のボタンの隙間（軽い）

**直し方**: 変えるのは `CalendarNarrowLayout.tsx` だけです。Desktop の `ScheduleToolbar.tsx` は触りません。

| 部品 | 今 | 直したあと |
| --- | --- | --- |
| 「今日」の高さ | `min-h-11` と `py-1.5` | `h-8 min-h-lumen-tap-touch`（隣のボタンと同じ） |
| 「今日」の色 | `text-lumen-text`、枠は `border-lumen-border-strong` | `bg-lumen-accent-subtle text-lumen-accent`、枠は `border-lumen-accent` |
| 「今日」の文字 | `font-medium` | `font-semibold`、左右の余白は 0.75rem のまま |
| 絞り込み・前へ・次へ | 前へと次へは隙間なし、絞り込みは 0.5rem 離れる | 3 つを `flex shrink-0 gap-1.5`（0.375rem）の 1 つの箱に入れる |

`cn` はクラスを単純につなぐだけなので、`text-lumen-text` は足し重ねずに置き換えます。間隔について書いた今のコメント 2 か所も、新しい形に直します。高さは #3215 で一緒に下がります。`01-screens.md` の「今日」の記述は、#3212 の PR で直します。`mobile-scope.md` のカレンダーの行にある「0.5rem あけ、‹ と › はくっつけたまま」は、#3214 の PR で直します。

```
web/src/schedule/CalendarNarrowLayout.tsx
web/tests/scheduleNarrowStepperTap.test.tsx
web/tests/scheduleNarrowFilter.test.tsx
```

**完了条件**

- [x] `cd web && npx vitest run tests/scheduleNarrowStepperTap.test.tsx tests/scheduleNarrowFilter.test.tsx tests/scheduleNarrowHost.test.tsx` が exit 0（高さのクラスが同じ、3 つのボタンの親が `gap-1.5`、「今日」に `min-h-11` と `text-lumen-text` が無い）
- [x] 差分に `ScheduleToolbar.tsx` が無い
- [ ] 👀 スマホ幅のライトとダークで高さがそろい、点灯中の絞り込みボタンと見分けられる。幅 360px で月の見出しが省略されない（見出しだけが残る。日本語の 14px と 18px は省略されず、22px と、英語の長い月名は省略される）

---

## #3212 スマホの追加のシートの並びと「日時」の枠（中くらい）

**いまの動き**: 短いシートにあるのは、日付 1 つと、開始・終了の時刻です。終了日と終日の操作はありません。Issue の「開始日・終了日が分かれている」は、今のコードと合っていません。

**並び（上から）**

1. タイトル。見出しは出さず、案内の文字と読み上げの名前を「タイトル」にします。欄の形は、今の下線だけの形（`FORM_TITLE_FIELD`）のままにします。試作は枠で囲んでいますが、#3024 で決めた形を残します。試作と違うので、ここは仮定です。
2. 種類のタブ。見出し「種類」は出しません。枠込みで 40px の高さにし、押せる範囲は 44px を保ちます。
3. 「日時」の枠（`role="group"`）。右上に「終日」を置きます。
4. 「詳しく入力」と「追加」。

**枠の中**

| 場合 | 1 行目 | 2 行目 |
| --- | --- | --- |
| 予定 | 開始・日付・開始時刻 | 終了・（空き）・終了時刻 |
| 予定で終日 | 開始・日付 | 出さない |
| Todo | 日付・日付の欄 | 出さない（終日も出さない） |

2 行目の空きは、終了日（#3181）を入れる場所です。枠の値は、間隔 0.5rem、内側の余白 0.625rem、角丸 8px、枠線 `border`、地の色 `bg-secondary` です。行の名前は幅 2.25rem・0.8125rem、時刻の欄は幅 5rem です。

**直し方**

1. `TimeRangeField` に任意の `renderRows` を足し、開始と終了の欄を呼び出し側で並べられるようにします。渡さないときの DOM は変えません。
2. `SegmentedControl` に低い段を足します。先に、今の `sm` で足りるかを確かめます。足すときは、大きさの表 4 つすべてに行を足します。
3. `BottomSheet` に任意の `avoidKeyboard` を足します。`useSoftKeyboard` と `useVisualViewport` で、キーボードの分だけシートを持ち上げ、高さの上限も同じだけ下げます。上限を下げないと、低い画面で一番上のタイトルが外へ出ます。上限は inline の style で上書きします。渡すのは短いシートだけです。
4. 終日の state をシートに持ち、「追加」と「詳しく入力」の両方へ `isTodo || allDay` を渡します。今は両方とも Todo かどうかだけを渡しています。
5. タイトルの欄に `DIALOG_AUTOFOCUS_SKIP` を付けます。ダイアログは最初の操作できる部品に入力の位置を置くので、付けないと、開いた直後にキーボードが出ます。
6. `ScheduleOverlays.tsx` から、新しい文言 `scheduleScreen.quickAddWhen`（日時 / When）を渡します。
7. `01-screens.md` のクイック追加の記述と、#3211 の「今日」の記述を直します。

既存の読み上げの名前（Date / Start / End）は変えません。枠に `overflow-hidden` は付けません。時刻の候補の一覧が切れるためです。開いた直後にキーボードを出さない今の動きは、そのままにします。試作は開いた直後にタイトルへ入力の位置を置く形なので、ここは仮定です。

```
shared/src/components/schedule/QuickCaptureSheet.tsx
shared/src/components/TimeRangeField.tsx
shared/src/components/SegmentedControl.tsx
shared/src/components/BottomSheet.tsx
web/src/schedule/ScheduleOverlays.tsx
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
shared/tests/quickCaptureSheet.test.tsx
shared/tests/titleLineField.test.tsx
shared/tests/timeRangeField.test.tsx
shared/tests/segmentedControl.test.tsx
shared/tests/bottomSheetKeyboard.test.tsx       （新）
web/tests/scheduleOverlays.test.tsx
.claude/docs/design/prototype/01-screens.md
```

**完了条件**

- [x] `cd shared && npx vitest run tests/quickCaptureSheet.test.tsx tests/titleLineField.test.tsx tests/timeRangeField.test.tsx tests/segmentedControl.test.tsx tests/bottomSheetKeyboard.test.tsx tests/scheduleNarrowFieldShrink.test.tsx tests/createPanelTapTargets.test.tsx tests/sharedTapTargets.test.tsx` が exit 0
- [x] テストで、タイトル、種類のタブ、「日時」の枠の順に並ぶ
- [x] テストで、終日を押すと時刻の欄が消えて日付が残り、「追加」と「詳しく入力」の両方が `isAllDay: true` を渡す
- [x] テストで、開いた直後の入力の位置がタイトルの欄ではない
- [x] テストで、Todo は日付の欄 1 つだけになる
- [x] テストで、見えている高さが 300px 以上縮むと下の余白が付いて高さの上限が下がり、戻すと元に戻る
- [x] `cd web && npx vitest run tests/scheduleOverlays.test.tsx` が exit 0
- [ ] 👀 iPhone で、キーボードを出したまま「追加」まで届く。朝刊の「+」から開いたシートも同じ形になる

---

## #3213 タイムチャートの行を、つまみのドラッグと矢印キーで並べ替える（重い）

**保存先**: DB に列を足します（2026-12-28 のこうだいさんの回答）。

**動きの決まり**

- 動かせるのは、同じ親の、同じ種類の兄弟の中だけです。単位は、最上位の目標、ある目標の子目標、ある目標の Todo、目標なしの Todo の 4 つです。子目標と Todo は入れ替わりません。
- 目標を動かすと、下の子目標と Todo も付いて動きます。
- 手で並べた順が、目標の種類の順と日付の順の両方より優先します。並べていない行は、手で並べた行のあとに今の順で続きます。
- 「進み具合」「名前」の順で見ているときは、つまみを出しません。
- 目標は種類の札（年・月・週と、区切りの無い目標）がつまみになります。Todo は行の左端につまみを置きます。
- スマホは、行のラベルの欄（つまみを含む）を 500ms 長押しして持ち上げます。その前に指が動けば、ふつうのスクロールです。試作は 4px 動かすと始まる形で、長押しはこの計画の仮定です。スクロールを残すため、試作の `touch-action: none` は付けません。
- 上下の矢印キーで 1 つずつ動かします。600ms 止まったときに 1 回だけ保存し、入力の位置はつまみに残します。
- この順を使うのはタイムチャートだけです。朝刊や Todo の木の順は変わりません。

**見た目の値（試作）**

| 部品 | Desktop | スマホ |
| --- | --- | --- |
| 札のつまみ | 最小の幅 1.5rem、高さ 1.375rem、左右 0.375rem、地の色 `bg-secondary` | 高さ 2rem |
| Todo のつまみ | 幅 1.125rem、高さ 1.5rem、普段は薄さ 0.4 で、行に乗せると 1 | 幅 1.5rem、高さ 2.75rem、常に 1 |
| 落とす先の線 | 高さ 3px、角丸 2px、アクセント色、ラベルと帯の両方にまたぐ | 同じ |
| 持っている元の行 | 薄さ 0.35 | 同じ |

つまみの絵は `GripVertical`（0.9rem）です。元の位置に落ちるときは、線を出しません。指に付いて動く写しは座標が要るので、作るかどうかを実装の中で決めず、まず線と薄さだけで作ります。読み上げの名前は「並べ替え: 年間目標「題」。上下の矢印キーで動かせます」の形です。

**直し方（この順に直列で進めます）**

1. マイグレーションを書きます。`goals_payload`・`goal_todo_links`・`tasks_payload` に、NULL を許す `chart_order integer` を足します。NULL は「手で並べていない」の意味なので、今あるデータの見た目は変わりません。
2. 型・mapper・service を直します。`goalCreateToRows` と `todoNodeToRows` には `chart_order` を入れません。まとめて書き込むときに、順が NULL に戻るのを防ぐためです。`TasksPayloadRow` に列を足し、書き込みの型からは外します。`TodoNode` の形が変わるので、端末の控えの版 `CACHE_SCHEMA_VERSION` を 3 に上げ、`persistentCacheShape.test.ts` に版 3 の形を足します。つながりの順は、`DataService` に `setGoalTodoLinkOrder` を足して書きます。
3. 並べ替えの計算を `timechartReorder.ts` に純関数で書き、`buildTimechartRows.ts` が `chartOrder` を先に見るようにします。
4. ドラッグを `useTimechartRowDrag.ts` に作ります。落とす先は座標ではなく `data-row-key` で引きます。`Esc` と `pointercancel` で取り消します。
5. `useTimechartReorder.ts` で保存と取り消しをつなぎます。書き込みの順番待ちは今のコードに無いので、ここに作ります。前の保存が終わってから次を書きます。保存中の順は、`useTimechartGoalWrites.ts` の `pendingTicks` と同じ形で読み取りに重ねます。終わったら `linkWriteFence` を進め、古い読み取りで順が戻らないようにします。取り消しは、明示の `null` を渡して NULL へ戻します。更新の判定は、それぞれの mapper の今の決まりに合わせます。目標は `!== undefined`、Todo は `in` です。
6. 文言と文書を直し、`life-editor-migration-validator` に DDL を確かめさせます。

`focus-ring-outside` は、つまみに付けません。

```
supabase/migrations/0048_timechart_manual_order.sql （新。番号は着手の直前に確かめる）
shared/src/types/goal.ts
shared/src/types/todoTree.ts
shared/src/services/goalMapper.ts
shared/src/services/todoMapper.ts
shared/src/services/SupabaseGoalsService.ts
shared/src/services/DataService.ts
shared/src/state/persistentCache.ts
shared/src/components/timechart/timechartReorder.ts  （新）
shared/src/components/timechart/useTimechartRowDrag.ts （新）
shared/src/components/timechart/buildTimechartRows.ts
shared/src/components/timechart/TimechartView.tsx
shared/src/components/timechart/index.ts
shared/src/components/index.ts
shared/src/index.ts
web/src/schedule/useTimechartReorder.ts          （新）
web/src/schedule/useTimechartGoalWrites.ts
web/src/schedule/TimechartTab.tsx
web/src/schedule/useTimechartLabels.ts
web/src/goals/useGoalsUndo.ts
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
shared/tests/timechartReorder.test.ts            （新）
shared/tests/buildTimechartRows.test.ts
shared/tests/goalMapper.test.ts
shared/tests/SupabaseGoalsService.test.ts
shared/tests/itemsMetaShared.test.ts
shared/tests/todoMapper.test.ts
shared/tests/persistentCacheShape.test.ts
shared/tests/legacyFolderFilter.test.ts
shared/tests/itemChanges.test.ts
web/tests/timechartReorder.test.tsx              （新）
.claude/docs/vision/db-conventions.md
.claude/docs/requirements/tier-1-core.md
.claude/docs/requirements/mobile-scope.md
```

**完了条件**

- [x] `cd shared && npx vitest run tests/timechartReorder.test.ts tests/buildTimechartRows.test.ts tests/goalMapper.test.ts tests/SupabaseGoalsService.test.ts tests/itemsMetaShared.test.ts tests/todoMapper.test.ts tests/persistentCacheShape.test.ts tests/legacyFolderFilter.test.ts tests/itemChanges.test.ts` が exit 0（`chartOrder` がすべて NULL なら今の順と同じ。別の親の行へは動かない。目標を動かすと、下の子目標と Todo も一緒に動く）
- [x] `cd web && npx vitest run tests/timechartReorder.test.tsx` が exit 0（ドラッグと矢印キーで順が変わる。連打しても保存は 1 回。取り消すと NULL を含む元の値に戻る。保存に失敗すると知らせが出て順が戻る）
- [x] Issue のコメントに、並び順の保存先の答え（DB に列を足す）がある
- [x] `life-editor-migration-validator` の指摘のうち、直さないと通せないものが 0 件
- [x] db push のあと、3 つの表に `chart_order` がある（`list_tables` で確かめる）
- [x] 👀 落とす先の線、札がつまみに変わる動き、スマホ幅の長押しと縦スクロールの両立

---

## #3214 「予定を追加」を下へ、絞り込みを別の画面へ（重い）

**着手の条件**: #3210・#3211・#3212・#3213 が main に入っていることです。

**画面の決まり**

| 項目 | Desktop | スマホ |
| --- | --- | --- |
| 「予定を追加」 | 横の欄の上（今のまま） | 引き出しの最下部に固定 |
| 横の欄の絞り込み | 「表示と絞り込み」の 1 行 | 同じ 1 行 |
| 絞り込みの画面の枠 | `Modal`、`maxWidth="30rem"`、`fitViewport`、下に「閉じる」 | `BottomSheet` の `fullScreen`、左上に戻る |
| 帯の絞り込みボタン | 同じ画面を直接開く | 同じ画面を直接開く |

- 1 行には、要約・件数の印・矢印を置きます。要約は、条件が無ければ「すべて表示しています」です。あれば「予定だけ」「Todo だけ」「祝日を隠す」「繰り返しを隠す」「グループ「名前」」「タグ N 件」を「・」でつなぎます。
- 隠している件数の「この期間の N 件を隠しています」は、1 行の下に残します。
- 絞り込みの画面の並びは、種類、表示するもの（祝日・繰り返し）、タグ、グループ、「すべて表示」です。横の欄にある種類のタブも残します。
- 1 行の高さは Desktop 2.75rem・スマホ 3rem です。条件があるときは、アクセント色の枠と薄い地の色にします。

**直し方**

1. `ScheduleFilterScreen.tsx` を shared に作ります。タグとグループは、今の `TagFilterPanel` をそのまま使います。グループの保存・編集・削除は、すでにこの部品にあります。この部品が持つ「解除」と「閉じる」は、画面の側の「すべて表示」と「閉じる」と重なるので、任意の prop で消せるようにします。
2. `ScheduleFilterStack.tsx` を 1 行の形に作り替え、「予定を追加」を分けます。要約の文字列は web で組み立てて渡します。
3. `RightSidebarContents.tsx` の受け皿を、一覧が短いときも下まで届く形にします。全セクションで共有する部品なので、素材やつながりの欄も目で見ます。
4. `ScheduleOverlays.tsx` に渡す表示条件の束は、今ある `tagFilter` の中の任意の項目にします。`ItemPanelHost` は渡さずに済み、間の `ScheduleOverlayHost.tsx` も変えずに済みます。
5. `scheduleCopy.ts` で、Desktop の帯のボタンの読み上げの名前を「絞り込み」に変えます。点灯中の名前と件数は、タグだけを数える今の形のままにします。祝日と繰り返しは、帯に自分のボタンがあるためです。
6. `mobile-scope.md` と `tier-1-core.md` を直します。#3210・#3211・#3212 の分もここでまとめます。

2026-12-13 の決定「スマホの絞り込みは左の欄にまとめる」は、`decisions/2026-12-28-open-issues-round-answers.md` で改めました。

```
shared/src/components/schedule/ScheduleFilterScreen.tsx （新）
shared/src/components/schedule/ScheduleFilterStack.tsx
shared/src/components/schedule/TagFilterPanel.tsx
shared/src/components/schedule/index.ts
shared/src/components/RightSidebarContents.tsx
web/src/schedule/CalendarTab.tsx
web/src/schedule/ScheduleSidebar.tsx
web/src/schedule/ScheduleOverlays.tsx
web/src/schedule/CalendarNarrowLayout.tsx
web/src/schedule/useScheduleGridFilters.ts
web/src/schedule/scheduleCopy.ts
shared/src/i18n/locales/ja.json
shared/src/i18n/locales/en.json
shared/tests/scheduleFilterScreen.test.tsx       （新）
shared/tests/scheduleFilterStack.test.tsx
shared/tests/tagFilterPanel.test.tsx
shared/tests/rightSidebar.test.tsx
web/tests/scheduleSidebar.test.tsx
web/tests/scheduleNarrowHost.test.tsx
web/tests/scheduleNarrowFilter.test.tsx
web/tests/scheduleOverlays.test.tsx
.claude/docs/requirements/mobile-scope.md
.claude/docs/requirements/tier-1-core.md
.claude/docs/design/prototype/01-screens.md
```

**完了条件**

- [x] `cd shared && npx vitest run tests/scheduleFilterScreen.test.tsx tests/scheduleFilterStack.test.tsx tests/tagFilterPanel.test.tsx tests/rightSidebar.test.tsx` が exit 0
- [x] `cd web && npx vitest run tests/scheduleSidebar.test.tsx tests/scheduleNarrowHost.test.tsx tests/scheduleNarrowFilter.test.tsx tests/scheduleOverlays.test.tsx` が exit 0
- [x] テストで、1 行に要約と件数の印が出る。条件が無いときは印が出ない
- [x] テストで、画面の中で種類・祝日・繰り返し・タグを変えると、月の表と一覧の行が変わる
- [x] テストで、グループの保存・編集・削除が、今と同じ保存の関数を呼ぶ
- [x] テストで、帯の絞り込みボタンを押すと、この画面が開く
- [x] 👀 スマホで「予定を追加」が、一覧が短くても長くても最下部にある
- [x] 👀 素材とつながりの横の欄の見た目が変わっていない

---

## #3215 スマホの 1 行の部品の高さを 33px にそろえる（重い）

触るファイルが約 200 本あるので、計画書を [`2026-12-28-mobile-control-height.md`](./2026-12-28-mobile-control-height.md) に分けました。始めるのは、ほかの 7 件が main に入ったあとです。

---

## #3216 スマホのヘッダーの帯の置き場（コードを変えずに閉じる）

Issue が挙げる 3 つの形（帯の右を整理・追加を下に浮かせる・帯を下へ移す）は、2026-12-05 に全部却下されています（`decisions/2026-12-05-narrow-header-stays-undo-when-available.md`）。採られたのは、今の形のまま「元に戻す」「やり直す」を使えるときだけ出す形で、PR #3103 で入りました。2026-12-15 に「どちらかが使えるあいだは 2 つとも出す」に改め（`decisions/2026-12-15-narrow-undo-pair-appears-together.md`）、PR #3107 で入りました。検索と追加は、いまのアプリの帯にはありません。

決定の記録を指すコメントを書いて閉じます。2026-12-28 に、こうだいさんが閉じると決めました。困りごとがもう一度挙がったときは、帯を下へ移す案から見直します。

---

## Steps

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | 4 つの決めることに答えてもらう（2026-12-28 に済み） | 🛑 人手 | 4 つの答えがそろう |
| 2 | 決定の記録と `ANSWERS.md` の行を書き、この計画書と一緒に文書の PR にして main へ入れる | 🤖 自律 | `node .claude/scripts/records.mjs check` が OK、PR が merge 済み |
| 3 | 各 Issue の本文の Scope を、この計画書の一覧に直す。#3213 と #3215 には答えをコメントで残す | 🤖 自律 | `scope-overlap.mjs --issues` が最初の回の 5 件と #3176 で BLOCK なし |
| 4 | #3216 に、2026-12-05 と 2026-12-15 の決定の記録を指すコメントを書いて閉じる（close が権限の設定で止まったら、こうだいさんに頼む） | 🤖 自律 | #3216 が closed |
| 5 | #3176 の残りを直して PR にし、続けて最初の回を起動する（#3238 #3210 #3211 #3212 #3213） | 🤖 自律 | 各 PR が open、`local-ci.mjs` が exit 0 |
| 6 | #3213 を除く PR ごとに、worktree の画面を実ブラウザで見る | 🤖 自律 | 上の 👀 のうち、実機が要らないものを確かめて PR に書く |
| 7 | #3213 を除く 5 本を `merge-round` で入れる | 🤖 自律 | 5 本が merged、main の全体確認が exit 0 |
| 8 | #3213 の db push を打ち、worktree の画面を実ブラウザで見てから merge する | 🛑 人手 | 3 つの表に列があり、画面の確認が済み、PR が merged |
| 9 | 次の回を起動し、画面を見て入れる（#3214） | 🤖 自律 | PR が merged |
| 10 | #3215 を、専用の計画書の順で実装し、画面を見て入れる | 🤖 自律 | PR が merged |
| 11 | ブラウザで進む 7 件を確かめ、確認済みの #3146・#3147 と合わせて閉じる候補を一覧にする | 🤖 自律 | 7 件の結果が Issue のコメントにある |
| 12 | 配布する範囲を決めてもらい、公開 Web に配る | 🛑 人手 | 公開 Web の版が main と同じ |
| 13 | iPhone で見る項目を確かめてもらう | 👀 目視 | 各 Issue の 👀 が埋まる |

---

## Acceptance Criteria (機械検証可能)

- [x] #3238 #3176 #3210 #3211 #3212 #3213 #3214 #3215 の PR が、すべて merged（`gh pr list --state merged`）
- [x] main で `node scripts/local-ci.mjs` が exit 0
- [x] 各 PR の差分が、その Issue の Scope の中に収まっている
- [x] `gh issue view 3216` のコメントに、2026-12-05 と 2026-12-15 の決定の記録を指す行がある
- [x] `goals_payload`・`goal_todo_links`・`tasks_payload` に `chart_order` がある
- [ ] この計画書・`2026-12-28-mobile-control-height.md`（どちらも iPhone の確認が残る）・`2026-12-27-inset-focus-ring.md` の Status を更新し、終えたものを `archive/` へ移した

---

## DB Migration Notes

対象は #3213 だけです。

1. Claude Code が `supabase/migrations/0048_timechart_manual_order.sql` をローカルに書きます。`add column if not exists` を使い、既定の値は付けません。
2. PR は push まで進めて止めます。
3. こうだいさんが、#3213 の worktree（`C:/Users/user/orca/workspaces/life-editor/wf-3213`）で `supabase db push` を打ちます。リポジトリの直下で打つと新しいファイルが見えず、「最新です」と出て何も流れません。Step 7 の `merge-round` が worktree を外していたら、先に開き直します。
4. Claude Code が `list_tables` で 3 つの列を確かめ、worktree の画面でタイムチャートと Todo を見ます。列が無いと読み込みが失敗するので、画面の確認は db push の前にはできません。
5. こうだいさんに、PR の merge のコマンドを打ってもらいます。マイグレーション入りの PR は、`merge-round` が見送るためです。

**順番を逆にしてはいけません。** mapper は列の名前を並べて読むので、列が無いまま merge して配ると、本番の Todo と目標の読み込みが全部失敗します。

ロールバックは、列を消す新しい番号のマイグレーションを足します。反映済みのファイルは編集しません。

---

## Risks / Known Issues 参照

- jsdom にはレイアウトが無いので、隠れる・そろう・収まるの確認はテストではできません。上の 👀 は、すべて実ブラウザか実機で見ます。
- 単体で全体確認が通った PR 同士でも、組み合わせで main が赤くなることがあります。`merge-round` は 1 本ずつ入れ、最後に main で全体確認を回します。
- merge 済みのブランチの worktree（`wf-2762`・`wf-3227`・`wf-3228`・`repeat-undo`・`focus-ring`）が残っていると、`scope-overlap.mjs` が見かけの BLOCK を出します。消す前に、`finished-work` スキルで確認を取ります。
- merge だけでは、公開 Web に届きません。#3238 の実機の確認は、配布のあとになります。

---

## 最後にまとめて聞くこと

実装は止めずに進め、次の点は最後の報告のあとに聞きます。

- 試作と違う形にした 3 点を、そのままにするか。#3212 のタイトルの欄は今の下線の形、開いた直後の入力の位置は今と同じ、#3213 のスマホの持ち上げは長押しです。
- 編集パネルにも「日時」の枠を入れるか。試作は 2026-12-22 のコメントで、編集パネルにも同じ形を当てています。
- 2026-12-19 の試作のコメント「チャットは凍結し、機能も削除する方針に切り替えた」を受けて、#2955・#2983・#2984 と土台のコードをどうするか。
- 公開 Web への配布の時期と、merge 済みの worktree の片付け。

---

## References

- 試作の値の元: 上の試作の Artifact（version `1797943982-04f8`）
- 決定の記録: `decisions/2026-12-05-narrow-header-stays-undo-when-available.md`・`decisions/2026-12-15-narrow-undo-pair-appears-together.md`・`decisions/2026-12-13-schedule-side-column-homes.md`・`decisions/2026-12-25-defer-features-remove-offline-and-stop-report-prs.md`・`decisions/2026-11-22-icon-buttons-40px.md`
- 進め方: `.claude/issue-workflow.md`、`issue-workflow`・`merge-round`・`db-migration` スキル

---

## Worklog

- 2026-12-28: open の Issue を読むだけの下調べで仕分け、この計画書を書きました。Issue の本文と今のコードが食い違っていた点は、各節の「いまの動き」に直して書きました。
- 2026-12-28: 読むだけの確認役 6 体に、コード・Issue・試作の値・決定の記録と突き合わせさせました。#3213 の触るファイルの不足、#3212 の入力の位置、台本に入らない 2 件、close 済みの 3 件を直しました。
- 2026-12-28: こうだいさんの 4 つの回答を反映しました。文書の PR #3240 の確認で、回答の前の書き方が残っていた所と、#3216 を閉じる手順の抜けを直しました。

- 2026-12-28: 8 件を 9 本の PR で main に入れました（#3241 #3242 #3243 #3244 #3245 #3247 #3246 #3248 #3249。main は `58d79ed0`）。どの PR も触ったファイルは Issue の Scope の中で、手元の全体確認は緑、別の役の確認は直さないと通せない指摘が 0 件です。#3246 は、db push のあとにこうだいさんが merge しました。残りは、手順 11 の 5 件の確認（確認用のデータを作る了承が要ります）、公開 Web への配布、iPhone の確認です。

- 2026-12-28: 報告書（`.claude/docs/reports/2026-12-28-open-issues-round-result.html`）の 6 つの判断に、こうだいさんが回答しました。選択肢と選ばれた案は次のとおりで、どれも推奨の案です。
  - 公開 Web への配布: いま配る（ほかの案は、まとめて配る・配らない）。main `a0e54cccc` を配りました（Cloudflare の版 `5090b584`）。
  - 画面で確認済みの #2935 #2936 #3146 #3147: 4 件とも閉じる。確かめた内容をコメントして閉じました。
  - 確認用のデータが要る 5 件: 作って確かめる。#2951 #3164 #2627 #2285 を公開 Web で確かめ、結果を各 Issue に書きました。#2585 は、公開 Web のパスワードの欄に Claude Code が入力できないので、こうだいさんの操作が残ります。確認用のデータは、すべてゴミ箱に入れました。
  - 実装の途中で見つけた 4 つ: 並び順と 33px を直し、残り 2 つは Issue に書くだけにする。#3251（並び順）と #3252（33px）を直し、#3253 と #3254 は起票だけしました。
  - 誤って並び順が変わった Todo: そのままにする。
  - 作業フォルダ 10 個: 消す。
- 2026-12-28: 確認の途中で、新しい不具合を 2 つ見つけて起票しました。#3255（右パネルの読み込み中の帯が、ダークの色で背景に溶けて見えない）と #3256（目標に一度でもつないだ Todo を、予定に変換できない）です。

- 2026-12-29: 続きの 4 つの判断に、こうだいさんが回答しました。
  - 並び順の直し（#3251）: Scope を広げて漏れを塞ぎ、#3252 とまとめて配る（推奨の案）。`useTimechartReorder.ts` と `useItemConversion.ts` を足して直し、main に入れました（PR #3259、`13023c8d0`）。#3252 と一緒に公開 Web に配り（Cloudflare の版 `aafcb45b`）、外した直後の「元に戻す」と、幅 375px の色の見本の 33px を公開 Web で確かめました。
  - 確認の済んだ Issue: 33px も含めて 5 件（#2951 #3164 #2627 #2285 #3252）を閉じる。閉じました。
  - 作業フォルダ: `wf-3252` も含めて 11 個を消す（推奨の案）。消しました。
  - 目標につないだ Todo の変換（#3256）: 自由記述で「変換を断り、この場で外すかどうかを選択できるようにする」。選択の画面を試作に足し、同じ日の次の回答「外して変換まで進む（推奨）」で形が決まりました。main に入れました（PR #3260、`67da83839`）。
- 2026-12-29: 次の 3 つの判断にも回答がありました。#3256 は外して変換まで進む、#3251 は閉じる、使い終えたフォルダ 2 つ（`wf-3251` と `tracker-answers`）は消す。3 つとも推奨の案で、済ませました。
- 2026-12-29: #3256 を公開 Web に配り（Cloudflare の版 `0fb15ef7`）、こうだいさんの回答「配って確かめて閉じる（推奨）」のとおり、変換と「元に戻す」を公開 Web で確かめて閉じました。使い終えたフォルダ `wf-3256` と `tracker-1229b` も、回答「2 つとも消す（推奨）」のとおり消します。

乖離レビュー（2026-12-28 時点）:

1. スコープ逸脱: なし。#3215 は `shared/src/index.ts` と `web/src/MainScreen.tsx` が要ると分かり、着手の前に Issue の Scope へ足しました。
2. AC 免除: なし。満たしきれていないものが 2 つあり、扱いは最後の報告書でこうだいさんに聞きます。#3211 の「幅 360px で月の見出しが省略されない」は、印を付けずに残しました（22px での省略は前からの動きです）。#3214 の「祝日を変えると、月の表と一覧の行が変わる」は、一覧にもともと祝日の行が出ないので、テストは月の表だけを固定しています。
3. 途中で出た判断とその行き先: 直していない気づきは、最後の報告書に並べて、起票するかをこうだいさんに聞きます。
