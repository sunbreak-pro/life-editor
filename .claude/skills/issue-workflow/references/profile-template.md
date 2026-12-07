# 設定ファイル `.claude/issue-workflow.md` のひな形

`issue-workflow` は、プロジェクトのリポジトリにある `.claude/issue-workflow.md` を読んで動きます。新しいプロジェクトで使うときは、下のひな形を写して埋めます。見出しの文字は変えません。スキルが見出しで節を探すためです。

節の本文のうち `## 実装役への指示`・`## 全体確認`・`## PR の決まり`・`## 動作確認`・`## 仕上げ` の 5 つは、Workflow の台本がエージェントのプロンプトにそのまま差し込みます。`## PR の決まり`・`## 動作確認`・`## 仕上げ` を読むのは、仕上げ役の `work-finishers` です。どのプロジェクトにも共通する手順（空きメモリの確認、worktree の作り方、コミットの末尾の行、実装役と確認役が push も merge もしないこと、dev server を必ず止めること、merge-round を `--only` で絞ること）は台本が持つので、ここには書きません。

`## 動作確認` と `## 仕上げ` は、なくてもかまいません。`## 動作確認` がなければ、台本は画面の確認を回さず main のセッションに残します。`## 仕上げ` がなければ、台本は merge-round を回さず、PR で止まります。

差し込み口は次のとおりです。台本が Issue ごとに置き換えます。

| 差し込み口 | 置き換わる値 |
| --- | --- |
| `{{n}}` | Issue 番号 |
| `{{slug}}` | メインのセッションが題から作る短い英語名 |
| `{{lane}}` | `## 選び方` で決めた担当の区分（使わないプロジェクトでは空） |
| `{{prefix}}` | `## 選び方` で決めたブランチ名の頭（`feat` や `fix`。使わないプロジェクトでは空） |
| `{{<名前>}}` | 上にない差し込み口です。メインのセッションが Issue ごとの `vars` で値を渡します |
| `{{worktree}}` | `worktreeRoot` と `worktreeName` から作る絶対パス |
| `{{branch}}` | `branchPattern` から作るブランチ名 |
| `{{repo}}` | `owner/name` |
| `{{main}}` | main checkout の絶対パス |
| `{{pr}}` | PR 番号です。`## 動作確認` でだけ使えます |
| `{{prs}}` | その回に merge-round へ渡す PR 番号を、カンマでつないだものです。`## 仕上げ` でだけ使えます。`## 仕上げ` で使える差し込み口は、ほかに `{{repo}}` と `{{main}}` だけです |

````markdown
# issue-workflow のプロジェクト設定

（このファイルが何のためのものかを 1〜2 文で書きます。）

## 設定値

```json
{
  "repo": "owner/name",
  "mainCheckout": ".",
  "worktreeRoot": "../workspaces/<name>",
  "worktreeName": "wf-{{n}}",
  "branchPattern": "claude/{{slug}}-{{n}}",
  "maxImplementers": 3,
  "maxVerifiers": 2,
  "maxIssuesPerRun": 8,
  "minFreeGb": 6,
  "verifyHeadroomGb": 4,
  "runtimeHeadroomGb": 2,
  "baselineFailures": "block",
  "mergeMethod": "merge の方式",
  "ciCommand": null,
  "ciWorkflow": null,
  "recordBranchPattern": "^chore/tracker-(?:(?<workspace>.+?)-\\d{8})?",
  "harnessOnlyPaths": [".claude/**", "!.claude/docs/**"],
  "migrationPaths": [],
  "approvalPaths": [],
  "mechanicalFiles": ["**/*.md", "**/package-lock.json", "**/yarn.lock", "**/pnpm-lock.yaml"],
  "areaWorkspaces": {},
  "workspaceMapPath": null,
  "issueCreation": "any"
}
```

## 選び方

（共通の除外はスキルが持ちます。ここには、このプロジェクトだけの除外・優先順位・重なりの調べ方・担当の区分の決め方を書きます。）

## 実装役への指示

（実装役が最初に読むファイル、触ったものだけを確かめるコマンド、コミットの件名の形、してはいけないことを書きます。）

## 全体確認

（ブランチ 1 本ごとに回す確認の手順と、通ったとみなす条件を書きます。ほかのブランチの確認と同時に回ることがあるので、決まったポート番号や共有の一時フォルダを使う手順は避けます。）

## PR の決まり

（push のコマンド、`gh pr create` の形、本文に入れるもの、Issue の参照の書き方を書きます。全体確認を通ったあとに、work-finishers がこの節に従います。）

## 動作確認

（画面の確認の手順を書きます。worktree で dev server を立てるコマンド、メインのチャットの dev server と重ならない決まったポート（`--port <p> --strictPort`）、答えるまで待つ方法、ポートから止める方法、BLOCKING に数えるもの、main のセッションに残すものです。ブラウザで見られないプロジェクトでは、この節を書きません。）

## 仕上げ

（merge-round を work-finishers が回すときの、このプロジェクトだけの決まりを書きます。`fixes` の前に外す worktree とそのコマンド、外す前に確かめるもの（申し送りなど）、してはいけないことです。merge のコマンドの形は書きません。`merge-round.mjs` の `start` と `check` が、設定の `repo` と `mergeMethod` から作って表示するためです。この節の決まりは、台本と merge-round の決まりに足すものとして読まれ、緩めることはできません。merge-round の手順そのものは、グローバルの `merge-round` スキルにあります。）

## 実行のあと

（Workflow が終わったあとに、メインのセッションがすることを書きます。merge の手順、実ブラウザの確認、worktree の片付けなどです。）
````

`baselineFailures` は、origin/main がすでに赤いときの扱いです。`block`（既定）は、main でも同じく落ちる失敗でも PR にせず、結果を `main_red` にします。`allow` は、落ちた確認がすべて origin/main でも同じ失敗のテスト名で落ちるなら PR を開き、本文に「Failing on origin/main too」の節を足します。main の赤い 1 件のために、その回の PR が全部止まるのを避けたいプロジェクトだけが `allow` にします。

`maxVerifiers` は、全体確認を同時に何本まで回すかです（上限 2）。全体確認が重いプロジェクトや、メモリの少ない PC では 1 にします。2 本目は、空きメモリが `minFreeGb` に `verifyHeadroomGb` を足した値以上のときだけ始まります。`verifyHeadroomGb` は、全体確認 1 本が使うメモリより少し多めにします。

`runtimeHeadroomGb` は、画面の確認を始めるのに `minFreeGb` より何 GB 多く空いている必要があるかです（既定 2）。dev server とブラウザが使うメモリより少し多めにします。足りないときは、ほかのエージェントが終わるのを待って、最大 6 回まで試します。

`maxImplementers` は 3 より大きくしても、台本が 3 に下げます。テストを回す役の上限（グローバル CLAUDE.md の「並列で進める」）のうち、全体確認の 1 体がいつも別にいるためです。

`mergeMethod` は、merge の方式です。選べる値と既定は、`docs/development-flow.md` の「merge」の「方式」にあります。ひな形の値は、写したあとに選んだ値へ書き換えます。書き換えないと、merge-round は値が正しくないと表示して止まります。台本はこの値を読みません。merge のコマンドの形は `merge-round.mjs` の `start` と `check` がこの値から作って表示するので、`## 仕上げ` に書いて二重に持ちません。

## 項目の読み方

設定値は `scripts/profile.mjs` が読みます。issue-workflow・merge-round・hook は、同じ読み方で値を受け取ります。`node ~/.claude/skills/issue-workflow/scripts/profile.mjs <リポジトリのフォルダ>` を打つと、既定値を当て、パスを絶対パスにした結果が JSON で出ます。引数にはリポジトリのフォルダを渡します。ファイル（設定ファイルそのものなど）か無いフォルダを渡すと、`errors` に理由が入って終了コード 1 になります。フォルダに設定ファイルが無いときは、既定値だけを出し、`warnings` に理由を入れて終了コード 0 で終わります。設定の無いプロジェクトでも、既定値の置き場を読めるようにするためです。JSON が読めないときと、値の形が違うときは、`errors` に理由が入り、その項目は既定値のままになります。`null` を書けるのは `ciCommand`・`ciWorkflow`・`workspaceMapPath` だけで、ほかの項目に `null` を書くと `errors` に入ります。使わない項目は、`null` にせず項目ごと消します。知らない項目名（書き間違いかもしれないもの）は `warnings` に入り、merge-round の `status` も表示します。

hook は、この設定を main の checkout から読みます。worktree の中の写しを書き換えても、hook の判定は変わりません。

**既定値のない項目があります。** `repo` と `mergeMethod` が無いと、merge-round は推測せずに止まり、足りない項目の名前を表示します。別のリポジトリや別の方式で merge する事故を避けるためです。

**パスは、絶対パスでも相対パスでも書けます。** 相対パスは、このファイルがある checkout のフォルダ（`.claude/` の 1 つ上）から決めます。`~/` で始めると、ホームのフォルダから決めます。issue-workflow と merge-round は、main の checkout で設定を読みます。PC ごとにフォルダの場所が違っても同じ設定で動くように、相対パスで書くことを勧めます。パスの項目は `mainCheckout`・`worktreeRoot`・`workspaceMapPath`・`plansDir`・`plansArchiveDir`・`trackerDir`・`decisionsDir` です。

次の項目は、書かなければ既定値になります。

| 項目 | 既定値 | 説明 |
| --- | --- | --- |
| `worktreeName` | `wf-{{n}}` | issue-workflow が作る worktree のフォルダ名の形です |
| `branchPattern` | `claude/{{slug}}-{{n}}` | issue-workflow が作るブランチ名の形です |
| `maxImplementers` | 3 | 同時に動かす実装役の数です |
| `maxVerifiers` | 2 | 同時に回す全体確認の数です |
| `maxIssuesPerRun` | 8 | 1 回の実行で扱う Issue の数です |
| `minFreeGb` | 6 | エージェントを起動してよい空きメモリの下限（GB）です |
| `verifyHeadroomGb` | 4 | 2 本目の全体確認に要る上乗せ（GB）です |
| `runtimeHeadroomGb` | 2 | 画面の確認に要る上乗せ（GB）です |
| `baselineFailures` | `block` | origin/main がすでに赤いときの扱いです |
| `ciCommand` | なし | merge の前に手元で回す確認のコマンドです |
| `ciWorkflow` | なし | main の確認結果を見る GitHub Actions のワークフローのファイル名です |
| `recordBranchPattern` | `^chore/tracker-(?:(?<workspace>.+?)-\d{8})?` | 記録だけを運ぶブランチの名前です |
| `harnessOnlyPaths` | 空 | Issue なしで merge してよい変更のファイルの形です |
| `migrationPaths` | 空 | データベースの構造を変えるファイルの形です |
| `approvalPaths` | 空 | merge の前にこうだいさんの承認が要る変更のファイルの形です |
| `mechanicalFiles` | `**/*.md` と npm・yarn・pnpm の lockfile | メインのチャットが自分で衝突を直してよいファイルの形です |
| `areaWorkspaces` | 空 | Issue のラベルから担当の作業場所を引く表です |
| `workspaceMapPath` | なし | 担当ごとの作業場所と触るファイルの対応表の場所です。表の書き方は、`worktree-policy` スキルの `references/workspace-map.md` にあります |
| `issueCreation` | `any` | Issue をだれが起票するかです |
| `plansDir` | 計画書の置き場の標準 | 計画書のフォルダです |
| `plansArchiveDir` | `.claude/archive` | 終えた計画書のフォルダです |
| `trackerDir` | `.claude` | 作業の記録（`MEMORY.md` と `HISTORY.md`）のフォルダです |
| `decisionsDir` | `.claude/decisions` | 決定の記録のフォルダです |

フォルダの既定値は、`docs/document-map.md` の「プロジェクトの置き場の標準」に合わせています。`mergePolicy` は、merge をだれがいつ行うかを人とメインのチャットに伝える文です。スクリプトは読みません。

`ciCommand` を書くと、merge-round は PR を順に重ねた一時 worktree でこのコマンドを回し、通った組み合わせだけを merge します。終了コード 0 を緑とみなします。書かなければ、GitHub が PR に付けた確認の結果を見ます。`ciWorkflow`（例: `ci.yml`）を書くと、main の確認が赤いときに revert 以外の merge を止めます。書かなければ main の確認は見ず、確認が 1 つも付いていない PR も通します。PR に確認を走らせていないリポジトリのための扱いです。

`recordBranchPattern` は正規表現です。名前つきの組 `workspace` があれば、その部分を担当の作業場所の名前として読みます。当たるブランチの PR は記録として最後に merge し、ブランチ名の末尾の番号を Issue 番号として読みません。

`harnessOnlyPaths`・`migrationPaths`・`approvalPaths`・`mechanicalFiles` は、ファイルの形の配列です。`**` はフォルダをまたぐ任意の文字、`*` は `/` を除く任意の文字に当たります。`!` で始まる形に当たるファイルは除きます。`harnessOnlyPaths` に変わったファイルがすべて当たる PR は、`Closes #番号` や `Refs #番号` が無くても merge の対象になります。`migrationPaths` に当たるファイルを変える PR は、反映の順番を人が決めるので、merge-round が見送ります。`mechanicalFiles` だけで衝突した PR は、メインのチャットが一時 worktree で直します。`approvalPaths` に当たるファイルを変える PR は、merge の条件の記録がそろっても、merge を止める hook が止めます。仕上げ役は merge せず、メインのチャットが merge-round を回して、hook の確認でこうだいさんが決めます。秘密の情報（`.mcp.json`・`.env`）・`.claude/settings.json`・`.claude/hooks/` の下・`.claude/issue-workflow.md`・`.claude/agents/` の下・`.github/workflows/` の下と、`migrationPaths` の形は、書かなくても承認が要る種類に入ります。承認が要るかを決めるときは、`approvalPaths` と `migrationPaths` の `!` で始まる形を読み飛ばします。設定で足すことはできても、核の既定の形を外すことはできません。ファイル名は大文字と小文字を区別せずに比べ、名前を変えたファイルは元の名前と新しい名前の両方で比べます。

`areaWorkspaces` は、Issue のラベルから担当の作業場所の名前を引く表です。キーはラベル名で、末尾を `*` にするとその文字で始まるラベルに当たります。値の `*` は、ラベルの残りの部分に置き換わります。値の `{{titleTag}}` は、Issue の題の先頭の `[...]` の中身に置き換わります。上に書いた行ほど先に当てます。作業場所の名前がちょうど同じ worktree か、その名前で始まる worktree がちょうど 1 つあれば、その作業場所が直す担当になります。

```json
"areaWorkspaces": { "lane:*": "*", "area:ui": "design", "section:*": "*", "shared-fix": "{{titleTag}}" }
```

`issueCreation` は、`main-only` にすると、メインのチャットのほかからの起票を hook が止めます。`any` なら止めません。
