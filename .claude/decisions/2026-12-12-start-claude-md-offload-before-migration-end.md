---
id: 2026-12-12-start-claude-md-offload-before-migration-end
type: decision
status: answered
asked: 2026-12-12
answered: 2026-12-12
chat: main
answer: 待つ決定を外して計画書を書く
topics: [context-cost, migration-gate, claude-md]
refs: ["#3028", "docs/vision/plans/2026-12-12-claude-md-offload.md", "docs/vision/claude-md-layering.md", "docs/reports/2026-08-06-context-fixed-cost-baseline.md", ".claude/2026-05-04-cross-platform-migration.md"]
supersedes: ["D-20260806-main-3"]
superseded-by: []
implemented-by: []
promoted-to: null
---

# CLAUDE.md の組み直しを、移行の完了を待たずに始めるか

## 背景

キューを経ず、報告書「常駐コンテキストの精査」（https://claude.ai/artifact/2YWrrWwYEjyixn5e5yy2i8 ）を 2026-12-12 に出し、こうだいさんがチャットの選択式の質問で答えた。

- `.claude/CLAUDE.md` は 9,351 tok あり、セッションの開始と圧縮のたびに読み込まれる分で最も大きい。サブエージェントにも届くので、Workflow で何体も起こすとその体数ぶん効く。
- 2026-08-06 に「CLAUDE.md の中身を rules やスキルへ移す作業は、移行が終わってから」と決めていた（`D-20260806-main-3.md`）。理由は「移行中は移送先そのものが動くので、移送とリンクの書き換えを 2 回やることになる」だった。
- 2026-12-12 時点の移行は、Electron の包装まで終わっている。スマホのアプリの殻は作らないことに決まった（#2760）。完成の条件の残りは 3 つで、そのうち 1 つが「CLAUDE.md / vision / requirements が新スタック前提」である。移送先が動くという待つ理由は、もう当たらない。

## 選択肢と裁定

- **待つ決定を外して計画書を書く**（採用）: 組み直しを今から始める。計画書は `docs/vision/plans/2026-12-12-claude-md-offload.md`。1 PR で 1 項目ずつ移し、移す前後で測る。
- 移行の完成まで待つ（却下）: 待つ理由が消えたまま 9,351 tok が続く。完成の条件の 1 つが CLAUDE.md の書き直しなので、待つと互いに相手を待つ形になる。

## 変わらないこと

`D-20260806-main-3.md` の但し書き（グローバル側の `~/.claude/` は移行を待たない）は、この決定でも変わらない。
