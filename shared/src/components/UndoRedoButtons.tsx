import { useCallback, useLayoutEffect, useRef } from "react";
import { Undo2, Redo2 } from "lucide-react";
import { cn } from "./cn";
import { ICON_TAP_NARROW } from "./styleTokens";

/*
 * UndoRedoButtons (Issue #304) — the header undo/redo control pair. Pure
 * presentation: the host injects reactive can-flags, handlers, and already-
 * translated labels (§3.1/§6.4). By default a direction with no history keeps
 * its button, disabled; `hideWhenEmpty` drops the pair while BOTH are empty
 * (#3093). lumen-* tokens only.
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
   * Leave the whole pair out while neither direction has anything to run
   * (#3093). The phone's header band asked for this: two dead buttons held a
   * fifth of its width while there was nothing to take back.
   *
   * The pair comes and goes together. Dropping each direction on its own put
   * Redo where Undo had just been, so a second press in the same place took
   * the first one back.
   */
  hideWhenEmpty?: boolean;
}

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
 * The border is always drawn (#2216), disabled included. A disabled button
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
  hideWhenEmpty = false,
}: UndoRedoButtonsProps): React.JSX.Element {
  const groupRef = useRef<HTMLDivElement>(null);
  /** A button was taken out while it held focus (#3093). */
  const droppedFocusRef = useRef(false);

  /*
   * The cleanup half of a ref callback, because React runs it BEFORE it
   * removes the node — the one moment `activeElement` still says whether this
   * button had focus. By the time an effect runs, focus is on <body>.
   */
  const trackFocus = useCallback((node: HTMLButtonElement) => {
    return (): void => {
      if (node === document.activeElement) droppedFocusRef.current = true;
    };
  }, []);

  /*
   * Where a keyboard press leaves focus once its button went dead or went
   * away: on the group, which stands in the pair's place in the Tab order.
   * Not on the opposite button — pressing Enter once more would then take
   * back the undo just made. Only a keyboard press gets here; keepFocus stops
   * a mouse or a tap from focusing the button at all.
   *
   * Every commit, before paint, so a screen reader never hears focus fall to
   * the page.
   */
  useLayoutEffect(() => {
    const dropped = droppedFocusRef.current;
    droppedFocusRef.current = false;
    const group = groupRef.current;
    if (!hideWhenEmpty || !group) return;
    const active = document.activeElement;
    const onDeadButton =
      active instanceof HTMLButtonElement &&
      active.disabled &&
      group.contains(active);
    const onPage = active === null || active === document.body;
    if (onDeadButton || (dropped && onPage)) group.focus();
  });

  const showPair = !hideWhenEmpty || canUndo || canRedo;
  return (
    <div
      ref={groupRef}
      // Only a parking spot for focus (see above), never a Tab stop.
      tabIndex={hideWhenEmpty ? -1 : undefined}
      className={cn(
        "flex items-center gap-0.5 max-md:gap-0",
        hideWhenEmpty && "outline-none",
        className,
      )}
    >
      {showPair && (
        <button
          ref={trackFocus}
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
      {showPair && (
        <button
          ref={trackFocus}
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
