#!/usr/bin/env node
// le.mjs — 他プロジェクトの Claude Code から life-editor を「外部記憶」として使う薄いアダプタ。
// MCP が未登録のセッションでも動くよう、life-editor の mcp-server を stdio で直接 spawn する。
//
//   node le.mjs config
//   node le.mjs pull   [--limit 20] [--json]
//   node le.mjs note   --title "T" [--summary "行"]... [--url U] [--ref "src/x.ts:42"]... [--kind 判断]
//   node le.mjs todo   --title "T" [--body "本文"] [--due YYYY-MM-DD]
//   node le.mjs done   --id task-...
//   node le.mjs read   --id note-... | task-...
//
// 設計上の約束:
//  1. Issue の代替にしない。課題状態の元は GitHub のまま。ここに置くのは
//     「判断の控え（Note）」と「次にやること（Todo）」だけ。
//  2. 本文を書き換えるサブコマンドを持たない（作成と完了だけ）。life-editor の同期は
//     後勝ちなので、2 つのセッションが同じ本文を更新すると片方が無言で消える。機能が無いことで防ぐ。
//  3. プロジェクトの分離はタグ 1 本（proj/<slug>）。life-editor 側に DDL を足さない。
//
// 必要な環境変数: LIFE_EDITOR_MCP_ENTRY, LIFE_EDITOR_SUPABASE_URL / _ANON_KEY / _EMAIL / _PASSWORD

import { spawn, execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname, basename, join } from "node:path";

const REQUIRED_ENV = [
  "LIFE_EDITOR_MCP_ENTRY",
  "LIFE_EDITOR_SUPABASE_URL",
  "LIFE_EDITOR_SUPABASE_ANON_KEY",
  "LIFE_EDITOR_SUPABASE_EMAIL",
  "LIFE_EDITOR_SUPABASE_PASSWORD",
];
const DEV_TAG = "開発";

const argv = process.argv.slice(2);
const cmd = argv[0] && !argv[0].startsWith("--") ? argv[0] : null;
const args = parseArgs(cmd ? argv.slice(1) : argv);

if (!cmd || args.help) {
  console.log(usage());
  process.exit(cmd ? 0 : 1);
}

const project = resolveProject(args.project);
const projectTag = `proj/${project.slug}`;
const stamp = today();

if (cmd === "config") {
  console.log(`project : ${project.slug}  (${project.from})`);
  console.log(`tags    : ${projectTag} + ${DEV_TAG}`);
  console.log(`mcp     : ${process.env.LIFE_EDITOR_MCP_ENTRY ?? "(未設定)"}`);
  console.log(`supabase: ${process.env.LIFE_EDITOR_SUPABASE_URL ?? "(未設定)"}`);
  const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
  console.log(missing.length ? `missing : ${missing.join(", ")}` : "missing : なし");
  process.exit(missing.length ? 1 : 0);
}

checkEnv();

const client = await startMcp(process.env.LIFE_EDITOR_MCP_ENTRY);
try {
  if (cmd === "pull") await cmdPull();
  else if (cmd === "note") await cmdNote();
  else if (cmd === "todo") await cmdTodo();
  else if (cmd === "done") await cmdDone();
  else if (cmd === "read") await cmdRead();
  else fail(`未知のサブコマンド: ${cmd}\n${usage()}`);
} finally {
  client.close();
}

// ---------------------------------------------------------------- commands

async function cmdPull() {
  const limit = Number(args.limit ?? 20);
  const res = await client.call("search_by_tag", { tag_name: projectTag });
  const results = res.results ?? [];
  if (args.json) {
    console.log(JSON.stringify({ project: project.slug, tag: projectTag, results }, null, 2));
    return;
  }
  if (!res.tag) {
    console.log(`${projectTag} のタグはまだありません。note か todo を 1 件足すと作られます。`);
    return;
  }
  const todos = results.filter((r) => r.entityType === "task");
  const notes = results.filter((r) => r.entityType === "note");
  const open = todos.filter((r) => r.entity?.status !== "done");
  const closed = todos.filter((r) => r.entity?.status === "done");

  console.log(`project: ${project.slug}  tag: ${projectTag}`);
  section(`未完了の Todo (${open.length})`, open, (r) => {
    const when = r.entity?.scheduledAt ? `  予定 ${String(r.entity.scheduledAt).slice(0, 10)}` : "";
    return `[${r.entityId}] ${r.entity?.title ?? ""}${when}`;
  });
  section(`Note (${notes.length})`, byNewest(notes).slice(0, limit), (r) =>
    `[${r.entityId}] ${r.entity?.title ?? ""}  ${String(r.entity?.createdAt ?? "").slice(0, 10)}`);
  if (closed.length) {
    section(`完了済み Todo (${closed.length})`, byNewest(closed).slice(0, 5), (r) =>
      `[${r.entityId}] ${r.entity?.title ?? ""}`);
  }
  console.log(`\n本文は le.mjs read --id <id> で開く。`);
}

async function cmdNote() {
  if (!args.title || args.title === true) fail("--title が要ります");
  const summary = [].concat(args.summary ?? []).filter((s) => typeof s === "string");
  const refs = [].concat(args.ref ?? []).filter((s) => typeof s === "string");
  const kind = args.kind && args.kind !== true ? args.kind : "記録";

  const lines = [];
  if (summary.length) lines.push("## 要点", "", ...summary.map((s) => `- ${s}`), "");
  if (args.url && args.url !== true) lines.push("## URL", "", String(args.url), "");
  if (refs.length) lines.push("## 参照", "", ...refs.map((r) => `- ${r}`), "");
  if (args.body && args.body !== true) lines.push(String(args.body), "");
  if (!lines.length) fail("--summary / --url / --ref / --body のどれか 1 つは要ります");
  lines.push(`${kind} · ${stamp} · ${project.slug} — Claude Code が残した控え。課題状態の元は GitHub。`);
  const content = lines.join("\n");

  if (args["dry-run"]) {
    console.log(`--- note "${args.title}" tags=${projectTag},${DEV_TAG}\n${content}`);
    return;
  }

  // 同名の Note は上書きせず、日付を付けて積む（控えは履歴として残す）
  const existing = await client.call("list_notes", { query: args.title, limit: 20 });
  const dup = (existing.notes ?? []).some((n) => n.title === args.title);
  const title = dup ? `${args.title}（${stamp}）` : args.title;

  const created = await client.call("create_note", { title, content });
  const id = created.id;
  if (!id) fail(`Note の作成に失敗: ${JSON.stringify(created).slice(0, 300)}`);
  await tagBoth(id, "note");
  const back = await client.call("get_note", { id });
  const body = typeof back.contentText === "string" ? back.contentText : back.content;
  const ok = typeof body === "string" && body.includes(stamp);
  console.log(`created note ${id} "${back.title ?? title}" tags=${projectTag},${DEV_TAG} body=${ok ? "yes" : "NO"}`);
  if (!ok) process.exit(2);
}

async function cmdTodo() {
  if (!args.title || args.title === true) fail("--title が要ります");
  const body = [];
  if (args.body && args.body !== true) body.push(String(args.body), "");
  body.push(`${stamp} · ${project.slug} — Claude Code が起票。課題状態の元は GitHub。`);

  if (args["dry-run"]) {
    console.log(`--- todo "${args.title}" tags=${projectTag},${DEV_TAG}\n${body.join("\n")}`);
    return;
  }

  // 同名の未完了 Todo があれば二重起票しない（pull → todo を繰り返しても増えない）
  const tagged = await client.call("search_by_tag", { tag_name: projectTag, entity_type: "task" });
  const hit = (tagged.results ?? []).find(
    (r) => r.entity?.title === args.title && r.entity?.status !== "done",
  );
  if (hit) {
    console.log(`exists todo ${hit.entityId} "${args.title}"（未完了のまま・二重起票しない）`);
    return;
  }

  const payload = { title: args.title, content: body.join("\n") };
  if (args.due && args.due !== true) payload.scheduled_at = String(args.due);
  const created = await client.call("create_todo", payload);
  const id = created.id;
  if (!id) fail(`Todo の作成に失敗: ${JSON.stringify(created).slice(0, 300)}`);
  await tagBoth(id, "task");
  console.log(`created todo ${id} "${args.title}" tags=${projectTag},${DEV_TAG}`);
}

async function cmdDone() {
  if (!args.id || args.id === true) fail("--id が要ります");
  const res = await client.call("update_todo", { id: String(args.id), status: "done" });
  console.log(`done todo ${args.id} ${res?.status ? `status=${res.status}` : ""}`.trim());
}

async function cmdRead() {
  if (!args.id || args.id === true) fail("--id が要ります");
  const id = String(args.id);
  const tool = id.startsWith("note-") ? "get_note" : "get_todo";
  const item = await client.call(tool, { id });
  console.log(`# ${item.title ?? id}\n`);
  console.log(item.contentText ?? item.content ?? "(本文なし)");
}

// ---------------------------------------------------------------- helpers

async function tagBoth(id, entityType) {
  await client.call("tag_entity", { tag_name: projectTag, entity_id: id, entity_type: entityType });
  await client.call("tag_entity", { tag_name: DEV_TAG, entity_id: id, entity_type: entityType });
}

function section(heading, rows, render) {
  console.log(`\n--- ${heading}`);
  if (!rows.length) { console.log("(なし)"); return; }
  for (const r of rows) console.log(render(r));
}

function byNewest(rows) {
  return [...rows].sort((a, b) =>
    String(b.entity?.createdAt ?? "").localeCompare(String(a.entity?.createdAt ?? "")));
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// プロジェクト名の決め方（上から先に当たったもの）。どこから来たかを config で見せる。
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

// cwd から上へ辿って相対パスの実体を探す。worktree でも素の clone でも同じ答えになる。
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

function checkEnv() {
  const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
  if (missing.length) {
    fail(`環境変数 ${missing.join(", ")} が未設定です（life-editor の .mcp.json と同じ値を User 環境変数に置く）`);
  }
  const entry = process.env.LIFE_EDITOR_MCP_ENTRY;
  if (!existsSync(entry)) {
    fail(`LIFE_EDITOR_MCP_ENTRY が指す dist/index.js がありません: ${entry}（life-editor の mcp-server で npm run build）`);
  }
}

function parseArgs(list) {
  const out = {};
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = list[i + 1];
    if (next === undefined || next.startsWith("--")) { out[key] = true; continue; }
    if (key === "summary" || key === "ref") { (out[key] ??= []).push(next); } else { out[key] = next; }
    i++;
  }
  return out;
}

function usage() {
  return [
    "使い方:",
    "  node le.mjs config                          接続先と解決したプロジェクト名を見る（書き込みなし）",
    "  node le.mjs pull [--limit 20] [--json]      このプロジェクトの Todo / Note を取り出す",
    "  node le.mjs note --title T [--summary 行]... [--url U] [--ref src/x.ts:42]... [--kind 判断]",
    "  node le.mjs todo --title T [--body 本文] [--due YYYY-MM-DD]",
    "  node le.mjs done --id task-...",
    "  node le.mjs read --id note-...|task-...     本文を読む",
    "",
    "共通: --project <名前> でタグを上書き / --dry-run で送る中身だけ表示",
  ].join("\n");
}

function fail(msg) { console.error(`le: ${msg}`); process.exit(1); }

function startMcp(entryPath) {
  return new Promise((resolveClient, reject) => {
    const child = spawn("node", [resolve(entryPath)], { stdio: ["pipe", "pipe", "inherit"], env: process.env });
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
    request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "le-bridge", version: "1" } })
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
