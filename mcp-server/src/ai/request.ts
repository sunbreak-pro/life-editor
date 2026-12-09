import type Anthropic from "@anthropic-ai/sdk";
import { AppError } from "./errors.js";

/*
 * Reading and checking the body of POST /app/chat: `{ history, text }`.
 *
 * `history` is what this Worker returned on earlier turns, replayed by the
 * client. It is checked for shape and size only and passed on untouched:
 * Claude Opus 5.5 refuses thinking blocks whose surrounding conversation was
 * edited, so a "cleaned up" history would break the next turn.
 *
 * The caps are provisional until real turns are measured (#2955), and are
 * exported so that measurement can move them in one place.
 */

/** Whole request body, in bytes, checked before JSON parsing. */
export const MAX_BODY_BYTES = 200 * 1024;
/** The newly typed text, in characters (code points). */
export const MAX_TEXT_CHARS = 4000;

export interface ChatRequest {
  history: Anthropic.Beta.BetaMessageParam[];
  text: string;
}

/** Read the body, stopping as soon as it passes the cap. */
async function readCapped(request: Request): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new AppError("too_large");
  }
  if (request.body === null) return new Uint8Array();

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new AppError("too_large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidContent(content: unknown): boolean {
  if (typeof content === "string") return true;
  if (!Array.isArray(content) || content.length === 0) return false;
  return content.every(
    (block) => isPlainObject(block) && typeof block.type === "string",
  );
}

/**
 * The history this Worker hands out always runs user, assistant, user, … and
 * ends on the assistant's final answer. Anything else did not come from here:
 * it would either be rejected by the API (a leading assistant turn) or end in
 * a user turn the new message would be glued onto.
 */
export function validateHistory(value: unknown): Anthropic.Beta.BetaMessageParam[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new AppError("invalid_request");

  value.forEach((message, index) => {
    if (!isPlainObject(message)) throw new AppError("invalid_request");
    const expected = index % 2 === 0 ? "user" : "assistant";
    // `system` and any other role fail here: only user / assistant come back
    // from this Worker, and an operator-level message must not be injectable.
    if (message.role !== expected) throw new AppError("invalid_request");
    if (!isValidContent(message.content)) throw new AppError("invalid_request");
  });
  if (value.length % 2 !== 0) throw new AppError("invalid_request");

  return value as Anthropic.Beta.BetaMessageParam[];
}

export async function readChatRequest(request: Request): Promise<ChatRequest> {
  const bytes = await readCapped(request);

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new AppError("invalid_request");
  }
  if (!isPlainObject(body)) throw new AppError("invalid_request");

  const text = body.text;
  if (typeof text !== "string" || text.trim() === "") {
    throw new AppError("invalid_request");
  }
  if (Array.from(text).length > MAX_TEXT_CHARS) throw new AppError("too_large");

  return { history: validateHistory(body.history), text: text.trim() };
}
