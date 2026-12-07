#!/usr/bin/env node
// check.mjs — 拾い上げ型の目標で使う、プロジェクト共通の判定スクリプト（pdca-loop スキルのひな形）。
// 同じフォルダの gates.json に並べたコマンドを、アプリの作業フォルダで上から順に動かし、
// pdca-harness の判定の約束（docs/design.md §9）の形で結果を書きます。AI は呼びません。
//
//   node check.mjs --app <アプリの worktree> --out <結果の JSON>
//
// gates.json: { "budgetMin": 28, "gates": [ { "id": "G1", "title": "...", "cwd": "web", "cmd": "npm run build", "shell": "bash", "env": { "LC_ALL": "C" }, "timeoutMin": 8 } ] }
//  - shell が "bash" の関門は bash -c で動かします（CI の run: と同じ書き方のため）。ほかは OS の既定のシェルです。
//  - env は、その関門にだけ足す環境変数です（文字列の値だけ）。
//  - budgetMin は判定全体の持ち時間です。進行役の打ち切り（acceptanceTimeoutMin、既定 30 分）より短くします。
//    持ち時間を使い切ったら、残りの関門は動かさずに不合格として記録します。
//  - 関門を 1 つ終えるたびに結果の JSON を書き直すので、進行役に打ち切られても、そこまでの結果が残ります。
// 終了コード: 0 = すべて合格、1 = どれかが不合格、2 = 判定を始められなかった（引数・gates.json の誤り）。

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const TAIL_CHARS = 1200;
const IS_WIN = process.platform === "win32";

function arg(name) {
  const k = process.argv.indexOf(`--${name}`);
  return k > 0 ? process.argv[k + 1] : undefined;
}

function write(out, result) {
  if (out) writeFileSync(out, JSON.stringify(result, null, 2));
}

function broken(out, detail) {
  write(out, { pass: false, conditions: [{ id: "harness", pass: false, detail }] });
  process.exit(2);
}

const app = arg("app");
const out = arg("out");
if (!app || !out) {
  console.error("使い方: node check.mjs --app <アプリの worktree> --out <結果の JSON>");
  process.exit(2);
}

let spec;
try {
  spec = JSON.parse(readFileSync(join(HERE, "gates.json"), "utf8").replace(/^\uFEFF/, ""));
  if (!Array.isArray(spec.gates) || spec.gates.length === 0) throw new Error("gates が空です。");
} catch (e) {
  broken(out, `gates.json を読めません: ${e.message}`);
}

const appRoot = resolve(app);
const ids = new Set();
for (const g of spec.gates) {
  const id = String(g.id ?? "");
  const rel = relative(appRoot, resolve(appRoot, g.cwd ?? "."));
  const t = g.timeoutMin === undefined ? 10 : Number(g.timeoutMin);
  if (!/^G\d+$/.test(id) || ids.has(id) || typeof g.cmd !== "string" || !g.cmd.trim() || rel.startsWith("..") || isAbsolute(rel) || !Number.isFinite(t) || t <= 0) {
    broken(out, `gates.json の ${id || "(id なし)"} が正しくありません（id は G と番号で重ならない、cwd はアプリの中、cmd は必須、timeoutMin は正の数）。`);
  }
  ids.add(id);
}
const budgetMin = Number(spec.budgetMin ?? 28) > 0 ? Number(spec.budgetMin ?? 28) : 28;
const budgetMs = budgetMin * 60_000;
const started = Date.now();

function bashPath() {
  if (process.env.PDCA_BASH && existsSync(process.env.PDCA_BASH)) return process.env.PDCA_BASH;
  if (IS_WIN) for (const p of ["C:/Program Files/Git/bin/bash.exe", "C:/Program Files (x86)/Git/bin/bash.exe"]) if (existsSync(p)) return p;
  return "bash";
}

function decode(buf) {
  const utf8 = buf.toString("utf8");
  const bad = (utf8.match(/\uFFFD/g) ?? []).length;
  if (bad > 3 && IS_WIN) {
    try { return new TextDecoder("shift_jis").decode(buf); } catch { /* utf8 のまま */ }
  }
  return utf8;
}

function killTree(child) {
  if (!child.pid) return;
  if (IS_WIN) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  else try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
}

function runGate(g, cwd, timeoutMs) {
  return new Promise((done) => {
    const extra = g.env && typeof g.env === "object" ? Object.fromEntries(Object.entries(g.env).filter(([, v]) => typeof v === "string")) : {};
    const env = { ...process.env, CI: "1", FORCE_COLOR: "0", NO_COLOR: "1", ...extra };
    const child = g.shell === "bash"
      ? spawn(bashPath(), ["-c", g.cmd], { cwd, env, windowsHide: true, detached: !IS_WIN })
      : spawn(g.cmd, { cwd, env, shell: true, windowsHide: true, detached: !IS_WIN });
    const chunks = [];
    let size = 0;
    const keep = (b) => { chunks.push(b); size += b.length; while (size > 4 * 1024 * 1024 && chunks.length > 1) size -= chunks.shift().length; };
    child.stdout?.on("data", keep);
    child.stderr?.on("data", keep);
    let timedOut = false;
    let finished = false;
    const finish = (r) => { if (finished) return; finished = true; clearTimeout(timer); clearTimeout(grace); done(r); };
    let grace = null;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
      // 孫のプロセスが出力を握ったままだと close が来ないので、少し待って打ち切る
      grace = setTimeout(() => { child.stdout?.destroy(); child.stderr?.destroy(); finish({ code: null, timedOut, text: decode(Buffer.concat(chunks)) }); }, 5000);
    }, timeoutMs);
    child.on("error", (e) => finish({ code: null, timedOut, text: String(e.message) }));
    child.on("close", (code) => finish({ code, timedOut, text: decode(Buffer.concat(chunks)) }));
    // コマンド自身は終わったのに、孫が出力を握っていて close が来ないときは、5 秒待ってから終了コードで終える
    child.on("exit", (code) => {
      if (timedOut) return;
      setTimeout(() => {
        if (finished) return;
        killTree(child);
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish({ code, timedOut: false, lingering: true, text: decode(Buffer.concat(chunks)) });
      }, 5000).unref();
    });
  });
}

const INSTALL = /^\s*(npm\s+(ci|install)|pnpm\s+install|yarn(\s+install)?|dotnet\s+restore)\b/;

// bash の関門があるのに bash を動かせないなら、判定を始められない（終了コード 2）
if (spec.gates.some((g) => g.shell === "bash")) {
  const probe = spawnSync(bashPath(), ["-c", "exit 0"], { windowsHide: true, timeout: 30_000 });
  if (probe.status !== 0) broken(out, `bash を動かせません（${bashPath()}）。Git Bash を入れるか、環境変数 PDCA_BASH で bash.exe の場所を教えてください。`);
}

// status: pass = 通った、fail = 落ちた、timeout = 関門の上限で打ち切った、
// not-run = 判定全体の持ち時間で動かせなかったか、残り時間で打ち切った、blocked = 同じフォルダの依存の取得（npm ci など）が落ちたので動かしていない。
// 進行役は、起点で 2 回続けて fail だった関門だけを免除し、timeout・not-run・blocked は免除しない（intake-contract.md §4）。
const conditions = [];
const result = () => ({ pass: conditions.length === spec.gates.length && conditions.every((c) => c.pass), conditions });
const installFailed = new Map();
for (const g of spec.gates) {
  const id = String(g.id);
  const cwd = resolve(appRoot, g.cwd ?? ".");
  if (installFailed.has(cwd) && !INSTALL.test(g.cmd)) {
    conditions.push({ id, pass: false, status: "blocked", detail: `${g.title ?? g.cmd}: 同じフォルダの ${installFailed.get(cwd)} が落ちたので、動かしていません。` });
    write(out, result());
    continue;
  }
  const left = budgetMs - (Date.now() - started);
  if (left <= 0) {
    conditions.push({ id, pass: false, status: "not-run", detail: `${g.title ?? g.cmd}: 判定全体の持ち時間（${budgetMin} 分）を使い切ったので、動かしていません。` });
    write(out, result());
    continue;
  }
  if (!existsSync(cwd) || !statSync(cwd).isDirectory()) {
    conditions.push({ id, pass: false, status: "fail", detail: `${g.title ?? g.cmd}: 作業フォルダ ${g.cwd ?? "."} がありません。` });
    write(out, result());
    continue;
  }
  const t0 = Date.now();
  const ownMs = Number(g.timeoutMin ?? 10) * 60_000;
  const limitMs = Math.min(ownMs, left);
  const r = await runGate(g, cwd, limitMs);
  const secs = Math.round((Date.now() - t0) / 1000);
  const text = r.text.trim();
  const tail = text.length > TAIL_CHARS ? `…${text.slice(-TAIL_CHARS)}` : text;
  const pass = r.code === 0 && !r.timedOut;
  const status = r.timedOut ? (limitMs < ownMs ? "not-run" : "timeout") : pass ? "pass" : "fail";
  const head = r.timedOut
    ? limitMs < ownMs
      ? `判定全体の持ち時間の残り（${Math.round(limitMs / 1000)} 秒）で打ち切りました。`
      : `関門の上限（${Math.round(limitMs / 1000)} 秒）で打ち切りました。`
    : pass ? `終了コード 0（${secs} 秒）で通りました。` : `終了コード ${r.code ?? "なし"}（${secs} 秒）で落ちました。`;
  const linger = r.lingering ? "コマンドは終わりましたが、出力を開いたままのプロセスが残っていたので止めました。" : "";
  conditions.push({ id, pass, status, detail: `${g.title ?? g.cmd}: ${head}${linger}\n$ ${g.cmd}\n${tail}`.trim() });
  if (!pass && INSTALL.test(g.cmd)) installFailed.set(cwd, g.cmd);
  write(out, result());
}

const final = result();
write(out, final);
process.exit(final.pass ? 0 : 1);
