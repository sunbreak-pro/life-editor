---
name: harness-reflect
description: ハーネス（agents / skills / rules / hooks）の使用実績と摩擦シグナルをトランスクリプトから実測し、dotfiles への改善提案を diff 形式で出す観測ループ。変更の適用はせず提案まで（人間ゲート必須）。Triggers include "harness-reflect", "棚卸し", "使用実績", "エージェント整理", "ハーネス見直し", "reflection", "振り返り".
---

# Harness Reflect — ハーネスの観測ループ

測って所見を出すところまでが仕事。変更の適用はユーザー承認後に git ブランチ上で別途行う（`settings.json` / `hooks/` は常に提案どまり）。対象は claude-dotfiles 配下のみ。

## Step 1 — 観測

トランスクリプトは `~/.claude/projects/<slug>/*.jsonl`。月ごとに分けて集計する（「先月まで使っていた」と「ずっとゼロ」を区別するため）。

```bash
# エージェント起動実績（月次）
cd ~/.claude/projects && grep -h '"subagent_type"' */*.jsonl 2>/dev/null |
  sed -E 's/.*"subagent_type" *: *"([^"]+)".*"timestamp" *: *"([0-9]{4}-[0-9]{2}).*/\1 \2/' |
  grep -E '^[a-zA-Z-]+ [0-9]{4}-[0-9]{2}$' | sort | uniq -c | sort -rn

# スキル起動実績（月次）
cd ~/.claude/projects && grep -h '"name":"Skill"' */*.jsonl 2>/dev/null |
  sed -E 's/.*"skill" *: *"([a-z0-9-]+)".*"timestamp" *: *"([0-9]{4}-[0-9]{2}).*/\1 \2/' |
  grep -E '^[a-z0-9-]+ [0-9]{4}-[0-9]{2}$' | sort | uniq -c | sort -rn

# 起動ゼロのスキル（実績に出てこないものを引く）
comm -23 <(ls <dotfiles>/claude/skills | sort) <(上のコマンド | awk '{print $2}' | sort -u)

# 障害・摩擦の痕跡
grep -hE 'ECONNRESET|terminated|"status":529|Overloaded' ~/.claude/projects/*/*.jsonl 2>/dev/null | wc -l
grep -hE 'hook.*(error|failed|non-zero)' ~/.claude/projects/*/*.jsonl 2>/dev/null | wc -l

# 仕事の当たり外れ: role-qa の判定（月次）。差し戻し = NEEDS REVISION と FAIL
cd ~/.claude/projects && grep -hoE 'QA 判定: (PASS|NEEDS REVISION|FAIL)([^ ]| [^/]).*"timestamp" *: *"[0-9]{4}-[0-9]{2}' */*.jsonl 2>/dev/null |
  sed -E 's/^QA 判定: (PASS|NEEDS REVISION|FAIL).*"timestamp" *: *"([0-9]{4}-[0-9]{2})$/\2 \1/' | sort | uniq -c

# 外した判定の記録（月次）: role-qa の見逃しと誤判定が、月ごとに何件書き足されたか。2 つ目は合計の件数
cd <dotfiles> && grep -hE '^### [0-9]{4}-[0-9]{2}-[0-9]{2} (見逃し|誤判定) ' claude/skills/code-review/references/calibration.md |
  sed -E 's/^### ([0-9]{4}-[0-9]{2})-[0-9]{2} (見逃し|誤判定) .*/\1 \2/' | sort | uniq -c
grep -cE '^### [0-9]{4}-[0-9]{2}-[0-9]{2} (見逃し|誤判定) ' claude/skills/code-review/references/calibration.md

# コードを書く役が外した記録（月次）: 範囲の外・検証・差し戻しが、月ごとに何件書き足されたか。2 つ目は合計の件数
cd <dotfiles> && grep -hE '^### [0-9]{4}-[0-9]{2}-[0-9]{2} (範囲の外|検証|差し戻し) ' claude/skills/session-verifier/references/engineer-misses.md |
  sed -E 's/^### ([0-9]{4}-[0-9]{2})-[0-9]{2} (範囲の外|検証|差し戻し) .*/\1 \2/' | sort | uniq -c
grep -cE '^### [0-9]{4}-[0-9]{2}-[0-9]{2} (範囲の外|検証|差し戻し) ' claude/skills/session-verifier/references/engineer-misses.md

# 誤った前提で動いた回数の目安: 無いファイル・無い文字列を前提にして失敗したツール結果（月次）
cd ~/.claude/projects && grep -hE '"is_error":true' */*.jsonl 2>/dev/null |
  grep -oE '(File does not exist|No such file or directory|String to replace not found).*"timestamp" *: *"[0-9]{4}-[0-9]{2}' |
  sed -E 's/^(File does not exist|No such file or directory|String to replace not found).*"timestamp" *: *"([0-9]{4}-[0-9]{2})$/\2 \1/' | sort | uniq -c

# 常駐コスト（CLAUDE.md + paths 無し rules + output style + skill/agent description）。行数でなくバイト数で測る
cd <dotfiles>
wc -c claude/CLAUDE.md claude/output-styles/*.md
for f in claude/rules/*.md; do grep -q 'paths:' "$f" || wc -c "$f"; done
for f in claude/skills/*/SKILL.md claude/agents/*.md; do
  d=$(awk '/^description:/{flag=1} flag{print} /^---$/{if(NR>1 && flag) exit}' "$f" | sed '$d')
  echo "$(echo -n "$d" | wc -c)  $f"
done | sort -rn
```

role-qa.md か外した判定の記録を直す PR では、直す前と後で判定役の試験セット（`review-trial/README.md`）を回し、PR の本文に点数を書く。role-engineer.md を直す PR では、同じようにコードを書く役の試験（`engineer-trial/README.md`）を回す。

同じ報告は、サブエージェントの記録と親の記録の両方に残ることがある。判定と失敗の数は、件数そのものより月ごとの変化で読む。痩身の前後で同じコマンドを回して差分を出す。退避したスキルは `claude/skills-archive/`（manifest 対象外）へ移す。

## Step 2 — 判定基準

| シグナル                                              | 提案                                                             |
| ----------------------------------------------------- | ---------------------------------------------------------------- |
| エージェント / スキルが 2 か月連続起動ゼロ            | 退避候補（他の rule / skill が元になる文書として参照しているものは残す）   |
| description が 150 tokens 超                          | 痩身候補（詳細を本文へ）                                         |
| 常駐 rule に手順（How）が書かれている                 | skill への移設候補（rules = 判断基準 / skills = 手順書）         |
| 同じ確認・同じ失敗が複数セッションで反復              | hook 化 or rule 改訂                                             |
| role-qa の差し戻しの割合が前の月より増えた            | 差し戻しの理由を読み、多い理由を rule・スキル・テスト・判定役の記録（`code-review/references/calibration.md`）で塞ぐ |
| 外した判定の記録に、「次から見る点」が同じ観点の例が 2 件以上ある | その観点を `agents/role-qa.md` に格上げし、元の例を記録から消す |
| 外した判定の記録が 30 件を超えた                      | 古い例の整理（繰り返す例を role-qa.md に格上げしてから消す）     |
| コードを書く役が外した記録に、「次から見る点」が同じ観点の例が 2 件以上ある | 点検の報告書で、その観点を `agents/role-engineer.md` に格上げする案を出す。格上げしたら元の例を記録から消す |
| コードを書く役が外した記録が 30 件を超えた | 古い例の整理（繰り返す例を role-engineer.md に格上げしてから消す） |
| 無いファイル・無い文字列での失敗が前の月より増えた    | 名前や置き場所が探しにくい箇所を特定し、文書の参照か命名を直す   |
| 組み込み機能（Explore / Plan / code-review 等）と重複 | 統合・削除候補                                                   |
| xhigh / max を使ったセッションで高い品質差が出ている  | `docs/effort-ledger.md` への記録候補                             |

## Step 3 — 出力

```markdown
## Harness Reflect レポート（YYYY-MM-DD）

### 観測サマリ

| 対象 | 実績（直近 2 か月・月次） | 常駐コスト | 所見 |

### 提案（適用はユーザー承認後）

1. <対象ファイル> — <削除 / 痩身 / 移設 / 改訂> — 根拠: <シグナル>（可能なら diff の要点）

### 前回からの変化
```

提案か観測の対象が 3 つ以上並ぶときは、上の骨組みを `html-report` で HTML にして発行し、会話には要約と URL だけを返す（CLAUDE.md の決まり）。2 つ以下なら会話に返すだけでよい。実施した棚卸しは、claude-dotfiles の計画書の置き場にある該当計画に記録する（置き場は `code-plan-editor` の Path Resolution が元）。
