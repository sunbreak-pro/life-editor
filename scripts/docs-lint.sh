#!/usr/bin/env bash
#
# docs-lint — .claude ドキュメント整合の機械検査（#173 / docs-consistency-cleanup Phase 7）
#
# 検査項目:
#   (a) 相対リンク実在   : .claude/**/*.md の [..](target) が実在するか（#528 で docs/ 限定から拡大）
#   (b) 旧トークン名残存 : notion-* / ink-*（known-issues/ は凍結アーカイブのため除外、
#                          「旧称」「仮称」「retired」「旧トークン」の歴史注記行も除外）
#   (c) plans/ Status enum: Draft / IN PROGRESS / BLOCKED / COMPLETED / SUPERSEDED /
#                          DEFERRED / REFERENCE / ACTIVE (adopted policy) のみ許可
#   (d) 完了プラン残置   : Status: COMPLETED / SUPERSEDED のファイルが plans/ に残っていないか
#   (e) 記録グラフ層 / (f) known-issue 計測の自己検査 / (g) 担当表とファイルの重なり検査の自己検査
#   (h) 入口の文書の大きさ: .claude/CLAUDE.md の推定 tok が上限を超えていないか
#
# 実行: bash scripts/docs-lint.sh
#   - ローカル: リポジトリ内どこからでも可（git toplevel へ cd する）
#   - CI: .github/workflows/ci.yml の docs-lint ジョブが PR / main push で実行
# 違反は 1 行 1 件で報告し、1 件でもあれば exit 1。
#
# 規約の正本: .claude/rules/docs-consistency.md（enum 語彙・歴史注記の除外条件）

set -uo pipefail
cd "$(git rev-parse --show-toplevel)"

FAIL=0
report() {
  printf '%s\n' "$1"
  FAIL=1
}

PLANS_DIR=".claude/docs/vision/plans"

# ---------------------------------------------------------------------------
# (a) 相対リンク実在チェック
#     対象: .claude/**/*.md 全部（#528 で docs/ 限定から拡大 — archive/ 移動時の
#           リンク切れを検出するため）
#     除外: http(s) / mailto / file: の絶対 URL、ページ内アンカー（#...）、
#           git 非追跡の派生ビュー 5 本（memory/INDEX.md / history/INDEX.md /
#           .claude/INDEX.md / .claude/decisions/INDEX.md / .claude/archive/INDEX.md —
#           共通の hook と records.mjs index が再生成するため CI の checkout
#           には存在しない。CLAUDE.md §9 / rules/records.md §4 参照。リンク元としても
#           同様に除外）、
#           旧式 worktree 置き場（.claude/worktrees/ — 別 checkout の実体）
# ---------------------------------------------------------------------------
ALL_MD_FILES=$(find .claude -path '.claude/worktrees' -prune -o -name '*.md' -print | sort)
for f in ${ALL_MD_FILES}; do
  case "$f" in
    *memory/INDEX.md | *history/INDEX.md) continue ;;             # derived views
    .claude/INDEX.md | .claude/decisions/INDEX.md) continue ;;    # derived views (#735)
    .claude/archive/INDEX.md) continue ;;                         # derived view (#1337)
  esac
  dir=$(dirname "$f")
  while IFS= read -r target; do
    [ -z "$target" ] && continue
    case "$target" in
      http://* | https://* | mailto:* | file:* | \#*) continue ;;
    esac
    path="${target%%#*}"
    [ -z "$path" ] && continue
    case "$path" in
      *memory/INDEX.md | *history/INDEX.md) continue ;; # derived views
    esac
    if [ ! -e "$dir/$path" ]; then
      # gitignore 済みの派生ビュー（.claude/INDEX.md / decisions/INDEX.md 等）は CI の
      # checkout に存在しないのが正常。git に正規化させて ignore 判定し、該当なら見逃す
      # （ローカルでは実体があるのでこの分岐に来ない）。
      if git check-ignore -q "$dir/$path" 2>/dev/null; then continue; fi
      report "docs-lint(a) broken link: $f -> $target"
    fi
  done < <(
    # コードフェンス（```...```）とインラインコード（`...`）はリンクとして扱わない
    # （sed / grep のコマンド例に ](...) 形が現れて誤検知するため — #528）
    awk '/^[[:space:]]*```/{fence=!fence; next} !fence' "$f" 2>/dev/null |
      sed 's/`[^`]*`//g' |
      grep -oE '\]\([^)]+\)' | sed -E 's/^\]\(//; s/\)$//'
  )
done

# ---------------------------------------------------------------------------
# (b) 旧トークン名（notion-* / ink-*）残存チェック
#     known-issues/ は凍結アーカイブ（旧トークン本文を意図して保持）のため除外。
#     歴史注記行（旧称 / 仮称 / retired / 旧トークン を含む行）も除外。
# ---------------------------------------------------------------------------
OLD_TOKEN_HITS=$(grep -rnE '\b(notion|ink)-[a-z0-9]' .claude/CLAUDE.md .claude/docs .claude/rules 2>/dev/null |
  grep -v '\.claude/docs/known-issues/' |
  grep -vE '旧称|仮称|retired|旧トークン' || true)
if [ -n "${OLD_TOKEN_HITS}" ]; then
  while IFS= read -r hit; do
    report "docs-lint(b) old token name: $hit"
  done <<<"${OLD_TOKEN_HITS}"
fi

# ---------------------------------------------------------------------------
# (c) plans/ frontmatter の Status enum 準拠チェック
#     enum 値の後ろには空白区切りの注記（— ... / # ... 等）を許可する。
# ---------------------------------------------------------------------------
STATUS_ENUM='Draft|IN PROGRESS|BLOCKED|COMPLETED|SUPERSEDED|DEFERRED|REFERENCE|ACTIVE \(adopted policy\)'
for f in "${PLANS_DIR}"/*.md; do
  status_line=$(grep -m1 -E '^Status:' "$f" || true)
  if [ -z "${status_line}" ]; then
    report "docs-lint(c) missing Status line: $f"
    continue
  fi
  if ! printf '%s' "${status_line}" | grep -qE "^Status:[[:space:]]*(${STATUS_ENUM})([[:space:]].*)?$"; then
    report "docs-lint(c) non-enum Status: $f: ${status_line}"
  fi
done

# ---------------------------------------------------------------------------
# (d) 完了プランの plans/ 残置検出（COMPLETED / SUPERSEDED は archive/ へ移動する規約）
# ---------------------------------------------------------------------------
for f in "${PLANS_DIR}"/*.md; do
  if grep -m1 -qE '^Status:[[:space:]]*(COMPLETED|SUPERSEDED)' "$f"; then
    report "docs-lint(d) completed plan left in plans/ (move to .claude/archive/): $f"
  fi
done

# ---------------------------------------------------------------------------
# (e) 記録グラフ層の検証（正本 = .claude/scripts/records.mjs）
#     decisions/ frontmatter スキーマ・supersede 双方向・ANSWERS 突合。
#     索引 2 本の鮮度は検査しない（#735 で git 非追跡の派生ビューにしたため。
#     再生成は SessionStart hook / 手動 `records.mjs index`）。
# ---------------------------------------------------------------------------
if command -v node >/dev/null 2>&1; then
  RECORDS_OUT=$(node .claude/scripts/records.mjs check 2>&1) || while IFS= read -r line; do
    report "docs-lint(e) ${line}"
  done <<<"${RECORDS_OUT}"
else
  echo "docs-lint: warn — node が無いため (e) records check をスキップ" >&2
fi

# ---------------------------------------------------------------------------
# (f) known-issue 参照計測スクリプトの自己検査（正本 = .claude/scripts/known-issue-usage.mjs）
#     CI ランナーに ~/.claude/projects は無いので、実走査ではなく純関数
#     （セッション鍵の畳み込み / bulk 判定 / 注入元検出 / 日付との衝突回避）
#     だけを検査する。ここが唯一の機械ゲートで、無いと静かに腐る。
# ---------------------------------------------------------------------------
if command -v node >/dev/null 2>&1; then
  KIU_OUT=$(node .claude/scripts/known-issue-usage.mjs --selftest 2>&1) || while IFS= read -r line; do
    report "docs-lint(f) ${line}"
  done <<<"${KIU_OUT}"
else
  echo "docs-lint: warn — node が無いため (f) known-issue-usage selftest をスキップ" >&2
fi

# ---------------------------------------------------------------------------
# (g) 担当表の自己検査と records.mjs の単体テスト
#     担当表（lane-ownership.json）の glob がすべて tree のファイルに当たり、2 つのレーンが同じ
#     ファイルを持たないこと。改名・削除で担当表が静かに古びるのを止める。検査の道具は
#     claude-dotfiles の共通の scope-overlap.mjs（worktree-policy スキル）で、リポジトリには置かない。
#     CI の checkout には共通の道具が無いので、見つかったときだけ回し、無ければ警告して飛ばす
#     （手元で CI を流す node scripts/local-ci.mjs では回る）。CI の checkout には origin/main
#     という名前の参照がないので --base HEAD で読む。
# ---------------------------------------------------------------------------
SHARED_SCOPE_OVERLAP="${HOME:-}/.claude/skills/worktree-policy/scripts/scope-overlap.mjs"
if command -v node >/dev/null 2>&1; then
  if [ -f "${SHARED_SCOPE_OVERLAP}" ]; then
    MAP_OUT=$(node "${SHARED_SCOPE_OVERLAP}" --check-map --base HEAD 2>&1) || while IFS= read -r line; do
      report "docs-lint(g) ${line}"
    done <<<"${MAP_OUT}"
  else
    echo "docs-lint: warn — 共通の scope-overlap.mjs（claude-dotfiles）が無いため (g) の担当表の検査をスキップ" >&2
  fi
  # node --test prints the whole TAP stream; only its tail (the failing cases and the totals) is useful.
  # records.mjs is run by (e) on every PR; its tests build their own temp trees and need no network.
  REC_TEST_OUT=$(node --test .claude/scripts/records.test.mjs 2>&1) || while IFS= read -r line; do
    report "docs-lint(g) ${line}"
  done <<<"$(tail -n 30 <<<"${REC_TEST_OUT}")"
else
  echo "docs-lint: warn — node が無いため (g) の担当表の検査と records のテストをスキップ" >&2
fi

# ---------------------------------------------------------------------------
# (h) 入口の文書の大きさ
#     .claude/CLAUDE.md は毎回読まれるので、行数ではなく推定 tok で上限を見る。行数の目標は守れて
#     いたのに、1 行の括弧に経緯が足されて 3 か月で 1.84 倍になった（計測 =
#     .claude/docs/reports/2026-08-06-context-fixed-cost-baseline.md §10）。係数は
#     .claude/scripts/context-cost-measure.mjs と同じ。Windows の作業ツリー（CRLF）と CI（LF）で
#     値が揃うよう、改行を LF にしてから数える。ブロックの HTML コメント（行頭から始まる
#     <!-- ... -->）は、Claude Code が読み込み時に取り除くので数えない。コードフェンスの中の
#     コメントは残るので数える。取り除き方は context-cost-measure.mjs の stripBlockHtmlComments と
#     揃える。上限は、2026-12-19 に「ファイルを読む前の判断に要る行」だけにしたあとの大きさ
#     （2,161 tok）に約 150 tok の余白を足した値（同じ報告書の §13）。
# ---------------------------------------------------------------------------
CLAUDE_MD_TOK_LIMIT=2300
if command -v node >/dev/null 2>&1; then
  CLAUDE_MD_TOK=$(node -e '
    const raw = require("fs").readFileSync(".claude/CLAUDE.md", "utf8").replace(/\r\n/g, "\n");
    const kept = [];
    let fence = false, comment = false;
    for (const line of raw.split("\n")) {
      if (comment) {
        const end = line.indexOf("-->");
        if (end === -1) continue;
        comment = false;
        const rest = line.slice(end + 3);
        if (rest.trim()) kept.push(rest);
        continue;
      }
      if (/^\s*```/.test(line)) fence = !fence;
      if (!fence && /^\s*<!--/.test(line)) {
        const end = line.indexOf("-->");
        if (end === -1) { comment = true; continue; }
        const rest = line.slice(end + 3);
        if (rest.trim()) kept.push(rest);
        continue;
      }
      kept.push(line);
    }
    const s = kept.join("\n");
    let ascii = 0, wide = 0;
    for (const ch of s) (ch.codePointAt(0) < 128 ? ascii++ : wide++);
    console.log(Math.round(ascii / 3.6 + wide * 0.9));
  ' 2>&1)
  if ! [[ "${CLAUDE_MD_TOK}" =~ ^[0-9]+$ ]]; then
    report "docs-lint(h) .claude/CLAUDE.md の大きさを測れませんでした: ${CLAUDE_MD_TOK}"
  elif [ "${CLAUDE_MD_TOK}" -gt "${CLAUDE_MD_TOK_LIMIT}" ]; then
    report "docs-lint(h) .claude/CLAUDE.md is ${CLAUDE_MD_TOK} tok (limit ${CLAUDE_MD_TOK_LIMIT}). 残す行は「ファイルを読む前の判断に要るか」で決め、要らなければ rules へ移してください（特定のパスでだけ要る行は .claude/rules/、手順はスキル、経緯は decisions/。基準 = .claude/docs/vision/claude-md-layering.md）"
  fi
else
  echo "docs-lint: warn — node が無いため (h) の入口の文書の大きさの検査をスキップ" >&2
fi

if [ "${FAIL}" -ne 0 ]; then
  echo "docs-lint: FAILED（上記の違反を修正してください。規約 = .claude/rules/docs-consistency.md）"
  exit 1
fi
echo "docs-lint: OK"
