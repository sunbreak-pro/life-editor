import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

/*
 * #3071 — the bookkeeping behind the Daily save notice, pinned at the hook.
 *
 * DailyView's own suite covers the wiring (a refused save speaks, a held one
 * does not). What lives here is what that suite cannot reach without driving
 * the date picker and racing real saves: the streak is per DAY, and only the
 * newest save of a day says whether the day is stored.
 */

const showToast = vi.hoisted(() => vi.fn());

vi.mock("@life-editor/shared", () => ({
  useToastOptional: () => ({ showToast }),
  useTranslation: () => ({ t: (key: string) => key }),
}));

import { useDailySaveNotice } from "../src/daily/useDailySaveNotice";

const BODY = "materials.daily.saveFailed";
const MOOD = "materials.daily.moodSaveFailed";
const A = "2031-01-05";
const B = "2031-01-06";

function said(): string[] {
  return showToast.mock.calls.map((call) => call[1] as string);
}

beforeEach(() => {
  showToast.mockClear();
});

describe("useDailySaveNotice (#3071)", () => {
  it("speaks once while one day's saves keep being refused", () => {
    const { result } = renderHook(() => useDailySaveNotice());

    result.current.track("body", A)(false);
    result.current.track("body", A)(false);
    result.current.track("body", A)(false);

    expect(said()).toEqual([BODY]);
    expect(showToast).toHaveBeenCalledWith("danger", BODY, {
      durationMs: 8000,
    });
  });

  it("speaks again for another day while the first is still failing", () => {
    // The first day's toast is long gone by the time the reader writes on the
    // next day; that text is at risk too, and they have not been told.
    const { result } = renderHook(() => useDailySaveNotice());

    result.current.track("body", A)(false);
    result.current.track("body", B)(false);

    expect(said()).toEqual([BODY, BODY]);
  });

  it("a save that lands on one day does not end another day's streak", () => {
    const { result } = renderHook(() => useDailySaveNotice());

    result.current.track("body", A)(false);
    result.current.track("body", B)(true);
    result.current.track("body", A)(false);

    expect(said()).toEqual([BODY]);
  });

  it("speaks again after a save of that day landed", () => {
    const { result } = renderHook(() => useDailySaveNotice());

    result.current.track("body", A)(false);
    result.current.track("body", A)(true);
    result.current.track("body", A)(false);

    expect(said()).toEqual([BODY, BODY]);
  });

  it("ignores an older save that fails after a newer one landed", () => {
    const { result } = renderHook(() => useDailySaveNotice());

    const older = result.current.track("body", A);
    const newer = result.current.track("body", A);
    newer(true);
    older(false);

    expect(said()).toEqual([]);
  });

  it("does not let an older save that lands end a newer failure's streak", () => {
    const { result } = renderHook(() => useDailySaveNotice());

    const older = result.current.track("body", A);
    const newer = result.current.track("body", A);
    newer(false);
    older(true);
    // Still the same streak: the newer text is still not stored.
    result.current.track("body", A)(false);

    expect(said()).toEqual([BODY]);
  });

  it("keeps the body and the mood apart, and a landed body save ends both", () => {
    const { result } = renderHook(() => useDailySaveNotice());

    result.current.track("mood", A)(false);
    result.current.track("body", A)(false);
    expect(said()).toEqual([MOOD, BODY]);

    // The body save writes the mood line too.
    result.current.track("body", A)(true);
    result.current.track("mood", A)(false);
    expect(said()).toEqual([MOOD, BODY, MOOD]);
  });

  // #3084: the stars' undo and redo are saves of the day as well.
  it("counts a quiet save as the newest, and says nothing of its refusal", () => {
    const { result } = renderHook(() => useDailySaveNotice());

    const body = result.current.track("body", A);
    const undo = result.current.track("mood", A, { quiet: true });
    undo(true);
    // The undo wrote the whole day after it: nothing was lost.
    body(false);
    expect(said()).toEqual([]);

    // Its own refusal is the undo manager's to tell.
    result.current.track("mood", A, { quiet: true })(false);
    expect(said()).toEqual([]);
  });

  it("ends a failing streak with a quiet save that landed", () => {
    const { result } = renderHook(() => useDailySaveNotice());

    result.current.track("body", A)(false);
    result.current.track("mood", A, { quiet: true })(true);
    result.current.track("body", A)(false);

    expect(said()).toEqual([BODY, BODY]);
  });

  it("tells each failed publish stamp in the evening paper's words", () => {
    const { result } = renderHook(() => useDailySaveNotice());

    result.current.publishFailed();
    result.current.publishFailed();

    expect(said()).toEqual([
      "briefing.saveFailed.publish",
      "briefing.saveFailed.publish",
    ]);
    expect(showToast).toHaveBeenCalledWith(
      "danger",
      "briefing.saveFailed.publish",
      { durationMs: 8000 },
    );
  });
});
