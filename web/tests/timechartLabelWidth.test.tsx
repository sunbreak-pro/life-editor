import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { i18n, type DataService, type Goal } from "@life-editor/shared";
import { TimechartTab } from "../src/schedule/TimechartTab";
import {
  createBumpableSync,
  makeTodo,
  stubDataService,
  openAllChart,
} from "./helpers";

/*
 * #3117 — the width of the timechart's 「目標と Todo」 column: its handle's
 * drag, keys and double-click, the width kept on the device, a broken stored
 * value, a narrow frame, and the phone width that has no handle.
 *
 * Widths are read from the `style` the column is drawn with: jsdom has no
 * layout, so the drawn pixels are chat-main's check in a real browser.
 */

const STORAGE_KEY = "life-editor.timechart.label-width";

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

function makeDS(): DataService {
  return stubDataService({
    fetchGoals: vi
      .fn()
      .mockResolvedValue([goal({ id: "g-dec", title: "Ship the timechart" })]),
    fetchTodoTree: vi
      .fn()
      .mockResolvedValue([
        makeTodo({ id: "t-1", title: "Write the rows", status: "NOT_STARTED" }),
      ]),
    fetchGoalTodoLinks: vi
      .fn()
      .mockResolvedValue([
        { id: "l-1", goalId: "g-dec", todoId: "t-1", isDeleted: false },
      ]),
  });
}

async function mount(): Promise<void> {
  const { wrapper: SyncWrapper } = createBumpableSync();
  render(
    <SyncWrapper>
      <TimechartTab dataService={makeDS()} />
    </SyncWrapper>,
  );
  await openAllChart();
  await screen.findByRole("list", { name: i18n.t("timechart.chartLabel") });
}

const handle = (): HTMLElement =>
  screen.getByRole("separator", { name: i18n.t("timechart.columnResize") });
const now = (): string | null => handle().getAttribute("aria-valuenow");
/** The width the column's heading is drawn at, in px. */
const headWidth = (): string =>
  (document.querySelector("[data-timechart-column-head]") as HTMLElement).style
    .width;
const stored = (): string | null => localStorage.getItem(STORAGE_KEY);

// jsdom has no PointerEvent, and RTL's pointer helpers drop `button`, so a
// MouseEvent typed as the pointer event carries `clientX` and `button`.
function pointer(type: string, clientX: number, button = 0): void {
  act(() => {
    handle().dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, button, clientX }),
    );
  });
}

/**
 * A media query the test can flip, as a window crossing 768px would. Returns
 * the switch: `false` is the phone width.
 */
function fakeWidth(): (wide: boolean) => void {
  let wide = true;
  const listeners = new Set<() => void>();
  window.matchMedia = ((query: string) => ({
    get matches() {
      return wide;
    },
    media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  })) as unknown as typeof window.matchMedia;
  return (next) => {
    wide = next;
    act(() => {
      for (const fn of [...listeners]) fn();
    });
  };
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
});

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the label column's handle (#3117)", () => {
  it("is a named vertical separator on the column's heading, at 300px", async () => {
    await mount();
    const el = handle();
    expect(el.getAttribute("aria-orientation")).toBe("vertical");
    expect(el.getAttribute("aria-valuemin")).toBe("180");
    expect(el.getAttribute("aria-valuemax")).toBe("560");
    expect(now()).toBe("300");
    expect(el.getAttribute("title")).toBe(i18n.t("timechart.columnResizeTitle"));
    expect(el.tabIndex).toBe(0);
    // On the heading only, never on a row.
    expect(el.closest("[data-timechart-column-head]")).not.toBeNull();
    expect(document.querySelectorAll("[data-timechart-label-resize]")).toHaveLength(1);
    expect(headWidth()).toBe("300px");
  });

  it("is named in English too", async () => {
    await i18n.changeLanguage("en");
    await mount();
    expect(handle().getAttribute("title")).toBe(
      "Drag to resize (double-click to reset)",
    );
  });
});

describe("resizing with the keys (#3117)", () => {
  it("steps 16px with ← / → and 64px with Shift", async () => {
    await mount();
    fireEvent.keyDown(handle(), { key: "ArrowRight" });
    expect(now()).toBe("316");
    fireEvent.keyDown(handle(), { key: "ArrowRight", shiftKey: true });
    expect(now()).toBe("380");
    fireEvent.keyDown(handle(), { key: "ArrowLeft" });
    expect(now()).toBe("364");
    fireEvent.keyDown(handle(), { key: "ArrowLeft", shiftKey: true });
    expect(now()).toBe("300");
    // The whole column follows, the rows' titles with it.
    fireEvent.keyDown(handle(), { key: "ArrowRight" });
    expect(headWidth()).toBe("316px");
    const label = document.querySelector(
      "[data-timechart-row-label]",
    ) as HTMLElement;
    expect(label.style.width).toBe("316px");
  });

  it("goes to 180px on Home and 560px on End, and no further", async () => {
    await mount();
    fireEvent.keyDown(handle(), { key: "Home" });
    expect(now()).toBe("180");
    fireEvent.keyDown(handle(), { key: "ArrowLeft", shiftKey: true });
    expect(now()).toBe("180");
    fireEvent.keyDown(handle(), { key: "End" });
    expect(now()).toBe("560");
    fireEvent.keyDown(handle(), { key: "ArrowRight" });
    expect(now()).toBe("560");
  });

  it("keeps the keys it takes from scrolling the chart, and leaves the rest", async () => {
    await mount();
    // fireEvent returns false when the handler called preventDefault.
    expect(fireEvent.keyDown(handle(), { key: "ArrowRight" })).toBe(false);
    expect(fireEvent.keyDown(handle(), { key: "End" })).toBe(false);
    expect(fireEvent.keyDown(handle(), { key: "ArrowDown" })).toBe(true);
    expect(
      fireEvent.keyDown(handle(), { key: "ArrowLeft", ctrlKey: true }),
    ).toBe(true);
    expect(now()).toBe("560");
  });
});

describe("resizing with the pointer (#3117)", () => {
  it("follows the pointer from where it was pressed, and keeps the release", async () => {
    await mount();
    pointer("pointerdown", 400);
    expect(handle().getAttribute("data-dragging")).toBe("true");
    pointer("pointermove", 460);
    pointer("pointermove", 437);
    pointer("pointerup", 437);
    expect(now()).toBe("337");
    expect(stored()).toBe("337");
    expect(handle().getAttribute("data-dragging")).toBeNull();
  });

  it("stops at 180px and 560px however far it is dragged", async () => {
    await mount();
    pointer("pointerdown", 400);
    pointer("pointermove", 1400);
    pointer("pointerup", 1400);
    expect(now()).toBe("560");
    pointer("pointerdown", 400);
    pointer("pointermove", -600);
    pointer("pointerup", -600);
    expect(now()).toBe("180");
  });

  it("changes nothing on a press that does not move", async () => {
    await mount();
    pointer("pointerdown", 400);
    pointer("pointermove", 400);
    pointer("pointerup", 400);
    expect(now()).toBe("300");
    expect(stored()).toBeNull();
  });

  it("takes only the main button", async () => {
    await mount();
    pointer("pointerdown", 400, 2);
    pointer("pointermove", 480);
    pointer("pointerup", 480);
    expect(now()).toBe("300");
    expect(stored()).toBeNull();
  });

  it("keeps the last width when the drag is cancelled", async () => {
    await mount();
    pointer("pointerdown", 400);
    pointer("pointermove", 450);
    pointer("pointercancel", 450);
    expect(now()).toBe("350");
    expect(stored()).toBe("350");
    expect(handle().getAttribute("data-dragging")).toBeNull();
  });

  it("can be taken again after the phone width took it away mid-drag", async () => {
    const setWide = fakeWidth();
    await mount();
    pointer("pointerdown", 400);
    expect(handle().getAttribute("data-dragging")).toBe("true");
    pointer("pointermove", 450);

    setWide(false);
    expect(screen.queryByRole("separator")).toBeNull();
    setWide(true);

    // The width the drag was about to write is kept, and no drag is left.
    expect(now()).toBe("350");
    expect(handle().getAttribute("data-dragging")).toBeNull();
    pointer("pointerdown", 400);
    expect(handle().getAttribute("data-dragging")).toBe("true");
    pointer("pointermove", 420);
    pointer("pointerup", 420);
    expect(now()).toBe("370");
    expect(handle().getAttribute("data-dragging")).toBeNull();
  });

  it("puts the width back to 300px on a double-click", async () => {
    await mount();
    fireEvent.keyDown(handle(), { key: "End" });
    expect(now()).toBe("560");
    fireEvent.doubleClick(handle());
    expect(now()).toBe("300");
    expect(stored()).toBe("300");
  });

  it("leaves the chart's sideways scroll where it was", async () => {
    await mount();
    const scroller = document.querySelector(
      "[data-timechart-scroll]",
    ) as HTMLElement;
    const setScroll = vi.fn();
    Object.defineProperty(scroller, "scrollLeft", {
      configurable: true,
      get: () => 120,
      set: setScroll,
    });
    fireEvent.keyDown(handle(), { key: "End" });
    pointer("pointerdown", 400);
    pointer("pointermove", 300);
    pointer("pointerup", 300);
    expect(now()).toBe("460");
    expect(setScroll).not.toHaveBeenCalled();
  });
});

describe("the width kept on the device (#3117)", () => {
  it("opens at the width it was left at", async () => {
    await mount();
    fireEvent.keyDown(handle(), { key: "ArrowRight", shiftKey: true });
    expect(now()).toBe("364");
    cleanup();

    await mount();
    expect(now()).toBe("364");
    expect(headWidth()).toBe("364px");
  });

  it("opens at 300px over a broken value", async () => {
    for (const broken of ["not json", '"wide"', "null", "{}"]) {
      localStorage.setItem(STORAGE_KEY, broken);
      await mount();
      expect(now()).toBe("300");
      expect(headWidth()).toBe("300px");
      cleanup();
    }
  });

  it("opens inside the range over a number out of it", async () => {
    localStorage.setItem(STORAGE_KEY, "9999");
    await mount();
    expect(now()).toBe("560");
  });
});

describe("a narrow chart frame (#3117)", () => {
  it("draws the column narrower without forgetting the kept width", async () => {
    localStorage.setItem(STORAGE_KEY, "420");
    // A 500px frame keeps 240px for the dates: the column gets 260px.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(500);
    await mount();
    expect(now()).toBe("260");
    expect(headWidth()).toBe("260px");
    expect(stored()).toBe("420");

    // The keys step from what is drawn.
    fireEvent.keyDown(handle(), { key: "ArrowLeft" });
    expect(now()).toBe("244");
    expect(stored()).toBe("244");
  });

  it("keeps the kept width through moves that would show nothing", async () => {
    localStorage.setItem(STORAGE_KEY, "560");
    // A 667px frame draws the column at 427px.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(667);
    await mount();
    expect(now()).toBe("427");

    fireEvent.keyDown(handle(), { key: "ArrowRight" });
    fireEvent.keyDown(handle(), { key: "ArrowRight", shiftKey: true });
    fireEvent.keyDown(handle(), { key: "End" });
    pointer("pointerdown", 400);
    pointer("pointermove", 480);
    pointer("pointerup", 480);
    expect(now()).toBe("427");
    expect(stored()).toBe("560");

    // Narrower is seen, so it is kept, from the drawn width.
    fireEvent.keyDown(handle(), { key: "ArrowLeft" });
    expect(now()).toBe("411");
    expect(stored()).toBe("411");
    fireEvent.keyDown(handle(), { key: "ArrowLeft", shiftKey: true });
    expect(now()).toBe("347");
    expect(stored()).toBe("347");
  });

  it("still puts the width back to 300px on a double-click", async () => {
    localStorage.setItem(STORAGE_KEY, "560");
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(667);
    await mount();
    fireEvent.doubleClick(handle());
    expect(now()).toBe("300");
    expect(stored()).toBe("300");
  });
});

describe("the phone width (#3117)", () => {
  it("has no handle", async () => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    await mount();
    expect(screen.queryByRole("separator")).toBeNull();
    expect(document.querySelector("[data-timechart-label-resize]")).toBeNull();
  });
});
