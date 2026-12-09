import Anthropic from "@anthropic-ai/sdk";
import { codeOf } from "../errorCodes.js";
import { remoteRegistry } from "../remoteTools.js";
import type { ToolArgs } from "../tools/defineTool.js";
import { AppError } from "./errors.js";
import { CostMeter, type TokenUsage } from "./pricing.js";
import {
  CHAT_TOOLS,
  SYSTEM_PROMPT,
  isAllowedTool,
  newUserMessage,
} from "./prompt.js";
import { globalFetch } from "./subrequests.js";

/*
 * One chat turn: send the history plus the new message, run the read tools
 * Claude asks for, and repeat until it answers.
 *
 * A hand-written loop rather than the SDK's tool runner, because every round's
 * messages have to be collected exactly as sent (they become `appended`, which
 * the client replays) and every round's usage has to be priced.
 */

export const CHAT_MODEL = "claude-opus-5-5";
export const MAX_TOKENS = 16_000;
/** API rounds per turn. Provisional until real turns are measured (#2955). */
export const MAX_API_ROUNDS = 6;
/** Milliseconds. Long enough for a tool-heavy turn at medium effort. */
export const API_TIMEOUT_MS = 180_000;

type MessageParam = Anthropic.Beta.BetaMessageParam;

export interface ReadEntry {
  tool: string;
  ok: boolean;
}

export interface ChatTurn {
  appended: MessageParam[];
  reply: string[];
  read: ReadEntry[];
  proposal: null;
  costUsd: number | null;
  model: string;
  usage: TokenUsage;
  apiCalls: number;
  toolCalls: number;
}

export function createClaudeClient(apiKey: string): Anthropic {
  return new Anthropic({
    apiKey,
    // A retry would double the cost of a turn the user can simply resend.
    maxRetries: 0,
    timeout: API_TIMEOUT_MS,
    fetch: globalFetch,
    // The SDK logs to console by default, and observability keeps every line.
    logLevel: "off",
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Run every tool_use block of one response and return the single user message
 * that answers them all. One message, tool results only: splitting them, or
 * adding text after them, teaches the model to stop calling tools in parallel.
 */
async function runTools(
  content: Anthropic.Beta.BetaContentBlock[],
  read: ReadEntry[],
): Promise<MessageParam> {
  const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];

  for (const block of content) {
    if (block.type !== "tool_use") continue;

    if (!isAllowedTool(block.name)) {
      // Never dispatched: the registry also holds write tools, and the model
      // naming one must not be enough to reach it.
      results.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: "not_found",
        is_error: true,
      });
      continue;
    }

    try {
      if (!isPlainObject(block.input)) throw new AppError("invalid_request");
      const output = await remoteRegistry.call(block.name, block.input as ToolArgs);
      results.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: output.content,
      });
      read.push({ tool: block.name, ok: true });
    } catch (error) {
      // The code only: a handler's message can quote rows or internals, and
      // the model needs no more than "wrong arguments" vs "not there".
      results.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: error instanceof AppError ? "invalid_arguments" : codeOf(error),
        is_error: true,
      });
      read.push({ tool: block.name, ok: false });
    }
  }

  return { role: "user", content: results };
}

/** Paragraphs of the final answer, split on blank lines. */
export function replyParagraphs(content: Anthropic.Beta.BetaContentBlock[]): string[] {
  return content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("\n\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== "");
}

export async function runChatTurn(
  client: Anthropic,
  history: MessageParam[],
  text: string,
  now: Date = new Date(),
): Promise<ChatTurn> {
  const userMessage = newUserMessage(text, now);
  // No deep copy: a copy is a chance to normalise a block, and the API rejects
  // replayed thinking blocks whose conversation changed by a single byte.
  const messages: MessageParam[] = [...history, userMessage];
  const appended: MessageParam[] = [userMessage];
  const read: ReadEntry[] = [];
  const meter = new CostMeter();
  let apiCalls = 0;

  for (let round = 1; round <= MAX_API_ROUNDS; round++) {
    const response = await client.beta.messages.create({
      model: CHAT_MODEL,
      max_tokens: MAX_TOKENS,
      output_config: { effort: "medium" },
      system: SYSTEM_PROMPT,
      tools: CHAT_TOOLS,
      messages,
      cache_control: { type: "ephemeral" },
      fallbacks: "default",
      betas: ["server-side-fallback-2026-07-01"],
    });
    apiCalls += 1;
    meter.add(response);

    // Decide on stop_reason before touching content: a refused, truncated or
    // paused turn must not have its tool calls run.
    switch (response.stop_reason) {
      case "refusal":
        throw new AppError("refused");

      case "end_turn":
      case "stop_sequence": {
        const reply = replyParagraphs(response.content);
        // An answer with no text would put an assistant turn into the history
        // that request.ts refuses on replay (empty content), and the client
        // could never send another turn in this conversation.
        if (reply.length === 0) throw new AppError("failed");
        // Content kept exactly as received — thinking and fallback blocks
        // included — because the client replays it next turn.
        const final: MessageParam = { role: "assistant", content: response.content };
        appended.push(final);
        return {
          appended,
          reply,
          read,
          proposal: null,
          costUsd: meter.costUsd,
          model: response.model,
          usage: meter.usage,
          apiCalls,
          toolCalls: read.length,
        };
      }

      case "tool_use": {
        if (round === MAX_API_ROUNDS) throw new AppError("failed");
        const assistant: MessageParam = {
          role: "assistant",
          content: response.content,
        };
        messages.push(assistant);
        appended.push(assistant);
        const results = await runTools(response.content, read);
        messages.push(results);
        appended.push(results);
        break;
      }

      default:
        // max_tokens, pause_turn, model_context_window_exceeded, compaction.
        throw new AppError("failed");
    }
  }

  throw new AppError("failed");
}
