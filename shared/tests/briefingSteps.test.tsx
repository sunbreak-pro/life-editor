import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import {
  BriefingView,
  type BriefingData,
  type BriefingLabels,
  type BriefingSteps,
} from "../src/components";
import { CARD_BTN_TAP, WRAP_BTN_TAP } from "../src/components/styleTokens";
import en from "../src/i18n/locales/en.json";
import ja from "../src/i18n/locales/ja.json";

/*
 * #2989 — the morning paper read one step at a time: a band of steps under
 * the date, one block on screen, back / next under it, and motion that moves
 * the eye to the next press. The view takes it on through `steps`; without
 * it the paper stays one column (briefingView.test.tsx guards that side).
 *
 * jsdom runs no animation and lays nothing out, so what is pinned here is the
 * classes that carry the motion and the wrap, and the keyframes they name in
 * tokens.css. How they look and move is the real-browser check's.
 */

const LABELS: BriefingLabels = {
  masthead: "BRIEFING",
  focusLabel: "FROM LAST NIGHT",
  aiTitle: "A WORD ON YESTERDAY",
  aiSource: "Claude",
  noFocus: "No focus",
  goalMark: "Goals:",
  scheduleTitle: "TODAY'S SCHEDULE",
  noSchedule: "Nothing scheduled",
  noTodos: "No todos today",
  routineTag: "Routine",
  allDay: "All day",
  timeColumn: "Time",
  eventsColumn: "Events",
  todosColumn: "Todos",
  untimed: "No time",
  ongoing: "Now on",
  nowLine: "Current time",
  columnSwitch: "Columns",
  addEvent: "Add an event",
  addTodo: "Add a todo",
  moreCount: (count: number) => `+${count} more`,
  close: "Close",
  carryoverTitle: "CARRYOVER",
  todoStatus: "Status",
  statusNotStarted: "Not started",
  statusDone: "Done",
  editInTodos: "Edit in Todos",
  editInTodosFor: (title: string) => `Edit in Todos: ${title}`,
};

const DATA: BriefingData = {
  dateLine: "2026-12-12",
  briefing: { paragraphs: ["Yesterday went well."] },
  schedule: [
    {
      id: "s1",
      title: "Morning standup",
      startTime: "09:00",
      completed: false,
      isRoutine: false,
      isAllDay: false,
    },
  ],
  todos: [],
  carryover: [],
  todoNodes: [],
};

const FOCUS = LABELS.focusLabel;
const AI = LABELS.aiTitle;
const GOALS = "GOALS AHEAD";
const SCHEDULE = LABELS.scheduleTitle;

function makeSteps(): BriefingSteps {
  return {
    labels: {
      nav: "Morning paper contents",
      goalsTitle: GOALS,
      next: (position) => `Next (${position})`,
      back: "Back",
      finish: "Open the schedule and start the day",
    },
    onFinish: vi.fn(),
  };
}

const GOALS_SLOT = <section>Goals block</section>;

function renderSteps(
  props: Partial<Parameters<typeof BriefingView>[0]> = {},
) {
  const steps = props.steps ?? makeSteps();
  const view = (over: Partial<Parameters<typeof BriefingView>[0]> = {}) => (
    <BriefingView
      loading={false}
      data={DATA}
      labels={LABELS}
      focusText="Start with the hard one."
      goalsSlot={GOALS_SLOT}
      onToggleTodo={vi.fn()}
      onOpenItem={vi.fn()}
      onAddItem={vi.fn()}
      {...props}
      steps={steps}
      {...over}
    />
  );
  const result = render(view());
  return {
    ...result,
    steps,
    rerenderWith: (over: Partial<Parameters<typeof BriefingView>[0]>) =>
      result.rerender(view(over)),
  };
}

const band = () =>
  screen.getByRole("navigation", { name: "Morning paper contents" });
const bandButton = (name: string) =>
  within(band()).getByRole("button", { name });
/** The block on screen — a group named after its step. */
const stepBody = () =>
  document.querySelector<HTMLElement>("[data-briefing-step]")!;
const fills = () =>
  [...band().querySelectorAll("[data-briefing-step-fill]")].map((el) =>
    el.getAttribute("data-briefing-step-fill"),
  );
const nextButton = () => screen.getByRole("button", { name: /^Next \(/ });
/** Back is as tall as its neighbour on a phone, whichever that is. */
const expectBackFillsTheRow = () => {
  const back = screen.getByRole("button", { name: "Back" });
  expect(back).toHaveClass(
    "h-10",
    "max-md:self-stretch",
    ...WRAP_BTN_TAP.split(" "),
  );
  // A fixed phone height would win over the stretch.
  expect(back).not.toHaveClass("max-md:h-lumen-control-narrow");
};

describe("the morning paper read one step at a time (#2989)", () => {
  it("opens on the first step, with the band naming every step in order", () => {
    renderSteps();
    const names = within(band())
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual([FOCUS, AI, GOALS, SCHEDULE]);
    expect(bandButton(FOCUS).getAttribute("aria-current")).toBe("step");
    expect(bandButton(AI).getAttribute("aria-current")).toBeNull();

    expect(stepBody().getAttribute("data-briefing-step")).toBe("focus");
    expect(screen.getByRole("group", { name: FOCUS })).toBe(stepBody());
    expect(screen.getByText("Start with the hard one.")).toBeTruthy();
    // Only the step on screen is mounted.
    expect(screen.queryByText("Yesterday went well.")).toBeNull();
    expect(screen.queryByText("Goals block")).toBeNull();
    expect(document.querySelector("[data-briefing-table]")).toBeNull();
  });

  it("fills a whole segment per step read, never part of one", () => {
    renderSteps();
    expect(fills()).toEqual(["full", "empty", "empty", "empty"]);
    fireEvent.click(nextButton());
    expect(fills()).toEqual(["full", "full", "empty", "empty"]);
    fireEvent.click(bandButton(SCHEDULE));
    expect(fills()).toEqual(["full", "full", "full", "full"]);
    const widths = [
      ...band().querySelectorAll("[data-briefing-step-fill]"),
    ].map((el) => el.className.match(/\bw-(full|0)\b/)?.[0]);
    expect(widths).toEqual(["w-full", "w-full", "w-full", "w-full"]);
  });

  it("names where next goes: the next step's number over the total, and its name", () => {
    renderSteps();
    const next = nextButton();
    expect(next.textContent).toContain("Next (2 / 4)");
    expect(next.textContent).toContain(AI);

    fireEvent.click(next);
    expect(stepBody().getAttribute("data-briefing-step")).toBe("ai");
    expect(screen.getByText("Yesterday went well.")).toBeTruthy();
    expect(nextButton().textContent).toContain("Next (3 / 4)");
    expect(nextButton().textContent).toContain(GOALS);
  });

  it("slides the next step in from the right and the previous one from the left", () => {
    renderSteps();
    // The paper as it opens does not slide; the section already rises.
    expect(stepBody().className).not.toMatch(/le-step-(next|prev)/);

    fireEvent.click(nextButton());
    expect(stepBody().className).toContain("le-step-next");

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(stepBody().getAttribute("data-briefing-step")).toBe("focus");
    expect(stepBody().className).toContain("le-step-prev");
  });

  it("jumps from the band, either way, with the matching slide", () => {
    renderSteps();
    fireEvent.click(bandButton(SCHEDULE));
    expect(stepBody().getAttribute("data-briefing-step")).toBe("schedule");
    expect(stepBody().className).toContain("le-step-next");
    expect(document.querySelector("[data-briefing-table]")).not.toBeNull();
    expect(bandButton(SCHEDULE).getAttribute("aria-current")).toBe("step");

    fireEvent.click(bandButton(GOALS));
    expect(stepBody().getAttribute("data-briefing-step")).toBe("goals");
    expect(stepBody().className).toContain("le-step-prev");
    expect(screen.getByText("Goals block")).toBeTruthy();
  });

  it("has no back on the first step, and back on every other", () => {
    renderSteps();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.click(nextButton());
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
  });

  it("ends on a button that opens the schedule, with back still there", () => {
    const { steps } = renderSteps();
    fireEvent.click(bandButton(SCHEDULE));
    expect(screen.queryByRole("button", { name: /^Next \(/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Open the schedule and start the day",
      }),
    );
    expect(steps.onFinish).toHaveBeenCalledTimes(1);
  });

  it("leaves out the comment on a day without one and the goals until they are read", () => {
    renderSteps({ data: { ...DATA, briefing: null }, goalsSlot: null });
    const names = within(band())
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual([FOCUS, SCHEDULE]);
    expect(nextButton().textContent).toContain("Next (2 / 2)");
    expect(screen.queryByText(AI)).toBeNull();
    expect(screen.queryByText(GOALS)).toBeNull();
  });

  it("adds the goals step once the goals land, and keeps the reader where they are", () => {
    const { rerenderWith } = renderSteps({ goalsSlot: null });
    fireEvent.click(nextButton());
    expect(stepBody().getAttribute("data-briefing-step")).toBe("ai");
    expect(nextButton().textContent).toContain("Next (3 / 3)");

    rerenderWith({ goalsSlot: GOALS_SLOT });
    expect(stepBody().getAttribute("data-briefing-step")).toBe("ai");
    expect(nextButton().textContent).toContain("Next (3 / 4)");
    expect(nextButton().textContent).toContain(GOALS);
  });

  it("starts over from the first step when the one on screen leaves the list", () => {
    const { rerenderWith } = renderSteps();
    fireEvent.click(bandButton(GOALS));
    expect(stepBody().getAttribute("data-briefing-step")).toBe("goals");

    rerenderWith({ goalsSlot: null });
    expect(stepBody().getAttribute("data-briefing-step")).toBe("focus");
    expect(bandButton(FOCUS).getAttribute("aria-current")).toBe("step");
  });

  it("keeps the step across a skeleton in between", () => {
    const { rerenderWith } = renderSteps();
    fireEvent.click(bandButton(SCHEDULE));
    rerenderWith({ loading: true });
    expect(document.querySelector("[data-briefing-step]")).toBeNull();
    rerenderWith({ loading: false });
    expect(stepBody().getAttribute("data-briefing-step")).toBe("schedule");
  });

  it("goes back to the top of the paper's scroll area on every change", () => {
    const steps = makeSteps();
    render(
      <div data-testid="scroller" style={{ overflowY: "auto" }}>
        <BriefingView
          loading={false}
          data={DATA}
          labels={LABELS}
          focusText={null}
          goalsSlot={GOALS_SLOT}
          onToggleTodo={vi.fn()}
          onOpenItem={vi.fn()}
          onAddItem={vi.fn()}
          steps={steps}
        />
      </div>,
    );
    const scroller = screen.getByTestId("scroller");
    let top = 500;
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value;
      },
    });

    fireEvent.click(nextButton());
    expect(top).toBe(0);

    top = 320;
    fireEvent.click(bandButton(SCHEDULE));
    expect(top).toBe(0);
  });

  it("moves the focus to the new step after back / next, and leaves it on the band", () => {
    renderSteps();
    fireEvent.click(nextButton());
    expect(document.activeElement).toBe(stepBody());
    expect(stepBody().getAttribute("aria-label")).toBe(AI);

    const target = bandButton(SCHEDULE);
    target.focus();
    fireEvent.click(target);
    expect(document.activeElement).toBe(target);

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(document.activeElement).toBe(stepBody());
    expect(stepBody().getAttribute("aria-label")).toBe(GOALS);
  });

  it("raises the buttons after the body and nudges only the next arrow", () => {
    renderSteps();
    const controls = document.querySelector("[data-briefing-step-controls]")!;
    expect(controls.className).toContain("le-step-late");
    expect(nextButton().querySelector(".le-step-nudge")).not.toBeNull();

    fireEvent.click(bandButton(SCHEDULE));
    const finish = screen.getByRole("button", {
      name: "Open the schedule and start the day",
    });
    expect(finish.querySelector(".le-step-nudge")).toBeNull();
  });

  it("wraps a step name at phrase breaks instead of cutting it", () => {
    renderSteps();
    for (const button of within(band()).getAllByRole("button")) {
      const name = button.querySelector(":scope > span:not([aria-hidden])")!;
      expect(name.className).toContain("whitespace-normal");
      expect(name.className).toContain("[word-break:auto-phrase]");
      expect(name.className).not.toMatch(/\b(truncate|line-clamp-\d)\b/);
      // A bar over a name that may take two lines: not a one-line control, so
      // the phone's one height leaves it alone (#3215).
      expect(button.className).toContain("max-md:min-h-11");
    }
  });

  it("levels back with the two-line next on a phone, and shrinks neither (#3215)", () => {
    renderSteps();
    fireEvent.click(nextButton());
    // Two lines: which step comes next, over its name.
    expect(nextButton()).toHaveClass("min-h-12");
    for (const cls of [...CARD_BTN_TAP.split(" "), ...WRAP_BTN_TAP.split(" ")]) {
      expect(nextButton()).not.toHaveClass(cls);
    }

    expectBackFillsTheRow();
  });

  it("stands finish at the phone's control height, with back level beside it (#3215)", () => {
    renderSteps();
    fireEvent.click(bandButton(SCHEDULE));
    expectBackFillsTheRow();
    // The sentence may wrap on a phone, so its box grows with a second line.
    const finish = screen.getByRole("button", {
      name: "Open the schedule and start the day",
    });
    expect(finish).toHaveClass("min-h-12", ...WRAP_BTN_TAP.split(" "));
  });

  it("stays one column, with no band, when the host does not ask for steps", () => {
    render(
      <BriefingView
        loading={false}
        data={DATA}
        labels={LABELS}
        focusText="Start with the hard one."
        goalsSlot={GOALS_SLOT}
        onToggleTodo={vi.fn()}
        onOpenItem={vi.fn()}
        onAddItem={vi.fn()}
      />,
    );
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(document.querySelector("[data-briefing-step]")).toBeNull();
    expect(screen.getByText("Start with the hard one.")).toBeTruthy();
    expect(screen.getByText("Yesterday went well.")).toBeTruthy();
    expect(screen.getByText("Goals block")).toBeTruthy();
    expect(document.querySelector("[data-briefing-table]")).not.toBeNull();
  });
});

describe("the step motion in tokens.css (#2989)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const css = readFileSync(
    join(here, "../src/styles/tokens.css"),
    "utf8",
  ).replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (name: string) =>
    new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

  it.each(["le-step-next", "le-step-prev", "le-step-late", "le-step-nudge"])(
    "declares %s and its keyframes",
    (name) => {
      expect(css).toMatch(new RegExp(`@keyframes\\s+${name}\\s*\\{`));
      expect(rule(name)).toMatch(new RegExp(`animation:\\s*${name}\\b`));
    },
  );

  it.each(["le-step-next", "le-step-prev", "le-step-late", "le-step-nudge"])(
    "%s holds no transform once it ends (#2497)",
    (name) => {
      expect(rule(name)).not.toMatch(/\b(both|forwards)\b/);
    },
  );

  it("slides from the side the reader heads to", () => {
    expect(css).toMatch(
      /@keyframes\s+le-step-next\s*\{[^@]*translateX\(28px\)/,
    );
    expect(css).toMatch(
      /@keyframes\s+le-step-prev\s*\{[^@]*translateX\(-28px\)/,
    );
  });
});

describe("the step copy (#2989)", () => {
  it.each([
    ["en", en],
    ["ja", ja],
  ])("is in the %s catalog, with the position placeholder", (_lang, cat) => {
    const steps = (cat as { briefing: { steps: Record<string, string> } })
      .briefing.steps;
    expect(Object.keys(steps).sort()).toEqual([
      "back",
      "finish",
      "nav",
      "next",
    ]);
    expect(steps.next).toContain("{{position}}");
  });
});
