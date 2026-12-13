import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CalendarNarrowLayout } from "../src/schedule/CalendarNarrowLayout";
import type {
  CalendarNarrowFilter,
  CalendarNarrowLayoutProps,
} from "../src/schedule/CalendarNarrowLayout";

/*
 * #2079 → #3041 — the filter button in narrow's month header. #2079 added it
 * to open the tag panel; #3041 points it at the drawer, where every filter
 * lives. This file pins the button's own contract: it calls the host's opener,
 * lights while a filter is on, carries the count, meets the touch floor, and
 * stands 0.5rem apart from the steppers. Which opener the host hands it (the
 * drawer, not the tag dialog) is pinned in scheduleNarrowHost.test.tsx.
 *
 * jsdom has no layout, so the 0.5rem is pinned as the class that makes it;
 * the measured gap is checked in a real browser.
 */

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@life-editor/shared")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

function renderWith(filter?: Partial<CalendarNarrowFilter>) {
  const onOpen = vi.fn();
  const props: CalendarNarrowLayoutProps = {
    header: {
      periodLabel: "October 2026",
      onPrev: vi.fn(),
      onNext: vi.fn(),
      onToday: vi.fn(),
      filter: {
        onOpen,
        active: false,
        count: 0,
        label: "Filters",
        ...filter,
      },
    },
    banner: null,
    state: { loading: false, error: false, onRetry: vi.fn() },
    month: {
      anchorDate: "2026-10-03",
      today: "2026-10-03",
      weekdayLabels: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      items: [],
      onSelectDay: vi.fn(),
      formatDayLabel: (k) => k,
    },
  };
  render(<CalendarNarrowLayout {...props} />);
  return { onOpen };
}

describe("narrow's filter button (#2079 / #3041)", () => {
  it("calls the host's opener", () => {
    const { onOpen } = renderWith();
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("meets the touch floor", () => {
    renderWith();
    const filter = screen.getByRole("button", { name: "Filters" });
    expect(filter.className).toContain("min-h-lumen-tap-touch");
    expect(filter.className).toContain("min-w-lumen-tap-touch");
  });

  it("stands 0.5rem apart from the steppers, which still touch (#3041)", () => {
    renderWith();
    const filter = screen.getByRole("button", { name: "Filters" });
    const prev = screen.getByRole("button", { name: "scheduleScreen.prev" });
    const next = screen.getByRole("button", { name: "scheduleScreen.next" });
    // The two steppers share a gapless group of their own (#2673)…
    const steppers = prev.parentElement as HTMLElement;
    expect(next.parentElement).toBe(steppers);
    expect(steppers.className).not.toMatch(/\bgap-/);
    expect(steppers.contains(filter)).toBe(false);
    // …and the filter sits beside that group in the row, whose gap-2 is the
    // 0.5rem between them.
    const row = filter.parentElement as HTMLElement;
    expect(steppers.parentElement).toBe(row);
    expect(row.className.split(" ")).toContain("gap-2");
    expect(
      filter.compareDocumentPosition(steppers) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("lets a press through the badge, which hangs past the button", () => {
    renderWith({ active: true, count: 2 });
    const badge = document.querySelector("[data-filter-count]");
    expect(badge?.className).toContain("pointer-events-none");
  });

  it("hangs the badge on the top-right corner, like the toolbar's (#2980)", () => {
    renderWith({ active: true, count: 2 });
    const classes = (
      document.querySelector("[data-filter-count]")?.className ?? ""
    ).split(/\s+/);
    // -right-1 is the overhang the gap to the ‹ › group already absorbs; only
    // the vertical edge moved.
    expect(classes).toEqual(expect.arrayContaining(["-top-1", "-right-1"]));
    expect(classes).not.toContain("-bottom-1");
  });

  it("is off and badge-less with no filter", () => {
    renderWith();
    const btn = screen.getByRole("button", { name: "Filters" });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    expect(btn.querySelector("[data-filter-count]")).toBeNull();
  });

  it("lights up and shows the count while a filter is on", () => {
    renderWith({ active: true, count: 2, label: "Filtering (2 filters on)" });
    const btn = screen.getByRole("button", {
      name: "Filtering (2 filters on)",
    });
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.className).toContain("border-lumen-accent");
    expect(btn.querySelector("[data-filter-count]")?.textContent).toBe("2");
  });

  it("draws no button when the host passes no filter", () => {
    render(
      <CalendarNarrowLayout
        header={{
          periodLabel: "October 2026",
          onPrev: vi.fn(),
          onNext: vi.fn(),
          onToday: vi.fn(),
        }}
        banner={null}
        state={{ loading: false, error: false, onRetry: vi.fn() }}
        month={{
          anchorDate: "2026-10-03",
          today: "2026-10-03",
          weekdayLabels: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
          items: [],
          onSelectDay: vi.fn(),
          formatDayLabel: (k) => k,
        }}
      />,
    );
    expect(screen.queryByRole("button", { name: /filter/i })).toBeNull();
  });
});
