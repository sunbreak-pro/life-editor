import { useCallback, useLayoutEffect, useRef } from "react";
import { Undo2, Redo2 } from "lucide-react";
import { cn } from "./cn";
import { ICON_TAP_NARROW } from "./styleTokens";

/*
 * UndoRedoButtons (Issue #304) — the header undo/redo control pair. Pure
 * presentation: the host injects reactive can-flags, handlers, and already-
 * translated labels (§3.1/§6.4). By default a direction with no history keeps
 * its button, disabled; `hideUnavailable` drops it instead (#3093). lumen-*
 * tokens only.
 */

export interface UndoRedoButtonsProps {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Already-translated labels (aria-label + title). */
  undoLabel: string;
  redoLabel: string;
  className?: string;
  /**
   * Leave out a direction with nothing to run, rather than drawing it
   * disabled (#3093). The phone's header band asked for this: two dead
   * buttons held a fifth of its width while there was nothing to take back.
   * The wide header keeps the disabled pair.
   */
  hideUnavailable?: boolean;
}

type Direction = "undo" | "redo";

/*
 * ICON_TAP_NARROW — the phone's icon-only floor, below the app's single
 * breakpoint only (#1512, #2673).
 *
 * Conditional because this ONE component draws both pairs: the Desktop header
 * row (web/src/HeaderUndoRedo.tsx) and the narrow header row, where the audit
 * measured 36×36. A 2rem mouse target is right on Desktop and too small for a
 * thumb, so the floor has to be the narrow branch's alone.
 *
 * Growing the BOX, not hanging a pseudo-element over it the way
 * TAP_TARGET_TALL does: these two touch on a phone, so a hit area wider than
 * the box would reach across onto its neighbour — and Undo landing on Redo is
 * worse than either being small. That is the surrounding-check the
 * TAP_TARGET_TALL doc-comment asks for, coming out the other way.
 *
 * min-* rather than max-md:size-11 because `cn`/plain strings do not resolve
 * two utilities of one property by call order (#830); min-height/min-width are
 * separate properties and beat `size-8` in the used-value calculation.
 *
 * `max-md:` is the same lever ItemLinkMenu and SlashMenu already use for this
 * exact floor, so it is what this follows. Its one known cost, stated plainly
 * because tokens.css:604 warns about it: the variant is REM-based (48rem =
 * 864px at the default 18px root) while the shell switches layouts on a literal
 * 768px, so between those two widths a Desktop window draws the wide header
 * with the mobile-sized pair. Nothing breaks — the wide header is 3.75rem, so
 * they still fit — and pinning it instead would mean inventing a second
 * breakpoint convention for one button pair.
 *
 * The border is always drawn (#2216), disabled included — wherever a disabled
 * button is drawn at all; `hideUnavailable` leaves it out instead. A disabled button
 * used to fade as a whole (`opacity-40`), border and all, so a pair with no
 * history read as missing rather than as "nothing to undo". Now only the
 * glyph steps down to the tertiary text token; the box keeps its full
 * `border-strong` outline, which is what tells the user the control is there.
 */
const BTN = `${ICON_TAP_NARROW} flex size-8 items-center justify-center rounded-lumen-md border border-lumen-border-strong text-lumen-text-secondary transition-colors hover:bg-lumen-hover hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent disabled:cursor-not-allowed disabled:text-lumen-text-tertiary disabled:hover:bg-transparent disabled:hover:text-lumen-text-tertiary`;

/*
 * Press without taking focus (#1690).
 *
 * These are a text editor's toolbar buttons in everything but placement: the
 * header pair now drives the FOCUSED body editor's own history, and a plain
 * button steals focus on mousedown — so the editor would blur, withdraw its
 * history, and the click that arrived a moment later would land on the app
 * stack instead. Preventing the default on mousedown is the standard answer
 * and costs nothing when no editor is focused. Tab still reaches the buttons,
 * so keyboard users are unaffected.
 */
const keepFocus = (e: { preventDefault: () => void }): void => {
  e.preventDefault();
};

export function UndoRedoButtons({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  undoLabel,
  redoLabel,
  className,
  hideUnavailable = false,
}: UndoRedoButtonsProps): React.JSX.Element {
  const groupRef = useRef<HTMLDivElement>(null);
  const undoRef = useRef<HTMLButtonElement | null>(null);
  const redoRef = useRef<HTMLButtonElement | null>(null);
  /*
   * The direction whose button was taken out while it held focus (#3093),
   * kept until focus lands on a button again.
   *
   * Only a keyboard press can get here — keepFocus stops a mouse or a tap
   * from focusing the button, so the editor that owns focus is never touched.
   * A removed element drops focus to <body>, and the next Tab would start
   * from the top of the page. That can happen twice over: the manager pops a
   * command before awaiting its write and only pushes it to the other stack
   * afterwards, so any re-render in between draws BOTH directions as empty.
   */
  const orphanedRef = useRef<Direction | null>(null);

  /*
   * A ref callback, because React detaches refs BEFORE it removes the node —
   * the one moment `activeElement` still says whether this button had focus.
   * By the time an effect runs, the node is gone and focus is on <body>.
   */
  const trackUndo = useCallback((node: HTMLButtonElement | null): void => {
    if (node === null && undoRef.current === document.activeElement) {
      orphanedRef.current = "undo";
    }
    undoRef.current = node;
  }, []);
  const trackRedo = useCallback((node: HTMLButtonElement | null): void => {
    if (node === null && redoRef.current === document.activeElement) {
      orphanedRef.current = "redo";
    }
    redoRef.current = node;
  }, []);

  /*
   * Every commit, before paint, so a screen reader never hears focus fall to
   * the page. The opposite direction comes first: it is the one a keyboard
   * user pressing Undo wants next. With neither drawn — mid-write, or the
   * history cleared — focus waits on the group itself, which is where the
   * pair stood in the Tab order, and moves on to whichever button appears
   * while it is still waiting there.
   */
  useLayoutEffect(() => {
    const lost = orphanedRef.current;
    const group = groupRef.current;
    if (!lost || !group) return;
    const active = document.activeElement;
    const stranded = active === null || active === document.body;
    if (!stranded && active !== group) {
      // Focus went somewhere on purpose while it waited; leave it there.
      orphanedRef.current = null;
      return;
    }
    const target =
      lost === "undo"
        ? (redoRef.current ?? undoRef.current)
        : (undoRef.current ?? redoRef.current);
    if (target) {
      orphanedRef.current = null;
      target.focus();
    } else if (active !== group) {
      group.focus();
    }
  });

  const showUndo = canUndo || !hideUnavailable;
  const showRedo = canRedo || !hideUnavailable;
  return (
    <div
      ref={groupRef}
      // Only a parking spot for focus (see above), never a Tab stop.
      tabIndex={hideUnavailable ? -1 : undefined}
      className={cn(
        "flex items-center gap-0.5 max-md:gap-0",
        hideUnavailable && "outline-none",
        className,
      )}
    >
      {showUndo && (
        <button
          ref={trackUndo}
          type="button"
          onClick={onUndo}
          onMouseDown={keepFocus}
          disabled={!canUndo}
          aria-label={undoLabel}
          title={undoLabel}
          className={BTN}
        >
          <Undo2 aria-hidden className="size-4" />
        </button>
      )}
      {showRedo && (
        <button
          ref={trackRedo}
          type="button"
          onClick={onRedo}
          onMouseDown={keepFocus}
          disabled={!canRedo}
          aria-label={redoLabel}
          title={redoLabel}
          className={BTN}
        >
          <Redo2 aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}
