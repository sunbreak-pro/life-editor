---
name: finished-work
description: マージ済みで終わった git worktree と、張り付いた Claude Code のセッションを一覧にし、確認を取ってから worktree を消す。ブランチだけの整理と、Orca の作業場所の状態の書き換えには使わない。Triggers include "片付けて", "終わった作業を整理", "worktree 掃除", "マージ済みを消して", "finished-work".
---

# finished-work — 終わった worktree を一覧にして、確認してから片付ける

スクリプトは Git Bash で `node ~/.claude/skills/finished-work/scripts/<名前>.mjs` と動かします。以下では `S=~/.claude/skills/finished-work/scripts` と書きます。どちらも `--help` で使い方を出します。

## 区分

| 区分           | 意味                                                                                                   | 候補にするか                         |
| -------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| merged         | ブランチの PR がマージ済みで、手元のコミットが PR か origin の既定ブランチに入っている                 | します                               |
| stale-detached | detached HEAD で変更がなく、最終コミットが `--days`（既定 7）日より古い。Workflow や無人ループが作る形 | します                               |
| unknown        | PR を調べられない・マージ後にコミットがある・PR が閉じられただけ、など。表に出すが候補にしない         | しません。パスを引数で渡せば消せます |
| active         | PR が開いている・PR がない・最近の detached・本体の作業コピー                                          | しません                             |

本体の作業コピー（`git worktree list` の先頭）は一覧に入れません。`.claude/settings.local.json` だけの変更は、Claude Code が許可を足すと書き換わるだけなので、未コミットに数えません。

## 手順

1. **一覧を作る。** `node $S/list-finished.mjs --out <scratchpad>/finished.json` を動かします。既定では `~/orca`・`~/dev`・`~/workspaces` から本体を探し、その worktree を全部見ます。場所を絞るときは `--root <dir>` を足します。読み取り専用で、`--out` のファイル以外には書きません。gh を worktree の数だけ呼ぶので 10〜20 秒かかります。
2. **dry-run を動かす。** `node $S/remove-finished.mjs --from <scratchpad>/finished.json --dry-run` を動かします。何も消さず、行ごとに「消します」か「飛ばしました」と理由を出します。
3. **一覧と dry-run の結果を見せる。** list の表（区分・パス・ブランチ・PR 番号とマージ日・最終コミット日・未コミット / 未追跡の数・張り付いたセッションの PID と最終発言日・理由）と、区分ごとの件数を見せます。続けて dry-run の「消す数・飛ばす数」と、飛ばした行の理由を見せます。dry-run の先頭に「本番ではここで止まります」と出ていれば、それも伝えます（下の「セッションの扱い」）。
4. **聞く。** 消すのは取り消せないので、AskUserQuestion で「全部消す / 未コミットのないものだけ / やめる」を聞きます。「全部消す」なら `--include-dirty` を足します。飛ばした行を名指しで消したいと言われたら、下の「既定で飛ばすもの」のフラグをパスごとに付け、もう一度 dry-run を見せてから聞き直します。
5. **消す。** 了承を得たコマンドから `--dry-run` を外して動かします。ブランチは既定で残します。こうだいさんが頼んだときだけ `--delete-branch` を足します。このフラグは区分が merged の行にだけ効き、PR がマージ済みのローカルブランチを `git branch -D` で消します。
6. **報告する。** 消した数・飛ばした数と理由・失敗を伝えます。

## 既定で飛ばすもの

remove は、引数で直接渡したパスにも list と同じ判定をかけます。次の行は既定で飛ばし、理由を表示します。どのフラグも、こうだいさんがその行を名指しで頼んだときだけ、パスごとに付けます。

| 飛ばす条件                                                                                                       | 消すときのフラグ                        |
| ---------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| 区分が active か unknown です（PR が開いているものを含みます）                                                   | `--allow-active <path>`                 |
| HEAD がどのローカルブランチにも origin のどのブランチにも入っていません（`git branch -a --contains <sha>` が空） | `--allow-unreachable <path>`            |
| 中のファイルか、その worktree の git の HEAD が直近 2 時間以内に更新されています（無人ループが動いている備え）   | `--allow-recent <path>`                 |
| 未コミット・未追跡があります                                                                                     | `--include-dirty`（全部の行に効きます） |

HEAD がどのブランチにもない行は、表示される短い sha と、消すとそのコミットを取り戻しにくくなることを伝えます。

## セッションの扱い

- 作業フォルダを特定できない claude.exe（`--resume` がないものなど）が 1 つでもあるときと、プロセス一覧を取れなかったときは、remove は何も消さずに止まります（終了コード 3）。表示される PID の数と理由を伝えます。Orca で該当セッションを閉じるか、こうだいさんに確認してから `--ignore-unknown-sessions` を付けます。
- remove は、Claude Code のセッションが開いている worktree を飛ばします。Windows では、プロセスの作業フォルダになっている間はフォルダを消せないためです。セッションの記録の最初の cwd（始めたフォルダ）を正とし、最後の cwd が違えば両方のフォルダを使用中とみなします。
- 飛ばした行は、PID とパスをこうだいさんに伝え、Orca でそのタブを閉じてもらいます。閉じたら手順 1 からやり直します。
- `--stop-sessions` は、こうだいさんが「止めて消して」と頼んだときだけ使います。止める直前に、その PID がまだ claude.exe で、起動日時が一覧を取ったときと同じかを照合し、違えば止めません。claude.exe だけを止めるので、Orca のターミナルがフォルダを使っていれば消せずに失敗します。

## 守ること

- Orca の作業場所の状態（`orca-data.json`）は Orca が書き換えているので触りません。消したあとは、Orca 側で該当の作業場所を完了にしてもらうよう報告に書きます。
- remove は各パスについて、本体の `git worktree list --porcelain` に載っていること、先頭（本体）でないこと、中の `.git` がファイルであることを確かめてから消します。
- `git worktree remove` が権限のエラー（OneDrive の ReparsePoint + ReadOnly など）で失敗したときだけ、PowerShell 7.2 以上の pwsh の `Remove-Item -Recurse -Force` で消して `git worktree prune` します。権限のエラーかどうかは、git の出力のうち削除の失敗を言う行だけを、パスを除いてから見て決めます。パスは環境変数で渡します。pwsh がないか 7.2 より古ければ、強制削除はせず、手順を表示して飛ばします。権限以外の理由で git が断ったときも、飛ばして理由を出します。
- 先頭が `-` のブランチ名は、git と gh に渡さずに飛ばします。
- `~/workspaces/<repo>/_goal-*` は pdca-harness の進行役が作る作業場所です。進行役の run が動いている間（タスク `pdca-harness-run` が実行中の間）は消しません。remove はこれを確かめないので、`_goal-*` の行を消す前に、手順 5 の直前で次を動かします。

  ```bash
  powershell -NoProfile -Command "(Get-ScheduledTask -TaskName pdca-harness-run -ErrorAction SilentlyContinue).State"
  ```

  `Running` と出たら、`_goal-*` の行を消さずに飛ばします。run が終わってから手順 1 からやり直します。`Ready` か `Disabled` と出たときと、何も出ない（タスクが登録されていない）ときは、消してかまいません。
