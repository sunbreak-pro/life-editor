import { useCallback, useLayoutEffect, useRef } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import {
  clampTimechartLabelWidth,
  drawnTimechartLabelWidth,
  resolveTimechartLabelWidth,
  TIMECHART_LABEL_WIDTH,
  TIMECHART_LABEL_WIDTH_STORAGE_KEY,
} from "./timechartLabelWidth";

/*
 * The label column's width (#3117), kept on the device. The gestures live in
 * the handle (`TimechartLabelWidthHandle`), so a drag's state goes away with
 * the handle when the chart turns narrow mid-drag.
 */

export interface TimechartLabelWidth {
  /** The column's drawn width in px. */
  width: number;
  /**
   * Keep `next` as the width, unless the frame would still draw the column
   * at the width it is drawn at now: a column squeezed by a narrow frame
   * would otherwise lose its kept width to a move that shows nothing.
   */
  setWidth: (next: number) => void;
  /** Back to the default, whatever the frame draws. */
  resetWidth: () => void;
}

/** `viewWidth`: the chart frame's measured width, 0 until it is measured. */
export function useTimechartLabelWidth(viewWidth: number): TimechartLabelWidth {
  const [stored, setStored] = useLocalStorage<number | null>(
    TIMECHART_LABEL_WIDTH_STORAGE_KEY,
    null,
  );
  const width = drawnTimechartLabelWidth(
    resolveTimechartLabelWidth(stored),
    viewWidth,
  );

  // Read when a write happens, which can be a frame after the render that
  // made the callback (a queued drag) or before the next render (two keys).
  const latest = useRef({ stored, viewWidth });
  useLayoutEffect(() => {
    latest.current = { stored, viewWidth };
  });

  const write = useCallback(
    (next: number): void => {
      latest.current = { ...latest.current, stored: next };
      setStored(next);
    },
    [setStored],
  );

  const setWidth = useCallback(
    (next: number): void => {
      const { stored: kept, viewWidth: frame } = latest.current;
      const clamped = clampTimechartLabelWidth(next);
      const drawnNow = drawnTimechartLabelWidth(
        resolveTimechartLabelWidth(kept),
        frame,
      );
      if (drawnTimechartLabelWidth(clamped, frame) === drawnNow) return;
      write(clamped);
    },
    [write],
  );

  const resetWidth = useCallback(
    (): void => write(TIMECHART_LABEL_WIDTH.default),
    [write],
  );

  return { width, setWidth, resetWidth };
}
