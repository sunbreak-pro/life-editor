import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { DateSpanFields } from "../src/components/schedule/DateSpanFields";

/*
 * DateSpanFields (#3181) — the first and last day of an event, as the add
 * sheet, the add panel and the editor all show them. The rule under test: the
 * host never hears of an end before the start, and the field never fights the
 * person typing in it. jsdom has no layout, so which widths put the two on one
 * line is a check in a real browser; the classes it rests on are pinned here.
 */

const OPENED_ON = "2027-01-10";

function renderFields(endDate?: string) {
  const onChange = vi.fn();
  function Host() {
    const [span, setSpan] = useState<{ date: string; endDate?: string }>({
      date: OPENED_ON,
      endDate,
    });
    return (
      <DateSpanFields
        date={span.date}
        endDate={span.endDate}
        onChange={(next) => {
          onChange(next);
          setSpan((prev) => ({ ...prev, ...next }));
        }}
        onDateCleared={() =>
          setSpan((prev) => ({ ...prev, date: OPENED_ON }))
        }
        labels={{
          startDate: "Start date",
          endDate: (days) =>
            days > 1 ? `End date (${days} days)` : "End date",
        }}
      />
    );
  }
  render(<Host />);
  return { onChange };
}

const first = () => screen.getByLabelText("Start date");
const last = () => screen.getByLabelText(/^End date/);
const type = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
const set = (field: HTMLElement, value: string) => {
  type(field, value);
  fireEvent.blur(field);
};

describe("DateSpanFields", () => {
  it("shows a one-day event ending on its own day, with no count", () => {
    renderFields();
    expect(screen.getByLabelText("End date")).toHaveValue(OPENED_ON);
  });

  it("counts both ends in the heading", () => {
    renderFields();
    set(last(), "2027-01-13");
    expect(screen.getByLabelText("End date (4 days)")).toHaveValue(
      "2027-01-13",
    );
  });

  it("takes the end along while the event has no end date", () => {
    renderFields();
    set(first(), "2027-02-01");
    expect(last()).toHaveValue("2027-02-01");
    expect(screen.getByText("End date")).toBeInTheDocument();
  });

  it("leaves a later end where it is when the start moves under it", () => {
    renderFields("2027-01-15");
    set(first(), "2027-01-12");
    expect(screen.getByLabelText("End date (4 days)")).toHaveValue(
      "2027-01-15",
    );
  });

  it("ends on the start day once the start has passed the end", () => {
    renderFields("2027-01-15");
    set(first(), "2027-01-20");
    expect(last()).toHaveValue("2027-01-20");
    // And it stays that day's event when the start goes back.
    set(first(), "2027-01-11");
    expect(last()).toHaveValue("2027-01-11");
  });

  it("does not lose the end to a day passed on the way to another", () => {
    renderFields("2027-01-15");
    type(first(), "2027-01-31");
    expect(last()).toHaveValue("2027-01-31");
    type(first(), "2027-01-13");
    expect(last()).toHaveValue("2027-01-15");
  });

  it("corrects an end typed before the start when the field is left", () => {
    const { onChange } = renderFields("2027-01-15");
    expect(last()).toHaveAttribute("min", OPENED_ON);
    type(last(), "2027-01-03");
    expect(last()).toHaveValue("2027-01-03");
    // The host has already been told what it will be, so a save without
    // leaving the field sends no day before the start either.
    expect(onChange).toHaveBeenLastCalledWith({ endDate: undefined });
    fireEvent.blur(last());
    expect(last()).toHaveValue(OPENED_ON);
  });

  it("lets a year be typed digit by digit", () => {
    const { onChange } = renderFields();
    for (const year of ["0002", "0020", "0202", "2027"]) {
      type(last(), `${year}-01-12`);
      expect(last()).toHaveValue(`${year}-01-12`);
    }
    expect(onChange).toHaveBeenLastCalledWith({ endDate: "2027-01-12" });
  });

  it("goes back to the start day when the end is cleared", () => {
    renderFields("2027-01-15");
    set(last(), "");
    expect(last()).toHaveValue(OPENED_ON);
  });

  it("asks the host for a day when the start is cleared, keeping the end", () => {
    renderFields("2027-01-15");
    set(first(), "");
    expect(first()).toHaveValue(OPENED_ON);
    expect(last()).toHaveValue("2027-01-15");
  });

  it("gives both days one look, and wraps rather than squeezes them", () => {
    renderFields();
    expect(last().className).toBe(first().className);
    const column = (field: HTMLElement) => field.closest("label")!;
    expect(column(last()).className).toBe(column(first()).className);
    expect(column(first())).toHaveClass("min-w-0", "flex-1", "basis-32");
    expect(column(first()).parentElement).toHaveClass("flex-wrap");
    // One line each: a long heading loses its tail, not its row's height.
    expect(screen.getByText("End date")).toHaveClass("truncate");
  });
});
