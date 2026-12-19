---
id: 2026-12-17-keep-only-pre-read-lines-in-claude-md
type: decision
status: recorded
asked: 2026-12-17
answered: 2026-12-19
chat: main
answer: ファイルを読む前の判断に要る行だけを残す
topics: [context-cost, claude-md, rules, harness]
refs: ["docs/vision/plans/2026-12-17-claude-md-slim-second-pass.md", "docs/vision/claude-md-layering.md", "docs/reports/2026-08-06-context-fixed-cost-baseline.md", "https://code.claude.com/docs/en/memory", "https://code.claude.com/docs/en/best-practices", "https://code.claude.com/docs/en/context-window"]
supersedes: ["docs/vision/claude-md-layering.md §2 の「§3 は残す」と §3 の「§7.1 は残す」"]
superseded-by: []
implemented-by: []
promoted-to: null
---

# CLAUDE.md に残すのは「ファイルを読む前の判断に要る行」だけにする

## 背景

- **何が起きているか。** `.claude/CLAUDE.md` は、セッションの開始と圧縮のたびに、多くのサブエージェントにも丸ごと届きます。2026-12-15 の移送で 9,154 tok から 7,592 tok に減りましたが、2026-12-17 の実測は 7,654 tok でした。特定のフォルダを触るときだけ要る行、移し先に同じ内容がすでにある行、経緯の説明、保守する人だけが読む注記が残っています。
- **これまでの基準。** `docs/vision/claude-md-layering.md` は「消したら Claude が間違う、かつ毎回必要」を残す基準にし、§3（構成の不変式）と §7.1（検証の罠）を「残す」と書いていました。この基準では、データの規約と検証の罠が、対象のフォルダを触らない会話（質問・調査・文書だけの変更）にも届き続けます。
- **公式ドキュメントの記述。** コードの一部にだけ関わる内容は path-scoped の rule に置く、と書いてあります（memory の「Write effective instructions」）。`paths` を付けた rules は、合うファイルを読み書きしたときに読まれます。ブロックの HTML コメントは、CLAUDE.md が会話に入る前に取り除かれます。圧縮のあと、ルートの CLAUDE.md は読み直されますが、`paths` つきの rules は、合うファイルをまた触るまで戻りません。
- **決めた経緯。** 2026-12-17 に計画書 `docs/vision/plans/2026-12-17-claude-md-slim-second-pass.md` を書き、こうだいさんは選択式の質問で「計画書だけで止める」を選びました。2026-12-19 に、こうだいさんがチャットでこの計画書の実装を指示しました。基準そのものは技術の判断なので、事後記録（`recorded`）として書きます。

## 選択肢と裁定

- 「ファイルを読む前の判断に要る行」だけを CLAUDE.md に残し、残りを `paths` つきの rules と既存の文書へ移す（**採用**）。対象のファイルを読めば rules が届く行は、CLAUDE.md に置かなくても決まりが消えません。残すのは、ファイルを読まずに下す判断（どの作業場所で何をしてよいか、PR の本文の書き方、起票と merge の可否、退役した機能を提案しないこと）と、取り返しのつかない操作の禁止です。取り返しのつかない操作の禁止を残すのは、圧縮のあとに `paths` つきの rules が戻らないためです。
- 今の文を短く書き直すだけにする（却下）。冗長な部分は減りますが、対象のフォルダを触らない会話にも、データと検証の決まりが届き続けます。
- `@path` の取り込みで分割する（却下）。公式ドキュメントが、取り込んだファイルも起動時に読まれるので量は減らない、と書いています。
- `shared/`・`web/`・`supabase/` の中に CLAUDE.md を置く（却下）。読まれ方は `paths` つきの rules とほぼ同じで、置き場が散ります。docs-lint の検査も `.claude/` の中しか見ません。
- §7 をまるごとスキルに移す（却下）。スキルは呼ばなければ読まれません。PR の `Refs` と worktree の禁止は、スキルを呼ばずに git を打つ場面で破られます。

## claude-md-layering.md の「残す」を置き換える理由

- **§3 Architecture。** DataService 境界（§3.1）は、コンポーネントを書く前の判断に要るので残します。Section Routing の経緯と Sync の詳細は、`rules/frontend.md` と `db-conventions.md` §10 に同じ内容があり、対象のファイルを触ると届きます。
- **§7.1 検証の罠。** 罠は、検証のコマンドを打つときにだけ要ります。コマンドを打つ作業は `shared/`・`web/`・`desktop/`・`mcp-server/`・`scripts/` のどれかを触るので、`rules/verification.md` が届きます。CLAUDE.md には、`node scripts/local-ci.mjs` を全部回すことと、jsdom にレイアウトが無いことの 1 文を残します。コードのコメントが §7.1 を指しているためです。

## 却下案が復活する条件

- 移した rules が読まれずに決まりが破られる事故が 2 回起きたら、その行を CLAUDE.md に戻し、「短く書き直すだけ」の案を見直します。
- 1 つのフォルダだけの決まりが増えて rules が読みにくくなったら、フォルダの中の CLAUDE.md を見直します。

## 波及

- `rules/data-model.md`・`rules/verification.md`・`rules/harness.md` を新しく作り、`rules/human-in-the-loop.md` に `paths` を付けます。
- `scripts/docs-lint.sh` の (h) の上限を、置き換えたあとの実測に合わせて下げます。
- `docs/vision/claude-md-layering.md` の振り分けの表を、この基準に合わせて直します。
