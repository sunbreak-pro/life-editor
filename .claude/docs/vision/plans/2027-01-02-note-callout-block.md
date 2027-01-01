---
Status: IN PROGRESS
Created: 2027-01-02
Branch: claude/note-callout-3148
Owner-chat: main
---

# Plan: ノートに、背景の色と絵文字を選べるコールアウトを作れるようにする（#3148）

## Context

- **動機**: 本文のスキーマには囲みのノード `callout` がありますが、作る入口と、絵文字と色を選ぶ操作がありません。MCP が書いた囲みを開けるだけの状態です。
- **仕組みの想定**: 新しいノードは作らず、`callout` に素の DOM の node view を足します。絵文字のボタンを `contentDOM` の外に描き、押すと位置と押した要素を React の部品に渡して、選ぶ箱を開きます。本文を変える処理は、囲みの位置だけを受け取る関数に分け、座標を知らない形にします（`tableEdits.ts` と同じ分け方）。
- **制約**: 保存する JSON の形と値の名前は変えません。MCP と古い画面が同じ本文を読むためです。今ある囲みを開いただけでは、JSON を変えません。`RichTextEditor` はデイリー・夕刊・Todo の詳細・テンプレートでも使います。
- **Non-goals**: ソースコードのブロック、デイリーの本文への書式のバー、自由な色、画像のアイコン、線のアイコン（`iconName`）を描くこと。

## 検討した代替案

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| 今ある `callout` に node view と操作を足す | ✓ | — | — |
| 新しいノードを作る | ✗ | MCP が書いた囲みと、見た目も操作も二重になる | — |
| 色の付いた囲みに触れると出る横長のバーで選ぶ | ✗ | こうだいさんが、絵文字を押して開く小さな箱を選んだ | 箱が使いにくいと言われたとき |
| 6 色を `*-subtle` のトークンのままにする | ✗ | ダークで緑（`#1c2f44`）と青（`#1e2e4b`）が見分けられない | — |

## UI / UX の確認

- **デザインシステム**: Life Editor（https://claude.ai/artifact/KPdEWuLhoeL9MdzRRa43Aa）
- **採った案の場所**: 試作「Life Editor 現行版の試作」（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu）の「調整パネル: ノートのスラッシュコマンド」と、「選ぶ欄の見本」の「ノートのコールアウト」
- **こうだいさんの確認**: 2027-01-02。名前は「コールアウト」、絵文字と 6 色は小さな箱、見た目と余白は調整パネルの案のまま（#3148 のコメント）

## 決めごと

1. **見た目**（全部の幅）: 角の丸み 0.5rem の箱で、左の帯はありません。内側の余白は上下 0.75rem・左右 1rem、外の上下は 0.5em、絵文字は 1.125rem、絵文字と文字の間は 0.625rem です。背景は `color-mix(in srgb, <元の色> 12%, var(--color-bg-primary))` です。元の色は、灰（default）= `--color-text-primary`、青 = `--color-info`、緑 = `--color-success`、黄 = `--color-warning`、赤 = `--color-danger`、紫 = テーマの紫（`#8b5cf6` を持つ今あるトークン）です。知らない色の値は灰で描きます。最初と最後のブロックの外側の余白は 0 です。
2. **絵文字**: 左上に描きます。書ける面ではボタンで、`emoji` が空なら薄い「＋」を出します。読み取り専用の面ではボタンにせず、空なら何も出しません。`showIcon: false` の古い囲みは「絵文字なし」として扱い、絵文字を選ぶと `true` にします。
3. **作る入口（「/」）**: 「見出し 4」までの見出しとリストのあと、「表」の前に「コールアウト」を足します。検索の語は `callout`・`囲み`・`かこみ`・`ソースブロック`・`source` です。空の段落で選ぶと、その段落を囲みに替えます。文字のある段落では、次に新しい囲みを足します。リストや表の中では、そのリストや表のすぐ次に足します。新しい囲みは灰・💡 で、カーソルは囲みの中の空の段落に入ります。
4. **作る入口（書式のバー）**: 「コールアウトで囲む」のボタンを足します。選んだ文字のあるブロック（本文・囲み・折りたたみの直下の単位。リストや表はまるごと）を 1 つの囲みに入れます。囲みの中で押すと、入れ子になります。押された状態は持ちません。包めない選び方では無効にします。
5. **選ぶ箱**: 絵文字のボタンを押すと開きます。上から、絵文字 14 個（💡✅📌⚠️❗📝🔥⭐🎯💬📎🗓️❄️🏠）、「もっと表示する」（#3168 の `GlyphPicker` を `kinds="emoji"` で開く）、「絵文字なし」、背景の 6 色（#3168 の `ColorRow`）、「囲みだけを外す」「中身ごと消す」です。幅 16.25rem。選んでも箱は閉じず、続けて色も選べます。Escape か外を押すと閉じて、本文にフォーカスを戻します。幅 768px 未満は下からのシートです。
6. **箱を開いたあいだに本文が変わったら**: 開いた囲みの位置を変更のたびに追いかけ、囲みが消えるか置き換わったら箱を閉じます。ほかの囲みに書かないためです（#3165 の表の名前と同じ考え方）。
7. **Enter**: 囲みの最後の空の段落で押すと、囲みの外の次の行に出ます。中身が空の段落 1 つだけのときと、途中の空の段落では、囲みを割らずに、囲みの中で改行します。日本語の変換中の Enter は使いません（`isImeComposing`）。
8. **元に戻す**: どの操作も「元に戻す」1 回で戻ります。
9. **MCP**: `keyAttrs` が囲みの `color` と `emoji` を見ます。`emoji` のある囲みと、5 色（blue / green / yellow / purple / red）以外の囲みがある本文では、`roundTripsThroughMarkdown` が false になり、`contentTextLossy` が付きます。MCP が書いたままの囲みでは true のままです。

## Scope (Touchable Paths)

```
web/src/notes/calloutNode.ts
web/src/notes/calloutEdits.ts
web/src/notes/CalloutPicker.tsx
web/src/notes/slashCommand.ts
web/src/notes/FormatToolbar.tsx
web/src/notes/NotesView.tsx
web/src/notes/NoteDetailSurface.tsx
web/src/notes/RichTextEditor.tsx
web/src/index.css
shared/src/styles/tokens.css
shared/src/i18n/locales/en.json
shared/src/i18n/locales/ja.json
web/tests/callout*.test.ts*
web/tests/formatToolbar*.test.tsx
web/tests/slash*.test.ts*
web/tests/tableCommands.test.ts
mcp-server/src/utils/tiptapToMarkdown.ts
mcp-server/tests/tiptapToMarkdown.test.ts
.claude/docs/requirements/tier-1-core.md
.claude/docs/vision/plans/2027-01-02-note-callout-block.md
```

## Steps

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | 本文を変える処理（作る・包む・外す・消す・属性を変える・Enter）とテスト | 🤖 自律 | 処理のテストが緑 |
| 2 | node view と見た目 | 🤖 自律 | `calloutNode` のテストが緑 |
| 3 | 「/」・書式のバー・選ぶ箱・文言 | 🤖 自律 | 入口と箱のテストが緑 |
| 4 | MCP の「戻せない」の判定 | 🤖 自律 | mcp-server のテストが緑 |
| 5 | 全体確認と、別の役の確認 | 🤖 自律 | `node scripts/local-ci.mjs` が終了コード 0、直さないと通せない指摘が 0 件 |
| 6 | 実ブラウザの確認（chat-main） | 🤖 自律 | 下の「実ブラウザ」の条件 |
| 7 | 公開 Web と MCP の Worker への配布（同じときに出す。Worker が古いままだと、スマホの Claude が警告なしに絵文字と灰色を消す） | 🛑 人手 | こうだいさんの承認 |
| 8 | 配布のあとの目視 | 👀 目視 | こうだいさんが実際のノートで確かめる |

## Acceptance Criteria

- [x] 「/」の項目と書式のバーのボタンのどちらからも、`callout` が本文に入る（テストで固定）
- [x] 絵文字と色を変えて保存し、開き直しても残る（テストで固定）
- [x] 囲みの中に、見出しと別の色の囲みを入れて保存し、開き直しても残る（テストで固定）
- [x] 最後の空の段落の Enter で外に出られ、途中の空の段落では囲みが割れない。変換中の Enter は使わない（テストで固定）
- [x] 「囲みだけを外す」で中身が残り、「中身ごと消す」で消える。どちらも 1 回で元に戻る（テストで固定）
- [x] `emoji` の無い今ある囲みを開いただけでは、保存される JSON が変わらない（テストで固定）
- [x] 箱を開いているあいだに囲みが消えたら、ほかの囲みに書かずに閉じる（テストで固定）
- [x] 読み取り専用の面では、絵文字のボタンと「＋」が出ない（テストで固定）
- [x] 絵文字を持つ囲みと `default` の色の囲みで `roundTripsThroughMarkdown` が false、MCP が書いたままの囲みで true（テストで固定）
- [x] 文言が en と ja の両方にある
- [x] `node scripts/local-ci.mjs` の全ステップが終了コード 0
- [x] 実ブラウザ: Desktop と幅 390px、ライトとダークで、見本と同じ入れ子を作れて 6 色を見分けられ、箱が画面に収まる

## Risks

- node view に変えると、今まで `contentDOM` がそのまま `.note-callout` だった前提の CSS とテストが変わります。`> :first-child` の規則は、中身の入れ物に付け替えます。
- 表や折りたたみの中の囲みは、MCP が書いた本文にあります。開いて保存しても形が変わらないことをテストで見ます。

## Worklog

- 2027-01-02: main に入れました（PR #3276、`d048a17b4`）。全体確認は、merge の前に `072c1d07` で通りました。別の役の確認で、直さないと通せない指摘は 0 件です。残りは、手順 7 の配布と手順 8 の目視です。
- 2027-01-02: 選ぶ箱を足しました。Desktop の箱の枠は、タグの編集で使う共用の板（`ItemActionPopover`）ではなく、表の取っ手のメニューと同じく本文の横に描きます。雛形の編集と Todo の詳細はダイアログなので、共用の板だと下に隠れ、外を押しても閉じないためです。絵文字と「＋」の欄の幅もそろえました。
- 2027-01-02: 選ぶ箱（決めごとの「選ぶ箱」と「箱を開いたあいだに本文が変わったら」）を除いて実装しました。箱は #3168 の部品が main に入ってから足します。両方のテーマで `#8b5cf6` を持つトークンは無かったので、紫は `--color-lumen-callout-purple` を `tokens.css` の `@theme` に足しました。
- 2027-01-02: Issue・こうだいさんの回答・試作・今のコードを読んで、この計画書を書きました。選ぶ箱は #3168 の `GlyphPicker` と `ColorRow` を使うので、#3168 と、同じファイルを触る #3155 が main に入ってから着手します。
