import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { DataService } from "@life-editor/shared";

/*
 * The global Provider chain's ORDER (#676 (a)).
 *
 * Order here is a dependency graph, not a style choice, and an inversion is
 * quiet — most of the app keeps working and only one feature goes dead — so
 * the nesting is worth pinning down now that it lives in one file.
 *
 * Every Provider is replaced by a marker div. The real ones are useless here
 * (Sync opens a Supabase Realtime channel) and none of them says anything
 * about which wraps which, so the test asserts the one thing this module
 * actually decides: the ancestor chain a child sees.
 */

const h = vi.hoisted(() => ({
  marker:
    (name: string) =>
    ({ children }: { children?: React.ReactNode }) => (
      <div data-provider={name}>{children}</div>
    ),
}));

vi.mock("@life-editor/shared", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ToastProvider: h.marker("Toast"),
  SyncProvider: h.marker("Sync"),
  ShortcutConfigProvider: h.marker("ShortcutConfig"),
  RightSidebarProvider: h.marker("RightSidebar"),
  ItemPanelProvider: h.marker("ItemPanel"),
}));
vi.mock("../src/schedule/ItemPanelHost", () => ({
  ItemPanelHost: () => <div data-testid="item-panel-host" />,
}));
vi.mock("../src/schedule/ScheduleFilterStateContext", () => ({
  ScheduleFilterStateProvider: ({
    userId,
    children,
  }: {
    userId: string;
    children?: React.ReactNode;
  }) => (
    <div data-provider="ScheduleFilterState" data-user-id={userId}>
      {children}
    </div>
  ),
}));
vi.mock("../src/UndoRedoHost", () => ({ UndoRedoHost: h.marker("UndoRedo") }));
vi.mock("../src/GlobalShortcuts", () => ({
  GlobalShortcuts: () => <div data-testid="shortcuts" />,
}));
vi.mock("../src/MaterialsCountsBridge", () => ({
  MaterialsCountsBridge: () => <div data-testid="counts" />,
}));
vi.mock("../src/ScheduleReminderBridge", () => ({
  ScheduleReminderBridge: () => <div data-testid="reminders" />,
}));

const { AppProviders } = await import("../src/AppProviders");

const ds = {} as DataService;

function renderChain() {
  render(
    <AppProviders
      dataService={ds}
      onMaterialsCounts={vi.fn()}
      shortcuts={{
        onNavigate: vi.fn(),
        onOpenSettings: vi.fn(),
        onNewTodo: vi.fn(),
      }}
      userId="user-1"
    >
      <span data-testid="leaf" />
    </AppProviders>,
  );
}

/** Providers wrapping `el`, outermost first. */
function providersAround(el: HTMLElement): string[] {
  const names: string[] = [];
  for (let node = el.parentElement; node; node = node.parentElement) {
    const name = node.dataset.provider;
    if (name) names.unshift(name);
  }
  return names;
}

describe("AppProviders", () => {
  it("nests the global chain outer→inner in dependency order", () => {
    renderChain();

    // RightSidebar wraps the shell and its shell-level siblings so they can
    // all portal into the panel; ItemPanel sits inside it (#2218).
    expect(providersAround(screen.getByTestId("leaf"))).toEqual([
      "Toast",
      "Sync",
      "UndoRedo",
      "ShortcutConfig",
      "RightSidebar",
      "ScheduleFilterState",
      "ItemPanel",
    ]);
  });

  it("tells the Schedule's filters whose they are (#3210)", () => {
    renderChain();
    const holder = screen
      .getByTestId("leaf")
      .closest<HTMLElement>('[data-provider="ScheduleFilterState"]');
    expect(holder?.dataset.userId).toBe("user-1");
  });

  it("draws the item panels inside their Provider (#2218)", () => {
    renderChain();
    expect(providersAround(screen.getByTestId("item-panel-host"))).toContain(
      "ItemPanel",
    );
  });

  it("keeps each headless bridge inside the Provider it reads", () => {
    renderChain();

    // The counts bridge refetches on Realtime bumps (needs Sync); the reminder
    // sweep refetches AND toasts (needs both, #1374); the shortcut executor
    // reads the live rebindable config (needs ShortcutConfig).
    expect(providersAround(screen.getByTestId("counts"))).toContain("Sync");
    const reminders = providersAround(screen.getByTestId("reminders"));
    expect(reminders).toContain("Sync");
    expect(reminders).toContain("Toast");
    expect(providersAround(screen.getByTestId("shortcuts"))).toContain(
      "ShortcutConfig",
    );
  });
});
