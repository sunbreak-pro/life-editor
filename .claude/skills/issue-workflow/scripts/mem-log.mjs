#!/usr/bin/env node
// Workflow が動いている間、空きメモリと claude・node のプロセスのメモリを CSV に記録する。
// issue-workflow の main のセッションが、Bash の run_in_background で起動し、Workflow が返ったら止める。
//
//   node mem-log.mjs --out <path.csv> [--interval-sec 30] [--minutes 180]
//
// 空きメモリは free-mem.mjs と同じ測り方にする。台本のエージェントが測った値と、記録の値を見比べられるようにするためである。
// プロセスのメモリは、Windows では tasklist の作業セット、ほかの OS では ps の RSS（どちらも物理メモリに載っている量）。
// 測れなかった列は空にして記録を続ける。1 回の失敗で記録が止まると、メモリの最小値を取り逃すためである。
// 起動してすぐに 1 行目を書く。main のセッションが、記録が始まったことを行数で確かめるためである。
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { freeGb } from "./free-mem.mjs";

export const HEADER = "time,free_gb,claude_mb,claude_count,node_mb,node_count";
const NAMES = ["claude", "node"];

export function parseArgs(argv) {
  const opts = { out: null, intervalSec: 30, minutes: 180 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === "--out") (opts.out = v), i++;
    else if (a === "--interval-sec") (opts.intervalSec = Number(v)), i++;
    else if (a === "--minutes") (opts.minutes = Number(v)), i++;
    else throw new Error(`mem-log: 知らない引数です: ${a}`);
  }
  if (!opts.out) throw new Error("mem-log: --out <path.csv> が要ります");
  if (!(opts.intervalSec > 0)) throw new Error("mem-log: --interval-sec は正の数にします");
  if (!(opts.minutes > 0)) throw new Error("mem-log: --minutes は正の数にします");
  return opts;
}

// 拡張子を外し小文字にした名前。claude.exe と claude を同じ名前に数えるためである
const nameOf = (image) => basename(String(image).trim()).toLowerCase().replace(/\.exe$/, "");

function tally(entries) {
  const out = Object.fromEntries(NAMES.map((n) => [n, { mb: 0, count: 0 }]));
  for (const { name, kb } of entries) {
    if (!out[name]) continue;
    out[name].mb += kb / 1024;
    out[name].count++;
  }
  return out;
}

/** tasklist /FO CSV /NH の出力から、名前ごとのメモリ（MB）と数を返す。 */
export function parseTasklist(text) {
  const entries = [];
  for (const line of String(text).split(/\r?\n/)) {
    const cells = line.match(/"([^"]*)"/g);
    if (!cells || cells.length < 5) continue;
    const kb = Number(cells[cells.length - 1].replace(/[^\d]/g, ""));
    entries.push({ name: nameOf(cells[0].slice(1, -1)), kb });
  }
  return tally(entries);
}

/** ps -axo rss=,comm= の出力から、名前ごとのメモリ（MB）と数を返す。 */
export function parsePs(text) {
  const entries = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\s*(\d+)\s+(.+)$/);
    if (m) entries.push({ name: nameOf(m[2]), kb: Number(m[1]) });
  }
  return tally(entries);
}

function readProcesses(platform = process.platform) {
  const opts = { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 15000, maxBuffer: 16 * 1024 * 1024 };
  if (platform === "win32") return parseTasklist(execFileSync("tasklist", ["/FO", "CSV", "/NH"], opts));
  return parsePs(execFileSync("ps", ["-axo", "rss=,comm="], opts));
}

function localTime(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 1 行ぶんの CSV。procs が null なら、プロセスの列を空にする。 */
export function formatRow(date, free, procs) {
  const cell = (n, key) => (procs ? (key === "mb" ? procs[n].mb.toFixed(0) : String(procs[n].count)) : "");
  return [localTime(date), free.toFixed(2), cell("claude", "mb"), cell("claude", "count"), cell("node", "mb"), cell("node", "count")].join(",");
}

export function sample() {
  let procs = null;
  try {
    procs = readProcesses();
  } catch {
    procs = null;
  }
  return { free: freeGb(), procs };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** 記録を回す。sample・now・sleep は試験で差し替える。書いたデータ行の数を返す。 */
export async function run({ out, intervalSec, minutes }, { take = sample, now = () => new Date(), sleep = wait } = {}) {
  mkdirSync(dirname(resolve(out)), { recursive: true });
  writeFileSync(out, `${HEADER}\n`);
  const end = now().getTime() + minutes * 60 * 1000;
  let rows = 0;
  while (now().getTime() < end) {
    const { free, procs } = take();
    appendFileSync(out, `${formatRow(now(), free, procs)}\n`);
    rows++;
    await sleep(intervalSec * 1000);
  }
  return rows;
}

// ~/.claude/skills はリンクなので、リンク越しに起動すると process.argv[1] はリンクのパス、import.meta.url は実パスになる。両方を実パスにして比べる
const invokedDirectly = (() => {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return realpathSync(arg).toLowerCase() === realpathSync(fileURLToPath(import.meta.url)).toLowerCase();
  } catch {
    return resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(arg).toLowerCase();
  }
})();
if (invokedDirectly) {
  try {
    await run(parseArgs(process.argv.slice(2)));
  } catch (e) {
    process.stderr.write(`${e.message}\n`);
    process.exitCode = 1;
  }
}
