import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { CalendarNarrowLayout } from "../src/schedule/CalendarNarrowLayout";
import type { CalendarNarrowLayoutProps } from "../src/schedule/CalendarNarrowLayout";

/*
 * #1558 — the narrow month steppers' touch floor (the schedule half of
 * #1512, whose shared-chrome part landed in shared/tests/sharedTapTargets).
 *
 * jsdom has no layout (CLAUDE.md §7.1), so the 36×36 the audit measured cannot
 * be re-measured here; what is pinned is the CLASS CONTRACT that produces the
 * size. The floor is unprefixed because this component renders only under
 * `!isWide` — the Desktop steppers are CalendarDesktopLayout's toolbar — and
 * the second assertion is what keeps the painted box the size it was.
 *
 * `useTranslation` is stubbed to echo its key, and there is no jest-dom in
 * web/, so classes are read off `className` rather than through toHaveClass
 * (same convention as calendarLayouts.test.tsx).
 */

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@life-editor/shared")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

const props: CalendarNarrowLayoutProps = {
  header: {
    periodLabel: "August 2026",
    onPrev: vi.fn(),
    onNext: vi.fn(),
    onToday: vi.fn(),
  },
  banner: null,
  state: { loading: false, error: false, onRetry: vi.fn() },
  month: {
    anchorDate: "2026-08-20",
    today: "2026-08-16",
    weekdayLabels: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    items: [],
    onSelectDay: vi.fn(),
    formatDayLabel: (k) => k,
  },
};

/*
 * #3211 — Today stood taller than the icon buttons beside it (#1832's 2.75rem
 * floor against their token) and wore the same grey. It takes their height now
 * and a tint of its own.
 */
describe("#3211 — the narrow month header's Today button", () => {
  function classesOf(name: string): string[] {
    return screen.getByRole("button", { name }).className.split(/\s+/);
  }

  it("is as tall as the steppers beside it", () => {
    render(<CalendarNarrowLayout {...props} />);
    const today = classesOf("scheduleScreen.today");
    const prev = classesOf("scheduleScreen.prev");
    // `size-8` is `h-8` plus a width, and the floor is the same token.
    expect(prev).toEqual(
      expect.arrayContaining(["size-8", "min-h-lumen-tap-touch"]),
    );
    expect(today).toEqual(
      expect.arrayContaining(["h-8", "min-h-lumen-tap-touch"]),
    );
    // Any other height or vertical padding could make it the taller one again.
    expect(
      today.filter((c) => /^(h|min-h|max-h|size|p|py|pt|pb)-/.test(c)),
    ).toEqual(["h-8", "min-h-lumen-tap-touch"]);
  });

  it("wears the accent tint, and none of the grey it replaced", () => {
    render(<CalendarNarrowLayout {...props} />);
    const today = classesOf("scheduleScreen.today");
    expect(today).toEqual(
      expect.arrayContaining([
        "border-lumen-accent",
        "bg-lumen-accent-subtle",
        "text-lumen-accent",
        "font-semibold",
      ]),
    );
    // `cn` and a class string both leave a clash to Tailwind's emit order, so
    // the old colours have to be gone rather than overridden.
    for (const old of [
      "border-lumen-border-strong",
      "text-lumen-text",
      "font-medium",
    ]) {
      expect(today).not.toContain(old);
    }
  });

  it("is the only one of the three that is tinted", () => {
    render(<CalendarNarrowLayout {...props} />);
    for (const name of ["scheduleScreen.prev", "scheduleScreen.next"]) {
      expect(classesOf(name)).not.toContain("bg-lumen-accent-subtle");
    }
  });
});

describe("#1558 — the narrow month steppers meet the touch floor", () => {
  it.each(["scheduleScreen.prev", "scheduleScreen.next"])(
    "floors %s in both directions",
    (name) => {
      render(<CalendarNarrowLayout {...props} />);
      const cls = screen.getByRole("button", { name }).className;
      expect(cls).toContain("min-h-lumen-tap-touch");
      expect(cls).toContain("min-w-lumen-tap-touch");
      // The painted box is untouched — only the hit area grew.
      expect(cls).toContain("size-8");
    },
  );
});
