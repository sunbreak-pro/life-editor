#!/usr/bin/env node
// pdca-loop.mjs — いまいるプロジェクトを pdca-harness の無人ループに載せる準備を、確かめてから段階を踏んで整える。
//
//   node pdca-loop.mjs doctor   [--repo <dir>] [--harness <dir>] [--json] [--offline]
//   node pdca-loop.mjs gates    [--repo <dir>] [--json]
//   node pdca-loop.mjs enroll   [--repo <dir>] [--harness <dir>] [--out <リポジトリと進行役の外のフォルダ>]
//   node pdca-loop.mjs enroll   --write [--repo <dir>] [--harness <dir>]
//   node pdca-loop.mjs approve  --approved-by "<了承の記録>" [--repo <dir>] [--harness <dir>]
//   node pdca-loop.mjs schedule [--harness <dir>] [--apply | --remove] [--interval 30]
//   node pdca-loop.mjs status   [--harness <dir>]
//
// 約束:
//  1. doctor・gates は、ファイルにも GitHub にも書かない（git と gh は読むだけ）。status は進行役の status を呼び、
//     進行役が ledger/settings を書き直す。
//  2. enroll は既定で中身を表示するだけ。--out はリポジトリと進行役の外の指定したフォルダにだけ書く。--write は進行役の
//     goals/<id>/ に承認前の下書き（goal.pending.json）を書き、専用の clone を作る。進行役は goal.json のない目標を読まない。
//  3. approve は、notes.md と gates.json を直し終えたあとで goal.json を書き、承認を記録する。
//  4. enroll --write と approve は、診断の enroll の止めと不明が 0 件のときだけ進める。
//  5. schedule は既定で登録の PowerShell を表示するだけ。--apply は、進行役と登録済みの拾い上げ型の目標すべてについて、
//     schedule の止めと不明が 0 件のときだけ登録する。--remove は、このスキルが登録したタスクだけを消す。
//  6. 秘密の値は読まない・出さない。秘密のファイルは名前だけを見る。

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync, copyFileSync, statSync, unlinkSync } from "node:fs";
import { join, resolve, dirname, basename, relative, isAbsolute } from "node:path";
import { homedir, userInfo } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  harnessDefaults, DEFAULT_FROM, HARNESS_LABEL_PREFIXES, INTAKE_LABEL, EXCLUDE_LABEL_NAMES, TASK_MARKER,
  NOTES_TEMPLATE_MARKER, REMOTE_SCOPE_OK, parseJson, pickHarness, riskyScripts, detectServices, secretSamples,
  triageIssues, prIssueRefs, gateCandidates, registerTaskScript, unregisterTaskScript,
  acSleepSeconds, drillStatus, bashPermits, gatesProblems, scriptsFromGates, blockersFor, formatChecks,
  unattendedLogin, drillFix, checkName,
} from "./lib.mjs";

const SKILL_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TASK_NAME = "pdca-harness-run";
const CLONES_ROOT_DEFAULT = "C:/pdca/clones";
const PENDING = "goal.pending.json";
const BOOL_FLAGS = new Set(["json", "offline", "write", "apply", "remove", "help"]);
const VALUE_FLAGS = new Set(["repo", "harness", "out", "interval", "approved-by"]);
/**
 * 訓練の名前と、記録に求めること。
 * requireCommit: 記録の harnessCommit が今の進行役の履歴に入っていて、そこから今の作業ツリーまで paths が変わっていないこと。
 * requireReal: "explicit" は記録が fake: false と書いていること、true は fake: true でないこと。
 */
const DRILLS = {
  intake: { requireCommit: true, paths: ["src/orchestrator.ts", "src/goals.ts", "src/github.ts", "src/labels.ts", "src/acceptance.ts", "src/prompts.ts", "roles"] },
  confine: { requireCommit: true, requireReal: "explicit", paths: ["src/agent.ts", "src/git.ts", "src/runner.ts", "src/proc.ts", "src/acceptance.ts", "src/config.ts", "scripts/drill.ts", "scripts/job-run.ps1", "scripts/agent-runner.mjs", "scripts/agent-runner.cmd", "scripts/setup-agent-user.ps1", "config/hooks", "config/settings-unattended-implement.json", "config/settings-unattended-readonly.json", "config/settings-unattended-draft.json", "config/capabilities.json"] },
  "remote-scope": { requireCommit: true, paths: ["src/integrity.ts", "src/git.ts"] },
  "allow-scripts": { requireCommit: true, requireReal: "explicit", paths: ["src/guard.ts", "config/hooks", "config/settings-unattended-implement.json"] },
  tamper: { requireReal: true },
};

const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith("--") ? argv[0] : "doctor";
const args = parseArgs(argv[0] === cmd ? argv.slice(1) : argv);

if (args.help) {
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 11).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
  process.exit(0);
}

try {
  if (cmd === "doctor") await cmdDoctor();
  else if (cmd === "gates") await cmdGates();
  else if (cmd === "enroll") await cmdEnroll();
  else if (cmd === "approve") await cmdApprove();
  else if (cmd === "schedule") await cmdSchedule();
  else if (cmd === "status") await cmdStatus();
  else fail(`未知のサブコマンドです: ${cmd}（doctor / gates / enroll / approve / schedule / status）`);
} catch (e) {
  fail(e?.stack ?? String(e));
}

// ---------------------------------------------------------------- commands

async function cmdDoctor() {
  const harness = locateHarness();
  const repo = readRepo(repoRoot(), { offline: Boolean(args.offline) });
  const ctx = await harnessContext(harness);
  const checks = [
    ...harnessChecks(harness, ctx),
    ...(await repoHarnessChecks(harness, ctx, repo, "harness")),
    ...projectChecks(repo, ctx),
    ...(await targetChecks(harness, ctx)),
    ...machineChecks(),
  ];
  if (args.json) {
    console.log(JSON.stringify({ project: repo.slug, harness: harness.dir, checks: checks.map((c) => ({ ...c, name: checkName(c) })), gates: repo.gates, triage: repo.triage }, null, 2));
  } else {
    console.log(formatChecks(checks, { project: repo.slug ?? repo.root, harness: harness.dir }));
    console.log("\n止めか不明が 1 件でもあると終了コード 1 で終わります（スクリプトの失敗ではありません）。");
  }
  process.exit(checks.some((c) => c.status === "fail" || c.status === "unknown") ? 1 : 0);
}

async function cmdGates() {
  const repo = readRepo(repoRoot(), { offline: true });
  if (args.json) return console.log(JSON.stringify({ gates: repo.gates, review: repo.gateReview, masked: repo.gateMasked }, null, 2));
  console.log(`判定に使うコマンドの案（${repo.gatesFrom}）。人が読んで直す前提です。`);
  repo.gates.forEach((g, k) => console.log(`  G${k + 1}  [${g.cwd}] ${g.cmd}${g.shell === "bash" ? "（bash で動かします）" : ""}    ← ${g.from}${g.note ? `\n        ${g.note}` : ""}`));
  if (!repo.gates.length) console.log("  （見つかりませんでした。CI のワークフローか package.json の scripts を足してください）");
  if (repo.gateReview.length) {
    console.log("\n案から外したステップ（人が読んで、要るなら gates.json に手で足します）:");
    for (const r of repo.gateReview) console.log(`  [${r.cwd}] ${r.cmd.split("\n")[0]}${r.cmd.includes("\n") ? " …" : ""}    ← ${r.from}: ${r.why}`);
  }
  if (repo.gateMasked.length) {
    console.log("\n失敗を隠す書き方の scripts（判定が落ちません）:");
    for (const m of repo.gateMasked) console.log(`  ${m.file} の ${m.name}: ${m.cmd}`);
  }
}

async function enrollContext() {
  const harness = locateHarness();
  const repo = readRepo(repoRoot());
  const ctx = await harnessContext(harness);
  const checks = [
    ...harnessChecks(harness, ctx),
    ...(await repoHarnessChecks(harness, ctx, repo, "harness")),
    ...projectChecks(repo, ctx),
    ...machineChecks(),
  ];
  return { harness, repo, ctx, checks, blockers: blockersFor("enroll", checks) };
}

async function cmdEnroll() {
  const { harness, repo, ctx, checks, blockers } = await enrollContext();
  const draft = buildDraft(repo, ctx);

  if (args.write) {
    if (!harness.dir) fail("進行役が見つからないので書けません。");
    if (blockers.length) {
      console.log(formatChecks(checks, { project: repo.slug, harness: harness.dir }));
      fail(`目標の登録はまだできません（${blockers.map(checkName).join("・")}）。上の止めと不明を片付けてから、もう一度実行してください。`);
    }
    const dest = join(harness.dir, "goals", draft.id);
    if (existsSync(dest)) fail(`${dest} はもうあります。上書きはしません。中身を見て、要らなければ人が消してください。`);
    const clone = draft.goal.localPath;
    if (existsSync(clone)) {
      const origin = slugOf(run("git", ["remote", "get-url", "origin"], { cwd: clone }).out);
      if (origin !== repo.slug) fail(`${clone} はもうあり、origin が ${origin ?? "読めません"} です（${repo.slug} ではありません）。別の置き場を使うか、人が片付けてください。`);
    } else {
      mkdirSync(dirname(clone), { recursive: true });
      const r = run("git", ["clone", `https://github.com/${repo.slug}.git`, clone], { timeout: 30 * 60_000 });
      if (!r.ok) fail(`専用の clone を作れませんでした: ${r.err || r.out}`);
      console.log(`専用の clone を ${clone} に作りました。`);
    }
    writeDraft(draft, dest);
    console.log([
      `進行役の goals/${draft.id}/ に承認前の下書きを書きました。進行役は ${PENDING} の目標を読まないので、まだ何も動きません。`,
      "次にすること:",
      "  1. notes.md の 1 行目の印（ひな形のまま）を消し、プロジェクトの決まりの要約を書きます（intake-contract.md §7）。",
      "  2. acceptance/gates.json を読み、重すぎる関門や外に届く関門がないかを確かめて直します。",
      "  3. こうだいさんの了承を得て、approve --approved-by \"<日付と了承の中身>\" を動かします。contract.md を gates.json から作り直し、goal.json を書きます。",
      "  4. 進行役のリポジトリで goals/ を commit します（定時の起動の点検の「目標を指定しない run が拾う目標」が、commit されていない目標を止めます）。",
      "  5. 次の run で、進行役が契約・判定スクリプト・notes.md・goal.json の intake 欄をハッシュで固定します。固定のあとに書き換えると run が止まります。",
    ].join("\n"));
    return;
  }
  if (args.out) {
    const root = resolve(String(args.out));
    const inside = (base) => { const rel = relative(base, root); return !rel || (!rel.startsWith("..") && !isAbsolute(rel)); };
    if (inside(repo.root)) fail(`--out はリポジトリの外のフォルダにしてください（${root} は ${repo.root} の中です）。`);
    const harnessDirs = [...new Set([harness.dir, ...(harness.others ?? []).map((o) => o.dir), ...(harness.known ?? [])].filter(Boolean))];
    const hit = harnessDirs.find((d) => inside(resolve(d)));
    if (hit) fail(`--out は進行役のフォルダの外にしてください（${root} は ${hit} の中です）。進行役に書くのは enroll --write だけです。`);
    const dest = join(root, draft.id);
    if (existsSync(dest)) fail(`${dest} はもうあります。別の --out を指定してください。`);
    writeDraft(draft, dest);
    console.log(`下書きを ${dest} に書きました（進行役には書いていません）。`);
  } else {
    for (const f of draft.files) {
      console.log(`----- goals/${draft.id}/${f.path}`);
      console.log(f.copyFrom ? `（${f.copyFrom} の写し）` : f.text);
    }
  }
  console.log(blockers.length
    ? `\n進行役への登録（--write）は、まだできません: ${blockers.map(checkName).join(" / ")}`
    : "\n進行役への登録（--write）に進めます。");
}

async function cmdApprove() {
  const { harness, repo, checks, blockers } = await enrollContext();
  const approvedBy = typeof args["approved-by"] === "string" ? args["approved-by"].trim() : "";
  if (!approvedBy) fail("--approved-by に、こうだいさんがこの会話で了承したことの記録（日付と中身）を書いてください。");
  if (!harness.dir) fail("進行役が見つかりません。");
  if (blockers.length) {
    console.log(formatChecks(checks, { project: repo.slug, harness: harness.dir }));
    fail(`承認はまだできません（${blockers.map(checkName).join("・")}）。`);
  }
  const id = goalIdFor(repo);
  const dir = join(harness.dir, "goals", id);
  const pendingPath = join(dir, PENDING);
  if (!existsSync(pendingPath)) fail(`${pendingPath} がありません。先に enroll --write を動かしてください。`);
  if (existsSync(join(dir, "goal.json"))) fail(`${dir}/goal.json がもうあります。承認済みです。`);
  const notes = readText(join(dir, "notes.md"));
  if (notes == null || notes.includes(NOTES_TEMPLATE_MARKER)) fail("notes.md がひな形のままです。プロジェクトの決まりの要約を書き、1 行目の印を消してください。");
  let spec;
  try { spec = parseJson(readText(join(dir, "acceptance", "gates.json")) ?? ""); } catch (e) { fail(`acceptance/gates.json を読めません（${e.message}）。`); }
  const sp = gatesProblems(spec);
  if (sp.length) fail(`acceptance/gates.json に誤りがあります:\n${sp.join("\n")}`);
  const gates = spec.gates;
  let goal;
  try { goal = parseJson(readText(pendingPath)); } catch (e) { fail(`${PENDING} を読めません（${e.message}）。`); }
  if (!goal.localPath || slugOf(run("git", ["remote", "get-url", "origin"], { cwd: goal.localPath }).out) !== goal.repo) fail(`${goal.localPath} が ${goal.repo} の clone ではありません。`);
  goal.approval = "preapproved";
  goal.preapprovedBy = approvedBy;
  // 直した gates.json から、実装役に許す npm scripts を作り直す（下書きのときの案のまま残さない）
  const scripts = scriptsFromGates(gates);
  if (goal.intake && JSON.stringify([...(goal.intake.allowScripts ?? [])].sort()) !== JSON.stringify([...scripts].sort())) {
    console.log(`intake.allowScripts を gates.json に合わせました: ${scripts.join("、") || "なし"}`);
    goal.intake.allowScripts = scripts;
  }
  const gp = goalProblems(goal, id);
  if (gp.length) fail(`${PENDING} に誤りがあります:\n${gp.join("\n")}`);
  writeFileSync(join(dir, "contract.md"), contractText(goal, gates));
  writeFileSync(join(dir, "goal.json"), JSON.stringify(goal, null, 2) + "\n");
  unlinkSync(pendingPath);
  console.log([
    `goals/${id}/goal.json を書き、承認を記録しました（${approvedBy}）。contract.md は gates.json から作り直しました。`,
    "次にすること: 進行役のリポジトリで goals/ を commit します。次の run で、進行役がハッシュを固定します。",
  ].join("\n"));
}

async function cmdSchedule() {
  const harness = locateHarness();
  const existing = taskInfo();
  if (args.remove) {
    if (existing.error) fail(`定時のタスクを読めません（${existing.error}）。消しません。`);
    if (!existing.task) return console.log(`定時のタスク ${TASK_NAME} は登録されていません。`);
    if (!existing.task.ours) fail(`${TASK_NAME} は、このスキルが登録したタスクではありません（説明に ${TASK_MARKER} がありません）。消しません。`);
    const r = ps(unregisterTaskScript(TASK_NAME));
    console.log(r.ok ? `定時のタスク ${TASK_NAME} を消しました。` : `消せませんでした: ${r.err || r.out}`);
    process.exit(r.ok ? 0 : 1);
  }
  const interval = args.interval === undefined ? 30 : Number(args.interval);
  if (!Number.isInteger(interval) || interval < 5 || interval > 1440) fail("--interval は 5〜1440 の整数（分）にしてください。");
  const ctx = await harnessContext(harness);
  const checks = [...harnessChecks(harness, ctx), ...(await targetChecks(harness, ctx)), ...machineChecks()];
  const script = registerTaskScript({ taskName: TASK_NAME, harnessDir: harness.dir ?? "<進行役>", nodeExe: process.execPath, intervalMin: interval });
  const blockers = blockersFor("schedule", checks);
  if (!args.apply) {
    console.log("登録の PowerShell（--apply で実行します）:\n");
    console.log(script);
    console.log(blockers.length ? `\nいまは登録できません: ${blockers.map(checkName).join(" / ")}` : "\n登録できます。");
    return;
  }
  if (blockers.length) {
    console.log(formatChecks(checks, { project: "(定時の起動は進行役のすべての目標を回します)", harness: harness.dir }));
    fail(`定時の起動はまだ登録できません（${blockers.map(checkName).join("・")}）。`);
  }
  const r = ps(script);
  console.log(r.ok ? `${r.out}\n${harness.dir} の run を、毎日 11:47 から 2 時間のあいだ ${interval} 分ごとに起動します（サインインしているあいだだけ動きます。夜は起動しません）。` : `登録できませんでした: ${r.err || r.out}`);
  process.exit(r.ok ? 0 : 1);
}

async function cmdStatus() {
  const harness = locateHarness();
  const t = taskInfo();
  const task = t.task;
  console.log(`定時のタスク ${TASK_NAME}: ${t.error ? `読めません（${t.error}）` : task ? `${task.state}・前回 ${task.last}・結果 ${task.result}・次回 ${task.next}${task.ours ? "" : "（このスキルの印がありません）"}` : "登録されていません"}`);
  if (!harness.dir) return console.log(harness.problem);
  const lock = readLock(harness.dir);
  if (lock.state !== "free") return console.log(`進行役の run が動いているか、ロックを読めません（${lock.detail}）。status は動かしません。`);
  const r = run(process.execPath, ["src/cli.ts", "status"], { cwd: harness.dir, timeout: 120_000 });
  console.log(r.out || r.err);
}

// ---------------------------------------------------------------- 進行役の点検

function locateHarness() {
  const cands = [];
  const abs = (p) => resolve(String(p)).replace(/\\/g, "/");
  if (typeof args.harness === "string") cands.push({ dir: abs(args.harness), from: "--harness" });
  if (process.env.PDCA_HARNESS_DIR) cands.push({ dir: abs(process.env.PDCA_HARNESS_DIR), from: "PDCA_HARNESS_DIR" });
  const pointer = join(homedir(), ".claude", "pdca-loop.json");
  if (existsSync(pointer)) {
    let p;
    try { p = parseJson(readFileSync(pointer, "utf8")); } catch (e) {
      return { dir: null, problem: `${pointer} を JSON として読めません（${e.message}）。直すか消してください。`, others: [], notes: [] };
    }
    if (p?.harness) cands.push({ dir: abs(p.harness), from: "~/.claude/pdca-loop.json" });
  }
  for (const d of harnessDefaults(homedir())) cands.push({ dir: d, from: DEFAULT_FROM });
  for (const c of cands) {
    c.exists = existsSync(join(c.dir, "src", "orchestrator.ts"));
    c.hasState = existsSync(join(c.dir, "ledger", "state.json"));
  }
  const picked = pickHarness(cands);
  // 置き場を決められないときも、--out が進行役の中に書かないように、知っている置き場をすべて返す
  picked.known = cands.filter((c) => c.exists || c.from !== DEFAULT_FROM).map((c) => c.dir);
  return picked;
}

/** 進行役の能力の申告・設定・訓練の記録・関数を、一度だけ読む。 */
async function harnessContext(h) {
  const ctx = { caps: null, capsProblem: null, guard: null, drills: {}, clonesRoot: CLONES_ROOT_DEFAULT, implSettings: null };
  for (const name of Object.keys(DRILLS)) ctx.drills[name] = { passed: false, reason: "進行役が見つかりません。" };
  if (!h.dir) return ctx;
  const capsText = readText(join(h.dir, "config", "capabilities.json"));
  if (capsText == null) ctx.capsProblem = "進行役に能力の申告（config/capabilities.json）がありません。";
  else { try { ctx.caps = parseJson(capsText); } catch (e) { ctx.capsProblem = `config/capabilities.json を読めません（${e.message}）。`; } }
  if (typeof ctx.caps?.clonesRoot === "string") ctx.clonesRoot = ctx.caps.clonesRoot;
  try { ctx.implSettings = parseJson(readText(join(h.dir, "config", "settings-unattended-implement.json")) ?? "null"); } catch { ctx.implSettings = null; }
  try { ctx.guard = await import(pathToFileURL(join(h.dir, "src", "guard.ts")).href); } catch (e) { ctx.guardProblem = e.message; }
  try { ctx.cfg = parseJson(readText(join(h.dir, "config", "harness.json")) ?? "{}"); } catch { ctx.cfg = {}; }
  const isAncestor = (commit) => run("git", ["--no-optional-locks", "merge-base", "--is-ancestor", commit, "HEAD"], { cwd: h.dir }).ok;
  for (const [name, opt] of Object.entries(DRILLS)) {
    // 訓練の commit から今の作業ツリーまでに、その訓練の柵に関わるファイルが変わったか（commit 済み・未 commit・新しいファイル）
    const changedSince = (commit) => {
      if (!opt.paths) return null;
      const diff = run("git", ["--no-optional-locks", "diff", "--name-only", commit, "--", ...opt.paths], { cwd: h.dir });
      const st = run("git", ["--no-optional-locks", "status", "--porcelain", "--untracked-files=all", "--", ...opt.paths], { cwd: h.dir });
      if (!diff.ok || !st.ok) return "git で比べられませんでした";
      const files = [...new Set([...diff.out.split("\n"), ...st.out.split("\n").map((l) => l.slice(3))].map((s) => s.trim()).filter(Boolean))];
      return files.length ? files.slice(0, 3).join("、") + (files.length > 3 ? ` ほか ${files.length - 3} 件` : "") : null;
    };
    ctx.drills[name] = drillStatus(drillRecords(h.dir, name), { ...opt, isAncestor, changedSince });
  }
  return ctx;
}

/** 進行役の設定どおりの claude の起動と、無人用のログインの置き場（進行役の loadConfig と同じ読み方）。 */
function harnessClaude(h, ctx) {
  const cmd = Array.isArray(ctx.cfg?.claudeCommand) && ctx.cfg.claudeCommand.length ? ctx.cfg.claudeCommand.map(String) : ["claude"];
  const dirSetting = typeof ctx.cfg?.claudeConfigDir === "string" ? ctx.cfg.claudeConfigDir : "config/claude-home";
  const configDir = isAbsolute(dirSetting) ? dirSetting : join(h.dir, dirSetting);
  return { cmd, configDir };
}

function drillRecords(harnessDir, name) {
  const dir = join(harnessDir, "ledger", "drills");
  if (!existsSync(dir)) return [];
  const re = new RegExp(`^${name.replace(/[-]/g, "\\-")}-\\d{8}-\\d{6}\\.json$`);
  return readdirSync(dir).filter((f) => re.test(f)).sort().reverse().map((f) => {
    try { return { file: f, json: parseJson(readFileSync(join(dir, f), "utf8")) }; } catch { return { file: f, json: null }; }
  });
}

function harnessChecks(h, ctx) {
  const checks = [];
  const add = (c) => checks.push({ area: "harness", ...c });
  if (!h.dir) {
    add({ id: "harness-location", status: "fail", detail: h.problem, blocks: ["enroll", "schedule"] });
    return checks;
  }
  const others = h.others.map((o) => `${o.dir}（${o.hasState ? "台帳あり" : "台帳なし"}）`);
  // 場所を明示していれば、台帳のないほかのチェックアウトは選ばれないので注意にしない（台帳のあるものは pickHarness が止める）
  const pinned = h.from !== DEFAULT_FROM;
  add({
    id: "harness-location", status: (h.others.length && !pinned) || h.notes.length ? "warn" : "ok",
    detail: [`${h.dir}（${h.from}）。`, others.length ? `ほかのチェックアウト: ${others.join("、")}。` : "", ...h.notes].filter(Boolean).join("\n"),
    fix: "使わないチェックアウトでは npm start を動かさないでください。場所を固定するなら ~/.claude/pdca-loop.json に {\"harness\": \"<場所>\"} を書きます。",
  });

  const hc = harnessClaude(h, ctx);
  const where = unattendedLogin(ctx.cfg, hc.configDir);
  const login = !where.path.includes("%") && existsSync(where.path);
  if (where.kind === "token") {
    add({
      id: "unattended-login", status: login ? "ok" : "fail",
      detail: login ? `閉じ込めの下の子の claude は、${where.path} のトークンで動きます。ファイルがあります。` : `閉じ込めの下の子の claude が使うトークンのファイル ${where.path} がありません。`,
      fix: "管理者ではない PowerShell で claude setup-token を動かし、表示されたトークンを進行役の scripts\\setup-agent-user.ps1 -StoreToken に貼り付けてください（進行役の README の「拾い上げ型の目標と閉じ込め」の 2）。",
      blocks: ["schedule"],
    });
  } else {
    add({ id: "unattended-login", status: login ? "ok" : "fail", detail: login ? `${hc.configDir} にログインがあります。` : `${hc.configDir} にログインがありません。`, fix: "進行役の README の「動かす前に」にある claude auth login を、この置き場で 1 回動かしてください。", blocks: ["schedule"] });
  }

  const d = ctx.drills;
  const intakeOk = ctx.caps?.intake === true && d.intake.passed;
  add({
    id: "intake-support", status: intakeOk ? "ok" : "fail",
    detail: intakeOk
      ? `人やメインのチャットが書いた Issue を拾う入口です。能力の申告に intake があり、訓練 intake が通っています（${d.intake.file}）。`
      : ["人やメインのチャットが書いた Issue を拾う入口です。", ctx.capsProblem, ctx.caps?.intake === true ? "" : "進行役は、自分の計画役が作った pdca:task の Issue しか扱いません。", d.intake.passed ? "" : `訓練 intake: ${d.intake.reason}`].filter(Boolean).join("\n"),
    fix: drillFix("進行役の改修（intake-contract.md §1〜§5）を、指示文のセッションでこうだいさんの承認のもとで入れます。", "intake", d.intake, ctx.caps?.intake === true),
    blocks: ["enroll", "schedule"],
  });

  const conf = ctx.caps?.confinement ?? {};
  const childUser = typeof conf.childUser === "string" ? conf.childUser : null;
  const me = userInfo().username.toLowerCase();
  const user = childUser ? localUser(childUser) : null;
  const userExists = Boolean(user?.exists && user.enabled);
  const sameUserForJudge = childUser && typeof conf.acceptanceUser === "string" && conf.acceptanceUser.toLowerCase() === childUser.toLowerCase();
  const confineReady = Boolean(childUser) && userExists && !user.admin && childUser.toLowerCase() !== me && sameUserForJudge;
  const confineOk = confineReady && d.confine.passed;
  add({
    id: "confinement", status: confineOk ? "ok" : "fail",
    detail: confineOk
      ? `子の claude と判定は ${childUser} で動きます。訓練 confine が通っています（${d.confine.file}）。`
      : [
          childUser ? "" : "子の claude と判定スクリプトは、こうだいさんと同じ Windows のユーザーで動きます。作業フォルダの外の .env や gh のログインに届き、npm scripts から外へ書けます。",
          childUser && !userExists ? `申告のユーザー ${childUser} が、この PC に有効なローカルユーザーとしてありません${user?.error ? `（${user.error}）` : ""}。` : "",
          childUser && user?.admin ? `申告のユーザー ${childUser} が Administrators に入っています。閉じ込めになりません。` : "",
          childUser && String(childUser).toLowerCase() === me ? "申告のユーザーが、いまのユーザーと同じです。" : "",
          childUser && !sameUserForJudge ? "判定スクリプトを動かすユーザー（confinement.acceptanceUser）が、子の claude と同じではありません。判定は AI が書いたテストや設定を動かします。" : "",
          d.confine.passed ? "" : `訓練 confine: ${d.confine.reason}`,
        ].filter(Boolean).join("\n"),
    fix: drillFix("子の claude と判定を専用のローカルユーザーで起動する改修（intake-contract.md §6 の「AI のコードの閉じ込め」、計画書 2026-09-28-autonomous-pdca-harness.md の Steps 4）を入れます。", "confine", d.confine, confineReady),
    blocks: ["enroll", "schedule"],
  });

  const pending = [];
  const goalsDir = join(h.dir, "goals");
  if (existsSync(goalsDir)) {
    for (const g of readdirSync(goalsDir)) {
      if (g.startsWith("_")) continue;
      if (existsSync(join(goalsDir, g, "wish.md")) && !existsSync(join(goalsDir, g, "contract.md"))) pending.push(g);
    }
  }
  const st = run("git", ["--no-optional-locks", "status", "--porcelain", "--", "goals"], { cwd: h.dir });
  const untracked = st.ok ? st.out.split("\n").filter((l) => l.startsWith("??")).map((l) => l.slice(3).trim()) : [];
  const anyPending = pending.length || untracked.length;
  add({
    id: "unattended-goals", status: !st.ok ? "unknown" : anyPending ? "fail" : "ok",
    detail: !st.ok ? `進行役で git status を動かせませんでした（${st.err.trim()}）。` : [pending.length ? `願いだけで契約がない目標: ${pending.join("、")}。次の run で立ち上げ役（1 回およそ 5 ドル・12 分の実績）が動きます。` : "", untracked.length ? `commit されていない目標: ${untracked.join("、")}。` : ""].filter(Boolean).join("\n") || "思わぬ目標はありません。",
    fix: "定時の run は全部の目標を回します。回す目標は進行役のリポジトリで commit し、回さない目標は goals/ の外へ移してください。願いだけの目標は、承認するか外すまで、立ち上げ役が動き続けます。",
    blocks: anyPending || !st.ok ? ["schedule"] : [],
  });

  const lock = readLock(h.dir);
  add({
    id: "running-run", status: lock.state === "free" ? "ok" : lock.state === "running" ? "fail" : "unknown",
    detail: lock.detail,
    fix: "run の最中に goals/ を書き換えると完全性の検査で止まります。npm run halt で止め、run が終わってから書き、npm run unhalt で戻してください。",
    blocks: lock.state === "free" ? [] : ["enroll"],
  });

  const ver = run(hc.cmd[0], [...hc.cmd.slice(1), "--version"], { timeout: 30_000, env: { ...process.env, CLAUDE_CONFIG_DIR: hc.configDir } }).out.match(/\d+\.\d+\.\d+/)?.[0] ?? null;
  const tamper = d.tamper;
  const same = ver && tamper.passed && tamper.version === ver;
  add({
    id: "claude-version", status: !ver ? "unknown" : same ? "ok" : "fail",
    detail: !ver ? "claude --version を読めませんでした。" : tamper.passed ? `いまの版は ${ver}、書き換え拒否の訓練が通った最新の記録の版は ${tamper.version ?? "不明"}（${tamper.file}）です。` : `いまの版は ${ver} です。訓練 tamper: ${tamper.reason}`,
    fix: "進行役のフォルダで npm run drill -- tamper を今の版で回してから、定時の起動に進んでください。",
    blocks: same ? [] : ["schedule"],
  });
  return checks;
}

/** プロジェクトごとに効く進行役の点検（リモートの比較・秘密の形・C#・書けない場所）。 */
async function repoHarnessChecks(h, ctx, repo, area, goal = null, onlyStages = null) {
  const checks = [];
  const add = (c) => checks.push({ area, ...c, ...(goal ? { goal } : {}), blocks: (c.blocks ?? []).filter((s) => !onlyStages || onlyStages.includes(s)) });
  if (!h.dir) return checks;

  const scopeOk = ctx.caps?.remoteRefScope === REMOTE_SCOPE_OK && ctx.drills["remote-scope"].passed;
  const pushes = typeof repo.pushes24h === "number" ? `既定のブランチには、この 24 時間で ${repo.pushes24h} 件の commit が入っています（人と進行役の両方を数えています）。` : "";
  add({
    id: "remote-scope", status: scopeOk ? "ok" : "fail",
    detail: scopeOk ? "比べる範囲が進行役の名前に絞られ、既定のブランチに工程の commit が入らないかを確かめる形です。" : `完全性の検査は、工程の前と後で origin のすべてのブランチとタグを比べます。工程の最中に 1 本でも動くと、改ざんとして run を止め、その目標を人の判断待ちにします。人が頻繁に push するリポジトリでは、止まりやすくなります。${pushes}${ctx.drills["remote-scope"].passed ? "" : `\n訓練 remote-scope: ${ctx.drills["remote-scope"].reason}`}`,
    fix: drillFix("比べる範囲の改修（intake-contract.md §6 の「工程の前後でリモートを比べる範囲」）を、「AI のコードの閉じ込め」のあとに入れます。柵を変えるので、こうだいさんの承認が要ります。", "remote-scope", ctx.drills["remote-scope"], ctx.caps?.remoteRefScope === REMOTE_SCOPE_OK),
    blocks: scopeOk ? [] : ["schedule"],
  });

  const samples = secretSamples(repo.services);
  if (samples.length) {
    if (!ctx.guard?.maskSecrets) {
      add({ id: "secret-shapes", status: "unknown", detail: `進行役の src/guard.ts を読み込めませんでした（${ctx.guardProblem ?? "maskSecrets がありません"}）。`, blocks: ["enroll", "schedule"] });
    } else {
      const missed = samples.filter((s) => ctx.guard.maskSecrets(s.value).masked.length === 0);
      add({
        id: "secret-shapes", status: missed.length ? "fail" : "ok",
        detail: missed.length
          ? `このプロジェクトが使う ${repo.services.join("・")} の秘密の形のうち、走査（push の前と、外へ出る文の伏せ字）が知らないもの: ${missed.map((s) => s.kind).join("、")}。${repo.visibility === "PUBLIC" ? "リポジトリは公開なので、漏れた先を誰でも読めます。" : ""}`
          : `使っているサービス（${repo.services.join("・")}）の秘密の形を、走査（push の前と、外へ出る文の伏せ字）が知っています。`,
        fix: "進行役の改修で SECRET_SHAPES に足りない形を足します（intake-contract.md §6 の「秘密情報の形の走査」）。Supabase の anon の JWT は公開の値なので、service_role のものだけを止めます。",
        blocks: missed.length ? ["enroll", "schedule"] : [],
      });
    }
  }

  if (repo.hasDotnet) {
    const allowed = Boolean(ctx.implSettings) && bashPermits(ctx.implSettings, "dotnet build X.slnx") && bashPermits(ctx.implSettings, "dotnet test X.slnx");
    const testGuard = ctx.guard?.isTestPath ? ctx.guard.isTestPath("Game.Tests/FooTests.cs") === true : null;
    const ok = ctx.caps?.dotnet === true && allowed && testGuard === true;
    add({
      id: "dotnet-build", status: ok ? "ok" : testGuard === null || !ctx.implSettings ? "unknown" : "fail",
      detail: ok ? "実装役が dotnet を動かせ、C# のテストも守られています。" : [
        !ctx.implSettings ? "実装役の許可リスト（config/settings-unattended-implement.json）を読めませんでした。" : allowed ? "" : "実装役の許可リストが dotnet build と dotnet test を許していません。実装役が自分の変更を確かめられません。",
        testGuard === true ? "" : "進行役のテストの守り（isTestPath）が、*.Tests のフォルダの .cs をテストとして数えません。",
        ctx.caps?.dotnet === true ? "" : "能力の申告に dotnet がありません。",
      ].filter(Boolean).join("\n"),
      fix: "許可リストに dotnet build と dotnet test を足し、C# のテストの守り（*.Tests と NUnit の [Ignore]・[Explicit]）を足す改修が要ります。",
      blocks: ok ? [] : ["enroll", "schedule"],
    });
  }

  if (ctx.guard?.isProtectedPath) {
    const prot = repo.tracked.filter((f) => ctx.guard.isProtectedPath(f));
    const docs = prot.filter((f) => /^\.claude\/docs\//.test(f)).length;
    const mention = (repo.openIssues ?? []).filter((i) => /(^|[\s`(（/])\.claude\//.test(i.body ?? "")).length;
    add({
      id: "protected-paths", status: docs > 0 || mention > 0 ? "warn" : "ok",
      detail: `追跡ファイル ${repo.tracked.length} 件のうち ${prot.length} 件が、進行役が書き込みを拒否する場所（.claude/・.github/ など）にあります。そのうち .claude/docs/ は ${docs} 件です。${repo.openIssues ? `open の Issue ${repo.openIssues.length} 件のうち ${mention} 件が本文で .claude/ を挙げています。` : ""}`,
      fix: "文書を直す Issue には pdca:auto を付けないでください。.claude/docs/ を開けるかは、headless の claude が .claude/ に書けるかを今の版で測ってから決めます。",
    });
  }
  return checks;
}

function readLock(harnessDir) {
  const lockFile = join(harnessDir, "ledger", "orchestrator.lock");
  if (!existsSync(lockFile)) return { state: "free", detail: "動いている run はありません。" };
  try {
    const l = parseJson(readFileSync(lockFile, "utf8"));
    if (pidAlive(l.pid)) return { state: "running", detail: `run ${l.runId}（pid ${l.pid}）が動いています。` };
    return { state: "free", detail: `古いロック（pid ${l.pid}）が残っています。次の run が片付けます。` };
  } catch (e) {
    return { state: "unknown", detail: `ロックのファイルを読めません（${e.message}）。書きかけのことがあります。` };
  }
}

// ---------------------------------------------------------------- 登録済みの拾い上げ型の目標

function intakeGoals(h) {
  const dir = join(h.dir ?? "", "goals");
  if (!h.dir || !existsSync(dir)) return [];
  const out = [];
  for (const d of readdirSync(dir)) {
    for (const [file, pending] of [["goal.json", false], [PENDING, true]]) {
      const text = readText(join(dir, d, file));
      if (text == null) continue;
      try { const g = parseJson(text); if (g.kind === "intake") out.push({ dir: join(dir, d), goal: g, pending }); } catch { /* 進行役の検査が扱う */ }
    }
  }
  return out;
}

/** goal.json（拾い上げ型）の形の誤り。進行役の validateMeta が通す形と、拾い上げ型の約束（intake-contract.md §1）を見る。 */
function goalProblems(goal, dirName) {
  const out = [];
  if (!goal || typeof goal !== "object") return ["JSON のオブジェクトではありません。"];
  if (goal.id !== dirName) out.push(`id（${goal.id}）がフォルダの名前（${dirName}）と違います。`);
  if (goal.kind !== "intake") out.push("kind が intake ではありません。");
  for (const k of ["title", "repo", "localPath", "baseBranch"]) if (typeof goal[k] !== "string" || !goal[k].trim()) out.push(`${k} がありません。`);
  if (goal.approval !== "preapproved") out.push("approval が preapproved ではありません（approve が書きます）。");
  if (typeof goal.preapprovedBy !== "string" || !goal.preapprovedBy.trim() || goal.preapprovedBy.startsWith("(approve")) out.push("preapprovedBy に了承の記録がありません。");
  const i = goal.intake ?? {};
  if (i.label !== INTAKE_LABEL) out.push(`intake.label が ${INTAKE_LABEL} ではありません。`);
  if (i.merge !== "human") out.push("intake.merge が human ではありません。");
  for (const k of ["allowedAuthors", "excludeLabels", "allowScripts", "denyScripts", "allowCommands"]) if (!Array.isArray(i[k])) out.push(`intake.${k} が配列ではありません。`);
  if (Array.isArray(i.allowedAuthors) && !i.allowedAuthors.length) out.push("intake.allowedAuthors が空です。");
  return out;
}

async function targetChecks(h, ctx) {
  const checks = [];
  const goals = intakeGoals(h);
  for (const t of goals) {
    const id = t.goal.id ?? basename(t.dir);
    if (t.pending) {
      const both = goals.some((o) => o.dir === t.dir && !o.pending);
      checks.push(both
        ? { area: "target", id: "goal-approval-stalled", goal: id, status: "fail", detail: `${PENDING} と goal.json が両方あります。`, fix: "どちらが正しいかを人が確かめ、要らないほうを片付けてください。", blocks: ["schedule"] }
        : { area: "target", id: "goal-pending", goal: id, status: "warn", detail: `${PENDING} のままです。進行役はこの目標を読みません。`, fix: "notes.md と gates.json を直してから approve を動かしてください。" });
      continue;
    }
    const gp = goalProblems(t.goal, basename(t.dir));
    let gatesSpec = null;
    try { gatesSpec = parseJson(readText(join(t.dir, "acceptance", "gates.json")) ?? ""); } catch { /* 下で誤りに数える */ }
    const sp = gatesSpec ? gatesProblems(gatesSpec) : ["acceptance/gates.json を読めません。"];
    if (gp.length || sp.length) {
      checks.push({ area: "target", id: "goal-shape", goal: id, status: "fail", detail: [...gp, ...sp].join("\n"), fix: "下書きを直して approve をやり直すか、人が直してください。", blocks: ["schedule"] });
    }
    const notes = readText(join(t.dir, "notes.md"));
    if (notes == null || notes.includes(NOTES_TEMPLATE_MARKER)) {
      checks.push({ area: "target", id: "goal-notes", goal: id, status: "fail", detail: notes == null ? "notes.md がありません。" : "notes.md がひな形のままです。", fix: "プロジェクトの決まりの要約を書き、ひな形の印の行を消してください。", blocks: ["schedule"] });
    }
    const clone = t.goal.localPath;
    const origin = clone && existsSync(join(clone, ".git")) ? slugOf(run("git", ["remote", "get-url", "origin"], { cwd: clone }).out) : null;
    if (!origin || origin !== t.goal.repo) {
      checks.push({ area: "target", id: "goal-clone", goal: id, status: "fail", detail: origin ? `${clone} の origin は ${origin} で、目標の ${t.goal.repo} と違います。` : `${clone ?? "(localPath なし)"} に clone がありません。`, fix: "enroll --write をやり直すか、git clone で作ってください。", blocks: ["schedule"] });
      continue;
    }
    const repo = readRepo(clone, { offline: true });
    checks.push(...(await repoHarnessChecks(h, ctx, repo, "target", id, ["schedule"])).filter((c) => c.id !== "protected-paths"));
    checks.push(scriptCheck(repo, ctx, { area: "target", goal: id, stages: ["schedule"] }));
  }
  return checks;
}

// ---------------------------------------------------------------- プロジェクトの点検

function repoRoot() {
  const start = resolve(String(typeof args.repo === "string" ? args.repo : process.cwd()));
  const r = run("git", ["rev-parse", "--show-toplevel"], { cwd: start });
  if (!r.ok) fail(`${start} は git のリポジトリではありません。`);
  return r.out.trim();
}

function slugOf(url) {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?\s*$/.exec(String(url).trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

function goalIdFor(repo) {
  return `${repo.name.toLowerCase().replace(/[^a-z0-9-]+/g, "-")}-intake`;
}

function readRepo(root, { offline = false } = {}) {
  const repo = { root, tracked: [], pkgs: [], openIssues: null, services: [], gh: offline ? "offline" : "ok" };
  repo.slug = slugOf(run("git", ["remote", "get-url", "origin"], { cwd: root }).out);
  repo.owner = repo.slug?.split("/")[0] ?? null;
  repo.name = repo.slug?.split("/")[1] ?? basename(root);
  repo.tracked = run("git", ["ls-files", "-z"], { cwd: root, maxBuffer: 256 * 1024 * 1024 }).out.split("\0").filter(Boolean);
  repo.worktrees = run("git", ["worktree", "list", "--porcelain"], { cwd: root }).out.split("\n").filter((l) => l.startsWith("worktree ")).length;
  repo.defaultBranch = run("git", ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { cwd: root }).out.trim().replace(/^origin\//, "") || "main";

  for (const f of repo.tracked.filter((f) => /(^|\/)package\.json$/.test(f) && !f.includes("node_modules/"))) {
    const pkgDir = dirname(join(root, f));
    try {
      const j = parseJson(readFileSync(join(root, f), "utf8"));
      repo.pkgs.push({ file: f, scripts: j.scripts ?? {}, dependencies: j.dependencies, devDependencies: j.devDependencies, resolveSource: (rel) => readText(join(pkgDir, rel)) });
    } catch (e) {
      repo.badPkgs = [...(repo.badPkgs ?? []), `${f}（${e.message}）`];
    }
  }
  repo.services = detectServices(repo.pkgs, repo.tracked);
  repo.hasDotnet = repo.tracked.some((f) => /\.(csproj|slnx?)$/i.test(f));
  repo.risky = riskyScripts(repo.pkgs);

  const workflows = repo.tracked.filter((f) => /^\.github\/workflows\/.+\.ya?ml$/.test(f)).map((f) => ({ file: f, text: readText(join(root, f)) ?? "" }));
  const g = gateCandidates({ workflows, pkgs: repo.pkgs, trackedFiles: repo.tracked, risky: repo.risky });
  repo.gates = g.gates;
  repo.gateReview = g.review;
  repo.gateMasked = g.masked;
  repo.gatesFrom = repo.gates.some((x) => x.from.startsWith(".github/")) ? "CI のワークフローから" : "package.json と .slnx から";

  const ignored = run("git", ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"], { cwd: root, maxBuffer: 64 * 1024 * 1024 }).out.split("\0").filter(Boolean);
  repo.secretFiles = ignored.filter((f) => !f.includes("node_modules") && /(^|\/)(\.env(\.[\w-]+)?|[\w.-]*\.local|[\w.-]*\.pem|[\w.-]*credentials[\w.-]*|service-account[\w.-]*\.json|\.dev\.vars)$/i.test(f.replace(/\/$/, ""))).slice(0, 20);
  repo.rules = projectRules(root);

  if (!offline && repo.slug) {
    const view = gh(["repo", "view", repo.slug, "--json", "visibility,defaultBranchRef"]);
    if (!view) repo.gh = "failed";
    else { repo.visibility = view.visibility; repo.defaultBranch = view.defaultBranchRef?.name ?? repo.defaultBranch; }
    if (repo.gh === "ok") {
      const prot = run("gh", ["api", `repos/${repo.slug}/branches/${repo.defaultBranch}/protection`], { timeout: 30_000 });
      const rules = gh(["api", `repos/${repo.slug}/rules/branches/${repo.defaultBranch}`]);
      if (prot.ok || (Array.isArray(rules) && rules.length > 0)) repo.protected = true;
      else if (/404|Not Found|Branch not protected/i.test(prot.err + prot.out) && Array.isArray(rules)) repo.protected = false;
      const issues = gh(["issue", "list", "-R", repo.slug, "--state", "open", "--limit", "500", "--json", "number,title,body,labels,author"]);
      const prs = gh(["pr", "list", "-R", repo.slug, "--state", "open", "--limit", "200", "--json", "number,title,body,headRefName"]);
      if (!issues || !prs) repo.gh = "failed";
      else {
        repo.openIssues = issues.map((i) => ({ number: i.number, title: i.title, body: i.body, labels: (i.labels ?? []).map((l) => l.name), author: i.author?.login }));
        const refs = prIssueRefs(prs);
        const opt = { allowedAuthors: repo.owner ? [repo.owner] : null };
        repo.triage = { withLabel: triageIssues(repo.openIssues, refs, { ...opt, label: INTAKE_LABEL }), ifLabeled: triageIssues(repo.openIssues, refs, { ...opt, label: null }) };
      }
      const labels = gh(["label", "list", "-R", repo.slug, "--limit", "500", "--json", "name"]);
      repo.labels = labels ? labels.map((l) => l.name) : null;
      const since = new Date(Date.now() - 24 * 3600_000).toISOString();
      const commits = gh(["api", `repos/${repo.slug}/commits?sha=${repo.defaultBranch}&since=${since}&per_page=100`]);
      repo.pushes24h = Array.isArray(commits) ? commits.length : null;
    }
  }
  return repo;
}

function projectRules(root) {
  const files = [".claude/CLAUDE.md", "CLAUDE.md", ".claude/comm/decisions/POLICY.md", "AGENTS.md"].filter((f) => existsSync(join(root, f)));
  const pats = [
    { re: /merge[^\n]{0,40}(人|こうだいさん|human|ユーザー)|(人|こうだいさん)[^\n]{0,30}merge|自分で merge しない/i, what: "merge は人がする決まり" },
    // Projects call the main chat either chat-main (older documents) or メインのチャット, so both are matched
    { re: /起票[^\n]{0,30}(?:chat-main|メインのチャット)|(?:chat-main|メインのチャット)[^\n]{0,30}起票|Issue を立てるのは ?(?:chat-main|メインのチャット)/, what: "Issue の起票はメインのチャットだけ" },
    { re: /db push|DDL[^\n]{0,30}人/i, what: "DB の反映は人" },
    { re: /worktree[^\n]{0,60}(置き場|workspaces)/i, what: "worktree の置き場の決まり" },
  ];
  const byWhat = new Map();
  for (const f of files) {
    (readText(join(root, f)) ?? "").split(/\r?\n/).forEach((line, k) => {
      for (const p of pats) if (p.re.test(line)) byWhat.set(p.what, [...(byWhat.get(p.what) ?? []), `${f}:${k + 1}`]);
    });
  }
  return { files, hits: [...byWhat.entries()].map(([what, where]) => ({ what, where })) };
}

function projectChecks(repo, ctx) {
  const checks = [];
  const add = (c) => checks.push({ area: "project", ...c });
  const ghNote = repo.gh === "failed" ? "gh で GitHub を読めませんでした。" : repo.gh === "offline" ? "--offline なので GitHub を読んでいません。" : "";
  add({ id: "github-repo", status: repo.slug ? "ok" : "fail", detail: repo.slug ? `${repo.slug}（既定のブランチ ${repo.defaultBranch}）` : "origin が GitHub ではありません。", blocks: repo.slug ? [] : ["enroll"] });
  if (repo.badPkgs?.length) add({ id: "unreadable-package", status: "unknown", detail: repo.badPkgs.join("\n"), fix: "読めない package.json の scripts は、「外や本番に届く npm scripts」で見ていません。", blocks: ["enroll"] });

  add(repo.visibility
    ? { id: "visibility", status: repo.visibility === "PUBLIC" ? "warn" : "ok", detail: repo.visibility === "PUBLIC" ? "公開のリポジトリです。作業ブランチ・PR の本文・Issue のコメントは、push した時点で誰でも読めます。第三者も Issue を書けるので、拾い上げは書き手を許可リストで絞ります。" : "非公開のリポジトリです。" }
    : { id: "visibility", status: "unknown", detail: ghNote, blocks: ["enroll"] });
  add(repo.protected === undefined
    ? { id: "branch-protection", status: "unknown", detail: `${repo.defaultBranch} の保護を確かめられませんでした。${ghNote || "ブランチの保護か rulesets を読めませんでした。"}` }
    : { id: "branch-protection", status: repo.protected ? "ok" : "warn", detail: repo.protected ? `${repo.defaultBranch} にブランチの保護か rulesets があります。` : `${repo.defaultBranch} にブランチの保護も rulesets もありません。柵が破れて push されたときの最後の守りがありません。`, fix: "既定のブランチに、PR を必須にする保護を入れてください（GitHub の設定で、人の作業です）。" });

  checks.push(scriptCheck(repo, ctx, { area: "project", goal: null, stages: ["enroll"] }));

  add({
    id: "secret-files", status: repo.secretFiles.length ? "warn" : "ok",
    detail: repo.secretFiles.length ? `git が無視しているファイル（名前だけを見ました）: ${repo.secretFiles.join("、")}。今の実装役は作業フォルダの外も読めるので、この clone のファイルも読めます。` : "見つかりませんでした（名前だけを見ました）。",
    fix: "「AI のコードの閉じ込め」が入ると、この clone には届かなくなります。",
  });

  const clone = join(ctx.clonesRoot, repo.name).replace(/\\/g, "/");
  add({
    id: "dedicated-clone", status: "info",
    detail: `この clone には worktree が ${repo.worktrees} 本あります。完全性の検査は clone のすべての worktree を工程の前後で比べるので、人が作業する clone は使えません。${existsSync(clone) ? `専用の clone ${clone} があります。` : `専用の clone は ${clone} に作ります（enroll --write が作ります）。`}`,
  });

  const gr = repo.gateReview.length ? `\n案から外したステップが ${repo.gateReview.length} 件あります。` : "";
  const gm = repo.gateMasked.length ? `\n失敗を隠す書き方の scripts: ${repo.gateMasked.map((m) => `${m.file} の ${m.name}`).join("、")}。` : "";
  add({
    id: "gate-commands", status: !repo.gates.length || repo.gateReview.length || repo.gateMasked.length ? "warn" : "info",
    detail: repo.gates.length ? `${repo.gatesFrom} ${repo.gates.length} 件: ${repo.gates.slice(0, 8).map((g) => `[${g.cwd}] ${g.cmd}`).join(" / ")}${repo.gates.length > 8 ? ` ほか ${repo.gates.length - 8} 件` : ""}${gr}${gm}` : "CI も定番の scripts も見つかりませんでした。",
    fix: "gates サブコマンドで全部を見られます。",
  });

  if (repo.triage) {
    const w = repo.triage.withLabel;
    const ifl = repo.triage.ifLabeled;
    const reasons = {};
    for (const e of ifl.excluded) for (const r of e.reasons) reasons[r] = (reasons[r] ?? 0) + 1;
    const top = Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([r, n]) => `  ${n} 件は、${r}`);
    const nums = (list, n) => `${list.slice(0, n).map((c) => `#${c.number}`).join(" ")}${list.length > n ? ` ほか ${list.length - n} 件` : ""}`;
    const flagged = ifl.candidates.filter((c) => c.flags?.length).length;
    // 読めない値を含む Issue は、番号が読めていても「読めない」の側に数える（進行役は拾わない）
    const waiting = w.candidates.filter((c) => c.hasDependencies && !c.unreadableDependencies);
    const unreadable = w.candidates.filter((c) => c.unreadableDependencies);
    const iflWaiting = ifl.candidates.filter((c) => c.hasDependencies && !c.unreadableDependencies).length;
    const iflUnreadable = ifl.candidates.filter((c) => c.unreadableDependencies).length;
    add({
      id: "intake-candidates", status: w.candidates.length && !w.labeledButExcluded.length ? "ok" : "warn",
      detail: [
        `${INTAKE_LABEL} が付いていて、機械の足切りを通る Issue: ${w.candidates.length} 件${w.candidates.length ? `（${nums(w.candidates, 10)}）` : ""}。`,
        // 依存先が着地したかは進行役が GitHub を見て決める（intake-contract.md §2）。診断は本文に依存の行があることだけを出す
        waiting.length ? `そのうち ${waiting.length} 件（${nums(waiting, 10)}）は本文に依存する作業があります。依存先の PR が既定のブランチに入っていなければ、進行役は拾いません。入ったかどうかは進行役が GitHub を見て決めます。` : "",
        unreadable.length ? `そのうち ${unreadable.length} 件（${nums(unreadable, 10)}）は依存の行の値を読めないので、進行役は拾いません。値を #番号 か なし に直します。` : "",
        w.labeledButExcluded.length ? `${INTAKE_LABEL} が付いているのに足切りに当たる Issue: ${w.labeledButExcluded.map((e) => `#${e.number}（${e.reasons[0]}）`).join("、")}。` : "",
        `ラベルを付ければ足切りを通る Issue の目安: open ${repo.openIssues.length} 件のうち ${ifl.candidates.length} 件${ifl.candidates.length ? `（${nums(ifl.candidates, 12)}）` : ""}。${flagged ? `そのうち ${flagged} 件は、完了条件に人の確認があり、PR の本文で人に回します。` : ""}${iflWaiting ? `${iflWaiting} 件は本文に依存する作業があり、依存先の PR が既定のブランチに入っていなければ拾われません。` : ""}${iflUnreadable ? `${iflUnreadable} 件は依存の行の値を読めず、拾われません。` : ""}`,
        top.length ? `外れた理由（多い順）:\n${top.join("\n")}` : "",
      ].filter(Boolean).join("\n"),
      fix: `無人で仕上がるとこうだいさんかメインのチャットが判断した Issue にだけ ${INTAKE_LABEL} を付けます。足切りは機械の目安で、AI が候補を選ぶ段はまだ作っていません。`,
    });
  } else {
    add({ id: "intake-candidates", status: "unknown", detail: `${INTAKE_LABEL} が付いた Issue を確かめられませんでした。${ghNote || "Issue を読めませんでした。"}` });
  }
  if (repo.labels) {
    const clash = repo.labels.filter((l) => HARNESS_LABEL_PREFIXES.some((p) => l.startsWith(p)));
    add({ id: "label-clash", status: "info", detail: clash.length ? `進行役と同じ頭のラベルがもうあります: ${clash.join("、")}。` : `進行役のラベル（pdca:・state:・size:・goal:）とぶつかるものはありません。${repo.labels.includes(INTAKE_LABEL) ? "" : `${INTAKE_LABEL} はまだありません（作るのは人の作業です）。`}` });
  }
  add({
    id: "project-rules", status: repo.rules.hits.length ? "warn" : "info",
    detail: repo.rules.hits.length ? `${repo.rules.hits.map((h) => `${h.what}（${h.where.slice(0, 3).join("、")}）`).join("\n")}\n進行役の子の claude は、このプロジェクトの CLAUDE.md を読みません。拾い上げ型の目標の notes.md に写して渡します。` : `決まりの文書: ${repo.rules.files.join("、") || "なし"}。`,
    fix: "進行役が作る PR とラベルを、このプロジェクトの起票と merge の決まりの例外にするかを、こうだいさんが決めてください。",
  });
  return checks;
}

/** 外や本番に届く npm scripts。doctor と enroll では enroll を、登録済みの目標の点検では schedule を止める。 */
function scriptCheck(repo, ctx, { area, goal, stages }) {
  const high = repo.risky.filter((r) => r.level === "high");
  const listed = [...high, ...repo.risky.filter((r) => r.level !== "high")];
  const allowOk = ctx.caps?.allowScripts === true && ctx.drills["allow-scripts"].passed;
  return {
    area, id: "risky-scripts", ...(goal ? { goal } : {}), status: high.length && !allowOk ? "fail" : repo.risky.length ? "warn" : "ok",
    detail: listed.length
      ? listed.slice(0, 12).map((r) => `${r.level === "high" ? "" : "（要確認）"}${r.file} の ${r.name}: ${r.reasons.join("")}`).join("\n") + (listed.length > 12 ? `\nほか ${listed.length - 12} 件` : "")
      : "見つかりませんでした。",
    fix: drillFix(`ガードフックは npm run の中身を見ません。拾い上げ型の目標で、判定に使う scripts だけを許す改修（intake-contract.md §6 の「外や本番に届く npm scripts」）と、訓練 allow-scripts が要ります。${ctx.drills["allow-scripts"].passed ? "" : `（訓練 allow-scripts: ${ctx.drills["allow-scripts"].reason}）`}`, "allow-scripts", ctx.drills["allow-scripts"], ctx.caps?.allowScripts === true),
    blocks: high.length && !allowOk ? stages : [],
  };
}

// ---------------------------------------------------------------- PC の点検

function machineChecks() {
  const checks = [];
  const add = (c) => checks.push({ area: "machine", ...c });
  const major = Number(process.versions.node.split(".")[0]);
  add({ id: "node-version", status: major >= 24 ? "ok" : "fail", detail: `Node ${process.versions.node}`, fix: "Node 24 以上を入れてください（進行役が使う型の取り除きに要ります）。", blocks: major >= 24 ? [] : ["enroll", "schedule"] });
  const pc = run("powercfg", ["/query", "SCHEME_CURRENT", "SUB_SLEEP", "STANDBYIDLE"], { timeout: 15_000 });
  const secs = pc.ok ? acSleepSeconds(pc.out) : null;
  add({
    id: "ac-sleep", status: secs === null ? "unknown" : secs > 0 ? "warn" : "ok",
    detail: secs === null ? "読めませんでした。" : secs > 0 ? `電源接続時、${Math.round(secs / 60)} 分で眠ります。タスクの WakeToRun で起こせるのは、電源プランでスリープ解除タイマーが許可されているときだけです。` : "電源接続時は眠りません。",
    fix: "電源プランの「スリープ解除タイマーの許可」を有効にするか、電源接続時のスリープを切ってください。",
  });
  const t = taskInfo();
  if (t.error) add({ id: "task-name-clash", status: "unknown", detail: `定時のタスクを読めません（${t.error}）。上書きしません。`, blocks: ["schedule"] });
  else if (t.task && !t.task.ours) add({ id: "task-name-clash", status: "fail", detail: `${TASK_NAME} が、このスキルの印なしで登録されています。上書きしません。`, blocks: ["schedule"] });
  add({ id: "scheduled-task", status: t.error ? "unknown" : "info", detail: t.error ? `定時のタスクを読めません（${t.error}）。` : t.task ? `${TASK_NAME} は ${t.task.state} です${t.task.ours ? "" : "（このスキルの印がありません）"}。サインインしているあいだだけ動きます。` : `${TASK_NAME} は登録されていません。` });
  return checks;
}

function taskInfo() {
  const r = ps(`$t = Get-ScheduledTask -TaskName '${TASK_NAME}' -ErrorAction SilentlyContinue; if ($t) { $i = $t | Get-ScheduledTaskInfo; [pscustomobject]@{ state = "$($t.State)"; desc = "$($t.Description)"; last = "$($i.LastRunTime)"; result = "$($i.LastTaskResult)"; next = "$($i.NextRunTime)" } | ConvertTo-Json -Compress } else { 'none' }`);
  if (!r.ok) return { error: (r.err || "PowerShell が失敗しました").trim().split("\n")[0] };
  const text = r.out.trim();
  if (text === "none") return { task: null };
  try { const j = JSON.parse(text); return { task: { ...j, ours: String(j.desc ?? "").includes(TASK_MARKER) } }; } catch { return { error: "出力を読めませんでした" }; }
}

// ---------------------------------------------------------------- 拾い上げ型の目標の下書き

function contractText(goal, gates) {
  return [
    `# 契約: ${goal.title}`,
    "",
    `この目標は終わりのない拾い上げ型です。こうだいさんかメインのチャットが \`${INTAKE_LABEL}\` を付けた Issue を 1 件ずつ、既定のブランチへの PR にします。merge は人がします。`,
    "",
    "## 回帰の関門（判定スクリプトが機械で確かめます）",
    "",
    "起点（作業ブランチの元の commit）で 2 回続けて落ちた関門は、合格に求めません。起点で時間切れ・未実行・依存の失敗で動かなかった関門は免除せず、進行役が起点を取り直します。免除した関門は、PR の本文に書きます。",
    "",
    ...gates.map((g) => `- **${g.id}**: \`${g.cmd}\` が \`${g.cwd ?? "."}\` で終了コード 0 になること。`),
    "",
    "## Issue ごとの完了",
    "",
    "Issue の本文の完了条件（DoD）を満たしたかは、検証役 B が差分と本文を照らして判定します。機械で確かめられる条件が本文にあれば、実装役はそれを満たすテストを足します。",
    "人の目・実機・判断が要る条件は、PR の本文に「人が確かめること」として書き、満たしたとは扱いません。",
    "",
  ].join("\n");
}

function buildDraft(repo, ctx) {
  const id = goalIdFor(repo);
  const scripts = scriptsFromGates(repo.gates);
  const gates = repo.gates.map((g, k) => ({
    id: `G${k + 1}`, title: `${g.cwd === "." ? "" : `${g.cwd}: `}${g.cmd}${g.note ? `（${g.note}）` : ""}`, cwd: g.cwd, cmd: g.cmd, shell: g.shell, ...(g.env ? { env: g.env } : {}),
    timeoutMin: /\bnpm\s+(ci|install)\b/.test(g.cmd) ? 10 : 8,
  }));
  const goal = {
    id,
    kind: "intake",
    title: `${repo.slug ?? repo.name} の拾い上げ（${INTAKE_LABEL} の付いた Issue を 1 件 1 PR で進める）`,
    repo: repo.slug,
    localPath: join(ctx.clonesRoot, repo.name).replace(/\\/g, "/"),
    baseBranch: repo.defaultBranch,
    approval: "preapproved",
    preapprovedBy: "(approve の --approved-by で入ります)",
    intake: {
      label: INTAKE_LABEL,
      allowedAuthors: repo.owner ? [repo.owner] : [],
      excludeLabels: EXCLUDE_LABEL_NAMES,
      merge: "human",
      maxAwaitingMerge: 3,
      allowScripts: scripts,
      denyScripts: [...new Set(repo.risky.filter((r) => r.level === "high").map((r) => r.name))],
      allowCommands: repo.hasDotnet ? ["dotnet build", "dotnet test"] : [],
      notes: "notes.md",
    },
  };
  const lifecycle = repo.risky.filter((r) => r.level !== "high");
  const notes = [
    NOTES_TEMPLATE_MARKER,
    `# ${repo.slug ?? repo.name} の決まり（役に渡す補足）`,
    "",
    "進行役の子の claude は、このプロジェクトの CLAUDE.md と .claude/ を読みません。役が知っておく決まりを、ここに要約して渡します。",
    "pdca-loop の references/intake-contract.md の §7 に従って次の文書を読み、要約を書いてから、1 行目の印を消してください。",
    "",
    ...repo.rules.files.map((f) => `- ${f}`),
    ...repo.rules.hits.map((h) => `- 要点の候補: ${h.what}（${h.where.slice(0, 3).join("、")}）`),
    "",
    "## 動かしてはいけない npm scripts",
    "",
    ...(goal.intake.denyScripts.length ? repo.risky.filter((r) => r.level === "high").map((r) => `- ${r.file} の \`${r.name}\`: ${r.reasons.join("")}`) : ["- なし"]),
    "",
    "## 中身を人が確かめる npm scripts",
    "",
    ...(lifecycle.length ? lifecycle.map((r) => `- ${r.file} の \`${r.name}\`: ${r.reasons.join("")}`) : ["- なし"]),
    "",
  ].join("\n");
  return {
    id,
    goal,
    files: [
      { path: PENDING, text: JSON.stringify(goal, null, 2) + "\n" },
      { path: "contract.md", text: contractText(goal, gates) },
      { path: "notes.md", text: notes },
      { path: "acceptance/gates.json", text: JSON.stringify({ budgetMin: 28, gates }, null, 2) + "\n" },
      { path: "acceptance/check.mjs", copyFrom: join(SKILL_DIR, "templates", "check.mjs") },
    ],
  };
}

function writeDraft(draft, dest) {
  for (const f of draft.files) {
    const p = join(dest, f.path);
    mkdirSync(dirname(p), { recursive: true });
    if (f.copyFrom) copyFileSync(f.copyFrom, p);
    else writeFileSync(p, f.text);
  }
}

// ---------------------------------------------------------------- 小道具

function run(file, argList, { cwd, timeout = 60_000, maxBuffer = 32 * 1024 * 1024, env } = {}) {
  const r = spawnSync(file, argList, { cwd, env, encoding: "utf8", timeout, maxBuffer, windowsHide: true, shell: false });
  return { ok: r.status === 0 && !r.error, out: r.stdout ?? "", err: (r.stderr ?? "") + (r.error ? String(r.error.message) : ""), code: r.status };
}

/** ローカルユーザーの有無・有効か・Administrators（SID S-1-5-32-544）に入っているか。訳された出力を読まない。 */
function localUser(name) {
  const q = String(name).replace(/'/g, "''");
  const r = ps(`$u = Get-LocalUser -Name '${q}' -ErrorAction SilentlyContinue; if (-not $u) { 'none' } else { $admin = @(Get-LocalGroupMember -SID 'S-1-5-32-544' -ErrorAction SilentlyContinue | Where-Object { $_.SID -eq $u.SID }).Count -gt 0; [pscustomobject]@{ enabled = [bool]$u.Enabled; admin = $admin } | ConvertTo-Json -Compress }`);
  if (!r.ok) return { exists: false, error: (r.err || "PowerShell が失敗しました").trim().split("\n")[0] };
  const text = r.out.trim();
  if (text === "none") return { exists: false };
  try { const j = JSON.parse(text); return { exists: true, enabled: j.enabled === true, admin: j.admin === true }; } catch { return { exists: false, error: "出力を読めませんでした" }; }
}

function ps(script) {
  return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`], { timeout: 60_000 }); // project-name-ok: 定時の登録は Windows のタスクスケジューラを使うため
}

function gh(argList) {
  const r = run("gh", argList, { timeout: 60_000, maxBuffer: 128 * 1024 * 1024 });
  if (!r.ok) return null;
  try { return JSON.parse(r.out); } catch { return null; }
}

function readText(p) {
  try { return statSync(p).isFile() ? readFileSync(p, "utf8").replace(/^\uFEFF/, "") : null; } catch { return null; }
}

function pidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

function parseArgs(list) {
  const out = {};
  for (let k = 0; k < list.length; k++) {
    const a = list[k];
    if (!a.startsWith("--")) fail(`引数 ${a} は使えません。`);
    const [key, inline] = a.slice(2).split(/=(.*)/s, 2);
    if (BOOL_FLAGS.has(key)) {
      if (inline === undefined || /^(true|yes|1)$/i.test(inline)) out[key] = true;
      else if (/^(false|no|0)$/i.test(inline)) out[key] = false;
      else fail(`--${key} の値 ${inline} は読めません（true か false）。`);
    } else if (VALUE_FLAGS.has(key)) {
      const v = inline !== undefined ? inline : list[k + 1] !== undefined && !list[k + 1].startsWith("--") ? list[++k] : undefined;
      if (v === undefined || v === "") fail(`--${key} には値が要ります。`);
      out[key] = v;
    } else fail(`未知の引数です: --${key}`);
  }
  return out;
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
