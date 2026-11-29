---
id: 2026-11-29-mobile-repeats-editable
type: decision
status: answered
asked: 2026-11-29
answered: 2026-11-29
chat: main
answer: A
topics: [mobile, schedule, mobile-scope]
refs: ["#2903", "#2083", ".claude/docs/requirements/mobile-scope.md"]
supersedes: []
superseded-by: []
implemented-by: []
promoted-to: null
---

# スマホの繰り返し一覧の目標を「閲覧のみ」のままにするか、今の実装（編集・削除も可）に合わせるか

## 背景

キューを経ず、chat-main の会話の AskUserQuestion でこうだいさんに聞いた（2026-11-29）。#2903 で `mobile-scope.md` を今のコードで測り直したときに、食い違いが見つかった。

- `mobile-scope.md` の繰り返し一覧の行は、目標の欄が「モバイルは閲覧のみ」だった（2026-07-25 にこうだいさんが確定した欄）。
- #2083 は「Mobile で繰り返しタブの行をタップしても編集に進めない」を不具合として直した。そのあとの narrow は、行をタップするとその繰り返しの編集画面が開く（`web/src/schedule/useScheduleRepeats.ts:337` の `handleRepeatRowPress`）。
- 開いた編集画面には保存と削除があるので、narrow でも繰り返しを直せて消せる。一覧そのものには削除のボタンが無い。

## 選択肢と裁定

- A: 目標の欄を実装に合わせ、「編集・削除も可」に書き換える（**採用** — ユーザー回答 2026-11-29。#2083 が編集に進めないことを不具合として直しているので、今の動きを望んだ形と読んだ、という推奨をそのまま採った）
- B: 実装を閲覧のみに戻す（却下 — #2083 で直した動きを取り消すことになる）
- C: 今は決めず、食い違いを文書に明記したままにする（却下）

## 波及

- `mobile-scope.md` の繰り返し一覧の行の目標の欄を「編集・削除も可」に改め、行の ⚠️ の記述を決定の記述に置き換える（#2903 の PR に同梱）。
- コードは変えない。
