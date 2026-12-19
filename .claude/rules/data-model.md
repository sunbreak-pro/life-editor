---
paths:
  - "supabase/**"
  - "shared/src/services/**"
  - "shared/src/types/**"
  - "shared/src/utils/generateId.ts"
  - "mcp-server/src/**"
---

# データを触るときの決まり（path-scoped rule）

規約の元は [`db-conventions.md`](../docs/vision/db-conventions.md) です。ここには要点と節への案内を置きます。

- **特化テーブルか汎用 Database か**: 特化 UI（DnD・カレンダー・ルーチン生成・リマインダー）が要るなら特化テーブルにします。型付きフィールド + フィルタ + 集計で済むなら汎用 Database ですが、凍結中で実装がありません（[凍結の決定](../decisions/D-20260704-main-1.md)）。
- **ID の不変式**: TodoNode は `<type>-<timestamp+counter>` です。`<type>` は `items_meta.role` の値で、Todo は `task` のままです（#831）。DailyNode は `daily-<YYYY-MM-DD>`、ほかは `generateId(prefix)` です。すべて String で、`id` は role をまたいで一意です。
- **ソフトデリート**: `is_deleted` + `deleted_at` で消し、TrashView で戻します。対象の元は `shared/src/components/TrashView.tsx` の `TrashCategory` です。
- **Routine に専用の Tag / Link の画面を持たせません**: 要るなら、生成された Event の側に付けます（[Routine を実装詳細に隠す決定](../decisions/D-20260711-main-1.md)）。
- **アカウントの分離**: Cloud Sync はログインしたアカウントごとに動き、RLS の owner-only で分けます。

## db-conventions の節

| 知りたいこと | 節 |
| --- | --- |
| 2 行分割と `updated_at` の進め方（payload は `updated_at` を持たない） | §10.1・§10.2 |
| 親子を縛る複合 FK | §10.4 |
| 差分の読み出し（`changed_at` と `items_meta_tombstones`。`updated_at` は使わない） | §10.9 |
| `goal_todo_links` と、role の一覧の元 `items_meta_role_check` | §15 |
| 機能を消しても残した表（`tables_payload`・`app_records` など） | §16・§17 |
