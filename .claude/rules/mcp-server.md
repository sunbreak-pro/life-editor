---
paths:
  - "mcp-server/**"
---

# MCP Server を触るときの決まり（path-scoped rule）

`mcp-server/` の道具を足す・直すときだけ要る決まりです。入口の構成（stdio と Worker の 2 本）とツール集合の元は CLAUDE.md §5 にあります。

- **道具の失敗は `mcp-server/src/errorCodes.ts` の code を付けて投げる**: 引数の誤りは `invalidArguments()`、見つからないは `notFoundError()`、許可されないは `CodedError("forbidden", …)` です。素の `Error` は code が `failed` になり、呼び手が文面を読んで分岐するしかなくなります。code は `structuredContent.code` に載り、文面は変わりません。
- **ツールを足したら `cd mcp-server && npm run catalog` を回す**: Settings の AI 連携カードは、ビルド時に作る `shared/src/generated/mcpToolCatalog.json` を読みます。shared から registry を直に import すると、handler 経由で Supabase クライアントがフロントのバンドルに混ざるため、パッケージの境界をデータで越えます。再生成を忘れると `mcp-server/tests/toolCatalogFreshness.test.ts` が落ちます。
