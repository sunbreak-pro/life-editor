import { describe, expect, it } from "vitest";
import {
  clampTimechartLabelWidth,
  drawnTimechartLabelWidth,
  resolveTimechartLabelWidth,
  TIMECHART_LABEL_WIDTH,
  TIMECHART_LABEL_WIDTH_STORAGE_KEY,
  timechartLabelWidthKey,
} from "../src/components/timechart/timechartLabelWidth";

/*
 * #3117 — the width of the timechart's label column: what a stored value
 * opens at, what a narrow frame draws, and where each key leaves it.
 */

describe("TIMECHART_LABEL_WIDTH", () => {
  it("runs from 180 to 560px and opens at 300", () => {
    expect(TIMECHART_LABEL_WIDTH).toEqual({ min: 180, max: 560, default: 300 });
  });

  it("is kept under the app's namespace, so a settings reset clears it", () => {
    expect(TIMECHART_LABEL_WIDTH_STORAGE_KEY).toBe(
      "life-editor.timechart.label-width",
    );
  });
});

describe("clampTimechartLabelWidth", () => {
  it("holds a width inside the range and rounds it", () => {
    expect(clampTimechartLabelWidth(100)).toBe(180);
    expect(clampTimechartLabelWidth(900)).toBe(560);
    expect(clampTimechartLabelWidth(312.6)).toBe(313);
  });
});

describe("resolveTimechartLabelWidth — what storage holds", () => {
  it("is the default when nothing is stored", () => {
    expect(resolveTimechartLabelWidth(null)).toBe(300);
    expect(resolveTimechartLabelWidth(undefined)).toBe(300);
  });

  it("is the default for anything that is not a finite number", () => {
    for (const bad of ["420", "wide", true, {}, [], Number.NaN, Infinity]) {
      expect(resolveTimechartLabelWidth(bad)).toBe(300);
    }
  });

  it("clamps a number out of range instead of drawing it", () => {
    expect(resolveTimechartLabelWidth(20)).toBe(180);
    expect(resolveTimechartLabelWidth(5000)).toBe(560);
    expect(resolveTimechartLabelWidth(-1)).toBe(180);
  });

  it("keeps a width inside the range", () => {
    expect(resolveTimechartLabelWidth(420)).toBe(420);
  });
});

describe("drawnTimechartLabelWidth — a narrow frame", () => {
  it("draws the stored width while the dates keep 240px", () => {
    expect(drawnTimechartLabelWidth(300, 1200)).toBe(300);
    expect(drawnTimechartLabelWidth(560, 800)).toBe(560);
  });

  it("draws narrower than stored when the dates would get less", () => {
    expect(drawnTimechartLabelWidth(560, 700)).toBe(460);
    expect(drawnTimechartLabelWidth(300, 500)).toBe(260);
  });

  it("never draws under the minimum, however narrow the frame", () => {
    expect(drawnTimechartLabelWidth(300, 300)).toBe(180);
    expect(drawnTimechartLabelWidth(180, 100)).toBe(180);
  });

  it("takes nothing away before the frame is measured", () => {
    expect(drawnTimechartLabelWidth(560, 0)).toBe(560);
  });
});

describe("timechartLabelWidthKey — one press on the handle", () => {
  it("steps 16px with ← / →", () => {
    expect(timechartLabelWidthKey("ArrowRight", false, 300)).toBe(316);
    expect(timechartLabelWidthKey("ArrowLeft", false, 300)).toBe(284);
  });

  it("steps 64px with Shift", () => {
    expect(timechartLabelWidthKey("ArrowRight", true, 300)).toBe(364);
    expect(timechartLabelWidthKey("ArrowLeft", true, 300)).toBe(236);
  });

  it("stops at the ends of the range", () => {
    expect(timechartLabelWidthKey("ArrowRight", true, 540)).toBe(560);
    expect(timechartLabelWidthKey("ArrowLeft", false, 190)).toBe(180);
  });

  it("goes to the minimum with Home and the maximum with End", () => {
    expect(timechartLabelWidthKey("Home", false, 300)).toBe(180);
    expect(timechartLabelWidthKey("End", false, 300)).toBe(560);
  });

  it("leaves any other key alone", () => {
    expect(timechartLabelWidthKey("ArrowUp", false, 300)).toBeNull();
    expect(timechartLabelWidthKey("Enter", false, 300)).toBeNull();
    expect(timechartLabelWidthKey("a", true, 300)).toBeNull();
  });
});
