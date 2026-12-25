---
id: 2026-12-25-offline-removal-scope-and-offline-entry
type: decision
status: answered
asked: 2026-12-25
answered: 2026-12-25
chat: main
answer: A
topics: [feature-removal, offline, notes, daily, scope]
refs: ["#2762", "#2716", "#2929", "decisions/2026-11-16-remove-offline-read-write.md", "decisions/2026-12-25-defer-features-remove-offline-and-stop-report-prs.md"]
supersedes: []
superseded-by: []
implemented-by: []
promoted-to: null
---

# 圏外の読み書きを消すときに、触る範囲を広げ、圏外で開く入口と先回りの断りも消す

## 背景

- **何が起きているか。** #2762（圏外で読み書きする機能を消す）の計画書を 2026-12-25 に書きました。計画書は `.claude/docs/vision/plans/2026-12-25-remove-offline-read-write.md` で、いまはブランチ `claude/remove-offline-rw-2762` にあります。洗い出しで、Issue の Scope に無いファイルにも、送信待ちの箱（通信に失敗した書き込みを端末にためる仕組み）と圏外の判定を読む場所が見つかりました。圏外でアプリを開く入口と、圏外のあいだノートの操作を先回りで断る仕組みも、消す層の部品を使っています。
- **なぜ決める必要があるか。** 範囲を広げないと型が通らず、実装を始められません。入口と先回りの断りは、消すか残すかで消す範囲が変わります。期日は 2026-12-30 です。
- **材料。** Issue #2762 の 2026-12-25 のコメントに 3 点を書き、同じ日にチャットの選択式の質問で聞きました。こうだいさんは 3 点とも推奨の選択肢を選びました。

## 選択肢と裁定

- **触る範囲を、Issue の Scope に無いファイルまで広げる（採用 — ユーザー回答 2026-12-25）。** `web/src/daily/**`、`web/src/connect/useConnectItemWrites.ts`、`shared/src/types` の 2 ファイル、`shared/src/components/materials/NoteDetailPanel.tsx`、翻訳の表 2 ファイルなど、計画書の Scope に書いた範囲を 1 本の PR で直します。Issue の Scope のままにして、型を通すための空の部品を置く案は採りません。消したい語がコードに残るためです。
- **圏外で開く入口も消す（採用）。** 圏外でアプリを開くと、前回のデータの画面は出ず、サインインの画面か読み込み中になります。入口だけを残す案は採りません。入口が箱の持ち主を引く部品を使っていて、残すと箱の層が残るためです。回線のあるときの再読み込みを速くする保存（一覧の保存）は、変えません。
- **圏外のあいだの先回りの断りも消す（採用）。** ノートの題の変更・ピン・削除を、圏外のあいだ押す前に断る仕組みを消します。圏外で押すと、ほかの操作と同じ通信の失敗の知らせが出ます。題の欄が回線の出入りで読み取り専用になる動きも、一緒に無くなります。断りを残す案は採りません。残すと、書けない理由を画面へ持ち回る受け渡し（`offlineReason`）と、専用の例外（`NoteWriteBlockedError`）が残るためです。圏外かどうかの判定そのもの（`connectivity.ts` の `isOffline` と、上の帯の出し分け）は、回線が戻ったときの再読み込みなどに使うので残します。

## 却下案が復活する条件

- 圏外の起動がサインインの画面になることを、こうだいさんが困ると判断したら、前回のデータで開く入口を、箱を使わない形で作り直す案を見直します。

## 波及

- 計画書は、Issue の「着手の前に各端末の送信待ちを確かめる」を、merge の前の確認に移しています。PR は `merge:hold` を付けて開き、Mac のブラウザ・iPhone のブラウザ・Desktop の「送信待ち 0 確認」の 3 行が Issue #2762 に揃うまで merge しません。この扱いは、こうだいさんに聞いた 3 点には入っておらず、Claude Code が置いた仮定です。
- 端末の箱のデータベース（`life-editor-outbox:<userId>`）は消さずに残します。残っていた書き込みを取り出す道を残すためで、これも計画書の仮定です。
