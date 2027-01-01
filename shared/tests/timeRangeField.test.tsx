import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import {
  TimeRangeField,
  parseTimeInput,
} from "../src/components/TimeRangeField";

/*
 * TimeRangeField (#553) — the app-original start–end editor. The invariant
 * under test: no commit can produce end ≤ start, whichever path (typing,
 * option pick, arrow stepping) the value arrives by.
 */

function renderField(props?: {
  start?: string;
  end?: string;
  allowOvernight?: boolean;
  endsOnLaterDay?: boolean;
}) {
  const onChange = vi.fn();
  render(
    <TimeRangeField
      start={props?.start ?? "09:00"}
      end={props?.end ?? "10:00"}
      allowOvernight={props?.allowOvernight}
      endsOnLaterDay={props?.endsOnLaterDay}
      onChange={onChange}
      labels={{ start: "Start", end: "End" }}
      formatDuration={(min) => `${min}m`}
    />,
  );
  return {
    onChange,
    startInput: screen.getByRole("combobox", { name: "Start" }),
    endInput: screen.getByRole("combobox", { name: "End" }),
  };
}

describe("parseTimeInput", () => {
  it("accepts the common shapes", () => {
    expect(parseTimeInput("9")).toBe(540);
    expect(parseTimeInput("09:30")).toBe(570);
    expect(parseTimeInput("9:5")).toBe(545);
    expect(parseTimeInput("930")).toBe(570);
    expect(parseTimeInput("0930")).toBe(570);
  });

  it("normalises full-width digits and colon (IME leftovers)", () => {
    expect(parseTimeInput("１４：３０")).toBe(870);
    expect(parseTimeInput("１４３０")).toBe(870);
  });

  it("rejects out-of-range and non-time text", () => {
    expect(parseTimeInput("24:00")).toBeNull();
    expect(parseTimeInput("12:60")).toBeNull();
    expect(parseTimeInput("abc")).toBeNull();
    expect(parseTimeInput("")).toBeNull();
  });
});

describe("TimeRangeField", () => {
  it("renders both committed values", () => {
    const { startInput, endInput } = renderField();
    expect(startInput).toHaveValue("09:00");
    expect(endInput).toHaveValue("10:00");
  });

  it("commits a typed start on Enter, dragging the end to keep the duration", () => {
    const { onChange, startInput } = renderField();
    fireEvent.change(startInput, { target: { value: "1430" } });
    fireEvent.keyDown(startInput, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith({ start: "14:30", end: "15:30" });
  });

  // #1833: the end follows the start in BOTH directions. It used to stay
  // where it was whenever the new start was still before it, which is how
  // "change the time" on an 18:00-19:00 block turned it into five hours.
  it("drags the end along when the new start stays before it", () => {
    const { onChange, startInput } = renderField();
    fireEvent.change(startInput, { target: { value: "9:30" } });
    fireEvent.keyDown(startInput, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith({ start: "09:30", end: "10:30" });
  });

  it("keeps the duration when the start moves EARLIER (#1833)", () => {
    const { onChange, startInput } = renderField({
      start: "18:00",
      end: "19:00",
    });
    fireEvent.change(startInput, { target: { value: "14:00" } });
    fireEvent.keyDown(startInput, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith({ start: "14:00", end: "15:00" });
  });

  it("lands an end typed at-or-before the start one step after it", () => {
    const { onChange, endInput } = renderField();
    fireEvent.change(endInput, { target: { value: "0830" } });
    fireEvent.keyDown(endInput, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith({ start: "09:00", end: "09:15" });
  });

  it("caps the dragged end at 23:59", () => {
    const { onChange, startInput } = renderField();
    fireEvent.change(startInput, { target: { value: "23:30" } });
    fireEvent.keyDown(startInput, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith({ start: "23:30", end: "23:59" });
  });

  it("rejects a start so late no same-day end fits (23:59)", () => {
    const { onChange, startInput } = renderField();
    fireEvent.change(startInput, { target: { value: "23:59" } });
    fireEvent.keyDown(startInput, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
    expect(startInput).toHaveValue("09:00");
  });

  it("reverts an unparsable draft on blur without committing", () => {
    const { onChange, startInput } = renderField();
    fireEvent.change(startInput, { target: { value: "abc" } });
    fireEvent.blur(startInput);
    expect(onChange).not.toHaveBeenCalled();
    expect(startInput).toHaveValue("09:00");
  });

  it("does not commit while an IME composition is active", () => {
    const { onChange, startInput } = renderField();
    fireEvent.change(startInput, { target: { value: "1000" } });
    fireEvent.keyDown(startInput, { key: "Enter", isComposing: true });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("steps the start along the grid with ArrowUp, duration intact", () => {
    const { onChange, startInput } = renderField();
    fireEvent.keyDown(startInput, { key: "ArrowUp" });
    expect(onChange).toHaveBeenCalledWith({ start: "09:15", end: "10:15" });
  });

  it("steps the start DOWN with the end behind it (#1833)", () => {
    const { onChange, startInput } = renderField();
    fireEvent.keyDown(startInput, { key: "ArrowDown" });
    expect(onChange).toHaveBeenCalledWith({ start: "08:45", end: "09:45" });
  });

  it("ignores an ArrowDown that would push the end onto the start", () => {
    const { onChange, endInput } = renderField({
      start: "09:00",
      end: "09:15",
    });
    fireEvent.keyDown(endInput, { key: "ArrowDown" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("ignores an ArrowUp against the top of the grid (no snap-back)", () => {
    // step() clamps to 23:45, so ↑ from a 23:59 end used to move BACKWARDS.
    const { onChange, endInput } = renderField({
      start: "23:30",
      end: "23:59",
    });
    fireEvent.keyDown(endInput, { key: "ArrowUp" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("opens a snapped option list on focus and commits a pick", () => {
    const { onChange, startInput } = renderField();
    fireEvent.focus(startInput);
    const list = screen.getByRole("listbox", { name: "Start" });
    fireEvent.click(within(list).getByText("10:00"));
    // 10:00 is not before the 10:00 end, so the end rides along (60m kept).
    expect(onChange).toHaveBeenCalledWith({ start: "10:00", end: "11:00" });
  });

  /*
   * #2401: a host that can store an end on the next day (a todo) gets the real
   * length of a range whose end is at or before its start. The grid writes
   * 22:00 to next-day 00:00, which reaches this field as start 22:00, end 00:00.
   */
  describe("allowOvernight", () => {
    const moveStart = (
      props: { start: string; end: string; allowOvernight?: boolean },
      value: string,
    ) => {
      const { onChange, startInput } = renderField(props);
      fireEvent.change(startInput, { target: { value } });
      fireEvent.keyDown(startInput, { key: "Enter" });
      return onChange;
    };
    const OVERNIGHT = { start: "22:00", end: "00:00", allowOvernight: true };

    it("keeps the length when the start moves earlier, ending the same day", () => {
      expect(moveStart(OVERNIGHT, "21:00")).toHaveBeenCalledWith({
        start: "21:00",
        end: "23:00",
      });
    });

    it("carries the end past midnight when the start moves later", () => {
      expect(moveStart(OVERNIGHT, "23:00")).toHaveBeenCalledWith({
        start: "23:00",
        end: "01:00",
      });
    });

    it("steps an overnight start with the length intact", () => {
      const { onChange, startInput } = renderField(OVERNIGHT);
      fireEvent.keyDown(startInput, { key: "ArrowDown" });
      expect(onChange).toHaveBeenCalledWith({ start: "21:45", end: "23:45" });
    });

    it("does not fire when the start is typed back to what it was", () => {
      expect(moveStart(OVERNIGHT, "2200")).not.toHaveBeenCalled();
    });

    it("leaves a same-day range capped at 23:59", () => {
      expect(
        moveStart(
          { start: "09:00", end: "10:00", allowOvernight: true },
          "23:30",
        ),
      ).toHaveBeenCalledWith({ start: "23:30", end: "23:59" });
    });

    // The event model has no overnight span, so its editor must never be handed
    // an end before the start: an inverted row still heals to one step.
    it("is off by default, so an event's inverted row still heals", () => {
      expect(
        moveStart({ start: "22:00", end: "00:00" }, "21:00"),
      ).toHaveBeenCalledWith({ start: "21:00", end: "21:15" });
    });
  });

  /*
   * #3181: an event of several days. The days are the host's, so neither time
   * is measured against the other.
   */
  describe("endsOnLaterDay", () => {
    const BUS = { start: "22:30", end: "07:10", endsOnLaterDay: true };

    it("takes an end before the start as it was typed", () => {
      const { onChange, endInput } = renderField(BUS);
      fireEvent.change(endInput, { target: { value: "6:45" } });
      fireEvent.keyDown(endInput, { key: "Enter" });
      expect(onChange).toHaveBeenCalledWith({ start: "22:30", end: "06:45" });
    });

    it("leaves the end where it is when the start moves", () => {
      const { onChange, startInput } = renderField(BUS);
      fireEvent.change(startInput, { target: { value: "20:00" } });
      fireEvent.keyDown(startInput, { key: "Enter" });
      expect(onChange).toHaveBeenCalledWith({ start: "20:00", end: "07:10" });
    });

    it("steps an end that sits before the start", () => {
      const { onChange, endInput } = renderField(BUS);
      fireEvent.keyDown(endInput, { key: "ArrowDown" });
      expect(onChange).toHaveBeenCalledWith({ start: "22:30", end: "07:00" });
    });

    it("offers every time of the day as an end, with no length on it", () => {
      const { endInput } = renderField(BUS);
      fireEvent.focus(endInput);
      const options = screen.getAllByRole("option");
      expect(options).toHaveLength(96);
      expect(options[0]).toHaveTextContent(/^00:00$/);
      expect(screen.getByRole("option", { selected: true })).toHaveTextContent(
        /^07:00$/,
      );
    });
  });

  /*
   * #3212: the quick add sheet puts the start beside the day and the end on
   * the row under it. The host places the two inputs; the range rule and the
   * single payload stay in the field.
   */
  describe("renderRows", () => {
    function renderRowsField() {
      const onChange = vi.fn();
      const { container } = render(
        <TimeRangeField
          start="09:00"
          end="10:00"
          onChange={onChange}
          labels={{ start: "Start", end: "End" }}
          className="unused"
          renderRows={(fields) => (
            <>
              <p data-testid="first">{fields.start}</p>
              <p data-testid="second">{fields.end}</p>
            </>
          )}
        />,
      );
      return { onChange, container };
    }

    it("puts each input where the host asks, with no wrapper or caption", () => {
      const { container } = renderRowsField();
      expect(Array.from(container.children)).toEqual([
        screen.getByTestId("first"),
        screen.getByTestId("second"),
      ]);
      within(screen.getByTestId("first")).getByRole("combobox", {
        name: "Start",
      });
      within(screen.getByTestId("second")).getByRole("combobox", {
        name: "End",
      });
      expect(container.querySelector("label")).toBeNull();
      expect(container.textContent).toBe("");
    });

    it("keeps the end behind the start in one payload", () => {
      const { onChange } = renderRowsField();
      const start = screen.getByRole("combobox", { name: "Start" });
      fireEvent.change(start, { target: { value: "1430" } });
      fireEvent.keyDown(start, { key: "Enter" });
      expect(onChange.mock.calls).toEqual([[{ start: "14:30", end: "15:30" }]]);
    });
  });

  it("captions both inputs in one row without renderRows", () => {
    const { startInput, endInput } = renderField();
    const start = startInput.closest("label");
    const end = endInput.closest("label");
    expect(start).toHaveTextContent("Start");
    expect(end).toHaveTextContent("End");
    expect(start?.parentElement).toBe(end?.parentElement);
    expect(start?.parentElement).toHaveClass("flex", "gap-2");
  });

  it.each([
    [undefined, "left-0", "right-0"],
    ["right", "right-0", "left-0"],
  ] as const)("hangs the lists from the %s edge", (listAlign, on, off) => {
    render(
      <TimeRangeField
        start="09:00"
        end="10:00"
        onChange={vi.fn()}
        labels={{ start: "Start", end: "End" }}
        listAlign={listAlign}
      />,
    );
    for (const name of ["Start", "End"]) {
      fireEvent.focus(screen.getByRole("combobox", { name }));
      const list = screen.getByRole("listbox", { name });
      expect(list).toHaveClass(on);
      expect(list).not.toHaveClass(off);
    }
  });

  it("offers end options only after the start, annotated with the duration", () => {
    const { endInput } = renderField();
    fireEvent.focus(endInput);
    const list = screen.getByRole("listbox", { name: "End" });
    const options = within(list).getAllByRole("option");
    expect(options[0]).toHaveTextContent("09:15 (15m)");
    expect(within(list).queryByText(/^09:00/)).toBeNull();
  });
});
