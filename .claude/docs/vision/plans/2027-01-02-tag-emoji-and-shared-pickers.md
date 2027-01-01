---
Status: IN PROGRESS
Created: 2027-01-02
Branch: claude/tag-emoji-picker-3168
Owner-chat: main
---

# Plan: タグに絵文字を付けられるようにし、絵文字・アイコンと色の選ぶ欄を共通の部品にする（#3168）

## Context

- **動機**: タグには線のアイコンしか付けられません。こうだいさんは絵文字も付けたく、選ぶ欄はどの画面でも同じ形にしたいと考えています。
- **仕組みの想定**: `wiki_tags.icon` は制約の無い text の列なので（0022 と、ほかのマイグレーションを確かめました）、絵文字の文字列をそのまま入れます。DB の変更はありません。描く口は `TagHeadingIcon` の 1 つだけなので、ここに「ASCII 以外なら文字として描く」分岐を足せば、タグを描く全部の画面に効きます。古い版を開いたままの端末は、知らない名前として既定のアイコンを描くだけで、壊れません。
- **制約**: 保存のしかた（下書きをためて「保存」で書く #715 の形）と、検索の欄のキーボードの動き（#1701）は変えません。`lucide-react` の一覧のオブジェクトは読み込みません（`tagIconExplicitImports.test.ts`）。
- **Non-goals**: 予定・素材・つながりの「タグを追加」の欄の差し替え（別の Issue）、予定の「タグの色を変える」の欄、MCP の出力、絵文字の全部の一覧、肌の色の選択。

## 検討した代替案

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| `icon` の列に絵文字をそのまま入れ、ASCII 以外を絵文字と見分ける | ✓ | — | — |
| `emoji` の列を新しく足す | ✗ | DB の変更と同期の対応が要り、アイコンと絵文字の両方が入った行の決まりも要る | 1 つのタグにアイコンと絵文字の両方を持たせたくなったとき |
| 絵文字のライブラリを足して全部の絵文字を出す | ✗ | こうだいさんが厳選 150 個を選んだ。最初に読み込む量も増える | 150 個に無い絵文字を使いたいと言われたとき |
| タグを付け外しする欄（試作の `TagPicker`）もこの PR で作る | ✗ | 使う画面の差し替えを別の Issue に分けたので、今作ると使われない部品になる | 別の Issue の着手のとき |

## UI / UX の確認

- **デザインシステム**: Life Editor（https://claude.ai/artifact/KPdEWuLhoeL9MdzRRa43Aa）
- **採った案の場所**: 試作「Life Editor 現行版の試作」（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu）の Tweak `pickerPlan`「絵文字も選べる共通の欄」と、部品 `GlyphPicker`・`ColorRow`
- **見せた範囲**: Desktop のダイアログ、スマホ幅のシート、検索、該当なし、タグの編集の中での並び
- **こうだいさんの確認**: 2027-01-02。絵文字を付けたタグの色は札の背景だけ、絵文字は厳選 150 個、「タグを追加」の欄は別の Issue（#3168 のコメント）

## 決めごと

1. **絵文字の見分け方**: 値に ASCII 以外の文字があれば絵文字です（`isEmojiGlyph`）。名前の無い ASCII の値は、今までどおり既定のアイコンで描きます。
2. **描き方**: `TagHeadingIcon` が、絵文字を `aria-hidden` の文字として描きます。線のアイコンと同じ大きさの箱に収め、行の高さと並びを変えません。フォントは `"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif` です。色（`color`）は絵文字には効かせません。
3. **色の見せ方**: 絵文字と色の両方を持つタグは、丸い札の背景にタグの色を薄く敷きます。敷き方は `TagDropTargets` と同じ `color-mix(in srgb, <色> 14%, <札の背景>)` です。対象の札は、`TagPill`・ノートの一覧の行の小さな札（`NoteListRows`）・つながりの右クリックの札（`ConnectItemMenu`）です。見出し・一覧の行のような札でない場所には、色を出しません。線のアイコンのタグの見た目は変えません（#2391）。`TagPill` の `swatch` と `choice` の形は、今も絵も描かないので変えません。
4. **絵文字とアイコンを選ぶ欄**（`GlyphPicker`）:
   - Desktop は中央のダイアログ（`Modal`）、幅 768px 未満は下からのシート（`BottomSheet`）です。
   - タブ「絵文字 / アイコン」。開いたときのタブは、今の値がアイコンならアイコン、それ以外は絵文字です。検索の語があるあいだは、両方のタブに件数を出します。
   - 絵文字は分類の見出しつき（よく使う・顔と気持ち・人と暮らし・動物と自然・食べ物・活動と趣味・旅行と場所・仕事と道具・記号）。検索の語があるときは、分けずに 1 つの格子にします。
   - 「最近使ったもの」は、この端末だけに覚えます（localStorage、12 個まで。出すのは Desktop 10 個、スマホ 8 個）。検索の語があるときは出しません。
   - 検索は、かなと漢字の語（今のアイコンの表と同じ、部分一致）と、絵文字の英語の短い名前で引けます。日本語の変換中の Enter と矢印は使いません。上下の矢印・Enter・`aria-activedescendant` の動き（#1701）は、両方のタブで今と同じです。
   - 一番下に「既定のアイコンに戻す」を置きます。
   - `kinds`（`both` / `emoji` / `icon`）で出す種類を絞れます。`emoji` ならタブを出しません。#3148 の囲みが `emoji` で使います。
   - `aria-label` は、アイコンは今と同じ英語の名前、絵文字は絵文字そのものにします。読み上げが端末の言語で読むためです。
5. **編集の欄の帯**（今の `TagIconPicker`）: 帯と「もっと表示する」の形は残します。帯には、今の値のあとに、最近使ったもの、足りなければ決まった並びを出します。欄の名前は「絵文字とアイコン」です。
6. **色を選ぶ行**（`ColorRow`）: 「色なし」（斜線の丸）・8 色・「ほかの色」（点線の丸に「＋」）を 1 行に並べます。1 つの幅が 1.5rem を下回る狭い欄（小さなウィンドウの「つながり」など）でだけ、折り返します。12 色のうち `#0f766e`・`#0ea5e9`・`#f59e0b`・`#6366f1` は出しません（試作と同じ。似た色を減らし、1 行に収めるため）。その色を持つタグは、「ほかの色」の丸が選ばれた形で見えます。色の一覧・「色なし」の有無・「ほかの色」の有無は props で替えられます。「ほかの色」は、編集の下書きにだけ書くので、動かすたびに保存はしません。
7. **差し替える所**: つながりのタグの編集（`TagHubEditBlock`）と、素材のタグの編集（`TagQuickEditPopover`）の 2 つです。`TagQuickEditPopover` の「今使われている色だけを出す」形（#2395）は、`ColorRow` に替わります。設定の予定の色（`SettingsSchedule` の `ColorPicker`）は変えません。
8. 部品は文言を props で受け取り、`lumen-*` のトークンだけを使います。

## Scope (Touchable Paths)

```
shared/src/components/GlyphPicker.tsx
shared/src/components/ColorRow.tsx
shared/src/components/tagEmoji.ts
shared/src/components/tagIcon.ts
shared/src/components/tagIconAliases.ts
shared/src/components/TagHeadingIcon.tsx
shared/src/components/TagPill.tsx
shared/src/components/colorPresets.ts
shared/src/components/index.ts
shared/src/components/TagHub/**
shared/src/components/itemActions/ItemActionPopover.tsx
shared/src/hooks/useRecentGlyphs.ts
shared/src/types/wikiTagUnified.ts
web/src/notes/NoteListRows.tsx
web/src/connect/ConnectItemMenu.tsx
web/src/connect/**（文言の受け渡しだけ）
web/src/notes/**（タグの編集の文言の受け渡しだけ）
shared/src/i18n/locales/en.json
shared/src/i18n/locales/ja.json
shared/tests/**
web/tests/**
.claude/docs/requirements/tier-2-supporting.md
.claude/docs/vision/plans/2027-01-02-tag-emoji-and-shared-pickers.md
```

## Steps

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | 絵文字の表・見分け方・`TagHeadingIcon`・札の背景の色 | 🤖 自律 | 描き方のテストが緑 |
| 2 | `GlyphPicker`・`ColorRow` と、最近使ったもの | 🤖 自律 | 部品のテストが緑 |
| 3 | 2 つの編集の欄の差し替えと文言 | 🤖 自律 | 編集の欄のテストが緑 |
| 4 | 全体確認と、別の役の確認 | 🤖 自律 | `node scripts/local-ci.mjs` が終了コード 0、直さないと通せない指摘が 0 件 |
| 5 | 実ブラウザの確認（chat-main） | 🤖 自律 | 下の「実ブラウザ」の条件 |
| 6 | 公開 Web への配布 | 🛑 人手 | こうだいさんの承認 |
| 7 | 配布のあとの目視 | 👀 目視 | こうだいさんが実際のタグに絵文字を付けて確かめる |

## Acceptance Criteria

- [x] つながりと素材のタグの編集で絵文字を選んで保存すると、`setTagIcon` に絵文字が渡る（テストで固定）
- [x] 絵文字の値を持つタグが、`TagHeadingIcon` を使う面で絵文字として描かれ、線のアイコンの名前は今までどおり描かれる（テストで固定）
- [x] 絵文字と色を持つ札の背景に色が付き、線のアイコンの札は今と同じ（テストで固定）
- [x] 絵文字とアイコンのタブを切り替えられ、かな・漢字・英語の語で絞れ、該当なしの文が出る（テストで固定）
- [x] 日本語の変換中の Enter では選ばれない（テストで固定）
- [x] 選んだものが「最近使ったもの」の先頭に来て、localStorage が使えなくても落ちない（テストで固定）
- [x] `ColorRow` で色なし・8 色・ほかの色を選べ、一覧に無い色のタグは「ほかの色」が選ばれた形になる（テストで固定）
- [x] 幅 768px 未満ではシート、それ以上ではダイアログで開く（テストで固定）。素材のタグの編集の中から開いても、選ぶ操作で編集の欄が閉じない（テストで固定）
- [x] 絵文字の表に重複が無く、すべて `isEmojiGlyph` が true（テストで固定）
- [x] 文言が en と ja の両方にある
- [x] `node scripts/local-ci.mjs` の全ステップが終了コード 0
- [x] 実ブラウザ: Desktop と幅 390px、ライトとダークで、欄が画面に収まり、札の背景の色と絵文字が読める

## Risks

- 絵文字の幅は端末のフォントで違います。箱の大きさを決めて中央に置き、行の並びを実ブラウザで見ます。
- 素材のタグの編集は、外を押すと閉じる小さな箱の中にあります。シートとダイアログは `<body>` に描かれるので、`ItemActionPopover` の `hostsDialogs` がシートも「中」と数えるかを確かめます。
- 絵文字の表は最初に読み込む JS に入ります。増えた量を測って、この計画書の Worklog に書きます。

## Worklog

- 2027-01-02: main に入れました（PR #3275、`3d259ec70`）。全体確認は、merge の前に `9b071a61` で通りました。別の役が見つけた、直さないと通せない指摘 2 件（矢印で動かした選択位置が枠の外で見えない、英語の検索の例が 0 件）は、直して 0 件になりました。「タグを付け外しする欄」は #3273 に分けました。残りは、手順 6 の配布と手順 7 の目視です。
- 2027-01-02: Issue・こうだいさんの回答・試作の部品・今のコードを読んで、この計画書を書きました。「タグを付け外しする欄」の部品は、使う画面の差し替えと一緒に別の Issue に移しました。
- 2027-01-02: 実装しました。Web の build で最初に読み込む JS は、1,457.28 kB（gzip 410.10 kB）から 1,471.83 kB（gzip 415.99 kB）になりました。増えた量は 14.55 kB（gzip 5.89 kB）で、絵文字の表のほかに、選ぶ欄と色の行のコードと文言も入っています。
- 2027-01-02: `ItemActionPopover` の `hostsDialogs` は、シートも「中」と数えます。`Modal` と `BottomSheet` が同じ重なりの管理（`useDialogA11y`）を使うためで、`ItemActionPopover.tsx` はコメントだけを直しました。
