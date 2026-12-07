---
name: merge-round
description: open な PR を事前確認して順に 1 本ずつ merge し、回を閉じて戻す地点を記録する。機械的に直せる衝突は一時 worktree で直し、残りの衝突と確認の赤は担当ごとの /goal にまとめる。worktree の中での merge、Issue の close、データベースへの反映には使わない。Triggers include "merge して", "まとめて merge", "PR を片付けて", "merge-round", "merge を戻したい".
---

# merge-round — open の PR を 1 回ぶんまとめて merge する

メインのチャットが、merge の条件を満たした PR をまとめて入れるときの手順です。merge してよい条件と、確認を取る種類の変更の元は `docs/development-flow.md` の「merge」です。このスキルは、条件を満たした PR を、衝突させずに決まった順で入れ、戻す地点を残します。「回」は、`plan` のあと `start` から `finish` までの 1 セットです。その間に merge する PR の一覧と記録を、`.git/merge-round/` に持ちます。

merge を止める hook（`merge-gate.mjs`）は、回の一覧にあり、`check` を通り、別の役の確認の記録がそろった PR の、決まった形の merge だけを確認なしで通します。hook が見るのは、機械で見られる記録だけです。`docs/development-flow.md` の merge の条件のうち、完了条件・画面の確認・範囲・戻し方は hook の外にあり、このスキルの手順と、回す人の判断で守ります。

積める荷物を全部積んでから、積めなかった荷物の送り主にまとめて連絡するやり方です。1 本 merge するたびに止まって聞くことはしません。

## 設定

スクリプトは、main の checkout にある `.claude/issue-workflow.md` の `## 設定値` を読みます。項目の説明と既定値は、issue-workflow の `references/profile-template.md` にあります。

| 項目 | merge-round での使い方 |
| --- | --- |
| `repo` | `gh` に渡すリポジトリです。無ければ止まります |
| `mergeMethod` | merge の方式です。選べる値と既定は `docs/development-flow.md` の「方式」にあります。無ければ止まります |
| `ciCommand` | あれば、PR を順に重ねた一時 worktree でこのコマンドを回して緑を決めます。無ければ GitHub の確認結果を見ます |
| `ciWorkflow` | main の確認結果を見るワークフローです。無ければ main の確認は見ず、確認の付かない PR も通します |
| `worktreeRoot` | 一時 worktree（`merge-verify`・`autofix-<n>`・`revert-<n>`）を作るフォルダです。手元の確認と、衝突の直しで使います |
| `recordBranchPattern` | 記録だけを運ぶブランチの名前です。最後に merge します |
| `harnessOnlyPaths` | 変わったファイルがすべて当たる PR は、Issue の番号が無くても merge の対象にします |
| `migrationPaths` | 当たるファイルを変える PR は見送ります。反映の順番を人が決めるためです |
| `approvalPaths` | 当たるファイルを変える PR は、merge の前に承認が要ります。核の既定の形と `migrationPaths` に足して読みます |
| `mechanicalFiles` | このファイルだけで衝突した PR は、メインのチャットが直します |
| `areaWorkspaces` | Issue のラベルから、衝突を直す担当の作業場所を引きます |

`repo` か `mergeMethod` が無いとき、スクリプトは推測せず、足りない項目の名前を表示して終了コード 12 で止まります。値の形が違う項目（`ciCommand`・`ciWorkflow`・`workspaceMapPath` のほかに `null` を書いた項目を含む）があるときも同じです。設定を足すまで回しません。`status` は読むだけで、足りない項目、知らない項目名（書き間違いかもしれないもの）、進行中の回と、PR ごとの確認の記録の有無を表示します。

## 前提

- main の checkout（ブランチは `main`）で動かします。worktree の中では、スクリプトも hook も merge を止めます。
- 最初に `git pull --ff-only` を打ちます。手元に変更があって pull できないときは、その変更を報告して止まります。ただし、止めた変更が外した記録（判定役の `claude/skills/code-review/references/calibration.md` と、コードを書く役の `claude/skills/session-verifier/references/engineer-misses.md`）か、報告書の索引の一覧表の写し（作り方は html-report スキルの「索引への登録」の節）だけで、同じ中身が `origin/main` に入っているときは、`git checkout -- <そのファイル>` で捨ててから pull し直します。報告書の保存先（html-report スキルの「保存先」の節）に置いた未追跡の報告書の HTML で、同じパスのファイルが `origin/main` に入っているものも、そのファイルを消してから pull し直します。どれも、別の PR に写して main に入れる運用のファイルだからです。同じ中身かどうかは、`git fetch` のあとに 未追跡のファイルなら `git show origin/main:<パス> | git diff --no-index --ignore-cr-at-eol - <手元のファイル>`、変更なら `git diff --ignore-cr-at-eol origin/main -- <パス>` を打ち、出力が空で終了コードが 0 になることで確かめます。改行の違いだけの差を無視するためです。終了コードも見るのは、コマンドの失敗を「差分なし」と取り違えないためです。
- スクリプトは GitHub に書き込みません。merge のコマンドは Claude Code が 1 本ずつ打ちます。
- スクリプトは `node ~/.claude/skills/merge-round/scripts/merge-round.mjs <副コマンド>` で動かします。
- 手元の確認（`ciCommand`）は重いです。組み合わせを 1 回回すと、依存の入れ直しから始まることがあります。赤が出ると PR を 1 本ずつ回し直すので、さらに時間が延びます。ログは `.git/merge-round/verify/` に残ります。

## 手順

### 1. 事前確認と順番

```bash
node ~/.claude/skills/merge-round/scripts/merge-round.mjs plan
```

plan は、下書き・`merge:hold`・外のリポジトリ（fork）から来た PR・形に合わないブランチ名・データベースの構造の変更・Issue の読めなさ・`status:frozen`・作業場所の未コミットなどで見送りを決めます。`ciCommand` は PR のコードを手元で動かすので、fork から来た PR は回に入れません。ブランチ名は英数字と `.` `_` `/` `-` だけを通します。指示文とコマンドに貼るためです。次に `git merge-tree` で main と衝突する PR を「直してもらう」にします。確認は、`ciCommand` があれば残りを順に重ねて回します。全部緑なら、その組み合わせの tree と各 PR の head を記録します。赤なら 1 本ずつ回し直し、赤い PR を「直してもらう」に回して、通った PR だけでもう一度回します。`ciCommand` が無ければ、PR ごとの GitHub の確認結果で決めます。

表の「判定」は次の 3 つです。

| 判定 | 当たる PR |
| --- | --- |
| merge | main と衝突せず、確認が緑で、作業場所の手元と PR の先頭が一致し、依存先が main に着地済みか今回の回で先に merge される |
| 直してもらう | main と衝突している、ほかの PR と重ねると衝突する、または確認が赤い |
| 今回は見送り | 下書き / `merge:hold` / fork から来た / ブランチ名が形に合わない / データベースの構造の変更を含む / Issue の番号が無い / Issue が `status:frozen` / 確認が実行中か走っていない / 作業場所に未コミットの変更がある / 依存先が未着地 / 組み合わせ全体が赤 |

PR が片付ける Issue は、題と本文の `Closes #n`・`Fixes #n`・`Resolves #n`・`Refs #n` と、ブランチ名の末尾の番号（`feat/search-822` の 822）から読みます。記録のブランチの番号は読みません。依存は Issue 本文の「依存する作業: #n」の行と、「## 依存」「### 依存する作業」の節から読みます。節の中の「関連」より後ろは、待つ相手に数えません。依存の番号が merge 済みの PR そのものなら、その PR を merge した commit が `origin/main` に入っているかで決めます。Issue の番号なら、それを `Closes` や `Refs` に書いた merge 済みの PR で決めます。open の PR の番号は未着地のままです。

`harnessOnlyPaths` だけを変える PR は、Issue の番号が無くても merge にできます。Issue が無い分、依存は PR 本文の「依存する作業」の行から読みます。

順番は、依存の前後を守ったうえで、Issue の要らない変更を最初に、実装と revert を次に、記録のブランチを最後にします。Issue の要らない変更を先にするのは、後の merge が直した hook とスクリプトで進むようにするためです。同じ段の中では、ほかの PR と同じファイルを触る数が少ない PR から、古い PR から並べます。衝突しない PR を先に積み、衝突しうる PR を後ろに寄せるためです。

main の確認が赤いと、plan は終了コード 3 で止まり、revert の PR（`revert/` で始まるブランチ）だけを merge にします。下の「main が赤いとき」に進みます。支払いのロックで Actions が止まっているときは、赤に数えません。

### 2. 回を始める

```bash
node ~/.claude/skills/merge-round/scripts/merge-round.mjs start
```

plan の「merge」の PR を、今回の一覧として `.git/merge-round/active.json` に書きます。PR ごとの head・戻る地点（この回の前の main の commit）・手元で確かめた tree も書きます。最後に、この回で打つ merge のコマンドの形を表示します。次の場合は断るので、plan からやり直します。

- plan が 30 分より古い
- plan の後に main が進んだ、または設定の `repo` か `mergeMethod` が変わった
- 手元の確認の組み合わせが緑でない、または一覧と確かめた組み合わせが違う
- main の確認が赤いのに、revert 以外の PR が一覧にある

### 3. 1 本ずつ merge する

merge の条件には、確かめる役による別の目での確認で、直さないと通せない指摘が 0 件であることも入ります。その確認の結果を受けたメインのチャットか仕上げ役が、PR ごとに `node ~/.claude/skills/merge-round/scripts/merge-round.mjs review <n> --blocking <直さないと通せない指摘の数>` で記録を書きます。メインのチャットは、確かめる役が読んだ commit を `--head` に渡します。確認の記録が無い PR は、確かめる役（role-qa）を起動して確かめてから `review` を書きます。`--head <oid>` を省くと、その PR のいまの head を `gh` で引きますが、それは確かめた commit と同じとは限りません。指摘が残っていても、その数を書きます。hook は、回が記録した head を見た記録で、数が 0 の PR だけを通します。確認のあとに push された PR は head が変わるので、確認し直してから書き直します。記録は回が始まる前でも書けます。`status` が、回の PR ごとに記録の有無を表示します。

順番どおりに、PR ごとに次の 2 つを続けて打ちます。`<repo>` と `<mergeMethod>` は設定の値で、`<head>` は回が確かめた PR の head の 40 桁です。`check` が、値を埋めた形を表示します。

```bash
node ~/.claude/skills/merge-round/scripts/merge-round.mjs check <n>
gh pr merge <n> -R <repo> --<mergeMethod> --match-head-commit <head>
```

merge のコマンドは `check` が表示した形で、`check` の直後に単独で打ちます。`&&` でつなぐ、`--admin` を付ける、`--delete-branch` を付ける、`--match-head-commit` を省くか別の head にすると、形が合わないので hook が止めます。`--match-head-commit` は、`check` のあとに push された PR を GitHub の側で断らせるためです。ブランチを消さないのは、担当の作業場所がそのブランチを開いたままのことがあるからです。

承認が要るファイルの形（秘密の情報、`.claude/settings.json` と hook、`.claude/issue-workflow.md`、`.claude/agents/` と `.github/workflows/` の下、`migrationPaths` と `approvalPaths`）を変える PR は、記録がそろっても確認なしでは通りません。メインのチャットが打つと、hook が確認（ask）を出し、こうだいさんがその場で決めます。仕上げ役（エージェント）が打つと、hook がいつも止めます。

`check` は、確かめたときの head と今の head が同じかを見ます。GitHub の確認結果を見る回では、確認が通っているかも見ます。終了コードで次を決めます。

| 終了コード | 意味 | 次 |
| --- | --- | --- |
| 0 | merge できる | merge のコマンドを打つ |
| 3 | 前の merge で main と衝突した | 飛ばす。手順 4 で指示文になる |
| 4 | mergeable が 60 秒たっても決まらない | 飛ばす |
| 5 | 確かめた後に push された | 飛ばす。次の回で確かめ直す |
| 11 | GitHub の確認が通っていない | 飛ばす。手順 4 で指示文になる |
| 12 | 設定が足りないか読めない | 回を続けず、表示された項目を報告する |
| それ以外 | close 済み・`merge:hold`・下書き・merge 済み・スクリプトの失敗 | 飛ばす。理由を報告に書く |

0 以外はすべて飛ばします。hook は、`check` が 0 を返し、確認の記録がそろった PR しか通さないので、`check` か `review` を省いて merge すると止まります。merge のコマンドが失敗したら、その出力を報告に書いて次の PR に進みます。

### 4. 衝突と確認の赤を振り分ける

`fixes` の前に、issue-workflow が作った worktree（フォルダ名は設定の `worktreeName` の形）のうち、PR が open のものを `git -C <main の checkout> worktree remove <worktreeRoot>/<フォルダ名>` で外します。ブランチは origin に残ります。スクリプトは main の checkout の外にある worktree をすべて担当の作業場所に数えるので、残すと、だれもいない worktree 宛てに `/goal` が出て、自分で直す衝突も「作業場所が開いている」で止まるからです。外す前に確かめるものは、プロジェクトの `.claude/issue-workflow.md` の「実行のあと」に従います。

```bash
node ~/.claude/skills/merge-round/scripts/merge-round.mjs fixes
```

`fixes` は plan が決めた「直してもらう」を 2 つに分けます。plan の結果を読むだけで、確認は回し直しません。plan が古いときは先に plan を回します。

- **メインのチャットが直す。** 衝突が `mechanicalFiles` のファイルだけで、確認は赤くなく、どの作業場所もそのブランチを開いていない PR です。下の「機械的な衝突を自分で直す」で直します。
- **担当に直してもらう。** それ以外です。下の「担当に直してもらう」の指示文になります。

作業場所がブランチを開いている PR をメインのチャットが直さないのは、同じブランチに書き手が 2 人いると、作業場所の手元と push がずれるからです。

#### 機械的な衝突を自分で直す

PR ごとに一時 worktree を作り、main を merge して衝突を出します。

```bash
node ~/.claude/skills/merge-round/scripts/merge-round.mjs autofix-start <n>
```

出力の「サブエージェントへの指示」をそのまま Agent ツールに渡し、`model: sonnet` で起動します。複数あれば 1 メッセージで並べて起動します。サブエージェントは衝突を解いて merge の commit まで作り、push はしません。

サブエージェントが終わったら、PR ごとに確かめて push します。

```bash
node ~/.claude/skills/merge-round/scripts/merge-round.mjs autofix-push <n>
```

`autofix-push` は次をすべて確かめてから、PR のブランチへ fast-forward で push し、一時 worktree を消します。1 つでも外れたら push せずに止まります。

- HEAD が「PR の先頭に、そのときの main を merge した commit」になっている
- 自動の merge の結果と比べて、変わったのが衝突したファイルだけ
- 衝突の印が残っておらず、JSON が読める
- 作業の間に担当が push しておらず、ブランチを開いてもいない

止まったときと、サブエージェントが「判断できない」と返したときは、`autofix-abort <n>` で片付けて、もう一度 `plan` と `fixes` を打ちます。`autofix-abort` はその PR の先頭を覚えておくので、同じ先頭のあいだ `fixes` はその PR を担当への指示文に回します。

push した PR は確認が走り直すので、次の回の plan で確かめ直します。

#### 担当に直してもらう

PR のブランチを開いている作業場所（無ければ記録のブランチの名前か、Issue のラベルから `areaWorkspaces` で決めた作業場所）ごとに、1 本の `/goal` にまとめます。出力はそのまま報告に貼ります。モデルは衝突したファイルと赤い確認で決まり、出力にモデルの別名と `/model` のコマンドが付きます。

- `haiku`: 衝突が文書（`.md`）と lockfile だけ
- `sonnet`: 衝突が JSON とテストに収まる
- `opus`: それ以外のコードが衝突している、または確認が赤い

指示文の確認は、`ciCommand` があればそのコマンド、無ければプロジェクトの `## 全体確認` の手順です。前回と同じ head の PR には「前回と同じ指示」と付くので、担当がまだ直していないと分かります。担当が別のブランチで作業中なら、いまの `/goal` が終わってから貼るよう注意が付きます。宛先が決まらない PR は、メインのチャットが直すか、一時 worktree のサブエージェントに任せます。

### 5. 回を閉じる

```bash
node ~/.claude/skills/merge-round/scripts/merge-round.mjs finish
```

merge した PR と、merge でできた commit を新しい順に表示し、`.git/merge-round/rounds/<回の ID>.json` に残します。手元で確かめた回で全部 merge できたときは、main の tree が確かめた tree と一致するかも表示します。一致しなければ、merge の途中で main が動いたか、merge の結果が確認と違います。次の回の前に確かめます。

### 6. 報告

次の順で書きます。merge したものの書き方の元は、`docs/development-flow.md` の「merge のあとの報告」です。

1. merge した PR の表（PR の番号と題・merge でできた commit の先頭 8 文字）と、merge の条件ごとの証拠、戻る地点の commit、手元で確かめた tree の先頭 8 文字
2. メインのチャットが直して push した PR（解いたファイルと、どちらを残したか）と、直せずに担当へ回した PR
3. `fixes` の担当宛ての出力（作業場所ごとの `/goal`、モデル、停止の条件）
4. 見送った PR と理由
5. merge 後に残る作業: 実ブラウザでの確認、Issue の close（`Closes #n` なら merge で閉じる）、データベースの構造の変更を含む PR の反映の順番、merge 済みのブランチと worktree の片付け（`finished-work`）

担当が直し終えたら、もう一度このスキルを回します。2 回目以降も手順は同じです。

## work-finishers が回すとき

issue-workflow の実行では、仕上げ役の `work-finishers` がこのスキルを回すことがあります。手順は上と同じで、違うのは次の点だけです。

- 回すのは、その実行で merge まで回すと決まったときだけです。確認を取る種類の変更（`docs/development-flow.md` の「条件を満たしても確認を取る種類」）のうち、hook が見分けるのはファイルの形だけです。「大きな削除」や「本番への配布」のような種類は、issue-workflow が Issue を読んで merge を回さないと決める判断に頼っています。
- 承認が要るファイルの形を含む PR は、work-finishers には merge できません。hook がいつも止めるので、飛ばして報告に書きます。その PR は、メインのチャットがあとで merge-round を回し、hook の確認（ask）でこうだいさんが決めます。
- エージェントは `.git/merge-round/` の下に触りません。Bash でも Write・Edit でも、hook が止めます。使える副コマンドは `plan`・`start`・`check`・`review`・`fixes`・`finish`・`status`・`autofix-start`・`autofix-push`・`autofix-abort` だけで、`node` から直接（前に環境変数の代入や包むコマンドを付けずに）呼びます。
- 確認の記録は、issue-workflow の台本がプロンプトに書いた `review` のコマンドを、回の前にそのまま打って書きます。台本は、確かめる役が読んだ commit を `--head` に入れています。指摘の数と commit を変えず、コマンドが書かれていない PR の記録は書きません。
- 回の対象は、その実行が開いた PR だけにします。`plan --only <その実行の PR 番号をカンマで>` で始めます。
- 機械的な衝突は、`autofix-start` の出力を Agent に渡さず、一時 worktree の中で自分で解きます。サブエージェントはサブエージェントを起動できないためです。解き方と確かめ方は出力の指示のとおりにし、終わったら `autofix-push` を打ちます。
- merge のコマンドに hook が ask か deny を返したら、その PR は飛ばして報告に書きます。打ち直さず、形を変えるなどの回り道もしません。
- 「こうだいさんに聞く」と書いてある判断（main が赤いときに revert するかなど）は、自分で決めません。止まって報告に書きます。

## 止める・戻す

### merge の前に止める

- 特定の PR を外すときは、`gh pr edit <n> -R <repo> --add-label merge:hold` を打ちます。plan は見送りにし、回の途中なら `check` が終了コード 8 で飛ばします。ラベルが無ければ、最初に `gh label create merge:hold -R <repo>` で作ります。
- 回ごと止めるときは、残りの PR を merge せずに `finish` を打ちます。merge 済みの分はそのまま残ります。

### merge した後に戻す

main を書き換えません（`reset --hard` と force push はしない）。revert の PR を作り、それもこの回の手順で merge します。

1. 戻す commit を決めます。1 本なら `finish` の表か `gh pr view <n> --json mergeCommit` の commit です。回ごとなら `.git/merge-round/rounds/<回の ID>.json` の `merged` を新しい順に並べます。
2. 一時 worktree で revert します。`mergeMethod` が `merge` のときは、親を 2 つ持つ commit を戻すので `-m 1` を付けます。

   ```bash
   git fetch origin
   git worktree add <worktreeRoot>/revert-<n> -b revert/pr-<n> origin/main
   cd <worktreeRoot>/revert-<n>
   echo revert/pr-<n> > .claude/comm/.session-branch
   git revert --no-edit [-m 1] <新しい commit> <その次> ...
   git push -u origin revert/pr-<n>
   gh pr create -R <repo> --title "revert: <元の題> (#<n>)" --body "Reverts #<n>. Refs #<Issue>"
   ```

3. main の checkout に戻り、`plan --only <revert の PR>` → `start` → `check` → merge のコマンド → `finish` で merge します。
4. 回ごと戻したときは、`git fetch origin` のあと `git diff <戻る地点> origin/main --stat` を打ちます。差分が空か、戻した回より後に merge した PR の分だけになっているかを確かめます。
5. 元の PR が `Closes #n` で Issue を閉じていたら、Issue を reopen して戻した理由をコメントします。`Refs` なら Issue は open のままなので、理由だけをコメントします。直した PR は issue-workflow の次の回で出し直します。
6. 戻した PR を role-qa が通していたかを、PR の本文の別の目での確認の欄か `.git/merge-round/reviews/<戻した PR の番号>.json`（blocking が 0 の記録）で確かめます。通していれば、role-qa の見逃しとして、外した判定の記録に 1 件書き足します。書き足し先は claude-dotfiles の main のチェックアウトの `claude/skills/code-review/references/calibration.md`（`~/.claude/skills` のリンク先）で、1 件の書き方はそのファイルに従います。書き足した変更は、次の claude-dotfiles の PR に写して入れます。

`migrationPaths` に当たる PR は revert しません。反映済みのデータベースの構造の変更は中身を変えず、戻す変更を新しく足します。反映はこうだいさんの作業のままです。

### main が赤いとき

`plan` が終了コード 3 で止まります。`gh run view <run の URL>` で落ちたステップを見て、直近の回の PR のどれが原因かを決めます。原因の PR を上の手順で revert するか、原因を Issue に起票して直します。どちらにするかは、こうだいさんに聞きます（推奨は revert）。main が緑に戻るまで、新しい回を始めません。

支払いのロックは「赤」ではありません。`plan` は支払いの文言か「どのステップも始まっていない」を見て判定し、ロックなら赤に数えません。判定は経験則なので、表示が違うと感じたら `gh run view <run の URL>` で確かめます。

手元の確認で全部の PR が 1 本ずつでも赤くなったときも、plan は終了コード 3 で止まります。main 自身が手元で赤い疑いがあるので、main で `ciCommand` を回して確かめます。

## 安全則

- worktree の中では使いません。worktree からの merge は hook が止めます。
- 回を始めるのは、メインのチャットと、issue-workflow の実行で merge まで回すと決まった work-finishers だけです。定時の実行と無人のループには載せません。
- Issue の close とデータベースへの反映は、このスキルで行いません（`Closes #n` による自動の close は除く）。
- 回の一覧にない PR を merge したくなったら、plan からやり直して一覧に入れます。hook に止められた merge を、コマンドの形を変えたり別の経路（`gh api`・別のシェル・別のリポジトリへの `cd`）を使ったりして通しません。
- hook は、指示を取り違えたエージェントを止める柵で、悪意のある人を止める鍵ではありません。スクリプトに書いてから実行する形や `node -e`・`python -c` の中身は hook から見えないので、この安全則を守ることが前提です。
- `gh api` で PR を merge する形（GET の読み取りは除く）は、だれが打っても hook が止めます。エージェントの既定のブランチへの push と、`gh api` での既定のブランチへの書き込み（ref の更新・ファイルの書き込み・merges）も止めます。メインのチャットの `git push origin main` は hook では扱わず、GitHub のブランチの保護に任せます。
- メインのチャットが担当の PR のブランチへ push するのは `autofix-push` だけにします。fast-forward だけで、force push はしません。作業場所が開いているブランチには push しません。
- 一時 worktree（`merge-verify` と `autofix-<n>`）は、担当の作業場所に数えません。中身を手で編集しません。

## Gotchas

- 確かめた結果は、その時点の main と head に対してだけ正しいです。plan の後に main が進んだら、`start` は断ります。
- GitHub の `mergeable` は、merge の直後しばらく `UNKNOWN` になります。plan は手元の `git merge-tree` で衝突を決め、`check` だけが GitHub の値を最大 60 秒待ちます。
- commit をまとめ直す方式で merge したブランチは、`git log` や `git cherry` で未マージに見えます。merge 済みの判定は `gh pr view` の state で行います。
- 状態は `.git/merge-round/` にあり、commit されません。回は 2 時間で切れ、切れた後の merge は hook が止めます。
- hook は設定を、セッションのリポジトリの main の checkout から読みます。設定の無いリポジトリへ `cd` しても、worktree の中の設定の写しを書き換えても、判定は外れません。main の checkout の設定ファイルを消しても、HEAD が追跡していれば「設定が読めない」として止めます。
- 以前の版の承認の印（`.git/merge-round/finisher-approved.json`）が残っていても、hook は読みません。害はないので、メインのチャットが気づいたら消してかまいません。
- settings.json には merge のコマンドの allow も ask も置きません。ask を置くと hook の allow が効かず（Claude Code 本体の仕様）、allow を置くと hook が落ちたときに素通りするためです。
- GitHub の確認結果を見る回で `ciWorkflow` が無いと、確認が 1 つも付いていない PR を緑とみなします。PR に確認を走らせているリポジトリでは、`ciWorkflow` を書きます。
