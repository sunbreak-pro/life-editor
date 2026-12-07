# 担当ごとの作業場所と触るファイルの対応表の形

`scope-overlap.mjs` が読む対応表の書き方です。対応表はプロジェクトに置き、場所を `.claude/issue-workflow.md` の `## 設定値` の `workspaceMapPath` に書きます。値は絶対パスか、リポジトリの直下からの相対パスです。対応表がどのファイルをどの担当に割り当てるかの元になる文書は、その対応表だけです。スキルやルールには glob を写さず、対応表を指します。

対応表は 1 つの JSON のオブジェクトです。どの項目も省けます。省いた項目の検査は行いません。

| 項目 | 形 | 意味 |
| --- | --- | --- |
| `lanes` | `{ "<作業場所の名前>": { "paths": [glob], "exclude": [glob], "anyLane": true/false, "note": "…" } }` | 担当の区分ごとに、持つファイルの glob を書きます。名前は、作業場所のフォルダ名と同じにします。`--branch` や引数なしの検査は、ブランチを持つ作業場所のフォルダ名から担当の区分を決めるためです。 |
| `lanes.<名前>.anyLane` | `true` | 作業場所を持たず、どの担当が触ってもよいファイルの組です。担当の区分の外の報告に出しません。同じファイルの検査だけを受けます。 |
| `fallbackLane` | `{ "name": "…", "paths": [glob] }` | どの区分も持たないファイルの受け皿です。持ち主の数には数えません。 |
| `crossCutting.lanes` | `["<作業場所の名前>"]` | 持ち分を持たずに区分をまたいで動く作業場所です。担当の区分の外の報告を飛ばすので、同じファイルの検査だけが頼りになります。`lanes` に同じ名前を書くと、`--check-map` が誤りにします。 |
| `hubs` | `[{ "kind": "append" / "generated" / "owner-only", "paths": [glob], "how": "…" }]` | 複数の作業が触る共有ファイルの扱いです。下の表のとおりに判定を変えます。`how` は対処の文で、出力にそのまま出ます。 |
| `mainName` | `"<名前>"` | main checkout を担当の区分として数えるときの名前です。省くと `main` です。hook と `task-tracker` も main checkout を `main` と呼ぶので、そろえるなら省きます。 |
| `hubs[].owners` | `["<名前>"]` | `owner-only` のファイルを書いてよい作業場所の名前です。main checkout は `mainName` の名前で数えます。 |
| `hubs[].recordBranches` | `true` | `owner-only` のファイルを、設定の `recordBranchPattern` に当たる記録のブランチからなら、だれが書いてもよいことにします。 |
| `serialRules` | `{ "migrationDir": "<フォルダ>", "migrationPattern": "<正規表現>" }` | データベースの構造を変えるファイルの番号の重なりを調べます。正規表現の 1 つめの組が番号です。git が衝突なしに merge できても、同じ番号が 2 つあると適用の道具が失敗するためです。 |

`hubs` の種類ごとの判定は次のとおりです。

| kind | 同じファイルを別の作業も触るとき |
| --- | --- |
| `append` | merge-tree が衝突を出さなければ INFO、出せば BLOCK です。merge-tree を回していない検査（`--paths`・`--issues`）では WARN（未確認）です。 |
| `generated` | INFO です。手で合流させず、merge のあとに作り直します。 |
| `owner-only` | `owners` に入っていない作業場所が触ると、相手がいなくても BLOCK です。 |

`.claude/comm/` の下と、設定の `trackerDir`（既定は `.claude`）の下の `memory/`・`history/` のファイルは、セッションごとに書き換わる記録なので、作業場所の未 commit の変更と計画書の Scope の判定から外します。

対応表を直したら、`node ~/.claude/skills/worktree-policy/scripts/scope-overlap.mjs --check-map` を打ちます。どのファイルにも当たらない glob と、2 つの区分が持つファイルを出します。
