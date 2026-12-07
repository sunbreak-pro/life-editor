---
name: pdca-loop
description: いまのプロジェクトを pdca-harness の無人ループに載せる準備を、診断から段階を踏んで整える。次の目標を小さな Issue に分ける下書きも扱う。/loop・/schedule などの単純な反復（execution-router の担当）と、pdca-harness 本体の改修には使わない。Triggers include "PDCA を回して", "自動で Issue に着手", "pdca-harness に載せて", "無人ループの準備", "仮説を Issue に", "pdca-loop".
---

# pdca-loop — プロジェクトを pdca-harness の無人ループに載せる入口

pdca-harness（工程ごとに `claude -p` を新しく起動し、Issue のラベルで計画・実装・検証・改善を回す進行役）に、いまのプロジェクトを載せます。こうだいさんやメインのチャット（そのプロジェクトのメインの会話の Claude Code）が書いた Issue のうち、`pdca:auto` が付いたものを、進行役が 1 件ずつ PR にする形です。この形を「拾い上げ型の目標」と呼びます。

スクリプトは Git Bash で `node ~/.claude/skills/pdca-loop/scripts/pdca-loop.mjs <サブコマンド>` と動かします（PowerShell なら `node $HOME\.claude\skills\pdca-loop\scripts\pdca-loop.mjs`）。以下では `node $S` と書きます。

## 段と、段ごとの進めてよい条件

| 段              | コマンド                                 | 書くもの                                                                      | 進めてよい条件                                                                                                                |
| --------------- | ---------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1. 診断         | `node $S doctor`                         | なし（git と GitHub は読むだけ）                                              | いつでも                                                                                                                      |
| 2. 判定の案     | `node $S gates`                          | なし                                                                          | いつでも                                                                                                                      |
| 3. 目標の下書き | `node $S enroll --write`                 | 進行役の `goals/<repo>-intake/`（`goal.pending.json`）と専用の clone          | 診断が「目標の登録（enroll）: 進めます。」と言ったとき（了承は要りません）                                                    |
| 4. 承認         | `node $S approve --approved-by "<記録>"` | 同じフォルダの `goal.json` と `contract.md`（`goal.pending.json` は消します） | 同じ診断の結果で、notes.md と gates.json を直し終え、了承があるとき                                                           |
| 5. 定時の起動   | `node $S schedule --apply`               | Windows のタスク `pdca-harness-run`                                           | `node $S schedule` が「登録できます。」と言い、了承があるとき（進行役と、進行役に置いたすべての拾い上げ型の目標を点検します） |
| 6. 仮説の段階   | `references/hypothesis.md` の手順        | html-report の報告だけ                                                        | いつでも                                                                                                                      |

doctor と gates は、ファイルにも GitHub にも書きません（git と gh は読むだけです）。enroll は `--write` を、schedule は `--apply` を付けなければ、中身を表示するだけです。`enroll --out <フォルダ>` は、そのフォルダの下の `<repo>-intake/` に下書きを書きます（リポジトリと進行役の中には書けません）。`node $S status` は定時のタスクの状態と進行役の status を出します（進行役が ledger/settings を書き直します）。

## 手順

こうだいさんに了承や操作を頼む説明は、pdca-harness の `docs/human-action-template.md` の 8 つの欄の並びで書きます。対話で書くときの読み替えと、pdca-harness のフォルダの見つけ方は、`references/human-action.md` にあります。止めの報告・承認・定時の起動の登録・`pdca:auto` を付ける依頼のどれで頼むときも、1 つのプロジェクトを外すときも同じです。

1. **診断する。** プロジェクトのフォルダで `node $S doctor` を動かします。止めか不明が 1 件でもあると終了コード 1 で終わります。一覧が標準出力に出ていれば、スクリプトの失敗ではありません。
2. **止めと不明を報告する。** 各行の項目名・足りないもの・直し方（→ の行）を、診断した日付と一緒に伝えます。人が直す止めは、同じ並びで操作ごとに書きます。止めの多くは進行役の改修待ちです。改修は、dotfiles の `claude/docs/plans/archive/2026-10-07-pdca-harness-intake-prompt.md` のセッションで、こうだいさんの承認のもとで行います。この会話では、進行役の柵（`src/guard.ts`・`src/integrity.ts`・`config/hooks/`・`config/settings-unattended-*.json`・`config/capabilities.json`・`ledger/drills/`）を書き換えません。
3. **判定の案を見せる。** `node $S gates` が、CI か package.json から判定に使うコマンドを並べます。「案から外したステップ」と「失敗を隠す書き方の scripts」も読み、重すぎる関門や外に届く関門がないかを確かめます。
4. **下書きを書く。** 診断が enroll を「進めます。」と言えば、了承を待たずに `enroll --write` を動かし、書いた場所を報告に書きます。進行役は `goal.pending.json` の目標を読まないので、まだ何も動きません。
5. **下書きを直す。** `notes.md` の 1 行目の印（ひな形のまま）を消し、`references/intake-contract.md` §7 に従ってプロジェクトの決まりを要約します。`acceptance/gates.json` も直します。進行役の run が動いている（診断の「動いている run」が止め）ときは書きません。
6. **承認する。** 了承を得たら、`--approved-by` に了承の日付と中身を書いて `approve` を動かします。`contract.md` を gates.json から作り直し、`goal.json` を書きます。続けて、進行役のリポジトリで `goals/` を commit します（診断の「目標を指定しない run が拾う目標」が、commit されていない目標を止めます）。次の run で進行役がハッシュを固定し、そのあとに書き換えると run が止まります。
7. **定時の起動を登録する。** 了承を得たら `schedule --apply` を動かします。毎日 11:47 から 2 時間のあいだ、指定の間隔で進行役の run が起動し、進行役のすべての目標を回します。夜は起動しません。電源が切れていて逃した回は、あとから追いません。サインインしているあいだだけ動きます。取り消しは `schedule --remove` です。
8. **拾う Issue を決めるのは、こうだいさんかメインのチャットです。** 無人で仕上がると判断した Issue にだけ `pdca:auto` を付けます。このスキルからはラベルを付けません。

1 つのプロジェクトだけを外すときは、定時のタスクを残します。`node $S status` で、その目標に作業中の Issue と PR がないことを確かめ、`pdca:auto` のラベルを外します。そのうえで、run が動いていない（診断の「動いている run」が OK の）ときに、人が進行役の `goals/<repo>-intake/` を外へ移して commit します。進行役の定時の起動をすべて止めるときだけ、了承を得て `schedule --remove` を動かします。

## 仮説の段階

次の目標を決める段と、目標を Issue に分ける段は、AI が下書きし、こうだいさんが 1 回だけ裁定します。無人のループには入れません。手順と根拠は `references/hypothesis.md` にあります。

## 守ること

- `approve`・`schedule --apply` は、動かす直前にこうだいさんに聞き、この会話で了承したときだけ動かします。前の会話の了承は数えません。`enroll --write` は進行役が読まない下書きを書くだけなので、了承を待ちません。
- 秘密のファイルは名前だけを扱います。`.env` などを開いて中身を読みません。
- このスキルは、プロジェクトのリポジトリにファイルを書きません。拾い上げ型の目標は進行役の側に置きます。
- 訓練の記録を含む進行役の PR は、GitHub の Create a merge commit で merge します。squash すると訓練を回した commit が main に残らず、診断が記録を無効と見ます。

## execution-router との違い

`/loop`・`/schedule`・OS の定時実行のどれを使うかを決めるのは execution-router です。このスキルは、pdca-harness の定時のタスク `pdca-harness-run` の登録だけを扱います。

## 参照

- `references/intake-contract.md`: 拾い上げ型の目標で進行役が満たす約束と、診断が何を見て止めを外すかです。
- `references/hypothesis.md`: 仮説の段階の手順と、実験の結果です。
- `references/human-action.md`: こうだいさんに手を動かしてもらうときの説明を、対話で書くときの読み替えです。並びと欄ごとの決まりの元になる文書は、pdca-harness の `docs/human-action-template.md` です。
- 進行役の設計の元になる文書は、pdca-harness の `docs/design.md` です。
