---
paths:
  - "shared/**"
  - "web/**"
  - "desktop/**"
  - "mcp-server/**"
  - "scripts/**"
  - ".github/workflows/**"
---

# 検証を回すときの決まり（path-scoped rule）

PR の前に回すゲートの元は [`ci.yml`](../../.github/workflows/ci.yml) です。`verify` ジョブのステップ列と `docs-lint` ジョブがすべてで、コマンドをここに写しません（[列挙をやめる決定](../decisions/D-20260816-main-2.md)）。

- **回し方は `node scripts/local-ci.mjs`**: `ci.yml` を実行時に読んで全ステップを回し、終了コードの表を出します。`--list` は読み取った結果だけを出し、`--skip-install` は `npm ci` を飛ばします。
- **触ったパッケージだけでなく全部回す**: 依存が shared → web → desktop / mcp-server の一方向なので、`shared/` の変更だけで下流の 3 つが落ちます。手で回すときは、`verify` ジョブを上から読み、各ステップの `working-directory` で同じ `npm run <script>` を打ちます。
- **`build` はテストファイルを見ず、`vitest` は型を見ない**: 両方が緑でも、shared と web の `typecheck:tests` だけが赤くなります。
- **`web` の lint は `web/` の下しか歩かない**: `shared/` の lint error は `cd shared && npm run lint` でしか出ません。
- **`cd web && npm run build` は shared も web 側の tsc で検査する**: `web/tsconfig.json` が `../shared` を参照するためです。片方だけ緑でも安心しません。
- **`scripts/docs-lint.sh` は `LC_ALL=C` を付けて回す**: Git Bash の grep 3.0 と UTF-8 の locale では、日本語の Status 行が偽陽性になります。
- **`( npm run X | tail )` の終了コードを見ない**: 返るのは `tail` の 0 です。出力を変数へ取って `code=$?` を見るか、`set -o pipefail` を使います。
- **export する関数とコンポーネントは、戻り値の型を明示する**: 公開 API の型を推論に任せません。
