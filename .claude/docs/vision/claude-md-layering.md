# CLAUDE.md の 2 層構造 — 航法 / 目的への振り分け表

> **これは何か**: `.claude/CLAUDE.md` を **航法（Navigation）/ 目的（Why）** の 2 層に再編するための振り分け表と、各記述の移送先。
> **親計画**: [`archive/2026-08-04-context-cost-reduction-harness.md`](../../archive/2026-08-04-context-cost-reduction-harness.md) Phase 2（枠づくり）。
> **計測の裏づけ**: [`../reports/2026-08-06-context-fixed-cost-baseline.md`](../reports/2026-08-06-context-fixed-cost-baseline.md)。
> **本書は枠であって、移送そのものではない。** 実際の移送は Phase 3（移行完了後・1 PR = 1 項目）。本書が先に決めるのは「どこへ移すか」と「移送先が実在するか」だけ。移送は 2026-12-15 に計画書 `archive/2026-12-12-claude-md-offload.md` の 2 本の PR で済ませた（⬜ の行は文章のまま残した）。
> **2026-12-19 に、残す基準を置き換えた。** 「消したら間違う、かつ毎回必要」から、「消したら間違う、かつファイルを読む前の判断に要る」にした（[CLAUDE.md に残すのは「ファイルを読む前の判断に要る行」だけにする決定](../../decisions/2026-12-17-keep-only-pre-read-lines-in-claude-md.md)）。特定のフォルダを触るときだけ要る行は、`paths` を付けた rules が届ける。§2 と §3 の表の「層外へ出す部分」と「移送先」は、この置き換えのあとの置き場に直してある。tok の列は 2026-08-06 の値のままである。

---

## 1. なぜ 2 層か

CLAUDE.md は今、事実・手順・禁止・経緯が混ざっている。**引っ越しの荷造りで「日用品」「季節物」「思い出の品」を同じ段ボールに入れた状態**で、毎朝そのひと箱を全部開けている。

2 層に分けるのは、開ける箱を減らすためではなく、**毎回開ける箱に何を入れるかの基準を持つため**。基準が無いと、方針だけ書いても数か月で元に戻る（親計画 §Context-2）。

| 層                  | 中身                                                    | 判定式                                             |
| ------------------- | ------------------------------------------------------- | -------------------------------------------------- |
| **A. 航法**（事実） | 構造・参照先マップ・検証の入口・取り返しのつかない操作の禁止 | 消したら Claude が間違う **かつ** ファイルを読む前の判断に要る |
| **B. 目的**（基準） | Vision・Non-Goals・優先順位                             | 判断を委ねるために要る基準                         |
| （層外）            | 手順 → skill / 規約と特定のパスの罠 → `paths` つきの rules / 禁止 → 機械 / 経緯 → docs | 対象のファイルを読めば届く。**移送先が確保できたものだけ移す** |

**削減量は目標にしない。** 基準は「移送先があるものは移す」だけ（親計画 確定事項）。移送先が無く作る先も決まらないものは残す。

---

## 2. 振り分け表（現行 11 節）

概算 tok は [計測結果](../reports/2026-08-06-context-fixed-cost-baseline.md) §3.1 より。

| 節                           |       tok | 層           | 層外へ出す部分                       | 移送先                                                                              | 移送先の実在 |
| ---------------------------- | --------: | ------------ | ------------------------------------ | ----------------------------------------------------------------------------------- | ------------ |
| 冒頭（前書き・保守の注記） | 254 | **A** | 更新の規則と、行の置き場の基準 | CLAUDE.md の冒頭の HTML コメント（読み込み時に取り除かれるので、毎回読む量に入らない） | — |
| §0 Meta                      |       232 | **A**        | 数値の非複製原則の本文               | [`rules/docs-consistency.md`](../../rules/docs-consistency.md) §1（全文が既にある） | ✅ 実在      |
| §1 Vision                    |        99 | **B**        | —                                    | —                                                                                   | —            |
| §2 Platform | 395 | **A** + B | 画面別 Mobile スコープの詳細、RLS の分離 | [`requirements/mobile-scope.md`](../requirements/mobile-scope.md)（既に正本と明記）、`rules/data-model.md` | ✅ 実在 |
| §3 Architecture | 402 | **A** | Section Routing の経緯、Sync の詳細（§3.1 の DataService 境界は残す） | `rules/frontend.md`、[`db-conventions.md`](./db-conventions.md) §10（案内 = `rules/data-model.md`） | ✅ 実在 |
| §4 Data Model | 436 | **A** | 規約の詳細、表と ID を決めるときの要点 | [`db-conventions.md`](./db-conventions.md)（既に正本と明記）、`rules/data-model.md` | ✅ 実在 |
| §5 AI Integration | 120 | **A** | 入口の詳細と Worker の前提、Claude Code の起動導線 | `rules/mcp-server.md`、[`requirements/tier-1-core.md`](../requirements/tier-1-core.md) の MCP Server の節 | ✅ 実在 |
| §6 Coding Standards | 328 | **A** | 詳細規約は既に委譲済み。戻り値の型、UI デザインの追跡の元 | `rules/frontend.md`（path-scoped・既存）、`rules/verification.md`、`rules/design-first-planning.md` | ✅ 実在 |
| **§7 Development Workflows** | **2,192** | **A** の一部 | **手順のほぼ全部**（→ §3）           | §3 の内訳表                                                                         | ✅ 全て実在  |
| §8 Feature Tier Map | 347 | A + **B** | 機能一覧（退役した機能の名前だけは残す） | `requirements/tier-1〜3`（既に正本と明記） | ✅ 実在 |
| §9 Document System           |       548 | **A**        | ラベル routing・plans ライフサイクル | `docs-workflow` スキル（既に正本と明記）                                            | ✅ 実在      |

**結論: 新規に作らないといけない移送先は 1 つも無い。** 「移送先が無いから消せない」記述は現行 CLAUDE.md に存在しない。Phase 2 の主な仕事は、作ることではなく**照合して確定させること**だった。2026-12-19 の置き換えでは、`paths` つきの rules を 3 本（`rules/data-model.md`・`rules/verification.md`・`rules/harness.md`）新しく作った。

---

## 3. §7 の内訳（最大項目・ファイルの 41%）

| 小節                      | 層         | 扱い                                                                                                                               | 移送先                                                                                                   |
| ------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| §7.0 ワークフロー委譲 | **A** | 起点が `lead-pipeline` である事実と、作業場所の役割（Orca と Claude Project）は残す。役の流れとスキルの案内は外した（各スキルとエージェントの説明文が、起動時の一覧で読まれる）。写しの扱いと symlink の禁止は移した | `rules/harness.md` |
| §7.0 ツール実行ハング | 層外 | 外した。原因と対処はグローバル側にある | `~/.claude/docs/bash-tool-stability.md`（グローバル・参照のみ。2026-08-16 に `rules/` から移設） |
| §7.1 開発コマンド | **A** 2 文 | `node scripts/local-ci.mjs` を全部回すことと、jsdom にレイアウトが無いことだけを残す。個別の罠と `local-ci.mjs` の使い方は移した | `rules/verification.md`、`rules/frontend.md` の「テスト環境の制約」 |
| §7.2 コミット規約         | **A** 1 行 | merge の方針は POLICY と同じ内容（2026-11-15 に共通の決まりへ合わせた）                                                                                   | [`comm/decisions/POLICY.md`](../../comm/decisions/POLICY.md) P-001                                       | ✅ 実在 |
| §7.3 Plan Gate Convention | **A** 3 行 | 必須項目・hooks 連動の一覧・hook の置き場。DDL の手順と、反映済みのマイグレーションを編集しない決まりは残す（圧縮のあと rules は戻らないため） | [`plans/_TEMPLATE.md`](./plans/_TEMPLATE.md) + [`settings.json`](../../settings.json)（`permissions`。hook の登録は claude-dotfiles の `claude/settings.json`）、`rules/harness.md` | ✅ 実在 |
| §7.4 worktree             | **A** 4 行 | 禁止事項 4 行だけ残す（既にそう書いてある）。手順・理由は委譲済み                                                                  | 共通の `worktree-policy` スキル（claude-dotfiles）と [`2026-05-24-multi-chat-worktree-policy.md`](./plans/2026-05-24-multi-chat-worktree-policy.md) | ✅ 実在 |

§7.1 の個別の罠は、2026-12-19 に `rules/verification.md` へ移した。罠は「知らないと CI だけが落ちる」種類の事実で、判定式の「消したら Claude が間違う」に当たる。ただし、要るのは検証のコマンドを打つときだけである。その作業は `shared/`・`web/`・`desktop/`・`mcp-server/`・`scripts/` のどれかを触るので、rules が届く。CLAUDE.md には、`node scripts/local-ci.mjs` を全部回すことと、jsdom にレイアウトが無いことの 1 文を残した。コードのコメントが §7.1 を指しているためである。

---

## 4. 実体の無い禁止の棚卸し

親計画 §2.3: **実体が無い禁止は、実体を作ってから文章を削る**。文章だけの禁止を消すと、守らせるものが何も残らない。

| CLAUDE.md の禁止                           | 機械の実体                                     | 状態        |
| ------------------------------------------ | ---------------------------------------------- | ----------- |
| main / master への push                    | `settings.json` `permissions.deny` 27 項目     | ✅ 実体あり |
| `gh pr merge` は条件を満たした PR だけ（POLICY の方針「merge と main への取り込み」） | 共通の hook `bash-guards.mjs`（claude-dotfiles。2026-11-15 に `hooks/merge-gate.mjs` から置換） | ✅ 実体あり |
| `.mcp.json` のトークン平文展開             | 共通の hook `bash-guards.mjs`                  | ✅ 実体あり |
| 音源ファイルのコミット                     | `.gitignore`（`public/sounds/`）               | ✅ 実体あり |
| 派生 INDEX のコミット混入                  | 共通の hook `bash-guards.mjs`                  | ✅ 実体あり |
| コンポーネントから直接バックエンド呼び出し | なし                                           | ⬜ 未実体   |
| 色のハードコード（`lumen-*` トークン必須） | なし                                           | ⬜ 未実体   |
| `.claude/` 直下にプラン `.md` を置かない   | なし（`scripts/docs-lint.sh` に 1 行で足せる） | ⬜ 未実体   |
| tracker の更新を実装ブランチに載せない     | なし（pre-commit hook で検知できる）           | ⬜ 未実体   |
| メインで `git checkout <feature>`          | 部分（`checkout main` の deny のみ・逆は無し） | ⬜ 未実体   |
| API キーをフロントエンドに直書きしない     | なし                                           | ⬜ 未実体   |
| 主要 UI 背景に透明度を使わない             | なし（機械判定が難しい）                       | ⬜ 未実体   |

**⬜ の 7 件は Phase 3 でも文章のまま残す**（実体を作るのが先）。実体づくりを本 Phase でやらないのは、hook / lint ルールの追加が**全セッション・全 PR に即座に効く**ため、移送と同じ PR に入れて 1 つずつ検証したいから。**「削るために実体を作る」であって「実体を作るために削る」ではない**ので、実体づくり自体が独り歩きしないよう Phase 3 の各 PR に紐づける。

---

## 5. グローバル資産の扱い（2026-08-06 裁定済み）

固定費の約 66% は `~/.claude/`（実体 = 別リポジトリ `claude-dotfiles`）にある（計測結果 §5-1）。**2026-08-06 に Scope へ追加**（D-20260806-main-2 = A）。**PR は別リポジトリ側**なので、本書の振り分け表とは別立てで進める。

**グローバル側は Phase 3 の移行ゲートに縛られない**（D-20260806-main-3 = A の但し書き）。ゲートの根拠は「移送先自体が動く」ことで、移行（Electron + Supabase）で動くのは life-editor の CLAUDE.md §2〜§5 と移行 SSOT であって `~/.claude/` ではないため。

| 対象                                                  | 概算 tok | 扱い                                                                                                                                                    |
| ----------------------------------------------------- | -------: | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `~/.claude/CLAUDE.md` 口調・人格 章                   |      950 | **削る**（自己申告で「正本の要約（保険）」= 保険の保険）。ただし**呼び名「こうだいさん」の行だけは残す** — 3 本のうちここにしか無く、推論では埋まらない |
| `~/.claude/CLAUDE.md` Project Documentation Structure |      781 | **移送**（`project-setter` スキルへ）。既に「詳細は `/project-setter` スキル参照」と書いてあるが、**スキルは実在しなかった**ので先に作る                |
| `~/.claude/output-styles/tone-persona.md`             |    1,338 | **残す**（正本。システムプロンプト直書きで指示追従が最も強い）                                                                                          |
| `~/.claude/rules/tone.md`                             |    2,184 | **残す**（詳細版 + output style が届かないサブエージェント向けの要点を持つ）。次回以降の棚卸し候補                                                      |
| `~/.claude/rules/` その他 7 本                        |    2,133 | **残す**（`bash-tool-stability` 932 が最大。環境の罠なので航法）。次回以降の棚卸し候補                                                                  |
| エージェント description の起動条件列挙               |  〜1,500 | 次回以降（`skill-management.md` の「80〜150 tokens 目安」に対し現状 3〜4 倍）                                                                           |

---

## 6. Phase 3 の進め方（移送）

1. **1 PR = 1 項目**。上の表の 1 行ずつ
2. **消失ゼロの検証**: 削除した記述が移送先ファイルに存在することを、PR 本文に grep 結果で示す
3. **再測定**: [`scripts/context-cost-measure.mjs`](../../scripts/context-cost-measure.mjs) を移送の前後で回し、計測結果ファイルに 1 行追記する
4. **ゲート**: `LC_ALL=C bash scripts/docs-lint.sh` + `node scripts/local-ci.mjs`（CLAUDE.md §7.1）
5. **着手条件**: 2026-12-12 に外した（[移行の完了を待たずに CLAUDE.md の組み直しを始める決定](../../decisions/2026-12-12-start-claude-md-offload-before-migration-end.md)）。進め方は [`archive/2026-12-12-claude-md-offload.md`](../../archive/2026-12-12-claude-md-offload.md)（2026-12-19 に COMPLETED）
