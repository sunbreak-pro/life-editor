# MEMORY (chat-tags-docs)

> RETIRED: 2026-12-14 — 2026-11-03 以前から更新が無く、担当の作業場所も無いため、main のチャットが集計から外しました（2026-12-14 のこうだいさんの回答。決定の記録 = decisions/2026-12-14-memo-diet-deploy-close-and-routine-prs.md）。再開するときは、この行を消します。

## 進行中

（なし）

## 直近の完了

- #1805 Status `REFERENCE` の計画書を `plans/` 残置で統一（deletion-targets 1 本を戻し、相対リンクを両向きで追随）✅（2026-09-21・PR #1807 open）
- #1806 `briefs/_COMMON-CONTEXT.md` に凍結注記を追加（版数は 4.1 のまま据え置き・brief 本文は無変更）✅（2026-09-21・PR #1808 open）
- #1391 常時ロード面の数値 drift と dead path（add-ipc-channel 7 → 実測 10・Database 凍結の tier-1 反映ほか）✅（2026-09-02・PR #1451 merged）
- #1390 #1293 Trash 移設と #1152/#1171 Connect 再編の design docs 追随（IA.md / README / tier-2）✅（2026-09-02・PR #1461 merged）
- #1366 タグアイコンを 26 → 56 に拡張（個別 import 維持・eager チャンク +2.84 KB gzip）✅（2026-09-01・PR #1383 open）
- #1342 アイコンピッカーを開いた状態の Escape がタグ編集モーダルごと閉じる不具合 ✅（2026-08-31・PR #1346 merged）

## 予定

- PR #1807 / #1808 の merge はこうだいさんの手番（P-001）。merge 後に #1805 / #1806 を close する
- 判断キューは空。D-20260902-tags-1 / -2 は 2026-09-21 に `.claude/decisions/` 台帳へ昇格済み
- 次の自分宛は `gh issue list -R sunbreak-pro/life-editor --label section:tags --state open` で拾う
