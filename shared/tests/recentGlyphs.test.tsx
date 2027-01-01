import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  clearRecentGlyphs,
  RECENT_GLYPHS_LIMIT,
  recordGlyphPicked,
  useRecentGlyphs,
} from "../src/hooks/useRecentGlyphs";
import { collectPreferenceKeys } from "../src/utils/resetPreferences";

/*
 * #3168 — the emoji and icons picked last, kept on this device. Two things
 * decide whether it is safe to ship: a browser that refuses storage must not
 * take the tag editor down, and junk in storage must not either.
 */

const STORAGE_KEY = "life-editor:recent-glyphs";

const recent = (): readonly string[] =>
  renderHook(() => useRecentGlyphs()).result.current;

beforeEach(() => {
  localStorage.clear();
  clearRecentGlyphs();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("recent glyphs", () => {
  it("puts the last pick first, and moves a repeated one up", () => {
    for (const glyph of ["🔥", "Star", "🍣", "🔥"]) recordGlyphPicked(glyph);

    expect(recent()).toEqual(["🔥", "🍣", "Star"]);
  });

  it("keeps twelve", () => {
    for (let i = 0; i < RECENT_GLYPHS_LIMIT + 3; i++) {
      recordGlyphPicked(`Glyph${i}`);
    }

    expect(RECENT_GLYPHS_LIMIT).toBe(12);
    expect(recent()).toHaveLength(12);
    expect(recent()[0]).toBe("Glyph14");
  });

  it("tells everyone already on screen", () => {
    const { result } = renderHook(() => useRecentGlyphs());
    expect(result.current).toEqual([]);

    act(() => recordGlyphPicked("🔥"));

    expect(result.current).toEqual(["🔥"]);
  });

  it("keeps what another tab picked in the meantime", () => {
    recordGlyphPicked("🔥");
    // The other tab's write: this one is told nothing until the event below.
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["🍣", "🔥"]));

    recordGlyphPicked("Star");

    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual([
      "Star",
      "🍣",
      "🔥",
    ]);
  });

  it("shows another tab's pick, and its clearing, as they happen", () => {
    const { result, unmount } = renderHook(() => useRecentGlyphs());

    localStorage.setItem(STORAGE_KEY, JSON.stringify(["🍣"]));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
    });
    expect(result.current).toEqual(["🍣"]);

    localStorage.clear();
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: null }));
    });
    expect(result.current).toEqual([]);

    const remove = vi.spyOn(window, "removeEventListener");
    unmount();
    expect(remove).toHaveBeenCalledWith("storage", expect.any(Function));
  });

  it("keeps the session's picks when storage is full", () => {
    recordGlyphPicked("🔥");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });

    recordGlyphPicked("🍣");
    recordGlyphPicked("Star");

    expect(recent()).toEqual(["Star", "🍣", "🔥"]);
  });

  it("is read back after a restart, and swept by a settings reset", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(["🍣", "Star"]));
    expect(recent()).toEqual(["🍣", "Star"]);

    recordGlyphPicked("🔥");
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual([
      "🔥",
      "🍣",
      "Star",
    ]);
    expect(collectPreferenceKeys()).toContain(STORAGE_KEY);
  });

  it.each([
    ["text that is not JSON", "{oops"],
    ["something that is not a list", '{"a":1}'],
  ])("reads %s as an empty list", (_what, raw) => {
    localStorage.setItem(STORAGE_KEY, raw);

    expect(recent()).toEqual([]);
  });

  it("drops what is not a string from a stored list", () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([1, "🔥", null, ""]));

    expect(recent()).toEqual(["🔥"]);
  });

  it("still works for the session when storage cannot be reached", () => {
    const refuse = () => {
      throw new Error("SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(refuse);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(refuse);
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(refuse);
    clearRecentGlyphs();

    expect(recent()).toEqual([]);
    expect(() => recordGlyphPicked("🔥")).not.toThrow();
    expect(recent()).toEqual(["🔥"]);
  });
});
