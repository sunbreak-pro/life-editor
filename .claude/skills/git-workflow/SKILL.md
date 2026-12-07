---
name: git-workflow
description: Git の出荷手順と安全則を扱い、コミット・push・PR・マージを一続きで進める。ブランチ・worktree・マージ方式・破壊的コマンドの境界も決める。Triggers include 「コミットして」「push して」「PR 作って」「PR 作成まで」「すべてコミット、PR して」「マージして」「ブランチ切って」「main を取り込む」, "commit", "push", "pull request", "merge", "rebase".
---

# Git Workflow — 出荷手順と安全則

「コミットして」から「マージして」までを 1 本の流れで扱う。conflict の解消だけは `git-conflict-resolver` に渡す。

## 0. 状況把握と自動化レベル

起動したら、まず並列で状況を取る:

```bash
git status; git branch --show-current; git log --oneline -5
git rev-list --count @{u}..HEAD 2>/dev/null || echo 0   # 未 push
git rev-list --count HEAD..@{u} 2>/dev/null || echo 0   # 未 pull
git diff --stat; git diff --cached --stat
gh pr list --head $(git branch --show-current) --json number,url 2>/dev/null || true
```

出力が長くなりそうなら（復旧作業・多 worktree）汎用エージェントに委譲して要約だけ受け取る。

### 0.1 自動化レベル

| 操作                                       | 動作                                                                              |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| commit                                     | 自動。メッセージは提示せず実行し、報告に載せる                                    |
| push（feature branch）                     | 自動                                                                              |
| push（main / master / production）         | **ブロック**。branch 切替へ                                                       |
| PR 作成（feature branch から）             | 自動。止まるのは secrets を含む diff / 保護 branch 宛て / conflict ありのときだけ |
| PR マージ（merge の条件を全部満たす）       | 自動。確認を取る種類の変更は、承認のあと                                          |
| PR マージ（条件を満たさない）              | 停止して報告                                                                      |
| rebase（自分専用 branch）                  | 自動。push 済みなら §5 の `--force-with-lease` だけ確認                           |
| rebase（共有 branch）/ `--force`           | **禁止**（§2）                                                                    |
| `--force-with-lease`（feature / 保護 ref） | 確認後 / **禁止**（§2）                                                           |
| conflict                                   | `git-conflict-resolver`。docs・lockfile・生成物・整形は自動、ロジックは推奨案で解いて報告 |

### 0.1.1 PR の自動マージ

merge を行う条件、条件を満たしても承認を取る変更の種類、merge のあとの報告の形は、`docs/development-flow.md` の「merge」が元である。ここには写さない。プロジェクトがその節に従わない点は、`docs/exceptions.md` に書かれた例外だけを認める。`gh pr merge` が `permissions.ask` にあるプロジェクトでは、確認の表示に従う。

条件のうち、このスキルが `gh` とエージェントで確かめるのは次の 2 つである。

| 条件                   | 判定                                                                | 満たさない場合                                                  |
| ---------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------- |
| conflict が無い        | `gh pr view <PR#> --json mergeable,mergeStateStatus` が `MERGEABLE` | `git-conflict-resolver` へ。`UNKNOWN` は数秒後に 1 回だけ再取得 |
| role-qa のレビュー通過 | 同一セッションで role-qa を別コンテキスト起動し、Blocking ゼロ      | 直してから再監査。未実施ならその場で起動する                    |

方式とコマンドは §7。

`.claude/issue-workflow.md` のあるプロジェクトでは、merge を止める hook が、merge-round の `check` が表示する形の merge だけを通す。§7 のコマンドはそのまま打たず、merge-round スキルで回す。積んだ PR も、宛先を main に変えてから回す。

### 0.2 状況分類

| 状況                                    | アクション                |
| --------------------------------------- | ------------------------- |
| main / master / production にいて dirty | branch 切替（§4）         |
| feature branch に未コミット変更         | commit → push             |
| 未 push commit あり                     | push                      |
| 未 pull commit あり                     | rebase or merge（§5）     |
| Unmerged paths                          | `git-conflict-resolver`   |
| feature branch + commit 済 + PR なし    | PR 作成（§6）             |
| PR あり                                 | `gh pr checks` で状態確認 |

「コミットして」だけでも判断する: main にいる → 先に branch / conflict 中 → 解決が先 / 変更なし → その旨を報告。「PR 作って」「PR 作成まで」→ 未コミットなら commit、未 push なら push、既存 PR があれば更新。「すべてコミット、PR して」→ 関係のない変更が混ざっていないかを `git status` で見て、混ざっていれば分けてコミットする。

## 1. Commit Message（Conventional Commits v1.0.0）

```
<type>(<scope>): <subject>

[optional body]

[optional footer(s)]
```

- type: `feat`(MINOR) / `fix`(PATCH) / `docs` / `style` / `refactor` / `perf` / `test` / `build` / `ci` / `chore` / `revert`
- subject: 命令形・先頭小文字・末尾ピリオドなし・72 文字以内。scope はプロジェクトで統一（省略可）
- Breaking Change: `feat(api)!: ...` か footer `BREAKING CHANGE: ...`
- AI が書いたコミットの末尾の署名は、セッションの指定を優先する。指定がなければ `Co-Authored-By: <コミットを書いたモデルの表示名> <noreply@anthropic.com>` にする（表示名は `docs/development-flow.md` のモデルの表）

## 2. 破壊的コマンドのガードレール

**禁止**（明示の依頼があっても Claude Code は実行しない。要るときはコマンドを示してユーザーに打ってもらう）: `git push --force` / `-f`、`reset --hard`、`clean -f`（この 3 つは `settings.json` の deny でも止まる）、保護 ref（main / master / production / release/\*）への `--force-with-lease`、共有 branch の `rebase`、push 済みの `commit --amend`、`git filter-branch` / `filter-repo`、`reflog expire` + `gc --prune=now`。

**実行前に確認**（取り消せない操作と、検査を飛ばす操作だけ）: `--force-with-lease`（feature）、`checkout -- <file>` / `restore <file>`、`branch -D`（§4 の `-D` 可の条件を満たすときは不要）、`stash drop` / `clear`、`--no-verify`、push 済みタグの削除。

**確認不要**: 読み取り系（status / diff / log / show / blame）、`add <specific-files>`、`commit`（新規）、未 push の `commit --amend`、`fetch`、`pull --rebase`（feature のみ）、自分専用 branch の `rebase`（reflog で戻せる）、`push`（feature）、`checkout -b`、`stash` / `stash pop`、`gh pr view / list / checks`、`restore --staged`、`clean -n`。

**許可したコマンドは単独で実行する**: `gh pr create` と `git worktree remove <path>` は、`settings.json` の allow にある。1 回の Bash の呼び出しに、そのコマンドだけを書く。`&&` や `;` でつなぐと部分ごとに判定され、許可していない部分があると全体が自動判定に回るためである。`git -C <dir> worktree remove` の形も allow に一致しないので、リポジトリの中で実行する。`git worktree remove` の `--force` と `-f` は、ask の規則で確認が出る。

## 3. Staging と pre-commit hook

- ファイル名指定を優先。`git add -A` / `.` を使うのは、task-tracker の単一ファイル方式（単一セッションのプロジェクト）で全変更をコミットするときだけ
- コミットしない: `.env*` / `*.pem` / `credentials.json` / API key を含むファイル / `node_modules/` / ビルド成果物
- pre-commit hook が落ちたらコミットは成立していない。指摘を直して再ステージし、**新しいコミット**を作る（`--amend` は使わない）

## 4. ブランチと worktree

GitHub Flow（短命 feature branch）。main は常にデプロイ可能、feature branch は 2 日以内に PR、**AI エージェントは main に直接コミットしない**。プロジェクトで上書きするなら `.claude/CLAUDE.md` に明記する。

ブランチ名は `feat/` `fix/` `chore/` `docs/` `refactor/` `hotfix/` `test/` + kebab-case 30 文字以内（例: `feat/task-priority-sort`）。Workflow が作るブランチは、プロジェクトの設定の `branchPattern` に従う。接頭辞は `claude/` でよい。

```bash
git checkout main && git fetch origin && git pull --rebase origin main
git checkout -b feat/<slug>
git push -u origin feat/<slug>   # 初回 push 時
```

### worktree

- 依頼 1 件を進めるときのディレクトリは `<repo>/.claude/worktrees/<name>`、名前は branch 名の `/` を `-` に置換。`+` は使わない。`claude --worktree <name>` は branch に `worktree-` prefix を付ける（規約を厳守するなら `git worktree add` を手動で）
- 担当ごとの作業場所（プロジェクトの設定の `worktreeRoot` の下。リポジトリの外）と、issue-workflow が Issue ごとに作る worktree の置き場・作り方・ブランチの切り替え・ほかの作業とのファイルの重なりの確認は、`worktree-policy` スキルに従う
- **削除できる条件（4 つ全部）**: 紐付く PR が MERGED / `git -C <wt> log origin/main..HEAD` が空 / `git -C <wt> status -s` が空 / その worktree を cwd とする稼働セッションが無い（`claude agents --json` で確認。mtime や reflog だけで inactive と判断しない）。1 つずつ消すときの条件である
- branch 削除: PR MERGED 済みなら `git branch -d`。PR 無しかつ未マージ commit 無し（`git log <branch> --not main origin/main` が空）なら `-D` 可。それ以外は削除しない
- まとめて消すときは `finished-work` の区分と手順に従う。上の 4 条件より広く、変更のない古い detached の worktree も候補にし、未コミットの行や `branch -D` はユーザーの了承を取ってから扱う

### 担当ごとの作業場所を使うプロジェクト

プロジェクトの設定に `worktreeRoot` があるか、プロジェクトの CLAUDE.md が担当ごとの作業場所を使うと書いているとき、main checkout（設定の `mainCheckout`）は専有ブランチ（通常 `main`）だけを許可する。main checkout で feature への checkout を求められたら停止し、`worktree-policy` スキルの作業場所の作り方へ誘導する。同一 branch を 2 つの worktree から触るのは git 仕様で不可なので branch 分割を提案する。

## 5. main を feature に取り込む

- 自分専用 branch → `git fetch origin && git rebase origin/main`（rebase は確認なしで進める。push 済みなら `--force-with-lease` の前に確認する）
- 他所で pull 済みの可能性 / 5 日以上の長命 branch → `git merge origin/main`
- conflict は `git-conflict-resolver`

## 6. PR 作成

タイトルは Conventional Commits 形式で 70 文字以内。事前に `git status` / `git log main..HEAD --oneline` / `gh pr list --head <branch>` を確認する。本文に書く中身（完了条件と確かめた証拠）は `docs/development-flow.md` の「PR」に従う。本文の末尾の署名は、セッションから指定があればそれに従う。claude-dotfiles では、どのファイルを触った PR でも、作る前に repo 直下で `node check-freshness.mjs` を実行する。検査が、README・`claude/`・`automation/`・`.claude/` の作業の記録まで見るためである。error が 0 件になるまで直す。

```bash
gh pr create --title "feat(tasks): add priority sorting" --body "$(cat <<'EOF'
## Summary
- <1-3 bullets>

## Test plan
- [ ] <verification step>

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

## 7. マージ方式

| 方式             | 履歴                 | 推奨ケース                  |
| ---------------- | -------------------- | --------------------------- |
| Squash and Merge | 1 PR = 1 commit      | 個人開発 / 短命 PR          |
| Rebase and Merge | 各 commit 保持・線形 | コミット粒度が綺麗な PR     |
| Merge Commit     | 分岐構造保持         | 大型機能 / 長期プロジェクト |

```bash
gh pr merge <PR#> --squash --delete-branch     # --rebase / --merge で切替
git checkout main && git pull --rebase origin main && git branch -d feat/<slug> && git fetch --prune
```

積んだ PR（前の PR の branch を土台にした PR）は、下から順に 1 本ずつ、次の 3 行で入れる。理由と決まりは `docs/development-flow.md` の「merge」の「方式」が元である。

```bash
git fetch origin && git merge-tree --write-tree --name-only origin/main origin/<branch>   # 何も書き換えずに試す。終了コード 0 なら衝突なし
gh pr edit <PR#> --base main                                                              # 宛先を main に変える
gh pr merge <PR#> --merge --subject "<PR の題> (#<PR#>)"                                  # 土台の branch は、上の PR が入るまで消さない
```

`git merge-tree` の 1 行目は、入れたあとの中身（tree）である。`git rev-parse origin/<branch>^{tree}` と同じなら、入れたあとの main は branch と同じ中身になる。

既定の方式と、プロジェクトごとの値の置き場は `docs/development-flow.md` の「merge」の「方式」が元である。自動マージの可否は §0.1.1。他の人がその branch を基に作業しているなら rebase は使わない。lockfile だけが変わる PR は依存更新としてレビュー必須。

## 8. 推奨設定

```bash
git config --global rerere.enabled true
git config --global pull.rebase true
git config --global merge.conflictstyle zdiff3
git config --global push.default current
git config --global init.defaultBranch main
```

リポジトリ側: main の branch protection（PR 必須 / force push ブロック / 削除禁止）、lockfile の merge driver 指定。
