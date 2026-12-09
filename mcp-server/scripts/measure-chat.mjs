#!/usr/bin/env node
/*
 * Measure real /app/chat turns against a deployed Worker, to set the round
 * and history caps from numbers (#2955, plan:
 * .claude/docs/vision/plans/2026-12-02-in-app-claude-foundation.md).
 *
 *   node scripts/measure-chat.mjs [worker-url]
 *
 * Signs in with the same variables the local stdio MCP server reads
 * (src/supabase.ts), keeps the access token in memory only, runs three turns
 * replaying `appended`, and prints numbers per turn. It never prints the token,
 * the reply text or anything a tool read: the output is meant to be pasted
 * into the plan's Worklog. Each turn spends real API credit.
 */

import { createClient } from "@supabase/supabase-js";

const DEFAULT_URL = "https://life-editor-mcp.sunbreak-pro.workers.dev";

const TURNS = [
  "今日の予定を教えてください。",
  "今週で空いている時間はありますか。",
  "明日の段取りを短く提案してください。",
];

const env = process.env;
const supabaseUrl = env.LIFE_EDITOR_SUPABASE_URL ?? env.VITE_SUPABASE_URL;
const anonKey = env.LIFE_EDITOR_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY;
const email = env.LIFE_EDITOR_SUPABASE_EMAIL;
const password = env.LIFE_EDITOR_SUPABASE_PASSWORD;

const missing = [
  ["LIFE_EDITOR_SUPABASE_URL (or VITE_SUPABASE_URL)", supabaseUrl],
  ["LIFE_EDITOR_SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY)", anonKey],
  ["LIFE_EDITOR_SUPABASE_EMAIL", email],
  ["LIFE_EDITOR_SUPABASE_PASSWORD", password],
]
  .filter(([, value]) => !value)
  .map(([name]) => name);
if (missing.length > 0) {
  console.error(`Missing environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const base = (process.argv[2] ?? DEFAULT_URL).replace(/\/+$/, "");
// The access token rides in a header; over plain http it would cross the
// network readable. Checked before the sign-in, so nothing at all is sent.
if (!base.startsWith("https://")) {
  console.error("The Worker URL must start with https://");
  process.exit(1);
}

const supabase = createClient(supabaseUrl, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const { data, error } = await supabase.auth.signInWithPassword({ email, password });
if (error || !data.session) {
  // The status only: the message can echo the email address.
  console.error(`Sign-in failed (status ${error?.status ?? "unknown"})`);
  process.exit(1);
}
const token = data.session.access_token;

let history = [];
let exitCode = 0;
try {
  for (const [index, text] of TURNS.entries()) {
    const started = Date.now();
    const res = await fetch(`${base}/app/chat`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ history, text }),
    });
    const elapsedMs = Date.now() - started;
    const body = await res.json().catch(() => ({}));

    const line = { turn: index + 1, status: res.status, elapsedMs };
    if (res.status !== 200) {
      // `code` is one of a fixed set of words, never request data.
      console.log(JSON.stringify({ ...line, code: body.code ?? null }));
      exitCode = 1;
      break;
    }
    console.log(
      JSON.stringify({
        ...line,
        stats: body.stats,
        usage: body.usage,
        costUsd: body.costUsd,
        model: body.model,
        replyParagraphs: Array.isArray(body.reply) ? body.reply.length : null,
      }),
    );
    history = history.concat(body.appended);
  }
} finally {
  // Revoke only this script's session; the default scope would also sign the
  // Worker and the owner's devices out.
  await supabase.auth.signOut({ scope: "local" });
}
process.exit(exitCode);
