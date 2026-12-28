import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  ScheduleFilterStack,
  type ScheduleFilterStackProps,
} from "../src/components/schedule";
import { CARD_BTN_TAP } from "../src/components/styleTokens";

/*
 * #2990 → #3214 — the top of the Schedule's side column. The filters used to
 * be drawn here one by one; they are on <ScheduleFilterScreen> now, and this
 * is the one row that opens it. So what is pinned is what the row says while
 * something is filtered, that it says nothing extra while nothing is, and that
 * the add button above it can be left out (a phone draws it elsewhere).
 *
 * Nothing here reads a coordinate: jsdom has no layout.
 */

const LABELS: ScheduleFilterStackProps["labels"] = {
  title: "表示と絞り込み",
  summary: "すべて表示しています",
  open: "表示と絞り込みを開く。すべて表示しています",
  hidden: "この期間の 3 件を隠しています",
};

const FILTERED: Partial<ScheduleFilterStackProps> = {
  activeCount: 2,
  hiddenCount: 3,
  labels: {
    ...LABELS,
    summary: "予定だけ・祝日を隠す",
    open: "表示と絞り込みを開く。予定だけ、祝日を隠す",
  },
};

function setup(over: Partial<ScheduleFilterStackProps> = {}) {
  const props: ScheduleFilterStackProps = {
    add: { label: "予定を追加", onAdd: vi.fn() },
    onOpen: vi.fn(),
    activeCount: 0,
    hiddenCount: 0,
    labels: LABELS,
    ...over,
  };
  const utils = render(<ScheduleFilterStack {...props} />);
  return { ...utils, props };
}

const row = () => screen.getByRole("button", { name: /^表示と絞り込み/ });
const badge = () => row().querySelector("[data-filter-row-count]");

describe("ScheduleFilterStack — the filter row (#3214)", () => {
  it("shows what is filtered and how many filters are on", () => {
    setup(FILTERED);
    expect(row()).toHaveTextContent("表示と絞り込み");
    expect(row()).toHaveTextContent("予定だけ・祝日を隠す");
    expect(badge()).toHaveTextContent(/^2$/);
  });

  it("says the same to a screen reader, once", () => {
    // The badge would add a bare "2" to the name, so it is left out of it.
    setup(FILTERED);
    expect(row()).toHaveAccessibleName(
      "表示と絞り込みを開く。予定だけ、祝日を隠す",
    );
    expect(badge()).toHaveAttribute("aria-hidden", "true");
  });

  it("draws no badge while nothing is filtered", () => {
    setup();
    expect(row()).toHaveTextContent("すべて表示しています");
    expect(badge()).toBeNull();
  });

  it("takes the accent only while something is filtered", () => {
    // `cn` is a plain join, so each state must carry its own pair and none of
    // the other's: two border colours would be settled by emit order.
    const quiet = setup();
    let cls = row().className.split(" ");
    expect(cls).toEqual(
      expect.arrayContaining(["border-lumen-border", "bg-lumen-bg"]),
    );
    expect(cls).not.toContain("border-lumen-accent");
    expect(cls).not.toContain("bg-lumen-accent-subtle");
    quiet.unmount();

    setup(FILTERED);
    cls = row().className.split(" ");
    expect(cls).toEqual(
      expect.arrayContaining(["border-lumen-accent", "bg-lumen-accent-subtle"]),
    );
    expect(cls).not.toContain("border-lumen-border");
    expect(cls).not.toContain("bg-lumen-bg");
  });

  it("opens the filter screen", () => {
    const { props } = setup();
    expect(row()).toHaveAttribute("aria-haspopup", "dialog");
    fireEvent.click(row());
    expect(props.onOpen).toHaveBeenCalledTimes(1);
  });

  it("draws the add button at the one control height on a phone (#3215)", () => {
    setup();
    const add = screen.getByRole("button", { name: "予定を追加" });
    expect(add).toHaveClass("h-9", ...CARD_BTN_TAP.split(" "));
    expect(add).not.toHaveClass("max-md:min-h-11");
  });

  it("is 2.75rem tall on Desktop and 3rem on a phone, for its two lines", () => {
    setup();
    const cls = row().className.split(" ");
    expect(cls).toContain("min-h-11");
    expect(cls).toContain("max-md:min-h-12");
  });

  it("no longer draws the filters themselves", () => {
    setup(FILTERED);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    // The add button and the row are all there is to press.
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });
});

describe("ScheduleFilterStack — the hidden line", () => {
  it("stays under the row, and speaks only while rows are hidden", () => {
    const quiet = setup();
    let line = quiet.container.querySelector("[data-filter-hidden-line]");
    // Mounted before it first speaks, or the change is not announced.
    expect(line).toHaveAttribute("aria-live", "polite");
    expect(line).toBeEmptyDOMElement();
    quiet.unmount();

    const { container } = setup(FILTERED);
    line = container.querySelector("[data-filter-hidden-line]");
    expect(line).toHaveTextContent("この期間の 3 件を隠しています");
    expect(
      row().compareDocumentPosition(line!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("ScheduleFilterStack — the add button", () => {
  it("leads the column where the host asks for it", () => {
    const { props } = setup();
    const add = screen.getByRole("button", { name: "予定を追加" });
    expect(
      add.compareDocumentPosition(row()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(add);
    expect(props.add?.onAdd).toHaveBeenCalledTimes(1);
  });

  it("is left out where the host draws its own", () => {
    setup({ add: undefined });
    expect(screen.queryByRole("button", { name: "予定を追加" })).toBeNull();
    expect(screen.getAllByRole("button")).toEqual([row()]);
  });
});
