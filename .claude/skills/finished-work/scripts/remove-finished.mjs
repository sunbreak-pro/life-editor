#!/usr/bin/env node
// remove-finished.mjs — 渡した git worktree だけを消す。
//
//   node remove-finished.mjs <path>... [--from <list の JSON>] [--dry-run] [--include-dirty] [--delete-branch] [--stop-sessions]
//                            [--allow-active <path>]... [--allow-unreachable <path>]... [--allow-recent <path>]...
//                            [--ignore-unknown-sessions] [--days 7] [--json]
//
//   <path>            消す worktree の一番上のフォルダ（繰り返し可）。--allow-* で名指ししたパスも対象に入る。
//   --from <file>     list-finished.mjs --out（または --json）の JSON。candidate が true のものを全部渡したことにする。
//   --dry-run         確かめるだけで、何も消さない・止めない。
//   --include-dirty   未コミット・未追跡があっても消す（既定は飛ばす）。
//   --delete-branch   区分が merged の worktree を消せたら、PR がマージ済みのローカルブランチを git branch -D で消す（既定は残す）。
//   --stop-sessions   そのフォルダを cwd に持つ claude.exe を止めてから消す（既定は止めずに飛ばす）。
//   --allow-active <path>       list と同じ判定で active / unknown になったそのパスも消す（PR が open のものを含む。既定は飛ばす）。
//   --allow-unreachable <path>  HEAD がどのローカルブランチにも origin のブランチにも入っていないそのパスも消す（既定は飛ばす）。
//   --allow-recent <path>       中のファイルが直近 2 時間以内に更新されたそのパスも消す（既定は使用中とみなして飛ばす）。
//   --ignore-unknown-sessions   作業フォルダを特定できない claude.exe があっても、プロセス一覧を取れなくても続ける（既定は何も消さずに止める）。
//   --days N          stale-detached の基準の日数（list と同じ。既定 7）。
//
// 約束: 各パスについて、本体の git worktree list --porcelain に載っていて、先頭（本体の作業コピー）ではなく、
//       中の .git がファイルであることを確かめてから消す。git worktree remove が権限のエラーで失敗したときだけ（OneDrive の
//       ReparsePoint + ReadOnly など）、PowerShell 7.2 以上の pwsh の Remove-Item -Recurse -Force で消してから git worktree prune する。
//       pwsh がないか 7.2 より古ければ強制削除はせず、手順を表示して飛ばす。
//       claude.exe を止めるのは --stop-sessions のときだけで、直前に PID・名前・起動日時が一覧を取ったときと同じかを照合する。

import { existsSync, readFileSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { toSlash, pathKey, parseArgs, parseStatus, parseWorktreePorcelain, planRemoval, shouldDeleteBranch, sessionsFor, isCandidate, unknownSessionsBlock, recentActivity, isPermissionError, isSafeBranchName, sameProcess, pwshVersionOk } from "./lib.mjs";
import { runSync, listSessions, probeWorktree, originDefault, latestMtime, currentProcess } from "./probe.mjs";

const args = parseArgs(process.argv.slice(2), { bools: ["dry-run", "include-dirty", "delete-branch", "stop-sessions", "ignore-unknown-sessions", "json", "help"], values: ["from", "days"], multi: ["allow-active", "allow-unreachable", "allow-recent"] });
const allowFlags = ["allow-active", "allow-unreachable", "allow-recent"];
if (args.help || args.unknown.length || (!args._.length && !args.from && allowFlags.every((k) => !args[k].length))) {
  if (args.unknown.length) console.error(`知らない引数です: ${args.unknown.join(" ")}`);
  else if (!args.help) console.error("消すパスか --from を渡してください。");
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 25).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(args.help ? 0 : 2);
}
const dryRun = Boolean(args["dry-run"]);
const days = args.days === undefined ? 7 : Number(args.days);
if (!Number.isFinite(days) || days < 0) {
  console.error("--days には 0 以上の数を渡してください。");
  process.exit(2);
}
const allowActive = new Set(args["allow-active"].map((p) => pathKey(resolve(p))));
const allowUnreachable = new Set(args["allow-unreachable"].map((p) => pathKey(resolve(p))));
const allowRecent = new Set(args["allow-recent"].map((p) => pathKey(resolve(p))));

// ---------------------------------------------------------------- 対象を集める

const targets = []; // { path, repoHint }
const knownMains = new Set();
if (args.from) {
  let data;
  try {
    data = JSON.parse(readFileSync(resolve(args.from), "utf8").replace(/^﻿/, ""));
  } catch (e) {
    console.error(`--from の JSON を読めません: ${e.message}`);
    process.exit(2);
  }
  for (const r of data.repos || []) if (r.main) knownMains.add(r.main);
  const list = Array.isArray(data) ? data : data.worktrees || [];
  for (const w of list) {
    if (typeof w === "string") targets.push({ path: w, repoHint: null });
    else if (w && w.path && (w.candidate === true || isCandidate(w.category))) targets.push({ path: w.path, repoHint: w.repo || null });
  }
}
for (const p of [...args._, ...allowFlags.flatMap((k) => args[k])]) targets.push({ path: p, repoHint: null });

const seen = new Set();
const uniqTargets = targets
  .map((t) => ({ ...t, path: toSlash(resolve(t.path)) }))
  .filter((t) => (seen.has(pathKey(t.path)) ? false : (seen.add(pathKey(t.path)), true)));

// ---------------------------------------------------------------- 道具

function mainOf(path, hint) {
  if (existsSync(path)) {
    const r = runSync("git", ["-C", path, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
    if (r.code === 0) {
      const common = toSlash(r.stdout.trim());
      if (common.endsWith("/.git")) return common.slice(0, -5);
      return null;
    }
  }
  return hint ? toSlash(hint) : null;
}

function worktreeEntries(main) {
  const r = runSync("git", ["-C", main, "worktree", "list", "--porcelain"]);
  return r.code === 0 ? parseWorktreePorcelain(r.stdout) : [];
}

function dotGitKind(path) {
  try {
    const s = statSync(join(path, ".git"));
    return s.isFile() ? "file" : s.isDirectory() ? "dir" : "missing";
  } catch {
    return "missing";
  }
}

function prFor(main, branch) {
  if (!isSafeBranchName(branch)) return { state: "error", error: "ブランチ名が - で始まるので gh に渡しません" };
  const r = runSync("gh", ["pr", "list", "--state", "merged", "--head", branch, "--limit", "5", "--json", "number,mergedAt,isCrossRepository"], { cwd: main });
  if (r.code !== 0) return { state: "error", error: (r.stderr || r.stdout).trim().split(/\r?\n/)[0] };
  try {
    const own = JSON.parse(r.stdout).filter((p) => !p.isCrossRepository);
    return own.length ? { state: "merged", number: own[0].number, mergedAt: own[0].mergedAt } : { state: "none" };
  } catch {
    return { state: "error", error: "gh の出力を読めません" };
  }
}

/**
 * セッションの claude.exe を止める。直前に Win32_Process を引き、PID・名前（claude.exe）・起動日時が一覧を取ったときと
 * 同じときだけ taskkill する（PID が別のプロセスに使い回されていたら止めない）。Windows 以外では止めない。
 */
function stopProcess(session) {
  if (process.platform !== "win32") return { code: 1, stdout: "", stderr: "Windows 以外ではプロセスを止めません" };
  const now = currentProcess(session.pid);
  if (!sameProcess(session, now)) return { code: 1, stdout: "", stderr: `PID ${session.pid} は一覧を取ったときの claude.exe と違うので止めません` };
  return runSync("taskkill", ["/PID", String(session.pid), "/FI", "IMAGENAME eq claude.exe", "/F"]);
}

/** pwsh の版。無ければ null。 */
function pwshVersion() {
  const r = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command", "$PSVersionTable.PSVersion.ToString()"], { encoding: "utf8", windowsHide: true, timeout: 60000 });
  if (r.error || r.status !== 0) return null;
  return (r.stdout || "").trim();
}

/**
 * 強制削除。Windows では PowerShell 7（pwsh）だけを使う（5.1 の Remove-Item -Recurse は中の junction の先まで消すことがある）。
 * パスはコマンドの文字列に埋め込まず、環境変数 FW_TARGET で渡す。pwsh がなければ { missing: true } を返して何もしない。
 */
function forceDelete(path) {
  if (process.platform === "win32") {
    const v = pwshVersion();
    if (!v) return { code: 127, stdout: "", stderr: "pwsh が見つからない", missing: true };
    if (!pwshVersionOk(v)) return { code: 127, stdout: "", stderr: `pwsh の版が ${v} で 7.2 より古い`, missing: true };
    const r = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-Command", "Remove-Item -LiteralPath $env:FW_TARGET -Recurse -Force -ErrorAction Stop"], {
      env: { ...process.env, FW_TARGET: path },
      encoding: "utf8",
      windowsHide: true,
      timeout: 300000,
    });
    if (r.error && r.error.code === "ENOENT") return { code: 127, stdout: "", stderr: "pwsh が見つかりません", missing: true };
    return { code: r.status ?? 1, stdout: r.stdout || "", stderr: r.stderr || (r.error ? String(r.error.message) : "") };
  }
  return runSync("rm", ["-rf", "--", path]);
}

const firstLine = (r) => (r.stderr || r.stdout).trim().split(/\r?\n/)[0] || `終了コード ${r.code}`;

// ---------------------------------------------------------------- 本体

const sessionInfo = listSessions();
// 作業フォルダを特定できない claude.exe があるか、一覧を取れなかったときは、何も消さずに止める（dry-run は続けて見せる）
const blocked = unknownSessionsBlock(sessionInfo, Boolean(args["ignore-unknown-sessions"]));
const blockHint = "Orca で該当のセッションを閉じるか、こうだいさんに確認してから --ignore-unknown-sessions を付けてください。";
if (blocked && !dryRun) {
  if (args.json) console.log(JSON.stringify({ dryRun, blocked, hint: blockHint, unknownSessions: sessionInfo.unknown, results: [] }, null, 2));
  else console.log(`止めました: ${blocked}。\n${blockHint}`);
  process.exit(3);
}
const defRefs = new Map();
const now = Date.now();
const results = [];
for (const t of uniqTargets) {
  const res = { path: t.path, category: null, outcome: "skipped", reason: null, branch: null, branchDeleted: false, branchNote: null, stopped: [] };
  results.push(res);
  const main = mainOf(t.path, t.repoHint);
  if (!main) {
    res.reason = existsSync(t.path) ? "git のリポジトリを特定できません" : "フォルダがなく、どのリポジトリの worktree かもわかりません";
    continue;
  }
  knownMains.add(main);
  const entries = worktreeEntries(main);
  const exists = existsSync(t.path);
  const statusRun = exists ? runSync("git", ["--no-optional-locks", "-C", t.path, "status", "--porcelain"]) : null;
  const status = statusRun && statusRun.code === 0 ? parseStatus(statusRun.stdout) : null;
  const sessions = sessionsFor(t.path, sessionInfo.sessions);
  // list と同じ判定を、引数で直接渡したパスにもかける
  const entry = entries.find((e) => pathKey(e.path) === pathKey(t.path));
  let row = null;
  if (entry && !entry.isMain && !entry.prunable) {
    if (!defRefs.has(main)) defRefs.set(main, await originDefault(main));
    row = await probeWorktree(entry, main, { mainKeys: new Set([...knownMains].map((m) => pathKey(m))), defRef: defRefs.get(main), now, days, sessions: sessionInfo.sessions });
  }
  res.category = row ? row.category : null;
  const recent = exists ? recentActivity(latestMtime(t.path), { now }) : null;
  const plan = planRemoval({
    target: t.path,
    entries,
    mainPaths: [...knownMains],
    status,
    sessions,
    dotGit: exists ? dotGitKind(t.path) : "missing",
    includeDirty: Boolean(args["include-dirty"]),
    stopSessions: Boolean(args["stop-sessions"]),
    row,
    allowActive: allowActive.has(pathKey(t.path)),
    allowUnreachable: allowUnreachable.has(pathKey(t.path)),
    recent,
    allowRecent: allowRecent.has(pathKey(t.path)),
  });
  res.branch = plan.entry?.branch ?? null;
  if (!plan.ok) {
    res.reason = plan.reason;
    continue;
  }

  // ブランチを消すかは、worktree を消す前の一覧で決めておく（dry-run でも見せる）
  let branchPlan = null;
  if (args["delete-branch"] && res.branch) {
    const pr = prFor(main, res.branch);
    branchPlan = pr.state === "error" ? { ok: false, reason: `PR を調べられません: ${pr.error}` } : shouldDeleteBranch({ branch: res.branch, pr, entries, removedPath: t.path, category: res.category });
  }

  if (dryRun) {
    res.outcome = "would-remove";
    res.reason = plan.action === "prune" ? "フォルダがないので git worktree prune だけをします" : `git worktree remove${plan.force ? " --force（settings.local.json か、--include-dirty で認めた変更を捨てます）" : ""} で消します`;
    if (sessions.length) res.stopped = sessions.map((s) => s.pid);
    if (branchPlan) res.branchNote = branchPlan.ok ? `ブランチ ${res.branch} も消します` : `ブランチは残します: ${branchPlan.reason}`;
    continue;
  }

  for (const s of sessions) {
    const r = stopProcess(s);
    if (r.code === 0) res.stopped.push(s.pid);
    else res.stopNotes = [...(res.stopNotes || []), firstLine(r)];
  }

  if (plan.action === "prune") {
    const r = runSync("git", ["-C", main, "worktree", "prune"]);
    res.outcome = r.code === 0 ? "pruned" : "failed";
    res.reason = r.code === 0 ? "git worktree prune で記録を消しました" : `git worktree prune に失敗しました: ${firstLine(r)}`;
  } else {
    const r = runSync("git", ["-C", main, "worktree", "remove", ...(plan.force ? ["--force"] : []), t.path]);
    let note = "git worktree remove で消しました";
    let skipped = null;
    if (r.code !== 0) {
      if (!isPermissionError(`${r.stderr}\n${r.stdout}`)) {
        // 権限以外の理由で git が断ったときは、強制削除へ進まない
        skipped = `git worktree remove が断りました: ${firstLine(r)}。強制削除はしません`;
      } else if (existsSync(t.path)) {
        const f = forceDelete(t.path);
        if (f.missing) {
          skipped = `git worktree remove が権限のエラーで失敗しました（${firstLine(r)}）。${f.stderr}ため、強制削除はしません。手で消すときは、PowerShell 7.2 以上の pwsh で Remove-Item -LiteralPath <このパス> -Recurse -Force を実行してから git -C ${main} worktree prune を実行してください`;
        } else {
          note = f.code === 0 ? `git worktree remove が権限のエラーで失敗したため（${firstLine(r)}）、pwsh の Remove-Item で消しました` : `git worktree remove も Remove-Item も失敗しました: ${firstLine(r)} / ${firstLine(f)}`;
          runSync("git", ["-C", main, "worktree", "prune"]);
        }
      } else runSync("git", ["-C", main, "worktree", "prune"]);
    }
    if (skipped) {
      res.outcome = "skipped";
      res.reason = skipped;
    } else {
      const still = existsSync(t.path) || worktreeEntries(main).some((e) => pathKey(e.path) === pathKey(t.path));
      res.outcome = still ? "failed" : "removed";
      res.reason = still ? `${note}。フォルダか記録が残っています（ほかのプログラムが使っている可能性があります。Orca のタブを閉じてからやり直してください）` : note;
    }
  }

  if (res.outcome === "removed" && branchPlan) {
    if (branchPlan.ok) {
      // shouldDeleteBranch が先頭の - を外しているが、git に渡す直前にもう一度確かめる
      if (!isSafeBranchName(res.branch)) throw new Error("unsafe branch name");
      const r = runSync("git", ["-C", main, "branch", "-D", res.branch]);
      res.branchDeleted = r.code === 0;
      res.branchNote = r.code === 0 ? `ブランチ ${res.branch} を消しました` : `ブランチを消せませんでした: ${firstLine(r)}`;
    } else res.branchNote = `ブランチは残します: ${branchPlan.reason}`;
  }
}

if (args.json) {
  console.log(JSON.stringify({ dryRun, blocked, unknownSessions: sessionInfo.unknown, results }, null, 2));
} else {
  if (blocked) console.log(`注意: 本番ではここで止まります。${blocked}。${blockHint}\n`);
  const label = { removed: "消しました", pruned: "記録を消しました", "would-remove": "消します（dry-run）", skipped: "飛ばしました", failed: "失敗しました" };
  for (const r of results) {
    console.log(`- ${label[r.outcome]}: ${r.path}${r.branch ? `（${r.branch}）` : ""}`);
    if (r.reason) console.log(`  ${r.reason}`);
    if (r.stopped.length) console.log(`  ${dryRun ? "止める" : "止めた"} claude.exe: PID ${r.stopped.join(", ")}`);
    if (r.branchNote) console.log(`  ${r.branchNote}`);
    for (const n of r.stopNotes || []) console.log(`  ${n}`);
  }
  const n = (o) => results.filter((r) => r.outcome === o).length;
  console.log("");
  console.log(dryRun ? `dry-run: 消す ${n("would-remove")} 個 / 飛ばす ${n("skipped")} 個` : `消した ${n("removed") + n("pruned")} 個 / 飛ばした ${n("skipped")} 個 / 失敗 ${n("failed")} 個`);
}
process.exit(results.some((r) => r.outcome === "failed") ? 1 : 0);
