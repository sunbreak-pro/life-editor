# 切り替え式モックアップ（UI/UX 案）の書き方

UI/UX の設計・開発で、デザイン案を見比べるための報告書に使います。案ごとのボタンを並べ、その下のパネルに、押した案の画面を 1 つだけ出します。ひな形は `template.html` の `.variants` と `.mock` に合わせてあります。4 案そろった完成例は `examples/sample-ui-proposals.html` にあります。

`<!-- prettier-ignore -->` の注釈は、編集のあとに走る整形のフック(prettier)が、html のコードブロックを折り返し直すのを防ぎます。消さないでください。

## 案の作り方

1. **評価軸を先に決めます。** 案の優劣を分ける基準を 3〜5 個選びます。全案を同じ軸で採点し、評価表（`table.heat`）と横棒に載せます。
2. **案は 3〜5 個にします。** 標準は 4 個です。3 個未満と 6 個以上は `check_report.mjs` が警告します。
3. **狙い。** 案ごとに 1 文で書き、`.vhead` の `p` に入れます。1 文で言えない案は、2 つの案に分けます。
4. **案を似せません。** 色と書体だけを変えた同じ並びは、案が 1 つしかないのと同じです。並べ方（行・カード・列・表）、情報の密度、操作の流れのどれかを変えます。案の名前を隠して 2 つ並べ、違いを言えるかで確かめます。
5. **サンプルの共通化。** 文言と件数を、全案で共通にします。先に共通のデータ（件数・見出し・数値）を決め、全案に同じものを入れます。文面は題材の実物に近い言葉にし、lorem ipsum は使いません。サンプルの数値には「サンプル」と書きます。
6. **選択肢の呼び名。** サンプルの画面の中の選択肢は、案の名前と取り違えない呼び名にします。一覧型の画面に「カード型を採用する」と出ると、見比べている案のカード型と取り違えます。画面の中の選択肢は、「青のプラン」「緑のプラン」のように、案の名前に出てこない言葉で呼びます。
7. **案ごとの CSS。** セレクタを `.mk-<記号>` から始めます。色・フォント・余白は案の中の変数（`--mk-*`）で持ちます。レポートのトークン（`var(--ink)` など、色や余白の CSS 変数）は使いません。
8. **ライトとダーク。** 両方で見ます。レポートを切り替えても案の読みやすさが保たれているかを確かめます。
9. **狭い幅。** `.mock` の幅は、レポートの列で最大約 830px、幅 390px の画面で約 310px、幅 360px の画面で約 280px です。この範囲で崩れないように作ります。確かめるときのブラウザの幅は 390px です。

## ひな形

### 追加のフォント（`<head>` の `<link>`）

最初に、案が使うフォントを `<head>` の `<link>` に足します。`template.html` が読み込むのは BIZ UDPGothic と IBM Plex Mono だけです。足せるのは、「規則」の許可リストにある family だけです。足す位置は、`template.html` の既存の `<link>` の直後（`<style>` の前）の 1 か所です。カード型は Zen Kaku Gothic New を使うので、`<link>` を 1 本足します。family が複数のときは、`&family=` でつなぎます。

```html
<link
  rel="stylesheet"
  href="https://fonts.googleapis.com/css2?family=Zen+Kaku+Gothic+New:wght@400;700&display=swap"
/>
```

足さないと、カード型はシステムのフォントで表示されます。`check_report.mjs` は、この `<link>` の足りなさを警告しません。

### 案パネル

推奨案を先頭に置き、`aria-selected="true"` と `tabindex="0"` を付けます。選んだタブだけを `tabindex="0"` にし、矢印キーで隣のタブへ移します。これは WAI-ARIA Authoring Practices の Tabs パターンです。JavaScript が動かない環境では全案が縦に並ぶので、推奨案を先頭に置くと最初に目に入ります。`id` はページ内で重複させません。案パネルを 2 組置くときは、`vt-x-a` のように組の記号を足します。

幅 700px 未満では、表示していない案のパネルがたたまれます。案を切り替えると、ページの高さが変わります。2 つ目からのパネルは、最初の案と同じ形です。`.mock` の中身だけが変わります。

最初の描画では、案の切り替えのフェード（0.12 秒）は動きません。利用者が最初に案を切り替えたときに `.variants` へ `is-live` が付き、そこからフェードが入ります。

<!-- prettier-ignore -->
```html
<div class="variants" data-variants>
  <div class="variants-tabs" role="tablist" aria-label="タスク一覧のデザイン案">
    <button type="button" role="tab" id="vt-a" aria-controls="vp-a" aria-selected="true" tabindex="0"><span class="vt-name">一覧型</span><span class="chip kind">推奨</span></button>
    <button type="button" role="tab" id="vt-b" aria-controls="vp-b" aria-selected="false" tabindex="-1"><span class="vt-name">カード型</span></button>
    <button type="button" role="tab" id="vt-c" aria-controls="vp-c" aria-selected="false" tabindex="-1"><span class="vt-name">看板型</span></button>
    <button type="button" role="tab" id="vt-d" aria-controls="vp-d" aria-selected="false" tabindex="-1"><span class="vt-name">表型</span></button>
  </div>
  <div class="variants-stage">
    <div class="vpanel" role="tabpanel" id="vp-a" aria-labelledby="vt-a">
      <div class="vhead">
        <h3>一覧型</h3>
        <p>1 行 1 件に絞り、期限の近い順に上から片づけられるようにします。</p>
      </div>
      <div class="mock" data-mock="a" role="group" aria-label="一覧型の画面イメージ">
        <div class="mock-bar"><span class="mock-dots" aria-hidden="true"></span><span class="mock-url">app.example.com/tasks</span></div>
        <div class="mk-base mk-a">
          <h3>今週のタスク<span class="count">3 件（サンプル）</span></h3>
          <ul class="rows">
            <li><span class="box" aria-hidden="true"></span><span class="name">請求書を送る</span><span class="due">10/14</span><span class="pri">優先度 高</span></li>
            <li><span class="box" aria-hidden="true"></span><span class="name">週次レポートを書く</span><span class="due">10/16</span><span class="pri">優先度 中</span></li>
            <li><span class="box" aria-hidden="true"></span><span class="name">歯医者を予約する</span><span class="due">10/20</span><span class="pri">優先度 低</span></li>
          </ul>
        </div>
      </div>
      <p class="fig-note">この案の画面は、レポートのダーク切り替えに連動します。</p>
      <dl class="vnotes">
        <div><dt>強み</dt><dd>件数が増えても一覧性が保てます。</dd></div>
        <div><dt>弱み</dt><dd>優先度の差が小さく見えます。</dd></div>
        <div><dt>向く場面</dt><dd>毎日タスクを片づける人の画面です。</dd></div>
      </dl>
    </div>

    <div class="vpanel" role="tabpanel" id="vp-b" aria-labelledby="vt-b">
      <div class="vhead">
        <h3>カード型</h3>
        <p>1 件ずつ大きく見せ、中身を読んでから手を付けられるようにします。</p>
      </div>
      <div class="mock" data-mock="b" role="group" aria-label="カード型の画面イメージ">
        <div class="mock-bar"><span class="mock-dots" aria-hidden="true"></span><span class="mock-url">app.example.com/tasks</span></div>
        <div class="mk-base mk-b">
          <h3>今週のタスク<span class="count">3 件（サンプル）</span></h3>
          <ul class="cards">
            <li><span class="pri">優先度 高</span><strong>請求書を送る</strong><span class="due">期限 10/14</span></li>
            <li><span class="pri">優先度 中</span><strong>週次レポートを書く</strong><span class="due">期限 10/16</span></li>
            <li><span class="pri">優先度 低</span><strong>歯医者を予約する</strong><span class="due">期限 10/20</span></li>
          </ul>
        </div>
      </div>
      <p class="fig-note">この案の画面は単一テーマ（ライト）で、レポートを切り替えても変わりません。</p>
      <dl class="vnotes">…強み・弱み・向く場面…</dl>
    </div>

    <div class="vpanel" role="tabpanel" id="vp-c" aria-labelledby="vt-c">…看板型。カード型と同じ形…</div>
    <div class="vpanel" role="tabpanel" id="vp-d" aria-labelledby="vt-d">…表型。カード型と同じ形…</div>
  </div>
</div>
```

### 案の CSS（`<style id="mockup-styles">`）

本体の `<style>` の直後（`</style>` と `</head>` の間）に置きます。`template.html` にその位置を示すコメントがあります。文字列の置換で足すときは、コメントではなく `</style>` を目印にします。コメントの中にも `<style id="mockup-styles">` と `>` が入っているためです。セレクタは必ず `.mk-` から始めます。例外は、レポートのダーク切り替えに連動させる行だけで、`:root[data-theme="dark"] .mk-a` と書きます。ここでは hex の直書きを許します。看板型と表型も、カード型と同じ形で書きます。暗い画面で固定する案は、`--mk-*` を暗い値で定義し、`:root[data-theme]` の行を書きません。

<!-- prettier-ignore -->
```html
<style id="mockup-styles">
  /* 全案で共通。レポート側の p・ul・ol・h3・dl・button の既定を打ち消す */
  .mk-base { padding: 24px; display: flex; flex-direction: column; gap: 16px; font-family: var(--mk-font); font-size: 15px; line-height: 1.7; color: var(--mk-ink); background: var(--mk-bg); }
  .mk-base * { box-sizing: border-box; }
  .mk-base p, .mk-base ul, .mk-base ol, .mk-base h3, .mk-base dl, .mk-base dt, .mk-base dd { max-width: none; margin: 0; padding: 0; }
  .mk-base ul, .mk-base ol { list-style: none; display: block; }
  .mk-base :is(button, input, select, textarea) { font: inherit; color: var(--mk-ink); background: var(--mk-bg); }
  .mk-base h3 { font-size: 18px; line-height: 1.4; text-wrap: balance; }
  .mk-base .count { margin-left: 8px; font-size: 13px; font-weight: 400; color: var(--mk-muted); }

  /* 一覧型（ダーク切り替えに連動） */
  .mk-a { --mk-bg: #ffffff; --mk-ink: #1a2230; --mk-muted: #5b6676; --mk-line: #e3e7ee; --mk-accent: #1f5fbf;
    --mk-font: "BIZ UDPGothic", "Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif; }
  :root[data-theme="dark"] .mk-a { --mk-bg: #141a24; --mk-ink: #e8edf5; --mk-muted: #a3afc0; --mk-line: #2a3342; --mk-accent: #7db0ff; }
  .mk-a .rows li { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto auto; gap: 12px; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--mk-line); }
  .mk-a .box { width: 18px; height: 18px; border: 2px solid var(--mk-accent); border-radius: 4px; }
  .mk-a .due { font-family: "IBM Plex Mono", monospace; color: var(--mk-muted); }
  .mk-a .pri { font-size: 13px; font-weight: 700; color: var(--mk-accent); }

  /* カード型（単一テーマ） */
  .mk-b { --mk-bg: #eef3ef; --mk-ink: #1d2b24; --mk-muted: #55665c; --mk-line: #d3ddd6; --mk-accent: #1b7f5c;
    --mk-font: "Zen Kaku Gothic New", "Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif; }
  .mk-b .cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  .mk-b .cards li { display: flex; flex-direction: column; gap: 8px; padding: 16px; background: #ffffff; border: 1px solid var(--mk-line); border-radius: 12px; }
  .mk-b .pri { align-self: flex-start; padding: 0 10px; border-radius: 999px; background: var(--mk-accent); color: #ffffff; font-size: 13px; font-weight: 700; }
  .mk-b .due { font-size: 13px; color: var(--mk-muted); }
  @container (max-width: 520px) { .mk-b .cards { grid-template-columns: minmax(0, 1fr); } }
</style>
```

## 規則

- **独立させる。** 案の色・フォント・余白は案自身の `--mk-*` で持ち、レポートのトークンを案の中で使いません。案の CSS は本体の `<style>` に混ぜず、直後の `<style id="mockup-styles">` にまとめます。
- **レポートの CSS を打ち消す。** レポート側の `p`・`ul`・`ol`・`h3`・`dl`・`dt`・`dd`・`table`・`th`・`td` の既定は、案の中にも効きます。ひな形の `.mk-base` で共通に打ち消し、案ごとに足りない分を上書きします。表は、偶数行の地色（`tbody tr:nth-child(even) td`）まで上書きが要ります。
  - レポートの `ul` と `ol` は縦並び（`flex-direction: column`）です。`display: flex` で横に並べるときは、`flex-direction: row` も書きます。
  - `button` と入力欄は、`color` と `background` を `--mk-*` で指定します。指定しないと、レポートがダークのとき、ライトで固定した案の中の文字が白になって読めません。ひな形の `.mk-base` に既定を入れてあります。
- **class 名を重ねない。** 案の中の class 名は、レポート側の `.num`・`.note`・`.chip`・`.tile`・`.bar`・`.meta`・`.steps`・`.node` などと重ならないようにします。迷うときは案の記号を付けます（`a-card`）。
- **幅に追従させる。** `.mock` が `container-type: inline-size` を持つので、案の中で `@container (max-width: 520px) { … }` が使えます。幅を px で固定しません。幅 500px の表やカードは、スマホ幅で枠からはみ出します。
  - container query は Chrome 105・Safari 16・Firefox 110 以降で動きます。動かないブラウザでは、`.mock` の中を横に動かして読みます。
- **文字の入る箱。** 固定の高さと `overflow: hidden` を付けません。文字の間隔を広げたときに文字が切れるためです（WCAG 2.2 の 1.4.12）。
- **折り返しを守る。** 見出しとラベルは、全角 12 字以内にするか `.nobr` で守ります。数字と単位の間（`3 件`）は、`&nbsp;` にするか `.nobr` で包みます。案の見出しには `text-wrap: balance` を付けると、1 字だけ次の行に落ちません。
- **ダーク連動は任意。** 連動するなら `:root[data-theme="dark"] .mk-a { --mk-bg: …; }` と書きます。単一テーマの案は固定のままにします。連動するか固定かを、`.mock` の下の `p.fig-note` に 1 文で書きます。
- **印刷。** 印刷の直前に、`template.html` の script が `data-theme` を light にします。案のダーク上書きは自動で外れるので、案の CSS を `@media not print` で包む必要はありません。暗い色で固定した案は、印刷でも暗いままです。
- **見せるだけの部品。** ボタン・リンク・入力欄の見本は `span` / `div` で書き、押せなくします。見本を `button` や `a` で書くと、Tab キーで止まるのに押しても何も起きません。動かすデモだけ `button` / `a` を使い、通常のキーボード操作を保ちます。
- **デモは外部と通信しない。** `fetch`・外部スクリプト・`alert` / `confirm` / `prompt` は使いません。デモの JavaScript は案の中に閉じます。
- **`.mock` の属性。** 全案の `.mock` に `role="group"` と `aria-label="一覧型の画面イメージ"` のように、案の名前を入れて付けます。
- **フォント。** 使えるのは Google Fonts の次の family だけです。`BIZ UDPGothic` `BIZ UDPMincho` `Noto Sans JP` `Noto Serif JP` `Zen Kaku Gothic New` `IBM Plex Sans JP` `M PLUS 1p` `IBM Plex Mono`。日本語の代替スタック（`"Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif`）を必ず付けます。
- **避ける見た目。** 題材と関係なく選ばれがちな、次の見た目は避けます。題材の実物（業務ツールなら業務ツール）が使う色と書体から決めます。
  - クリーム地に明朝体とテラコッタを合わせた配色
  - 紫から青へのグラデーション
  - フォントの Inter
  - 絵文字の見出し
  - すべて中央寄せの配置
  - 角丸カードの左の色の帯
- **`check_report.mjs` が見る案の CSS。** `#mockup-styles` が丸ごと欠けていると ERROR、本文の `.mk-<記号>` や `.mk-base` に対応する規則がないと WARN です。`--mk-ink` と `--mk-muted` が `--mk-bg` の上で 4.5:1 未満のときも WARN です。
- **`check_report.mjs` の対象外。** 散文の検査（一文の長さ・見出しが主張の文か・出典番号）は `.mock` の内側を見ません。案の画面の文言は、報告の散文ではないためです。

## 種類の使い分け

| 種類                     | 使う場面                                           | 書き方                                                 |
| ------------------------ | -------------------------------------------------- | ------------------------------------------------------ |
| 画面の見た目の案（静的） | 配置・密度・色・書体を比べるとき。既定はこちらです | 見本はすべて `span` / `div`。JavaScript は書きません   |
| 動きのあるデモ           | クリックで状態が変わる体験そのものを比べるとき     | 動かす部品だけ `button`。JavaScript は案の中に閉じます |
| スマホ幅の見せ方         | 狭い画面での崩れ方を比べるとき                     | `.mock[data-device="phone"]`（最大幅 390px）を並べます |

### 動きのあるデモ

状態は `aria-pressed` に持たせます。見せていない案のパネルには `inert` が付くので、非表示の案のボタンにキーボードが止まることはありません。デモの状態は保存しません。

<!-- prettier-ignore -->
```html
<div class="mk-base mk-a" data-demo="a">
  <ul class="rows">
    <li><button type="button" class="box" aria-pressed="false" aria-label="完了にする: 請求書を送る"></button><span class="name">請求書を送る</span></li>
    <li><button type="button" class="box" aria-pressed="false" aria-label="完了にする: 週次レポートを書く"></button><span class="name">週次レポートを書く</span></li>
  </ul>
</div>
<script>
  (() => {
    const root = document.querySelector('[data-demo="a"]');
    root.querySelectorAll("button.box").forEach((b) => {
      b.addEventListener("click", () => {
        const on = b.getAttribute("aria-pressed") !== "true";
        b.setAttribute("aria-pressed", String(on));
        b.closest("li").classList.toggle("done", on);
      });
    });
  })();
</script>
```

押した状態を見せる CSS も、`#mockup-styles` に足します。`button` の既定の見た目を消し、押した状態と、キーボードの focus を見せます。`color` と `background` は `--mk-*` で必ず指定します。

<!-- prettier-ignore -->
```css
.mk-a button.box { appearance: none; padding: 0; font: inherit; color: var(--mk-ink); background: var(--mk-bg); cursor: pointer; }
.mk-a button.box[aria-pressed="true"] { background: var(--mk-accent); }
.mk-a button.box:focus-visible { outline: 2px solid var(--mk-accent); outline-offset: 2px; }
.mk-a .done .name { color: var(--mk-muted); text-decoration: line-through; }
```

### スマホ幅を並べる

広い画面とスマホ幅を、同じ案の中で並べます。案の CSS は共通で、`@container` が幅に追従します。スマホの枠は `.mock-bar` を自動で隠します。2 つを横に並べると、広い画面側も 400px 台まで狭まります。広い画面そのものを見せたいときは、`.mocks` に `stack` を付けて縦に重ねます。書き方は `<div class="mocks stack">` です。広い画面は列いっぱいに、スマホは中央に最大 390px で出ます。

<!-- prettier-ignore -->
```html
<div class="mocks">
  <div class="mock" data-mock="a" role="group" aria-label="一覧型の画面イメージ（広い画面）"><div class="mk-base mk-a">…一覧型の中身…</div></div>
  <div class="mock" data-mock="a" data-device="phone" role="group" aria-label="一覧型の画面イメージ（スマホ）"><div class="mk-base mk-a">…一覧型の中身…</div></div>
</div>
```

## 確かめ方

ブラウザはヘッドレスの Edge（画面を出さずに動かす Edge）を使います。並列で動く作業では、ブラウザを 1 つの MCP が占有してしまうため、Playwright MCP と Chrome 拡張は使いません。単独のセッションで使えるなら、それらで確かめてもかまいません。図や表だけの報告書も、この節の手順で確かめます。

- **前提。** Node 22 以上を使います。Edge の場所は、Windows が `C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe`、Mac が `/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge` です。
- **パスの書き方。** HTML のパスは `C:/Users/…` の形で書きます。Git Bash の `$PWD`（`/c/Users/…`）をそのまま入れると `file:////c/…` になり、何も出ずに失敗します。
- **固定しないもの。** `--user-data-dir` は作業ごとに別の名前にし、デバッグ用のポートは `--remote-debugging-port=0` で Edge に選ばせます。並列の作業が同じポートを取り合うと、互いの Edge を操作してしまいます。

### スクリーンショット

出力の PNG は Read ツールで開き、細部は `visual-inspect` スキルの手順で切り抜いて見ます。幅 1366px のライトを 1 枚だけ撮るなら、次のコマンドで足ります。

```bash
"C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" --headless=new --disable-gpu --hide-scrollbars \
  --user-data-dir="<作業フォルダ>/edge-profile-x" --window-size=1366,2400 --virtual-time-budget=3000 \
  --screenshot="<作業フォルダ>/shot.png" "file:///<HTML の絶対パス>"
```

`--virtual-time-budget=3000` は、ページの script とフォントの読み込みが終わるまで待たせます。幅 390px・ダーク・全案・印刷・操作は、下の `shot.mjs` で指定します。

- **幅 390px で撮る。** `--width 390` を付けます。`--window-size` の幅を 390 にしても約 500px になり、`.page` を幅 390px の箱に入れても `@media` が効かないため、CDP の `Emulation.setDeviceMetricsOverride` で幅を決めます。
- **ダークで撮る。** `--dark` を付けます。切り替えボタンの保存値は使いません。
- **全案を 1 枚で撮る。** `--all` を付けます。案パネルの `is-ready` を外して、JavaScript が動かないときと同じ縦並びにします。
- **印刷で撮る。** `--print` を付けます。ダークを選んだままでも、案のダーク上書きが外れてライトで描かれます。
- **押してから撮る。** `--click <セレクタ>` は実際のマウス入力で押し、`--key ArrowRight` は実際のキー入力を送ります。押した直後は案がフェード中なので、0.4 秒待ってから撮ります。
- **横に動く図と表。** `--eval "document.querySelector('.chartscroll').scrollLeft = 400"` で右端へ動かしてから撮ります。表は `.tablewrap` を動かします。

<!-- prettier-ignore -->
```js
// node shot.mjs <HTML のパス> [出力 PNG] [--width 390] [--dark] [--print] [--all]
//   [--click <セレクタ>]... [--key <キー名>]... [--eval <JS>]... [--eval-file <JS ファイル>]...
// Node 22 以上(グローバルの WebSocket を使う)。空のプロファイルを一時フォルダに作り、終わると消す。
// デバッグ用のポートは Edge に選ばせ(--remote-debugging-port=0)、プロファイルの DevToolsActivePort から読む。
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const argv = process.argv.slice(2);
const file = argv[0];
const out = argv[1]?.startsWith("--") ? null : argv[1];
const opts = (k) => argv.flatMap((a, i) => (a === k ? [argv[i + 1]] : []));
const has = (k) => argv.includes(k);
const width = +(opts("--width")[0] ?? 390);
const exe = process.platform === "darwin" ? "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" : "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "edge-shot-"));
const edge = spawn(exe, ["--headless=new", "--disable-gpu", "--hide-scrollbars", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let port, tab;
for (let i = 0; i < 60 && !tab; i++) {
  await sleep(250);
  try {
    port ??= fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0];
    tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
  } catch {}
}
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0, loaded = false;
const waits = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.method === "Page.loadEventFired") loaded = true;
  waits.get(d.id)?.(d.result);
};
const send = (method, params = {}) => new Promise((r) => { waits.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
const run = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
const size = (height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });

await send("Page.enable");
await size(900);
await send("Page.navigate", { url: pathToFileURL(path.resolve(file)).href });
for (let i = 0; i < 60 && !loaded; i++) await sleep(250);
await run("document.fonts.ready.then(() => true)");
await sleep(300);
if (has("--dark")) await run("document.documentElement.setAttribute('data-theme','dark')");
if (has("--all")) await run("document.querySelector('[data-variants]')?.classList.remove('is-ready')");
if (has("--print")) {
  await send("Emulation.setEmulatedMedia", { media: "print" });
  await sleep(500);
}

// 実入力で押す。html の scroll-behavior: smooth を避けるため、scrollIntoView は instant で呼ぶ
for (const sel of opts("--click")) {
  const [x, y] = await run(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: "center", behavior: "instant" }); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  await sleep(400);
}
const codes = { ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, Tab: 9, Enter: 13, " ": 32 };
for (const key of opts("--key")) {
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: codes[key] });
  await sleep(400);
}
for (const js of [...opts("--eval"), ...opts("--eval-file").map((f) => fs.readFileSync(f, "utf8"))]) {
  const v = await run(js);
  if (v !== undefined) console.log(typeof v === "string" ? v : JSON.stringify(v));
}

if (out) {
  await size(await run("document.documentElement.scrollHeight"));
  fs.writeFileSync(out, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
}
edge.kill();
await sleep(500);
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(0);
```

使い方は次のとおりです。クリック、キー、`--eval` の順に実行し、そのあとで撮ります。

```bash
node shot.mjs C:/work/report.html shot-390-dark.png --width 390 --dark
node shot.mjs C:/work/report.html shot-all.png --width 1366 --all
node shot.mjs C:/work/report.html shot-c.png --width 390 --click "#vt-c"
```

### 操作の確認

案の数に依存しない script を `selftest.js` に保存し、`--eval-file` で実行します。案パネルのない報告書でも、テーマの切り替えまで進みます。結果は JSON の 1 行で出力されます。

<!-- prettier-ignore -->
```js
(() => {
  const r = {};
  const root = document.querySelector("[data-variants]");
  const tabs = root ? [...root.querySelectorAll('[role="tab"]')] : [];
  const panels = root ? [...root.querySelectorAll(".vpanel")] : [];
  const shown = () => panels.filter((p) => !p.hasAttribute("inert")).map((p) => p.id);
  const key = (t, k) => t.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  if (tabs.length) {
    const last = tabs[tabs.length - 1];
    r.count = tabs.length;
    r.ready = root.classList.contains("is-ready");
    r.first = shown();
    r.each = tabs.map((t) => (t.click(), shown().join()));
    key(last, "ArrowRight");
    r.afterArrowWrap = shown();
    key(tabs[0], "End");
    r.afterEnd = shown();
    key(last, "Home");
    r.afterHome = shown();
    r.tabindex = tabs.map((t) => t.getAttribute("tabindex"));
  }
  document.querySelector('[data-theme-set="dark"]').click();
  r.theme = document.documentElement.getAttribute("data-theme");
  return JSON.stringify(r);
})()
```

```bash
node shot.mjs C:/work/report.html --eval-file selftest.js
```

期待する結果は次のとおりです。案が 4 個のときの値で書きます。案の数が違うときは、パネルの数を読み替えます。

| 項目             | 期待する値                                                       |
| ---------------- | ---------------------------------------------------------------- |
| `count`          | 案の数                                                           |
| `ready`          | `true`                                                           |
| `first`          | 先頭（推奨案）のパネルだけ                                       |
| `each`           | 全案を順に押した結果。`vp-a`・`vp-b`・`vp-c`・`vp-d` が 1 つずつ |
| `afterArrowWrap` | 先頭のパネルだけ（最後のタブから右へ進むと先頭に戻る）           |
| `afterEnd`       | 最後のパネルだけ                                                 |
| `afterHome`      | 先頭のパネルだけ                                                 |
| `tabindex`       | 先頭だけ `0`、ほかは `-1`                                        |
| `theme`          | `dark`                                                           |
