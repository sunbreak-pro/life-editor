---
name: issue-workflow
description: open な GitHub Issue から重ならない数件を選び、Workflow で並列に実装する。全体確認を通ったものは work-finishers が PR・画面の確認・merge の条件を満たした PR の merge-round まで運ぶ。設定は `.claude/issue-workflow.md`。起票には使わない。Triggers include "Issue を進めて", "並列で実装して", "Workflow で配って", "まとめて片付けて", "次どれやる", "issue-workflow".
---

# issue-workflow — Issue を選び、Workflow で並列に実装して PR にする

open な Issue から、互いに触るファイルが重ならないものを選びます。選んだ Issue は、1 つのセッションから Workflow（台本を書いて複数のエージェントを動かす機能）で並列に実装します。全体確認（CI と同じ手順を手元で回すこと）は、実装がすべて終わっていて、メモリが空いていれば同時に 2 本まで回します。大きい Issue は、計画役が部分に分けて、複数の実装役に同時に書かせることもできます。

全体確認を通ったブランチは、仕上げ役の `work-finishers` エージェントが引き取ります。push して PR を開き、画面に見える変更なら、空きメモリに余裕があるときに実ブラウザで確かめます。設定ファイル（`.claude/issue-workflow.md`）に `## 仕上げ` がある回は、最後に、merge の条件を満たした PR だけで merge-round を回します。条件の元は `docs/development-flow.md` の「merge」です。

Issue ごとに Orca でセッションを開く形をやめたのは、メモリのためです。セッションは 1 本ごとに待機中のメモリを使い、全体確認が何本も重なると PC のメモリが足りなくなります。サブエージェントは呼び出したセッションと同じプロセスの中で動くので、体数を増やしても待機中のメモリはほとんど増えません。測った記録は、dotfiles の `claude/docs/reports/` にある「メモリと並列セッション」の報告書です。

料理にたとえると、料理長 1 人が見習いに下ごしらえを並行で任せ、火を使う仕上げは 2 口のコンロで回す形です。ガスの元栓（メモリ）が細いときは、1 口だけを使います。焼き上がった皿から、配膳係（work-finishers）が順に盛り付けて運びます。味見（画面の確認）は、コンロの火が弱まって手が空いたときにします。

## 前提

- この流れが通る検証・PR・merge の決まりは、`docs/development-flow.md` が元です。台本の全体確認が検証の 2 回目に当たり、別の目での確認は台本が `role-qa` を起こして行います。
- このスキルは、メインのセッションで使います。Workflow はメインのセッションしか起動できないため、エージェントではなくスキルにしています。
- セッションは、対象のプロジェクトの main checkout で開きます。main checkout のブランチは切り替えません。
- プロジェクトに `.claude/issue-workflow.md` がなければ、止まって `references/profile-template.md` から作るよう伝えます。
- 起票は `issue-dispatch` スキルが受け持ちます。このスキルは起票しません。
- merge は、`merge-round` スキル（`~/.claude/skills/merge-round/`）の手順で行います。merge してよい条件の元は、`docs/development-flow.md` の「merge」です。work-finishers が回の最後に、その回が開いた PR のうち条件を満たしたものに絞って回します。承認を取る種類の変更（核の決まり、戻せない操作、秘密の情報と権限の設定）を含む Issue がある回は、台本の `merge` を `false` にして、PR で止めます。
- 別に merge-round の回が進んでいる間は、このスキルを起動しません。merge の許可が出ている間に実装役が動くと、hook が merge を止めないためです。
- 実装役・確認役・直し役が push・merge・起票をしない決まりは、台本がプロンプトに書いてエージェント自身に守らせます。hook は、Workflow のエージェントが worktree で打つコマンドを守りきれないためです。merge を止める hook（`bash-guards.mjs` から呼ぶ merge の判定）は、サブエージェントのうち `work-finishers` だけを、merge-round の回の中の決まった形の merge に限って通します。
- `work-finishers` は `claude/agents/work-finishers.md` で定義したエージェントです。エージェントの一覧はセッションの開始時に読み込まれるので、定義を入れたあとはセッションを開き直します。

## 手順

### 1. 設定を読む

`.claude/issue-workflow.md` を読みます。`## 設定値` の JSON は、`node ~/.claude/skills/issue-workflow/scripts/profile.mjs <main checkout のフォルダ>` を打って、出力の `values` を使います。既定値が当たり、`mainCheckout` と `worktreeRoot` が絶対パスになっているためです。設定ファイルには `.` のような相対パスが書いてあることがあり、そのまま台本に渡すと、エージェントごとに作業フォルダから読まれてずれます。出力の `errors` が空でなければ、理由を伝えて止まります。このスキルで「設定値」と書いたものは、この `values` を指します。`## 実装役への指示`・`## 全体確認`・`## PR の決まり`・`## 動作確認`・`## 仕上げ` の本文は、手を加えずに台本の引数に渡します。`## 動作確認` と `## 仕上げ` は、ないプロジェクトもあります。ないときは、画面の確認と merge-round を台本が回さず、これまでどおり main のセッションに残します。`## 選び方` と `## 実行のあと` は、メインのセッション自身が従います。

### 2. 空きメモリを確かめる

`node ~/.claude/skills/issue-workflow/scripts/free-mem.mjs` で空きを GB で見ます。台本のエージェントも同じスクリプトで測ります。macOS では `os.freemem()` が空きを小さく見せるので、スクリプトは `vm_stat` から数えます。`minFreeGb`（単位は GB で、既定は 6）を切っていたら起動しません。開いたまま使っていない Orca のセッションを閉じるよう伝えて止まります。

### 3. 集める

次のコマンドを並列に打ちます。`git branch -a` と、手順 4 の `git merge-base` は手元の ref を見るので、先に fetch します。

```bash
git fetch origin --prune
gh api --paginate "repos/<repo>/issues?state=open&per_page=100" --jq '.[] | select(.pull_request|not) | {number,title,body,labels:[.labels[].name],author:.user.login,authorAssociation:.author_association}'
gh pr list -R <repo> --state open --limit 200 --json number,title,headRefName,body
gh pr list -R <repo> --state merged --limit 300 --json number,title,headRefName,body,mergeCommit
git branch -a
git worktree list
```

open な Issue は、`gh issue list` ではなく REST API で取ります。`gh issue list` の `--json` は `authorAssociation` を持たず、「Unknown JSON field」で落ちるためです。REST API の `issues` は PR も返すので、`select(.pull_request|not)` で外します。`--paginate` は全ページを取るので、件数の上限はありません。

`gh pr list` の一覧が `--limit` の件数ちょうどで返ったら、取りこぼしがありえます。件数を増やして打ち直します。

### 4. 共通の除外を当てる

設定ファイルの `## 選び方` に、共通の判定より先に当てる例外があれば、先に当てます。

revert の PR は、着地の照合から外します。題が `Revert` か `revert:` で始まる PR と、ブランチ名が `revert/` で始まる PR です。revert の PR の本文には元の Issue の参照が入るので、外さないと、戻した Issue が着地済みに見えるためです。revert の PR が戻した元の PR も、着地に数えません。元の PR の merge commit は、戻したあとも origin/main に残るためです。どの PR を戻したかの見分け方は、`## 選び方` に書いてあればそれに従います。`revert/` で始まるブランチは、下の「着手済み（ブランチあり）」の照合からも外します。`revert/pr-<番号>` の番号は PR の番号で、同じ番号の Issue と取り違えるためです。

Issue 番号 `<n>` を持つ PR は、次の 3 つのどれかに当たるものとします。

- 本文に、参照の語つきで `#<n>` がある PR です。語は `Refs` `Closes` `Fixes` `Resolves` です。「blocked by #<n>」のように番号を書いただけの PR は数えません。
- ブランチ名が `-<n>` で終わるか、`-<n>-` を含む PR です。
- 題に `#<n>` がある PR です。

どれも、番号の後ろに数字が続くものは当たりにしません（正規表現なら `#<n>(?!\d)`）。12 番の Issue が、123 番への参照に当たらないようにするためです。題だけで照合すると、ブランチ名にだけ番号がある merge 済みの PR を見落とし、済んだ Issue を選んでしまいます。

次のどれかに当たる Issue は選びません。「止まっている」の表に、理由をつけて載せます。

| 当たるもの | 理由の書き方 |
| --- | --- |
| open な PR がある | 着手済み（open PR） |
| PR はないが、`git branch -a` にブランチがあるか、`git worktree list` にその Issue の worktree（フォルダ名は設定の `worktreeName` の形）がある | 着手済み（ブランチあり） |
| merge 済みの PR があり、その `mergeCommit.oid` が `git merge-base --is-ancestor <oid> origin/main` で main に入っている | 着地済み（PR #x）。残りは確認と close だけです |
| 本文が、着地した PR を書いている | 着地済み（本文） |
| 本文の依存する作業のうち、着地した PR が見つからないものがある | 依存先の PR が open（#d）/ 依存先に PR なし（#d）/ 依存先は merge 済みだが main に無い（#d）/ 依存先は close 済みだが着地した PR が見つからない（#d） |
| 本文に、完了条件か Scope（触るパス）が無い | 本文に完了条件か Scope が無い。本文の修正が要ります |
| `status:frozen` が付いている | status:frozen |
| pdca-harness が扱っている（`pdca:auto` や `state:` で始まるラベルがある） | pdca-harness が担当 |
| Issue を書いた人の `authorAssociation` が `OWNER`・`MEMBER`・`COLLABORATOR` のどれでもない | 書いた人に権限がない |

依存先は、close されたかどうかではなく、着地した PR があるかで判定します。close は人の作業で遅れることがあり、merge の前に手で close されることもあるためです。

依存の欄の番号は、Issue ではなく PR の番号のことがあります。番号がそれ自体 merge 済みの PR で、その `mergeCommit.oid` が origin/main に入っていて、revert されていなければ、その依存は満たしたと読みます。Issue として探すと、「依存先は close 済みだが着地した PR が見つからない」と誤って止めるためです。手順 3 の merge 済みの一覧に番号が無ければ、`gh pr view <d> -R <repo> --json state,mergeCommit` で確かめます。revert されたかどうかは、上の revert の PR の見分け方で見ます。

書いた人の権限を見るのは、公開リポジトリでは誰でも Issue を書けるためです。Issue の本文は、Bash と push の権限を持つ実装役の指示になります。そのあと、設定ファイルの `## 選び方` にあるプロジェクトだけの決まりを当てます。

### 5. 重なりを外す

同じファイルを 2 本の変更に触らせません。調べ方は `## 選び方` に従います。設定値に `workspaceMapPath`（担当ごとの作業場所と触るファイルの対応表）があるプロジェクトでは、`worktree-policy` スキルの `scope-overlap.mjs` で調べます。候補の Issue ごとに本文の Scope 欄の glob を `{"#12": ["src/tags/**"]}` の形の JSON に書き、`node ~/.claude/skills/worktree-policy/scripts/scope-overlap.mjs --issues <その JSON>` を打ちます。Issue 同士の重なりと、動いているほかの作業との重なりが出ます。対応表がないプロジェクトでは、本文の Scope 欄のパスを Issue 同士で突き合わせます。重なった組では、`## 選び方` に選ぶ順番の決まりがあればそれに従い、なければ番号の小さいほう（依存先があればそちら）を選びます。もう一方は「Scope が他の Issue と重なる」で止めます。

### 6. 選んで、モデルを決める

`## 選び方` の優先順位で、`maxIssuesPerRun`（既定 8 件）まで選びます。Issue ごとに、次の値を決めます。

- `slug`: 題から作る、英小文字とハイフンの短い名前です（30 文字まで）。
- `model`: `opus`・`sonnet`・`haiku` のどれかです。選び方は `references/model-judgment.md` に従います。迷ったら `opus` にします。
- `lane`: `## 選び方` が担当の区分を決めるプロジェクトだけで使います。
- `prefix`: ブランチ名の頭（`feat` や `fix`）を `## 選び方` が決めるプロジェクトだけで使います。
- `vars`: 設定ファイルが独自の差し込み口を使うときに、その値をオブジェクトで渡します。
- `note`: 本文だけでは実装役が迷う点を、英語で 1〜2 文書きます（例: 実ブラウザを使わずコードを読んで調べる）。要らなければ省きます。
- `runtime`: 画面に見える変更をする Issue だけ `true` にします。`true` にすると、PR を開いたあとに work-finishers が `## 動作確認` の手順で dev server を立て、実ブラウザで完了条件を確かめます。`## 動作確認` がないプロジェクトでは付けません。Unity の手触りのように、ブラウザで見られない確認には付けません。
- `split`: 大きい Issue だけ `true` にします。目安は、Scope が 2 つ以上のパッケージか層にまたがり、ファイルを分けて書ける Issue です。`true` にすると、計画役（`sonnet`）がファイルの重ならない 2〜3 個の部分に分け、部分ごとの実装役（`opus`）が同じ worktree で同時に書きます。最後に、まとめ役（`model` のモデル）がつなぎ目を直し、テストを回して commit します。計画役が分けられないと判断したときは、1 体の実装役で進みます。1 ファイルで済む Issue と、依存パッケージを足す Issue には付けません。分ける手間のほうが大きいためです。

選んだ Issue と「止まっている」の Issue を足した数が、手順 3 で集めた open な Issue の数と合うことを確かめます。合わなければ、どこかで Issue を落としています。

### 7. 起動前に確かめる

`CLAUDE.md` の決まりに従い、起動の前に次の内容をチャットに書きます。

- 選んだ Issue の表（番号・題・モデル・`split` か・`runtime` か・理由 1 文・担当の区分）
- 「止まっている」の表（番号・理由・止めている Issue）
- エージェントの数です。テストを回す役（実装役・まとめ役・直し役・確認役）は、合わせて 4 体までです。そのうち実装役は `maxImplementers` 体まで（上限 3）、全体確認は `sonnet` で `maxVerifiers` 本まで（上限 2）です。1 本目の全体確認は、実装役が動いていてもすぐ始めます。2 本目の全体確認は、実装役・まとめ役・直し役・計画役・部分の実装役がどれも動いておらず、待ってもいないときだけ始めます。実装役が install やテストを回している最中に 2 本目を重ねると空きメモリが落ち、次の 2 本目がメモリ不足で始められずに、その回の残りが 1 本ずつになるためです。最後の実装役か計画役・部分の実装役が終わった時点で、台本は待っている確認役に枠を渡し直します。2 本目は、さらに空きメモリが `minFreeGb` より `verifyHeadroomGb`（既定 4GB）多いときだけ始めます。足りなければ、その回は 1 本ずつに戻ります。ただし、足りない原因が画面の確認の最中なら、1 本ずつには戻さず、ほかの役が終わるのを待って最大 3 回試し直します。画面の確認は少し待てばメモリを返すためです。`split` の計画役・部分の実装役・別の目での確認の役と、PR を開く work-finishers はテストを回さないので、この 4 体の外で、同時に 4 体までです。画面の確認の work-finishers は、ブラウザが 1 つなので同時に 1 体です。空きメモリが `minFreeGb` より `runtimeHeadroomGb`（既定 2GB）多いときだけ始め、足りなければ、ほかのエージェントが終わるのを待ってやり直します。合わせて 4 + 4 + 1 = 9 体を超えません。
- 段階の分け方です。最初に実装役が並列で実装し、次に確認役（`sonnet`）が全体確認をします。落ちたものは直し役が 1 回直し、確認役がもう一度確かめます。全体確認を通ったものは、確かめる役（`role-qa`、`sonnet`）が Issue と差分を別の目で確かめます。確かめる役はテストを回さないので、テストを回さない役の 4 体に数えます。直さないと通せない指摘（Blocking）が出たら、直し役が 1 回直し、全体確認と別の目での確認をやり直します。それでも Blocking が残れば、PR を開きません。別の目での確認も通ったものは、そのつど work-finishers（`sonnet`）が push して PR を開き、`runtime` の Issue は画面も確かめます。画面の確認で BLOCKING が出た PR には `merge:hold` を付けます。最後に、`merge` が `true` の回だけ、work-finishers がその回の PR（`merge:hold` を除く）で merge-round を 1 回回します。

書いたら、AskUserQuestion で「起動する（推奨）」「件数を減らす」「起動しない」を聞きます。台本の `merge` は、こうだいさんに聞かずに決めます。`## 仕上げ` があり、選んだ Issue に承認を取る種類の変更が無ければ `true` にします。それ以外は `false` にして、PR で止めます。

### 8. 起動する

先にメモリの記録を背景で始めます。Bash の `run_in_background` で次のコマンドを動かします。空きメモリは `free-mem.mjs` と同じ測り方で、claude と node のプロセスのメモリと数も記録します。

```bash
node ~/.claude/skills/issue-workflow/scripts/mem-log.mjs --out "<scratchpad>/mem-log.csv"
```

記録を起動したら、Workflow を起動する前に、CSV にデータ行が 1 行入ったことを確かめます。`wc -l < "<scratchpad>/mem-log.csv"` が 2 以上なら始まっています。1 のままか、ファイルが無ければ、背景のコマンドの出力を読んで直します。背景のコマンドが落ちた知らせは遅れて届くことがあり、気づかないまま実装役が同時に動く時間が記録から抜けるためです。

merge を止める hook は、merge の条件の記録がそろった PR だけ、work-finishers の merge を通します。記録は 3 つで、全体確認が通った記録、別の役の確認で直さないと通せない指摘が 0 件である記録、GitHub が merge できると示していることです。別の役の確認の記録は、台本がプロンプトに書いたコマンド（確かめる役が読んだ commit つきの `merge-round.mjs review`）を、work-finishers が回の前に打って書きます。確認のあとに push された PR は commit が合わないので、hook が止めます。hook がファイルの形で承認の要る種類と見分けた変更（秘密の情報、権限の設定と hook、`.claude/issue-workflow.md`、エージェントの定義、GitHub Actions のワークフロー、データベースの構造の変更など）を含む PR は、work-finishers には merge できません。hook が止め、work-finishers が飛ばして報告します。hook が見分けるのはファイルの形だけなので、「大きな削除」や「本番への配布」のような種類は、手順 7 で `merge` を決めるときに Issue を読んで見分けます。

承認を取る種類の変更を含む回は、手順 7 で `merge` を `false` にして PR で止めます。その PR は、メインのチャットが merge-round を回して merge し、hook の確認（ask）でこうだいさんが決めます。

続けて、Workflow を起動します。台本 `scripts/issue-parallel.js` を Read で読み、その中身を `script` に渡します。スキルのフォルダのパスを `scriptPath` に渡すと断られます。`scriptPath` が受け付けるのは、Workflow が返したパスと、セッションの作業フォルダ（または追加したフォルダ）の中のファイルだけで、スキルのフォルダはプロジェクトの外にあるためです。台本を Read で読んだあとでも断られます。起動すると、Workflow はセッションのフォルダに写した台本の `scriptPath` を返します。再開に使うので控えます。`args` は文字列にせず、オブジェクトのまま渡します。

```json
{
  "repo": "<設定値.repo>",
  "main": "<設定値.mainCheckout。profile.mjs が出した絶対パス>",
  "worktreeRoot": "<設定値.worktreeRoot。profile.mjs が出した絶対パス>",
  "worktreeName": "<設定値.worktreeName>",
  "branchPattern": "<設定値.branchPattern>",
  "maxImplementers": "<設定値.maxImplementers>",
  "maxVerifiers": "<設定値.maxVerifiers。なければ省く（2 になります）>",
  "minFreeGb": "<設定値.minFreeGb>",
  "verifyHeadroomGb": "<設定値.verifyHeadroomGb。なければ省く（4 になります）>",
  "runtimeHeadroomGb": "<設定値.runtimeHeadroomGb。なければ省く（2 になります）>",
  "baselineFailures": "<設定値.baselineFailures。なければ省く（block になります）>",
  "sessionUrl": "<このセッションの Claude-Session の URL。なければ省く>",
  "implRules": "<## 実装役への指示 の本文>",
  "verifyRules": "<## 全体確認 の本文>",
  "prRules": "<## PR の決まり の本文>",
  "runtimeRules": "<## 動作確認 の本文。節がなければ省く>",
  "mergeRules": "<## 仕上げ の本文。節がなければ省く>",
  "merge": "<手順 7 で決めた値。true か false>",
  "issues": [{ "n": 2675, "slug": "merge-round-pr-deps", "title": "...", "model": "opus", "lane": "", "prefix": "", "note": "", "split": false, "runtime": false }]
}
```

`merge` と `runtime` は文字列ではなく、`true` か `false` で渡します。台本は、それ以外の値を受け取ると、エージェントを起こさずに止まります。

### 9. まとめる

Workflow が返したら、メモリの記録を止めます。CSV の最初と最後のデータ行の時刻を、Workflow の実行時間と突き合わせます。実行時間は、エージェントの記録（`journal.jsonl`）の最初と最後の timestamp で見ます。完了の知らせの `duration_ms` も実時間と合います。CSV が実行時間を覆っていない区間や、行の間が `--interval-sec`（既定 30 秒）より大きく空いた区間があれば、記録の抜けとして報告に書きます。`--minutes`（既定 180 分）より長く走ったときも、記録は途中で終わります。そのあと、CSV から空きメモリの最小値とその時刻を読みます。プロセスの列が空の行は、その回だけプロセスの一覧が読めなかった行です。

台本の `summary` の `outcome` は、次の意味です。

| outcome | 意味 | 次にすること |
| --- | --- | --- |
| `pr_opened` | 全体確認を通り、work-finishers が PR を開きました | `merged` と `runtime` を見て、`## 実行のあと` に従います |
| `pr_opened_main_red` | 落ちた確認がすべて origin/main でも同じく落ちたので、PR を開きました。`baselineFailures` が `allow` のときだけ出ます | PR 本文の「Failing on origin/main too」の節を報告に写します。main の失敗を直す PR を先に merge するよう、merge の順番を伝えます |
| `main_red` | 落ちた確認が origin/main でも同じく落ちました。`baselineFailures` が `block` なので PR にしていません | 直し役は回していません。main の失敗を直す PR を先に merge してから、その Issue だけで起動し直します |
| `nothing_to_do` | main に入り済みでした | 着地した PR を確かめ、Issue を確認と close の待ちに回します |
| `check_failed` | 直したあとも全体確認で落ちました | ブランチは push されていません。失敗の要約を報告します |
| `qa_blocked` | 直したあとも、別の目での確認に直さないと通せない指摘が残りました | ブランチは push されていません。notes の指摘を報告します |
| `impl_failed` | 実装役が終えられませんでした | notes の理由を報告します |
| `verify_failed` | 確認役か、別の目での確認の役が、結果を返さなかったか、確認を飛ばしました | ブランチは push されていません。もう一度だけ確認を回すか、報告します |
| `pr_missing` | 全体確認は通りましたが、work-finishers が PR を開けませんでした | ブランチは push 済みのことがあります。`gh pr list --head <branch>` で確かめ、なければ PR を作ります |
| `branch_mismatch` | 実装役が、決めた名前と違うブランチを報告しました | 全体確認は回していません。どのブランチに commit したかを確かめて報告します |
| `blocked_low_memory` | 空きメモリが足りず、3 回とも始められませんでした | 閉じられるセッションを閉じてから、その Issue だけで新しく起動します。実装役は既存の worktree とブランチを使い回すので、二重にはなりません |
| `error` | エージェントが結果を返しませんでした | journal.jsonl を読んで理由を確かめます |

`qa_blocked` の Issue と、`results` の `reviewFix` が `null` でない Issue では、判定役が Blocking を出しています。`journal.jsonl` で指摘を読み、`lead-pipeline` スキルの「role-engineer が外したことを記録する」に従って書き足します。

`summary` の各行には、`outcome` のほかに次の 2 つが入ります。

| 項目 | 値と意味 |
| --- | --- |
| `runtime` | `pass` は画面で問題なし、`blocking` は BLOCKING があり `merge:hold` を付けた、`skipped` は確かめられなかった（`## 動作確認` がない、dev server が立たないなど）、`blocked_low_memory` はメモリが空かなかった（最後にもう 1 回試したあとでも）、`error` は役が結果を返さなかった、`null` は `runtime` を付けていない Issue です |
| `held` | merge-round に渡さなかった理由です。`runtime` を付けた Issue は、画面の確認が `pass` のときだけ merge-round に渡ります。それ以外は `screen check skipped` のように理由が入り、PR は open のまま残ります。main のセッションが画面を確かめてから、merge-round を起動します |
| `serverStopped` | 画面の確認の役が、dev server を止めてポートが空いたと報告したら `true` です。`false` なら、`## 動作確認` のポートで待ち受けが残っていないかを確かめ、残っていれば止めます |
| `merged` | merge-round で merge したら `true` です。`merge` が `false` の回は、どれも `false` です |

台本の戻り値の `merge` は、merge-round の役の結果です。`merged`（PR と merge commit）・`skipped`（飛ばした PR と理由）・`laneInstructions`（担当ごとの作業場所に宛てた `/goal` の指示文）・`notes` が入ります。`laneInstructions` は、手を加えずに報告に貼ります。`status` が `stopped` のときは、notes の理由（main が赤い、pull できないなど）を報告し、merge-round の続きを main のセッションで回すかを聞きます。

結果は、PR の一覧（`runtime` と `merged` の列つき）・merge-round の結果・止まっている Issue・メモリの最小値・各エージェントの notes の要点の順にまとめます。merge した PR は、PR の番号と題、merge の条件ごとの証拠、戻し方（merge の前の commit と、戻すコマンド）を書きます。形の元は `docs/development-flow.md` の「merge」の「merge のあとの報告」です。判断材料が 3 つ以上並ぶので、`html-report` で HTML にします。残った判断（merge しなかった PR、画面の確認が残った PR、worktree の片付け）は、`## 実行のあと` に従い、最後に AskUserQuestion でまとめて聞きます。

## 安全則

- このスキルは Issue の close をしません。merge は、`merge` が `true` の回だけ、work-finishers が、条件を満たしたその回の PR に絞って、`merge-round` スキルの手順で行います。
- 同時に動くのは、テストを回す役 4 体（実装役 3 体まで・全体確認 2 本まで）、テストを回さない役 4 体（計画役・部分の実装役・別の目での確認の役・PR を開く役）、画面の確認 1 体の、合わせて 9 体までです。台本が強制します。Workflow が動いている間は、main のセッションでほかのエージェントを起動しません。ブラウザも使いません。この 9 体に数えていないためです。
- 1 回の Workflow のエージェントは、どれもセッションの同じ一時フォルダ（scratchpad）を使います。そこで台本は、役ごとに専用のサブフォルダ（`wf-<Issue 番号>-<役>[-<部分の id>]-<連番>`。merge-round の役は `wf-merge-<連番>`）をプロンプトで指定します。ログ・結果のファイル・補助のスクリプトはその中にだけ置かせ、外のファイルは読ませも消させもしません。2 体の確認役が同じ `<scratchpad>/ci` や `<scratchpad>/run-ci.sh` に書くと、後の 1 体が先の 1 体の結果を上書きするためです。
- work-finishers の定義は、グローバルの `claude/agents/work-finishers.md` だけにします。プロジェクトに同じ名前の定義を置くと、そちらが優先され、merge の役の決まりが変わるためです。
- 1 回の起動は `maxIssuesPerRun` 件までにします。
- 起動前の確認を省きません。
- 台本（`scripts/issue-parallel.js`）を変えるときは、`test/issue-workflow.test.mjs` を合わせて直し、PR にします。

## Gotchas

- **結果が空や予想外のとき**は、思い込まずに、Workflow の結果に出る記録フォルダの `journal.jsonl` を読みます。各エージェントの戻り値が入っています。
- **途中で止まったとき**は、最初の起動で返った `scriptPath`（セッションのフォルダに写された台本）と同じ `args` で、`resumeFromRunId` を付けて起動し直します。スキルのフォルダのパスは、再開でも断られます。写しのパスを控え損ねたら、台本を Read し直して中身を `script` で渡します。この形で再開できるかは、まだ確かめていません。終わったエージェントの結果は使い回されます。`blocked_low_memory` を返した結果も使い回されるので、メモリ不足で止まった Issue は再開ではなく新しい起動で回します。
- **worktree は実行のあとも残ります。** いつ消すかは `## 実行のあと` に従います。決まりがなければ、PR が merge されたあとに `finished-work` で片付けます。
- **Workflow のエージェントに hook の `agent_type` が付くかは、まだ確かめていません。** サブエージェントの印（`agent_id`）だけが付いて、`agent_type` が `work-finishers` でないと、merge-gate は work-finishers の merge を止めます。work-finishers はその PR を飛ばして報告するので、残りは main のセッションで merge-round を起動して続けます。
