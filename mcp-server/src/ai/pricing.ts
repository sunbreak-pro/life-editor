import type Anthropic from "@anthropic-ai/sdk";

/*
 * What one chat turn cost, from the usage the API reports.
 *
 * Prices are USD per million tokens. `cacheWrite` is the 5-minute TTL rate,
 * the only TTL this Worker asks for (top-level `cache_control: ephemeral`).
 * A model missing from the table yields null rather than a guess: a wrong
 * number shown as a price is worse than "could not compute".
 */

export interface ModelPrice {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export const PRICES_PER_MTOK: Readonly<Record<string, ModelPrice>> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  // The two below are where server-side fallback may land.
  "claude-opus-5": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 },
};

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

/** One billed attempt: the tokens and the model they are priced at. */
interface BilledAttempt extends TokenUsage {
  model: string | null;
}

export function emptyUsage(): TokenUsage {
  return {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  };
}

/**
 * The attempts one response is billed for.
 *
 * `usage.iterations`, when present, is the per-attempt billing record, and the
 * top-level counts then describe only the attempt that produced the message —
 * so after a fallback the top level alone would drop the refused attempt.
 * Without iterations, the top level is the whole bill, at `response.model`.
 */
function billedAttempts(response: Anthropic.Beta.BetaMessage): BilledAttempt[] {
  const iterations = response.usage.iterations;
  if (Array.isArray(iterations) && iterations.length > 0) {
    return iterations.map((entry) => ({
      model: iterationModel(entry, response.model),
      input_tokens: entry.input_tokens ?? 0,
      output_tokens: entry.output_tokens ?? 0,
      cache_read_input_tokens: entry.cache_read_input_tokens ?? 0,
      cache_creation_input_tokens: entry.cache_creation_input_tokens ?? 0,
    }));
  }
  const usage = response.usage;
  return [
    {
      model: response.model,
      input_tokens: usage.input_tokens ?? 0,
      output_tokens: usage.output_tokens ?? 0,
      cache_read_input_tokens: usage.cache_read_input_tokens ?? 0,
      cache_creation_input_tokens: usage.cache_creation_input_tokens ?? 0,
    },
  ];
}

/**
 * The model one iteration is priced at. The SDK types a `message` entry's
 * model as nullable; such an entry is a sampling turn of the request itself,
 * so it falls back to the response's model. A `fallback_message` without a
 * model, or a kind that has none (compaction), stays unknown — guessing there
 * could price a fallback attempt at the wrong model.
 */
function iterationModel(
  entry: NonNullable<Anthropic.Beta.BetaUsage["iterations"]>[number],
  responseModel: string,
): string | null {
  const model = "model" in entry ? (entry.model ?? null) : null;
  if (model === null && entry.type === "message") return responseModel;
  return model;
}

function priceOf(attempt: BilledAttempt): number | null {
  const price = attempt.model === null ? undefined : PRICES_PER_MTOK[attempt.model];
  if (!price) return null;
  return (
    (attempt.input_tokens * price.input +
      attempt.output_tokens * price.output +
      attempt.cache_creation_input_tokens * price.cacheWrite +
      attempt.cache_read_input_tokens * price.cacheRead) /
    1_000_000
  );
}

/** Running totals over every API round of one turn. */
export class CostMeter {
  readonly usage: TokenUsage = emptyUsage();
  private cost: number | null = 0;

  add(response: Anthropic.Beta.BetaMessage): void {
    for (const attempt of billedAttempts(response)) {
      this.usage.input_tokens += attempt.input_tokens;
      this.usage.output_tokens += attempt.output_tokens;
      this.usage.cache_read_input_tokens += attempt.cache_read_input_tokens;
      this.usage.cache_creation_input_tokens +=
        attempt.cache_creation_input_tokens;
      const price = priceOf(attempt);
      this.cost = this.cost === null || price === null ? null : this.cost + price;
    }
  }

  /** USD, rounded to a millionth to keep float noise out of the JSON. */
  get costUsd(): number | null {
    return this.cost === null ? null : Math.round(this.cost * 1e6) / 1e6;
  }
}
