---
paths:
  - ".claude/docs/vision/plans/**"
  - "shared/src/**"
  - "web/src/**"
---

# 画面が変わる計画は、デザインシステムと試作で UI / UX を確かめてから書く

> 2026-10-28 こうだいさんの決定（[画面が変わる計画は先に UI / UX を確かめる決定](../decisions/D-20261028-main-1.md)・#2372）。案を書き込む場所は、2026-12-04 に新しい Artifact へ切り替えました（[試作を Design の Artifact に作り直して切り替える決定](../decisions/2026-12-04-prototype-on-design-artifact.md)・#2963）。計画書に書く欄は [`_TEMPLATE.md`](../docs/vision/plans/_TEMPLATE.md) の「UI / UX の確認」節。

新しい機能と、見た目や操作の流れが変わる改修は、実装に入る前に画面の案を試作の中に作り、こうだいさんが確かめてから計画書を確定します。文字だけの計画書では、出来上がった画面が思っていたものと違うと実装のあとで分かり、作り直しになるためです。

## 対象

- **対象**: 新しい機能、画面・パネル・部品の追加、見た目や操作の流れが変わる改修。
- **対象外**: 見た目の変わらないバグ修正、リファクタ、docs、MCP の道具のように画面を持たない変更、1 画面の数 px のずれを直すだけの修正。

## 使うもの

- **デザインシステム**: Artifact の「Life Editor」（https://claude.ai/artifact/KPdEWuLhoeL9MdzRRa43Aa）。色・文字・余白・部品・文言の決まりはここに従います。値の元はコードの `shared/src/styles/tokens.css` なので、食い違ったらコードを優先し、ずれを報告に書きます。
- **案を書き込む場所**: Design 型の Artifact「Life Editor 現行版の試作」（https://claude.ai/artifact/5MgWBVJL57LKpU2VDUApLu）。今の画面の外枠と操作を写した、動く試作です。2026-12-04 の main（`da20710e0`）をもとに作りました。新しい画布にゼロから描くより、今の画面と同じ外枠のまま見比べられるので、案はここに足します（2026-10-28 こうだいさんの指示）。
  - 外枠は `Main.dc.html`（Desktop）と `Mobile.dc.html`（スマホ幅）です。外枠が、画面ごとの部品（`Briefing`・`Schedule`・`Materials`・`Connect`・`Settings` の `.dc.html`）を読み込みます。部品を直すと、外枠の中の画面も変わります。
  - 部品の決まりと、書式の誤りで黙って壊れる所は、Artifact の中の `project/docs/CONTRACT.md` にあります。
- **古い試作**: Artifact「Life Editor試作完成」（https://claude.ai/artifact/EB8yXcEMXDvtE6E2iT6GC7）は、Claude Design から移した写しです。消した機能（集中・分析・アプリなど）が残っているので、案は書き込みません。理想 UI,UX のページを読むために残してあります。

## 手順

1. **デザインシステムと試作を読む**: どちらも `Artifact` ツールの `read` で読みます。デザインシステムの部品の説明は `project/README.md` と `project/components/*/README.md` にあります。試作は、先に `project/docs/CONTRACT.md` を読み、対象の画面のファイルを読みます。今の UI は、Chrome（claude-in-chrome）で試作の URL の末尾に `#play-Main`（Desktop）か `#play-Mobile`（スマホ幅）を付けて開き、該当の画面を撮って確かめます。
2. **今の形が古くなっていないかを確かめる**: 試作は 2026-12-04 の写しです。対象の画面を変えた commit がそのあとに無いかを `git log` で見て、あれば先に試作の今の形を直します。古い形と案を見比べさせないためです。
3. **試作に案を足す**: 対象の画面のファイルを scratchpad に落として編集し、Artifact の中の `project/tools/dc-lint.mjs.txt` の検査を通してから、変えたファイルだけを `Artifact` ツールで発行します。案には次を入れます。
   - 今の形を消さず、切り替えて見比べられるようにすること。その画面のファイルに、切り替えの値（「今の形」と案の名前）を Tweaks の項目として足し、対象の部分だけが切り替わるようにします。画面全体が変わる案は、その画面のファイルを複製して別の枠にします。
   - 今の形で困っていること、どの案でも削らない機能の一覧（コードから洗い出す）、各案の Desktop と Mobile（768px 未満）の配置。
   - 4 つの状態（読み込み中・空・エラー・通常）と、操作の途中の画面（追加・編集中・ドラッグ中など）。
   - 案が割れるときは 2〜3 案。違いを 1 行ずつ添えます。

   発行したら、Chrome で開いて描画を確かめます。この型は書式の誤りを黙って無視するので、検査が通っても画面が欠けていることがあるためです。

4. **こうだいさんに確かめてもらう**（👀 の Gate）: 試作の URL と、どの枠のどの切り替えで見るかを渡し、どの案にするかと直すところを聞きます。直しも同じ手順で入れます。返事を待つあいだは、計画書の画面に関わらない部分か、別の作業を進めます。
5. **計画書を書く**: 採った案の場所（試作の URL・枠の名前・切り替えの名前）・こうだいさんの返事を「UI / UX の確認」節に書き、採らなかった案を「検討した代替案」の表に書きます。Scope と Steps は採った案をもとに決めます。
6. **実装する**: 計画書が確定してから実装に入ります。実装中に案と違う画面にしたくなったら、自分で決めず、現計画を続けて、最後の報告のあとに AskUserQuestion で聞きます（方針「実装中スコープ凍結」。[`POLICY.md`](../comm/decisions/POLICY.md)）。

## 補足

- 実装した画面は、merge のあとに chat-main が実ブラウザで撮り、採った案と比べます（`design-critique` スキル）。dev server と実ブラウザは chat-main だけが使います（CLAUDE.md §7.4）。試作の描画の確認も Chrome を使うので、chat-main が行います。
- 値をコードへ戻すときの読み替え（px と Tailwind・`lumen-*` の対応）は [`docs/design/README.md`](../docs/design/README.md) の「調整した案を実装へ戻す手順」に従います。
- Web / Mobile の UI デザインの追跡の元は、Epic #321 と [`docs/requirements/mobile-scope.md`](../docs/requirements/mobile-scope.md) と Issue 群です（[追跡の元を付け替える決定](../decisions/D-20260730-tags-1.md)）。ClaudeDesign の brief の作り方だけは [`archive/2026-07-04-claudedesign-screen-design-fanout.md`](../archive/2026-07-04-claudedesign-screen-design-fanout.md) を見ます。
