import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { CARD_BTN_TAP, ICON_TAP_NARROW } from "@life-editor/shared";
import { CalendarNarrowLayout } from "../src/schedule/CalendarNarrowLayout";
import type { CalendarNarrowLayoutProps } from "../src/schedule/CalendarNarrowLayout";

/*
 * #1558 → #3215 — the size of the narrow month steppers and of Today beside
 * them.
 *
 * jsdom has no layout (CLAUDE.md §7.1), so no height can be measured here; what
 * is pinned is the CLASS CONTRACT that produces it. There is no Desktop size to
 * keep, because this component renders only under `!isWide` — the Desktop
 * steppers are CalendarDesktopLayout's toolbar.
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

/** Every class that sets a height, a square or vertical padding. */
const heights = (classes: string[]): string[] =>
  classes.filter((c) =>
    /^(max-md:)?(h|min-h|max-h|size|p|py|pt|pb)-/.test(c),
  );

/*
 * #3211 — Today stood taller than the icon buttons beside it and wore the same
 * grey. It takes their height now and a tint of its own.
 */
describe("#3211 — the narrow month header's Today button", () => {
  function classesOf(name: string): string[] {
    return screen.getByRole("button", { name }).className.split(/\s+/);
  }

  it("is as tall as the steppers beside it", () => {
    render(<CalendarNarrowLayout {...props} />);
    const today = classesOf("scheduleScreen.today");
    const prev = classesOf("scheduleScreen.prev");
    // Any other height or vertical padding could make one the taller again.
    expect(heights(today)).toEqual(heights(CARD_BTN_TAP.split(" ")));
    expect(heights(prev)).toEqual(heights(ICON_TAP_NARROW.split(" ")));
    // Two constants, one token behind both of their floors.
    const floor = (classes: string[]) =>
      classes.find((c) => c.startsWith("max-md:min-h-"));
    expect(floor(today)).toBeDefined();
    expect(floor(today)).toBe(floor(prev));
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

describe("#1558 — the narrow month steppers are the phone's icon square", () => {
  it.each(["scheduleScreen.prev", "scheduleScreen.next"])(
    "squares %s",
    (name) => {
      render(<CalendarNarrowLayout {...props} />);
      const cls = screen.getByRole("button", { name }).className;
      expect(cls.split(/\s+/)).toEqual(
        expect.arrayContaining(ICON_TAP_NARROW.split(" ")),
      );
      expect(cls).not.toContain("tap-touch");
    },
  );
});
