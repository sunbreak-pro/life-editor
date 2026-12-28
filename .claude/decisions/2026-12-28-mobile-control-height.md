---
id: 2026-12-28-mobile-control-height
type: decision
status: answered
asked: 2026-12-28
answered: 2026-12-28
chat: main
answer: A
topics: [mobile, layout, a11y]
refs: ["#3215", "docs/vision/plans/2026-12-28-mobile-control-height.md", "https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu"]
supersedes: ["2026-11-22-icon-buttons-40px"]
superseded-by: []
implemented-by: []
promoted-to: null
---

# スマホの 1 行の部品を 33px に縮めるとき、指で押せる範囲も 33px にするか

## 背景

- **何が起きているか。** 2026-12-22 に、こうだいさんから、スマホのボタン・タブ・入力欄を全体的に小さくする依頼がありました（#3215）。試作は、見た目も押せる範囲も、ヘッダーのタブと同じ `1.8333rem`（文字の基準 18px で 33px）です。
- **なぜ決める必要があるか。** 2026-11-22 の決定は、アイコンだけのボタンの押せる範囲を 40px にし、文字のある行とボタンは縮めないと定めています。試作どおりに作ると、この決定とぶつかります。押せる範囲を残すかどうかで、部品の作り方も変わります。
- **材料。** 試作のスマホの枠の切り替え `tapSizePlan` です。chat-main の会話の AskUserQuestion で聞きました。

## 選択肢と裁定

- **見た目も押せる範囲も 33px にする（採用 — ユーザー回答 2026-12-28）。** 試作と同じ形で、部品の作りも単純になります。文字のあるボタン・タブ・1 行の入力欄も縮めます。
- 見た目だけ 33px にし、押せる範囲は上下に 40px を残す（却下）。入力欄と選択の欄に透明な余白を直接付けられず、包む要素が増えるためです。

2 行の部品、カレンダーの日付、背景も枠も無い一覧の行、複数行の入力欄、Desktop の高さは変えません。

## 却下案が復活する条件

- iPhone で押し間違いが増えたら、共通の定数の側で押せる範囲だけを広げます。

## 波及

- `rules/frontend.md` と `docs/requirements/mobile-scope.md` にある下限の決まりを、#3215 の PR で書き換えます。
- 実装が入るまでは、2026-11-22 の決まり（アイコンだけのボタンは 40px）のコードが動いています。
