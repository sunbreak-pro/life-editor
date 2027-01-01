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

/** What storage held at the last read, and the list made of it. */
let lastRaw: string | null = null;
let lastList: readonly string[] = [];

/** The list while storage refuses a write. It lasts until the page is closed. */
let unsaved: readonly string[] | null = null;

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function parse(raw: string | null): readonly string[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === "string" && v !== "")
      .slice(0, RECENT_GLYPHS_LIMIT);
  } catch {
    return [];
  }
}

/**
 * Read from storage every time: another tab writes the same key, and a copy kept
 * here would put its picks back to what they were on the next write. The parsed
 * list is reused while the text is the same, because `useSyncExternalStore`
 * compares by identity.
 */
function getRecentGlyphs(): readonly string[] {
  if (unsaved !== null) return unsaved;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    // No storage access: nothing was kept.
  }
  if (raw !== lastRaw) {
    lastRaw = raw;
    lastList = parse(raw);
  }
  return lastList;
}

function subscribe(listener: () => void): () => void {
  // Raised in the other tabs only. A null key is `localStorage.clear()`.
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === null) listener();
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Move a picked emoji or icon name to the front of the list. Never throws. */
export function recordGlyphPicked(value: string): void {
  const next = [value, ...getRecentGlyphs().filter((v) => v !== value)].slice(
    0,
    RECENT_GLYPHS_LIMIT,
  );
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    unsaved = null;
  } catch {
    unsaved = next;
  }
  emit();
}

/** Forget the list, in memory and in storage. For test isolation. */
export function clearRecentGlyphs(): void {
  unsaved = null;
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
