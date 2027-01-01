import { useSyncExternalStore } from "react";

/*
 * The emoji and icons picked last, newest first (#3168), on this device only.
 *
 * A module-level store like recentNotesStore and not a `useLocalStorage` per
 * caller: the strip in the tag editor and the panel it opens are both on
 * screen, and a pick in one has to show in the other. The `life-editor:` prefix
 * puts the key inside the reset-preferences sweep.
 */

const STORAGE_KEY = "life-editor:recent-glyphs";

/** How many are kept. Each place that draws them shows as many as it has room for. */
export const RECENT_GLYPHS_LIMIT = 12;

/**
 * The snapshot handed to React, cached because `useSyncExternalStore` compares
 * by identity. `null` means "not read yet".
 */
let cache: readonly string[] | null = null;

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function parse(raw: string | null): readonly string[] {
  if (raw === null) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((v): v is string => typeof v === "string" && v !== "")
    .slice(0, RECENT_GLYPHS_LIMIT);
}

function getRecentGlyphs(): readonly string[] {
  if (cache !== null) return cache;
  try {
    cache = parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    cache = []; // no storage access, or what is stored is not JSON
  }
  return cache;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Move a picked emoji or icon name to the front of the list. Never throws. */
export function recordGlyphPicked(value: string): void {
  const current = getRecentGlyphs();
  if (current[0] === value) return;
  cache = [value, ...current.filter((v) => v !== value)].slice(
    0,
    RECENT_GLYPHS_LIMIT,
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Quota or no access: the cache still serves until the page is closed.
  }
  emit();
}

/** Forget the list, in memory and in storage. For test isolation. */
export function clearRecentGlyphs(): void {
  cache = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was stored if storage cannot be reached.
  }
  emit();
}

/** What was picked last, newest first. */
export function useRecentGlyphs(): readonly string[] {
  return useSyncExternalStore(subscribe, getRecentGlyphs, getRecentGlyphs);
}
