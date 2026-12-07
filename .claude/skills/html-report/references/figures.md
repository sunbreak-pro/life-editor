# 図表の使い分けとコピペ用スニペット

図は `template.html` の class で組みます。スニペットは、`template.html` の一時コピーに全部並べて確かめてあります。ヘッドレス Edge(画面を出さずに動かす Edge)で、幅 1366px と 390px のライトとダークを撮り、崩れがないことを見ました。`check_report.mjs` の ERROR も 0 件です。

`<!-- prettier-ignore -->` の注釈は、編集のあとに走る整形のフック(prettier)が、html のコードブロックを折り返し直すのを防ぎます。消さないでください。

数字と文言は書き換えて使います。`…` と書いた所は、実際の中身に置き換えます。残すと `check_report.mjs` が ERROR にします。

## 使い分け

| 見せたいこと                              | 使う図                                                       | 使わない図                                         |
| ----------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------- |
| 大きさを比べる                            | 横棒 `.hbar`。強調する 1 本だけ `is-focus` を付ける          | 3D の棒、棒 1 本だけの棒グラフ（数字タイルにする） |
| 時間の推移                                | 折れ線 `svg.chart`。端点に値を書く。系列は 4 本まで          | 左右に別の目盛りを持つ二重軸                       |
| 位置づけ（2 軸で置く）                    | 2×2 の `svg.chart`。狙いの象限に `is-focus` を付ける         | 軸が 3 つ以上の図                                  |
| 仕組み・流れ                              | フロー図の `svg.chart`。矢印にラベルを付ける                 | 矢印に意味を持たせない飾りの図                     |
| 期間・日程                                | 帯 `svg.chart`。行ごとに 1 本の `rect.bar`。期間は表にも書く | 折れ線（区間を点の列にしてしまう）                 |
| 順序のある手順                            | `.steps`                                                     | 順序に意味がない並び（普通の箇条書きにする）       |
| 全体に占める割合                          | 内訳バー `.dist`、または 1 本の積み上げ横棒                  | 円グラフ                                           |
| 案 × 基準の評価                           | 評価表 `table.heat`。点数を文字でも載せる                    | 色の濃淡だけで点数を伝える表                       |
| 文が主体の比較（1 件に項目がいくつもある） | 行のカード `.rowcards`。1 件を 1 枚のカードにする | 全角 50 字を超えるセルのある表 |
| 列が 4 つ以上の表 | `table.wide`。列の幅を保ったまま、枠の中を横に動く | 列を押し縮めて 1 行を短くした表 |
| 全セルが短い表 | `table.stack`。幅 599px 以下で行が縦積みになる | 数値が主体の表と評価表（`table.heat`） |
| 次に判断が要る点 | 判断カード `.decision`。判断 1 つを 1 枚にする | 判断を 1 行の箇条書きにした一覧 |

## 共通の決まり

- **図の主張。** `figcaption` に 1 文で書き、同じ主張を本文で言い直しません。単位・出典・「推定」「計算」は `.fig-note` に書きます。
- **値は文字でも書きます。** 棒は右端の `.hbar-val`、折れ線は端点に書きます。すべての点に数字を付けず、端点・最大・主題の系列だけに付けます。残りは表に任せます。
- **色の既定。** 強調する 1 本だけ `--accent` にし、残りは軸のグレーにします。系列そのものが主題のときだけ `.c1`〜`.c6` や `.ln-1`〜`.ln-4` を使い、2 系列以上なら凡例を付けます。
- SVG の色は class で当てます。属性に hex は書きません。
- `viewBox` の幅は 640 にそろえます。`svg.chart` は最小幅が 640px なので、`.fig` の内側が 640px 未満になると、図が横にスクロールします。2 段組みの幅 1000〜1035px と、幅 721px 以下がこれに当たります。
- **SVG は `<div class="chartscroll">` で包みます。** 横に動くのは SVG だけになり、`figcaption`・凡例・`fig-note` は動かずに残ります。動かせるときは、`.chartscroll` の端に影が出ます。
- 値を縦に並べる SVG チャートは、値の列を図の左側に置きます。右側に置くと、幅 390px で横にスクロールするまで値が見えないためです。
- 幅 390px の最初の画面に結論が入らない図は、直下に同じ数字の表を置きます。
- SVG の文字には `.t` を付け、13px 以上にします。
- 矢印の `<marker>` の id は `arrow-<図の名前>` とし、ページ内で重複させません。
- SVG には `role="img"` と、図の主張を言う `aria-label` を付けます。
- 図のラベルは、全角 12 字以内にします。英単語・ファイル名・製品名は `.nobr` で包み、途中で折り返させません。
- 数字と単位の間（`70 点`・`2027 年 4 月`）は折り返し位置になります。`figcaption`・`.hbar-label`・タイルの `.l` の中では、間を `&nbsp;` にするか、まとまりを `.nobr` で包みます。`check_report.mjs` が WARN にします。

## スニペット

### 横棒（強調 1 本）

大きさの比較の既定です。強調する行に `is-focus` を付けると、その棒だけ `--accent` になり、残りは軸のグレーになります。`width` は目盛りの最大値に対する百分率です。100 点満点なら値そのままです。

<!-- prettier-ignore -->
```html
<figure class="fig">
  <figcaption>一覧型だけが基準の 70&nbsp;点を超えています</figcaption>
  <ul class="hbar" role="list">
    <li class="hbar-row is-focus"><span class="hbar-label">一覧型</span><span class="hbar-track" aria-hidden="true"><span class="hbar-fill" style="width:74%"></span></span><span class="hbar-val">74</span></li>
    <li class="hbar-row"><span class="hbar-label">カード型</span><span class="hbar-track" aria-hidden="true"><span class="hbar-fill" style="width:52%"></span></span><span class="hbar-val">52</span></li>
    <li class="hbar-row"><span class="hbar-label">看板型</span><span class="hbar-track" aria-hidden="true"><span class="hbar-fill" style="width:31%"></span></span><span class="hbar-val">31</span></li>
    <li class="hbar-row"><span class="hbar-label">表型</span><span class="hbar-track" aria-hidden="true"><span class="hbar-fill" style="width:18%"></span></span><span class="hbar-val">18</span></li>
  </ul>
  <p class="fig-note">100 点満点の合計点。サンプルの数値。</p>
</figure>
```

### 横棒（凡例つきの複数系列）

系列そのものが主題のときだけ使います。行に `c1`、`c2` を付けて色を分け、行の上に凡例を置きます。凡例のラベルは `<span>` で包みます。中に `.nobr` や `code` を入れても、`gap` が文字の途中に入らないためです。色によっては地の色との対比が 3:1 未満になるため、値を必ず文字で書きます。該当する色は「配色」にあります。

<!-- prettier-ignore -->
```html
<figure class="fig">
  <figcaption>導入後は 2&nbsp;案とも点数が上がり、一覧型が大きく伸びています</figcaption>
  <ul class="legend">
    <li><span class="sw c1"></span><span>導入前</span></li>
    <li><span class="sw c2"></span><span>導入後</span></li>
  </ul>
  <ul class="hbar" role="list">
    <li class="hbar-row c1"><span class="hbar-label">一覧型 <span class="note">導入前</span></span><span class="hbar-track" aria-hidden="true"><span class="hbar-fill" style="width:48%"></span></span><span class="hbar-val">48</span></li>
    <li class="hbar-row c2"><span class="hbar-label">一覧型 <span class="note">導入後</span></span><span class="hbar-track" aria-hidden="true"><span class="hbar-fill" style="width:82%"></span></span><span class="hbar-val">82</span></li>
    <li class="hbar-row c1"><span class="hbar-label">カード型 <span class="note">導入前</span></span><span class="hbar-track" aria-hidden="true"><span class="hbar-fill" style="width:44%"></span></span><span class="hbar-val">44</span></li>
    <li class="hbar-row c2"><span class="hbar-label">カード型 <span class="note">導入後</span></span><span class="hbar-track" aria-hidden="true"><span class="hbar-fill" style="width:61%"></span></span><span class="hbar-val">61</span></li>
  </ul>
  <p class="fig-note">100 点満点。サンプルの数値。</p>
</figure>
```

### 折れ線（軸・罫線・端点つき）

強調する系列に `is-focus` を付けると `--accent` で描かれ、付けない系列は軸のグレーになります。`y = 240 - 値 × 2.2` で座標を求めます。目盛りは 0〜100 で、`y` は 240〜20 です。線の右端に系列名と値を書くので、凡例は要りません。系列そのものが主題なら `ln-1`〜`ln-4` を使い、凡例を付けます。右端のラベルは、`.fig` の内側が 640px 未満（幅 390px など）のとき、横にスクロールしないと見えません。そのため、同じ値を表か `fig-note` にも書きます。

<!-- prettier-ignore -->
```html
<figure class="fig">
  <figcaption>一覧型の満足度は 5&nbsp;か月で 38&nbsp;点から 82&nbsp;点まで上がり、カード型は横ばいでした</figcaption>
  <div class="chartscroll">
    <svg class="chart" viewBox="0 0 640 290" role="img" aria-label="一覧型の満足度は 4 月の 38 点から 8 月の 82 点まで上がり、カード型は 40 点前後で横ばい">
      <text class="t t-muted" x="56" y="12">満足度（点）</text>
      <path class="grid" d="M56 185 H548 M56 130 H548 M56 75 H548 M56 20 H548" />
      <path class="axis" d="M56 20 V240 H548" />
      <path class="tick" d="M100 240 V246 M208 240 V246 M316 240 V246 M424 240 V246 M532 240 V246" />
      <text class="t t-muted" x="48" y="244" text-anchor="end">0</text>
      <text class="t t-muted" x="48" y="189" text-anchor="end">25</text>
      <text class="t t-muted" x="48" y="134" text-anchor="end">50</text>
      <text class="t t-muted" x="48" y="79" text-anchor="end">75</text>
      <text class="t t-muted" x="48" y="24" text-anchor="end">100</text>
      <text class="t t-muted" x="100" y="266" text-anchor="middle">4 月</text>
      <text class="t t-muted" x="208" y="266" text-anchor="middle">5 月</text>
      <text class="t t-muted" x="316" y="266" text-anchor="middle">6 月</text>
      <text class="t t-muted" x="424" y="266" text-anchor="middle">7 月</text>
      <text class="t t-muted" x="532" y="266" text-anchor="middle">8 月</text>
      <polygon class="area is-focus" points="100,156 208,126 316,106 424,77 532,60 532,240 100,240" />
      <polyline class="ln" points="100,152 208,145 316,154 424,148 532,150" />
      <polyline class="ln is-focus" points="100,156 208,126 316,106 424,77 532,60" />
      <circle class="dot" cx="532" cy="150" r="5" />
      <circle class="dot is-focus" cx="100" cy="156" r="5" />
      <circle class="dot is-focus" cx="208" cy="126" r="5" />
      <circle class="dot is-focus" cx="316" cy="106" r="5" />
      <circle class="dot is-focus" cx="424" cy="77" r="5" />
      <circle class="dot is-focus" cx="532" cy="60" r="5" />
      <text class="t" x="556" y="64">一覧型 82</text>
      <text class="t" x="556" y="154">カード型 41</text>
    </svg>
  </div>
  <p class="fig-note">月ごとの平均。サンプルの数値。8 月は一覧型が 82 点、カード型が 41 点です。</p>
</figure>
```

### 期間の帯（日程・サポート期間）

行ごとに 1 本の帯（`rect.bar`）を置き、期間を見せます。帯は `--axis` のグレーで描かれます。強調する帯に `is-focus` を付けると `--accent` になります。今日の線は `path.ln.is-focus` で引きます。

- **座標の式。** `x = 左端の x + (日付 − 起点の日) ÷ (終点 − 起点の日) × 図の幅` です。帯の幅は、終わりの x から始まりの x を引いて求めます。
- **この例の値。** 左端の x は 100、図の幅は 520 です。起点は 7 月 1 日、終点は翌年 1 月 1 日で、全体が 184 日になります。縦の罫線（`.grid`）は、各月の 1 日に引きます。
- **今日の線。** 今日の日付も同じ式で x を求め、`path.ln.is-focus` で縦に引きます。この例の 10 月 11 日は、起点から 102 日目なので、x は約 388 です。
- **文字の置き場。** 行の名前は帯の左（`x="92"`、`text-anchor="end"`）に、月の名前は上に、「今日」の文字は下に置きます。帯や線の上には、文字を重ねません。
- **日付は表にも書きます。** 帯の両端の日付は SVG に書かず、直下の表に書きます。幅 390px では、今日の線が初めの画面に入らず、右へ動かすと行の名前も見えなくなるためです。下の「文章が主体の表」のスニペットが、この図の直下に置く表です。
- **色分けするとき。** 区間の種類で塗り分けるなら、`bar ln-1`〜`ln-4` と凡例を付けます。`ln-3` は地の色との対比が 2.82:1 なので、期間は文字でも書きます。

<!-- prettier-ignore -->
```html
<figure class="fig">
  <figcaption>実装の途中で、検証が <span class="nobr">10 月 20 日</span>から重なって始まります</figcaption>
  <div class="chartscroll">
    <svg class="chart" viewBox="0 0 640 220" role="img" aria-label="7 月から 12 月までの作業の期間。設計は 7 月から 8 月中旬、実装は 8 月中旬から 10 月末、検証は 10 月下旬から 11 月末、公開は 12 月上旬から中旬。今日は 10 月 11 日で、実装の途中にある">
      <path class="grid" d="M100 24 V192 M188 24 V192 M275 24 V192 M360 24 V192 M448 24 V192 M532 24 V192 M620 24 V192" />
      <path class="axis" d="M100 192 H620" />
      <text class="t t-muted" x="144" y="16" text-anchor="middle">7 月</text>
      <text class="t t-muted" x="231" y="16" text-anchor="middle">8 月</text>
      <text class="t t-muted" x="318" y="16" text-anchor="middle">9 月</text>
      <text class="t t-muted" x="404" y="16" text-anchor="middle">10 月</text>
      <text class="t t-muted" x="490" y="16" text-anchor="middle">11 月</text>
      <text class="t t-muted" x="576" y="16" text-anchor="middle">12 月</text>
      <text class="t" x="92" y="53" text-anchor="end">設計</text>
      <rect class="bar" x="100" y="36" width="127" height="24" rx="4" />
      <text class="t" x="92" y="93" text-anchor="end">実装</text>
      <rect class="bar" x="213" y="76" width="232" height="24" rx="4" />
      <text class="t" x="92" y="133" text-anchor="end">検証</text>
      <rect class="bar" x="414" y="116" width="116" height="24" rx="4" />
      <text class="t" x="92" y="173" text-anchor="end">公開</text>
      <rect class="bar" x="532" y="156" width="40" height="24" rx="4" />
      <path class="ln is-focus" d="M388 24 V192" />
      <text class="t" x="388" y="212" text-anchor="middle">今日</text>
    </svg>
  </div>
  <p class="fig-note">各作業の予定。サンプルの日付。今日は <span class="nobr">10 月 11 日</span>です。</p>
</figure>
```

### 2×2 の位置づけ図

2 軸で案を置き、どの象限に入るかを見せます。狙いの象限に `is-focus` を付け、その象限の案には `dot is-focus` を付けます。縦軸の「効果」は回転した文字で書きます。

<!-- prettier-ignore -->
```html
<figure class="fig">
  <figcaption>一覧型だけが「手間が小さく効果が大きい」象限に入っています</figcaption>
  <div class="chartscroll">
    <svg class="chart" viewBox="0 0 640 300" role="img" aria-label="手間と効果で 4 案を置いた図。一覧型は手間が小さく効果が大きい象限、カード型は手間も効果も大きい象限、看板型は手間も効果も小さい象限、表型は手間が大きく効果が小さい象限">
      <rect class="quad is-focus" x="96" y="20" width="232" height="120" />
      <rect class="quad" x="328" y="20" width="232" height="120" />
      <rect class="quad" x="96" y="140" width="232" height="120" />
      <rect class="quad" x="328" y="140" width="232" height="120" />
      <path class="axis" d="M96 20 V260 H560" />
      <text class="t t-muted" x="108" y="42">まず着手</text>
      <text class="t t-muted" x="548" y="42" text-anchor="end">計画して着手</text>
      <text class="t t-muted" x="108" y="252">余力があれば</text>
      <text class="t t-muted" x="548" y="252" text-anchor="end">見送り</text>
      <text class="t" x="88" y="30" text-anchor="end">大きい</text>
      <text class="t" x="88" y="262" text-anchor="end">小さい</text>
      <text class="t" transform="rotate(-90)" x="-140" y="22" text-anchor="middle">効果</text>
      <text class="t" x="96" y="284">小さい</text>
      <text class="t" x="328" y="284" text-anchor="middle">手間</text>
      <text class="t" x="560" y="284" text-anchor="end">大きい</text>
      <circle class="dot is-focus" cx="190" cy="84" r="7" />
      <text class="t" x="204" y="89">一覧型</text>
      <circle class="dot" cx="430" cy="70" r="6" />
      <text class="t" x="444" y="75">カード型</text>
      <circle class="dot" cx="170" cy="205" r="6" />
      <text class="t" x="184" y="210">看板型</text>
      <circle class="dot" cx="470" cy="196" r="6" />
      <text class="t" x="484" y="201">表型</text>
    </svg>
  </div>
  <p class="fig-note">位置は担当者 3 人の合議による見積もり（推定）。</p>
</figure>
```

### フロー図（矢印にラベル）

流れの仕組みを見せます。箱は `node`、見てほしい箱は `node is-focus`、線は `edge`、矢印の先は `<marker>` の中の `path.arrowhead` です。矢印の説明は `edge-label` で線の上に書きます。文字のまわりを地の色で縁取るので、線と重なっても読めます。

- **箱は 3 つまでにします。** 4 つ以上の流れは、フロー図にせず `.steps`（縦の手順）にします。フロー図にするのは、戻る矢印や分岐があるときだけです。
- **幅 390px では右の約半分が隠れます。** 図の主張は `figcaption` に、流れの順は `fig-note` に文で書きます。

<!-- prettier-ignore -->
```html
<figure class="fig">
  <figcaption>確認で差し戻されると、下書きに戻って同じ流れをやり直します</figcaption>
  <div class="chartscroll">
    <svg class="chart" viewBox="0 0 640 140" role="img" aria-label="下書き、確認、公開の順に進む流れ。確認で問題が見つかると下書きに戻る">
      <defs>
        <marker id="arrow-flow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path class="arrowhead" d="M0 0 L10 5 L0 10 z" /></marker>
      </defs>
      <rect class="node" x="5" y="16" width="108" height="56" rx="8" />
      <rect class="node is-focus" x="266" y="16" width="108" height="56" rx="8" />
      <rect class="node" x="527" y="16" width="108" height="56" rx="8" />
      <text class="t" x="59" y="49" text-anchor="middle">下書き</text>
      <text class="t" x="320" y="49" text-anchor="middle">確認</text>
      <text class="t" x="581" y="49" text-anchor="middle">公開</text>
      <path class="edge" d="M115 44 H262" marker-end="url(#arrow-flow)" />
      <path class="edge" d="M376 44 H523" marker-end="url(#arrow-flow)" />
      <path class="edge" d="M320 74 C320 130 59 130 59 76" marker-end="url(#arrow-flow)" />
      <text class="edge-label" x="189" y="34" text-anchor="middle">提出</text>
      <text class="edge-label" x="450" y="34" text-anchor="middle">承認</text>
      <text class="edge-label" x="190" y="120" text-anchor="middle">差し戻し</text>
    </svg>
  </div>
  <p class="fig-note">下書きを提出すると確認に進み、承認されると公開されます。差し戻されると下書きに戻ります。サンプルの流れです。</p>
</figure>
```

### 評価表（案 × 基準）

点数を `data-l="1"`〜`"5"` に入れると、セルが塗られます。数字が大きいほど地の色から離れて、色が目立ちます。ライトでは濃く、ダークでは明るくなるので、説明の文には「濃い」ではなく「色が目立つ」と書きます。数字は必ずセルにも書きます。合計の列は塗らずに太字にします。

- **合計の列は、案の列の直後（左から 2 番目）に置きます。** 幅 390px では表が枠の中で横に動くので、右端に置くと合計が初めの画面に入りません。幅 599px 以下では、先頭の列（案の名前）が左に固定され、ほかの列だけが動きます。
- **評価軸は 3〜5 個です。** 列が多い表は、`.tablewrap` の中で横に動きます。案の名前は短くします。
- **点数以外の状態にも使えます。** たとえば「Active」「終了」を 5 と 1 に割り当てます。`data-l` の割り当ては `fig-note` に書きます。

<!-- prettier-ignore -->
```html
<div class="tablewrap">
  <table class="heat">
    <caption>一覧型が 4&nbsp;基準の合計で最も高く、表型は変更のしやすさで最も低くなっています</caption>
    <thead><tr><th>案</th><th>合計</th><th>見た目の統一</th><th>実装の手間</th><th>変更のしやすさ</th><th>画面幅への強さ</th></tr></thead>
    <tbody>
      <tr><td><strong>一覧型</strong></td><td><strong>16</strong></td><td data-l="5">5</td><td data-l="3">3</td><td data-l="4">4</td><td data-l="4">4</td></tr>
      <tr><td>カード型</td><td>14</td><td data-l="3">3</td><td data-l="5">5</td><td data-l="3">3</td><td data-l="3">3</td></tr>
      <tr><td>看板型</td><td>15</td><td data-l="4">4</td><td data-l="2">2</td><td data-l="5">5</td><td data-l="4">4</td></tr>
      <tr><td>表型</td><td>13</td><td data-l="2">2</td><td data-l="4">4</td><td data-l="2">2</td><td data-l="5">5</td></tr>
    </tbody>
  </table>
</div>
<p class="fig-note">各 5 点満点で、5 が最良です。サンプルの数値。</p>
```

### 全セルが短い表（縦積み）

全セルが全角 50 字以内の表に使います。列が 4 つ以上あるときは、下の `class="stack wide"` の形にします。幅 599px 以下で、行が縦積みのブロックになります。各セルの前に、列の名前（`data-label` の文字）が出ます。見出しの行（`thead`）は見えなくなりますが、読み上げには残ります。数値が主体の表と評価表（`table.heat`）には使いません。

- **`data-label` は、全セルに書きます。** 値は `thead` の列の名前と同じにします。
- **1 列目が短い名前のときは、`td` に `class="nowrap"` を付けます。** 付けないと、広い画面で名前が 1 字ずつ折り返されます。
- **日付や数量のまとまりは `.nobr` で包みます。**

<!-- prettier-ignore -->
```html
<div class="tablewrap">
  <table class="stack">
    <caption>検証だけが、実装の終わる前に始まります</caption>
    <thead><tr><th>作業</th><th>期間</th><th>状態</th></tr></thead>
    <tbody>
      <tr><td class="nowrap" data-label="作業">設計</td><td data-label="期間"><span class="nobr">7 月 1 日〜8 月 15 日</span></td><td data-label="状態">完了しています。画面と API の方針を決めました。</td></tr>
      <tr><td class="nowrap" data-label="作業">実装</td><td data-label="期間"><span class="nobr">8 月 10 日〜10 月 31 日</span></td><td data-label="状態">進行中です。今日は <span class="nobr">10 月 11 日</span>で、期間の半分を過ぎました。</td></tr>
      <tr><td class="nowrap" data-label="作業">検証</td><td data-label="期間"><span class="nobr">10 月 20 日〜11 月 30 日</span></td><td data-label="状態">実装と 12&nbsp;日間重なります。重なる間は、画面ごとに実装と検証を交互に進めます。</td></tr>
      <tr><td class="nowrap" data-label="作業">公開</td><td data-label="期間"><span class="nobr">12 月 1 日〜12 月 15 日</span></td><td data-label="状態">検証が終わってから始めます。</td></tr>
    </tbody>
  </table>
</div>
```

### 列が 4 つ以上の表

列が 4 つ以上の表は、`<table class="wide">` にします。列の幅を保ったまま、`.tablewrap` の枠の中を横に動きます。列を押し縮めると 1 行が短くなり、何行もの段落に見えるためです。

- **セルは 1 文で、全角 50 字までにします。** 超える文が入るなら、下の行のカードにします。
- **折り返さない指定（`td.nowrap`）は、全角 8 字までの語にだけ付けます。** 見出しのセル（`th`）は全角 12 字までにします。
- **幅 599px 以下で縦に積みたいときは、`class="stack wide"` と重ねます。** 各 `td` に `data-label` を付けます。

<!-- prettier-ignore -->
```html
<div class="tablewrap">
  <table class="wide">
    <caption>検証だけが、実装の終わる前に始まります</caption>
    <thead><tr><th>作業</th><th>状態</th><th class="num">残り日数</th><th>次にすること</th></tr></thead>
    <tbody>
      <tr><td class="nowrap">設計</td><td class="state yes">完了</td><td class="num">0</td><td>画面と API の方針を、実装の担当に引き継ぎます。</td></tr>
      <tr><td class="nowrap">実装</td><td class="state">進行中</td><td class="num">20</td><td>一覧の画面から先に仕上げます。</td></tr>
      <tr><td class="nowrap">検証</td><td class="state">準備中</td><td class="num">50</td><td>実装が終わった画面から、順に確かめます。</td></tr>
    </tbody>
  </table>
</div>
```

### 文が主体の比較（行のカード）

1 件ごとに、長い文の項目がいくつもある比較に使います。表にすると、列が狭くなって読みにくくなる中身です。1 件を 1 枚のカードにし、題の下に、項目名と文を並べます。幅 760px 以上では、項目名が左の列に並びます。

- **題（`h3`）は、その 1 件の名前にします。** 記号や番号で呼ばず、中身を表す名前を書きます。
- **項目名（`dt`）は、全部のカードで同じ並びにします。** 並びがそろうと、カード同士を見比べられます。
- **文（`dd`）は、です・ます の文で書きます。** 枠が狭いことを理由に、名詞で止めません。

<!-- prettier-ignore -->
```html
<ul class="rowcards">
  <li>
    <h3>見出しの書き方</h3>
    <dl>
      <div><dt>直す前</dt><dd>見出しが「根拠」「結論」のような分類名だけで、読んでも主張が分かりませんでした。</dd></div>
      <div><dt>直した後</dt><dd>見出しを主張の文にしました。見出しだけを上から読めば、報告書の筋が通ります。</dd></div>
      <div><dt>理由</dt><dd>読み手は、最初に見出しだけを拾い読みするためです<sup class="ref"><a href="#ref-1">[1]</a></sup>。</dd></div>
    </dl>
  </li>
  <li>
    <h3>表のセルの長さ</h3>
    <dl>
      <div><dt>直す前</dt><dd>4 列の表のセルに、100 字を超える文が入っていました。</dd></div>
      <div><dt>直した後</dt><dd>長い文は、このカードの形に移しました。表には、短い語と数値だけを残しています。</dd></div>
      <div><dt>理由</dt><dd>列が狭いと 1 行が全角 5〜10 字になり、何行もの段落に見えるためです。</dd></div>
    </dl>
  </li>
</ul>
```

### 判断カード

「次に判断が要る点」に使います。判断 1 つを 1 枚のカードにし、4 つの欄を同じ並びで書きます。欄が 1 つでも空だと、`check_report.mjs` が ERROR にします。

- **何が起きているか（`.d-situation`）。** いまの状態を、事実で書きます。
- **なぜ決める必要があるか（`.d-reason`）。** 状況の言い換えではなく、決めないと何が止まるかを書きます。
- **選ぶと何が起きるか（`.d-options`）。** 選択肢ごとに 1 項目で、2 つ以上書きます。選択肢の名前は、中身を表す言葉にします。
- **推奨と根拠（`.d-pick`）。** 推す選択肢の名前を `.d-choice` に、根拠を `.d-basis` に書きます。未確認のことがあれば、根拠に書き添えます。
- **回答の名前（`data-answer`）。** カードごとに、英小文字・数字・ハイフンの名前を付けます。発行したページでは、選択肢がそのまま回答のボタンになり、この名前で回答を保存します。選択肢の名前は `<b>` で書き、`.d-choice` と同じ言葉にします。同じ言葉のボタンに「推奨」の印が付きます。発行のあとで名前を変えると、前の回答とつながらなくなります。

<!-- prettier-ignore -->
```html
<article class="decision" data-answer="decision-name">
  <h3>公開の日を、検証が終わる日まで延ばすか（10 月 20 日までに決める）</h3>
  <dl>
    <div class="d-situation"><dt>何が起きているか</dt><dd>実装が 10&nbsp;日遅れています。いまの予定では、検証の期間が実装と 12&nbsp;日間重なります。</dd></div>
    <div class="d-reason"><dt>なぜ決める必要があるか</dt><dd>公開の日が決まらないと、告知の文面と、問い合わせ窓口の人の手配を始められません。</dd></div>
    <div class="d-options"><dt>選ぶと何が起きるか</dt><dd><ul>
      <li><b>公開の日を 2 週間延ばす</b>: 検証を全部の画面で終えてから公開できます。告知は出し直しになります。</li>
      <li><b>予定の日に公開する</b>: 告知はそのまま使えます。検証が終わらない画面が 3 つ残ります。</li>
    </ul></dd></div>
    <div class="d-pick"><dt>推奨と根拠</dt><dd><p class="d-choice">公開の日を 2 週間延ばす</p><p class="d-basis">検証の終わっていない画面に、支払いの画面が含まれるためです。告知を出し直す手間は未確認です。</p></dd></div>
  </dl>
</article>
```

### 手順

順番に意味があるときだけ使います。番号は CSS が振るので、`<li>` に書きません。1 行目を `<strong>` にすると、見出しと説明が分かれます。

<!-- prettier-ignore -->
```html
<figure class="fig">
  <figcaption>作業は 4&nbsp;段階で進み、3&nbsp;段階目で必ず人が確認します</figcaption>
  <ol class="steps">
    <li><strong>評価軸を決める</strong>案を比べる基準を 3〜5 個に絞ります。</li>
    <li><strong>案を作る</strong>同じサンプル文言で、案ごとに画面を作ります。</li>
    <li><strong>人が見比べる</strong>ライトとダークの両方で、切り替えて確かめます。</li>
    <li><strong>推奨案を決める</strong>評価表の合計と理由を添えて報告します。</li>
  </ol>
</figure>
```

### 文と図の並び

左に文章、右に図を置きます。`split rev` にすると左右が逆になります。幅 760px 未満では縦に積まれます。文章側は図の読み方だけを書き、図の数字をなぞりません。図の部分には、上の横棒などの `<figure class="fig">` をそのまま入れます。

図の枠は、幅が列の半分ほどになります。横棒のラベルは、幅 760px 以上では棒の上の行に出ます。

<!-- prettier-ignore -->
```html
<div class="split">
  <div>
    <h3>棒の長さで差を見ます</h3>
    <p>一番上の色が付いた棒が推奨する案です。ほかの 3 案とは 20 点以上の差があります。</p>
  </div>
  <figure class="fig">
    <figcaption>推奨案は次点より 22&nbsp;点高くなっています</figcaption>
    <ul class="hbar" role="list">…</ul>
    <p class="fig-note">100 点満点。サンプルの数値。</p>
  </figure>
</div>
```

## 数字タイル・所見・内訳バー・進捗バー・並列比較の書き方

`template.html` に例がないので、ここの書き方に合わせます。

- **所見。** `<div class="finding stop"><span class="chip stop">Blocking</span> <strong>見出し</strong><p>1 文。</p></div>` と書きます。`stop` / `warn` / `ok` を切り替えます。
- 画面検証の所見は、Blocking / 要確認 / 問題なし を縦線の色とチップの文字の両方で示します。所見は文で言い切り、読み手に画像の目視を頼みません。画像は data: URI で埋め込みます。
- **数字タイル。** `<ul class="tiles"><li class="tile ok"><span class="n">12</span><span class="l">調べた原則</span></li>…</ul>` と書きます。上辺の色はラベルの文字と同じ意味にします。単位は `<span class="u">か月</span>` で数字の後ろに置きます。
- **内訳バー。** `<div class="dist" role="img" aria-label="12 件中 満たす 3、一部 3、なし 5、要確認 1"><span class="ok" style="flex:3"></span>…</div>` と書きます。`flex` に件数そのものを入れ、タイルの数と一致させます。
- **進捗バー。** `<div class="bar" role="img" aria-label="進捗 60%"><span style="width:60%"></span></div>` と書きます。横に数値の文字も並べます。
- **並列比較。** `<div class="compare"><figure><figcaption>変更前</figcaption>…</figure><figure><figcaption>変更後</figcaption>…</figure></div>` と書きます。

## 配色

配色は dataviz スキルの方針と検証スクリプト（`validate_palette.js`）に従います。カードの地の色（`--panel`）は、ライトが `#ffffff`、ダークが `#1a2125` です。

### カテゴリ色

色の順番は検証の前提なので変えません。

| 番号   | 色       | ライト    | 地の色との対比 | ダーク    | 地の色との対比 |
| ------ | -------- | --------- | -------------- | --------- | -------------- |
| `--c1` | 青       | `#2a78d6` | 4.42           | `#3987e5` | 4.48           |
| `--c2` | 橙       | `#eb6834` | 3.20           | `#d95926` | 4.20           |
| `--c3` | 青緑     | `#1baf7a` | 2.82           | `#199e70` | 4.79           |
| `--c4` | 黄       | `#eda100` | 2.17           | `#c98500` | 5.31           |
| `--c5` | マゼンタ | `#e87ba4` | 2.69           | `#d55181` | 4.13           |
| `--c6` | 緑       | `#008300` | 4.95           | `#008300` | 3.30           |

検証の結果は次のとおりです。ΔE は 2 色の見た目の差を 1 つの数にしたもので、大きいほど見分けやすくなります。dataviz の 8 色（上の 6 色に紫と赤を足したもの）で検証しました。このテンプレートは先頭の 6 色を使います。隣り合う色の最悪の組は、6 色だけで測り直しても同じ値でした。

| 検査                                                  | 基準    | ライト                | ダーク     |
| ----------------------------------------------------- | ------- | --------------------- | ---------- |
| 色の見え方の違いを想定して測った、隣り合う色の最小 ΔE | 8 以上  | 9.1                   | 8.4        |
| 通常の色の見え方で測った、隣り合う色の最小 ΔE         | 15 以上 | 19.6                  | 19.3       |
| 地の色との対比が 3:1 以上                             | 全色    | `c3` `c4` `c5` が未満 | 全色が通過 |

- **値を文字で併記する決まり。** ライトの `c3`・`c4`・`c5` は、地の色との対比が 3:1 未満です。この 3 色を使う図では、値を必ず文字で併記し、表でも同じ数字を読めるようにします。
- 横棒の背景（トラック、`--idle`）の上では、ライトの `c2`〜`c5` とダークの `c6` が 3:1 未満です。値の文字（`.hbar-val`）を外さないでください。
- **系列の数。** 3 本までは色だけでも見分けられます。4 本では直接ラベル（線の端に系列名）を付けます。5〜6 本は凡例か小さな複数の図に分け、7 本以上は表にします。色を足して 7 色目以降を作りません。
- **文字の色。** 系列の色は、棒・線・点・凡例の四角に付けます。文字は `--ink` と `--muted` で書きます。

### 連続色（評価表）

青 1 色の濃淡 5 段です。ライトは点数が上がるほど濃くなります。ダークは濃淡を逆にして、点数が大きいほど地の色から離れて目立つようにしています。文字の色は段ごとに決め、対比は 4.5:1 以上です。

| 点数 | ライトの塗り | 文字      | 対比  | ダークの塗り | 文字      | 対比  |
| ---- | ------------ | --------- | ----- | ------------ | --------- | ----- |
| 1    | `#cde2fb`    | `#1c2327` | 12.03 | `#1f3a57`    | `#e4e9eb` | 9.52  |
| 2    | `#86b6ef`    | `#1c2327` | 7.54  | `#2a5a92`    | `#ffffff` | 7.06  |
| 3    | `#3987e5`    | `#0b1114` | 5.22  | `#3987e5`    | `#0b1114` | 5.22  |
| 4    | `#1c5cab`    | `#ffffff` | 6.63  | `#86b6ef`    | `#0b1114` | 9.01  |
| 5    | `#0d366b`    | `#ffffff` | 11.95 | `#cde2fb`    | `#0b1114` | 14.37 |

### 強調 1 色とグレーを既定にする理由

dataviz の方針では、カテゴリ色は「系列そのものが主題」のときに使う色です。ふつうの図に 6 色を使うと、見せたい 1 点が色の中に埋もれます。強調する 1 本だけに色を付け、残りをグレーにすると、図が分かりやすくなることが多くあります。色が 1 色なら、凡例と見比べる手間もなくなります。

## 使わない図

- **円グラフ。** 近い値の比較に向きません。割合は内訳バーか積み上げ横棒にします。
- **二重軸。** 2 つの目盛りの合わせ方が任意なので、データにない相関が見えてしまいます。図を 2 つに分けるか、始点を 100 にそろえた 1 つの軸にします。
- **3D。** 奥行きは値を表さないので、使いません。
- **色だけの凡例。** 色が見分けにくい読み手がいるため、凡例の四角の隣に系列名を文字で書き、値も文字で併記します。
