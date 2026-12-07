---
name: life-editor-note
description: life-editor の Note をスクリプトで作る。報告書の索引を指す Note を 1 件置くときと、月間報告のように本文を持つ Note を作るときに使う。報告書ごとの控えは作らない。MCP が未登録でも scripts/le-note.mjs が動く。Memo（日記）と Task は対象外。Triggers include "Note に残して", "life-editor に記録", "ノートにして", "life-editor-note".
---

# life-editor-note — life-editor に Note を作る

報告書と Artifact と Note の対応は、報告書の索引が持つ（`html-report` スキルの「索引への登録」の節）。そのため、報告書を発行するたびに Note を作ることはしない。life-editor の側には、索引を指す Note を 1 件だけ置く。

## 索引を指す Note を置く

life-editor の Note の一覧から索引へ行けるようにするための Note である。1 件だけ置き、増やさない。スクリプトは、同名の Note があると日付付きの別の Note を作る。そのため、先に Note の一覧で題「報告書の索引」を探し、すでにあれば作らない。作る前に、題・本文・タグをこうだいさんに見せて承認を得る。

```
node ~/.claude/skills/life-editor-note/scripts/le-note.mjs \
  --title "報告書の索引" --kind 道具 \
  --url <索引の URL> \
  --summary "Claude Code が出した HTML の報告書を、プロジェクトをまたいで引ける一覧"
```

索引の URL は `html-report` スキルの「索引への登録」の節にある。出力の `created note <id> ... url-in-body=yes` を報告に書く。`NO` なら本文が入っていないので、そのまま報告する。

## 月間報告のように本文を入れるとき

月間報告の Note は、報告書の控えではなく、1 か月の変化を本文に書く Note である。そのため、「報告書ごとの控えは作らない」の対象に入らない。本文を持つ Note を作るときは、次の 3 つを足す。月次の定時実行（`automation/harness-monthly.md` の「月間報告の Note のルール」）がこの形を使う。

- `--body-file <Markdown のファイル>`: URL と要点のあとに本文を入れる。見出し・段落・箇条書きだけで書く。
- `--pin`: 作った Note をピン留めする。
- `--only-tag`: `proj/<slug>` を付けず、`--tag` の 1 つだけにする。

## 何が Note に入るか

「URL」「要点」「ファイル」の見出しと、末尾に種別・日付の 1 行が入る。`--body-file` を渡したときは、要点のあとに本文が入る。

タグは `proj/<slug>` と `開発`（`--tag` で変えられる）の 2 つが付く。slug は `life-editor-bridge` と同じ順で決まるので、`le.mjs pull` からこの Note も見つかる。名前を変えたいときは `--project` を渡す。

## 制約

- **本文は Markdown（見出し・段落・箇条書き）だけで書く。** `generate_content` の callout / table / codeBlock で作った Note は、DB には入るのに画面では本文が空に見えた（原因は未確定。編集器がその部品を知らないか、外部作成時の同期の取りこぼし）。Markdown で書き直した Note は本文が入ることを確認済み。
- 同名の Note があれば、日付付きの別の Note を作る。上書きはしない。
- 環境変数 `LIFE_EDITOR_MCP_ENTRY` と `LIFE_EDITOR_SUPABASE_*` が要る。未設定ならスクリプトが最初に止まる。
- `--dry-run` で送る本文だけを表示できる。
- Artifact の URL は非公開が既定。life-editor から開くには claude.ai にログインしている必要がある。
