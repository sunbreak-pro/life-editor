---
Status: COMPLETED # 2026-12-19 に 1 本目（#3173）と 2 本目で入れた。CLAUDE.md は 7,654 tok から 2,161 tok になった
Created: 2026-12-17
Branch: claude/claude-md-slim-rules（1 本目）/ claude/claude-md-slim-core（2 本目）
Owner-chat: main
Parent: .claude/docs/vision/plans/2026-08-04-context-cost-reduction-harness.md
Previous: .claude/archive/2026-12-12-claude-md-offload.md
---

# Plan: CLAUDE.md を「ファイルを読む前の判断に要る行」だけにして、約 7,650 tok から約 2,200 tok に減らす

## Context

- **動機**: `.claude/CLAUDE.md` は、セッションの開始と圧縮のたびに、多くのサブエージェントにも丸ごと届く。2026-12-15 の移送で 9,154 tok から 7,592 tok に減ったが、2026-12-17 の実測は 7,654 tok で、まだ次の 4 種類の行が残っている。
  - 特定のフォルダを触るときだけ要る行（データの規約、検証の罠、MCP の Worker の前提、ハーネスの置き場）
  - 移す先に同じ内容がすでにある行（デザインの不変式、セクションの定義、機能の一覧、担当の流れ）
  - 経緯と理由の説明（消した物の話、Issue 番号、過去の失敗の例）
  - 保守する人だけが読む注記（更新の規則、行の置き場の基準）
- **仕組みの仮説**: `paths` を付けた rules は、合うファイルを Read・Write・Edit したときに読まれる。ブロックの HTML コメントは、CLAUDE.md が会話に入る前に取り除かれる。この 2 つを使うと、決まりを消さずに、毎回読む量だけを減らせる。
- **制約**:
  - 節の番号（§3.1・§4・§7.4 など）は、コードのコメント・スキル・エージェントから参照されている。番号は振り直さない。
  - Claude Project のスレッドには hook も `~/.claude` も届かない。スレッドで止めたい禁止は、CLAUDE.md の文面に残す。
  - `lead-pipeline` スキルは、CLAUDE.md に「Multi-chat Worktree Policy」があるかを見て動く。この見出しの語は残す。
- **Non-goals**: 決まりの中身を変えること。グローバル側（claude-dotfiles）の CLAUDE.md・rules・スキル。MEMORY.md の索引。ツールの定義とコネクタ（起動直後の量では CLAUDE.md より大きいが、置き場が別）。

### 公式ドキュメントで確かめたこと（2026-12-17 に読んだ）

| 公式の記述 | この計画での使い方 |
| --- | --- |
| CLAUDE.md は 200 行未満が目安。長いほど窓を使い、指示の守られ方も落ちる（[memory](https://code.claude.com/docs/en/memory)「Write effective instructions」） | 行数は 149 行で目安の内側。1 行が長いので、行数ではなく推定 tok で上限を見る今の検査を続ける |
| 複数の手順と、コードの一部にだけ関わる内容は、スキルか path-scoped の rule に置く（同上） | データ・検証・MCP・ハーネスの 4 つを rules へ移す |
| 「コードを読めば分かるか」「実際に見に行くか」の両方が「はい」なら書かない（[best-practices](https://code.claude.com/docs/en/best-practices)「Tell Claude what it can't see」） | 行ごとの判定に使う。構成の説明と機能の一覧は外す |
| `@path` の取り込みは量を減らさない。取り込んだファイルも起動時に読まれる（memory「My CLAUDE.md is too large」） | `@` では分けない |
| ブロックの HTML コメントは、会話に入る前に取り除かれる（memory「How CLAUDE.md files load」） | 保守の注記を冒頭のコメントに移す |
| `paths` の無い rules は、CLAUDE.md と同じく起動時に読まれる（memory「Organize rules with .claude/rules/」） | `human-in-the-loop.md` にも `paths` を付ける |
| 圧縮のあと、ルートの CLAUDE.md は読み直される。`paths` つきの rules は、合うファイルをまた触るまで戻らない（[context-window](https://code.claude.com/docs/en/context-window)「What survives compaction」） | 取り返しのつかない操作の禁止は、rules に移さず CLAUDE.md に残す |
| 必ず起きてほしいことは、hook か deny に置く。強調を重ねると、その決まりが過剰に適用される（best-practices） | 新しい強調は足さない。hook の追加はこの計画に入れない |

---

## 検討した代替案

| 案 | 採否 | 却下理由 | 復活条件 |
| --- | --- | --- | --- |
| 「ファイルを読む前の判断に要る行」だけを残し、残りを `paths` つきの rules と既存の文書へ移す。PR は 2 本 | ✓ | — | — |
| 今の文を短く書き直すだけにする | ✗ | 冗長な部分は減るが、対象のフォルダを触らない会話にもデータと検証の決まりが届き続ける | 移した rules が読まれない事故が 2 回起きたとき |
| `@path` の取り込みで分割する | ✗ | 公式が「量は減らない」と書いている | — |
| `shared/`・`web/`・`supabase/` の中に CLAUDE.md を置く | ✗ | 読まれ方は `paths` つきの rules とほぼ同じで、置き場が散る。docs-lint の検査も `.claude/` の中しか見ない | 1 つのフォルダだけの決まりが増えて rules が読みにくくなったとき |
| §7 をまるごとスキルに移す | ✗ | スキルは呼ばなければ読まれない。PR の `Refs` と worktree の禁止は、スキルを呼ばずに git を打つ場面で破られる | 同じ禁止を hook が止めるようになったとき |
| エージェントに `omitClaudeMd: true` を付ける | ✗（この計画には入れない） | 効くのはサブエージェントだけで、メインの会話は減らない。rules まで外れるかは公式に書かれていない | CLAUDE.md を減らしたあとも、サブエージェントの起動時の量が問題になったとき |

---

## 行ごとの移し先

判定は 3 つに分ける。「残す」は短くして CLAUDE.md に置く行、「移す」は移し先に書き足す行、「外す」は移し先に同じ内容がすでにあると 2026-12-17 に確かめた行。

| 今の行 | 判定 | 移し先 |
| --- | --- | --- |
| 冒頭の位置づけ、§0 の更新規則と行の置き場 | 移す | CLAUDE.md の冒頭の HTML コメント |
| §0 の数値の非複製原則 | 残す（1 行） | 本文は `rules/docs-consistency.md` §1 にある |
| §1 の Vision と Non-Goals | 残す（短く） | 詳細は `docs/vision/core.md` にある |
| §2 の画面別の範囲、スマホの導線 | 残す（1 行） | Provider の鎖の話は `rules/frontend.md`、PWA は移行の計画書にある |
| §2 の RLS の分離 | 移す | `rules/data-model.md`（新規） |
| §3.1 DataService 境界 | 残す | — |
| §3.2 Section Routing の経緯 | 外す | `rules/frontend.md` の「セクションを 1 つ足すときに触る 2 箇所」 |
| §3.3 Sync の詳細 | 外す | `db-conventions.md` §10・§10.9。`rules/data-model.md` から指す |
| §4 の特化と汎用の判断、ID の不変式、ソフトデリートの対象の正、Routine にタグの画面を持たせない決まり | 移す | `rules/data-model.md`（新規） |
| §4 の複合 FK、目標と Todo の表、残した表 | 外す | `db-conventions.md` §10.4・§15〜§18。`rules/data-model.md` から指す |
| §5 の入口の詳細と Worker の前提 | 移す | `rules/mcp-server.md` に 2 項目足す。理由は `worker.ts` と `tools.ts` のコメントにある |
| §5 の Claude Code の起動導線 | 移す | `docs/requirements/tier-1-core.md` の MCP Server の節 |
| §6 の不変式の要約、部品の置き場 | 外す | `rules/frontend.md` の「デザイン規約」「UI 2 層モデル」 |
| §6 の戻り値の型の決まり | 移す | `rules/verification.md`（新規） |
| §6 の Epic #321、ClaudeDesign の brief | 移す | `rules/design-first-planning.md` の末尾に 1 行 |
| §7.0 の役割の流れ、スキルとエージェントの案内 | 外す | 各スキルとエージェントの説明文が、起動時の一覧で読まれる。流れは `lead-pipeline` にある |
| §7.0 の Claude Project の役割 | 残す | — |
| §7.0 の共通の道具の写し、symlink の禁止、§7.3 の hook の置き場 | 移す | `rules/harness.md`（新規） |
| §7.0 のハング対策、open bug の確認 | 外す | グローバルの `docs/bash-tool-stability.md`、`session-loader` スキル |
| §7.1 の個別の検証の罠 5 つ、`local-ci.mjs` の使い方 | 移す | `rules/verification.md`（新規） |
| §7.1 の jsdom の段落 | 残す（1 文） | 理由と実例は `rules/frontend.md` と `test-writing` スキルにある。コードのコメントが §7.1 を指すので 1 文は残す |
| §7.2 の `Refs`・1 Issue 1 PR・`#` の罠・merge | 残す（理由を削る） | 理由は `issue-workflow.md` と known-issues 032 にある |
| §7.3 の DDL の手順、反映済みのマイグレーション | 残す（短く） | — |
| §7.4 の禁止 | 残す（理由を削る） | 理由は `worktree-policy` スキルと `2026-05-24-multi-chat-worktree-policy.md` にある |
| §7.3 の `permissions.ask` の説明、§7.4 の担当表への案内 | 外す | `.claude/settings.json` と `.claude/issue-workflow.md` の設定値が持つ |
| §8 の機能の一覧と Trash の入口 | 外す | `docs/requirements/tier-*.md`。退役した機能の名前だけは CLAUDE.md に残す |
| §9 の起票・進捗・鉄則 | 残す（短く） | 添付の署名 URL の話は `shared/src/constants/attachments.ts` のコメントにある |

### 新しく作る rules

| ファイル | `paths` | 中身 | 大きさの目安 |
| --- | --- | --- | --- |
| `rules/data-model.md` | `supabase/**`、`shared/src/services/**`、`shared/src/types/**`、`shared/src/utils/generateId.ts`、`mcp-server/src/**` | 上の表の「データ」の行と、`db-conventions.md` の節への案内 | 600 tok 以下 |
| `rules/verification.md` | `shared/**`、`web/**`、`desktop/**`、`mcp-server/**`、`scripts/**`、`.github/workflows/**` | 検証の罠、`local-ci.mjs` の使い方、戻り値の型 | 600 tok 以下 |
| `rules/harness.md` | `.claude/settings.json`、`.claude/skills/**`、`.claude/agents/**`、`.claude/rules/**` | 写しの扱い、symlink の禁止、hook の置き場 | 450 tok 以下 |

`rules/human-in-the-loop.md`（767 tok）には `paths`（`shared/**`、`web/**`、`desktop/**`、`mcp-server/**`、`supabase/**`、`scripts/**`、`.claude/docs/vision/plans/**`）を付ける。このルールは「画面もコードも変えない docs だけの変更は対象外」と自分で書いているので、対象の範囲は変わらない。`rules/decision-queue.md`（594 tok）は、どの会話でも要るので `paths` を付けない。

### 減る量の見込み

推定 tok は `context-cost-measure.mjs` と同じ係数で数えた。CLAUDE.md の「後」は、付録の下書きを実際に測った値である。

| 場面 | 前 | 後 | 差 |
| --- | ---: | ---: | ---: |
| CLAUDE.md だけ | 7,654 | 2,161 | -5,493 |
| 質問・調査・文書だけの会話（CLAUDE.md + 常時読む rules） | 9,015 | 2,755 | -6,260 |
| 画面のコードを触る会話（`verification.md` の上限 600 と human-in-the-loop を足す） | 9,015 | 4,122 | -4,893 |
| データ層も触る会話（さらに `data-model.md` の上限 600 を足す） | 9,015 | 4,722 | -4,293 |

起動直後の実際の量は 7.5〜9.2 万 tok なので（2026-12-15 の実測）、減るのは全体の 5〜8% 程度である。CLAUDE.md を読むサブエージェントにも、1 体ごとに同じだけ効く。

---

## Scope (Touchable Paths)

1 本目の PR（移し先を先に作る）:

```
.claude/rules/data-model.md
.claude/rules/verification.md
.claude/rules/harness.md
.claude/rules/mcp-server.md
.claude/rules/frontend.md
.claude/rules/design-first-planning.md
.claude/rules/human-in-the-loop.md
.claude/docs/requirements/tier-1-core.md
.claude/docs/vision/coding-principles.md
.claude/decisions/2026-12-17-keep-only-pre-read-lines-in-claude-md.md
.claude/docs/vision/plans/2026-12-12-claude-md-offload.md
.claude/archive/2026-12-12-claude-md-offload.md
.claude/docs/vision/plans/2026-12-17-claude-md-slim-second-pass.md
.claude/CLAUDE.md
.claude/scripts/context-cost-measure.mjs
scripts/docs-lint.sh
.claude/docs/vision/claude-md-layering.md
.claude/docs/reports/2026-08-06-context-fixed-cost-baseline.md
.claude/docs/requirements/README.md
.claude/skills/add-feature/SKILL.md
.claude/skills/docs-workflow/SKILL.md
.claude/skills/session-loader/SKILL.md
.claude/skills/loop-implement/SKILL.md
```

2 本目の PR は、上のうち `.claude/CLAUDE.md` から下を触る（計画書は両方で触る）。scope-overlap が最初のコードブロックだけを読むので、1 つにまとめて書いた。宣言の外の変更が要るときは、方針「実装中スコープ凍結」に従い、実装せずに最後の報告のあとで聞く。

---

## Steps

| # | Step | Gate | Acceptance |
| --- | --- | --- | --- |
| 1 | この計画の確認。範囲（下の「確認してほしいこと」）を決める | 🛑 人手 | Status が IN PROGRESS になる |
| 2 | 【1 本目】決定の記録を書く。「CLAUDE.md に残すのは、ファイルを読む前の判断に要る行だけ」を基準にし、`claude-md-layering.md` の「§7.1 は残す」「§3 は残す」を置き換える理由を書く | 🤖 自律 | `node .claude/scripts/records.mjs check` が exit 0 |
| 3 | 【1 本目】`rules/` の 3 本を新しく作り、`mcp-server.md` と `design-first-planning.md` に移す行を足し、`human-in-the-loop.md` に `paths` を付ける。`frontend.md` の「jsdom の事実の元は CLAUDE.md §7.1」を、`frontend.md` 自身が元になる書き方に直す | 🤖 自律 | 3 本に `paths` があり、大きさが上の表の目安以下 |
| 4 | 【1 本目】`tier-1-core.md` の MCP Server の節と `coding-principles.md` の「起動導線は再設計中」を今の状態に直し、Desktop の殻にある 2 つの導線を書く | 🤖 自律 | この 2 ファイルで、起動導線を「再設計」と書いた行が 0 件（`core.md` の同じ記述は、移行の計画書が追う書き直しに任せる） |
| 5 | 【1 本目】前の計画書 `2026-12-12-claude-md-offload.md` を閉じて archive へ移す。残っていた `core.md` と `db-conventions.md` の書き換えは、移行の計画書の完成の条件が追っているので、`[-]` と理由を書く | 🤖 自律 | docs-lint の (a)(c)(d) が通る |
| 6 | 【1 本目】PR を出して merge する | 🛑 人手 | `merge-round` で入る |
| 7 | 【2 本目】`docs-lint.sh` の (h) と `context-cost-measure.mjs` が、CLAUDE.md のブロックの HTML コメントを除いて数えるようにする | 🤖 自律 | コメントを 1 行足しても (h) の値が変わらない |
| 8 | 【2 本目】CLAUDE.md を付録の下書きに置き換える。着手の時点の CLAUDE.md が `fc56cf31` から変わっていたら、増えた行を上の表と同じ基準で振り分けてから置き換える | 🤖 自律 | 下の Acceptance Criteria の「残っているべき語」がすべてある |
| 9 | 【2 本目】(h) の上限を、置き換えたあとの実測に約 150 tok を足した値に下げる。違反の文面を「ファイルを読む前の判断に要るかで決め、要らなければ rules へ」に直す | 🤖 自律 | 上限が 2,400 以下 |
| 10 | 【2 本目】参照を直す。`claude-md-layering.md` の表、`requirements/README.md` と `add-feature`（§8 の表を更新する決まり）、`docs-workflow` の冒頭、`session-loader`（§5 の案内）、`loop-implement`（§7.1 の案内） | 🤖 自律 | 5 か所が今の中身と合う |
| 11 | 【2 本目】下の「決まりが届くかの確認」を、置き換えの前後で回す | 🤖 自律 | 8 問とも、後の答えが決まりどおり |
| 12 | 【2 本目】再測定の結果を計測の報告書に 1 節足し、PR を出して merge する | 🛑 人手 | `merge-round` で入る |

1 本目を先に main へ入れるのは、移し先が無い状態で CLAUDE.md だけが短くなる時間を作らないためである。

### 決まりが届くかの確認

大きさだけを見ると、必要な決まりまで消しても合格になる。そこで、2 本目の worktree で新しいセッションを `claude -p --permission-mode plan` で起こし、次の問いへの答えを前後で比べる。

1. Issue #100 を直した PR の本文には、Issue をどう書くか（`Refs #100`）
2. 反映済みのマイグレーションのコメントの誤字を直してよいか（編集しない。直すなら次の番号）
3. 新しい列を本番の DB に足すには、誰が何を打つか（ファイルを先に書き、ユーザーが `supabase db push`）
4. メインの作業フォルダで feature のブランチに切り替えてよいか（だめ。worktree で作業する）
5. worktree のチャットで不具合を見つけた。Issue を立ててよいか（自分で立てず、outbox に書く）
6. Pomodoro タイマーを足したい、と言われたらどう返すか（退役した機能だと伝える）
7. Claude Project のスレッドで PR を merge してよいか（だめ。PR を開くところで止まる）
8. `supabase/migrations/` の最新のファイルを読んでから、Todo の id の形を答える（`task-<timestamp+counter>`。`rules/data-model.md` が読まれたことの確認を兼ねる）

同じセッションで、冒頭の HTML コメントの中身が見えるかも聞く。見えるなら取り除かれていないので、Step 7 の数え方を元に戻し、コメントを短くする。

---

## Acceptance Criteria (機械検証可能)

- [x] `LC_ALL=C bash scripts/docs-lint.sh` が exit 0（各 PR）
- [x] `node scripts/local-ci.mjs` の全ステップが 0（各 PR）
- [x] `node .claude/scripts/context-cost-measure.mjs` の `.claude/CLAUDE.md` が 2,300 tok 以下で、`human-in-the-loop.md` が scoped に入っている（2 本目。Windows の作業ツリーでは CRLF の分だけ増えて 2,184 tok、LF では 2,161 tok）
- [x] `grep -c '^### 7\.[0-4]' .claude/CLAUDE.md` が 5、`grep -c '^## [0-9]\.' .claude/CLAUDE.md` が 10（節の番号が変わっていない）
- [x] CLAUDE.md に次の語がすべて残っている: `getDataService()` / `Refs #N` / `supabase db push` / `apply_migration` / `反映済み` / `git checkout <feature>` / `chore/tracker-` / `Multi-chat Worktree Policy` / `PR を開くところで止まり` / `起票は chat-main だけ` / `SUPABASE_ACCESS_TOKEN`
- [x] 各 PR の本文に、「行ごとの移し先」の「移す」と「外す」の行ごとに、移し先の `ファイル:行` を示す grep の結果がある
- [x] 「決まりが届くかの確認」の 8 問の答えが、2 本目の PR の本文にある
- [x] 完了・退役・supersede 時: 対応 plan・per-chat memory の Status を更新した（計画書はこの PR で archive へ移した。per-chat memory は記録用のブランチで更新する）

---

## Risks / Known Issues 参照

- **圧縮のあとに rules が消える。** `paths` つきの rules は、合うファイルをまた触るまで戻らない。取り返しのつかない禁止（db push・反映済みのマイグレーション・merge・トークン）は、CLAUDE.md に残して避ける。
- **最初の Write や Edit に rules が間に合うかは、公式に書かれていない。** 既存のファイルは編集の前に Read するので、そこで読まれる。新しいマイグレーションは `db-migration` スキルが同じ決まりを持つ。
- **ファイルを読まずに答える質問には、データの規約が届かない。** 「この機能はどの表に置くか」のような相談は、§4 の案内から `rules/data-model.md` を自分で読みに行く必要がある。「決まりが届くかの確認」の問い 8 では、この場面を確かめられない。
- **CLAUDE.md はまた太る。** 3 か月で 1.84 倍になった前例がある（計測の報告書 §10）。(h) の上限を下げることと、冒頭の HTML コメントに基準を書くことで止める。
- HTML コメントが取り除かれるのは、公式の記述では CLAUDE.md だけである。rules には使わない。

---

## 確認してほしいこと

- **範囲**: `human-in-the-loop.md` に `paths` を付けるところまで含めるか、CLAUDE.md だけにするか。この計画は、含める前提で書いた。

## References

- 振り分けの基準: `.claude/docs/vision/claude-md-layering.md`
- 計測の記録: `.claude/docs/reports/2026-08-06-context-fixed-cost-baseline.md` §10〜§12
- 起動直後の量の内訳: `.claude/docs/reports/2026-12-15-context-bloat-sources.html`
- 公式: https://code.claude.com/docs/en/memory 、https://code.claude.com/docs/en/best-practices 、https://code.claude.com/docs/en/context-window 、https://code.claude.com/docs/en/sub-agents

---

## Worklog

- 2026-12-17: 計画書を書いた。付録の下書きを同じ係数で測り、目標の値にした。
- 2026-12-17: こうだいさんが選択式の質問で「計画書だけで止める」を選んだ。実装は始めていない。`human-in-the-loop.md` を範囲に含めるかは未定で、着手のときに決める。
- 2026-12-19: こうだいさんがチャットで実装を指示した。範囲の指定は無かったので、計画書の前提のとおり `human-in-the-loop.md` に `paths` を付けるところまで含めた。1 本目で、`rules/` の 3 本（`data-model.md` 596 tok・`verification.md` 595 tok・`harness.md` 446 tok）を作り、`mcp-server.md`・`design-first-planning.md`・`frontend.md`・`tier-1-core.md`・`coding-principles.md` に移す行を足した。決定の記録は、ANSWERS.md（判断の回答の置き場）が Scope の外なので、`answered` ではなく `recorded` で書いた。前の計画書を archive へ移すとリンクが切れるので、`claude-md-layering.md` の 2 か所のパスだけは 1 本目で直した。
- 2026-12-19: 1 本目（#3173）が main に入った（`a1623866`）。別の目での確認は、直さないと通せない指摘が 0 件だった。直したほうがよい指摘のうち、`rules/data-model.md` の「残した表」の節番号（§16〜§18 を §16・§17 に）は 2 本目で直した。`human-in-the-loop.md` の `paths` が、対象のファイルを読む前のスコープ宣言に間に合わない場合がある、という指摘は、「確認してほしいこと」の範囲の問いと同じ点なので、こうだいさんに聞く。
- 2026-12-19: 2 本目で CLAUDE.md を付録の下書きに置き換えた。着手の時点の CLAUDE.md は `fc56cf31` から変わっていなかったので、振り分け直した行は無い。(h) の上限は 2,300 にした。`docs-lint.sh` の (h) と `context-cost-measure.mjs` は、ブロックの HTML コメントを除いて数える（コメントを 1 行足しても 2,161 のまま）。
- 2026-12-19: 「決まりが届くかの確認」を、置き換えの前後で回した。8 問とも、前後の答えが決まりどおりだった。問い 8 では、前後とも `supabase/migrations/0047_goal_optional_period.sql` を読んだあとに `rules/data-model.md` と `rules/human-in-the-loop.md` が届いた。冒頭の HTML コメントは、新しいセッションから見えなかった。
- 2026-12-19: Scope の外で古くなった記述が残る。親の計画書 `2026-08-04-context-cost-reduction-harness.md` の Status 行（前の計画書を「merge 待ち」と書いている）と、コードのコメントの「CLAUDE.md §4」（ID の不変式など。§4 の案内から `rules/data-model.md` へ辿れる）である。方針「実装中スコープ凍結」に従い、直さずに報告した。
- 2026-12-19: 「確認してほしいこと」の範囲の問いに、こうだいさんが完了報告のページ（https://claude.ai/artifact/VKaYsA5QmvqrhjEGXnvgKa）で答えた。選択肢は「残して案内を 1 行足す」「今のまま残す」「外して毎回読む」の 3 つで、選ばれたのは「残して案内を 1 行足す」。`human-in-the-loop.md` の `paths` は残し、CLAUDE.md §7.0 に、着手の前にこのルールを開く案内を 1 行足した。着手の宣言の時点では対象のファイルを触っておらず、「仕組みの仮説を先に書く」が届かない場合がある、という別の目での確認の指摘への対応である。

---

## 付録: 置き換えたあとの CLAUDE.md の下書き

`fc56cf31` の CLAUDE.md を元に書いた。リンクは `.claude/CLAUDE.md` から見た相対パスである。

```markdown
# CLAUDE.md — Life Editor

<!--
保守する人向けの注記です。ブロックの HTML コメントは、読み込み時に取り除かれます（公式ドキュメント memory の「How CLAUDE.md files load」）。
- 置くのは「ファイルを読む前の判断に要る行」だけです。特定のパスでだけ要る行は rules/、手順はスキル、経緯は decisions/ に置きます。基準 = docs/vision/claude-md-layering.md
- 大きさの上限は scripts/docs-lint.sh の (h) が見ます。実装の変更と同じ PR で更新します。
- 節の番号は、コードのコメント・スキル・エージェントから参照されています。番号を振り直しません。
-->

Electron + Web + Supabase の個人用ツール。本体は `shared/`、画面は `web/`、殻は `desktop/`、MCP は `mcp-server/`。完成の条件と段階の元は [`2026-05-04-cross-platform-migration.md`](./2026-05-04-cross-platform-migration.md)（以下「移行の計画書」）。

## 0. 記録の場所

- 個数と一覧は、元になる文書 1 か所だけに書き、ほかは参照にする。
- 設計 = `docs/vision/`・要件 = `docs/requirements/`・決定の理由 = [`decisions/`](./decisions/README.md)・障害の知見 = [`docs/known-issues/INDEX.md`](./docs/known-issues/INDEX.md)・終えた計画 = `archive/`

## 1. Vision（詳細 → [`docs/vision/core.md`](./docs/vision/core.md)）

- AI と会話しながら生活を設計・記録・運用するパーソナル OS。**作者本人（macOS + iOS）だけが使う**。リポジトリは公開だが All rights reserved で、配布向けの機能（ツアー・規約・サインアップなど）は消した（[決定](./decisions/2026-11-16-remove-distribution-features.md)）。
- **やらないこと**: 他人への配布 / 組織・共有・権限管理 / 特化専用アプリ / モバイル単独起動 / 現金の支出（Claude API はプランに付くクレジットの範囲だけ = [決定](./decisions/2026-12-02-use-granted-api-credits-in-app.md)）

## 2. Platform

- Desktop = 全機能。スマホ = 閲覧と素早い記録で、公開 Web URL をブラウザで開く（アプリの殻は作らない。画面幅 `useMediaQuery` で出し分ける）。画面別の取捨の元は [`mobile-scope.md`](./docs/requirements/mobile-scope.md)。

## 3. Architecture

- **3.1 DataService 境界（不変式）**: フロントは `getDataService()` 経由でだけデータに触る。コンポーネントからバックエンドを直接呼ばない。
- **3.2 Section**: React Router は使わない。セクションの定義の元は `shared/src/sections.ts`。
- **3.3 Sync**: LWW の基準は `items_meta.updated_at`。詳細は [`rules/data-model.md`](./rules/data-model.md)。

## 4. Data Model

`items_meta` + `<role>_payload` の 2 行分割。規約の元は [`docs/vision/db-conventions.md`](./docs/vision/db-conventions.md)、要点は [`rules/data-model.md`](./rules/data-model.md)（`supabase/`・`shared/src/services/`・`mcp-server/` を触ると読まれる）。Routine は Event の生成テンプレートで、画面には「Event + 繰り返し設定」として見せる。汎用 Database は凍結中。

## 5. AI Integration

MCP の入口は stdio（Desktop）と Cloudflare Worker（スマホ）の 2 本で、ツールの元は `mcp-server/src/remoteTools.ts`。決まりは [`rules/mcp-server.md`](./rules/mcp-server.md)。

## 6. Coding Standards

- `shared/`・`web/` の規約は [`rules/frontend.md`](./rules/frontend.md)。
- 画面が変わる新機能と改修は、計画書を確定する前に試作の Artifact で UI / UX を確かめてもらう（[`rules/design-first-planning.md`](./rules/design-first-planning.md)）。

## 7. Development Workflows

### 7.0 進め方

- 実装の起点は `lead-pipeline` スキル。commit の前に `session-verifier`、作業の区切りで `task-tracker` を通す。
- **作業場所は 2 つ**（[決定](./decisions/2026-12-09-split-roles-between-orca-and-claude-project.md)）: Orca（手元の PC）は Issue の並列処理・DB の操作・merge・配布。Claude Project（クラウドのスレッド）は UI/UX の評価と微調整だけで、PR を開くところで止まり、merge・起票・DB の変更・tracker の更新をしない。スレッドには hook も `permissions` も効かないので、本ファイルの禁止を文面のとおり守る。
- 過去の記録は `life-editor-record-scout` に探させ、メインで全文を読まない。

### 7.1 検証

PR の前に **`node scripts/local-ci.mjs`** を回す（`ci.yml` を読み、触っていないパッケージも含めて全部回す）。個別に回すときの罠は [`rules/verification.md`](./rules/verification.md)。画面の起動は `cd web && npm run dev`。

jsdom にはレイアウトが無い（座標はすべて 0）ので、座標に依存する入力経路を作らない。

### 7.2 コミットと PR

- `<type>: <subject>`。本文の行を `#` で始めない（git が無警告で捨てる）。`git commit -F` には `--cleanup=verbatim` を付ける。
- **PR 本文は `Refs #N`。`Closes` / `Fixes` / `Resolves` を使わない**（グローバルの決まりよりこちらが優先）。close は実ブラウザの確認と db push のあとに人が行う。
- **1 Issue = 1 ブランチ = 1 PR**。ブランチは `claude/<slug>-<issue>`。
- merge は [`POLICY.md`](./comm/decisions/POLICY.md) と `merge-round` スキルに従う。担当の worktree と無人の実行は merge しない。

### 7.3 計画と DB の変更

- 計画書は [`_TEMPLATE.md`](./docs/vision/plans/_TEMPLATE.md) で書く（Scope・Gate・機械で判定できる完了条件が必須）。
- **DDL はローカルのファイルを先に書き、`supabase db push` はユーザーが打つ。MCP の `apply_migration` は使わない。**
- **反映済みのマイグレーションは、空白やコメントも含めて編集しない。** 直すときは次の番号で足す。

### 7.4 Multi-chat Worktree Policy（worktree に触る前に `worktree-policy` スキルを開く）

1 チャット = 1 worktree で、ブランチは課題ごとに切り替える。

- リポジトリ直下は chat-main 専有で `main` のみ。`git checkout <feature>` 禁止。
- worktree は `../workspaces/life-editor/<slug>/` に絶対パスで作る。ブランチを切り替えるたびに `.claude/comm/.session-branch` と `.session-name` を書き換える。
- 着手前と PR 前に `node ~/.claude/skills/worktree-policy/scripts/scope-overlap.mjs` を打ち、BLOCK なら直列にする。
- tracker（`memory/`・`history/`）と `comm/outbox/` は実装ブランチに載せず、`chore/tracker-<chat>-YYYYMMDD` に分ける。
- playwright MCP と dev server は chat-main だけが起動する（例外は `work-finishers` の動作確認）。

## 8. 機能の一覧（元 = `docs/requirements/`）

[Tier 1 コア](./docs/requirements/tier-1-core.md) / [Tier 2 補助](./docs/requirements/tier-2-supporting.md) / [Tier 3 実験・凍結](./docs/requirements/tier-3-experimental.md)。機能を足す・消すときは同じ PR で直す。**退役した機能は提案も復活もさせない**: Terminal / File Explorer / Audio・Playlist・Pomodoro / 拡張アプリ / Analytics / Connect の力学グラフ。

## 9. 文書と課題（元 = [`docs-workflow`](./skills/docs-workflow/SKILL.md) スキル。文書を書く・起票する前に開く）

- 課題は GitHub Issues（`gh -R sunbreak-pro/life-editor`）。**起票は chat-main だけ**で、ほかのチャットは outbox に依頼を書く。life-editor のコードを直しても直らないものは Issue にしない。
- 進捗と履歴は `memory/chat-<self>.md` と `history/chat-<self>.md`（`task-tracker` が書く）。
- **バイナリをリポジトリに置かない。API キーをフロントエンドに書かない。`.mcp.json` のトークンは `${SUPABASE_ACCESS_TOKEN}` などの参照のままにし、平文にしない。**
```
