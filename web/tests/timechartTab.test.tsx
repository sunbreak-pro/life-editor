import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
 * Schedule's Timechart tab (#3003): its four states, the names its bars and
 * marks carry, and the narrow layout. Positions are checked as the percents
 * written into `style` — jsdom has no layout, so the drawn pixels are
 * chat-main's check in a real browser.
 *
 * Today is Wednesday 2026-12-16, so the month scale it opens on shows
 * 2026-11-01 up to 2027-03-01 (120 days). Only Date is faked.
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

const GOALS: Goal[] = [
  goal({ id: "g-dec", title: "Ship the timechart" }),
  goal({
    id: "g-late",
    title: "Clear the backlog",
    periodKey: "2026-11",
  }),
];

const TODOS = [
  makeTodo({
    id: "t-1",
    title: "Write the rows",
    status: "DONE",
    scheduledAt: new Date(2026, 11, 10, 9, 0).toISOString(),
    isAllDay: true,
  }),
  makeTodo({
    id: "t-2",
    title: "Draw the axis",
    status: "NOT_STARTED",
    scheduledAt: new Date(2026, 11, 20, 9, 0).toISOString(),
    isAllDay: true,
  }),
  makeTodo({ id: "t-3", title: "Think it over", status: "NOT_STARTED" }),
];

const LINKS = [
  { id: "l-1", goalId: "g-dec", todoId: "t-1", isDeleted: false },
  { id: "l-2", goalId: "g-dec", todoId: "t-2", isDeleted: false },
];

function makeDS(over: Partial<Record<keyof DataService, unknown>> = {}) {
  return stubDataService({
    fetchGoals: vi.fn().mockResolvedValue(GOALS),
    fetchTodoTree: vi.fn().mockResolvedValue(TODOS),
    fetchGoalTodoLinks: vi.fn().mockResolvedValue(LINKS),
    ...over,
  });
}

function renderList(ds: DataService) {
  const { wrapper: SyncWrapper } = createBumpableSync();
  return render(
    <SyncWrapper>
      <TimechartTab dataService={ds} />
    </SyncWrapper>,
  );
}

/** The tab, on the chart of every goal and todo (#3004: it opens on a list). */
async function renderTab(ds: DataService) {
  const rendered = renderList(ds);
  await openAllChart();
  return rendered;
}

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
  delete (window as Partial<Window>).matchMedia;
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe("TimechartTab — the four states (#3003)", () => {
  it("shows skeleton rows in the chart's frame while loading", () => {
    // The chart's own frame: the tab shows its list over the first read.
    renderLoadingTimechart("2026-12-16");
    const status = screen.getByRole("status", {
      name: i18n.t("timechart.loading"),
    });
    expect(status.getAttribute("aria-busy")).toBe("true");
    // The same frame: the toolbar and the axis are already up.
    screen.getByRole("tablist", { name: i18n.t("timechart.scaleLabel") });
    expect(
      document.querySelector("[data-timechart-column-head]"),
    ).not.toBeNull();
  });

  it("explains the chart when there is no goal and no todo", async () => {
    await renderTab(
      makeDS({
        fetchGoals: vi.fn().mockResolvedValue([]),
        fetchTodoTree: vi.fn().mockResolvedValue([]),
      }),
    );
    await screen.findByText(i18n.t("timechart.empty"));
    expect(
      screen.queryByRole("list", { name: i18n.t("timechart.chartLabel") }),
    ).toBeNull();
  });

  it("offers a retry when the read fails, and reads again on it", async () => {
    const fetchGoals = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(GOALS);
    // The first read is the list's (#3004): it offers the retry.
    renderList(makeDS({ fetchGoals }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(i18n.t("timechart.loadFailed"));
    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("common.retry") }),
    );

    await openAllChart();
    await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
    expect(fetchGoals).toHaveBeenCalledTimes(2);
  });

  it("draws the goals and todos once the read lands", async () => {
    await renderTab(makeDS());
    const list = await screen.findByRole("list", {
      name: i18n.t("timechart.chartLabel"),
    });
    expect(list.querySelectorAll('[data-row-kind="goal"]')).toHaveLength(2);
    expect(list.querySelectorAll('[data-row-kind="todo"]')).toHaveLength(3);
    expect(list.querySelector('[data-row-kind="looseHead"]')).not.toBeNull();
    // Today's line and its tag.
    expect(document.querySelector("[data-timechart-today]")).not.toBeNull();
    expect(
      document.querySelector("[data-timechart-today-tag]")?.textContent,
    ).toBe(i18n.t("scheduleScreen.today"));
  });
});

describe("TimechartTab — bars and marks (#3003)", () => {
  it("names each bar with its title, period, state and progress", async () => {
    await renderTab(makeDS());
    const bar = await screen.findByRole("button", {
      name: "月の目標「Ship the timechart」 12/1 – 12/31、取り組み中、Todo 1/2 完了",
    });
    expect(bar.getAttribute("data-bar-state")).toBe("now");
    // December is days 30–60 of the 120 on the month scale.
    expect(bar.style.left).toBe(`${(30 / 120) * 100}%`);
    expect(bar.style.width).toBe(`${(31 / 120) * 100}%`);
    // Half its todos done: half the bar filled.
    expect(
      (bar.querySelector("[data-bar-fill]") as HTMLElement).style.width,
    ).toBe("50%");

    // How it moves is its description, read after the name (#3067).
    const hint = document.getElementById(
      bar.getAttribute("aria-describedby") ?? "",
    );
    expect(hint?.textContent).toBe(i18n.t("timechart.barHint"));

    const late = screen.getByRole("button", {
      name: "月の目標「Clear the backlog」 11/1 – 11/30、期間を過ぎた",
    });
    expect(late.getAttribute("data-bar-state")).toBe("late");
  });

  it("stripes a late bar and its legend swatch, and no other state (#3074)", async () => {
    await renderTab(makeDS());
    const late = await screen.findByRole("button", {
      name: "月の目標「Clear the backlog」 11/1 – 11/30、期間を過ぎた",
    });
    const now = screen.getByRole("button", {
      name: "月の目標「Ship the timechart」 12/1 – 12/31、取り組み中、Todo 1/2 完了",
    });
    // jsdom applies no stylesheet, so the class is as far as this can see.
    const striped = (el: Element | null | undefined): boolean =>
      el?.className.includes("repeating-linear-gradient") ?? false;
    expect(striped(late)).toBe(true);
    expect(striped(now)).toBe(false);

    // The legend reads the same look, so the swatch cannot drift from the bar.
    const legend = document.querySelector("[data-timechart-legend]");
    const stripedSwatches = [...(legend?.querySelectorAll("li") ?? [])]
      .filter((li) => striped(li.querySelector("span")))
      .map((li) => li.textContent);
    expect(stripedSwatches).toEqual([i18n.t("timechart.legend.late")]);
  });

  it("names each ◆ with its title, day and state", async () => {
    await renderTab(makeDS());
    // A button since #3068: pressing it picks the todo.
    const done = await screen.findByRole("button", {
      name: "Todo「Write the rows」 12/10、完了",
    });
    expect(done.getAttribute("data-mark-state")).toBe("done");
    expect(done.style.left).toBe(`${(39.5 / 120) * 100}%`);
    screen.getByRole("button", { name: "Todo「Draw the axis」 12/20、未完了" });
  });

  it("tags a todo with no date instead of drawing a ◆", async () => {
    await renderTab(makeDS());
    await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
    const tags = document.querySelectorAll("[data-timechart-undated]");
    expect(tags).toHaveLength(1);
    expect(tags[0]?.textContent).toBe(i18n.t("timechart.undated"));
  });

  it("folds a goal's todos away and back", async () => {
    await renderTab(makeDS());
    // Named by the title alone; open or closed is `aria-expanded` (#3068).
    const fold = await screen.findByRole("button", {
      name: "Ship the timechart",
      expanded: true,
    });
    fireEvent.click(fold);
    expect(screen.queryByText("Write the rows")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Ship the timechart", expanded: false }),
    );
    screen.getByText("Write the rows");
  });

  it("moves the range with the arrows and comes back on 今日", async () => {
    await renderTab(makeDS());
    await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
    const range = () =>
      document.querySelector("[data-timechart-range]")?.textContent;
    const opening = range();

    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("scheduleScreen.next") }),
    );
    expect(range()).not.toBe(opening);
    fireEvent.click(
      screen.getByRole("button", { name: i18n.t("scheduleScreen.today") }),
    );
    expect(range()).toBe(opening);
  });

  it("switches the scale and redraws the axis", async () => {
    await renderTab(makeDS());
    await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
    fireEvent.click(
      screen.getByRole("tab", { name: i18n.t("timechart.scales.week") }),
    );
    // Five weeks from Sunday 12-06: December is cut at both ends.
    const bar = screen.getByRole("button", {
      name: /^月の目標「Ship the timechart」/,
    });
    expect(bar.getAttribute("data-clipped-start")).toBe("true");
    expect(bar.getAttribute("data-clipped-end")).toBeNull();
    expect(bar.style.left).toBe("0%");
  });
});

describe("TimechartTab — narrow (#3003)", () => {
  it("has a label column when wide", async () => {
    await renderTab(makeDS());
    await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
    expect(
      document.querySelector("[data-timechart-column-head]"),
    ).not.toBeNull();
  });

  it("drops the label column and keeps each title above its bar", async () => {
    setNarrow();
    await renderTab(makeDS());
    const list = await screen.findByRole("list", {
      name: i18n.t("timechart.chartLabel"),
    });
    expect(document.querySelector("[data-timechart-column-head]")).toBeNull();
    // Each goal row is a column: the title line, then the track under it.
    const row = list.querySelector('[data-row-kind="goal"]') as HTMLElement;
    expect(row.className).toContain("flex-col");
    const label = row.querySelector(
      "[data-timechart-row-label]",
    ) as HTMLElement;
    expect(label.className).toContain("sticky");
    expect(label.className).toContain("left-0");
    // November's goal starts first, so it is the first row.
    expect(label.textContent).toContain("Clear the backlog");
    // The chart scrolls on its own; the page does not.
    const scroller = document.querySelector(
      "[data-timechart-scroll]",
    ) as HTMLElement;
    expect(scroller.className).toContain("overflow-auto");
    expect(scroller.className).toContain("min-w-0");
  });

  it("shows the empty state at narrow width too", async () => {
    setNarrow();
    await renderTab(
      makeDS({
        fetchGoals: vi.fn().mockResolvedValue([]),
        fetchTodoTree: vi.fn().mockResolvedValue([]),
      }),
    );
    await waitFor(() => screen.getByText(i18n.t("timechart.empty")));
    expect(document.querySelector("[data-timechart-column-head]")).toBeNull();
  });
});
