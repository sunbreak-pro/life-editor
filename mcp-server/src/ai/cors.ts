/*
 * Which web pages may call /app/ from a browser.
 *
 * The list comes from `LIFE_EDITOR_APP_ORIGINS` in wrangler.jsonc: the public
 * web build and the desktop shell's `app://bundle`. localhost is left out on
 * purpose — a local dev server would otherwise reach the owner's real data;
 * `wrangler dev` is the way to try it locally.
 *
 * CORS is not the authentication. A request from an origin not on the list is
 * still handled (and still needs a valid token); it only comes back without the
 * headers, so a browser will not let the page read it.
 */

export function allowedOrigins(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin !== "");
}

/**
 * The CORS headers for this request's Origin; only `Vary` when it is not allowed.
 *
 * Applied to failures too: a browser hides a 401 without them, and the client
 * needs to see that 401 to refresh its session and retry.
 *
 * `Vary: Origin` goes on every answer, allowed or not, so a cache never hands
 * one origin the answer (with or without the allow header) meant for another.
 */
export function corsHeaders(
  request: Request,
  allowed: string[],
): Record<string, string> {
  const origin = request.headers.get("origin");
  if (origin === null || !allowed.includes(origin)) return { vary: "Origin" };
  return {
    "access-control-allow-origin": origin,
    vary: "Origin",
  };
}

/** Extra headers a preflight answer carries for an allowed origin. */
export function preflightHeaders(
  cors: Record<string, string>,
): Record<string, string> {
  if (!("access-control-allow-origin" in cors)) return cors;
  return {
    ...cors,
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
    // Every chat POST carries Authorization and so needs a preflight; caching
    // it saves a round trip per turn on a phone.
    "access-control-max-age": "600",
  };
}
