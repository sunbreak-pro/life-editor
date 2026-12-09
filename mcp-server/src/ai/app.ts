import { requireOwner } from "./auth.js";
import { createClaudeClient, runChatTurn } from "./chat.js";
import { allowedOrigins, corsHeaders, preflightHeaders } from "./cors.js";
import {
  APP_ERROR_STATUS,
  AppError,
  classifyApiError,
  type AppErrorCode,
} from "./errors.js";
import { readChatRequest } from "./request.js";
import { currentSubrequests, withSubrequestCounter } from "./subrequests.js";

/*
 * The /app/ endpoints: what the life-editor app itself calls, as opposed to
 * the MCP door Claude's connectors use (plan:
 * .claude/docs/vision/plans/2026-12-02-in-app-claude-foundation.md).
 *
 * Unlike the MCP door, failures here are honest statuses with a JSON code.
 * The URL ships in the app's JavaScript, so there is nothing to hide by
 * answering 404, and the app has to tell an expired session (401) from a
 * Claude outage (502).
 */

/** What the /app/ handlers read from the Worker's env. */
export interface AppEnv {
  ANTHROPIC_API_KEY?: string;
  LIFE_EDITOR_APP_ORIGINS?: string;
  LIFE_EDITOR_MCP_TOKEN?: string;
  LIFE_EDITOR_SUPABASE_URL?: string;
  LIFE_EDITOR_SUPABASE_ANON_KEY?: string;
}

export interface AppDeps {
  /** worker.ts's Supabase + time zone setup; throws when env is incomplete. */
  configureRuntime: () => void;
}

const JSON_HEADERS = { "content-type": "application/json" };

export function isAppPath(pathname: string): boolean {
  return pathname.startsWith("/app/");
}

function json(
  body: unknown,
  status: number,
  headers: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...headers },
  });
}

function failure(code: AppErrorCode, cors: Record<string, string>): Response {
  const status = APP_ERROR_STATUS[code];
  // Code and status only: observability stores every log line, and anything
  // richer (the exception text, the request) can carry the user's data.
  console.warn(`app ${status} ${code}`);
  return json({ code }, status, cors);
}

async function handleChat(
  request: Request,
  env: AppEnv,
  deps: AppDeps,
  cors: Record<string, string>,
): Promise<Response> {
  const started = Date.now();
  try {
    try {
      deps.configureRuntime();
    } catch {
      throw new AppError("not_configured");
    }

    await requireOwner(request, {
      // configureRuntime() has just proved both are set.
      supabaseUrl: env.LIFE_EDITOR_SUPABASE_URL as string,
      supabaseAnonKey: env.LIFE_EDITOR_SUPABASE_ANON_KEY as string,
      mcpToken: env.LIFE_EDITOR_MCP_TOKEN,
    });

    const apiKey = env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) throw new AppError("not_configured");

    const { history, text } = await readChatRequest(request);
    const turn = await runChatTurn(createClaudeClient(apiKey), history, text);

    return json(
      {
        appended: turn.appended,
        reply: turn.reply,
        read: turn.read,
        proposal: turn.proposal,
        costUsd: turn.costUsd,
        model: turn.model,
        usage: turn.usage,
        stats: {
          apiCalls: turn.apiCalls,
          toolCalls: turn.toolCalls,
          subrequests: currentSubrequests(),
          ms: Date.now() - started,
        },
      },
      200,
      cors,
    );
  } catch (error) {
    return failure(classifyApiError(error), cors);
  }
}

const ROUTES: Record<
  string,
  (request: Request, env: AppEnv, deps: AppDeps, cors: Record<string, string>) => Promise<Response>
> = {
  "/app/chat": handleChat,
};

export async function handleApp(
  request: Request,
  env: AppEnv,
  deps: AppDeps,
): Promise<Response> {
  const cors = corsHeaders(request, allowedOrigins(env.LIFE_EDITOR_APP_ORIGINS));
  const route = ROUTES[new URL(request.url).pathname];
  if (!route) return failure("not_found", cors);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: preflightHeaders(cors) });
  }
  if (request.method !== "POST") {
    return new Response(JSON.stringify({ code: "invalid_request" }), {
      status: 405,
      headers: { ...JSON_HEADERS, ...cors, allow: "POST, OPTIONS" },
    });
  }

  return withSubrequestCounter(() => route(request, env, deps, cors));
}
