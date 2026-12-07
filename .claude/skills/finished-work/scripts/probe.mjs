// probe.mjs — finished-work の読み取り（git・gh・プロセス一覧・セッションの jsonl）。
// 書き込みはしない。判定は lib.mjs に任せる。

import { execFile, spawnSync } from "node:child_process";
import { existsSync, readdirSync, openSync, readSync, fstatSync, closeSync, statSync } from "node:fs";
import { join, resolve, dirname, basename } from "node:path";
import { homedir } from "node:os";
import { toSlash, pathKey, parseWorktreePorcelain, parseStatus, pickPr, isCliClaude, parseResumeId, sessionInfoFromChunks, classify, isCandidate, sessionsFor, isSafeBranchName, isValidPid } from "./lib.mjs";

/** 既定の探す根。Orca の作業場所・dev 以下の本体と *-wt・無人ループの作業場所。 */
export function defaultRoots(home = homedir()) {
  return [join(home, "orca"), join(home, "dev"), join(home, "workspaces")].map(toSlash);
}

/** コマンドを動かして { code, stdout, stderr } を返す（失敗しても投げない）。 */
export function run(cmd, args, { cwd, timeout = 60000 } = {}) {
  return new Promise((res) => {
    execFile(cmd, args, { cwd, timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" }, (err, stdout, stderr) => {
      const code = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      res({ code, stdout: stdout || "", stderr: stderr || (err && typeof err.code !== "number" ? String(err.message) : "") });
    });
  });
}

export function runSync(cmd, args, { cwd, timeout = 120000 } = {}) {
  const r = spawnSync(cmd, args, { cwd, timeout, windowsHide: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status ?? 1, stdout: r.stdout || "", stderr: r.stderr || (r.error ? String(r.error.message) : "") };
}

/** 並べて動かす数を limit に抑えて items に fn をかける。 */
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** 根から深さ maxDepth までで、.git を持つフォルダを集める（.git を持つフォルダの中へは降りない）。 */
export function findGitDirs(roots, maxDepth = 3) {
  const found = [];
  const walk = (dir, depth) => {
    if (existsSync(join(dir, ".git"))) {
      found.push(toSlash(dir));
      return;
    }
    if (depth >= maxDepth) return;
    let ents = [];
    try {
      ents = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of ents) {
      if (!e.isDirectory() || e.name.startsWith(".") || e.name === "node_modules") continue;
      walk(join(dir, e.name), depth + 1);
    }
  };
  for (const r of roots) if (existsSync(r)) walk(resolve(r), 0);
  return found;
}

/** フォルダが属するリポジトリの本体の作業コピー（git-common-dir の親）。bare やサブモジュールは null。 */
export async function mainOf(dir) {
  const r = await run("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (r.code !== 0) return null;
  const common = toSlash(r.stdout.trim());
  if (basename(common) !== ".git") return null;
  return toSlash(dirname(common));
}

/** 根から本体の作業コピーを集める（重複を除く）。 */
export async function discoverMainRepos(roots) {
  const dirs = findGitDirs(roots);
  const mains = await pool(dirs, 8, mainOf);
  const seen = new Map();
  for (const m of mains) if (m && !seen.has(pathKey(m))) seen.set(pathKey(m), m);
  return [...seen.values()];
}

export async function listWorktrees(main) {
  const r = await run("git", ["-C", main, "worktree", "list", "--porcelain"]);
  return r.code === 0 ? parseWorktreePorcelain(r.stdout) : [];
}

export async function readStatus(path) {
  const r = await run("git", ["--no-optional-locks", "-C", path, "status", "--porcelain"]);
  return r.code === 0 ? parseStatus(r.stdout) : null;
}

/** origin の既定ブランチ（origin/main など）。無ければ null。 */
export async function originDefault(main) {
  const r = await run("git", ["-C", main, "rev-parse", "--abbrev-ref", "origin/HEAD"]);
  if (r.code === 0 && r.stdout.trim() && r.stdout.trim() !== "origin/HEAD") return r.stdout.trim();
  for (const b of ["origin/main", "origin/master"]) {
    const v = await run("git", ["-C", main, "rev-parse", "--verify", "--quiet", b]);
    if (v.code === 0) return b;
  }
  return null;
}

/** gh で、そのブランチの PR を調べる。失敗したら { state: "error", error }。 */
export async function prFor(main, branch) {
  if (!isSafeBranchName(branch)) return { state: "error", error: "ブランチ名が - で始まるので gh に渡しません" };
  const r = await run("gh", ["pr", "list", "--state", "all", "--head", branch, "--limit", "30", "--json", "number,state,mergedAt,headRefOid,isCrossRepository,url"], { cwd: main });
  if (r.code !== 0) return { state: "error", error: (r.stderr || r.stdout).trim().split(/\r?\n/)[0] || `gh の終了コード ${r.code}` };
  try {
    return pickPr(JSON.parse(r.stdout));
  } catch {
    return { state: "error", error: "gh の出力を読めません" };
  }
}

/**
 * マージ済み PR のあとに、PR にも origin の既定ブランチにもないコミットがないか。
 * true: 無い / false: ある / null: 確かめられない
 */
export async function headInPr(main, head, pr, defaultRef) {
  if (!head || !pr || pr.state !== "merged") return null;
  if (pr.headRefOid && head === pr.headRefOid) return true;
  const refs = [];
  let prHeadLocal = false;
  if (pr.headRefOid) {
    const c = await run("git", ["-C", main, "cat-file", "-e", `${pr.headRefOid}^{commit}`]);
    if (c.code === 0) {
      refs.push(pr.headRefOid);
      prHeadLocal = true;
    }
  }
  if (defaultRef) refs.push(defaultRef);
  if (refs.length === 0) return null;
  const r = await run("git", ["-C", main, "rev-list", "--count", head, "--not", ...refs]);
  if (r.code !== 0) return null;
  const n = Number(r.stdout.trim());
  if (n === 0) return true;
  return prHeadLocal ? false : null;
}

/** そのコミットがどれかのローカルブランチか origin などのリモートブランチに入っているか（git branch -a --contains と同じ範囲）。 */
export async function headOnRef(main, head) {
  if (!head) return null;
  const r = await run("git", ["-C", main, "for-each-ref", "--count=1", "--contains", head, "--format=%(refname)", "refs/heads", "refs/remotes"]);
  if (r.code !== 0) return null;
  return r.stdout.trim().length > 0;
}

/**
 * worktree 1 つを調べて、list の 1 行（区分つき）を作る。list-finished と remove-finished が同じ判定を使う。
 * opts: { mainKeys: 本体の pathKey の Set, defRef: originDefault の結果, now, days, sessions: listSessions().sessions }
 */
export async function probeWorktree(e, main, { mainKeys = new Set(), defRef = null, now = Date.now(), days = 7, sessions = [] } = {}) {
  const isMainClone = mainKeys.has(pathKey(e.path));
  const status = e.prunable ? null : await readStatus(e.path);
  const lastAt = e.prunable ? null : await lastCommitAt(e.path);
  let pr = null;
  if (!e.detached && e.branch && !e.prunable) {
    pr = await prFor(main, e.branch);
    if (pr.state === "merged") pr.headInPr = await headInPr(main, e.head, pr, defRef);
  }
  const onRef = e.prunable ? null : await headOnRef(main, e.head);
  const w = {
    ...e,
    isMainClone,
    dirty: status ? status.dirty : null,
    untracked: status ? status.untracked : null,
    ignored: status ? status.ignored : 0,
    lastCommitAt: lastAt,
    pr,
  };
  // status を読めないときは、変更がないと見なさない
  const { category, reason } = status || e.prunable ? classify(w, { now, days }) : { category: "unknown", reason: "git status を読めません" };
  return {
    path: e.path,
    repo: main,
    branch: e.branch,
    head: e.head,
    category,
    candidate: isCandidate(category),
    reason,
    pr,
    lastCommitAt: lastAt,
    dirty: w.dirty,
    untracked: w.untracked,
    ignored: w.ignored,
    headOnRef: onRef,
    locked: e.locked,
    sessions: sessionsFor(e.path, sessions),
  };
}

export async function lastCommitAt(path) {
  const r = await run("git", ["-C", path, "log", "-1", "--format=%cI"]);
  return r.code === 0 && r.stdout.trim() ? r.stdout.trim() : null;
}

/**
 * worktree の中のファイルと、その worktree の git 管理フォルダ（HEAD・logs/HEAD）の最終更新を調べる。
 * node_modules と .git は降りない。cap 個を超えたら truncated: true で打ち切る。
 * 返す値: { mtimeMs, file, truncated }（読めなければ null）
 */
export function latestMtime(path, { cap = 200000 } = {}) {
  let best = { mtimeMs: null, file: null, truncated: false };
  const consider = (file) => {
    try {
      const t = statSync(file).mtimeMs;
      if (best.mtimeMs == null || t > best.mtimeMs) best = { ...best, mtimeMs: t, file: toSlash(file) };
    } catch {
      /* 消えたファイルは数えない */
    }
  };
  const g = runSync("git", ["-C", path, "rev-parse", "--absolute-git-dir"]);
  if (g.code !== 0) return null;
  const gitDir = g.stdout.trim();
  // index は git status が書き直すことがあるので見ない
  for (const f of ["HEAD", join("logs", "HEAD")]) consider(join(gitDir, f));
  let seen = 0;
  const stack = [path];
  while (stack.length) {
    const dir = stack.pop();
    let ents;
    try {
      ents = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of ents) {
      if (++seen > cap) return { ...best, truncated: true };
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && e.name !== ".git") stack.push(full);
      } else if (e.isFile()) consider(full);
    }
  }
  return best;
}

// ---------------------------------------------------------------- Claude のセッション

function readChunk(fd, start, length) {
  const buf = Buffer.alloc(length);
  const n = readSync(fd, buf, 0, length, start);
  return buf.subarray(0, n).toString("utf8");
}

/** jsonl の先頭 64KB と末尾 512KB だけを読んで cwd と最終発言の日時を取る。 */
export function readSessionFile(file) {
  const fd = openSync(file, "r");
  try {
    const size = fstatSync(fd).size;
    const headLen = Math.min(size, 64 * 1024);
    const tailLen = Math.min(size, 512 * 1024);
    const head = readChunk(fd, 0, headLen);
    const tail = size > headLen ? readChunk(fd, size - tailLen, tailLen) : "";
    return sessionInfoFromChunks(head, tail);
  } finally {
    closeSync(fd);
  }
}

/** フォルダの中で更新日時が一番新しい jsonl。 */
function newestJsonl(dir) {
  let best = null;
  let bestT = -1;
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isFile() || !e.name.endsWith(".jsonl")) continue;
      const f = join(dir, e.name);
      const t = statSync(f).mtimeMs;
      if (t > bestT) {
        bestT = t;
        best = f;
      }
    }
  } catch {
    return null;
  }
  return best;
}

/** テストの下で動いているか（NODE_ENV=test か、node:test が子プロセスに渡す NODE_TEST_CONTEXT があるとき）。 */
function underTest() {
  return process.env.NODE_ENV === "test" || Boolean(process.env.NODE_TEST_CONTEXT);
}

/** PowerShell で Win32_Process を引き、[{ pid, name, commandLine, createdAt }] を返す。失敗したら null。 */
function queryProcesses(filter) {
  const ps =
    `Get-CimInstance Win32_Process -Filter "${filter}" | Select-Object ProcessId,Name,CommandLine,@{n='CreationDate';e={$_.CreationDate.ToUniversalTime().ToString('o')}} | ConvertTo-Json -Compress`;
  const r = runSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(ps, "utf16le").toString("base64")], { timeout: 60000 });
  if (r.code !== 0) return { error: r.stderr.trim().split(/\r?\n/)[0] || `終了コード ${r.code}` };
  const text = r.stdout.trim();
  if (!text) return { procs: [] };
  let arr;
  try {
    arr = JSON.parse(text);
  } catch {
    return { error: "プロセス一覧を読めません" };
  }
  if (!Array.isArray(arr)) arr = [arr];
  return { procs: arr.map((p) => ({ pid: p.ProcessId, name: p.Name || "", commandLine: p.CommandLine || "", createdAt: p.CreationDate || null })).filter((p) => isValidPid(p.pid)) };
}

/** claude.exe の一覧（Windows だけ）。{ available, procs: [{ pid, commandLine, createdAt }] } */
export function listClaudeProcesses() {
  // テスト用: テストの下で動くときだけ、FINISHED_WORK_PROCESSES_JSON（[{ "pid", "commandLine" }] か "unavailable"）を使う
  const fake = process.env.FINISHED_WORK_PROCESSES_JSON;
  if (fake !== undefined && underTest()) {
    if (fake === "unavailable") return { available: false, procs: [], error: "テスト用に一覧を取れない扱いにしています" };
    return { available: true, procs: JSON.parse(fake).filter((p) => isValidPid(p.pid) && isCliClaude(p.commandLine)) };
  }
  if (process.platform !== "win32") return { available: false, procs: [], error: "Windows 以外ではプロセス一覧を取りません" };
  const q = queryProcesses("Name='claude.exe'");
  if (q.error) return { available: false, procs: [], error: q.error };
  return { available: true, procs: q.procs.filter((p) => isCliClaude(p.commandLine)) };
}

/** その PID の今のプロセス（{ pid, name, createdAt }）。無ければ null。止める直前の照合に使う。 */
export function currentProcess(pid) {
  if (!isValidPid(pid) || process.platform !== "win32") return null;
  const q = queryProcesses(`ProcessId=${pid}`);
  if (q.error || q.procs.length !== 1) return null;
  return q.procs[0];
}

/**
 * 稼働中の Claude Code のセッション。
 * sessions: [{ pid, sessionId, cwd, lastAt }]（--resume があり jsonl が見つかったもの）
 * unknown: [{ pid, sessionId, why }]（cwd を特定できないもの）
 */
export function listSessions({ projectsDir = join(homedir(), ".claude", "projects") } = {}) {
  const { available, procs, error } = listClaudeProcesses();
  const sessions = [];
  const unknown = [];
  let projectDirs = [];
  try {
    projectDirs = readdirSync(projectsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(projectsDir, e.name));
  } catch {
    projectDirs = [];
  }
  for (const p of procs) {
    const id = parseResumeId(p.commandLine);
    if (!id) {
      unknown.push({ pid: p.pid, sessionId: null, why: "--resume がないので、どのフォルダで動いているかを特定できません" });
      continue;
    }
    const file = projectDirs.map((d) => join(d, `${id}.jsonl`)).find((f) => existsSync(f));
    if (!file) {
      unknown.push({ pid: p.pid, sessionId: id, why: "セッションの記録（jsonl）が見つかりません" });
      continue;
    }
    let info = { cwd: null, lastAt: null };
    try {
      info = readSessionFile(file);
    } catch {
      /* 読めなければ cwd 不明として扱う */
    }
    if (!info.cwd) {
      unknown.push({ pid: p.pid, sessionId: id, why: "セッションの記録に cwd がありません" });
      continue;
    }
    // /clear のあとは同じプロセスのまま新しい jsonl に書き続ける（--resume の id は最初の記録のまま）。
    // 同じフォルダの記録のうち一番新しいものの最終発言を取る。
    const latest = newestJsonl(dirname(file));
    let lastAt = info.lastAt;
    if (latest && latest !== file) {
      try {
        const l = readSessionFile(latest);
        if (l.lastAt && (!lastAt || l.lastAt > lastAt)) lastAt = l.lastAt;
      } catch {
        /* 読めなければ --resume の記録の日時を使う */
      }
    }
    sessions.push({ pid: p.pid, createdAt: p.createdAt ?? null, sessionId: id, cwd: info.cwd, cwds: info.cwds, lastAt });
  }
  return { available, error, sessions, unknown };
}
