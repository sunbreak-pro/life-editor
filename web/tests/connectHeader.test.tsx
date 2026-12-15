import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { ConnectScreen } from "../src/connect/ConnectScreen";
import { NarrowTabBand } from "../src/MainScreen";
import { NarrowHeaderRow } from "../src/NarrowHeaderRow";
import { useShellNavigation } from "../src/hooks/useShellNavigation";
import { SECTION_DESCRIPTORS } from "../src/sectionDescriptors";
import { stubDataService } from "./helpers";

/*
 * Connect's header (#3005). The goal tree tab moved to Schedule's Timechart,
 * so Connect has no tab band any more: its header is the title alone, as
 * Settings' is. Pinned on the pieces rather than through MainScreen, which
 * needs a session and the whole Provider chain (rules/frontend.md
 * §テスト環境の制約).
 */

beforeEach(() => {
  localStorage.clear();
});

describe("Connect's header (#3005)", () => {
  it("names no tab band and asks for the hamburger alone, as Settings does", () => {
    const connect = SECTION_DESCRIPTORS.connect;
    expect(connect.tabBand).toBeUndefined();
    expect(connect.narrowHeader).toBe("hamburger");
    expect(connect.narrowHeader).toBe(SECTION_DESCRIPTORS.settings.narrowHeader);
  });

  it("keeps the hamburger, the title and the Undo slot on the narrow row", () => {
    // The row MainScreen draws for Connect: no band, so the title takes the
    // band's place and the actions stay at the right end.
    render(
      <NarrowHeaderRow
        shape={SECTION_DESCRIPTORS.connect.narrowHeader}
        title="つながり"
        hamburger={<button type="button">Open the panel</button>}
        actions={<button type="button">Undo</button>}
      />,
    );
    screen.getByRole("button", { name: "Open the panel" });
    screen.getByRole("heading", { name: "つながり" });
    screen.getByRole("button", { name: "Undo" });
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("mounts the tag hub, inside its tag Provider", () => {
    const { result } = renderHook(() => useShellNavigation());
    const body = SECTION_DESCRIPTORS.connect.body({
      ds: stubDataService(),
      nav: result.current,
      narrowTabRow: undefined,
      loadingFallback: null,
    }) as ReactElement<{ children: ReactElement }>;
    expect(body.props.children.type).toBe(ConnectScreen);
  });

  it("lands nav:tags on Connect", () => {
    const { result } = renderHook(() => useShellNavigation());
    act(() => result.current.handleNavigate("nav:tags"));
    expect(result.current.section).toBe("connect");
  });
});

describe("narrow tab bands (#2489)", () => {
  it("keeps each narrow band label on one line", () => {
    // jsdom has no layout, so the wrap itself is checked in a real browser;
    // this pins the structure that prevents it — the band MainScreen draws at
    // narrow widths asks the segmented control for single-line labels.
    render(
      <NarrowTabBand
        band={{
          defs: [
            { id: "morning", label: "朝刊" },
            { id: "evening", label: "夕刊" },
          ],
          active: "morning",
          onSelect: vi.fn(),
          label: "Briefing views",
        }}
      />,
    );
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    for (const tab of tabs) {
      expect(tab.className).toContain("whitespace-nowrap");
      // Still the "sm" row's type, so the band's height does not move.
      expect(tab.className).toContain("text-xs");
    }
    // The track stays one flex-1 row sharing the header with the actions.
    expect(screen.getByRole("tablist").className).toContain("flex-1");
  });
});
