import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import {
  SettingsRepeatList,
  type SettingsRepeatListLabels,
  type SettingsRepeatListProps,
  type SettingsRepeatListRow,
} from "../src/components";

/*
 * #3040 — the Settings "繰り返し" card. What it must get right on its own:
 * the three non-list states each draw something, every row names its repeat,
 * its frequency and its next date (or says it never comes), the two actions
 * reach their handlers with the row's id, and leaving `onDelete` out — the
 * host does that on narrow (#2569) — takes the delete off every row.
 */

const LABELS: SettingsRepeatListLabels = {
  heading: "Repeats",
  description: "Every repeat",
  loading: "Loading",
  empty: "No repeats yet",
  loadFailed: "Could not load",
  retry: "Retry",
  never: "Fires on no day",
  next: (date) => `Next ${date}`,
  showNext: "Show next",
  delete: "Delete",
  deleting: "Deleting",
};

const ROWS: SettingsRepeatListRow[] = [
  {
    id: "r-1",
    title: "Morning run",
    frequencyLabel: "Daily",
    nextLabel: "Aug 17 (Mon)",
  },
  {
    id: "r-2",
    title: "Broken repeat",
    frequencyLabel: "Weekdays",
    nextLabel: null,
  },
];

function renderList(over: Partial<SettingsRepeatListProps> = {}) {
  const onShowNext = vi.fn();
  const onDelete = vi.fn();
  render(
    <SettingsRepeatList
      status="ready"
      rows={ROWS}
      onShowNext={onShowNext}
      onDelete={onDelete}
      labels={LABELS}
      {...over}
    />,
  );
  return { onShowNext, onDelete };
}

const row = (id: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-repeat-id="${id}"]`)!;

describe("SettingsRepeatList (#3040)", () => {
  it("draws each row's name, frequency and next date", () => {
    renderList();

    const first = within(row("r-1"));
    first.getByText("Morning run");
    first.getByText("Daily");
    first.getByText("Next Aug 17 (Mon)");

    const second = within(row("r-2"));
    second.getByText("Broken repeat");
    second.getByText("Fires on no day");
  });

  it("hands the row's id to show-next and delete", () => {
    const { onShowNext, onDelete } = renderList();

    fireEvent.click(
      within(row("r-1")).getByRole("button", { name: "Show next" }),
    );
    fireEvent.click(within(row("r-1")).getByRole("button", { name: "Delete" }));

    expect(onShowNext).toHaveBeenCalledWith("r-1");
    expect(onDelete).toHaveBeenCalledWith("r-1");
  });

  it("names the repeat each button acts on", () => {
    renderList();

    const button = within(row("r-1")).getByRole("button", { name: "Show next" });
    const describedBy = button.getAttribute("aria-describedby")!;
    expect(document.getElementById(describedBy)?.textContent).toBe(
      "Morning run",
    );
  });

  it("cannot show the next one of a repeat that never comes", () => {
    const { onShowNext } = renderList();

    const button = within(row("r-2")).getByRole("button", {
      name: "Show next",
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onShowNext).not.toHaveBeenCalled();
  });

  it("offers no delete when the host leaves onDelete out", () => {
    renderList({ onDelete: undefined });

    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
    expect(screen.getAllByRole("button", { name: "Show next" })).toHaveLength(
      2,
    );
  });

  it("shows the running delete as busy on its own row only", () => {
    renderList({ deletingIds: new Set(["r-1"]) });

    const busy = within(row("r-1")).getByRole("button", { name: "Deleting" });
    expect(busy.getAttribute("aria-busy")).toBe("true");
    within(row("r-2")).getByRole("button", { name: "Delete" });
  });

  it("shows every running delete as busy when two overlap (#3048)", () => {
    renderList({ deletingIds: new Set(["r-1", "r-2"]) });

    for (const id of ["r-1", "r-2"]) {
      const busy = within(row(id)).getByRole("button", { name: "Deleting" });
      expect(busy.getAttribute("aria-busy")).toBe("true");
    }
  });

  it("announces the loading state", () => {
    renderList({ status: "loading", rows: [] });

    screen.getByRole("status", { name: "Loading" });
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("says so when there are no repeats", () => {
    renderList({ rows: [] });

    screen.getByText("No repeats yet");
  });

  it("offers a retry on a failed read", () => {
    const onRetry = vi.fn();
    renderList({ status: "error", rows: [], onRetry });

    const alert = screen.getByRole("alert");
    within(alert).getByText("Could not load");
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("says the read failed without a retry when there is nothing to retry", () => {
    renderList({ status: "error", rows: [] });

    within(screen.getByRole("alert")).getByText("Could not load");
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});
