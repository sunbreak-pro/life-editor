import { useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import {
  DEFAULT_MOBILE_FONT_SIZE_STEP,
  fontSizeToPx,
} from "../constants/fontSize";
import { useDialogA11y, hasOpenDialogLayer } from "../hooks/useDialogA11y";
import { useSwipeToDismiss } from "../hooks/useSwipeToDismiss";
import { useEdgeSwipeOpen } from "../hooks/useEdgeSwipeOpen";
import { useRightSidebarContext } from "../hooks/useRightSidebarContext";
import { RightSidebarContents } from "./RightSidebarContents";
import { cn } from "./cn";
import { ICON_TAP_NARROW } from "./styleTokens";

/*
 * MobileDrawer — the narrow-width counterpart of <RightSidebar> (App Shell
 * Turn 2). Follows the BottomSheet construction (portal to <body>, Escape to
 * close, backdrop-click to close) but slides in from the LEFT and holds the
 * SAME detail content as the Desktop panel. This is the "詳細" drawer opened by
 * the hamburger toggle — role-separate from the nav "More" bottom sheet.
 *
 * Keyboard/focus behaviour comes from useDialogA11y, the same hook Modal and
 * BottomSheet use (#508): Escape closes, Tab cycles inside the panel, focus
 * lands inside on open and goes back to the opener on close. Joining the hook's
 * layer stack also fixes stacking: a dialog opened on top of the drawer now
 * takes the Escape instead of the drawer's own document listener racing it
 * (#517). Scroll is not locked, matching BottomSheet.
 *
 * It also SLIDES rather than appearing (#1050): the panel comes in from the
 * left edge while the scrim fades up behind it, so the drawer reads as having
 * arrived from somewhere. Both are CSS animations with no fill-mode on
 * purpose — a `forwards` fill would keep its final transform applied and
 * override the inline one the drag below writes.
 *
 * Swiping the panel toward its own edge closes it (#792) — the drawer enters
 * from the left, so it leaves to the left. Dragging in from the left screen
 * edge is the matching entrance (#1050, useEdgeSwipeOpen). The handlers sit on
 * the whole panel, but a press only starts the gesture within the band along
 * the panel's RIGHT edge (`bandPanelRef`, #2925): the contents are not all
 * vertical — the materials tag row scrolls sideways — and a leftward flick
 * along that row used to close the drawer instead of scrolling it. The right
 * edge is where the panel meets the scrim, so the band sits next to the area
 * that already closes on a tap. `touch-pan-y` tells the browser to keep owning
 * vertical scroll on the panel and its scrolling well (#1204); a sideways
 * scroller inside re-enables its own horizontal pan, and a press outside the
 * band is never defended against it. The hook also hands back any press that
 * commits to the vertical axis, so a scroll that wanders sideways from inside
 * the band cannot turn into a dismiss.
 *
 * The closing gesture reaches PAST the panel (#1402): the same handlers sit on
 * the scrim, so a leftward drag begun beside the drawer closes it too. Aiming a
 * thumb at the edge of a panel is the fiddly half of the gesture, and the scrim
 * already answers a tap with "close" — answering a swipe with the same thing
 * takes nothing away from it. On a mouse the scrim's own mousedown closes first
 * and the drag never starts, which is the behaviour it already had; touch is
 * what this is for, and there the compatibility mousedown only arrives after a
 * press that did NOT become a swipe.
 *
 * Both elements share one hook instance, which is safe because the handlers are
 * idempotent under bubbling: a press inside the panel runs the panel's handler
 * and then the scrim's with the same pointer id and the same state, and the
 * panel's release clears the tracked press before the scrim's release reads it,
 * so the drag still dismisses exactly once.
 *
 * §5: the drawer panel is opaque (bg-subsidebar); the black/30 scrim is the
 * allowed overlay exception (brief specifies .3 for this drawer). Safe-area
 * insets are held INSIDE the drawer so the header/body clear the notch + home
 * indicator. Copy injected already-translated (§6.4).
 */

/**
 * The panel's width in px, pinned to the "medium" font size (#1400).
 *
 * It used to be `w-80` — 20rem — and rem means "whatever the root font size
 * is", which the appearance setting rewrites on documentElement (ThemeContext).
 * So the drawer quietly grew and shrank with the type scale: 280px on the small
 * preset, 440px on the large one, which is wider than the phone it sits on. A
 * drawer is furniture, not text; it should stay put when the type gets bigger.
 *
 * The number is derived rather than typed in, so "the width it had at medium"
 * stays true if the preset itself ever moves: 20rem at the medium preset's 18px
 * is 360px. It is an inline style rather than a Tailwind class because that is
 * the only form jsdom can read back — the test env has no layout and no
 * stylesheet (CLAUDE.md §7.1), so a class would be unverifiable.
 *
 * The `max-w-[85vw]` beside it is the companion guard: 360px covers a 360px
 * phone edge to edge, leaving no scrim to tap outside of — which the smaller
 * presets used to provide by accident. vw does not track the font size, so the
 * cap keeps the pin intact.
 */
const DRAWER_WIDTH_PX = 20 * fontSizeToPx(DEFAULT_MOBILE_FONT_SIZE_STEP);

export interface MobileDrawerProps {
  /**
   * Already-translated panel name ("詳細"). Since #2279 it is the dialog's
   * `aria-label` only — the visible header row is gone.
   */
  title: string;
  /** Already-translated aria-label for the floating close button. */
  closeLabel: string;
  /** Already-translated empty-state copy. */
  emptyLabel: string;
}

export function MobileDrawer({
  title,
  closeLabel,
  emptyLabel,
}: MobileDrawerProps) {
  // #753: Escape, the scrim and the close button are all the user asking, so
  // all three take the guarded route — the drawer holds the same portalled
  // panel the Desktop sidebar does, and closing it unmounts the draft inside.
  const { isOpen, open, requestClose, contentCount, setPortalTarget } =
    useRightSidebarContext();
  /*
   * Open ON the close button (#2505). The drawer's content is whatever the
   * section portalled in, so "the first focusable control" was nobody's choice:
   * on the morning paper it was a recharts svg (tabindex=0), which opened in a
   * white focus ring with its tooltip up. The close button is the one control
   * every drawer has, and it is the drawer's own.
   */
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useDialogA11y<HTMLDivElement>({
    open: isOpen,
    onClose: requestClose,
    initialFocus: () => closeRef.current,
  });
  // Swipe goes through requestClose for the same reason the scrim and the ×
  // do: it is the user asking, so the unsaved-draft guard gets its say (#753).
  const swipe = useSwipeToDismiss({
    direction: "left",
    onDismiss: requestClose,
    bandPanelRef: panelRef,
  });
  /*
   * …and the way back in (#1050). Mounted here rather than in AppShell because
   * this component already exists exactly when the gesture should: AppShell
   * renders it on the NARROW branch only, and only when the host asked for a
   * detail panel at all. `open` and not `toggle`: a swipe in from the edge is
   * an "open" gesture with a direction, so repeating it must not close what it
   * just opened.
   *
   * The veto stands the gesture down whenever any aria-modal surface is up —
   * a sheet, a modal, or this drawer itself — so a drag inside an open sheet
   * cannot open the drawer behind it. Checked at press time, so it sees the
   * state when the finger lands rather than at the last render.
   */
  useEdgeSwipeOpen({
    onOpen: open,
    shouldStart: () => !isOpen && !hasOpenDialogLayer(),
  });

  if (!isOpen || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="lumen-scrim-in fixed inset-0 z-50 flex touch-pan-y bg-black/30"
      onMouseDown={requestClose}
      {...swipe.handlers}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        {...swipe.handlers}
        style={{
          width: `${DRAWER_WIDTH_PX}px`,
          transform:
            swipe.offset > 0 ? `translateX(-${swipe.offset}px)` : undefined,
          transition: swipe.dragging ? "none" : undefined,
        }}
        className="lumen-drawer-in-left relative flex h-full max-w-[85vw] touch-pan-y flex-col border-r border-lumen-border bg-lumen-bg-subsidebar shadow-lumen-lg pl-[env(safe-area-inset-left)] pb-[env(safe-area-inset-bottom)] pt-[var(--app-top-inset)] transition-transform duration-200 ease-out"
      >
        <RightSidebarContents
          emptyLabel={emptyLabel}
          contentCount={contentCount}
          setPortalTarget={setPortalTarget}
        />
        {/*
         * The drawer's visible way out (#2279). It lived in the "Details"
         * header row until that row was dropped; it now floats just outside
         * the panel's right edge, near the top, over the scrim. Kept INSIDE
         * the panel element on purpose: the panel's mousedown stopper keeps a
         * press on it from also reaching the scrim, the focus trap still
         * cycles through it, and it rides along with the swipe transform.
         *
         * The icon-only square (#3215) and ml-2 fit the 15vw the panel's
         * max-w-[85vw] always leaves free: 42px of the 54px on a 360px phone.
         * The top offset clears the notch the same way the panel's own padding does.
         */}
        <button
          ref={closeRef}
          type="button"
          onClick={requestClose}
          aria-label={closeLabel}
          className={cn(
            "absolute left-full top-[calc(var(--app-top-inset)+0.75rem)] ml-2 grid place-items-center rounded-full",
            "border border-lumen-border bg-lumen-bg text-lumen-text-secondary shadow-lumen-md",
            "transition-colors hover:bg-lumen-hover hover:text-lumen-text",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent",
            ICON_TAP_NARROW,
          )}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </div>,
    document.body,
  );
}
