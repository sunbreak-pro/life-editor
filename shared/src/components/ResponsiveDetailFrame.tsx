import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft } from "lucide-react";
import { DIALOG_AUTOFOCUS_SKIP } from "../hooks/useDialogA11y";
import { ItemDetailOverlay } from "./itemActions";
import { BottomSheet } from "./BottomSheet";
import { cn } from "./cn";
import { ITEM_ROLE_ICON } from "./items/itemRole";
import {
  FOCUS_RING_ON_ACCENT,
  FOCUS_RING_TIGHT,
  TITLE_LINE_FIELD,
} from "./styleTokens";

/*
 * One detail body, whichever frame the width calls for (#889).
 *
 * Schedule shows the same two panels — the event editor and the todo detail —
 * in a body-level overlay on Desktop and a full-height BottomSheet on Mobile.
 * Because the host has two separate returns, each panel was written out twice:
 * one `<ItemDetailOverlay>` const for the wide branch and one `<BottomSheet>`
 * for the narrow one, with the same title, the same body and the same close
 * guard copied between them.
 *
 * The comment above the todo pair already named the hazard — "one body rather
 * than two copies: the save button, the convert and the hand-off each carry a
 * guard, and a second literal is how one of the two layouts eventually loses
 * one of them" — and then kept two literals of the FRAME anyway. This is that
 * sentence applied one level out: the body was already shared, so the frame is
 * the last thing left to pick, and picking it is what this does.
 *
 * `open` and `onClose` stay the caller's, because they genuinely differ. The
 * event editor closes by dropping the overlay flag on Desktop and by clearing
 * the selection on Mobile — on Mobile the selection IS the sheet — so the
 * frame must not guess which one it is looking at.
 *
 * #2219: no visible heading on either width. The body's first field is the
 * item's own title, so a heading above it ("予定の詳細") only repeated what
 * kind of panel this is. `title` still names the dialog for a screen reader;
 * the close (×) sits in the top-right corner on both widths — Desktop had
 * none, so Escape and the backdrop were its only exits.
 *
 * #2660: one panel, one outline. The editors drew their own lighter card
 * (border + `bg-lumen-bg-secondary`) inside this frame's darker panel, so the
 * panel read as two nested boxes with a dark band holding nothing but the ×.
 * A body that claims the frame (useDetailFrameBody) now drops its card, and
 * the frame takes over the card's colour and draws no ×: the body's footer
 * 「キャンセル」 is the visible exit, with Escape and the backdrop on Desktop.
 *
 * A claim rather than a prop because the frame cannot know what it holds. The
 * Briefing goal panel uses this same frame with a body that has no Cancel, and
 * on a phone a full-height sheet without its × would have no exit at all — so
 * the × only goes away when the body itself says it carries one.
 *
 * #2936: the two editors open on a kind band (<DetailKindBand>) — 「予定の編集」
 * / 「Todo の編集」 — so a todo and an event laid out alike can still be told
 * apart. The band IS the dialog's heading: it claims the frame's name, and the
 * frame drops its own hidden heading, so a screen reader hears one name rather
 * than 「予定の詳細」 followed by 「予定の編集」.
 */

/**
 * Registers "this body draws its own exit" with the frame around it. Null
 * outside a frame — a pane rendered anywhere else keeps its own card.
 */
const DetailFrameClaimContext = createContext<(() => () => void) | null>(null);

/**
 * For a detail body (EventEditorPane / TodoDetailPanel). Pass whether the body
 * renders a visible Cancel; returns true when the body sits in a
 * ResponsiveDetailFrame AND has that Cancel, i.e. when the frame has become the
 * card and the body must not draw a second one.
 *
 * Layout effect, so the frame re-renders without its × before the first paint.
 * useDialogA11y picks the initial focus in a requestAnimationFrame, which runs
 * after that re-render, so the focus never lands on the button being removed.
 */
export function useDetailFrameBody(hasCancel: boolean): boolean {
  const claim = useContext(DetailFrameClaimContext);
  const framed = claim !== null && hasCancel;
  useLayoutEffect(() => {
    if (!framed || !claim) return;
    return claim();
  }, [claim, framed]);
  return framed;
}

/**
 * The id the band must carry and the call that makes it the dialog's name
 * (#2936). Null outside a frame: the band is then an ordinary heading.
 */
interface DetailFrameHeading {
  id: string;
  claim: (text: string) => () => void;
  /**
   * True when the frame is the phone's full-height sheet (#3166) — the one
   * width where the band carries a back button. The frame rather than a media
   * query decides, because `wide` is the host's fact.
   */
  sheet: boolean;
}
const DetailFrameHeadingContext = createContext<DetailFrameHeading | null>(
  null,
);

/** Which editor the band announces — the `items_meta.role` values (#2936). */
export type DetailKind = "event" | "task";

/*
 * The month chips' and the click bubble's colour pairs (BubbleKindBadge), so a
 * kind reads as the same colour in the editor as on the grid it was opened
 * from. Both pairs are opaque tokens.
 */
const KIND_BAND_FACE: Record<DetailKind, string> = {
  event: "bg-lumen-chip-event-bg text-lumen-chip-event-fg",
  task: "bg-lumen-chip-task-bg text-lumen-chip-task-fg",
};

/**
 * The back button beside the band (#3166). One bundle, for the #893 reason: a
 * label without its handler would draw a button that does nothing.
 */
export interface DetailKindBandBack {
  /** Already-translated — 「戻る」 (`common.back`). */
  label: string;
  /**
   * The body's Cancel: the host's guarded close, which asks before throwing a
   * pending draft away. Never a close of its own.
   */
  onBack: () => void;
}

export interface DetailKindBandProps {
  kind: DetailKind;
  /** Already-translated — 「予定の編集」 / 「Todo の編集」 (§6.4). */
  label: string;
  /**
   * Drawn only inside the frame's phone sheet (#3166). The Desktop overlay
   * keeps Escape and the backdrop, and a pane outside any frame has no screen
   * to go back from.
   */
  back?: DetailKindBandBack;
}

/**
 * The kind band at the top of the event and todo editors (#2936). The icon is
 * the one the kind wears in tag lists (ITEM_ROLE_ICON) and is hidden from
 * assistive tech: the words already say the kind.
 *
 * Inside a ResponsiveDetailFrame the band names the dialog. A layout effect, so
 * the frame swaps its hidden heading out before the first paint.
 */
export function DetailKindBand({
  kind,
  label,
  back,
}: DetailKindBandProps): React.JSX.Element {
  const heading = useContext(DetailFrameHeadingContext);
  useLayoutEffect(() => heading?.claim(label), [heading, label]);
  const Icon = ITEM_ROLE_ICON[kind];
  const showBack = back !== undefined && heading?.sheet === true;
  const band = (
    <h2
      id={heading?.id}
      data-detail-kind={kind}
      className={cn(
        "flex items-center gap-2 rounded-lumen-md px-3 py-1.5 text-sm font-semibold",
        showBack && "min-w-0 flex-1",
        KIND_BAND_FACE[kind],
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      {label}
    </h2>
  );
  if (!showBack) return band;
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={back.onBack}
        aria-label={back.label}
        // The sheet's first focusable; without the skip the opening focus
        // would land here instead of on the item's name field.
        {...DIALOG_AUTOFOCUS_SKIP}
        className={cn(
          "-ml-2 grid size-lumen-tap-touch shrink-0 place-items-center rounded-full",
          "text-lumen-text-secondary transition-colors",
          "hover:bg-lumen-hover hover:text-lumen-text",
          FOCUS_RING_TIGHT,
        )}
      >
        <ChevronLeft size={20} aria-hidden />
      </button>
      {band}
    </div>
  );
}

/**
 * The item's name field in both editors (#2936): no caption above it — the
 * band already says what is being edited — and set a size up from the fields
 * under it so it reads as the name. A rule under the text rather than a box
 * (#3024), so the name reads apart from the boxed fields below it.
 */
export const DETAIL_TITLE_FIELD = `${TITLE_LINE_FIELD} py-2 text-base font-semibold max-md:min-h-11`;

/*
 * The footer row both editors share (#2936): Delete and the convert action at
 * the left, Cancel and Save at the right, one look on both. On a phone the row
 * is tighter than its four labels, so each button keeps its label on one line
 * and the ROW wraps instead (#2476) — a flex item that may shrink folds its own
 * text (「キャンセ / ル」).
 */
const NARROW_NO_FOLD = "max-md:shrink-0 max-md:whitespace-nowrap";

/** Footer row container: `max-md:flex-wrap` pairs with NARROW_NO_FOLD. */
export const DETAIL_FOOTER =
  "flex items-center gap-3 border-t border-lumen-border pt-3 max-md:flex-wrap";

/**
 * Cancel and Save as one cluster at the footer's right end (#3166). As two
 * items of the wrapping row they wrapped one at a time, so on a phone the
 * event editor's Save dropped alone to the start of the next line while
 * Cancel stayed up at the right. One item wraps whole, and its `ml-auto`
 * keeps it right on whichever line it lands. Both editors draw it, so the two
 * footers cannot drift apart.
 */
export function DetailFooterCommit({
  children,
}: {
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      data-detail-footer-commit=""
      className={`ml-auto flex items-center gap-3 max-md:gap-2 ${NARROW_NO_FOLD}`}
    >
      {children}
    </div>
  );
}

/*
 * #3166: a phone's buttons are 0.75rem in from each side rather than 1rem —
 * the row is the width of the screen, and the wider pad was most of why the
 * pair could not sit on one line. The 44px floor (`max-md:min-h-11`) stays.
 * `max-md:px-3` beats `px-4` because Tailwind emits variants after the base
 * utilities, not by its place in this string.
 */
const NARROW_COMMIT_PAD = "max-md:px-3";

/**
 * Danger text, no fill. min-h-lumen-tap-min is the hit-area floor (tokens.css)
 * — the CSS `:has()` rule that applies it for free only reaches icon-ONLY
 * buttons, and this one carries a label too.
 */
export const DETAIL_FOOTER_DELETE_BTN = `flex min-h-lumen-tap-min items-center gap-1.5 rounded-sm text-sm font-medium text-lumen-danger max-md:min-h-11 ${NARROW_NO_FOLD} ${FOCUS_RING_TIGHT}`;

/**
 * The convert action: text, not the full-width outlined row it was, beside
 * Delete. Grey since #3167 — in accent it read as a second commit next to
 * Save; the underline is what still marks it as an action.
 */
export const DETAIL_FOOTER_TEXT_BTN = `rounded-sm text-sm font-medium text-lumen-text-secondary underline underline-offset-2 transition-colors hover:text-lumen-text max-md:min-h-11 ${NARROW_NO_FOLD} ${FOCUS_RING_TIGHT}`;

/**
 * No outline since #3167: the outlined Cancel and the recessed disabled Save
 * (a grey fill inside a ring) read as the same kind of button. Grey text with a
 * hover fill keeps Save the only boxed control in the row.
 */
export const DETAIL_FOOTER_CANCEL_BTN = `rounded-lumen-md px-4 py-2 text-sm font-medium text-lumen-text-secondary transition-colors hover:bg-lumen-hover hover:text-lumen-text max-md:min-h-11 ${NARROW_COMMIT_PAD} ${NARROW_NO_FOLD} ${FOCUS_RING_TIGHT}`;

/**
 * Always an accent fill, a paler one while there is nothing to save (#3167).
 * The panel spends most of its time with Save disabled, and #1803's grey
 * recess made it look like the outlined Cancel beside it, so the row lost its
 * one coloured button. The hue says "this is where you commit" even before
 * anything changed. DISABLED_FILLED_BTN stays on the other filled buttons,
 * which do not sit next to a Cancel.
 *
 * Only the fill pales, and the label turns to the body text colour (#3203).
 * #3167 faded the whole button with `opacity-40`, which took the label down
 * with the fill to 1.92:1 (Light) and 2.47:1 (Dark); on-accent is chosen for
 * the full accent and has nothing to hold on to once the fill is pale.
 *
 * `disabled:hover:bg-lumen-accent-disabled` is load-bearing: `:hover` still
 * matches a disabled button and ties with `:disabled` on specificity, so
 * without it a hover would repaint the dead Save in the hover shade.
 */
export const DETAIL_FOOTER_SAVE_BTN = `rounded-lumen-md bg-lumen-accent px-4 py-2 text-sm font-medium text-lumen-on-accent transition-colors hover:bg-lumen-accent-hover max-md:min-h-11 ${NARROW_COMMIT_PAD} ${NARROW_NO_FOLD} ${FOCUS_RING_ON_ACCENT} disabled:cursor-not-allowed disabled:bg-lumen-accent-disabled disabled:text-lumen-text disabled:hover:bg-lumen-accent-disabled`;

export interface ResponsiveDetailFrameProps {
  /** True on Desktop widths: the overlay. False: the sheet. */
  wide: boolean;
  open: boolean;
  /**
   * Already-translated name of the dialog (§6.4). Read by assistive tech
   * only since #2219 — the frame draws no heading. A body that draws a
   * <DetailKindBand> replaces it with the band's words (#2936).
   */
  title: string;
  /**
   * Already-translated accessible name for the corner close (×) button. Unused
   * while the body claims the frame (#2660) — it is drawn only around a body
   * that has no Cancel of its own.
   */
  closeLabel: string;
  onClose: () => void;
  /**
   * Widen the Desktop overlay (#1664) — for a body that lays its fields out in
   * two columns. Ignored by the sheet, which is the phone's full width either
   * way.
   */
  wideOverlay?: boolean;
  children: ReactNode;
}

export function ResponsiveDetailFrame({
  wide,
  open,
  title,
  closeLabel,
  onClose,
  wideOverlay,
  children,
}: ResponsiveDetailFrameProps) {
  const headingId = useId();
  const bandId = useId();
  const [claims, setClaims] = useState(0);
  const claim = useCallback(() => {
    setClaims((n) => n + 1);
    return () => setClaims((n) => n - 1);
  }, []);
  // #2660: the body carries its own exit, so the frame is the card.
  const single = claims > 0;
  // #2936: the body's kind band, when it draws one, names the dialog instead.
  const [bandText, setBandText] = useState<string | null>(null);
  const heading = useMemo<DetailFrameHeading>(
    () => ({
      id: bandId,
      claim: (text) => {
        setBandText(text);
        return () => setBandText(null);
      },
      sheet: !wide,
    }),
    [bandId, wide],
  );
  const body = (
    <DetailFrameClaimContext.Provider value={claim}>
      <DetailFrameHeadingContext.Provider value={heading}>
        {children}
      </DetailFrameHeadingContext.Provider>
    </DetailFrameClaimContext.Provider>
  );
  if (wide) {
    return (
      <ItemDetailOverlay
        open={open}
        // #2219: named by a heading only a screen reader sees, so the panel
        // opens on the body's title field rather than on a caption. #2936: a
        // body with a kind band is named by the band, and the hidden heading
        // goes — two headings would announce two names.
        labelledBy={bandText !== null ? bandId : headingId}
        closeLabel={single ? undefined : closeLabel}
        surface={single ? "secondary" : undefined}
        size={wideOverlay ? "panel" : undefined}
        onClose={onClose}
        /*
         * #1728: always — the sheet below has had a scroller since #874, and
         * the overlay had none, so the SAME body was reachable on a phone and
         * unreachable on a 1440x900 desktop once the repeat section unfolded
         * its weekday pills. Both branches of this fold now guarantee one
         * scrolling box around the body, which is what makes "the detail body
         * may grow" a safe thing for a host to assume.
         *
         * Not a prop for the caller to pass: a host that had to remember it
         * is a host that will forget it, and this component exists precisely
         * to stop the two frames drifting apart.
         */
        fitViewport
      >
        {bandText === null && (
          <h2 id={headingId} className="sr-only">
            {title}
          </h2>
        )}
        {/* Clears the corner close button, which sits over the panel's
            padding rather than in a header row of its own. Without the
            button there is nothing to clear, and the body's first row starts
            at the top (#2660). */}
        <div className={single ? undefined : "pt-6"}>{body}</div>
      </ItemDetailOverlay>
    );
  }
  // fullScreen since #874: a 92svh sheet left a live strip of the screen
  // behind it that re-flowed on every keyboard open, and the scroller that
  // keeps a tall editor from pushing its own top edge off-screen comes with
  // it rather than being rebuilt per host.
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      // The sheet takes its name as a label rather than by reference, so the
      // band's words are handed over as that label (#2936).
      title={bandText ?? title}
      hideTitle
      closeLabel={closeLabel}
      hideClose={single}
      surface={single ? "secondary" : undefined}
      fullScreen
    >
      {body}
    </BottomSheet>
  );
}
