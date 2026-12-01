/*
 * #2924 — a series split ("this and following" / "this one only") that failed
 * part-way AND could not be put back.
 *
 * Both splits undo their own first writes when a later one fails, so a plain
 * throw from them means "nothing changed" and the caller can say so. This one
 * means the opposite: some of the split is on the server and the rest is not,
 * so the caller must neither repaint its old state nor tell the user the
 * repeat is as it was.
 */

export class RoutineSplitPartialError extends Error {
  readonly name = "RoutineSplitPartialError";

  constructor(context: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(
      `${context}: failed part-way and could not be rolled back (${reason})`,
    );
  }
}

/**
 * Name-based rather than `instanceof`, for the reason
 * isScheduleRestoreConflict gives: the class can reach the web bundle and
 * vitest as two module instances.
 */
export function isRoutineSplitPartial(
  e: unknown,
): e is RoutineSplitPartialError {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { name?: unknown }).name === "RoutineSplitPartialError"
  );
}
