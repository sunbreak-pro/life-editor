---
id: 2026-12-02-use-granted-api-credits-in-app
type: decision
status: answered
asked: 2026-12-01
answered: 2026-12-02
chat: main
answer: mixed
topics: [ai, claude-api, cost, briefing]
refs: ["#2953", "#2955", "docs/reports/2026-12-01-claude-api-embed-options.html", "docs/vision/plans/2026-11-16-morning-briefing-on-api-credits.md"]
supersedes: ["docs/vision/core.md § NG-4", "docs/vision/coding-principles.md § 7", "docs/vision/plans/2026-07-15-briefing-loop.md § 決定 5"]
superseded-by: []
implemented-by: []
promoted-to: null
---

# Claude API を、プランに付く毎月の API クレジットの範囲で使うか

## 背景

キューを経ず、判断の材料の報告書「Claude の組み込み方」（https://claude.ai/artifact/VjfSxZ4YJirqUzKRzUtqgA）を 2026-12-01 に出し、こうだいさんが 2026-12-02 にチャットで 3 つに答えた。

- こうだいさんの依頼は「life-editor に、API キーで Claude を組み込みたい。月 200 ドルまで自由に使えるので、それを有効に使う」だった。Ultra プランに、毎月 200 ドルの API クレジットが付く。繰り越せず、使い切ると API が止まるだけで、プランへの請求には回らない。
- それまでの方針は「Claude API 直接課金は使わない」だった（`docs/vision/core.md` の Non-Goal、`docs/vision/coding-principles.md` §7、CLAUDE.md §1）。`core.md` は「将来例外検討は留保」と添えていた。2026-07-16 の朝刊の計画の決定は、アプリ内のボタンから Claude を呼ぶ形を、この方針を理由に採らなかった。
- 一方で、API クレジットで朝刊を書くスクリプトが 2026-11-20 から毎朝動いていて、文書と実態が食い違っていた。
- 調べた結果、技術の壁は残っていなかった。スマホ用の MCP を動かしている Cloudflare の Worker に入口を足せば、鍵を Worker の秘密の値に置いたまま、MCP の道具の処理を再利用できる。月の見込みは、朝刊・講評・チャット・クイック記録・夕刊を全部回しても、Sonnet 5.5 で約 63 ドル、チャットだけ Opus 5.5 にして約 107 ドルだった（回数の仮定からの計算、安全率 3 割込み）。

## 選択肢と裁定

- **方針を改めるか**: 付与クレジットの範囲で使うと改める（**採用**）。朝刊だけを例外にして据え置く（却下 — アプリへの組み込みを始められない）。
  - 支払い方法の登録・自動チャージ・クレジットの購入はしない。現金の追加の支出は $0 のままにする。
- **12 月 20 日の締めまでに、どこまで入れるか**: 段階で進め、12 月 13 日に続きを決める（**採用**）。最初からチャットまで狙う（却下 — 実作業が 7〜9 日かかり、UI の Issue の時間を削る）。講評ボタンだけにする（却下）。
  - 最初は、土台と朝刊の講評ボタンを作る。講評ボタンは、Claude に道具を渡さない。12 月 13 日の見直しで、読み取りのチャットを期日までに入れるかを決める。書き込みと定時の夕刊は、完成のあとに回す。
- **モデル**: チャットは Opus 5.5、定型の処理は Sonnet 5.5（**採用**）。全部 Sonnet 5.5（却下 — 月に 137 ドルほどのクレジットが使われずに消える）。全部 Opus 5.5（却下）。

構成は、報告書で比べた 5 つのうち「Worker が Claude API を呼び、道具は Worker の中で実行する」を採る。MCP コネクタに実行させる形、Claude Managed Agents、Desktop のアプリが鍵を持つ形、Supabase の Edge Function は採らない。理由と見直す条件は、報告書の「構成」の節にある。

## 却下案が復活する条件

- 現金を払って使うかは、付与クレジットの制度（金額・対象・繰り越し）が変わったときに決め直す。
- Claude Managed Agents は、数十分かかる自律の作業を頼みたくなったときに見直す。

## 波及

- CLAUDE.md §1、`docs/vision/core.md`、`docs/vision/coding-principles.md` §7、`docs/requirements/tier-1-core.md`、朝刊の計画（`2026-07-15-briefing-loop.md`）、移行の計画書、完成の計画書、朝刊の自動化の計画、セキュリティの確認の計画を、この決定に合わせて直した（#2953）。「完成まで $0」は、現金の支出の決まりとして残した。
- 実装は #2955（土台と講評ボタン）から始める。画面が変わるので、先に画面の案をこうだいさんが確かめる。新しい DB の表は作らない。
- 鍵は、朝刊のスクリプトの鍵とは別の作業場所で作る。ブラウザにも、Desktop のアプリにも置かない。
