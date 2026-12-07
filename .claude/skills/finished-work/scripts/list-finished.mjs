#!/usr/bin/env node
// list-finished.mjs — 片付けてよい git worktree と、そこに張り付いた Claude Code のセッションを一覧にする。
//
//   node list-finished.mjs [--root <dir>]... [<dir>...] [--days 7] [--json] [--out <file>] [--all]
//
//   --root / 位置引数  探す根（繰り返し可）。既定は ~/orca・~/dev・~/workspaces。
//                      根から深さ 3 までの git リポジトリを探し、その本体の git worktree list を全部見る。
//   --days N           detached HEAD で変更がなく、最終コミットが N 日より古いものを stale-detached にする（既定 7）。
//   --json             JSON を標準出力に出す。--out <file> は JSON をファイルにも書く（remove-finished.mjs --from に渡す）。
//   --all              表に active も出す。
//
// 約束: 読み取り専用。git と gh は読むだけで、--out に指定したファイル以外には何も書かない。
//       本体の作業コピー（git worktree list の先頭）は一覧に入れない。

import { writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { toSlash, pathKey, formatTable, countByCategory, parseArgs } from "./lib.mjs";
import { defaultRoots, discoverMainRepos, listWorktrees, originDefault, listSessions, pool, probeWorktree } from "./probe.mjs";

const args = parseArgs(process.argv.slice(2), { bools: ["json", "all", "help"], values: ["days", "out"], multi: ["root"] });
if (args.help || args.unknown.length) {
  if (args.unknown.length) console.error(`知らない引数です: ${args.unknown.join(" ")}`);
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 15).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(args.help ? 0 : 2);
}
const days = args.days === undefined ? 7 : Number(args.days);
if (!Number.isFinite(days) || days < 0) {
  console.error("--days には 0 以上の数を渡してください。");
  process.exit(2);
}
const roots = [...args.root, ...args._].map((r) => toSlash(resolve(r)));
const useRoots = roots.length ? roots : defaultRoots();

const now = Date.now();
const mains = await discoverMainRepos(useRoots);
const mainKeys = new Set(mains.map((m) => pathKey(m)));
const sessionInfo = listSessions();

const repos = [];
const rows = [];
for (const main of mains) {
  const entries = await listWorktrees(main);
  const linked = entries.filter((e) => !e.isMain);
  repos.push({ main, worktrees: linked.length });
  if (linked.length === 0) continue;
  const defRef = await originDefault(main);
  const probed = await pool(linked, 6, (e) => probeWorktree(e, main, { mainKeys, defRef, now, days, sessions: sessionInfo.sessions }));
  rows.push(...probed);
}

const counts = countByCategory(rows);
const result = {
  generatedAt: new Date(now).toISOString(),
  days,
  roots: useRoots,
  repos,
  counts,
  worktrees: rows,
  sessions: { available: sessionInfo.available, error: sessionInfo.error ?? null, unknownCwd: sessionInfo.unknown },
};

if (args.out) writeFileSync(resolve(args.out), JSON.stringify(result, null, 2) + "\n", "utf8");
if (args.json) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

const order = { merged: 0, "stale-detached": 1, unknown: 2, active: 3 };
const shown = rows.filter((r) => args.all || r.category !== "active").sort((a, b) => order[a.category] - order[b.category] || a.path.localeCompare(b.path));
console.log(`worktree ${rows.length} 個（本体 ${repos.length} 個から）: merged ${counts.merged} / stale-detached ${counts["stale-detached"]} / unknown ${counts.unknown} / active ${counts.active}`);
console.log(`候補は merged と stale-detached です。unknown は確かめてから手で渡してください。stale-detached の基準は ${days} 日です。`);
console.log("");
console.log(shown.length ? formatTable(shown) : "表に出すものはありません。");
if (!sessionInfo.available) {
  console.log("");
  console.log(`Claude Code のセッションは調べられませんでした${sessionInfo.error ? `（${sessionInfo.error}）` : ""}。`);
} else if (sessionInfo.unknown.length) {
  console.log("");
  console.log("どのフォルダで動いているかを特定できない claude.exe:");
  for (const u of sessionInfo.unknown) console.log(`- PID ${u.pid}${u.sessionId ? `（${u.sessionId}）` : ""}: ${u.why}`);
}
if (args.out) {
  console.log("");
  console.log(`JSON を ${toSlash(resolve(args.out))} に書きました。remove-finished.mjs --from に渡せます。`);
}
