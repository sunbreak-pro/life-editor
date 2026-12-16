---
id: 2026-12-16-hold-in-app-chat-and-try-duet
type: decision
status: answered
asked: 2026-12-16
answered: 2026-12-16
chat: main
answer: A
topics: [ai, claude-api, chat, claude-duet, remote-mcp]
refs: ["#2955", "#2983", "#2984", "docs/reports/2026-12-16-in-app-chat-vs-claude-duet.html", "https://claude.ai/artifact/AfUEn6GmLatwoDsiwmYbjL", "docs/vision/plans/2026-12-02-in-app-claude-foundation.md", "decisions/2026-12-09-chat-section-replaces-comment-button.md"]
supersedes: []
superseded-by: []
implemented-by: []
promoted-to: null
---

# アプリ内チャットの残り 2 本を、Claude Duet がある今も作るか

## 背景

キューを経ず、こうだいさんが 2026-12-16 にチャットで「Claude Duet がほぼすべてをカバーしてくれると感じる。life-editor のチャットの必要性や優位性はあるか」と聞いた。比較の報告書「チャットと Duet の比較」（https://claude.ai/artifact/AfUEn6GmLatwoDsiwmYbjL）を出し、ページの判断カードで答えをもらった。

- Claude Duet は、Anthropic が 2026-12-10 に一般提供した、自分から動く Claude のアプリである。数時間ごとの見回り、毎朝のまとめ、Claude 本体と共有する記憶を持つ（公式ヘルプ https://support.claude.com/en/articles/17631495-get-started-with-claude-duet ）。
- 予定を読んで相談する役目は、スマホの Claude アプリと life-editor のコネクタで、2026-09-26 からできている（`archive/2026-09-09-remote-mcp-mobile.md`）。
- チャットの土台（#2955、PR #2996）は 2026-12-09 に main に入ったが、Worker は配布していない。画面（#2983）と書き込みの確認（#2984）は未着手だった。
- 自作が上だったのは、変える前と後を見てから予定に入れるカードと、プランの週の上限を減らさない費用の枠の 2 つだった。
- Duet が、URL で足した自作のコネクタを使えるかは、公式の資料に書かれておらず、未確認である。

## 選択肢と裁定

- A: 止めて Duet を試す（**採用** — ユーザー回答 2026-12-16）。#2983 と #2984 を保留にし、Duet で life-editor の今日の予定が読めるかを試す。読めたら 2 週間使い、足りなければ再開する。土台のコードは残す。
- B: 計画どおり作る（却下 — A を選んだため。報告書では、Duet と役目が重なる画面を自分で保守し続けることになると書いた）。
- C: いま取りやめる（却下 — A を選んだため。土台のコードは残す）。

## 却下案が復活する条件

次のどれかに当たったら、#2983 から再開する（B）。

- Duet から life-editor が読めない。
- Duet の、確認なしの書き込みが困る。
- 週の上限の減りが、Claude Code の作業に響く。

Duet を 2 週間使って足りていたら、#2983 と #2984 を閉じて土台のコードも消すか（C）を、こうだいさんに聞く。

## 波及

- #2983 と #2984 に `status:frozen` を付けた。`issue-workflow` はこのラベルの Issue を選ばない。
- 計画書 `docs/vision/plans/2026-12-02-in-app-claude-foundation.md` を DEFERRED にした。土台（#2955）に残る実測（Step 9）も、2 本の保留に合わせて行わない。これは Claude Code の判断で、こうだいさんの回答には含まれない。
- Worker の配布（Step 8）は止めない。2026-12-13 の MCP の直しをスマホ側に届けるために要る。配ると `/app/chat` も本番に出るが、通すのは本人のログインのトークンだけで、呼ぶ画面はまだ無い。
- 完成の計画書 `docs/vision/plans/2026-11-16-completion-scope-and-schedule.md` の「アプリの中から Claude を呼ぶ機能」の段に、保留を書いた。
- 画面の形の決定（`2026-12-09-chat-section-replaces-comment-button`）と、付与クレジットの決定（`2026-12-02-use-granted-api-credits-in-app`）は、そのまま有効である。再開するときは、その形で作る。
