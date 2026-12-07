---
name: worktree-policy
description: 担当ごとの作業場所（リポジトリの外の worktree）とリポジトリの中の worktree の置き場・作り方・ブランチの切り替え・merge 済みの判定を決め、着手前と PR 前にほかの作業との重なりを scope-overlap.mjs で調べる。commit と PR は git-workflow、片付けは finished-work。Triggers include "worktree", "作業場所", "ブランチ切替", "main を取り込む", "重なり", "scope-overlap".
---

# worktree-policy — 作業場所の置き場と、並列の作業の重なりの確認

worktree（同じリポジトリを別のフォルダに展開した作業場所）の置き場と扱いを決めます。commit・push・PR のコマンドは `git-workflow` スキル、merge の条件と方式は `docs/development-flow.md` の「merge」が元です。merge が済んだ作業場所をまとめて消すときは、`finished-work` スキルを使います。

プロジェクトごとの値は、`.claude/issue-workflow.md` の `## 設定値` から読みます。使う項目は `mainCheckout`・`worktreeRoot`・`workspaceMapPath`・`recordBranchPattern` です。項目の説明は、`issue-workflow` スキルの `references/profile-template.md` にあります。相対パスで書いた値は、`node ~/.claude/skills/issue-workflow/scripts/profile.mjs` が絶対パスにして出します。

## 置き場は 2 種類あります

| 置き場 | 場所 | だれが作るか | 使い方 |
| --- | --- | --- | --- |
| 担当ごとの作業場所 | 設定の `worktreeRoot` の下で、リポジトリの外にあります。 | メインのチャットか人が作ります。`issue-workflow` が Issue ごとに作る worktree と、`merge-round` が衝突を直すために作る worktree も、同じ下に置きます。 | 担当ごとの作業場所は、1 つのチャットが使い続け、ブランチを Issue ごとに切り替えます。スクリプトが作った worktree は、そのスクリプトが片付けます。 |
| リポジトリの中の worktree | リポジトリの中の `.claude/worktrees/<名前>` です。 | Claude Code 本体（Workflow と `claude --worktree`）が作ります。依頼 1 件を進めるときも、ここに作ります。 | 作業が終わったら消します。長く使う作業場所にはしません。 |

- **担当ごとの作業場所は、リポジトリの外に置きます。** worktree を一覧するツールの中に、`.gitignore` で無視したパスの worktree を一覧から外すもの（Orca ADE）があるためです。リポジトリの中に置くと、そのツールから見えなくなります。
- **リポジトリの中の worktree の置き場は、`.gitignore` に入れます。** プロジェクトの `.gitignore` に `.claude/worktrees/` の行が無いと、main checkout の `git status` にその worktree が出ます。
- **main checkout（設定の `mainCheckout`）は main だけにします。** main checkout でほかのブランチに切り替えず、ブランチの作業は作業場所で進めます。main checkout で別のブランチへの切り替えを頼まれたら、止まって、作業場所を作る手順へ案内します。同じブランチは、2 つの worktree で同時に checkout できません。

## 担当ごとの作業場所を作る

パスは必ず絶対パスで書きます。`git worktree add` は相対パスを今いるフォルダから解くので、リポジトリの直下で打つとリポジトリの中に worktree ができます。作業場所の中で打つと、さらにその中にできます。作ったら、`git worktree list` でフルパスを確かめます。

```bash
git worktree add <worktreeRoot の絶対パス>/<名前> -b <branch> origin/main
cd <worktreeRoot の絶対パス>/<名前>
echo <名前> > .claude/comm/.session-name         # 作業場所の宣言のファイルを使うプロジェクトだけ
echo <branch> > .claude/comm/.session-branch
npm install                                      # 依存の準備。node_modules は worktree の間で共有できない
```

作業場所の宣言のファイル（`.session-name` と `.session-branch`）の置き場は、この節が元です。ほかのスキル（`task-tracker` など）は、この節を指します。置き場は上の `.claude/comm/` に決まっていて、設定の `trackerDir`（作業の記録のフォルダ）を変えても動きません。`~/.claude/hooks/` の hook と `merge-round` が、この場所を決め打ちで読むためです。宣言のファイルをプロジェクトの hook が読むときは、省きません。`.session-name` の無い linked worktree では、hook が merge を止め、設定の `issueCreation` が `main-only` なら起票も止めます。作業の記録をチャットごとに分けるプロジェクトでは、セッションの最初にも警告が出ます。worktree を一覧するツールの画面から作った作業場所は、このファイルを書かないので、Claude Code を起動する前に手で書きます。

## ブランチを切り替える

1 つの作業場所が複数の Issue を順に受け持つので、Issue ごとにブランチを切り直します。merge が済んだブランチを使い回すと、履歴が絡みます。

```bash
git checkout -b <branch> origin/main
echo <branch> > .claude/comm/.session-branch     # 宣言のファイルを使うプロジェクトでは省かない
```

- **`.session-branch` は、作業中のブランチの名前に毎回書き換えます。** 宣言と実際がずれると、検査が決まりの違反と誤って判定します。
- **最初の push は `git push -u origin <branch>` と書きます。** `origin/main` から切ったブランチは upstream が `origin/main` のまま残り、引数なしの `git push` が失敗するためです。出力を `tail` などへパイプすると失敗が隠れるので、パイプしたときは `${PIPESTATUS[0]}` を見ます。
- **同じファイルを続けて直す PR は積みます。** 2 本目のブランチを、merge 待ちの 1 本目から切ります。どちらも main から切ると、1 本目が入った時点で 2 本目が必ず衝突するためです。PR の宛先と入れ方は、`docs/development-flow.md` の「merge」と `git-workflow` スキルに従います。触るファイルが重ならない PR は積まず、`origin/main` から切ります。

## 着手の前に main を取り込む

セッションの開始時と着手の前に、2 段で取り込みます。

1. `git pull --ff-only` で、自分のブランチを origin に合わせます。履歴が割れていたら止まります。
2. `git fetch origin && git merge origin/main --no-edit` で、main の差分を取り込みます。

ブランチの作業では、2 段目を `pull --ff-only` で代えられません。fast-forward が成り立たず、必ず失敗するためです。判断に迷う衝突は自動で解かずに止まり、メインのチャットに報告します。main checkout は 1 段目だけで足ります。

## ほかの作業とのファイルの重なりを調べる

着手の前と、最初の push と PR の前に、`scripts/scope-overlap.mjs` を打ちます。並列で出した PR の衝突は、動いているほかの PR か作業場所が同じファイルを触ることから起きるためです。担当が違っても、同じ担当の別のブランチでも同じです。スクリプトは、open な PR の変更ファイル、ほかの作業場所の未 commit の変更、PR の無いブランチの commit 済みの変更と突き合わせます。読むだけで、GitHub と git には書きません。

```bash
S=~/.claude/skills/worktree-policy/scripts/scope-overlap.mjs
node $S --paths "<glob>,<glob>"   # 着手の前。Issue の Scope の glob を渡す
node $S                           # 最初の push と PR の前。この作業場所のブランチを調べる
node $S --branch <branch>         # 別の作業場所のブランチ。担当の区分は、そのブランチを持つ作業場所から決まる
node $S --issues <file.json>      # Issue 同士と、動いている作業を突き合わせる（{"#12": ["src/a/**"], ...}）
node $S --check-map               # 対応表の glob が、今の tree のファイルに当たるかを確かめる
```

`--scope-plan <計画書>` を足すと、計画書の `## Scope` のコードブロックの外のファイルを BLOCK にします。`--json` を足すと、`{ self: { branch, lane, files }, findings: [{ level, kind, file, with, detail, issue? }], unchecked, notes, blocked, warned }` の形で出します。設定が足りないときは `{ error, missing, settings, blocked: null }` です。

| 終了コード | 意味 | すること |
| --- | --- | --- |
| 0 | BLOCK はありません。WARN は残りえます。 | WARN が残ったら、PR の前にブランチを指定して調べ直します。 |
| 1 | BLOCK が 1 件以上あります。 | 着手しません。先行の PR の merge を待つか、メインのチャットに知らせます。 |
| 2 | 引数が誤っています。 | 引数を直します。 |
| 3 | 未確認です。PR か作業場所の一覧が取れませんでした。 | 重なりなしと読みません。gh の認証かネットワークを直して打ち直します。 |
| 4 | 設定が足りません。 | 出力の「足りない項目」を設定に足します。足すまでは、Issue の Scope 欄のパスを手で突き合わせます。 |

対応表（担当ごとの作業場所と触るファイルの表）は、設定の `workspaceMapPath` が指すファイルです。値はプロジェクトに置き、このスキルにはパスを写しません。形は `references/workspace-map.md` にあります。

- **同じファイルを触る変更は、1 度に 1 本だけ動かします。** 後ろのブランチは、前の PR の merge のあとに origin/main から切るか、上の決まりで積みます。
- **同じ計画書から分けた作業は、触るファイルが交わるなら依存に入れて直列にします。** 互いに独立に見えても、同じ土台のファイルを書き換える作業を並列に配ると、全部が同じ場所で衝突します。
- **持ち分の無い横断の作業場所は、同じファイルの検査だけが頼りです。** 担当の区分の外の報告が出ないので、着手の前と毎回の PR の前に打ちます。
- **追記型の共有ファイルは、merge-tree の結果で決めます。** 翻訳の表や index.ts への追記は、別の場所なら多くは自動で合流します。隣り合う追記と、オブジェクトの末尾への追記は衝突します。ブランチを指定した検査は merge-tree（git が手元で merge を試す機能）の結果で BLOCK か INFO を決め、`--paths` のように commit の無い検査は WARN（未確認）を出します。
- **作り直す生成物は、手で合流させません。** merge のあとに作り直します。

## 記録だけを運ぶブランチ

作業の記録（`task-tracker` が書くファイル。置き場は設定の `trackerDir` で、読み方は `task-tracker` の「記録の置き場」）の更新は、実装のブランチに載せません。1 つの作業場所が複数のブランチを並行させると、各ブランチが同じファイルの同じ位置へ追記し、必ず衝突するためです。記録は、設定の `recordBranchPattern` の形の専用ブランチ（既定は `chore/tracker-<名前>-YYYYMMDD`）に 1 commit でまとめ、PR の本文に作業の要約を書きます。同じ日に 2 本目が要るときは、末尾に `-2`・`-3` を付けます。merge した枝の名前は手元と origin に残り、同じ名前を作り直せないためです。

## merge 済みかを git の差分で判定しない

commit を作り直して merge したブランチ（複数の commit を 1 つにまとめる方式など）は、`git diff origin/main <branch>`・`git log origin/main..<branch>`・`git cherry` のどれでも「未 merge」に見えます。中身は main にあっても、commit と patch-id が一致しないためです。判定は `gh pr list --state all --json number,state,headRefName` の state で行います。差分で確かめたいときは、`git merge-tree --write-tree origin/main <branch>` の結果の tree を main と比べます。衝突の印が差分に混ざるので、中身まで確かめます。追加だけで削除の無い差分は、印の分を疑います。

## 作業場所を消す

1 つずつ消す条件は `git-workflow` スキルの worktree の節、まとめて消す手順は `finished-work` スキルに従います。ここには、消すときに起きることだけを書きます。

- **消す前に、git で追跡しないファイルが残っていないかを確かめます。** 申し送りなどの追跡しないファイルを、`git worktree remove` が黙って消すためです。
- **Windows では、`git worktree remove` が `Permission denied` で失敗することがあります。** `node_modules` などをプロセスが掴んでいるためです。このとき git の登録だけが外れてフォルダが残るので、`git worktree list` に出ないフォルダを手で消します。掴んでいるのがエディタのターミナルなら、閉じてから消します。

## dev server と実ブラウザの確認は main checkout で行う

dev server と実ブラウザの確認は、main checkout で 1 度に 1 本だけ動かします。複数の作業場所で localhost を立てるとポートがずれ、どの画面がどの変更かが分からなくなるためです。各作業場所は、ビルドと型の検査とテストまでを受け持ちます。例外は `work-finishers` の画面の確認で、決まったポートで 1 本だけ立て、終わったら止めます。

## Issue の配り方

起票と宛先のラベルは `issue-dispatch` スキル、Issue の並列の実装は `issue-workflow` スキルに従います。
