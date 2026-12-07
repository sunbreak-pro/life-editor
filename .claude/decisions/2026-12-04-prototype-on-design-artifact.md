---
id: 2026-12-04-prototype-on-design-artifact
type: decision
status: answered
asked: 2026-12-04
answered: 2026-12-04
chat: main
answer: mixed
topics: [design, prototype, artifact, claude-design]
refs: ["#2963", "#2372", "rules/design-first-planning.md", "docs/design/README.md"]
supersedes: ["rules/design-first-planning.md § 使うもの（案を書き込む場所）"]
superseded-by: []
implemented-by: []
promoted-to: null
---

# 動く試作を新しい Design の Artifact に作り直し、案を書き込む場所をそこへ切り替えるか

## 背景

キューを経ず、こうだいさんが 2026-12-04 にチャットで決めた。

- 動く試作は、Claude Design のプロジェクト「Life Editor試作完成」にあった。2026-11-25 に Artifact（https://claude.ai/artifact/EB8yXcEMXDvtE6E2iT6GC7）へ移した写しができていたが、中身は 2026-10-10 の画面にその後の依頼を足したもので、消した機能（集中・分析・アプリ・ツアー・ヘルプ・コマンドパレット）が残っていた。
- こうだいさんの依頼は「今のアプリに無い機能が残っているので最新版に変えたい。その際、全く新しい Artifact で作ってほしい」だった。理由は、移した写しの型は操作感がほかの Artifact と違い、下部の道具の並びが無いことだった。
- Claude Code が、Design 型の Artifact「Life Editor 現行版の試作」（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu）を作った。元にしたのは、2026-11-28 の仕様（`docs/design/prototype/00`〜`03`）、2026-11-25 の実画面の撮影、その後の commit、main `da20710e0` のコードである。外枠と、画面ごとの部品 5 つ、サインイン画面に分けた。
- 作ったあと、決まり（`rules/design-first-planning.md`）が古い Claude Design の URL を指したままなので、切り替えるかと、古い Artifact をどうするかを聞いた。単独の Claude Design は 2026-12-14 に閉じる。

## 選択肢と裁定

- **案を書き込む場所を切り替えるか**: 新しい Artifact に切り替える（**採用** — こうだいさんの回答 2026-12-04）。試作を触ってから決める（却下）。
  - 手順は、Chrome で試作のチャットに頼む形から、Artifact ツールでファイルを読み書きする形に変える。
- **古い Artifact をどうするか**: 残す（**採用** — こうだいさんの回答 2026-12-04）。削除する（却下）。
  - 理想 UI,UX のページが、試作と本番の差を直す Issue（#2561・#2575・#2598・#2615）の比較元であるため。案は書き込まない。

## 却下案が復活する条件

- 古い Artifact の削除は、理想 UI,UX との差を直す 4 つの親 Issue が閉じたあとに決め直す。

## 波及

- `rules/design-first-planning.md` の「使うもの」と「手順」を書き換えた。
- `docs/design/README.md` の「Claude Design の移行」に、Artifact ツールで読めることと、今の試作の置き場を書いた。
- `docs/design/prototype/README.md` に、Claude Design に貼る手順をもう使わないことを追記した。
- `docs/vision/plans/_TEMPLATE.md` の「採った案の場所」の欄を、枠の名前と切り替えの名前に変えた。
