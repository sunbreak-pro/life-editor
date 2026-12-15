/*
 * The width of the timechart's label column, the 「目標と Todo」 column on
 * the left (#3117). The user drags its handle or steps it with the keys, and
 * the width is kept on the device.
 *
 * What is stored and what is drawn are two numbers: a chart frame too narrow
 * for the stored width draws the column narrower so the dates keep some room,
 * and the stored width comes back when the frame widens again. Everything here
 * is arithmetic, so the rules are pinned without a layout (jsdom has none).
 */

/** In px. The default is the column's width before it could be resized. */
export const TIMECHART_LABEL_WIDTH = {
  min: 180,
  max: 560,
  default: 300,
} as const;

/** Where the width is kept on the device (swept by "reset settings"). */
export const TIMECHART_LABEL_WIDTH_STORAGE_KEY =
  "life-editor.timechart.label-width";

const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;

/** The room a narrow frame keeps for the dates before the column gives way. */
const DATES_FLOOR_PX = 240;

export function clampTimechartLabelWidth(width: number): number {
  return Math.max(
    TIMECHART_LABEL_WIDTH.min,
    Math.min(TIMECHART_LABEL_WIDTH.max, Math.round(width)),
  );
}

/**
 * The width to use from what storage holds. Anything that is not a finite
 * number (never resized, a hand-edited key) is the default, and a number out
 * of range is clamped, so a stored value can never break the chart.
 */
export function resolveTimechartLabelWidth(stored: unknown): number {
  return typeof stored === "number" && Number.isFinite(stored)
    ? clampTimechartLabelWidth(stored)
    : TIMECHART_LABEL_WIDTH.default;
}

/**
 * The width drawn in a chart frame `viewWidth` px wide. A frame of 0 has not
 * been measured yet (the first render, or jsdom), so nothing is taken away.
 */
export function drawnTimechartLabelWidth(
  width: number,
  viewWidth: number,
): number {
  if (viewWidth <= 0) return width;
  return Math.min(
    width,
    Math.max(TIMECHART_LABEL_WIDTH.min, viewWidth - DATES_FLOOR_PX),
  );
}

/**
 * Where one key press on the handle leaves the width, stepping from the drawn
 * width `current`, or null for a key the handle does not take.
 */
export function timechartLabelWidthKey(
  key: string,
  shiftKey: boolean,
  current: number,
): number | null {
  const step = shiftKey ? KEY_STEP_LARGE : KEY_STEP;
  switch (key) {
    case "ArrowLeft":
      return clampTimechartLabelWidth(current - step);
    case "ArrowRight":
      return clampTimechartLabelWidth(current + step);
    case "Home":
      return TIMECHART_LABEL_WIDTH.min;
    case "End":
      return TIMECHART_LABEL_WIDTH.max;
    default:
      return null;
  }
}
