import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { useShellNavigation } from "../src/hooks/useShellNavigation";
import { SECTION_DESCRIPTORS } from "../src/sectionDescriptors";
import { stubDataService } from "./helpers";

/*
 * #3005 — the morning paper's goals panel opens every goal on Schedule's
 * Timechart tab, where Connect's goal tab moved. The section and the tab are
 * one guarded move: a refused navigation must leave both where they were, or
 * the next visit to Schedule would open on a tab the user never asked for.
 */

beforeEach(() => {
  localStorage.clear();
});

describe("useShellNavigation — openGoalsTimechart (#3005)", () => {
  it("lands on Schedule's Timechart tab", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.setSection("briefing"));
    expect(result.current.scheduleTab).toBe("calendar");

    act(() => result.current.openGoalsTimechart());

    expect(result.current.section).toBe("schedule");
    expect(result.current.scheduleTab).toBe("timechart");
  });

  it("changes neither the section nor the tab on a refusal", async () => {
    let answer: (ok: boolean) => void = () => {};
    const confirmLeave = vi.fn(
      () => new Promise<boolean>((resolve) => (answer = resolve)),
    );
    const { result } = renderHook(() => useShellNavigation({ confirmLeave }));
    const before = result.current.section;

    act(() => result.current.openGoalsTimechart());
    expect(confirmLeave).toHaveBeenCalledTimes(1);
    // Asked, not moved: the tab waits for the answer too.
    expect(result.current.scheduleTab).toBe("calendar");

    await act(async () => answer(false));
    expect(result.current.section).toBe(before);
    expect(result.current.scheduleTab).toBe("calendar");
  });

  it("moves both once the guard agrees", async () => {
    let answer: (ok: boolean) => void = () => {};
    const confirmLeave = vi.fn(
      () => new Promise<boolean>((resolve) => (answer = resolve)),
    );
    const { result } = renderHook(() => useShellNavigation({ confirmLeave }));

    act(() => result.current.openGoalsTimechart());
    await act(async () => answer(true));

    await waitFor(() => expect(result.current.section).toBe("schedule"));
    expect(result.current.scheduleTab).toBe("timechart");
  });

  it("is what the morning paper's goals link calls", () => {
    const { result } = renderHook(() => useShellNavigation());
    const body = SECTION_DESCRIPTORS.briefing.body({
      ds: stubDataService(),
      nav: result.current,
      narrowTabRow: undefined,
      loadingFallback: null,
    }) as ReactElement<{ onOpenGoals?: unknown }>;
    expect(body.props.onOpenGoals).toBe(result.current.openGoalsTimechart);
  });
});
