import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { motionAllowed } from "../utils/motion";
import { addMonthsKey, startOfMonthKey } from "../utils/scheduleGridLayout";
import {
  useHorizontalSwipe,
  type HorizontalSwipeHandlers,
  type SwipeDecision,
} from "./useHorizontalSwipe";

/*
 * The Mobile month calendar's slide (#3002, the 「指に付いて動く」 option the
 * user picked on 2026-12-17). The day cells sit on a strip with the months
 * either side of it; while a horizontal press is claimed the strip follows the
 * finger, and on release it either pages or springs back. The ‹ › steppers
 * page with the same slide.
 *
 * THE MONTH CHANGES FIRST, THE STRIP CATCHES UP. Paging calls the host's
 * `onNext` / `onPrev` at once, so the heading, the data and a burst of presses
 * all count from the new month; the strip is then put back where the OLD month
 * was still on screen (one width over, with no transition) and slid to 0. A
 * press while it is sliding starts from wherever the strip is drawn, read off
 * its computed transform, so nothing jumps.
 *
 * ONLY A SLIDE THIS HOOK STARTED IS ANIMATED. 今日 and a tap on a grey day of
 * the next month change the month too, and stay a cut: the request named the
 * swipe and the steppers, and nothing else.
 *
 * The rules of the gesture itself — the axis decided in the first 8px, the
 * drawer's 44px edge, the click a drag ends in — stay useHorizontalSwipe's.
 *
 * "Reduce motion" (the app's setting, then the OS — motionAllowed) keeps the
 * #2034 behaviour exactly: no transform at all, and a release past the fixed
 * 56px pages in one step. It is read per press, so a setting changed while the
 * screen is open applies to the next swipe.
 *
 * jsdom has no layout, so the width is read through `measureWidth` when the
 * host passes one, else the strip's box, else `window.innerWidth`.
 */

/**
 * The settle after a release (paging or springing back), and a stepper's
 * slide. #3002 picked 240ms; on a phone that read as a flash that hurt the
 * eyes, so it is half a second (#3178) — past the slow motion tier (400ms)
 * on purpose. One value for all three, so a slide caught by the other input
 * keeps the same pace.
 */
export const MONTH_SLIDE_MS = 500;

/** Released past this share of the width, the press pages. */
const COMMIT_FRACTION = 0.3;

/** A short press still pages if it travelled this far... */
const FLING_DISTANCE = 56;
/** ...and left the glass at least this fast (px/ms). */
const FLING_SPEED = 0.4;

/** #2034's release threshold, kept for "reduce motion". */
const STEP_THRESHOLD = 56;

const SLIDE_TRANSITION = `transform ${MONTH_SLIDE_MS}ms var(--ease-lumen-out)`;

/** After the settle's transition — the strip is cleared once it is over. */
const SETTLE_GRACE_MS = 60;

export interface MonthSlideOptions {
  /** Any day of the month on screen (the host's anchor). */
  monthKey: string;
  /** Page forward / back — the same callbacks the steppers stood for. */
  onNext: () => void;
  onPrev: () => void;
  /** The strip's width in px. Omitted = measured; jsdom has no layout. */
  measureWidth?: () => number;
}

export interface MonthSlide {
  /** Spread onto the surface the finger presses (the grid's scroller). */
  swipe: HorizontalSwipeHandlers;
  /** Hand to MonthGrid's `slide`: the strip it draws, and whether to draw the months either side. */
  grid: { strip: (el: HTMLDivElement | null) => void; neighbours: boolean };
  /** The steppers: page with the slide (or in one step under "reduce motion"). */
  next: () => void;
  prev: () => void;
}

const monthOf = (key: string): string => startOfMonthKey(key);

function clamp(v: number, w: number): number {
  return Math.max(-w, Math.min(w, v));
}

/** The strip's drawn x, mid-transition included; `fallback` where it cannot be read. */
function drawnOffset(el: HTMLElement | null, fallback: number): number {
  if (!el || typeof window === "undefined") return fallback;
  const t = window.getComputedStyle(el).transform;
  const m = /^matrix\(([^)]+)\)$/.exec(t ?? "");
  if (m) {
    const tx = Number(m[1]?.split(",")[4]);
    if (Number.isFinite(tx)) return tx;
  }
  const m3 = /^matrix3d\(([^)]+)\)$/.exec(t ?? "");
  if (m3) {
    const tx = Number(m3[1]?.split(",")[12]);
    if (Number.isFinite(tx)) return tx;
  }
  return fallback;
}

export function useMonthSlide({
  monthKey,
  onNext,
  onPrev,
  measureWidth,
}: MonthSlideOptions): MonthSlide {
  const latest = useRef({ onNext, onPrev, measureWidth });
  useEffect(() => {
    latest.current = { onNext, onPrev, measureWidth };
  });

  const stripRef = useRef<HTMLDivElement | null>(null);
  const [neighbours, setNeighbours] = useState(false);

  /** The x last written to the strip (what jsdom reads back). */
  const offsetRef = useRef(0);
  /** The press being followed: where the strip was when it began. */
  const dragRef = useRef<{ base: number; follow: boolean } | null>(null);
  /** A page this hook asked for, waiting for the month to change. */
  const pendingRef = useRef<{ month: string; from: number } | null>(null);
  const frameRef = useRef<number | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const width = useCallback((): number => {
    const measured = latest.current.measureWidth?.();
    if (measured && measured > 0) return measured;
    const box = stripRef.current?.getBoundingClientRect().width ?? 0;
    if (box > 0) return box;
    return typeof window !== "undefined" ? window.innerWidth : 0;
  }, []);

  const write = useCallback((x: number, animate: boolean) => {
    offsetRef.current = x;
    const el = stripRef.current;
    if (!el) return;
    el.style.transition = animate ? SLIDE_TRANSITION : "none";
    el.style.transform = `translateX(${x}px)`;
  }, []);

  /** Stop any slide in flight, leaving the strip where it is drawn. */
  const halt = useCallback(() => {
    if (frameRef.current !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(frameRef.current);
    }
    frameRef.current = null;
    if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
    settleTimerRef.current = null;
  }, []);

  /** Back to rest: no transform, no transition, no months either side. */
  const clear = useCallback(() => {
    halt();
    offsetRef.current = 0;
    const el = stripRef.current;
    if (el) {
      el.style.transition = "";
      el.style.transform = "";
    }
    setNeighbours(false);
  }, [halt]);

  /** Slide from wherever the strip is to 0, then rest. */
  const settle = useCallback(() => {
    halt();
    write(0, true);
    settleTimerRef.current = setTimeout(
      clear,
      MONTH_SLIDE_MS + SETTLE_GRACE_MS,
    );
  }, [halt, write, clear]);

  /** Page by `dir` months, sliding from `from` (the strip's x before the page). */
  const page = useCallback(
    (dir: 1 | -1, from: number) => {
      const w = width();
      // The old month becomes the neighbour on the side it leaves by, so the
      // strip moves one width the other way to keep it where it was drawn.
      pendingRef.current = {
        month: addMonthsKey(monthKey, dir),
        from: clamp(from + dir * w, w),
      };
      setNeighbours(true);
      if (dir === 1) latest.current.onNext();
      else latest.current.onPrev();
    },
    [monthKey, width],
  );

  const swipe = useHorizontalSwipe({
    onSwipeLeft: () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (drag?.follow) page(1, offsetRef.current);
      else latest.current.onNext();
    },
    onSwipeRight: () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (drag?.follow) page(-1, offsetRef.current);
      else latest.current.onPrev();
    },
    onDrag: (dx) => {
      let drag = dragRef.current;
      if (!drag) {
        const follow = motionAllowed();
        let base = 0;
        if (follow) {
          base = drawnOffset(stripRef.current, offsetRef.current);
          halt();
          setNeighbours(true);
        }
        drag = { base, follow };
        dragRef.current = drag;
      }
      if (drag.follow) write(clamp(drag.base + dx, width()), false);
    },
    onDragAbort: () => {
      const drag = dragRef.current;
      dragRef.current = null;
      if (drag?.follow) settle();
    },
    decide: (dx, velocity): SwipeDecision => {
      const drag = dragRef.current;
      if (!drag?.follow) {
        return dx <= -STEP_THRESHOLD ? -1 : dx >= STEP_THRESHOLD ? 1 : 0;
      }
      const w = width();
      const at = clamp(drag.base + dx, w);
      if (at <= -w * COMMIT_FRACTION) return -1;
      if (at >= w * COMMIT_FRACTION) return 1;
      if (dx <= -FLING_DISTANCE && velocity <= -FLING_SPEED) return -1;
      if (dx >= FLING_DISTANCE && velocity >= FLING_SPEED) return 1;
      return 0;
    },
  });

  const step = useCallback(
    (dir: 1 | -1) => {
      if (!motionAllowed()) {
        if (dir === 1) latest.current.onNext();
        else latest.current.onPrev();
        return;
      }
      const from = drawnOffset(stripRef.current, offsetRef.current);
      halt();
      page(dir, from);
    },
    [halt, page],
  );
  const next = useCallback(() => step(1), [step]);
  const prev = useCallback(() => step(-1), [step]);

  /*
   * The month changed. Before paint, so the new month is never drawn in the
   * old one's place: put the strip where the old month still shows, then, two
   * frames on (one to commit the jump, one to start from it), slide it home.
   */
  const month = monthOf(monthKey);
  const shownMonthRef = useRef(month);
  useLayoutEffect(() => {
    if (shownMonthRef.current === month) return;
    shownMonthRef.current = month;
    const pending = pendingRef.current;
    pendingRef.current = null;
    dragRef.current = null;
    if (!pending || pending.month !== month) {
      clear();
      return;
    }
    halt();
    write(pending.from, false);
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = window.requestAnimationFrame(() => {
        frameRef.current = null;
        settle();
      });
    });
  }, [month, clear, halt, write, settle]);

  // Nothing may fire into an unmounted screen.
  useEffect(() => halt, [halt]);

  const strip = useCallback((el: HTMLDivElement | null) => {
    stripRef.current = el;
  }, []);
  const grid = useMemo(() => ({ strip, neighbours }), [strip, neighbours]);

  return { swipe, grid, next, prev };
}
