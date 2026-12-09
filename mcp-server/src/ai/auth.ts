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

  // Anything not even shaped like a JWT is refused without spending a
  // subrequest on it.
  if (!looksLikeJwt(token)) throw new AppError("unauthorized");

  let result: Awaited<ReturnType<SupabaseClient["auth"]["getUser"]>>;
  try {
    result = await verifierClient(
      config.supabaseUrl,
      config.supabaseAnonKey,
    ).auth.getUser(token);
  } catch {
    throw new AppError("failed");
  }
  const { data, error } = result;
  if (error) {
    const status = (error as { status?: number }).status;
    throw new AppError(isTokenRejection(status) ? "unauthorized" : "failed");
  }
  if (!data.user) throw new AppError("unauthorized");

  // Only after the token checks out: an unauthenticated caller must not be
  // able to make a cold isolate sign the Worker itself in.
  let ownerId: string;
  try {
    ownerId = (await getSupabase()).userId;
  } catch {
    throw new AppError("failed");
  }
  if (data.user.id !== ownerId) throw new AppError("unauthorized");
}

/** Three non-empty dot-separated parts: the shape, not a verification. */
function looksLikeJwt(token: string): boolean {
  const parts = token.split(".");
  return parts.length === 3 && parts.every((part) => part !== "");
}

/**
 * Whether Supabase's answer means "this token is bad". A 401 sends the client
 * into refresh-and-retry, which only helps for a bad token: a rate limit (429)
 * or a timeout (408) would be made worse by it, and a 5xx or no status at all
 * is Supabase being unreachable.
 */
function isTokenRejection(status: number | undefined): boolean {
  if (status === undefined || status === 408 || status === 429) return false;
  return status >= 400 && status < 500;
}
