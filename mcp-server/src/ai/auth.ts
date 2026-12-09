import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabase } from "../supabase.js";
import { AppError } from "./errors.js";
import { globalFetch } from "./subrequests.js";

/*
 * Who may call /app/: the owner, signed in to the app, and nobody else.
 *
 * The caller sends its Supabase access token as a Bearer header. It is checked
 * with a client of its own that holds no session — the Worker's signed-in
 * client (supabase.ts) must never adopt a token a caller sent. The user the
 * token names must be the same user the Worker itself signs in as, because the
 * tools read through the Worker's session: a different, valid account would
 * otherwise read the owner's data.
 */

/** Same constant-time compare as worker.ts uses for the MCP token. */
function secretEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  const match = header === null ? null : /^Bearer\s+(.+)$/i.exec(header);
  const token = match?.[1].trim() ?? "";
  return token === "" ? null : token;
}

let verifier: { key: string; client: SupabaseClient } | null = null;

/** Sessionless, so one per deployment is safe to reuse across requests. */
function verifierClient(url: string, anonKey: string): SupabaseClient {
  const key = `${url}\n${anonKey}`;
  if (verifier?.key !== key) {
    verifier = {
      key,
      client: createClient(url, anonKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        global: { fetch: globalFetch },
      }),
    };
  }
  return verifier.client;
}

export interface AuthConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  mcpToken: string | undefined;
}

/** Resolves when the caller is the owner; throws AppError otherwise. */
export async function requireOwner(
  request: Request,
  config: AuthConfig,
): Promise<void> {
  const token = bearerToken(request);
  if (token === null) throw new AppError("unauthorized");

  // The MCP secret is refused here before it can be sent to Supabase, so it is
  // never handed to a third party as if it were a session token.
  if (config.mcpToken && secretEquals(token, config.mcpToken)) {
    throw new AppError("unauthorized");
  }

  const [checked, owner] = await Promise.allSettled([
    verifierClient(config.supabaseUrl, config.supabaseAnonKey).auth.getUser(
      token,
    ),
    getSupabase(),
  ]);

  if (checked.status === "rejected") throw new AppError("failed");
  const { data, error } = checked.value;
  if (error) {
    // A 4xx is Supabase saying the token is bad; anything else is Supabase
    // being unreachable, which a session refresh on the client cannot fix.
    const status = (error as { status?: number }).status;
    const rejected = status !== undefined && status >= 400 && status < 500;
    throw new AppError(rejected ? "unauthorized" : "failed");
  }
  if (!data.user) throw new AppError("unauthorized");

  if (owner.status === "rejected") throw new AppError("failed");
  if (data.user.id !== owner.value.userId) throw new AppError("unauthorized");
}
