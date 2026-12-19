---
Status: COMPLETED # 手順 1〜9 を #3090・#3109・#3110 で入れた（2026-12-15）。手順 1 の完成の条件の 1 行だけは、移行の計画書に任せた
Created: 2026-12-12
Branch: claude/claude-md-offload-plan # 計画書の PR。移す作業は 1 項目ごとに別のブランチ
Owner-chat: main
Parent: .claude/docs/vision/plans/2026-08-04-context-cost-reduction-harness.md
Previous: .claude/docs/vision/claude-md-layering.md
Next: .claude/docs/vision/plans/2026-12-17-claude-md-slim-second-pass.md
---

# Plan: CLAUDE.md の手順と規約を、読み込まれる場所へ移して 7,600 tok 以下にする

## Context

- **動機**: `.claude/CLAUDE.md` は、セッションの開始と圧縮のたびに読み込まれる分で最も大きい（2026-12-12 に 9,351 tok）。中身の多くは、特定の作業のときだけ要る手順と規約で、移す先がすでにある。サブエージェントにも届くので、Workflow で何体も起こすと、削った分がその体数ぶん効く。棚卸しの報告書は https://claude.ai/artifact/2YWrrWwYEjyixn5e5yy2i8 。
- **待つ決定を外した**: 2026-08-06 の「移行が終わるまで移さない」決定（`decisions/D-20260806-main-3.md`）は、2026-12-12 に外した（[移行の完了を待たずに CLAUDE.md の組み直しを始める決定](../decisions/2026-12-12-start-claude-md-offload-before-migration-end.md)）。
- **仕組みの仮説**: CLAUDE.md は毎回読まれ、path-scoped の rules は対象のファイルを触ったときに、スキルは呼んだときに読まれる。そこで「消したら間違う、かつ毎回要る」行だけを CLAUDE.md に残し、残りは触るファイルか作業の種類で読まれる場所へ移す。振り分けの基準は `docs/vision/claude-md-layering.md` の 2 層の表に従う。
- **制約**:
  - Claude Project のスレッド（クラウドで動く作業場所）には、リポジトリの CLAUDE.md・rules・skills・agents だけが届き、hook と `~/.claude` は届かない。スレッドで止めたいことは、CLAUDE.md か rules に残す。
  - 実体の無い禁止（`claude-md-layering.md` §4 の ⬜ の行）は、文章のまま残す。
  - 反映済みの決定の記録と POLICY.md の本文は書き換えない。
- **Non-goals**: 決まりの中身を変えること。グローバル側（claude-dotfiles）の CLAUDE.md と rules。スキルの本文の書き直し（移した行を足す以外）。

---

## 検討した代替案

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| 1 PR で 1 項目ずつ移し、前後で測る | ✓ | — | — |
| 1 本の PR で CLAUDE.md を書き直す | ✗ | 差分が大きく、消えた行が移った先にあるかを読み手が確かめられない | 移す項目が 3 つ以下に減ったとき |
| 残りの手順を 2 本の PR にまとめる | ✓（2026-12-15 に切り替え） | — | — |
| 移行の完成まで待つ | ✗ | 待つ理由（移送先が動く）が消えている。2026-12-12 にこうだいさんが「待つ決定を外して計画書を書く」を選んだ | 移行の計画が大きく変わり、移送先のファイルがまた動くとき |
| 削る量を目標にして、移す先の無い行も消す | ✗ | 2026-08-04 の親計画で「削減量は目標にしない」と決めている。消すと守らせるものが残らない | — |

---

## Scope (Touchable Paths)

```
.claude/CLAUDE.md
.claude/rules/docs-consistency.md
.claude/rules/mcp-server.md
.claude/docs/vision/db-conventions.md
.claude/docs/vision/claude-md-layering.md
.claude/docs/vision/plans/2026-12-12-claude-md-offload.md
.claude/docs/vision/plans/2026-08-04-context-cost-reduction-harness.md
.claude/docs/vision/plans/2026-05-24-multi-chat-worktree-policy.md
.claude/docs/vision/plans/_TEMPLATE.md
.claude/docs/reports/2026-08-06-context-fixed-cost-baseline.md
.claude/skills/docs-workflow/SKILL.md
.claude/2026-05-04-cross-platform-migration.md
scripts/docs-lint.sh
```

`rules/mcp-server.md` は新しく作る path-scoped の rule（`paths: mcp-server/**`）。スコープ外の変更が要るときは、方針「実装中スコープ凍結」に従い、実装せずに最後の報告のあとで聞く。

---

## Steps

各 Step は 1 本の PR にする。Step の順に積まず、それぞれ origin/main から切る（同じ CLAUDE.md を触るので、前の PR の merge を待ってから次を切る）。減る量は 2026-12-12 の節ごとの計測からの推定。

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | 冒頭の移行の注記を今の状態に合わせる。移行の元になる文書の Status 行と、完成の条件「CLAUDE.md が新スタック前提」の確認を同じ PR で行う（約 -150） | 🤖 自律 | 冒頭に「移行中」の語が残らない。移行の元になる文書の完成の条件のその行が `[x]` |
| 2 | §4 の「残してある表」の 2 項目を `db-conventions.md` §16・§17 に任せ、CLAUDE.md は 1 行の案内にする（約 -250） | 🤖 自律 | 消した文の要点が db-conventions.md にあることを、PR 本文に grep で示す |
| 3 | §5 の「道具の失敗の code」と「ツールを足したら catalog を回す」を、新しい `rules/mcp-server.md`（`paths: mcp-server/**`）へ移す（約 -350） | 🤖 自律 | 移した 2 項目が rules/mcp-server.md にあり、frontmatter に paths がある |
| 4 | §7.0 の作業場所の役割分担と写しの段落を 2 行に縮め、詳しい内容は決定の記録へのリンクで指す（約 -300） | 🤖 自律 | 「Claude Project」と「PR を開くところで止まる」が CLAUDE.md に残る |
| 5 | §7.2 の merge の段落を、POLICY.md の方針「merge と main への取り込み」への 1 行の案内にする（約 -200） | 🤖 自律 | `Refs #N` の決まりと「1 Issue = 1 ブランチ = 1 PR」が CLAUDE.md に残る |
| 6 | §7.3 の hooks 連動の段落を `_TEMPLATE.md` と claude-dotfiles の hook の案内に縮める（約 -300） | 🤖 自律 | DDL の手順（ローカル先行 → ユーザーが db push）と、反映済みの migration を編集しない決まりが残る |
| 7 | §7.4 の手順の部分を `worktree-policy` スキルと `2026-05-24-multi-chat-worktree-policy.md` に任せ、禁止の行だけを残す（約 -300） | 🤖 自律 | 「メインで `git checkout <feature>` 禁止」と「worktree はリポジトリの外に絶対パスで」が残る |
| 8 | §9 の要約を `docs-workflow` スキルへの案内に縮め、§0 の数値の非複製の本文を `rules/docs-consistency.md` §1 に任せる（約 -450） | 🤖 自律 | 起票は chat-main に一元化、の行と、`.mcp.json` のトークンの行が残る |
| 9 | `scripts/docs-lint.sh` の (h) の上限を、移したあとの大きさに約 100 tok の余白を足した値に下げる。`claude-md-layering.md` の表と親計画の Status を今の状態に直す | 🤖 自律 | docs-lint の (h) の上限が 7,700 以下 |
| 10 | 各 PR の merge | 🛑 人手 | merge-round で 1 本ずつ入れる |

---

## Acceptance Criteria (機械検証可能)

- [x] `LC_ALL=C bash scripts/docs-lint.sh` が exit 0（各 PR）
- [x] `node .claude/scripts/records.mjs check` が exit 0（各 PR）
- [x] `node .claude/scripts/context-cost-measure.mjs` の `.claude/CLAUDE.md` が 7,600 tok 以下（Step 9 のあと。2026-12-15 に 7,592 tok）
- [x] 各 PR の本文に、消した文の要点が移した先にあることを示す grep の結果と、前後の tok がある
- [x] 完了・退役・supersede 時: 対応 plan・per-chat memory の Status を更新した
- [-] 手順 1 の Acceptance のうち、移行の元になる文書の完成の条件「CLAUDE.md / vision / requirements が新スタック前提」を `[x]` にすること。`core.md` と `db-conventions.md` の書き換えが残っていて、その行は移行の計画書（`.claude/2026-05-04-cross-platform-migration.md`）の完成の条件が追っているので、この計画では閉じない

---

## Risks / Known Issues 参照

- Claude Project のスレッドは path-scoped の rule を開始時に読まない。`rules/mcp-server.md` に移した決まりは、スレッドが `mcp-server/` を触るまで見えない。スレッドの担当は UI の評価と微調整なので、影響は小さいと見ている（未確認）。
- 文を移した先がスキルの本文のときは、スキルを呼ばない作業から見えなくなる。移す前に「どの作業で要るか」を PR 本文に書く。

---

## References

- 振り分けの基準: `.claude/docs/vision/claude-md-layering.md`
- 計測の手順と記録: `.claude/docs/reports/2026-08-06-context-fixed-cost-baseline.md` §6・§11
- 2026-12-12 の棚卸しで先に入れた分: #3028

---

## Worklog

- 2026-12-12: 計画書を書いた。#3028 で、rules の 3 本とエージェントの説明は先に軽くした。
- 2026-12-14: 手順 1 を #3089 で進めた。移行の元になる文書の 5-C の「CLAUDE.md 全面改訂」は `[x]` にした。完成の条件の「CLAUDE.md / vision / requirements が新スタック前提」の行は、core.md と db-conventions.md の書き換えが残るので `[ ]` のまま残した（手順 1 の Acceptance の「その行が `[x]`」は、この 2 つが済むまで満たせない）。
- 2026-12-15: 1 手順 1 PR では merge 待ちが 8 回挟まるので、こうだいさんがチャットの選択式の質問で「残りを 2 本の PR にまとめる」を選んだ。手順 2・3 を 1 本目（データと AI 連携の節）、手順 4〜9 を 2 本目（開発の流れと文書の節、1 本目に積む）にした。CLAUDE.md は 9,154 から 8,806（1 本目）、7,592 tok（2 本目）になり、docs-lint の (h) の上限を 7,700 にした。2 本目には、こうだいさんが main で消した「サブエージェントからの再帰起動は禁止」の 1 行と、Tauri の時代に退役した監査役の経緯も入れた。調査の報告書 = https://claude.ai/artifact/4XCCfdcBjUhgQmopvvQSBh
- 2026-12-19: #3090・#3109・#3110 が main に入っているのを確かめ、COMPLETED にして archive へ移した。続きは `docs/vision/plans/2026-12-17-claude-md-slim-second-pass.md`（CLAUDE.md を「ファイルを読む前の判断に要る行」だけにする）が受け持つ。
