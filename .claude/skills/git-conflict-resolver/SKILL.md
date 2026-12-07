---
name: git-conflict-resolver
description: merge・rebase・cherry-pick・PR の conflict を種別に分けて解く。docs・lockfile・生成物・整形だけなら確認なしで解き、ロジックの衝突は推奨案で解いて報告する。Triggers include 「コンフリクト」「競合」「マージできない」, "conflict", "Automatic merge failed", "not mergeable", "Unmerged paths".
---

# Git Conflict Resolver — 種別ごとに解く

並列の作業が PR を出すと、docs と lockfile の conflict がほぼ毎回起きる。これは機械的に解けるので確認を待たない。両側の意図が食い違うロジックの衝突も、推奨案で解いて検証を通し、両側の意図と理由を報告する。

## 1. 解析

```bash
git status; git diff --name-only --diff-filter=U; git diff --check
git log --merge --oneline; git log --merge -p -- <file>
git diff :1:<file> :2:<file>    # base vs ours
git diff :1:<file> :3:<file>    # base vs theirs
```

PR 番号で頼まれたら、`gh pr checkout <PR#>` → `git fetch origin && git merge origin/main`（または rebase。選び方は `git-workflow` §5）で conflict を手元に出してから解析する。

| 種別             | 見分け方                                                  | 対応                                          |
| ---------------- | --------------------------------------------------------- | --------------------------------------------- |
| docs             | `.md` / 計画書 / HISTORY / INDEX / CHANGELOG など文書だけ | **自動**。§2                                  |
| lockfile         | package-lock / yarn.lock / pnpm-lock / Cargo.lock         | **自動**。§3 の再生成                         |
| generated        | dist/ build/ schema dump / 生成された型                   | **自動**。生成コマンドで作り直す              |
| formatting only  | 空白 / インデント / import 順だけが違う                   | **自動**。片側を採用してフォーマッタを通す    |
| logic            | コードの同じ箇所で、両側が別の振る舞いに変えている        | §4 の推奨案で解き、検証を通して報告する       |
| rename collision | 片側が rename、片側が edit                                | rename 先に edit を移せるなら自動、迷えば停止 |

`merge.conflictstyle = zdiff3` なら `||||||| base` で共通祖先が見え、両側の変更意図を base 起点で読める。

## 2. docs の conflict

- 両側が行や項目を**足した**だけなら、両方を残す。日付や番号の順があればそれに合わせて並べる。
- 同じ行を両側が**書き換えた**なら、main 側（後からマージされた方）の事実を残し、こちらの変更が新しい事実を足しているならそれを加える。どちらが新しいか読み取れないときだけ §4 と同じく停止する。
- 解いたファイルと、どちらを残したかを報告に 1 行ずつ書く。

## 3. lockfile と生成物

手動マージしない。片側を取って再生成する。main 側を取るときのフラグは、取り込み方で逆になる。`git merge origin/main` の途中なら `--theirs` が main 側で、`git rebase origin/main` の途中なら `--ours` が main 側になる。rebase は main の上に自分の commit を 1 つずつ積み直すので、HEAD が main 側にいるためである:

```bash
git checkout --theirs package-lock.json && npm install --package-lock-only && git add package-lock.json   # merge 中
git checkout --ours package-lock.json && npm install --package-lock-only && git add package-lock.json     # rebase 中
# yarn: yarn install / pnpm: pnpm install --lockfile-only / cargo: cargo generate-lockfile
```

生成物は、`.gitignore` に入れるべきなら入れて `git rm --cached`、そうでなければ生成コマンドで作り直してステージする。

## 4. logic の conflict（推奨案で解いて報告する）

自動で解いた分を先に片付け（§5）、残ったロジックの衝突は推奨マージで解く。§5 の検証を通してから、次の形で報告する。途中で止めて聞くのは、検証が通らないときと、どちらの意図を取るかが仕様の判断で、推奨を置いても成果物が無意味になりうるときだけにする（CLAUDE.md の「ユーザーは見ていない」）。

```markdown
## Conflict Analysis

自動で解いた: `docs/HISTORY.md`（docs、両側の追記を日付順に残した）/ `package-lock.json`（再生成）

### `path/to/file.ts`（logic）

**ours（HEAD: feat/x）の意図**: ...
**theirs（main）の意図**: ...
**推奨マージ**: <統合後のコード> / 理由: <副作用が無いか>
```

解き方に異論が出そうな点は、報告の後に AskUserQuestion でまとめて聞く（推奨を先頭に）。

## 5. 仕上げ

`git add <file>` を個別指定 → `git diff --check` でマーカーが残っていないか確認 → プロジェクトの検証（型・テスト。`session-verifier`）を通す → rebase 中なら `git rebase --continue`、merge 中なら `git commit` → push。push は `git-workflow` の自動化レベルに従う。

## 6. 中断

`git merge --abort` / `git rebase --abort` / `git cherry-pick --abort` で conflict 前の状態に戻る。

`rerere.enabled = true` なら同一 conflict の再発時に過去の解決が自動再適用される（`git rerere status` / `diff`）。
