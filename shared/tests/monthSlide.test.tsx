import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { MonthGrid, type MonthGridItem } from "../src/components";
import { MONTH_SLIDE_MS, useMonthSlide } from "../src/hooks/useMonthSlide";
import { addMonthsKey } from "../src/utils/scheduleGridLayout";

/*
 * #3002 — the Mobile month slides under the finger and on the steppers
 * (「指に付いて動く」, picked 2026-12-17).
 *
 * jsdom has no layout, so the width comes in through `measureWidth` (300px
 * here) and nothing reads a coordinate off the page. It has no matchMedia
 * either, which motionAllowed reads as "reduce motion"; the cases that move
 * set the app's own switch (`data-reduce-motion="off"`) instead. Frames and
 * the clock are driven by hand: the slide waits two frames before it starts,
 * and a fling is read off `performance.now()`.
 */

const WIDTH = 300;
const ANCHOR = "2026-08-20";

/*
 * #3178 — half a second for every slide: the release, the spring back and the
 * steppers. The strip is cleared once the transition is over, 60ms after it.
 */
const SLIDE = "transform 500ms var(--ease-lumen-out)";
const CLEARED_AFTER = 560;

const ITEMS: MonthGridItem[] = [
  { id: "a", date: "2026-08-20", title: "Dentist" },
  // In both August's grid and September's (the grids share the week of the 30th).
  { id: "b", date: "2026-08-31", title: "Rent" },
];

/* ── frames and the clock ─────────────────────────────────────────────── */

let frames = new Map<number, FrameRequestCallback>();
let frameSeq = 0;
let clock = 0;

function flushFrame() {
  const due = [...frames.values()];
  frames = new Map();
  act(() => due.forEach((cb) => cb(0)));
}

beforeEach(() => {
  frames = new Map();
  frameSeq = 0;
  clock = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(++frameSeq, cb);
    return frameSeq;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames.delete(id);
  });
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  document.documentElement.setAttribute("data-reduce-motion", "off");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-reduce-motion");
});

/* ── the month, as the narrow layout wires it ─────────────────────────── */

function Month({
  onNext,
  onPrev,
  onSelectDay,
}: {
  onNext: () => void;
  onPrev: () => void;
  onSelectDay: (k: string) => void;
}) {
  const [anchor, setAnchor] = useState(ANCHOR);
  const slide = useMonthSlide({
    monthKey: anchor,
    onNext: () => {
      onNext();
      setAnchor((k) => addMonthsKey(k, 1));
    },
    onPrev: () => {
      onPrev();
      setAnchor((k) => addMonthsKey(k, -1));
    },
    measureWidth: () => WIDTH,
  });
  return (
    <>
      <output data-testid="month">{anchor}</output>
      <button type="button" onClick={slide.prev}>
        prev
      </button>
      <button type="button" onClick={slide.next}>
        next
      </button>
      {/* 今日 / a grey day of another month: the anchor moves without a slide. */}
      <button type="button" onClick={() => setAnchor("2026-12-17")}>
        jump
      </button>
      <div data-testid="surface" {...slide.swipe}>
        <MonthGrid
          compact
          monthKey={anchor}
          selectedKey={anchor}
          items={ITEMS}
          weekdayLabels={["S", "M", "T", "W", "T", "F", "S"]}
          onSelectDay={onSelectDay}
          formatMoreCount={(n) => `+${n}`}
          ariaLabel="month"
          slide={slide.grid}
        />
      </div>
    </>
  );
}

function setup() {
  const spies = { onNext: vi.fn(), onPrev: vi.fn(), onSelectDay: vi.fn() };
  const { container } = render(<Month {...spies} />);
  const strip = () =>
    container.querySelector<HTMLElement>("[data-month-strip]")!;
  return {
    ...spies,
    strip,
    month: () => screen.getByTestId("month").textContent,
    neighbour: (side: "prev" | "next") =>
      container.querySelector<HTMLElement>(`[data-month-neighbour="${side}"]`),
    day: (key: string) => screen.getByRole("button", { name: key }),
  };
}

/** How many of the grid's live cells (not the neighbours') fall in `month` ("YYYY-MM"). */
function cellsIn(month: string): number {
  return document.querySelectorAll(`[data-month-cell^="${month}-"]`).length;
}

function pointer(type: string, clientX: number, clientY = 300): Event {
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX,
    clientY,
  });
}

const X = 200;

/** Press at X, then move through `path` ([t, x] pairs), clock and all. */
function press(target: Element, path: [number, number][], y = 300) {
  fireEvent(target, pointer("pointerdown", X, y));
  for (const [t, x] of path) {
    clock = t;
    fireEvent(target, pointer("pointermove", x, y));
  }
}

function release(target: Element, t: number, x: number) {
  clock = t;
  fireEvent(target, pointer("pointerup", x));
}

/* ── following the finger ─────────────────────────────────────────────── */

describe("the month follows the finger (#3002)", () => {
  it("moves only the day cells, by the finger's travel, with both neighbours drawn", () => {
    const h = setup();
    expect(h.neighbour("next")).toBeNull();

    press(h.day(ANCHOR), [
      [100, X - 10],
      [200, X - 50],
    ]);

    expect(h.strip().style.transform).toBe("translateX(-50px)");
    expect(h.strip().style.transition).toBe("none");
    // The weekday row is outside the strip, so it stays put.
    for (const header of screen.getAllByRole("columnheader")) {
      expect(h.strip().contains(header)).toBe(false);
    }
    for (const side of ["prev", "next"] as const) {
      const ghost = h.neighbour(side)!;
      expect(h.strip().contains(ghost)).toBe(true);
      // Out of the reading order and the Tab order.
      expect(ghost.getAttribute("aria-hidden")).toBe("true");
      expect(ghost.hasAttribute("inert")).toBe(true);
      expect(ghost.querySelector("button, [tabindex]")).toBeNull();
      // No second cell answers for a day.
      expect(ghost.querySelector("[data-month-cell]")).toBeNull();
    }
    // September's grid, drawn from the items the month already holds.
    expect(h.neighbour("next")!.textContent).toContain("Rent");
    // Only the month on screen is a grid of cells to a screen reader.
    expect(screen.getAllByRole("gridcell")).toHaveLength(42);
  });

  it("goes no further than one width either way", () => {
    const h = setup();
    press(h.day(ANCHOR), [
      [100, X - 10],
      [200, X - 600],
    ]);
    expect(h.strip().style.transform).toBe(`translateX(-${WIDTH}px)`);
  });

  it("slides in 500ms (#3178)", () => {
    expect(MONTH_SLIDE_MS).toBe(500);
  });

  it("pages once when released past 30% of the width, then slides home in 500ms", () => {
    const h = setup();
    const day = h.day(ANCHOR);
    press(day, [
      [100, X - 10],
      [200, X - 100],
    ]);
    // Held still before letting go: no fling, the distance alone decides.
    release(day, 1000, X - 100);

    expect(h.onNext).toHaveBeenCalledTimes(1);
    expect(h.onPrev).not.toHaveBeenCalled();
    // The month changed at once; the strip still shows August where it was.
    expect(h.month()).toBe("2026-09-01");
    expect(h.strip().style.transform).toBe(`translateX(${WIDTH - 100}px)`);
    expect(h.strip().style.transition).toBe("none");

    flushFrame();
    flushFrame();
    expect(h.strip().style.transform).toBe("translateX(0px)");
    expect(h.strip().style.transition).toBe(SLIDE);

    // Still sliding where 240ms would long have ended.
    act(() => vi.advanceTimersByTime(CLEARED_AFTER - 1));
    expect(h.strip().style.transform).toBe("translateX(0px)");
    expect(h.neighbour("prev")).not.toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(h.strip().style.transform).toBe("");
    expect(h.neighbour("next")).toBeNull();
  });

  it("pages back on a rightward release past 30%", () => {
    const h = setup();
    const day = h.day(ANCHOR);
    press(day, [
      [100, X + 10],
      [200, X + 100],
    ]);
    release(day, 1000, X + 100);
    expect(h.onPrev).toHaveBeenCalledTimes(1);
    expect(h.month()).toBe("2026-07-01");
    expect(h.strip().style.transform).toBe(`translateX(${100 - WIDTH}px)`);
  });

  it("springs back without paging when released short and slow", () => {
    const h = setup();
    const day = h.day(ANCHOR);
    press(day, [
      [100, X - 10],
      [200, X - 60],
    ]);
    release(day, 1000, X - 60);

    expect(h.onNext).not.toHaveBeenCalled();
    expect(h.month()).toBe(ANCHOR);
    expect(h.strip().style.transform).toBe("translateX(0px)");
    expect(h.strip().style.transition).toBe(SLIDE);
    act(() => vi.advanceTimersByTime(CLEARED_AFTER - 1));
    expect(h.strip().style.transform).toBe("translateX(0px)");
    act(() => vi.advanceTimersByTime(1));
    expect(h.strip().style.transform).toBe("");
  });

  it("pages on a fling of 56px or more at 0.4px/ms or faster, short of 30%", () => {
    const h = setup();
    const day = h.day(ANCHOR);
    press(day, [
      [100, X - 10],
      [150, X - 60],
    ]);
    // 60px is 20% of the width, but it left at (−60 − −10) / 60ms ≈ 0.83px/ms.
    release(day, 160, X - 60);
    expect(h.onNext).toHaveBeenCalledTimes(1);
  });

  it("does not page a fast flick that is shorter than 56px", () => {
    const h = setup();
    const day = h.day(ANCHOR);
    press(day, [
      [100, X - 10],
      [110, X - 40],
    ]);
    release(day, 120, X - 40);
    expect(h.onNext).not.toHaveBeenCalled();
  });

  it("leaves a vertical press and an edge press alone", () => {
    const h = setup();
    const day = h.day(ANCHOR);
    // The first 8px went down: the press is the page's scroll.
    fireEvent(day, pointer("pointerdown", X, 300));
    fireEvent(day, pointer("pointermove", X, 320));
    fireEvent(day, pointer("pointermove", X - 100, 330));
    fireEvent(day, pointer("pointerup", X - 100, 330));

    // Inside the drawer's 44px edge zone.
    fireEvent(day, pointer("pointerdown", 20));
    fireEvent(day, pointer("pointermove", 40));
    fireEvent(day, pointer("pointermove", 160));
    fireEvent(day, pointer("pointerup", 160));

    expect(h.onNext).not.toHaveBeenCalled();
    expect(h.onPrev).not.toHaveBeenCalled();
    expect(h.month()).toBe(ANCHOR);
  });

  it("does not move the strip on a vertical press", () => {
    const h = setup();
    const day = h.day(ANCHOR);
    fireEvent(day, pointer("pointerdown", X, 300));
    fireEvent(day, pointer("pointermove", X - 2, 320));
    fireEvent(day, pointer("pointermove", X - 100, 330));
    expect(h.strip().style.transform).toBe("");
    expect(h.neighbour("prev")).toBeNull();
  });

  it("does not move the strip on a press from the left edge", () => {
    const h = setup();
    const day = h.day(ANCHOR);
    fireEvent(day, pointer("pointerdown", 20));
    fireEvent(day, pointer("pointermove", 40));
    fireEvent(day, pointer("pointermove", 160));
    expect(h.strip().style.transform).toBe("");
  });

  it("does not open the day under the finger after a horizontal drag", () => {
    const h = setup();
    const day = h.day(ANCHOR);
    press(day, [
      [100, X - 10],
      [200, X - 30],
    ]);
    release(day, 1000, X - 30);
    fireEvent.click(day);
    expect(h.onSelectDay).not.toHaveBeenCalled();
  });
});

/* ── the steppers ─────────────────────────────────────────────────────── */

describe("the steppers slide the month (#3002)", () => {
  it("› brings the next month in from the right in 500ms", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    expect(h.month()).toBe("2026-09-01");
    expect(h.strip().style.transform).toBe(`translateX(${WIDTH}px)`);
    expect(h.strip().style.transition).toBe("none");
    expect(h.neighbour("prev")).not.toBeNull();

    flushFrame();
    flushFrame();
    expect(h.strip().style.transform).toBe("translateX(0px)");
    expect(h.strip().style.transition).toBe(SLIDE);
    act(() => vi.advanceTimersByTime(CLEARED_AFTER - 1));
    expect(h.strip().style.transform).toBe("translateX(0px)");
    act(() => vi.advanceTimersByTime(1));
    expect(h.strip().style.transform).toBe("");
  });

  it("‹ brings the previous month in from the left, in 500ms", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "prev" }));
    expect(h.month()).toBe("2026-07-01");
    expect(h.strip().style.transform).toBe(`translateX(-${WIDTH}px)`);
    flushFrame();
    flushFrame();
    expect(h.strip().style.transition).toBe(SLIDE);
  });

  it("counts every press from the new month, however fast they come", () => {
    const h = setup();
    const next = screen.getByRole("button", { name: "next" });
    fireEvent.click(next);
    fireEvent.click(next);
    fireEvent.click(next);
    expect(h.onNext).toHaveBeenCalledTimes(3);
    expect(h.month()).toBe("2026-11-01");
  });

  it("continues from where a slide in flight is drawn", () => {
    const h = setup();
    const prev = screen.getByRole("button", { name: "prev" });
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    flushFrame();
    flushFrame();
    // Partway home, as the browser draws it. Stubbed after the role queries,
    // which read computed styles of their own.
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      transform: "matrix(1, 0, 0, 1, 120, 0)",
    } as CSSStyleDeclaration);
    fireEvent.click(prev);
    expect(h.month()).toBe("2026-08-01");
    expect(h.strip().style.transform).toBe(`translateX(${120 - WIDTH}px)`);
  });

  it("lets a finger catch a slide in flight where it is drawn", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    flushFrame();
    flushFrame();
    const day = h.day("2026-09-01");
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      transform: "matrix(1, 0, 0, 1, 150, 0)",
    } as CSSStyleDeclaration);
    press(day, [[100, X - 10]]);
    expect(h.strip().style.transform).toBe("translateX(140px)");
    expect(h.strip().style.transition).toBe("none");
  });

  it("keeps the heading and the day cells on one month through presses mid-slide (#3178)", () => {
    const h = setup();
    const next = screen.getByRole("button", { name: "next" });
    fireEvent.click(next);
    flushFrame();
    flushFrame();
    // 300ms in: a 240ms slide would be over, a 500ms one is not.
    act(() => vi.advanceTimersByTime(300));
    expect(h.strip().style.transform).toBe("translateX(0px)");
    fireEvent.click(next);
    flushFrame();
    flushFrame();
    act(() => vi.advanceTimersByTime(300));
    fireEvent.click(next);

    expect(h.onNext).toHaveBeenCalledTimes(3);
    expect(h.month()).toBe("2026-11-01");
    expect(cellsIn("2026-11")).toBe(30);
    flushFrame();
    flushFrame();
    expect(h.strip().style.transform).toBe("translateX(0px)");
    expect(h.strip().style.transition).toBe(SLIDE);
    act(() => vi.advanceTimersByTime(CLEARED_AFTER));
    expect(h.strip().style.transform).toBe("");
    expect(h.month()).toBe("2026-11-01");
    expect(cellsIn("2026-11")).toBe(30);
  });

  it("lets a swipe page mid-slide, and the first slide's end does not cut the second (#3178)", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "next" }));
    flushFrame();
    flushFrame();
    act(() => vi.advanceTimersByTime(300));
    const day = h.day("2026-09-15");
    const drawn = vi.spyOn(window, "getComputedStyle").mockReturnValue({
      transform: "matrix(1, 0, 0, 1, 80, 0)",
    } as CSSStyleDeclaration);
    press(day, [
      [100, X - 10],
      [200, X - 200],
    ]);
    // Caught at 80px and taken 200px left: −120px is past 30% of the width.
    release(day, 1000, X - 200);
    drawn.mockRestore();

    expect(h.onNext).toHaveBeenCalledTimes(2);
    expect(h.month()).toBe("2026-10-01");
    expect(cellsIn("2026-10")).toBe(31);
    // September stays where the finger left it, one width over.
    expect(h.strip().style.transform).toBe(`translateX(${80 - 200 + WIDTH}px)`);
    // Past the moment the first slide would have been cleared.
    act(() => vi.advanceTimersByTime(CLEARED_AFTER));
    expect(h.strip().style.transform).toBe(`translateX(${80 - 200 + WIDTH}px)`);

    flushFrame();
    flushFrame();
    expect(h.strip().style.transform).toBe("translateX(0px)");
    expect(h.strip().style.transition).toBe(SLIDE);
    act(() => vi.advanceTimersByTime(CLEARED_AFTER));
    expect(h.strip().style.transform).toBe("");
    expect(h.month()).toBe("2026-10-01");
    expect(cellsIn("2026-10")).toBe(31);
  });

  it("cuts straight to a month the anchor jumps to on its own (今日, a grey day)", () => {
    const h = setup();
    fireEvent.click(screen.getByRole("button", { name: "jump" }));
    expect(h.month()).toBe("2026-12-17");
    expect(h.strip().style.transform).toBe("");
    expect(h.neighbour("next")).toBeNull();
  });
});

/* ── reduce motion ────────────────────────────────────────────────────── */

describe("reduce motion keeps the #2034 cut (#3002)", () => {
  it.each([
    // The app says reduce while the OS would allow it...
    ["the app's setting", "reduce", false],
    // ...and the OS says reduce with the app left on "system".
    ["the OS setting", null, true],
  ])("under %s: no transform, and a release past 56px pages", (_, attr, os) => {
    if (attr) document.documentElement.setAttribute("data-reduce-motion", attr);
    else document.documentElement.removeAttribute("data-reduce-motion");
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: os })),
    );
    const h = setup();
    const day = h.day(ANCHOR);
    press(day, [
      [100, X - 10],
      [200, X - 80],
    ]);
    expect(h.strip().style.transform).toBe("");
    expect(h.neighbour("next")).toBeNull();
    release(day, 1000, X - 80);
    expect(h.onNext).toHaveBeenCalledTimes(1);
    expect(h.month()).toBe("2026-09-01");
    expect(h.strip().style.transform).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "next" }));
    expect(h.month()).toBe("2026-10-01");
    expect(h.strip().style.transform).toBe("");
  });
});
