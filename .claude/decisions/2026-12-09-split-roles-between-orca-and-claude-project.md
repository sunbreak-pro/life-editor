---
id: 2026-12-09-split-roles-between-orca-and-claude-project
type: decision
status: answered
asked: 2026-12-09
answered: 2026-12-09
chat: main
answer: A
topics: [harness, cloud, claude-project, roles, shared-rules]
refs: ["CLAUDE.md §7.0", "https://claude.ai/artifact/6qD7xBzz9X7179aZKnp3aH", "https://code.claude.com/docs/en/claude-projects.md"]
supersedes: []
superseded-by: []
implemented-by: []
promoted-to: null
---

# Orca と Claude Project の役割をどう分け、どこに書くか

## 背景

- **何が起きているか。** こうだいさんが 2026-12-09 に、開発の作業場所を 2 つに分けると決めました。Orca（手元の PC の開発環境）は、Issue を並列で片づけるメインの作業場で、DB の操作と大きなタスクもここで行います。Claude Project（claude.ai/code/project のベータ版。スレッドごとにクラウドのセッションが動く）は、完成した UI/UX かデザイン段階の UI/UX を評価し、微調整を加える場です。スマホの画面の見た目は、スマホとクラウドで連携しやすい Claude Project が使いやすいためです。
- **なぜ決める必要があるか。** 役割分担は、手元の PC の記憶にしかありませんでした。Claude Project のスレッドは手元の記憶を読めません。commit の題を英語にする決まりや日本語の書き方も届いておらず、PR #2977 の commit の題は日本語で main に入りました。伝える場所を決めないと、Claude Project は役割も決まりも知らないまま PR を出し続けます。
- **推奨と根拠。** リポジトリの CLAUDE.md と Project の指示文の両方に書く案を推奨しました。スレッドは CLAUDE.md を読むので、役割はそこで届きます。グローバルの決まり（言語・口調・書き方）はリポジトリに無いので、Project の指示文で届けます。

## 選択肢と裁定

- A: CLAUDE.md と Project の指示文の両方に書く（**採用** — ユーザー回答 2026-12-09）。CLAUDE.md §7.0 に役割分担を足します。Project の指示文には、リポジトリに無いグローバルの決まりの要点を書きます。指示文を貼るのは、こうだいさんの作業です。
- B: CLAUDE.md だけに書く（却下）。日本語の書き方などのグローバルの決まりが届かないままになるためです。
- C: 手元の記憶だけにする（却下）。Orca 側だけが役割分担を知っている状態が続くためです。

## 役割分担

- **Orca** は、並列の Issue 処理・DB の操作・大きなタスク・merge・配布を受け持ちます。
- **Claude Project** は、UI/UX の評価と微調整を受け持ち、PR を開くところで止まります。merge・起票・DB の変更・tracker の更新はしません。merge と起票を main のチャットに集める決まりと、tracker を実装のブランチに載せない決まりは、前からあります。Claude Project にも同じ決まりを当てました。
- Claude Project から来た PR は、ブランチ名 `claude/project-thread-<英数字>` と、本文の先頭の「project thread」のリンクで見分けます。merge・配布・実機の確認の残りは、Orca の main のチャットが拾います。

## 波及

- CLAUDE.md §7.0 に、役割分担の行を足しました。
- 同じ §7.0 の「クラウドのセッションでは `permissions.deny` だけが残る」を直しました。公式ドキュメントによると、Claude Project のスレッドはリポジトリの `.claude/settings.json` の hook も permissions も読みません。main に branch protection も無いので、Claude Project で main への push や merge を止めるものは、CLAUDE.md の文面だけです。
- 写すスキルの範囲は、[写しを UI の役割の分に絞る決定](./2026-12-09-narrow-skill-copies-to-ui-role.md)で決めました。
