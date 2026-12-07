#!/usr/bin/env node
// merge-round — メインのチャットが open の PR をまとめて merge する 1 回ぶんの下ごしらえ。
//
// GitHub には何も書き込まない（merge・コメント・ラベルは打たない）。merge そのものは Claude Code が
// mergeCommand の形（設定の repo と mergeMethod で作る）で 1 本ずつ打ち、merge を止める hook（merge-gate.mjs）が
// このスクリプトの書いた一覧と照らして通す。手順と判断の決まりは、このスキルの SKILL.md が元になる文書。
// プロジェクトごとの値（repo・mergeMethod・ciCommand・ファイルの形）は、.claude/issue-workflow.md の「## 設定値」から読む。
//
//   node merge-round.mjs plan [--only 12,15]   事前確認と merge の順番
//   node merge-round.mjs start                 plan の「merge」を今回の一覧として登録する
//   node merge-round.mjs check <n>             merge 直前の再確認（終了コードで返す）
//   node merge-round.mjs fixes                 衝突と確認の赤の PR を、担当の作業場所ごとの /goal にする
//   node merge-round.mjs finish                回を閉じ、merge した commit を記録する
//   node merge-round.mjs status                設定の読み取りの結果と、進行中の回と、確認の記録の有無を表示する（読むだけ）
//   node merge-round.mjs review <n> --blocking <数> [--head <oid>]
//                                              別の役の確認の結果を、merge-gate.mjs が読む記録に書く
//   node merge-round.mjs autofix-start <n>     文書・lockfile など機械的に直せる衝突を一時 worktree に出す
//   node merge-round.mjs autofix-push <n>      解いた結果を確かめて PR のブランチへ push する
//   node merge-round.mjs autofix-abort <n>     一時 worktree を片付ける
//
// 確認の緑は、ciCommand があれば、順番に重ねた一時 worktree（merge-verify）でそのコマンドを回して決める
// （GitHub Actions が止まっている間の代わり）。ciCommand が無ければ、GitHub の PR の確認結果（statusCheckRollup）を見る。
// 状態は git の共通ディレクトリ（.git/merge-round/）に置く。commit されず、worktree からも同じ場所を指す。
// active.json・reviews/<n>.json は merge-gate.mjs も読むので、項目の名前を変えない。
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ProfileError,
  matchesGlobs,
  readProfile,
  requireKeys,
  resolveProfilePath,
} from "../../issue-workflow/scripts/profile.mjs";

const SCRIPT = resolve(fileURLToPath(import.meta.url)).replace(/\\/g, "/");
const REVERT_BRANCH = /^revert\//;
const LOCKFILE = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|packages\.lock\.json)$/;
const TEST = /(^|\/)(__tests__|tests?)\//;
const HOLD_LABEL = "merge:hold";
const AUTOFIX_PREFIX = "autofix-";
const VERIFY_PREFIX = "merge-verify";
const PLAN_TTL_MS = 30 * 60 * 1000;
// Branch names are pasted into prompts and shell commands, so anything outside this shape is held instead
export const BRANCH_SHAPE = /^[A-Za-z0-9._/-]+$/;
const BILLING = /billing issue|recent account payments|spending limit/i;
// 設定が足りない・読めないときの終了コード。work-finishers が「設定を直すまで回せない」と見分けるため
export const EXIT_PROFILE = 12;
export const REQUIRED_KEYS = ["repo", "mergeMethod"];
const CASE_INSENSITIVE = process.platform === "win32" || process.platform === "darwin";

// ---------- 小道具 ----------
function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  }).trim();
}
function tryRun(cmd, args) {
  try {
    return { code: 0, out: run(cmd, args) };
  } catch (e) {
    return { code: e.status ?? 1, out: String(e.stdout ?? "").trim() };
  }
}
// 試験では MERGE_ROUND_FAKE_GH に node スクリプトを指定し、gh の代わりに走らせる
// Read only under node --test, so an agent cannot point gh at a script of its own through the environment
const FAKE_GH = process.env.NODE_TEST_CONTEXT ? process.env.MERGE_ROUND_FAKE_GH : undefined;
const ghCmd = (args) => (FAKE_GH ? [process.execPath, [FAKE_GH, ...args]] : ["gh", args]);
const ghJson = (...args) => JSON.parse(run(...ghCmd(args)) || "null");
const tryGh = (...args) => tryRun(...ghCmd(args));
const git = (...args) => run("git", args);
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const die = (msg, code = 2) => {
  console.error(`[merge-round] ${msg}`);
  process.exit(code);
};
const toSlash = (p) => p.replace(/\\/g, "/");
const norm = (p) => {
  const s = toSlash(resolve(p)).replace(/\/$/, "");
  return CASE_INSENSITIVE ? s.toLowerCase() : s;
};
const isBlank = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

let STATE = null;
function state() {
  if (STATE) return STATE;
  const common = resolve(git("rev-parse", "--path-format=absolute", "--git-common-dir"));
  const dir = join(common, "merge-round");
  STATE = {
    common,
    dir,
    plan: join(dir, "plan.json"),
    active: join(dir, "active.json"),
    prompted: join(dir, "prompted.json"),
    rounds: join(dir, "rounds"),
    verify: join(dir, "verify"),
    autofix: join(dir, "autofix"),
    autofixFailed: join(dir, "autofix-failed.json"),
    reviews: join(dir, "reviews"),
  };
  return STATE;
}
const readJson = (p, fallback = null) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : fallback);
const writeJson = (p, v) => {
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(v, null, 2) + "\n");
};

// ---------- 設定 ----------
let C = null;
// 推測で別のリポジトリや別の方式に merge しないよう、足りない項目は名前を出して止まる
function config(extra = []) {
  if (C) return C;
  const main = worktrees().main.path;
  const profile = readProfile(main);
  if (profile.errors.length) die(`${profile.path} の設定が読めない: ${profile.errors.join(" / ")}`, EXIT_PROFILE);
  try {
    requireKeys(profile, [...REQUIRED_KEYS, ...extra]);
  } catch (e) {
    if (e instanceof ProfileError) die(`${e.message}（足りない項目: ${e.missing.join(", ")}）`, EXIT_PROFILE);
    throw e;
  }
  const v = profile.values;
  C = {
    main,
    path: profile.path,
    repo: v.repo,
    repoName: v.repo.split("/").pop(),
    method: v.mergeMethod,
    ciCommand: isBlank(v.ciCommand) ? null : v.ciCommand,
    ciWorkflow: isBlank(v.ciWorkflow) ? null : v.ciWorkflow,
    record: new RegExp(v.recordBranchPattern),
    harness: v.harnessOnlyPaths,
    migration: v.migrationPaths,
    mechanical: v.mechanicalFiles,
    areas: v.areaWorkspaces,
    worktreeRoot: resolveProfilePath(profile, "worktreeRoot", main),
  };
  return C;
}

// ---------- 判定（試験が import する純粋な関数） ----------
// Issue なしで merge してよい変更か。形が 1 つも設定されていなければ、どの PR も当たらない
export const harnessOnly = (files, globs) =>
  Array.isArray(files) && files.length > 0 && Array.isArray(globs) && globs.length > 0 && files.every((f) => matchesGlobs(f, globs));

// メインのチャットが自分で直してよい衝突か
export const mechanical = (files, globs) => files.length > 0 && files.every((f) => matchesGlobs(f, globs));

// PR が片付ける Issue: 題と本文の Closes・Fixes・Resolves・Refs と、記録のブランチでなければブランチ名の末尾の番号
export function issueRefs(pr, recordPattern = null) {
  const nums = new Set();
  const text = `${pr.title}\n${pr.body ?? ""}`;
  for (const m of text.matchAll(/\b(?:closes?|closed|fix(?:es|ed)?|resolves?|resolved|refs?)\s+((?:#\d+[\s,、]*(?:and\s+)?)+)/gi))
    for (const n of m[1].matchAll(/#(\d+)/g)) nums.add(Number(n[1]));
  if (!recordPattern?.test(pr.headRefName)) {
    const b = pr.headRefName.match(/-(\d{2,6})(?:-|$)/);
    if (b) nums.add(Number(b[1]));
  }
  return [...nums];
}

// 依存の番号。行の形（「依存する作業: #1」「依存: #1」「Parent: #1」）と、見出しの節（「## 依存」「### 依存する作業」）の
// 両方を読む。節は次の見出しまでを読み、「関連」より後ろは参照なので待つ相手に数えない。「なし」で始まる行は飛ばす
export function dependsOn(body) {
  const out = new Set();
  const lines = String(body ?? "").split(/\r?\n/);
  const add = (text) => {
    if (/^\s*(?:[-*]\s*)?なし/.test(text)) return;
    for (const n of text.split(/関連/)[0].matchAll(/#(\d+)/g)) out.add(Number(n[1]));
  };
  for (let i = 0; i < lines.length; i++) {
    const inline = lines[i].match(/^\s*(?:[-*]\s*)?(?:依存する作業|依存|Parent)\s*[:：]\s*(.*)$/);
    if (inline) {
      add(inline[1]);
      continue;
    }
    if (!/^#{2,4}\s*(?:依存する作業|依存)\s*$/.test(lines[i])) continue;
    for (let j = i + 1; j < lines.length && !/^#{1,4}\s/.test(lines[j]); j++) add(lines[j]);
  }
  return [...out];
}

// 依存の行には Issue 番号だけでなく PR 番号も書かれる。n が merge 済み PR そのものなら、それを merge した commit で決める。
// Issue 番号なら、それを Refs などに書いた merge 済み PR で決める。open の PR の番号は、未着地のまま残る
export function landedIn(merged, n, isAncestor, recordPattern = null) {
  const onMain = (pr) => Boolean(pr.mergeCommit?.oid) && isAncestor(pr.mergeCommit.oid);
  const self = merged.find((pr) => pr.number === n);
  if (self) return (self.baseRefName ?? "main") === "main" && onMain(self);
  return merged.some((pr) => issueRefs(pr, recordPattern).includes(n) && onMain(pr));
}

// GitHub の PR の確認結果。チェックが 1 つも無ければ none
export function ciState(rollup) {
  const failing = [];
  const pending = [];
  for (const c of rollup ?? []) {
    const name = c.name ?? c.context ?? "?";
    if (c.__typename === "StatusContext") {
      if (c.state === "PENDING" || c.state === "EXPECTED") pending.push(name);
      else if (c.state !== "SUCCESS") failing.push(name);
    } else if (c.status !== "COMPLETED") pending.push(name);
    else if (!["SUCCESS", "SKIPPED", "NEUTRAL"].includes(c.conclusion)) failing.push(name);
  }
  if (!rollup?.length) return { state: "none", failing, pending };
  return { state: failing.length ? "fail" : pending.length ? "pending" : "pass", failing, pending };
}
// main の確認のワークフローを設定していないリポジトリでは、チェックの付いていない PR を「通った」とみなす
export const ciOk = (c, ciWorkflow) => c.state === "pass" || (c.state === "none" && !ciWorkflow);

// 名前がちょうど同じ作業場所か、名前がその文字で始まる作業場所がちょうど 1 つならそれ
function pickWorkspace(workspaces, name) {
  const exact = workspaces.find((wt) => wt.slug === name);
  if (exact) return exact;
  const hits = workspaces.filter((wt) => wt.slug.startsWith(name));
  return hits.length === 1 ? hits[0] : null;
}

// PR を直す担当の作業場所。ブランチを開いている作業場所 → 記録のブランチの名前 → Issue のラベル（areaWorkspaces の並び順）
export function workspaceFor(pr, workspaces, issues, { recordPattern = null, areas = {} } = {}) {
  const onBranch = workspaces.find((wt) => wt.branch === pr.headRefName);
  if (onBranch) return onBranch;
  const rec = recordPattern ? pr.headRefName.match(recordPattern) : null;
  if (rec) return rec.groups?.workspace ? pickWorkspace(workspaces, rec.groups.workspace) : null;
  for (const [pattern, target] of Object.entries(areas ?? {})) {
    const prefix = pattern.endsWith("*") ? pattern.slice(0, -1) : null;
    for (const iss of issues) {
      for (const label of (iss?.labels ?? []).map((l) => l.name)) {
        let rest;
        if (prefix !== null) {
          if (!label.startsWith(prefix)) continue;
          rest = label.slice(prefix.length);
        } else if (label === pattern) rest = "";
        else continue;
        const tag = iss?.title?.match(/^\[([^\]]+)\]/)?.[1];
        if (target.includes("{{titleTag}}") && (!tag || tag === "all")) continue;
        const name = target.replace(/\*/g, rest).replace(/\{\{titleTag\}\}/g, tag ?? "");
        const hit = name && pickWorkspace(workspaces, name);
        if (hit) return hit;
      }
    }
  }
  return null;
}

// ---------- 読み取り ----------
const PR_FIELDS =
  "number,title,headRefName,headRefOid,baseRefName,isDraft,isCrossRepository,body,labels,mergeable,mergeStateStatus,files,statusCheckRollup,createdAt";

const openPrs = () => ghJson("pr", "list", "-R", C.repo, "--state", "open", "--limit", "100", "--json", PR_FIELDS);

const issueCache = new Map();
function issue(n) {
  if (!issueCache.has(n)) {
    const r = tryGh("issue", "view", String(n), "-R", C.repo, "--json", "number,state,title,labels,body");
    issueCache.set(n, r.code === 0 && r.out ? JSON.parse(r.out) : null);
  }
  return issueCache.get(n);
}

let mergedCache = null;
function landed(n) {
  mergedCache ??= ghJson(
    "pr", "list", "-R", C.repo, "--state", "merged", "--limit", "300", "--json", "number,headRefName,baseRefName,body,title,mergeCommit",
  );
  return landedIn(mergedCache, n, (oid) => tryRun("git", ["merge-base", "--is-ancestor", oid, "origin/main"]).code === 0, C.record);
}

// 担当の作業場所に数えるのは、main の checkout の外にある worktree だけ。main の checkout の中の一時 worktree
// （サブエージェントと Workflow のもの）と、このスクリプトが作る autofix-<n>・merge-verify は数えない
function worktrees() {
  const out = [];
  let cur = null;
  for (const line of git("worktree", "list", "--porcelain").split(/\r?\n/)) {
    if (line.startsWith("worktree ")) out.push((cur = { path: line.slice(9) }));
    else if (line.startsWith("HEAD ")) cur.head = line.slice(5);
    else if (line.startsWith("branch ")) cur.branch = line.slice(7).replace(/^refs\/heads\//, "");
  }
  const [main, ...rest] = out;
  const mainPrefix = `${norm(main.path)}/`;
  const workspaces = rest.filter((wt) => {
    const name = basename(wt.path);
    return !norm(wt.path).startsWith(mainPrefix) && !name.startsWith(AUTOFIX_PREFIX) && !name.startsWith(VERIFY_PREFIX);
  });
  for (const wt of workspaces) {
    wt.slug = basename(wt.path);
    wt.dirty = tryRun("git", ["-C", wt.path, "status", "--porcelain", "--untracked-files=no"]).out !== "";
  }
  return { main, workspaces, all: out };
}

// ブランチがどこかの worktree で開かれているか（開いているなら、書き手はその担当）。
// 先頭の commit を detached で開いている場合も、開いているとみなす
const checkedOut = (all, branch, head) => all.some((wt) => wt.branch === branch || (head && wt.head === head));

function prNumber(arg) {
  const n = Number(arg);
  if (!Number.isInteger(n) || n <= 0) die(`PR 番号が正しくない: ${arg}`);
  return n;
}

function conflictFiles(headOid) {
  const r = tryRun("git", ["merge-tree", "--write-tree", "--name-only", "--no-messages", "origin/main", headOid]);
  if (r.code === 0) return [];
  if (r.code === 1) return r.out.split(/\r?\n/).slice(1).filter(Boolean);
  return ["(merge-tree が失敗したので手で確かめる)"];
}

// gh の files は件数に上限があるので、変わったファイルは git で決める。取れなければ null
function changedFiles(headOid) {
  const r = tryRun("git", ["diff", "--name-only", `origin/main...${headOid}`]);
  return r.code === 0 ? r.out.split(/\r?\n/).filter(Boolean) : null;
}
const touchesMigration = (files) => C.migration.length > 0 && (!files || files.some((f) => matchesGlobs(f, C.migration)));

// merge の回は、メインのチャット（リポジトリ直下の checkout・main ブランチ）だけで動かす
function requireMain() {
  const gitDir = norm(git("rev-parse", "--path-format=absolute", "--git-dir"));
  if (gitDir !== norm(state().common)) die("worktree の中では回を動かさない。メインのチャット（リポジトリ直下の checkout）で打つ。");
  const branch = git("branch", "--show-current");
  if (branch !== "main") die(`メインのチャットの checkout が main にいない（いま ${branch || "detached"}）。`);
}

function mainCi() {
  if (!C.ciWorkflow) return null;
  const runs = ghJson(
    "run", "list", "-R", C.repo, "--branch", "main", "--workflow", C.ciWorkflow, "--limit", "1", "--json", "status,conclusion,headSha,url",
  );
  return runs?.[0] ?? null;
}

// Actions が支払いの理由で止まっているか。文言が出ているか、どのステップも始まっていないとき
function billingLocked(ci) {
  const id = ci?.url?.match(/\/runs\/(\d+)/)?.[1];
  if (!id || ci.conclusion === "success") return false;
  const r = tryGh("run", "view", id, "-R", C.repo, "--json", "jobs");
  if (r.code !== 0) return false;
  if (BILLING.test(r.out)) return true;
  const jobs = JSON.parse(r.out || "{}").jobs ?? [];
  const started = jobs.some((j) => (j.steps ?? []).some((s) => s.conclusion && s.conclusion !== "skipped"));
  return jobs.length > 0 && !started;
}

// ---------- 手元の確認（ciCommand があるとき） ----------
// 一時の worktree はリポジトリの外の worktreeRoot に置く
function scratchPath(name) {
  if (!C.worktreeRoot)
    die(`${C.path} の「## 設定値」に worktreeRoot が無いので、一時 worktree を作れない（足りない項目: worktreeRoot）`, EXIT_PROFILE);
  return toSlash(join(C.worktreeRoot, name));
}

// 1 回ぶんの確認。出力は .git/merge-round/verify/<label>.log に残す
function runLocalCi(cwd, label) {
  const r = spawnSync(C.ciCommand, {
    cwd,
    shell: true,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  mkdirSync(state().verify, { recursive: true });
  const log = join(state().verify, `${label}.log`);
  writeFileSync(log, out);
  if (r.error) return { green: false, failing: [`確認のコマンドを起動できない（${r.error.message}）`], log };
  if (r.status === 0) return { green: true, failing: [], log };
  // 最後の行が「FAILED: [job] step, …」の形なら、落ちたステップを取る
  const m = out.match(/FAILED: (.+)$/m);
  return { green: false, failing: m ? m[1].split(", ") : [`終了コード ${r.status}（ログを見る）`], log };
}

// base の上に PR を順に merge する。衝突した PR は外して返す（同じ tree を再現できるよう、順番どおりに重ねる）
function stackOn(path, base, prs) {
  const g = (...args) => tryRun("git", ["-C", path, ...args]);
  g("merge", "--abort");
  g("reset", "--hard");
  // ignored（node_modules など）は消さない。依存の入れ直しは確認のコマンド自身に任せる
  g("clean", "-fd");
  if (g("checkout", "--detach", "-f", base).code !== 0) die(`検査用 worktree を ${base.slice(0, 8)} に合わせられない（${path}）`);
  const kept = [];
  const conflicted = [];
  for (const pr of prs) {
    if (g("merge", "--no-ff", "--no-edit", "-m", `merge-round verify #${pr.number}`, pr.headOid).code === 0) kept.push(pr);
    else {
      g("merge", "--abort");
      conflicted.push(pr);
    }
  }
  return { kept, conflicted, tree: g("rev-parse", "HEAD^{tree}").out };
}

function stackAndRun(path, base, prs, label) {
  const { kept, conflicted, tree } = stackOn(path, base, prs);
  if (!kept.length) return { green: false, failing: ["重ねられる PR が無い"], log: null, tree: null, keptPrs: [], conflicted };
  const r = runLocalCi(path, label);
  return { green: r.green, failing: r.failing, log: r.log, tree, keptPrs: kept, conflicted };
}

// 順番どおりに全部重ねて確かめる。赤なら 1 本ずつ確かめ、通ったものだけを重ね直して確かめる
function verifyRound(prs, base, stamp) {
  const path = scratchPath(VERIFY_PREFIX);
  if (!existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    git("worktree", "add", "--detach", path, base);
  }
  const first = stackAndRun(path, base, prs, `${stamp}-all`);
  if (first.green) return { ...first, kept: first.keptPrs.map((p) => p.number), reds: {}, allRed: false };

  const reds = {};
  const singles = [];
  for (const pr of prs) {
    const one = stackAndRun(path, base, [pr], `${stamp}-${pr.number}`);
    if (one.green) singles.push(pr);
    else reds[pr.number] = one.failing;
  }
  if (!singles.length) return { green: false, tree: null, kept: [], conflicted: first.conflicted, reds, allRed: true, log: first.log };
  const rest = stackAndRun(path, base, singles, `${stamp}-rest`);
  return { ...rest, kept: rest.keptPrs.map((p) => p.number), conflicted: [...first.conflicted, ...rest.conflicted], reds, allRed: false };
}

// ---------- plan ----------
function plan(onlyArg) {
  config();
  git("fetch", "origin", "--prune", "--quiet");
  const only = onlyArg ? new Set(onlyArg.split(",").map(Number)) : null;
  const base = git("rev-parse", "origin/main");
  const ci = mainCi();
  const locked = Boolean(ci && ci.status === "completed" && billingLocked(ci));
  // cancelled は concurrency で古い実行が止められただけなので赤に数えない。支払いのロックも赤に数えない
  const mainRed = Boolean(ci && ci.status === "completed" && !locked && ["failure", "timed_out", "startup_failure"].includes(ci.conclusion));
  const { workspaces } = worktrees();
  const prs = openPrs().filter((pr) => !only || only.has(pr.number));
  const ciSource = C.ciCommand ? "local" : "github";

  const items = prs.map((pr) => {
    const labels = pr.labels.map((l) => l.name);
    const changed = changedFiles(pr.headRefOid);
    const kind = C.record.test(pr.headRefName)
      ? "record"
      : REVERT_BRANCH.test(pr.headRefName)
        ? "revert"
        : harnessOnly(changed, C.harness)
          ? "harness"
          : "impl";
    const refs = issueRefs(pr, C.record);
    const issues = refs.map(issue);
    const ws = workspaceFor(pr, workspaces, issues, { recordPattern: C.record, areas: C.areas });
    const files = pr.files.map((f) => f.path);
    const ghCi = ciSource === "github" ? ciState(pr.statusCheckRollup) : null;
    // GitHub の mergeable は merge 直後しばらく UNKNOWN なので、衝突は手元の merge-tree で決める
    const conflicts = conflictFiles(pr.headRefOid);
    const item = {
      number: pr.number, title: pr.title, branch: pr.headRefName, headOid: pr.headRefOid, kind, refs, files,
      createdAt: pr.createdAt, conflicts,
      workspace: ws ? { slug: ws.slug, path: ws.path, branch: ws.branch, dirty: ws.dirty, head: ws.head } : null,
      deps: [], ci: ghCi, verdict: "merge", reason: "事前確認を通った",
    };
    const hold = (reason) => Object.assign(item, { verdict: "hold", reason });
    const fix = (reason) => Object.assign(item, { verdict: "fix", reason });

    if (pr.baseRefName !== "main") return hold(`宛先が main でない（${pr.baseRefName}）`);
    // ciCommand runs the PR's code on this machine, so a PR from a fork is never stacked and run here
    if (pr.isCrossRepository !== false) return hold("外のリポジトリ（fork）から来た PR か、出どころを確かめられない。手元で PR のコードを動かさないので、人が確かめる");
    if (!BRANCH_SHAPE.test(pr.headRefName)) return hold("ブランチ名に英数字と . _ / - 以外の文字がある。指示文とコマンドに貼れないので、人が確かめる");
    if (pr.isDraft) return hold("下書きの PR");
    if (labels.includes(HOLD_LABEL)) return hold(`${HOLD_LABEL} ラベルで止めてある`);
    if (C.migration.length && !changed) return hold("変わったファイルを git で取れず、データベースの構造の変更を含むか確かめられない");
    if (touchesMigration(changed)) return hold("データベースの構造の変更を含む。反映との順番をこうだいさんが決める");
    if (kind === "impl" && refs.length === 0)
      return hold("Closes・Fixes・Refs の #番号 もブランチ名の番号も無く、依頼した Issue を確かめられない");
    if (kind === "harness" && refs.length === 0) item.reason = "事前確認を通った（Issue なしで merge してよいファイルだけを変える）";
    const unreadable = refs.filter((_, i) => !issues[i]);
    if (unreadable.length) return hold(`Issue ${unreadable.map((n) => `#${n}`).join(" ")} を読めず、依存と凍結を確かめられない`);
    const frozen = issues.find((i) => i?.labels?.some((l) => l.name === "status:frozen"));
    if (frozen) return hold(`Issue #${frozen.number} が status:frozen`);
    if (conflicts.length) return fix(`main と衝突（${conflicts.join(", ")}）`);
    if (ghCi?.state === "fail") return fix(`確認が赤（${ghCi.failing.join(", ")}）`);
    if (ghCi?.state === "pending") return hold(`確認が実行中（${ghCi.pending.join(", ")}）`);
    if (ghCi && !ciOk(ghCi, C.ciWorkflow)) return hold("確認が走っていない");
    if (ws && ws.branch === pr.headRefName && ws.dirty) return hold(`作業場所 ${ws.slug} に未コミットの変更があり、作業中`);
    if (ws && ws.branch === pr.headRefName && ws.head !== pr.headRefOid)
      return hold(`作業場所 ${ws.slug} の手元と PR の先頭が違う（push 前の commit がある）`);
    if (kind === "impl" || kind === "harness") {
      for (const iss of issues) for (const d of dependsOn(iss?.body)) item.deps.push(d);
    }
    // Issue を持たない変更は、依存を PR 本文の「依存する作業」の行に書く
    if (kind === "harness") for (const d of dependsOn(pr.body)) if (!item.deps.includes(d)) item.deps.push(d);
    return item;
  });

  // 依存: 今回 merge する PR が片付ける Issue なら順番で満たす。そうでなければ着地済みか確かめる
  const covers = new Map();
  for (const it of items) if (it.verdict === "merge") for (const r of it.refs) covers.set(r, it.number);
  for (const it of items) {
    if (it.verdict !== "merge") continue;
    const missing = it.deps.filter((d) => !covers.has(d) && !landed(d));
    if (missing.length) Object.assign(it, { verdict: "hold", reason: `依存先 ${missing.map((d) => `#${d}`).join(" ")} が main に未着地` });
  }
  // 依存先を止めたら、その先も止める（1 回で収まるまで回す）
  for (let changed = true; changed; ) {
    changed = false;
    const ok = new Set(items.filter((i) => i.verdict === "merge").flatMap((i) => i.refs));
    for (const it of items) {
      if (it.verdict !== "merge") continue;
      const blocked = it.deps.filter((d) => covers.has(d) && !ok.has(d));
      if (blocked.length) {
        Object.assign(it, { verdict: "hold", reason: `依存先 ${blocked.map((d) => `#${d}`).join(" ")} の PR が今回 merge できない` });
        changed = true;
      }
    }
  }

  // main が赤いときは、戻すための revert の PR だけを merge する
  if (mainRed)
    for (const it of items)
      if (it.verdict === "merge" && it.kind !== "revert")
        Object.assign(it, { verdict: "hold", reason: "main の確認が赤いので、revert 以外は見送り" });

  // 順番: 依存の前後 → Issue なしの変更を最初（後の merge が直した hook とスクリプトで進むように）、実装・revert、記録を最後
  // → 他の PR と同じファイルを触る数が少ない順 → 古い順
  const ready = items.filter((i) => i.verdict === "merge");
  const overlap = (it) => ready.filter((o) => o !== it && o.files.some((f) => it.files.includes(f))).length;
  const rank = { harness: 0, impl: 1, revert: 1, record: 2 };
  const key = (it) => [rank[it.kind] ?? 1, overlap(it), Date.parse(it.createdAt)];
  const cmp = (a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  };
  let order = [];
  const left = new Set(ready);
  while (left.size) {
    const free = [...left].filter((it) =>
      it.deps.every((d) => !covers.has(d) || order.some((o) => o.refs.includes(d)) || covers.get(d) === it.number),
    );
    const pick = (free.length ? free : [...left]).sort(cmp)[0];
    order.push(pick);
    left.delete(pick);
  }

  // 手元の確認: 順番どおりに重ねて回す。main が赤のときは revert 以外を確かめても使わないので省く
  let local = null;
  if (ciSource === "local" && order.length && !mainRed) {
    const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
    local = verifyRound(order, base, stamp);
    for (const pr of local.conflicted) Object.assign(pr, { verdict: "fix", reason: "他の PR と積み重ねると衝突" });
    for (const [n, failing] of Object.entries(local.reds)) {
      const it = items.find((x) => x.number === Number(n));
      Object.assign(it, { verdict: "fix", reason: `手元の確認が赤（${failing.join(", ") || "不明"}）`, ci: { state: "fail", failing, pending: [] } });
    }
    order = order.filter((it) => local.kept.includes(it.number));
    // 落ちた PR に依存していた PR は、確かめた組み合わせから外れるので使えない
    const keptRefs = new Set(order.flatMap((i) => i.refs));
    const broken = order.some((it) => it.deps.some((d) => covers.has(d) && !keptRefs.has(d)));
    if (!local.green || broken) {
      const why = !local.green ? "組み合わせの手元の確認が赤（1 本ずつは通る）" : "依存先が手元の確認の組み合わせから外れた";
      for (const it of order) Object.assign(it, { verdict: "hold", reason: why });
      order = [];
    }
  }

  const result = {
    createdAt: new Date().toISOString(),
    base,
    repo: C.repo,
    mergeMethod: C.method,
    ciSource,
    mainCi: ci,
    mainLocked: locked,
    mainRed,
    items,
    order: order.map((o) => o.number),
    localCi:
      local && order.length
        ? { green: true, base, tree: local.tree, heads: Object.fromEntries(order.map((o) => [o.number, o.headOid])), numbers: order.map((o) => o.number), log: local.log }
        : local
          ? { green: false, base, tree: null, heads: {}, numbers: [], log: local.log }
          : null,
  };
  writeJson(state().plan, result);
  printPlan(result);
  if (local?.allRed) die("すべての PR が 1 本ずつでも手元の確認で赤。main 自身が手元で赤い疑い（SKILL.md の「main が赤いとき」）。", 3);
  if (mainRed) die(`main の確認が赤い（${ci.url}）。revert の PR だけを merge できる。SKILL.md の「main が赤いとき」を先に済ませる。`, 3);
}

export function printPlan(p, log = console.log) {
  const mainText = p.mainCi
    ? `${p.mainCi.status}/${p.mainCi.conclusion || "-"}${p.mainLocked ? "（支払いのロックで Actions が止まっている）" : ""}`
    : "見ていない";
  const prText = p.ciSource === "local" ? `手元（${p.localCi ? (p.localCi.green ? "緑" : "赤") : "未実行"}）` : "GitHub の確認結果";
  log(`# merge-round plan  base=${p.base.slice(0, 8)}  main の確認=${mainText}  PR の確認=${prText}  方式=${p.mergeMethod}\n`);
  log("| 順番 | PR | 判定 | 理由 | 作業場所 | 題 |");
  log("| ---- | -- | ---- | ---- | -------- | -- |");
  const label = { merge: "merge", fix: "直してもらう", hold: "今回は見送り" };
  const rows = [
    ...p.order.map((n, i) => [i + 1, p.items.find((x) => x.number === n)]),
    ...p.items.filter((x) => x.verdict !== "merge").map((x) => ["—", x]),
  ];
  for (const [i, it] of rows)
    log(`| ${i} | #${it.number} | ${label[it.verdict]} | ${it.reason} | ${it.workspace?.slug ?? "不明"} | ${it.title.replace(/\|/g, "/")} |`);
  log(`\nmerge ${p.order.length} / 直してもらう ${p.items.filter((x) => x.verdict === "fix").length} / 見送り ${p.items.filter((x) => x.verdict === "hold").length}（open ${p.items.length}）`);
}

// --match-head-commit makes GitHub refuse the merge when the PR was pushed after check, the gap the hook cannot see
export const mergeCommand = (n, repo, method, head) => `gh pr merge ${n} -R ${repo} --${method} --match-head-commit ${head}`;

// ---------- start / check / finish ----------
function start() {
  requireMain();
  config();
  const p = readJson(state().plan);
  if (!p) die("plan.json が無い。先に plan を回す。");
  if (Date.now() - Date.parse(p.createdAt) > PLAN_TTL_MS) die("plan が 30 分より古い。plan を回し直す。");
  if (p.repo !== C.repo || p.mergeMethod !== C.method) die("plan の後に設定の repo か mergeMethod が変わった。plan を回し直す。");
  const prev = readJson(state().active);
  if (prev) die(`回 ${prev.id} が閉じていない。finish してから始める。`);
  if (!p.order.length) die("merge できる PR が 0 本。fixes で直してもらう分の指示文だけ出す。", 0);
  const local = p.ciSource === "local";
  if (local && !p.localCi?.green) die("手元の確認の組み合わせが緑になっていない。plan の表を見て直し、plan を回し直す。");
  if (local && p.localCi.numbers.join(",") !== p.order.join(",")) die("plan の確認と一覧が違う。plan を回し直す。");
  if (p.mainRed && p.items.some((i) => p.order.includes(i.number) && i.kind !== "revert"))
    die("main の確認が赤いので、revert 以外の PR では始めない。");
  git("fetch", "origin", "--prune", "--quiet");
  if (git("rev-parse", "origin/main") !== p.base) die("plan の後に main が進んだ。戻る地点がずれるので plan を回し直す。");
  const id = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const heads = local
    ? p.localCi.heads
    : Object.fromEntries(p.items.filter((i) => p.order.includes(i.number)).map((i) => [i.number, i.headOid]));
  writeJson(state().active, {
    id,
    startedAt: new Date().toISOString(),
    base: p.base,
    repo: C.repo,
    mergeMethod: C.method,
    ciSource: p.ciSource,
    prs: p.order,
    heads,
    verifiedTree: local ? p.localCi.tree : null,
    checked: {},
  });
  console.log(`回 ${id} を始めた。戻る地点（この回の前の main）= ${p.base}`);
  if (local) console.log(`確かめた組み合わせの tree = ${p.localCi.tree}`);
  console.log(`merge する順番: ${p.order.map((n) => `#${n}`).join(" → ")}`);
  console.log(`merge のコマンド: ${mergeCommand("<n>", C.repo, C.method, "<head>")}（<head> は check <n> が表示する 40 桁。check の直後に単独で打つ）`);
}

// merge 直前の確認。手元の確認なら、確かめたときの head と今の head が同じかを見る。GitHub の確認なら、その結果も見る
function check(nArg) {
  requireMain();
  config();
  const n = prNumber(nArg);
  const a = readJson(state().active);
  if (!a) die("進行中の回が無い。");
  if (!a.prs.includes(n)) die(`#${n} は今回の一覧に無い。`, 6);
  const github = a.ciSource === "github";
  const fields = `state,mergeable,mergeStateStatus,headRefOid,labels,isDraft,baseRefName${github ? ",statusCheckRollup" : ""}`;
  for (let i = 0; i < 20; i++) {
    const pr = ghJson("pr", "view", String(n), "-R", C.repo, "--json", fields);
    if (pr.state === "MERGED") return die(`#${n} は merge 済み。`, 10);
    if (pr.state !== "OPEN") return die(`#${n} は ${pr.state}。`, 7);
    if (pr.labels.some((l) => l.name === HOLD_LABEL)) return die(`#${n} に ${HOLD_LABEL} が付いた。飛ばす。`, 8);
    if (pr.isDraft || pr.baseRefName !== "main") return die(`#${n} が下書きになったか、宛先が main でなくなった。飛ばす。`, 9);
    if (pr.headRefOid !== a.heads[String(n)]) return die(`#${n} は確かめた後に push された。今回は飛ばす。`, 5);
    if (github) {
      const c = ciState(pr.statusCheckRollup);
      if (!ciOk(c, C.ciWorkflow)) return die(`#${n} の確認が通っていない（${c.state}）。飛ばす。`, 11);
    }
    if (pr.mergeable === "CONFLICTING") return die(`#${n} は前の merge で main と衝突した。fixes に回す。`, 3);
    if (pr.mergeable === "MERGEABLE") {
      // hook は、この印がある PR の、この head だけを通す
      writeJson(state().active, { ...a, checked: { ...(a.checked ?? {}), [n]: pr.headRefOid } });
      console.log(`#${n} は merge できる（${pr.mergeStateStatus}）。次に ${mergeCommand(n, C.repo, C.method, pr.headRefOid)}`);
      return;
    }
    sleep(3000);
  }
  die(`#${n} の mergeable が 60 秒たっても決まらない。今回は飛ばす。`, 4);
}

function finish() {
  requireMain();
  config();
  const a = readJson(state().active);
  if (!a) die("進行中の回が無い。");
  git("fetch", "origin", "--prune", "--quiet");
  const merged = [];
  for (const n of a.prs) {
    const pr = ghJson("pr", "view", String(n), "-R", C.repo, "--json", "number,title,state,mergeCommit,mergedAt");
    if (pr.state === "MERGED") merged.push({ number: n, title: pr.title, mergeCommit: pr.mergeCommit?.oid, mergedAt: pr.mergedAt });
  }
  merged.sort((x, y) => Date.parse(x.mergedAt) - Date.parse(y.mergedAt));
  const after = git("rev-parse", "origin/main");
  writeJson(join(state().rounds, `${a.id}.json`), { ...a, finishedAt: new Date().toISOString(), after, merged });
  rmSync(state().active);
  console.log(`回 ${a.id} を閉じた。main ${a.base.slice(0, 8)} → ${after.slice(0, 8)}、merge ${merged.length} 本。`);
  const m1 = (a.mergeMethod ?? C.method) === "merge" ? "。親を 2 つ持つ commit なので git revert に -m 1 を付ける" : "";
  console.log(`戻すときは新しい順に revert する（SKILL.md の「merge した後に戻す」${m1}）:`);
  for (const m of [...merged].reverse()) console.log(`  #${m.number} ${m.mergeCommit}  ${m.title}`);

  // 手元で確かめた回で、全部 merge できたときだけ、main の tree が確かめた tree と一致するかを見る
  if (a.verifiedTree && merged.length === a.prs.length) {
    const tree = git("rev-parse", "origin/main^{tree}");
    if (tree === a.verifiedTree) console.log(`main の tree は確かめた tree と一致（${tree.slice(0, 8)}）。`);
    else
      console.log(
        `注意: main の tree が確かめた tree と違う（確認 ${a.verifiedTree.slice(0, 8)} / main ${tree.slice(0, 8)}）。` +
          "merge の途中で main が動いたか、merge の結果が確認と違う。次の回の前に確かめる。",
      );
  } else if (a.verifiedTree) console.log("一部だけ merge したので、tree の一致は比べない。");

  const ci = mainCi();
  if (ci && billingLocked(ci)) console.log("main の確認: Actions が支払いのロックで止まっている（手元の確認で代えた。こうだいさんの作業）。");
  else console.log(`main の確認: ${ci ? `${ci.status}/${ci.conclusion || "-"} ${ci.headSha?.slice(0, 8)} ${ci.url}` : "見ていない（ciWorkflow が無い）"}`);
}

// 読むだけ。設定が足りなくても止まらず、足りない項目を表示する
function status() {
  const main = worktrees().main.path;
  const profile = readProfile(main);
  console.log(`設定: ${profile.path}${profile.found ? "" : "（無い）"}`);
  for (const e of profile.errors) console.log(`  読めない: ${e}`);
  for (const w of profile.warnings ?? []) console.log(`  注意: ${w}`);
  const missing = profile.found ? REQUIRED_KEYS.filter((k) => isBlank(profile.values[k])) : REQUIRED_KEYS;
  if (missing.length) console.log(`  足りない項目: ${missing.join(", ")}（plan・start・check・fixes・finish・autofix は止まる）`);
  else {
    const v = profile.values;
    console.log(`  repo=${v.repo}  mergeMethod=${v.mergeMethod}  PR の確認=${isBlank(v.ciCommand) ? "GitHub の確認結果" : `手元（${v.ciCommand}）`}`);
  }
  const a = readJson(state().active);
  console.log(a ? JSON.stringify(a, null, 2) : "進行中の回は無い。");
  const reviews = readReviews();
  if (a) {
    console.log("別の役の確認の記録:");
    for (const n of a.prs ?? []) console.log(`  #${n}: ${describeReview(reviews[n], a.heads?.[n])}`);
  } else if (Object.keys(reviews).length) {
    console.log("別の役の確認の記録:");
    for (const [n, r] of Object.entries(reviews)) console.log(`  #${n}: ${describeReview(r, null)}`);
  }
}

// ---------- review: 別の役の確認の記録 ----------
// merge-gate.mjs は reviews/<n>.json の head と blocking だけを読み、回の head と同じで blocking が 0 の PR だけを通す。
// 指摘が残っていても記録は書く。止めるのは hook の役目で、ここで書かないと「確認していない」と区別がつかないため
const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

// 記録 1 件の状態の文。head は回が記録した head（回が無ければ null）
export function describeReview(review, head) {
  if (!review) return "確認の記録なし";
  if (review.broken) return "確認の記録が読めない（review で書き直す）";
  const seen = String(review.head ?? "").slice(0, 8) || "不明";
  const blocking = review.blocking === 0 ? "指摘 0 件" : `直さないと通せない指摘 ${review.blocking} 件`;
  if (head && review.head !== head) return `確認の記録あり（${seen} を見た記録で、回の head ${head.slice(0, 8)} と違う。確認し直す）`;
  return `確認の記録あり（head ${seen}・${blocking}）`;
}

function readReviews() {
  const out = {};
  if (!existsSync(state().reviews)) return out;
  for (const f of readdirSync(state().reviews)) {
    const m = f.match(/^(\d+)\.json$/);
    if (!m) continue;
    try {
      out[m[1]] = JSON.parse(readFileSync(join(state().reviews, f), "utf8"));
    } catch {
      out[m[1]] = { broken: true };
    }
  }
  return out;
}

// 短い形は手元の git で 40 桁に直す。hook は 40 桁の head と比べるので、短いまま書くと一致しないため
function fullOid(arg) {
  const text = String(arg).toLowerCase();
  if (OID.test(text)) return text;
  const r = tryRun("git", ["rev-parse", "--verify", "--quiet", `${arg}^{commit}`]);
  if (r.code === 0 && OID.test(r.out)) return r.out;
  die(`--head ${arg} を commit として引けない。PR の head の 40 桁の oid を渡す。`);
}

function review(nArg, blockingArg, headArg) {
  const n = prNumber(nArg);
  if (blockingArg === undefined || !/^\d+$/.test(blockingArg))
    die("--blocking に、直さないと通せない指摘の数（0 以上の整数）を渡す。使い方: review <n> --blocking <数> [--head <oid>]");
  const blocking = Number(blockingArg);
  let head;
  if (headArg !== undefined) head = fullOid(headArg);
  else {
    // head を引くのに要るのは repo だけ。mergeMethod が無くても記録は書ける（merge は hook が止める）
    const profile = readProfile(worktrees().main.path);
    if (profile.errors.length) die(`${profile.path} の設定が読めない: ${profile.errors.join(" / ")}`, EXIT_PROFILE);
    let repo;
    try {
      repo = requireKeys(profile, ["repo"]).repo;
    } catch (e) {
      if (e instanceof ProfileError) die(`${e.message}（足りない項目: ${e.missing.join(", ")}）。--head <oid> を渡せば設定なしで書ける`, EXIT_PROFILE);
      throw e;
    }
    const r = tryGh("pr", "view", String(n), "-R", repo, "--json", "headRefOid");
    let oid = null;
    try {
      oid = JSON.parse(r.out || "null")?.headRefOid ?? null;
    } catch {}
    if (r.code !== 0 || !OID.test(oid ?? "")) die(`#${n} の head を gh で読めない。--head <oid> で渡す。`);
    head = oid;
  }
  const path = join(state().reviews, `${n}.json`);
  writeJson(path, { head, blocking, recordedAt: new Date().toISOString() });
  console.log(`#${n} の確認の記録を書いた（head ${head.slice(0, 8)}・直さないと通せない指摘 ${blocking} 件）: ${toSlash(path)}`);
  const a = readJson(state().active);
  const roundHead = a?.heads?.[String(n)];
  if (roundHead && roundHead !== head)
    console.log(`注意: 進行中の回が記録した #${n} の head（${roundHead.slice(0, 8)}）と違う。hook は回の head を見た記録だけを通すので、回の head で確認し直すか、plan からやり直す。`);
  if (blocking > 0)
    console.log(`指摘が 0 件になるまで、merge を止める hook が #${n} の merge を止める。直して push したら、新しい head でもう一度確認し、review で書き直す。`);
}

// ---------- fixes ----------
// plan が「直してもらう」と決めた PR を、担当の作業場所ごとの /goal にまとめる
export function modelFor(entries) {
  let tier = 0;
  for (const e of entries) {
    if (e.ci) tier = 2;
    for (const f of e.conflicts) {
      if (/\.md$/i.test(f) || LOCKFILE.test(f)) continue;
      tier = Math.max(tier, /\.json$/i.test(f) || TEST.test(f) ? 1 : 2);
    }
  }
  return [
    ["haiku", "衝突が文書と lockfile だけで、両方を残すか作り直せば済むため"],
    ["sonnet", "衝突が JSON とテストに収まり、両側の追加を残せば済むため"],
    ["opus", entries.some((e) => e.ci) ? "確認の赤は原因の調査から始まるため" : "衝突がコードにあり、両側の振る舞いを読んで合わせる判断が要るため"],
  ][tier];
}

function fixes() {
  config();
  const p = readJson(state().plan);
  if (!p) die("plan.json が無い。先に plan を回す。");
  git("fetch", "origin", "--prune", "--quiet");
  if (git("rev-parse", "origin/main") !== p.base) console.log("注意: plan の後に main が進んだ。衝突の結果が変わるので、plan を回し直してから直す。\n");
  const { workspaces, all } = worktrees();
  const prompted = readJson(state().prompted, {});
  const failed = readJson(state().autofixFailed, {});
  const groups = new Map();
  const unrouted = [];
  const auto = [];
  for (const it of p.items.filter((i) => i.verdict === "fix")) {
    const entry = { number: it.number, branch: it.branch, head: it.headOid, conflicts: it.conflicts, ci: it.ci?.failing?.length ? it.ci.failing : null };
    const ws = it.workspace ? workspaces.find((w) => w.slug === it.workspace.slug) : null;
    // 機械的に直せる衝突だけで、どの作業場所もそのブランチを開いていなければ、メインのチャットが直す
    if (!entry.ci && mechanical(entry.conflicts, C.mechanical) && !checkedOut(all, it.branch, it.headOid) && failed[it.number] !== it.headOid) auto.push(entry);
    else if (!ws) unrouted.push(entry);
    else {
      if (!groups.has(ws.slug)) groups.set(ws.slug, { ws, entries: [] });
      groups.get(ws.slug).entries.push(entry);
    }
  }
  if (!groups.size && !unrouted.length && !auto.length) {
    console.log("直してもらう PR は無い。");
    return;
  }
  if (auto.length) {
    console.log("## メインのチャットが直す（機械的に直せるファイルだけの衝突）\n");
    for (const e of auto) console.log(`- #${e.number} '${e.branch}'（${e.conflicts.join(", ")}）→ node "${SCRIPT}" autofix-start ${e.number}`);
    console.log("");
  }
  if (!groups.size && !unrouted.length) return;
  console.log("## 担当に直してもらう\n");
  const verify = C.ciCommand ? `${C.ciCommand} passes` : "the full check written in the 全体確認 section of .claude/issue-workflow.md passes";
  const next = {};
  for (const [slug, { ws, entries }] of groups) {
    const [alias, why] = modelFor(entries);
    const again = entries.every((e) => prompted[e.number] === e.head);
    const items = entries
      .map((e) => {
        const parts = [];
        if (e.conflicts.length)
          parts.push(`conflicts in ${e.conflicts.slice(0, 6).join(", ")}${e.conflicts.length > 6 ? ` and ${e.conflicts.length - 6} more` : ""}`);
        if (e.ci) parts.push(`checks failing at ${e.ci.join(", ")} (reproduce locally first)`);
        return `#${e.number} on '${e.branch}' (${parts.join("; ")})`;
      })
      .join(", ");
    const goal =
      `/goal in the ${C.repoName} worktree for ${slug}: every PR below merges cleanly into the latest origin/main, ` +
      `${verify} on its branch, the branch is pushed, and gh pr view <n> -R ${C.repo} --json mergeable shows MERGEABLE — ${items}. ` +
      `For each PR: git checkout <branch> and write the branch name to .claude/comm/.session-branch, git pull --ff-only, git fetch origin && git merge origin/main --no-edit, ` +
      `resolve conflicts with the git-conflict-resolver skill keeping the behavior of both sides, then run the check and git push. ` +
      `Never rebase or force-push, merge nothing yourself, and stop and report if a conflict needs a product decision. ` +
      `End with a report of at most 5 lines per PR: the files resolved and which side was kept.`;
    console.log(`### ${slug}  ← ${entries.length} 件（${entries.map((e) => `#${e.number}`).join(" ")}）${again ? "  ※前回と同じ指示（まだ直っていない）" : ""}`);
    console.log(goal);
    if (goal.length > 4000) console.log(`注意: この /goal は ${goal.length} 字で、上限の 4,000 字を超える。PR を 2 つに分けて、1 本目が終わってから 2 本目を貼る。`);
    console.log(`モデル: ${alias}（${why}）。貼る前に /model ${alias}`);
    if (ws.dirty && !entries.some((e) => e.branch === ws.branch))
      console.log(`注意: ${slug} は別のブランチ（${ws.branch}）で作業中。いまの /goal が終わってから貼る（後から貼ると前の /goal が消える）。`);
    console.log("停止: 載せた PR がすべて MERGEABLE になり push が済んだら（merge は待たない）\n");
    for (const e of entries) next[e.number] = e.head;
  }
  if (unrouted.length) {
    console.log("## 宛先が決まらない\n");
    for (const e of unrouted)
      console.log(`- #${e.number} '${e.branch}'（どの作業場所にもチェックアウトされておらず、Issue のラベルからも決まらない。メインのチャットが直すか、一時 worktree のサブエージェントに任せる）`);
  }
  writeJson(state().prompted, { ...prompted, ...next });
}

// ---------- autofix: 機械的な衝突をメインのチャットが一時 worktree で直す ----------
// 書き手が 2 人にならないよう、どの作業場所も開いていないブランチだけを扱う。
// 解くのはサブエージェント。push は autofix-push が確かめてから fast-forward だけで行う。
const autofixState = (n) => join(state().autofix, `${n}.json`);
const autofixPath = (n) => scratchPath(`${AUTOFIX_PREFIX}${n}`);
const MARKER = (file) => (/\.md$/i.test(file) ? /^(<{7}|>{7})( |$)/m : /^(<{7}|={7}|>{7})( |$)/m);

function autofixStart(nArg) {
  requireMain();
  config();
  const n = prNumber(nArg);
  if (existsSync(autofixState(n))) die(`#${n} の autofix は始まっている。autofix-push か autofix-abort で閉じる。`);
  git("fetch", "origin", "--prune", "--quiet");
  const pr = ghJson("pr", "view", String(n), "-R", C.repo, "--json", "state,isDraft,baseRefName,headRefName,headRefOid,labels");
  if (pr.state !== "OPEN" || pr.isDraft || pr.baseRefName !== "main" || pr.labels.some((l) => l.name === HOLD_LABEL))
    die(`#${n} は open の main 宛てで、下書きでも ${HOLD_LABEL} でもない PR に限る。`);
  const { all } = worktrees();
  if (checkedOut(all, pr.headRefName, pr.headRefOid)) die(`${pr.headRefName} は担当の作業場所が開いている。担当への /goal に回す。`);
  if (touchesMigration(changedFiles(pr.headRefOid))) die(`#${n} はデータベースの構造の変更を含むので直さない。`);
  const conflicts = conflictFiles(pr.headRefOid);
  if (!mechanical(conflicts, C.mechanical)) die(`#${n} の衝突は機械的に直せるファイルだけではない（${conflicts.join(", ") || "衝突なし"}）。`);

  const path = autofixPath(n);
  if (existsSync(path)) die(`${path} が既にある。前の autofix の残りなら autofix-abort ${n} で片付ける。`);
  const mainOid = git("rev-parse", "origin/main");
  mkdirSync(dirname(path), { recursive: true });
  git("worktree", "add", "--detach", path, pr.headRefOid);
  mkdirSync(join(path, ".claude", "comm"), { recursive: true });
  writeFileSync(join(path, ".claude", "comm", ".session-branch"), `${pr.headRefName}\n`);
  tryRun("git", ["-C", path, "merge", "--no-ff", "-m", `Merge origin/main into ${pr.headRefName} (merge-round autofix)`, mainOid]);
  const unmerged = tryRun("git", ["-C", path, "diff", "--name-only", "--diff-filter=U"]).out.split(/\r?\n/).filter(Boolean);
  writeJson(autofixState(n), {
    number: n, branch: pr.headRefName, head: pr.headRefOid, main: mainOid, path, conflicts: unmerged, startedAt: new Date().toISOString(),
  });
  if (!mechanical(unmerged, C.mechanical)) {
    console.log(`手元の merge で衝突したファイルが想定と違う（${unmerged.join(", ") || "衝突なし"}）。autofix-abort ${n} で片付けて、担当への /goal に回す。`);
    process.exit(4);
  }
  console.log(`#${n} の一時 worktree を作り、main を merge した。衝突: ${unmerged.join(", ")}`);
  console.log(`\n--- サブエージェント（model: sonnet）への指示 ---\n${autofixPrompt(n, pr.headRefName, path, unmerged)}\n---`);
}

export function autofixPrompt(n, branch, path, files, repoName = C?.repoName ?? "") {
  return [
    `${repoName} の PR #${n}（ブランチ ${branch}）に main を merge した途中の衝突を解いてください。`,
    `作業場所は ${path} です（git worktree、detached HEAD、merge の途中）。このフォルダの外のファイルには触りません。git は必ず \`git -C ${path} ...\` の形で打ちます。`,
    `衝突しているファイル: ${files.join(", ")}`,
    "",
    "解き方は ~/.claude/skills/git-conflict-resolver/SKILL.md の「docs の conflict」と「lockfile と生成物」の節を参考にします。同じスキルの「仕上げ」の節（commit と push）には従いません。手順は下の 1〜4 だけです。",
    "- Markdown: 両側が足しただけなら両方を残し、日付や番号の順に並べます。同じ行を両側が書き換えていたら main 側の事実を残し、PR 側が新しい事実を足していればそれを加えます。",
    "- 作業の記録（task-tracker の MEMORY.md・HISTORY.md など）: 履歴は新しい日付が上になるよう両方を残します。",
    "- lockfile: 手で直さず、main 側を取ってから、その lockfile があるフォルダで作り直します（npm なら `npm install --package-lock-only`）。",
    "- JSON（翻訳ファイルなど）: 両側が足したキーを両方残します。同じキーを両側が違う値に変えていたら、直さずに止めます。",
    "- 衝突しているファイル以外は編集しません。",
    "",
    "終わったら次を順に打ちます。",
    `1. \`git -C ${path} add <解いたファイル>\``,
    `2. \`git -C ${path} grep -n -E "^(<<<<<<<|>>>>>>>)( |$)" -- <解いたファイル>\` が何も出さないことを確かめる`,
    `3. JSON は \`node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'))" <ファイル>\` で読めることを確かめる`,
    `4. \`git -C ${path} -c core.editor=true merge --continue\``,
    "",
    "push・PR の merge・worktree の削除・merge --abort はしません。メインのチャットが確かめてから行います。",
    "どちらが新しいか読み取れない衝突があれば、そのファイルを解かずに止め、ファイル名と理由を報告します。",
    "報告は 5 行以内で、解いたファイルごとに、どちらを残したかを 1 行で書きます。",
  ].join("\n");
}

function autofixPush(nArg) {
  requireMain();
  config();
  const n = prNumber(nArg);
  const s = readJson(autofixState(n));
  if (!s) die(`#${n} の autofix は始まっていない。`);
  // The state file decides where to push and which folder to trust, so it must match what autofix-start would write
  if (typeof s.path !== "string" || norm(s.path) !== norm(autofixPath(n))) die(`#${n} の autofix の記録の path が一時 worktree の場所と違う。autofix-abort ${n} で片付ける。`);
  if (typeof s.branch !== "string" || !BRANCH_SHAPE.test(s.branch)) die(`#${n} の autofix の記録の branch が形に合わない。autofix-abort ${n} で片付ける。`);
  const g = (...args) => tryRun("git", ["-C", s.path, ...args]);
  if (g("rev-parse", "-q", "--verify", "MERGE_HEAD").code === 0) die("merge がまだ終わっていない（merge --continue の前）。");
  if (g("status", "--porcelain", "--untracked-files=no").out) die("一時 worktree に commit していない変更が残っている。");
  const parents = g("rev-list", "--parents", "-n", "1", "HEAD").out.split(" ").slice(1);
  if (parents[0] !== s.head || parents[1] !== s.main) die("HEAD が「PR の先頭に main を merge した commit」になっていない。");

  // 自動 merge の結果と比べ、変わってよいのは衝突したファイルだけ（確かめられなければ止める）
  const autoTree = tryRun("git", ["merge-tree", "--write-tree", "--no-messages", s.main, s.head]).out.split(/\r?\n/)[0];
  if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(autoTree)) die("自動 merge の結果を作れず、変わったファイルを確かめられない。");
  const diff = g("diff", "--no-renames", "--name-only", autoTree, "HEAD");
  if (diff.code !== 0) die("自動 merge の結果との差分を取れず、変わったファイルを確かめられない。");
  const outside = diff.out.split(/\r?\n/).filter(Boolean).filter((f) => !s.conflicts.includes(f));
  if (outside.length) die(`衝突していないファイルまで変わっている: ${outside.join(", ")}`);
  const exists = (rev, f) => tryRun("git", ["cat-file", "-e", `${rev}:${f}`]).code === 0;
  for (const f of s.conflicts) {
    const body = g("show", `HEAD:${f}`);
    if (body.code !== 0) {
      // 消してよいのは、片側が消していたファイル（modify/delete の衝突）だけ
      if (exists(s.main, f) && exists(s.head, f)) die(`${f} が消えている。両側にあるファイルは消さない。`);
      continue;
    }
    if (MARKER(f).test(body.out)) die(`${f} に衝突の印が残っている。`);
    if (f.endsWith(".json")) {
      try {
        JSON.parse(body.out);
      } catch {
        die(`${f} が JSON として読めない。`);
      }
    }
  }

  const remote = tryRun("git", ["ls-remote", "origin", `refs/heads/${s.branch}`]).out.split(/\s/)[0];
  if (remote !== s.head) die(`${s.branch} は autofix の間に push された。上書きしないので autofix-abort ${n} で片付ける。`);
  if (checkedOut(worktrees().all.filter((wt) => norm(wt.path) !== norm(s.path)), s.branch, s.head))
    die(`${s.branch} を担当の作業場所が開いた。autofix-abort ${n} で片付ける。`);

  const push = g("push", "origin", `HEAD:refs/heads/${s.branch}`);
  if (push.code !== 0) die(`push に失敗した（fast-forward でない可能性）。autofix-abort ${n} で片付ける。`);
  console.log(`#${n} を直して push した（${s.branch} → ${g("rev-parse", "--short", "HEAD").out}）。確認が通れば次の回で merge できる。`);
  cleanupAutofix(n, s);
}

function autofixAbort(nArg) {
  requireMain();
  config();
  const n = prNumber(nArg);
  const s = readJson(autofixState(n)) ?? { path: autofixPath(n) };
  if (existsSync(s.path)) tryRun("git", ["-C", s.path, "merge", "--abort"]);
  // 同じ先頭のあいだは、fixes がこの PR を担当への指示文に回す
  if (s.head) writeJson(state().autofixFailed, { ...readJson(state().autofixFailed, {}), [n]: s.head });
  cleanupAutofix(n, s);
  console.log(`#${n} の autofix を片付けた。担当への /goal に回す。`);
}

function cleanupAutofix(n, s) {
  if (existsSync(s.path)) {
    // 消すのは autofix が作った一時 worktree だけ。中身は push 済みか、捨てると決めたもの
    if (norm(s.path) !== norm(autofixPath(n))) die(`${s.path} は autofix の一時 worktree ではないので消さない。`);
    const r = tryRun("git", ["worktree", "remove", "--force", s.path]);
    if (r.code !== 0) console.log(`一時 worktree を消せなかった: ${s.path}（フォルダを手で消してから git worktree prune を打つ）`);
  }
  if (existsSync(autofixState(n))) rmSync(autofixState(n));
}

// ---------- 入口 ----------
// 試験が関数を import したときに、使い方の表示で終了しないよう、直接起動のときだけ動かす
// ~/.claude/skills はリンクなので、リンク越しに起動すると process.argv[1] はリンクのパス、import.meta.url は実パスになる。両方を実パスにして比べる
const invokedDirectly = (() => {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return norm(realpathSync(arg)) === norm(realpathSync(fileURLToPath(import.meta.url)));
  } catch {
    return norm(fileURLToPath(import.meta.url)) === norm(arg);
  }
})();
if (invokedDirectly) {
  // 日本語のファイル名を引用符で包ませない（包まれると拡張子の判定と git show が外れる）
  process.env.GIT_CONFIG_PARAMETERS = "'core.quotepath=false'";
  const [cmd, ...rest] = process.argv.slice(2);
  const flag = (name) => {
    const i = rest.indexOf(name);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  switch (cmd) {
    case "plan": plan(flag("--only")); break;
    case "start": start(); break;
    case "check": check(rest[0]); break;
    case "fixes": fixes(); break;
    case "finish": finish(); break;
    case "status": status(); break;
    case "review": {
      // 値の無い --head を、gh で引く指定と取り違えないようにする
      for (const name of ["--blocking", "--head"]) {
        const v = flag(name);
        if (rest.includes(name) && (v === undefined || v.startsWith("--"))) die(`${name} の値が無い。使い方: review <n> --blocking <数> [--head <oid>]`);
      }
      review(rest[0], flag("--blocking"), flag("--head"));
      break;
    }
    case "autofix-start": autofixStart(rest[0]); break;
    case "autofix-push": autofixPush(rest[0]); break;
    case "autofix-abort": autofixAbort(rest[0]); break;
    default:
      die("使い方: merge-round.mjs plan [--only 1,2] | start | check <n> | fixes | finish | status | review <n> --blocking <数> [--head <oid>] | autofix-start|autofix-push|autofix-abort <n>");
  }
}
