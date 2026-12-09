import Anthropic from "@anthropic-ai/sdk";

/*
 * The failure codes of the app endpoints, and how API errors map onto them.
 *
 * A failure response is `{ code }` and nothing else. The client branches on the
 * code; the exception text never leaves the Worker, because it can quote the
 * request (and so the user's schedule) back.
 */

export const APP_ERROR_CODES = [
  "unauthorized",
  "not_configured",
  "not_found",
  "limit_reached",
  "refused",
  "too_large",
  "invalid_request",
  "history_invalid",
  "failed",
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export const APP_ERROR_STATUS: Readonly<Record<AppErrorCode, number>> = {
  unauthorized: 401,
  not_configured: 503,
  not_found: 404,
  limit_reached: 429,
  // The request was understood and the model declined it; nothing to retry.
  refused: 422,
  too_large: 413,
  invalid_request: 400,
  history_invalid: 409,
  failed: 502,
};

/** Thrown inside the chat flow to end it with a given code. */
export class AppError extends Error {
  readonly code: AppErrorCode;

  constructor(code: AppErrorCode) {
    super(code);
    this.name = "AppError";
    this.code = code;
  }
}

const USAGE_LIMIT_PREFIXES = [
  "You have reached your specified API usage limits",
  "You have reached your specified workspace API usage limits",
];
const CREDIT_PREFIX = "Your credit balance is too low";
const THINKING_SIGNATURE = "Invalid `signature` in `thinking` block";

/**
 * The only place API error TEXT is read. Both cases have no stable error code
 * in the API: the self-set usage limit and the exhausted credit balance come
 * back as plain messages, and a replayed history whose thinking signatures no
 * longer verify (a release changed the prompt or tools, or the client edited
 * the history) is a 400 identified only by its message.
 */
export function matchApiMessage(
  status: number | undefined,
  message: string | null | undefined,
): "limit_reached" | "history_invalid" | null {
  if (!message) return null;
  // The credit message's status is not documented, so it matches on any.
  if (message.startsWith(CREDIT_PREFIX)) return "limit_reached";
  if (status !== 400) return null;
  if (USAGE_LIMIT_PREFIXES.some((prefix) => message.startsWith(prefix))) {
    return "limit_reached";
  }
  if (message.includes(THINKING_SIGNATURE)) return "history_invalid";
  return null;
}

/** Any error thrown while calling Claude → the code the client sees. */
export function classifyApiError(error: unknown): AppErrorCode {
  if (error instanceof AppError) return error.code;
  if (error instanceof Anthropic.EnforcedSpendLimitReachedError) {
    return "limit_reached";
  }
  // A subclass of APIError, so it must be tested before the general case.
  if (error instanceof Anthropic.APIConnectionError) return "failed";
  if (error instanceof Anthropic.APIError) {
    if (error.errorCode === "enforced_spend_limit_reached") {
      return "limit_reached";
    }
    if (error.status === 402) return "limit_reached";
    return matchApiMessage(error.status, error.apiMessage) ?? "failed";
  }
  return "failed";
}
