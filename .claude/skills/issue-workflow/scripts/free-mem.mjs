#!/usr/bin/env node
// 空きメモリを GB で返す。issue-workflow の台本が各エージェントに打たせ、mem-log.mjs も同じ値を記録する。
//
//   node free-mem.mjs   空きメモリ（GB、小数 2 桁）を 1 行で出す
//
// macOS では os.freemem() が「どこにも使われていないページ」しか数えず、すぐに返せるキャッシュを空きに入れないため、
// 空きを小さく見せる。そこで vm_stat の free・inactive・speculative のページを足して数える。
// vm_stat が読めなければ os.freemem() に戻る。測れないことで台本を止めないためである。
import { execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { freemem } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const GB = 1024 ** 3;

/** vm_stat の出力から、すぐに使えるページのバイト数を返す。読めなければ null。 */
export function parseVmStat(text) {
  const size = Number((String(text).match(/page size of (\d+) bytes/) || [])[1]);
  if (!size) return null;
  const pages = (name) => {
    const m = String(text).match(new RegExp(`^Pages ${name}:\\s+(\\d+)\\.?\\s*$`, "m"));
    return m ? Number(m[1]) : null;
  };
  const free = pages("free");
  if (free === null) return null;
  return (free + (pages("inactive") ?? 0) + (pages("speculative") ?? 0)) * size;
}

function readVmStat() {
  return execFileSync("vm_stat", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 });
}

/** 空きメモリの GB（小数 2 桁）。platform・freeBytes・vmStat は試験で差し替える。 */
export function freeGb({ platform = process.platform, freeBytes = freemem, vmStat = readVmStat } = {}) {
  let bytes = null;
  if (platform === "darwin") {
    try {
      bytes = parseVmStat(vmStat());
    } catch {
      bytes = null;
    }
  }
  if (bytes === null) bytes = freeBytes();
  return Math.round((bytes / GB) * 100) / 100;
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
if (invokedDirectly) process.stdout.write(`${freeGb().toFixed(2)}\n`);
