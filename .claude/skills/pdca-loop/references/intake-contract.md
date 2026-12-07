# 拾い上げ型の目標の約束（pdca-harness が満たすこと）

拾い上げ型の目標は、こうだいさんやメインのチャットが書いた既存の Issue を 1 件ずつ拾い、1 件 1 PR で既定のブランチへ出し、merge を人に任せる目標です。進行役のもとの流れは「願い → 契約 → 計画役が作った Issue → 目標ブランチ → main への PR 1 本」で、拾い上げ型はそこに足す型です。この文書は、拾い上げ型の約束と、その改修の仕様の元になる文書です。pdca-harness の README と設計書も、この文書を元として指します。拾い上げ型に固有の約束（§1〜§6）が進行役に入ったかどうかは、診断が §0 の方法で確かめます。

計画書は dotfiles の `claude/docs/plans/2026-09-28-autonomous-pdca-harness.md` を指します。

## 0. 診断がどう確かめるか

診断（pdca-loop の doctor）は、次の 3 つで止めを外します。進行役のソースの文字列の一致には頼りません。許可リストは JSON として読み、関数は読み込んで試します。

1. **能力の申告**: 進行役の `config/capabilities.json` です。進行役の改修が、自分のテストでこの申告と実装が合っていることを確かめます。
2. **訓練の記録**: 進行役の `ledger/drills/<名前>-<YYYYMMDD>-<HHMMSS>.json` のうち、いちばん新しいものです。あとで落ちた訓練を、前の合格で隠しません。通ったと数えるのは次をすべて満たす記録です。
   - `ok` が true で、`checks` が 1 つ以上あって全部真です（`{名前: 真偽}` か `[{ok}]` の形）。
   - intake・confine・remote-scope・allow-scripts の訓練は、`harnessCommit` が今の進行役の履歴に入っていて、その commit から今の作業ツリーまで、訓練ごとの柵のファイルが変わっていません（commit 済み・未 commit・新しいファイルのどれも）。柵を直したら、訓練をやり直します。
   - confine と allow-scripts の訓練は、記録に `fake: false` と書いてある本物の claude の記録です。tamper の訓練は `fake: true` でない記録です（今の進行役の tamper は fake を書かず、偽物の claude を受け付けません）。
   - 記録は ledger の下のファイルで、手で書けます。診断は、記録が本物の訓練の結果かどうかまでは確かめません。
3. **振る舞いの試し**: 診断が進行役の `src/guard.ts` を読み込み、関数に見本を渡して試します（秘密の形・C# のテストの判定）。

診断は約束をすべて確かめるわけではありません。改修の終わりの条件は、各段の訓練とテストで決めます（§6 の表）。

`config/capabilities.json` の形は次のとおりです。持たない能力は書きません。

```json
{
  "intake": true,
  "confinement": { "childUser": "pdca-agent", "acceptanceUser": "pdca-agent" },
  "remoteRefScope": "owned-with-default-guard",
  "allowScripts": true,
  "dotnet": true,
  "clonesRoot": "C:/pdca/clones"
}
```

## 1. goal.json と承認

```json
{
  "id": "original-card-battle-intake",
  "kind": "intake",
  "title": "sunbreak-pro/original-card-battle の拾い上げ",
  "repo": "sunbreak-pro/original-card-battle",
  "localPath": "C:/pdca/clones/original-card-battle",
  "baseBranch": "main",
  "approval": "preapproved",
  "preapprovedBy": "YYYY-MM-DD こうだいさんが会話で了承（内容）",
  "intake": {
    "label": "pdca:auto",
    "allowedAuthors": ["sunbreak-pro"],
    "excludeLabels": [
      "type:human",
      "status:frozen",
      "status:monitoring",
      "question",
      "needs-human",
      "state:needs-human",
      "pdca:needs-human",
      "area:art",
      "area:schema"
    ],
    "merge": "human",
    "maxAwaitingMerge": 3,
    "allowScripts": ["lint", "build", "test:run"],
    "denyScripts": ["unity:sync", "unity:check"],
    "allowCommands": ["dotnet build", "dotnet test"],
    "notes": "notes.md"
  }
}
```

- pdca-loop の `enroll --write` は、まず `goal.pending.json` を書きます。進行役は `goal.json` のない目標を読まないので、下書きのあいだは何も動きません。
- `notes.md` と `gates.json` を直し終えたあとで、`approve --approved-by` が `goal.json` を書きます。こうだいさんが会話で了承したことを `preapprovedBy` に残し、`contract.md` を `gates.json` から作り直します。進行役は最初の run でハッシュを固定します。
- 拾い上げ型の目標は、対象のリポジトリに目標の Issue も `goal/<id>` のブランチも作りません。両リポジトリの「Issue を立てるのはメインのチャットだけ」に合わせるためです。目標の止め（`pdca:halt` にあたるもの）と人の判断待ちは、`state.json` と進行役の側に持ちます。
- 固定するハッシュの範囲は、`contract.md`・`acceptance/`・`notes.md`・goal.json の `intake` 欄です。`notes.md` は役の指示文に入り、`intake` 欄には柵を緩める値（`allowedAuthors`・`allowCommands`）があるからです。
- `allowScripts` の名前は、リポジトリの直下の `package.json` の scripts ならそのまま（`lint`）、ほかのフォルダの `package.json` なら `<フォルダ>/<名前>`（`web/build`）と書きます。進行役は、名前を書いた `package.json` の scripts だけを許し、書いていない `pre`・`post` の scripts を含む形を拒否します。pdca-loop の `scriptsFromGates` は、`gates.json` の `npm --prefix <フォルダ> run <名前>` から、この形の名前を作ります。
- 承認前の空打ちでは、回帰の関門が起点ですべて通るのが正常です。拾い上げ型では、all-pass を注意書きなしで受け入れます。
- `localPath` は、人が作業しない専用の clone にします。完全性の検査は clone のすべての worktree を比べるからです。置き場は `clonesRoot`（既定 `C:/pdca/clones`）で、こうだいさんのプロファイルの外にします。閉じ込めのユーザーは、こうだいさんのホームのフォルダ（`%USERPROFILE%`）の下に届かないからです（§8）。

## 2. 拾う Issue

- 候補は、`intake.label` が付いた open の Issue です。ラベルを付けるのは、こうだいさんかメインのチャットだけです。進行役と AI の役は付けません。
- 書き手が `allowedAuthors` にない Issue は拾いません。公開のリポジトリでは、第三者の本文が無人の実装役の入力になるからです。
- 機械の足切りは pdca-loop の `triageIssues()` と同じ規則です。外すのは次の Issue です。
  - 除外のラベル（`intake.excludeLabels`）があるもの、開いた PR が指しているもの。
  - 子 Issue のチェックリストを持つ親、題が判断を求めるもの、題が `[人手]` で始まるもの。
  - 本文が `.claude/` を挙げるもの、触る範囲（Scope・触るファイルの節）に `.github/` があるもの。
  - 依存先の PR がまだ `origin/<baseBranch>` に入っていないもの、依存先を判定できないか永久に満たされないもの（別のリポジトリ・読めない値・自分自身・循環）。この判定は GitHub を見るので、進行役だけが行います。`triageIssues()` は、依存先がある候補に印を付けるだけです。
- 完了条件に人の目か実機の確認がある Issue は外しません。その条件は §4 のとおり PR の本文に回します。
- ラベルの付いた Issue を足切りで外すときは、黙って捨てずに、理由を Issue にコメントします。
- 拾った Issue には `goal:<id>` と `state:ready` だけを付けます。人の本文は書き換えません。同時に進める Issue は 1 本のままです。
- 依存は Issue の本文から読みます。書式は `依存する作業: #a, #b` と、フォームの本文の `### 依存する作業` です。旧い書式の `依存: #n`・`Parent: #n` と、見出しの `## 依存`・`### Parent` も同じ意味です。値の先頭が `なし` なら依存なしで、括弧の中の番号は拾いません。
- 依存先が満たされたかは、close されたかではなく、依存先の PR が `origin/<baseBranch>` に入ったかで決めます。依存先を名指しする merge 済みの PR が 1 本でも着地していれば、満たされています。名指しと数えるのは、題か本文の `close`・`fix`・`resolve` の `#d`、題の先頭か本文の行の先頭の `refs` などの `#d`、進行役の作業ブランチ `pdca/<目標>/<d>`、PR の番号が `#d` そのもの、のどれかです。文の途中の `refs #d` と、ほかの枝の最後の数字は数えません。満たされない依存先が 1 つでもある Issue は拾いません。
- 依存先の状態を GitHub から取得できなかった run では、依存のない Issue も新しく拾いません。コメントも記録の更新もせず、次の run で確かめ直します。
- 拾う順番は、`prio:`・`sev:`・番号の順です。
- `state:awaiting-merge` の Issue が `maxAwaitingMerge` 件たまったら、新しく拾いません。人の review が追いつかないまま PR を積まないためです。

## 3. 作業ブランチと PR

- 作業ブランチは `origin/<baseBranch>` から切ります。名前は `pdca/<goal>/<番号>` です。
- PR の base は `baseBranch` です。本文に `Closes #<番号>` と、人が確かめること（実機・目視・判断）を書きます。
- 進行役は拾い上げ型の PR を merge しません。`mergePull` を呼ばないことを、コードで強制します。検証を通った Issue は `state:awaiting-merge` にします。
- 人が merge したら、head が違っても完了として扱い、Issue が閉じたことを確かめて worktree を片付けます。
- 人が merge せずに閉じたら、その Issue だけを `state:needs-human` にします。
- main が進んで PR が衝突したときだけ、改善役に追いつきを頼みます。main が動くたびには追いつきません。

## 4. 合否

- 判定には `acceptance/check.mjs` と `acceptance/gates.json` を使います。中身は、プロジェクトの CI と同じ回帰の関門です。pdca-loop の `gates` が案を出し、check.mjs は pdca-loop の `templates/check.mjs` の写しです。
- check.mjs は、関門ごとに `status` を書きます。`pass`・`fail`・`timeout`（関門の上限で打ち切り）・`not-run`（判定全体の持ち時間で動かせなかったか、残り時間で打ち切った）・`blocked`（同じフォルダの依存の取得 `npm ci` などが落ちたので動かしていない）の 5 つです。
- 起点（作業ブランチの元の sha）で `fail` だった関門は、起点を 1 回取り直し、2 回とも `fail` だったものだけを合格に求めません。免除した関門の id と起点の sha は、PR の本文の「人が確かめること」に書きます。起点の結果は sha ごとに記録して使い回します。
- 起点で `timeout`・`not-run`・`blocked` が 1 件でもあれば、その起点は記録せずに取り直し、取り直しても同じならその Issue を人に回します。依存の取得そのものが起点で落ちたときも、免除せずに人に回します。
- Issue の判定で `not-run` か `blocked` があれば、改善役に回さずにその Issue を `state:needs-human` にします。`timeout` は、今の方針どおり不合格として改善役に回します。
- `gates.json` の `budgetMin`（既定 28 分）は、進行役の `acceptanceTimeoutMin`（30 分）より短くします。既定の 28 分で足りるのは、関門の実行が original-card-battle の 6 件で 93 秒、life-editor の 19 件で 394 秒だからです。
- Issue の完了条件（DoD）は、検証役 B が差分と Issue の本文を照らして判定します。指示文に「Issue の完了条件を満たしたか」の観点を足します。
- 機械で確かめられない条件（見た目・手触り・実機）は、満たしたとは扱わず、PR の本文の「人が確かめること」に回します。

## 5. 人に回す単位と止まり方

- 人の判断が要るときは、その Issue だけを `state:needs-human` にします。目標と run は止めず、次の Issue へ進みます。
- 完全性の違反・秘密の形・ガードフックの印の欠け・ログイン切れは、今までどおり run を止めます。
- 連続失敗の数は、目標ごとに持ちます。1 つのリポジトリの失敗で、ほかのリポジトリが止まらないようにするためです。
- 定時の起動では、AI 工程の上限（`maxStepsPerRun`）に当たった run を「延ばして終えた」として扱い、終了コード 0 で終えて「止まりました」のメールを送りません。今は上限のたびに終了コード 3 とメールが出るので、定時に起動すると同じメールが続きます。
- 目標の間の順番は、run ごとに回します。id の若い目標が利用枠を使い切って、ほかの目標が進まないことを防ぐためです。
- Claude Code の版が、書き換え拒否の訓練（tamper）が通った版と違うあいだは、AI の工程を起動しません。

## 6. 柵の追加と、診断が止めを外す条件

| 診断の項目 | 進行役の改修                                                                                                                                                                                                            | 診断が止めを外す条件                                                                                                                                                                                                                                  | 改修の終わりの条件                                                                                                                                                                                                                                                       |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 拾い上げ型の目標への対応 | `kind: "intake"` と §1〜§5                                                                                                                                                                                              | 申告 `intake: true` と、訓練 intake の記録                                                                                                                                                                                                            | 偽物の claude の訓練 intake が通る（ラベルの付いた Issue だけを拾い、PR を作り、merge せずに待ち、人の merge で片付く）                                                                                                                                                  |
| AI のコードの閉じ込め | 子の claude と判定スクリプト（check.mjs とそこから動く関門）を、専用のローカルユーザーで動かす。進行役（gh のログインを持つ）は今のユーザーのまま。判定の結果とログは、そのユーザーが書けるフォルダに出し、進行役が読む | 申告 `confinement.childUser` と `acceptanceUser` が同じユーザー、そのユーザーが有効で Administrators に入っておらず今のユーザーと違うこと、訓練 confine の記録（`fake: false`）                                                                       | 訓練 confine が通る。作業フォルダの中の node のファイルと、判定で動くテスト・設定（vitest のテスト・postinstall・.csproj のビルド時の処理）から、`gh auth token`・`git credential fill`・`%APPDATA%` の gh の設定・こうだいさんの clone の `.env` を試し、すべて失敗する |
| 工程の前後でリモートを比べる範囲 | リモートの比較を、進行役の名前（`pdca/*`・`goal/*`）に絞る。既定のブランチの動きは止めずに、新しい commit に工程の作業ブランチの commit が含まれないかを確かめる。「AI のコードの閉じ込め」のあとに入れる | 申告 `remoteRefScope: "owned-with-default-guard"` と、訓練 remote-scope の記録                                                                                                                                                                        | 訓練 remote-scope が通る（人の main への push では止まらず、工程の commit が main に現れたら止まる）                                                                                                                                                                     |
| 秘密情報の形の走査 | `SECRET_SHAPES` に Supabase の service_role の JWT・パスワードを含む Postgres の接続文字列・Supabase の個人トークン・`CLOUDFLARE_API_TOKEN=` などの代入を足す。anon の JWT は公開の値なので止めない                     | 診断が見本を `maskSecrets()` に通し、すべて伏せられること                                                                                                                                                                                             | 進行役のテスト                                                                                                                                                                                                                                                           |
| C# のビルドとテスト | 実装役の許可リストに `dotnet build`・`dotnet test` を足す。`*.Tests` のフォルダの `.cs` をテストとして守り、NUnit の `[Ignore]`・`[Explicit]` の追加を拒否する                                                          | 申告 `dotnet: true`、許可リストが 2 つを許し拒否していないこと、`isTestPath("Game.Tests/FooTests.cs")` が真。`Assert.Ignore(` と `Assert.Inconclusive(` の増加は拒否せず、検証役 B に確かめさせます（条件つきでテストを止める正当な使い方があるため） | 進行役のテストと、ガードフックへの直接の入力での拒否                                                                                                                                                                                                                     |
| 外や本番に届く npm scripts | 拾い上げ型の目標では、実装役が動かせる npm scripts を `intake.allowScripts` だけにする（許可リストとガードフックの両方）。`npx` の任意のパッケージと、`package.json` の scripts の書き換えも拒否する                    | 申告 `allowScripts: true` と、訓練 allow-scripts の記録（`fake: false`）                                                                                                                                                                              | 訓練 allow-scripts が通る（`npm run unity:sync` などと、scripts を書き換える形が拒否される）                                                                                                                                                                             |
| 進行役が書かせない場所 | 当面は `.claude/` を挙げる Issue を拾わない。`.claude/docs/` だけを開けるかは、headless の claude が `.claude/` に書けるかを今の版で測ってから決める                                                                    | （注意のまま）                                                                                                                                                                                                                                        | —                                                                                                                                                                                                                                                                        |

定時のタスクの登録は、pdca-loop の `schedule` が受け持ちます。進行役は登録の仕組みを別に持ちません。

## 7. notes.md の書き方

進行役の子の claude は `--setting-sources user` で起動するので、プロジェクトの CLAUDE.md・rules・skills を読みません。`notes.md` に要約を書き、実装役と検証役 B の指示文に差し込みます。

- 検証のコマンドの回し方（例: `npm --prefix web run build`。cd を使わない形）。
- 触ってはいけないファイルと、凍結中の場所（例: original-card-battle の `deck.ts`・TS の戦闘コア）。
- コードの約束（例: life-editor の i18n・デザイントークン・セクションの境界、original-card-battle の「View は計算しない」）。
- 迷ったときの扱い。体験が変わる分岐は仮定を置かずに `state:needs-human` に回します。life-editor の POLICY にある「ユーザー体験が変わる仕様分岐は実装で先行しない」決まりと同じ扱いです。
- 書かないもの: 秘密の値、本番の URL、人の連絡先。

## 8. 置き場・権限・ログイン

- 進行役は今のユーザー（gh・claude・Gmail のログインを持つ）で動きます。AI が書いたコードを動かす 2 つ（子の claude と判定スクリプト）だけを、専用のユーザーで動かします。同じユーザーにすると、そのコードから gh の資格情報（資格情報マネージャーと `%APPDATA%\GitHub CLI`）に届く道が残るからです。
- 専用のユーザーが届く必要があるのは、作業フォルダ（`workspacesRoot`）・専用の clone（`clonesRoot`）・判定の出力先・node と claude の実行ファイル・子の claude のログインの置き場です。どれもこうだいさんのプロファイルの外に置きます。逆に、こうだいさんのホームのフォルダ（`%USERPROFILE%`）の下に、専用のユーザーの権限を足してはいけません。
- 子の claude のログインは、進行役が渡します。こうだいさんが `claude setup-token` で作ったトークンを、setup のスクリプトがこうだいさんのユーザーだけが復号できる形（DPAPI）で保存します。進行役は工程ごとにそれを復号し、`CLAUDE_CODE_OAUTH_TOKEN` として子に渡します。子の `CLAUDE_CONFIG_DIR` は `C:\pdca\claude-home` です。
- 子の claude と判定スクリプトは、その場で起動するタスク `\pdca\agent-slot-1..3`（専用のユーザーの S4U ログオン）で動きます。進行役は `C:\pdca\spool\slot-N\control` に要求を書き、結果を `slot-N` から読みます。`control` に書けるのは進行役だけです。専用のユーザーで動かせないときは、こうだいさんのユーザーに戻して動かさず、止めます。
- 専用の clone と worktree の git の設定（`config`・`hooks/`・`info/`・worktree の `.git` ファイルなど）は、専用のユーザーが書けないように閉じます。進行役の git は https 以外の転送を使わず、外から渡された `GIT_CONFIG_*` を捨てます。
- 定時のタスクは、こうだいさんのユーザーの対話ログオンで動きます（life-editor の register-routines.ps1 と同じ形）。サインインしているあいだだけ動きます。

## 9. 決まったことと、まだ決まっていないこと

次の 4 つは決まっています。決めた経緯は、dotfiles の `claude/docs/decisions/2026-10-07-pdca-no-unattended-goals-and-intake.md` にあります。

- **計画書の Scope**: 「life-editor のリポジトリには触らない」を、「拾い上げ型の目標で、`pdca:auto` の Issue だけを PR にする。merge はしない。目標の Issue は作らない」に改めます。original-card-battle も同じ扱いです。
- **リモートの比較の範囲**: 診断の「工程の前後でリモートを比べる範囲」が見る比較を、進行役の名前に絞ります。ただし、AI のコードの閉じ込めを先に入れます。進行役は、閉じ込めが設定されていない拾い上げ型の目標を動かしません。そのため、絞った比較が効くのは閉じ込めの下だけです。
- **閉じ込めのユーザーの分け方**: 進行役は今のユーザーのまま動き、子の claude と判定スクリプトだけを専用のユーザーで動かします（§8）。
- **起票と merge の決まり**: 進行役が作る PR と `state:*` のラベルだけを、各プロジェクトの POLICY の例外として書きます。書くのは、こうだいさんが各プロジェクトのメインのチャットで行います。

あわせて、pdca-harness に未 commit で残っていた目標 3 つ（csv-import・ui-redesign・pair）は、回してよいと決まりました。

まだ決まっていないのは、判断の窓口です。進行役の `state:needs-human` と Gmail にするか、life-editor の判断キュー（`.claude/comm/decisions/`）に寄せるかを決めます。決まるまでは、今の仕組みの `state:needs-human` と Gmail を使います。
