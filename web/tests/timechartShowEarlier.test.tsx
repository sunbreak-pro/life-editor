import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { i18n, type DataService, type Goal } from "@life-editor/shared";
import { TimechartTab } from "../src/schedule/TimechartTab";
import {
  createBumpableSync,
  makeTodo,
  openAllChart,
  renderLoadingTimechart,
  stubDataService,
} from "./helpers";

/*
 * #3118 — the 「もっと見る」 band between the timechart's label column and
 * its first day: it widens the range into the past only, the toolbar's
 * 今日 / arrows / scale put it back, and it moves every date-side layer right
 * by its 28px.
 *
 * Today is Wednesday 2026-12-16: the month scale opens on 2026-11-01 up to
 * 2027-03-01 (120 days), and one press makes it 2026-09-01 (181 days).
 * Positions are read from `style` (jsdom has no layout); the drawn pixels and
 * the slide are chat-main's check in a real browser.
 */

function goal(over: Partial<Goal> & Pick<Goal, "id">): Goal {
  return {
    title: over.id,
    periodKind: "month",
    periodKey: "2026-12",
    sortOrder: 0,
    parentGoalId: null,
    manualAchievedAt: null,
    periodEndDecision: null,
    decidedAt: null,
    carriedFromGoalId: null,
    legacyKey: null,
    isDeleted: false,
    createdAt: "2026-11-01T00:00:00Z",
    updatedAt: "2026-11-01T00:00:00Z",
    ...over,
  };
}

const DEC_BAR = /^月の目標「Ship the timechart」/;

function makeDS(over: Partial<Record<keyof DataService, unknown>> = {}) {
  return stubDataService({
    fetchGoals: vi
      .fn()
      .mockResolvedValue([goal({ id: "g-dec", title: "Ship the timechart" })]),
    fetchTodoTree: vi.fn().mockResolvedValue([
      makeTodo({
        id: "t-1",
        title: "Write the rows",
        status: "NOT_STARTED",
        scheduledAt: new Date(2026, 11, 10, 9, 0).toISOString(),
        isAllDay: true,
      }),
    ]),
    fetchGoalTodoLinks: vi
      .fn()
      .mockResolvedValue([
        { id: "l-1", goalId: "g-dec", todoId: "t-1", isDeleted: false },
      ]),
    ...over,
  });
}

async function renderTab(ds: DataService = makeDS()): Promise<void> {
  const { wrapper: SyncWrapper } = createBumpableSync();
  render(
    <SyncWrapper>
      <TimechartTab dataService={ds} />
    </SyncWrapper>,
  );
  await openAllChart();
}

async function mount(ds?: DataService): Promise<void> {
  await renderTab(ds);
  await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
}

const band = (): HTMLElement =>
  screen.getByRole("button", { name: i18n.t("timechart.showEarlierName") });
const queryBand = (): Element | null =>
  document.querySelector("[data-timechart-earlier]");
const rangeText = (): string | null | undefined =>
  document.querySelector("[data-timechart-range]")?.textContent;
const scroller = (): HTMLElement =>
  document.querySelector("[data-timechart-scroll]") as HTMLElement;
const click = (name: string): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};

function setNarrow(): void {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 16, 12, 0, 0));
  localStorage.clear();
  await i18n.changeLanguage("ja");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as Partial<Window>).matchMedia;
  document.documentElement.removeAttribute("data-reduce-motion");
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the 「もっと見る」 band (#3118)", () => {
  it("sits right of the column, named by its words, with the words stacked", async () => {
    await mount();
    const el = band();
    expect(el.getAttribute("aria-label")).toBe("もっと見る（前の期間へ広げる）");
    expect(el.style.left).toBe("300px");
    expect(el.style.width).toBe("28px");
    // A keyboard focus brings it out from under the column.
    const letters = el.querySelectorAll("[aria-hidden] > span");
    expect([...letters].map((s) => s.textContent)).toEqual([
      "も",
      "っ",
      "と",
      "見",
      "る",
    ]);
  });

  it("comes before the rows, and the keyboard brings it out from under the column", async () => {
    await mount();
    const el = band();
    const list = screen.getByRole("list", {
      name: i18n.t("timechart.chartLabel"),
    });
    expect(
      el.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // A pointer's focus leaves the scroll alone: the band would move from
    // under the press.
    const matches = vi.spyOn(el, "matches").mockReturnValue(false);
    scroller().scrollLeft = 61;
    fireEvent.focus(el);
    expect(scroller().scrollLeft).toBe(61);

    matches.mockReturnValue(true);
    fireEvent.focus(el);
    expect(matches).toHaveBeenLastCalledWith(":focus-visible");
    expect(scroller().scrollLeft).toBe(0);
  });

  it("is named in English too", async () => {
    await i18n.changeLanguage("en");
    await renderTab();
    await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
    expect(band().getAttribute("aria-label")).toBe("More (show earlier dates)");
    expect(band().textContent).toBe("More");
  });

  it("moves every date-side layer right by its width", async () => {
    await mount();
    const today = document.querySelector("[data-timechart-today]");
    expect((today?.parentElement as HTMLElement).style.left).toBe("328px");
    const track = document.querySelector(
      "[data-timechart-track]",
    ) as HTMLElement;
    expect(track.style.marginLeft).toBe("28px");
    // The rows' lines are drawn by their cells, so none crosses under the
    // column for the band to show through.
    const row = document.querySelector('[data-row-kind="goal"]') as HTMLElement;
    expect(row.className).not.toContain("border-b");
    expect(track.className).toContain("border-b");
    expect(
      (row.querySelector("[data-timechart-row-label]") as HTMLElement)
        .className,
    ).toContain("border-b");
    // Under the last row, the column's own background.
    const fill = document.querySelector(
      "[data-timechart-column-fill]",
    ) as HTMLElement;
    expect(fill.style.width).toBe("300px");
    expect(fill.className).toContain("sticky");
  });

  it("follows the column's width", async () => {
    await mount();
    fireEvent.keyDown(
      screen.getByRole("separator", { name: i18n.t("timechart.columnResize") }),
      { key: "ArrowRight" },
    );
    expect(band().style.left).toBe("316px");
    const today = document.querySelector("[data-timechart-today]");
    expect((today?.parentElement as HTMLElement).style.left).toBe("344px");
  });
});

describe("pressing 「もっと見る」 (#3118)", () => {
  it("widens the range into the past only and says the new one", async () => {
    await mount();
    const opening = rangeText();
    expect(
      screen.getByRole("button", { name: DEC_BAR }).style.left,
    ).toBe(`${(30 / 120) * 100}%`);

    fireEvent.click(band());
    const widened = rangeText();
    expect(widened).not.toBe(opening);
    // Same end month ("…2027年2月"): only the start moved.
    expect(widened?.slice(-7)).toBe(opening?.slice(-7));
    expect(
      screen.getByRole("button", { name: DEC_BAR }).style.left,
    ).toBe(`${(91 / 181) * 100}%`);
    expect(
      document.querySelector("[data-timechart-announce]")?.textContent,
    ).toBe(widened);

    fireEvent.click(band());
    expect(rangeText()).not.toBe(widened);
    expect(
      screen.getByRole("button", { name: DEC_BAR }).style.left,
    ).toBe(`${(153 / 243) * 100}%`);
  });

  it("goes back on 今日", async () => {
    await mount();
    const opening = rangeText();
    fireEvent.click(band());
    click(i18n.t("scheduleScreen.today"));
    expect(rangeText()).toBe(opening);
  });

  it("goes back on the arrows", async () => {
    await mount();
    click(i18n.t("scheduleScreen.next"));
    const nextOnly = rangeText();
    click(i18n.t("scheduleScreen.prev"));
    const opening = rangeText();

    fireEvent.click(band());
    click(i18n.t("scheduleScreen.next"));
    expect(rangeText()).toBe(nextOnly);
    fireEvent.click(band());
    click(i18n.t("scheduleScreen.prev"));
    expect(rangeText()).toBe(opening);
  });

  it("goes back on a scale switch", async () => {
    await mount();
    const tab = (id: "week" | "month"): void => {
      fireEvent.click(
        screen.getByRole("tab", { name: i18n.t(`timechart.scales.${id}`) }),
      );
    };
    tab("week");
    const week = rangeText();
    fireEvent.click(band());
    expect(rangeText()).not.toBe(week);
    tab("month");
    tab("week");
    expect(rangeText()).toBe(week);
  });

  it("finds a goal from before the shown range without a read", async () => {
    const ds = makeDS({
      fetchGoals: vi
        .fn()
        .mockResolvedValue([
          goal({ id: "g-aug", title: "August goal", periodKey: "2026-08" }),
        ]),
      fetchTodoTree: vi.fn().mockResolvedValue([]),
      fetchGoalTodoLinks: vi.fn().mockResolvedValue([]),
    });
    await renderTab(ds);
    // Nothing in Nov – Feb: the words, and the band still offered.
    const words = await screen.findByText(i18n.t("timechart.noRows"));
    expect(words.style.left).toBe("328px");
    expect(queryBand()).not.toBeNull();
    const reads = vi.mocked(ds.fetchGoals).mock.calls.length;

    fireEvent.click(band()); // from 2026-09-01: August still off
    expect(screen.queryByText("August goal")).toBeNull();
    fireEvent.click(band()); // from 2026-07-01
    screen.getByRole("button", { name: /^月の目標「August goal」/ });
    expect(vi.mocked(ds.fetchGoals).mock.calls.length).toBe(reads);
  });
});

describe("where the band is not (#3118)", () => {
  it("is not drawn at the phone width, and nothing moves for it", async () => {
    setNarrow();
    await mount();
    expect(queryBand()).toBeNull();
    const today = document.querySelector("[data-timechart-today]");
    expect(parseFloat((today?.parentElement as HTMLElement).style.left)).toBe(0);
    const row = document.querySelector('[data-row-kind="goal"]') as HTMLElement;
    expect(row.className).toContain("border-b");
    expect(
      (row.querySelector("[data-timechart-track]") as HTMLElement).style
        .marginLeft,
    ).toBe("");
  });

  it("is not drawn while loading, but its room is kept", () => {
    // The chart's own frame: the tab shows its list over the first read.
    renderLoadingTimechart("2026-12-16");
    screen.getByRole("status", { name: i18n.t("timechart.loading") });
    expect(queryBand()).toBeNull();
    const track = document.querySelector(
      "[data-timechart-skeleton-track]",
    ) as HTMLElement;
    expect(track.style.marginLeft).toBe("28px");
    const today = document.querySelector("[data-timechart-today]");
    expect((today?.parentElement as HTMLElement).style.left).toBe("328px");
  });
});

describe("the scroll on a press (#3118)", () => {
  // A 1000px frame: column 300, band 28, 672px of track floor; the month
  // scale's 840px track (7px a day) is not stretched, nor is the widened one.
  function frame(): void {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  }
  // Opening: today (day 45.5) a quarter into the 700px of visible dates.
  const OPEN = 328 + 45.5 * 7 - 300 - 0.25 * 700;

  it("holds the dates in place, then slides smoothly left", async () => {
    document.documentElement.setAttribute("data-reduce-motion", "off");
    frame();
    await mount();
    const el = scroller();
    expect(el.scrollLeft).toBeCloseTo(OPEN);
    const scrollTo = vi.fn();
    el.scrollTo = scrollTo as unknown as typeof el.scrollTo;

    fireEvent.click(band());
    // 61 days (Sep + Oct) at 7px went in before the dates.
    expect(el.scrollLeft).toBeCloseTo(OPEN + 61 * 7);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    const [arg] = scrollTo.mock.calls[0] as [ScrollToOptions];
    expect(arg.behavior).toBe("smooth");
    // 427px added, under 80% of 700: the slide shows all of them.
    expect(arg.left).toBeCloseTo(OPEN);
  });

  it("jumps instead of sliding when motion is reduced", async () => {
    document.documentElement.setAttribute("data-reduce-motion", "reduce");
    frame();
    await mount();
    const el = scroller();
    const scrollTo = vi.fn();
    el.scrollTo = scrollTo as unknown as typeof el.scrollTo;

    fireEvent.click(band());
    expect(scrollTo).not.toHaveBeenCalled();
    expect(el.scrollLeft).toBeCloseTo(OPEN);
  });

  it("sets the scroll outright where there is no scrollTo", async () => {
    document.documentElement.setAttribute("data-reduce-motion", "off");
    frame();
    await mount();
    const el = scroller();
    Object.defineProperty(el, "scrollTo", {
      configurable: true,
      value: undefined,
    });
    fireEvent.click(band());
    expect(el.scrollLeft).toBeCloseTo(OPEN);
  });

  it("leaves the scroll alone on the toolbar's arrows", async () => {
    frame();
    await mount();
    const el = scroller();
    el.scrollLeft = 200;
    click(i18n.t("scheduleScreen.next"));
    expect(el.scrollLeft).toBe(200);
  });
});
