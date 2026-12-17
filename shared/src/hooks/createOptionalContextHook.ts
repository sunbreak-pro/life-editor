import { useContext, type Context } from "react";

/**
 * Optional Context hook factory — the non-throwing counterpart of
 * `createContextHook`. Verbatim port of
 * `frontend/src/hooks/createOptionalContextHook.ts`.
 *
 * `createContextHook` THROWS when used outside its Provider. Every host now
 * mounts the same Provider chain (the iOS / Android shell that dropped some
 * Providers went in #2760), so this variant is not about platforms. It is for
 * three cases (vision/coding-principles.md §4), and the consumer writes what
 * `null` means (`if (!ctx) return null`, log, or no-op):
 *
 * - parts drawn outside the Provider — tests and standalone renders that do
 *   not build AppProviders, e.g. ShortcutConfig or `useRightSidebarOptional`;
 * - failure-reporting paths, where a throw would turn a recoverable failure
 *   into a crash (`useToastOptional`, #955);
 * - contexts that are joined when present and skipped when absent, e.g.
 *   `useUndoRedoOptional`, which lets a domain Provider auto-connect to the
 *   app-wide undo stack (#304).
 */
export function createOptionalContextHook<T>(
  context: Context<T | null>,
): () => T | null {
  return () => useContext(context);
}
