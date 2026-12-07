---
name: life-editor-bridge
description: life-editor を他プロジェクトの外部記憶にする。セッションの最初に前回の判断と次の作業を取り出し、判断は Note、次の作業は Todo に残す。Issue の代わりにはしない。Triggers include "前回の続き", "文脈を思い出して", "判断を残して", "次にやることを控えて", "le pull".
---

# life-editor-bridge — life-editor を外部記憶として使う

## 何を置き、何を置かないか

| life-editor に置く           | GitHub に残す                     |
| ---------------------------- | --------------------------------- |
| 判断の控えと調査結果（Note） | Issue・PR・CI・ラベル・マージ状態 |
| 次にやること（Todo）         | 課題の状態遷移と担当              |
| プロジェクトを跨いだ一望     | コードの diff と人のレビュー      |

GitHub は在庫棚（何があるかの正確な台帳）、life-editor は献立表（今日何を作るか決めて記録する場所）です。**Issue の代替にはしません**。課題状態の元を移すと、ステータスが 2 値しかないこと・コメントが無いこと・後勝ち同期で記録が消えることが効いてきます。

ローカルの `.claude/memory/` と `.claude/history/`（task-tracker が書く）はそのままです。life-editor に上げるのは、**プロジェクトを跨いで見たいもの**だけにします。

## 手順

スクリプトの場所は `~/.claude/skills/life-editor-bridge/scripts/le.mjs`。以下は `S=~/.claude/skills/life-editor-bridge/scripts/le.mjs` を置いた形で書きます。

### 1. セッションの頭で取り出す

```
node $S pull
```

未完了の Todo と Note の一覧が出ます。本文が要るものだけ `node $S read --id <id>` で開きます。タグがまだ無ければその旨が出るので、初回は何もせず先へ進みます。

### 2. 判断が出たら Note に残す

```
node $S note --title "<短い名前>" --kind 判断 \
  --summary "結論の 1 行目" --summary "2 行目" \
  --url "<Artifact の URL があれば>" --ref "src/x.ts:42"
```

`--kind` は、html-report の種類（判断 / 調査 / 進捗 / 画面検証 / 計画書 / UI/UX案）か、どれにも当たらないときの 記録 のどれかです。同名の Note があれば日付を付けた別 Note になります（控えは上書きしません）。

### 3. 次にやることを Todo に足す

```
node $S todo --title "<やること>" --body "<背景 1〜2 文>" --due YYYY-MM-DD
```

同名の未完了 Todo があれば二重起票しません。終わったら `node $S done --id task-...`。

### 4. 接続を確かめる

```
node $S config
```

解決したプロジェクト名・タグ・接続先・足りない環境変数を出します。書き込みはしません。

## タグ規約

プロジェクトの分離はタグ 1 本です。`proj/<slug>` と `開発` の 2 つが自動で付きます。life-editor の Connect（Tag hub）で `開発` を開けば全プロジェクトが並び、`proj/<slug>` で 1 つに絞れます。

プロジェクト名は上から順に決まります。`--project` 引数 → 環境変数 `LIFE_EDITOR_PROJECT` → 最寄りの `.claude/life-editor.json` の `project` → git remote origin のリポジトリ名 → フォルダ名。worktree で名前がブレるのが嫌なら `.claude/life-editor.json` に `{"project": "<名前>"}` を置きます。

## 制約

- **本文を書き換えるサブコマンドはありません**（作成と完了だけ）。life-editor の同期は後勝ちで、2 つのセッションが同じ本文を更新すると片方が無言で消えます。機能が無いことで防いでいます。書き足したいことがあれば、新しい Note を作ります。
- **Note の本文は Markdown（見出し・段落・箇条書き）だけ**にします。`generate_content` の callout / table / codeBlock で作った Note は、画面で本文が空に見えるためです。`life-editor-note` と同じ制約です。
- `read` の出力は改行が落ちて 1 段落に見えることがあります。MCP が返す `contentText` の作りによるもので、画面側の本文は壊れていません。
- 環境変数 `LIFE_EDITOR_MCP_ENTRY` と `LIFE_EDITOR_SUPABASE_URL` / `_ANON_KEY` / `_EMAIL` / `_PASSWORD` が要ります。未設定ならスクリプトが最初に止まります。
- life-editor は移行中（Electron + Capacitor + Supabase）です。壊れたときはこのスクリプトが失敗するだけで、プロジェクト側の作業は止めません。**止まったら諦めて先へ進みます。**

## 近いスキルとの違い

`life-editor-note` は、報告書の索引を指す Note と、月間報告のように本文を持つ Note を作るスクリプトです。こちらは開発中の判断と次アクションをプロジェクト単位で出し入れするものです。両方 life-editor に書きますが、目的が違うので統合しません。
