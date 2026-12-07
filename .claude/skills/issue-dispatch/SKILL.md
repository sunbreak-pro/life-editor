---
name: issue-dispatch
description: 課題を GitHub Issue に起票し、種別・順番・宛先のラベルで配る。重複とファイルの重なりを確かめ、本文の型（現象・Scope・完了条件・依存）を持つ。設定の issueCreation が main-only なら、メインのチャットだけが起票する。Issue の実装は issue-workflow。Triggers include "課題を起票して", "Issue にして", "タスクを配って", "dispatch", "起票", "issue-dispatch".
---

# issue-dispatch — 課題を GitHub Issue にして配る

課題は GitHub Issue に起票し、ラベルで宛先を決めます。作業を配る台帳や進捗の台帳の `.md` は作りません。台帳を別に作ると Issue と二重になり、片方が古くなるためです。大きい仕様の細部だけは計画書に書きます。計画書の置き場は `code-plan-editor` スキルが決めます。

プロジェクトごとの値は、`.claude/issue-workflow.md` の `## 設定値` から読みます。使う項目は `repo`・`issueCreation`・`areaWorkspaces`・`workspaceMapPath` です。項目の説明は、`issue-workflow` スキルの `references/profile-template.md` にあります。

## だれが起票するか

- **設定の `issueCreation` が `main-only` のプロジェクトでは、起票するのはメインのチャットだけです。** メインのチャット以外からの起票は、hook が止めます。ほかの作業場所のチャットでこのスキルが呼ばれたら、起票せず、Issue にしてほしい課題を申し送りに書いて終えます。申し送りの置き場と書式は、プロジェクトの `.claude/comm/README.md` などが決めます。人から直接頼まれた実装は着手してよく、追跡の Issue だけをメインのチャットに頼みます。
- **`issueCreation` が `any`（既定）のプロジェクトでは、どのチャットも起票できます。**
- **サブエージェントは起票しません。** Issue にしてほしい課題は、結果の報告に書いてメインのチャットに返します。
- **このスキルは実装しません。** Issue を選んで並列に実装するのは `issue-workflow` スキルです。

## ラベル

ラベルの一覧は、プロジェクトの `gh label list -R <repo>` を見ます。このスキルにはラベルの表を写しません。どのプロジェクトでも、次の決まりで付けます。

- **種別のラベル（`type:` など）は、必ず 1 つ付けます。** 人にしかできない作業（実機での手触り、絵の選定、課金や認証）には、プロジェクトの「人の作業」のラベルを付けます。`issue-workflow` は、そのラベルの Issue を実装に回しません。
- **着手の順番のラベル（`prio:` など）があるプロジェクトでは、1 つだけ付けます。** 依存先より先の順番は付けません。影響の大きさのラベル（`sev:` など）は、順番とは別の軸として付けます。
- **宛先のラベルで、担当ごとの作業場所を決めます。** ラベルから作業場所の名前を引く表は、設定の `areaWorkspaces` です。宛先は起票のときに 1 つに決めます。全員宛の宛先は、告知とまとめの Issue だけに使います。宛先が 2 つあると、2 つの作業場所が同じ Issue を同時に掴み、片方の実装がまるごと無駄になるためです。宛先を決められない課題は、宛先を付けずにメインのチャットで扱います。

## Issue にするもの

Issue にするのは、このリポジトリのコードを直せば直る課題だけです。Claude Code の環境・hook・ツールの動きが原因で、リポジトリのコードでは直らないものは、プロジェクトの既知の問題の置き場（`.claude/docs/known-issues/` など）に書きます。環境が原因でも、このリポジトリの設定ファイル（`.claude/settings.json`・hook・`.gitattributes`）を直せば直るなら、Issue にします。プロジェクトの CLAUDE.md などで凍結した範囲は、起票しません。

## 手順

### 1. 課題を集める

集める先は、人の指示・申し送り・検証の報告書・計画書の残りの作業・整合の監査です。

申し送りを git で追跡しないプロジェクトでは、全部の作業場所から直接集めます。追跡しないファイルは、main のブランチに届かないためです。

```bash
git worktree list --porcelain | sed -n 's/^worktree //p' | while read -r wt; do
  ls "$wt"/<申し送りの置き場>/*.md 2>/dev/null | grep -v '/_TEMPLATE\.md$'
done
```

申し送りは 1 件ずつ、手順 2 から 4 を通します。申し送りに書かれた順番や宛先は案なので、メインのチャットがほかの open な Issue を見て決め直します。既存の Issue と重なればコメントに回し、前提がコードで否定されたら起票しません。どの場合も、処理を終えた申し送りのファイルはメインのチャットが消し、Issue の本文に「申し送り: `<作業場所>/<ファイル名>`」を 1 行残します。

サブエージェントの報告にある `file:line`・件数・引用は、起票の前に自分で開いて確かめます。裏を取っていない指摘を起票すると、存在しない問題の Issue が増えるためです。整合の監査をサブエージェントに頼むときは、読むだけの役にして、何も編集・作成・削除しないと書きます。報告には、重さ・証拠（`file:line` の全数）・誤検出の可能性の節を求め、確かめられた分だけを起票します。

人の判断を待っていた問いに回答が付いて起票するときは、先に close 済みの Issue と merge 済みの PR を検索します。判断を待つ間に、別の作業が直していることがあるためです。

### 2. 重複を確かめる

```bash
git fetch origin main
gh issue list -R <repo> --state open --limit 100
gh issue list -R <repo> --state closed --search "<語>"
```

古い `origin/main` は、ありもしない先行と遅れを示します。判断の前に fetch します。open な Issue があれば、新しく立てずにコメントを足します。close 済みの似た Issue は、プロジェクトの既知の問題の索引とあわせて確かめます。再発なら reopen せず、新しい Issue に前の番号を書きます。

### 3. ファイルの重なりを確かめる

設定に `workspaceMapPath` があるプロジェクトでは、`worktree-policy` スキルの `scope-overlap.mjs` を打ちます。

```bash
node ~/.claude/skills/worktree-policy/scripts/scope-overlap.mjs --paths "<glob>,<glob>"
```

BLOCK が出たら、重なる先行の作業を本文の「依存」に書きます。同じ計画書から分けた Issue は、Scope が交わるなら前の Issue を依存に入れて直列にします。互いに独立に見えても、同じ土台のファイルを書き換える Issue を並列に配ると、全部が同じ場所で衝突するためです。終了コード 4（設定が足りない）のときは、ほかの open な Issue の Scope 欄と手で突き合わせます。

### 4. 起票する

1 つの課題を 1 つの Issue にします。プロジェクトに `.github/ISSUE_TEMPLATE/` があればその型を使い、`gh issue create` で立てるときは本文に次を入れます。

- **現象**: 1〜3 行で書きます。再現の手順があれば添えます。
- **いま何が起きているか**: 原因を `file:line` で示します。推測なら「未確認」と書きます。
- **Scope**: 触ってよいパスの glob を 1 行に 1 つ書き、コードブロックで囲みます。`issue-workflow` と `scope-overlap.mjs` がこの欄を読んで、Issue 同士の重なりを調べます。翻訳の表や index.ts のような追記型の共有ファイルは、書かなくてかまいません。
- **完了条件**: 機械で確かめられる形で書きます。ビルドの終了コード 0、テストが通ること、測った値などです。完了条件と Scope の両方がある Issue だけを、計画書の代わりにできます（`docs/development-flow.md` の「流れの種類ごとの対応」）。
- **依存**: 先に着地している必要がある Issue か PR の番号です。`issue-workflow` はここを読んで、待ちの列を作ります。
- **人の作業**: データベースの構造の変更・秘密の情報の投入・本番への配布・実機での確認のような、人が行う工程があれば書きます。Issue に書いても、実行するのは人です。

```bash
gh issue create -R <repo> --title "<題>" --label "<種別>,<順番>,<宛先>" --body-file <本文のファイル>
```

pdca-harness（無人で Issue を進めるリポジトリ）に任せるラベルは、このスキルからは付けません。付けてよい Issue の条件は、`pdca-loop` スキルの `references/hypothesis.md` にあります。

### 5. 終わりまで見る

作業の区切りに open な Issue を見回り、止まっているもの、close の漏れ、merge 済みなのに open のものを見つけます。merge されたかは `gh pr list --state merged` で確かめます。作業の記録の索引は、git より遅れるためです。merge や close のあとは、計画書の Status と作業の記録を合わせます（`task-tracker` スキル）。別の作業の変更が PR に混ざっていたら、merge の前に人に示します。
