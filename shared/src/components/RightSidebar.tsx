import { useEffect, useRef, useState } from "react";
import type {
  AnimationEvent,
  CSSProperties,
  KeyboardEvent,
  PointerEvent,
} from "react";
import { useRightSidebarContext } from "../hooks/useRightSidebarContext";
import { RightSidebarContents } from "./RightSidebarContents";

/*
 * RightSidebar — Desktop push-in detail panel (App Shell Turn 2).
 *
 * Rendered as a flex sibling of <main> inside AppShell's wide layout, so it
 * PUSHES the main area (main shrinks) rather than overlaying it — no `fixed`,
 * per brief §3 (overlay 禁止). Opaque subsidebar surface + left border (§5).
 * A left-edge handle resizes the width (clamped 240–560px, and never past the
 * point where <main> would drop under 520px — #2496) via pointer capture and
 * ←/→ keys. Pure presentation: copy injected already-translated (§6.4).
 *
 * Opening slides it in from the right (#1050) instead of the layout jumping.
 * The panel unmounts once closed, so the animation replays on each open and
 * never re-runs on a resize (that changes `width`, not the mounted-ness).
 *
 * Closing plays the same slide backwards (#2997). The panel stays mounted for
 * the length of the exit, which is what keeps whatever a section portalled
 * into it on screen until it has slid away: the portal target is only cleared
 * by RightSidebarContents unmounting. Without motion (the app's reduce setting,
 * or the OS one under "system") it unmounts at once, as it always did, rather
 * than holding an invisible panel for a timer the CSS no longer runs.
 */
export interface RightSidebarProps {
  /** Already-translated panel title ("詳細"). */
  title: string;
  /** Already-translated empty-state copy. */
  emptyLabel: string;
  /** Already-translated aria-label for the resize handle (names the action). */
  resizeLabel: string;
}

const MIN_WIDTH = 240;
const MAX_WIDTH = 560;
const KEY_STEP = 16;
/** The room the panel leaves <main> before its own floor wins (#2496). */
const MAIN_FLOOR = 520;

/*
 * #2496 — the floor under <main>. The 240–560 clamp is about the panel alone,
 * so on a 1280px window a 560px panel left <main> ~430px, and a section with a
 * rail of its own (Connect's 260px tag list) was left a ~170px column in which
 * every label folded. The panel now stops where <main> would drop under this.
 *
 * CSS rather than a measurement: the parent row holds only <main> and this
 * panel, so `100%` is exactly their sum, and the cap follows a window resize
 * or a collapsed nav with no observer. `max(MIN_WIDTH, …)` keeps the panel's
 * own floor — on a small window <main> gives way, as it did before. The stored
 * width is left alone, so widening the window brings the panel back to it.
 * The floor is 520px (= MAIN_FLOOR) and the panel's own floor 240px
 * (= MIN_WIDTH), both spelled out in the class because Tailwind only sees
 * literal strings. How far <main> may give way is AppShell's call (#2544): it
 * folds the nav to its rail before <main> drops under 320px.
 */
const CAP_CLASS = "max-w-[max(240px,calc(100%_-_520px))]";

/** The keyframes of the exit, matched against `animationend` (tokens.css). */
const CLOSE_ANIMATION = "lumen-panel-out-right";
/*
 * The exit normally ends on its own `animationend`. This is only the backstop
 * for a browser that never sends one, so it is kept longer than the exit's
 * duration (--duration-lumen-slow, 400ms) rather than repeating that number.
 */
const CLOSE_FALLBACK_MS = 600;

/**
 * Whether the panel may animate its close, read the way tokens.css decides
 * whether animations run: the app's `data-reduce-motion` on <html> first
 * ("reduce" never, "off" always), and with no attribute ("system") the OS
 * setting. CSS alone cannot answer this for the panel: it shortens the
 * animation to nothing, but the panel would still wait out the exit.
 *
 * No `matchMedia` (jsdom) counts as no motion, so a close stays synchronous
 * wherever nothing could have been seen to move anyway.
 */
function panelMotionAllowed(): boolean {
  if (typeof document === "undefined") return false;
  const setting = document.documentElement.getAttribute("data-reduce-motion");
  if (setting === "reduce") return false;
  if (setting === "off") return true;
  if (typeof window.matchMedia !== "function") return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function clampWidth(w: number): number {
  return Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, Math.round(w)));
}

/**
 * The width the open panel takes in a row of `rowWidth` px (= <main> + panel),
 * from the stored width: the same sum CAP_CLASS has the browser do.
 *
 * #2544: AppShell asks this to decide whether <main> would drop under its own
 * floor and the nav should fold. It is arithmetic rather than a measurement
 * because the answer changes the very row it would measure, and because jsdom
 * has no layout to measure in tests. It sits beside CAP_CLASS so the two
 * numbers move together.
 */
export function rightSidebarWidthFor(
  storedWidth: number,
  rowWidth: number,
): number {
  return Math.max(
    MIN_WIDTH,
    Math.min(clampWidth(storedWidth), rowWidth - MAIN_FLOOR),
  );
}

export function RightSidebar({
  title,
  emptyLabel,
  resizeLabel,
}: RightSidebarProps) {
  const { isOpen, width, setWidth, contentCount, setPortalTarget } =
    useRightSidebarContext();
  const asideRef = useRef<HTMLElement>(null);
  const resizingRef = useRef(false);
  /*
   * #2997 — `closing` keeps the panel drawn while it slides out. It is set in
   * render, on the very render where `isOpen` turns false: an effect would run
   * after a commit that had already returned null, and that commit unmounts
   * the contents and drops every portalled section with them. Opening again
   * mid-exit clears it, and the entrance replays from its first frame.
   */
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    setClosing(!isOpen && panelMotionAllowed());
  }

  useEffect(() => {
    if (!closing) return;
    const id = window.setTimeout(() => setClosing(false), CLOSE_FALLBACK_MS);
    return () => window.clearTimeout(id);
  }, [closing]);

  const onAnimationEnd = (e: AnimationEvent<HTMLElement>) => {
    // The entrance ends here too, and so does any animation inside the panel
    // that bubbles up; only the exit's own end may unmount it.
    if (e.target !== e.currentTarget) return;
    if (e.animationName !== CLOSE_ANIMATION) return;
    setClosing(false);
  };
  /*
   * #1103 — rAF throttle for the drag (D-20260818-shared-fix-1 = A).
   *
   * A pointermove fires far more often than the screen repaints, and every
   * `setWidth` here is not just a React state update: it is `useLocalStorage`'s
   * setter, so each call also does a synchronous JSON.stringify + setItem. And
   * because RightSidebarContext keeps `width` in the same memoized value as
   * `open` / `close`, one tick re-renders every consumer of that context —
   * NotesView and KanbanView included — not just this panel.
   *
   * So we hold the newest width in a ref and commit it once per frame. Nothing
   * outside this file changes: `setWidth` keeps its contract, it just gets
   * called at the rate the screen can actually show.
   */
  const pendingWidthRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const queueWidth = (next: number) => {
    // Last move inside the frame wins — intermediate positions are never drawn.
    pendingWidthRef.current = next;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const queued = pendingWidthRef.current;
      pendingWidthRef.current = null;
      if (queued !== null) setWidth(queued);
    });
  };

  /*
   * Cancel the queued frame AND apply its value now. Called when the gesture
   * ends, which is what keeps the release position from being thrown away: a
   * pointerup one millisecond after the last pointermove would otherwise leave
   * the newest width sitting in the ref with its frame cancelled by unmount.
   */
  const flushWidth = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const queued = pendingWidthRef.current;
    pendingWidthRef.current = null;
    if (queued !== null) setWidth(queued);
  };

  // The file's first teardown. Null-checked so StrictMode's double-invoke and a
  // close with no drag in flight are both no-ops.
  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  const onHandlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizingRef.current = true;
  };

  const onHandlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!resizingRef.current || !asideRef.current) return;
    // Panel is pinned to the right; its right edge is fixed, so width is the
    // distance from the pointer to that edge — robust regardless of start point.
    const right = asideRef.current.getBoundingClientRect().right;
    queueWidth(clampWidth(right - e.clientX));
  };

  const endResize = (e: PointerEvent<HTMLDivElement>) => {
    resizingRef.current = false;
    flushWidth();
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const onHandleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Arrow keys stay synchronous: they step from the CURRENT width, so N
    // presses inside one frame have to be N steps, not one. Flushing first only
    // stops a frame queued by an in-flight drag from landing after this press
    // and undoing it — a no-op when nothing is pending, which is the norm.
    flushWidth();
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setWidth(clampWidth(width + KEY_STEP));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setWidth(clampWidth(width - KEY_STEP));
    }
  };

  if (!isOpen && !closing) return null;

  // Persisted width can be out of range (hand-edited storage, or MIN/MAX
  // changed across versions) — re-clamp at render so a stale value can never
  // squeeze <main> below its minimum.
  const renderWidth = clampWidth(width);

  return (
    <aside
      ref={asideRef}
      // The panel's name (#2279): the visible "Details" row is gone, so the
      // landmark carries it for assistive tech instead.
      aria-label={title}
      /*
       * `--lumen-panel-w` feeds the open animation (#1050), which slides the
       * panel in from the right by running `margin-right` from -width to 0,
       * and the close one (#2997), which runs it back.
       *
       * Animating the MARGIN rather than the width is what keeps the contents
       * still: the panel is its final width for the whole slide, so nothing
       * inside reflows, and <main> (flex-1) takes back the space frame by
       * frame — the push-in this panel is supposed to be. The parent flex row
       * is overflow-hidden, so the off-screen part is clipped rather than
       * spilling. A width animation would squash every row inside it instead.
       */
      style={
        {
          width: renderWidth,
          "--lumen-panel-w": `${renderWidth}px`,
        } as CSSProperties
      }
      className={`${closing ? CLOSE_ANIMATION : "lumen-panel-in-right"} relative flex flex-shrink-0 flex-col border-l border-lumen-border bg-lumen-bg-subsidebar ${CAP_CLASS}`}
      data-panel-closing={closing ? "yes" : undefined}
      // A panel on its way out is already closed for the user: nothing in it
      // takes focus or a click (the resize handle included).
      inert={closing}
      onAnimationEnd={onAnimationEnd}
    >
      {/* Left-edge resize handle. role=separator + arrow keys for a11y. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-valuenow={renderWidth}
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-label={resizeLabel}
        tabIndex={0}
        onPointerDown={onHandlePointerDown}
        onPointerMove={onHandlePointerMove}
        onPointerUp={endResize}
        onPointerCancel={endResize}
        onKeyDown={onHandleKeyDown}
        className="absolute inset-y-0 left-0 z-10 w-[6px] cursor-col-resize hover:bg-lumen-accent/30 focus-visible:bg-lumen-accent/30 focus-visible:outline-none"
      />
      {/* No close × of our own (#1284): the SectionHeader's
          <RightSidebarToggle> sits right above this panel and already closes
          it. That path is still the GUARDED one — RightSidebarContext's
          toggle() calls requestClose while open — so #753's unsaved-draft
          question is untouched by dropping the button. */}
      <RightSidebarContents
        emptyLabel={emptyLabel}
        contentCount={contentCount}
        setPortalTarget={setPortalTarget}
      />
    </aside>
  );
}
