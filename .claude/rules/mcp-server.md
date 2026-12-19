---
paths:
  - "mcp-server/**"
---

# MCP Server を触るときの決まり（path-scoped rule）

`mcp-server/` の道具を足す・直すときだけ要る決まりです。CLAUDE.md §5 には、入口が 2 本あることと、ツール集合の元のファイルの名前だけを残しています。

- **入口は 2 本で、ハンドラは 1 本**（[スマホから MCP を使う決定](../decisions/D-20260909-mcp-mobile-1.md)）: `mcp-server/src/index.ts` は stdio（Desktop 専用）、`mcp-server/src/worker.ts` は Cloudflare Workers 上の Remote MCP（スマホの Claude アプリのカスタムコネクタ）です。MCP Server は独立した Node.js のプロセスで、Claude Code が stdio でつないで同じ DB を直接操作します。拡張アプリ用の 3 本目の Worker は #2720 で消しました。
- **新しいドメインは `src/remoteTools.ts` に足す**: ツール集合の元は `remoteTools.ts`（どこでも動くドメイン）で、`src/tools.ts` はそれに verification harness を足したものです。harness は `node:fs` の台帳を持つので、local 専用です。逆に `tools.ts` へ足すと、Worker の側だけ無言で欠けます。
- **Worker の前提**: スマホ用の Worker（`worker.ts`）の認証は、URL パスの共有シークレット 1 本です（不一致は 404。per-user OAuth は、配布ユーザーに開くときの課題です）。`vars.LIFE_EDITOR_TZ` は必須です。Workers の isolate は UTC 固定で、未設定なら日付のツールが前日を返すので、`worker.ts` が例外にします。
- **道具の失敗は `mcp-server/src/errorCodes.ts` の code を付けて投げる**: 引数の誤りは `invalidArguments()`、見つからないは `notFoundError()`、許可されないは `CodedError("forbidden", …)` です。素の `Error` は code が `failed` になり、呼び手が文面を読んで分岐するしかなくなります。code は `structuredContent.code` に載り、文面は変わりません。
- **ツールを足したら `cd mcp-server && npm run catalog` を回す**: Settings の AI 連携カードは、ビルド時に作る `shared/src/generated/mcpToolCatalog.json` を読みます。shared から registry を直に import すると、handler 経由で Supabase クライアントがフロントのバンドルに混ざるため、パッケージの境界をデータで越えます。再生成を忘れると `mcp-server/tests/toolCatalogFreshness.test.ts` が落ちます。
