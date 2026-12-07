#!/usr/bin/env node
// le-note.mjs — life-editor に「レポートの控え」Note を残す（URL・要点・HTML の置き場）。
// MCP が未登録のセッションでも動くよう、mcp-server を stdio で直接 spawn する。
//
//   node le-note.mjs --title "タイトル" --url https://claude.ai/code/artifact/... \
//        [--path docs/reports/2026-09-02-x.html] [--kind 判断|調査|進捗|画面検証|計画書|UI/UX案] \
//        [--summary "1 行目" --summary "2 行目"] [--tag 開発] [--project 名前] [--dry-run]
//        [--body-file 本文.md] [--pin] [--only-tag] [--summary-file 要点.txt]
//
// タグは proj/<slug> と --tag（既定は 開発）の 2 つを付ける。life-editor-bridge の pull が
// proj/<slug> で探すため、slug の決め方を life-editor-bridge/scripts/le.mjs とそろえている。
// --only-tag を付けると proj/<slug> を付けず、--tag の 1 つだけにする（全プロジェクトにまたがる月間報告のため）。
// --body-file は URL と要点のあとに Markdown の本文を入れ、--pin は作った Note をピン留めする。
// --summary-file は、要点を 1 行に 1 つ書いたファイルから読む（空行と行頭の - * は除き、3 行まで）。
// 月次の起動役が、無人の実行が書いた要点を、PowerShell の引数の引用に頼らずに渡すために使う。
//
// 必要な環境変数: LIFE_EDITOR_MCP_ENTRY, LIFE_EDITOR_SUPABASE_URL / _ANON_KEY / _EMAIL / _PASSWORD
// 本文は Markdown で create_note に渡す（見出し・段落・箇条書きだけ）。generate_content の
// callout / table / codeBlock は画面側の編集器が知らず本文が空に見えるため使わない。

import { spawn, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname, basename, join } from "node:path";

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.title || !args.url) {
  console.log(usage());
  process.exit(args.help ? 0 : 1);
}

const today = new Date();
const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
const kind = args.kind ?? "レポート";
const summary = [].concat(args.summary ?? []);
const summaryFile = args["summary-file"] && args["summary-file"] !== true ? resolve(args["summary-file"]) : null;
if (summaryFile) {
  if (!existsSync(summaryFile)) fail(`--summary-file のファイルがありません: ${summaryFile}`);
  // \u884C\u306E\u4E2D\u306E\u5236\u5FA1\u6587\u5B57\u3068\u884C\u533A\u5207\u308A\uFF08U+2028\u30FBU+2029\uFF09\u306F\u7A7A\u767D\u306B\u3059\u308B\u3002Note \u306E\u672C\u6587\u3067\u884C\u304C\u5272\u308C\u3066\u3001\u898B\u51FA\u3057\u3092\u5DEE\u3057\u8FBC\u3081\u308B\u305F\u3081\u3067\u3042\u308B
  const lines = readFileSync(summaryFile, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/)
    .map((l) => l.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/^\s*[-*]\s*/, "").trim()).filter(Boolean);
  summary.push(...lines.slice(0, 3).map((l) => l.slice(0, 200)));
}
const tag = args.tag ?? "開発";
const project = resolveProject(args.project);
const projectTag = `proj/${project.slug}`;
const tags = args["only-tag"] ? [tag] : [projectTag, tag];
const pin = Boolean(args.pin);
const bodyFile = args["body-file"] && args["body-file"] !== true ? resolve(args["body-file"]) : null;
if (bodyFile && !existsSync(bodyFile)) fail(`--body-file のファイルがありません: ${bodyFile}`);
const body = bodyFile ? readFileSync(bodyFile, "utf8").replace(/^\uFEFF/, "").trim() : "";
const htmlPath = args.path ? resolve(args.path) : null;

const lines = ["## URL", "", args.url, ""];
if (summary.length) lines.push("## 要点", "", ...summary.map((s) => `- ${s}`), "");
if (body) lines.push(body, "");
if (htmlPath) lines.push("## ファイル", "", htmlPath, "");
lines.push(`${kind} · ${stamp} · Claude Code が HTML で出した判断材料の控え。本文は URL から開く。`);
const content = lines.join("\n");

if (args["dry-run"]) {
  console.log(`--- title: ${args.title} / tags: ${tags.join(" + ")} (${project.from}) / pin: ${pin ? "yes" : "no"}\n${content}`);
  process.exit(0);
}

// --dry-run は接続しないので、環境変数の確認はその後ろに置く（テストが環境変数なしで本文の形を確かめられる）
const entry = process.env.LIFE_EDITOR_MCP_ENTRY;
for (const k of ["LIFE_EDITOR_MCP_ENTRY", "LIFE_EDITOR_SUPABASE_URL", "LIFE_EDITOR_SUPABASE_ANON_KEY", "LIFE_EDITOR_SUPABASE_EMAIL", "LIFE_EDITOR_SUPABASE_PASSWORD"]) {
  if (!process.env[k]) fail(`環境変数 ${k} が未設定です（life-editor の .mcp.json と同じ値を User 環境変数に置く）`);
}
if (!existsSync(entry)) fail(`LIFE_EDITOR_MCP_ENTRY が指す dist/index.js がありません: ${entry}（mcp-server で npm run build）`);

const client = await startMcp(entry);
try {
  // 同名 Note があれば日付を付けて別 Note にする（控えは上書きせず積む）
  const existing = await client.call("list_notes", { query: args.title, limit: 20 });
  const dup = (existing.notes ?? []).some((n) => n.title === args.title);
  const title = dup ? `${args.title}（${stamp}）` : args.title;

  const created = await client.call("create_note", { title, content });
  const id = created.id;
  if (!id) fail(`Note の作成に失敗: ${JSON.stringify(created).slice(0, 300)}`);
  for (const t of tags) await client.call("tag_entity", { tag_name: t, entity_id: id, entity_type: "note" });
  if (pin) await client.call("update_note", { id, is_pinned: true });
  const back = await client.call("get_note", { id });
  const ok = typeof back.content === "string" && back.content.includes(args.url);
  const pinned = back.isPinned ?? back.is_pinned;
  console.log(`created note ${id} "${back.title ?? title}" tags=${tags.join(",")} url-in-body=${ok ? "yes" : "NO"}${pin ? ` pinned=${pinned === true ? "yes" : pinned === undefined ? "sent" : "NO"}` : ""}`);
  if (!ok) process.exit(2);
} finally {
  client.close();
}

// ---------------------------------------------------------------- helpers

// le.mjs はトップレベルで動くスクリプトで import できないため、決め方を写している。変えるときは両方を直す。
function resolveProject(argProject) {
  if (argProject && argProject !== true) return { slug: slugify(argProject), from: "--project" };
  if (process.env.LIFE_EDITOR_PROJECT) {
    return { slug: slugify(process.env.LIFE_EDITOR_PROJECT), from: "LIFE_EDITOR_PROJECT" };
  }
  const cfg = findUp(join(".claude", "life-editor.json"));
  if (cfg) {
    try {
      const parsed = JSON.parse(readFileSync(cfg, "utf8"));
      if (parsed.project) return { slug: slugify(parsed.project), from: cfg };
    } catch (e) {
      fail(`${cfg} が読めません: ${e.message}`);
    }
  }
  const gitDir = findUp(".git");
  if (gitDir) {
    const root = dirname(gitDir);
    try {
      const url = execFileSync("git", ["-C", root, "remote", "get-url", "origin"], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      const name = url.replace(/\.git$/, "").split(/[/:]/).pop();
      if (name) return { slug: slugify(name), from: "git remote origin" };
    } catch { /* remote が無ければフォルダ名へ落ちる */ }
    return { slug: slugify(basename(root)), from: "git root のフォルダ名" };
  }
  return { slug: slugify(basename(process.cwd())), from: "cwd のフォルダ名" };
}

function findUp(rel) {
  let dir = process.cwd();
  for (;;) {
    const candidate = join(dir, rel);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function slugify(name) {
  return String(name).trim().toLowerCase().replace(/\s+/g, "-");
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) { out[key] = true; continue; }
    if (key === "summary") { (out.summary ??= []).push(next); } else { out[key] = next; }
    i++;
  }
  return out;
}

function usage() {
  return `使い方: node le-note.mjs --title "タイトル" --url URL [--path report.html] [--kind 判断|調査|進捗|画面検証|計画書|UI/UX案] [--summary "行" ...] [--summary-file 要点.txt] [--body-file 本文.md] [--pin] [--only-tag] [--tag 開発] [--project 名前] [--dry-run]`;
}

function fail(msg) { console.error(`le-note: ${msg}`); process.exit(1); }

function startMcp(entryPath) {
  return new Promise((resolveClient, reject) => {
    const child = spawn("node", [entryPath], { stdio: ["pipe", "pipe", "inherit"], env: process.env });
    let buf = "";
    let nextId = 1;
    const pending = new Map();
    const send = (o) => child.stdin.write(JSON.stringify(o) + "\n");
    const request = (method, params) => new Promise((res, rej) => {
      const id = nextId++;
      pending.set(id, { res, rej });
      send({ jsonrpc: "2.0", id, method, params });
    });
    child.stdout.on("data", (d) => {
      buf += d.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let msg; try { msg = JSON.parse(line); } catch { continue; }
        const p = pending.get(msg.id);
        if (!p) continue;
        pending.delete(msg.id);
        msg.error ? p.rej(new Error(msg.error.message ?? JSON.stringify(msg.error))) : p.res(msg.result);
      }
    });
    child.on("error", reject);
    const timer = setTimeout(() => { child.kill(); reject(new Error("MCP initialize timeout")); }, 60000);
    request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "le-note", version: "1" } })
      .then(() => {
        clearTimeout(timer);
        send({ jsonrpc: "2.0", method: "notifications/initialized" });
        resolveClient({
          async call(name, params) {
            const r = await request("tools/call", { name, arguments: params });
            if (r.isError) throw new Error(`${name}: ${r.content?.[0]?.text ?? "error"}`);
            const text = r.content?.[0]?.text ?? "{}";
            try { return JSON.parse(text); } catch { return { text }; }
          },
          close() { child.kill(); },
        });
      })
      .catch((e) => { clearTimeout(timer); child.kill(); reject(e); });
  });
}
