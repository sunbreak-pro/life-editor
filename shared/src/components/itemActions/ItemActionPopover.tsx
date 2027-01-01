import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Pencil } from "lucide-react";
import { cn } from "../cn";
import type { ItemAction } from "./types";
import { ItemActionRow } from "./ItemActionRow";
import { clampToViewport, useFloatingDismiss } from "./floating";
import { TimeRangeField } from "../TimeRangeField";
import { isImeComposing } from "../../utils/imeGuard";
import { hasOpenDialogLayer } from "../../hooks/useDialogA11y";
import {
  CARD_BTN_TAP,
  FOCUS_RING_ON_ACCENT,
  TITLE_LINE_FIELD,
} from "../styleTokens";

/*
 * ItemActionPopover (Issue #307) — the generic click bubble for an item.
 * A fixed-positioned portal at the click point (viewport-clamped, Escape +
 * outside-mousedown close) showing: a host-rendered `summary` (title + meta),
 * a declarative list of quick `actions`, and a primary "edit detail" button
 * that hands off to the detail overlay.
 *
 * Consumer: Schedule (#299 single-click summary + "詳細を編集"; #551 unified
 * it with the right-click path and retired the separate ItemContextMenu, so
 * the inline-input swap that menu owned lives here now: selecting an action
 * with `inlineInput` (e.g. rename) replaces the action list with a seeded
 * text input — Enter commits, Escape cancels, IME-safe. The edit-detail
 * button hides while the input is up so Enter has exactly one meaning.
 *
 * Pure presentation (§3.1/§6.4): no DataService, no useTranslation; `summary`
 * and every label arrive already translated. lumen-* tokens only; opaque (§5).
 *
 * #2222: a host can make the summary itself editable (`quickEdit`). The
 * summary then answers a double-click — or Enter while it has focus, so the
 * keyboard keeps a way in — by turning into a small form for the title and,
 * when the host passes them, the date and the time. Enter or the save button
 * commits, Escape backs out to the summary. Blur keeps the draft, the same
 * rule the detail editor follows (D-20260810-sched-1). This replaces the
 * schedule bubble's "Rename" / "Edit time" rows: the fields sit where the
 * values are printed instead of behind a row named after them.
 *
 * @example
 * <ItemActionPopover
 *   position={{ x, y }}
 *   summary={<><p className="font-semibold">{item.title}</p><p>{when}</p></>}
 *   actions={[
 *     { id: "rename", label: t("rename"),
 *       inlineInput: { value: title, ariaLabel: t("rename"), onCommit: rename } },
 *     { id: "duplicate", label: t("duplicate"), onSelect: dup },
 *   ]}
 *   onEditDetail={openOverlay}
 *   editDetailLabel={t("editDetail")}
 *   onClose={close}
 * />
 */

const DEFAULT_WIDTH = 248;
const EDGE_GAP = 8;
// First-paint estimates only. The real height is measured right after mount
// and takes over from there (#826): the panel's height is set by however many
// `actions` the host passes, so no constant can be right for every caller —
// the old fixed 220 left an event's "edit detail" button off-screen below
// 19:00 in week view. These just keep the first frame near its final spot.
const EST_HEIGHT = 220;
// The inline input replaces the action list AND the edit-detail button, so
// the panel is much shorter — clamping with the full estimate would push it
// needlessly far up from the bottom edge.
const EST_HEIGHT_INLINE = 120;

/**
 * The values the in-place form edits (#2222). Which keys are present decides
 * which fields show: `date` adds a date field, `start` + `end` a time range,
 * `start` alone a single start time. `title` is always there.
 */
export interface ItemQuickEditValue {
  title: string;
  date?: string;
  start?: string;
  end?: string;
}

export interface ItemQuickEdit {
  value: ItemQuickEditValue;
  /** Already-translated copy. `hint` is shown on hover and read with focus. */
  labels: {
    hint: string;
    title: string;
    date: string;
    start: string;
    end: string;
    save: string;
    cancel: string;
  };
  formatDuration?: (minutes: number) => string;
  /**
   * The item ends on a later day than `value.date` (#3181), so its end time
   * may come before its start time. The form has no field for that day: the
   * host moves it along with the first one.
   */
  endsOnLaterDay?: boolean;
  /**
   * Called once, on save, and only when something changed. A cleared title
   * comes back as the old one — an empty name is not a rename.
   */
  onCommit: (next: ItemQuickEditValue) => void;
}

export interface ItemActionPopoverProps {
  /** Anchor point in viewport coordinates (from the click event). */
  position: { x: number; y: number };
  /** Host-rendered summary block (title + meta). Already-translated content. */
  summary: ReactNode;
  actions?: ItemAction[];
  /** Primary hand-off to the detail overlay. */
  onEditDetail?: () => void;
  /** Already-translated label for the edit-detail button. */
  editDetailLabel?: string;
  /**
   * The edit-detail button's leading icon; a Pencil when omitted. For a host
   * whose bottom button leaves for the item rather than editing it (#2998:
   * Connect's "Go to note" takes an ArrowRight). Sized to 3.5 like the Pencil.
   */
  editDetailIcon?: ReactNode;
  onClose: () => void;
  /** Already-translated a11y label for the popover. */
  label?: string;
  /**
   * Popover width in px (default 248). The blocks always stack — summary,
   * actions, edit-detail — so a caller that wants more room for its summary
   * widens the column rather than splitting it. #2935 retired the two-column
   * arrangement #1625 had added for Schedule: its only caller went back to a
   * narrow, tall panel.
   */
  width?: number;
  /**
   * Move focus into the panel when it opens (#2049) — its first action, or the
   * edit-detail button when there are none. For a panel opened from the
   * keyboard: one that opens without it leaves focus on whatever opened it,
   * which may already be gone (the month cell's "他 N 件" panel closes as it
   * hands over). Off by default, so a mouse-opened bubble behaves as before.
   * On close, focus goes back to the element that had it at open (#3063),
   * unless the close came from a press outside.
   */
  autoFocus?: boolean;
  /** #2222: makes the summary editable in place. See the file comment. */
  quickEdit?: ItemQuickEdit;
  /**
   * The summary opens dialogs of its own (#2395: the panel a tag's glyph is
   * picked from, and the host's question before a delete). Two things then have
   * to change, and both are this one fact: the panel sits under the dialog (z-40
   * against its z-50, where the default z-[60] would draw it on top of its own
   * child), and a press in that dialog is not "outside". It portals to <body>, so
   * without this the press that picks a glyph would close the panel and the
   * picker with it. Modal and BottomSheet both count: the check reads the layer
   * stack they share, and the glyph picker is a sheet on a phone (#3168).
   */
  hostsDialogs?: boolean;
}

// bg-secondary, not bg: same-color + thin border reads as no input at all
// (#552's conclusion on this exact pairing).
const FIELD = `w-full rounded-lumen-md border border-lumen-border bg-lumen-bg-secondary px-2 py-1 text-xs text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent ${CARD_BTN_TAP}`;

/** The in-place form's title: the editors' underline at this size (#3024). */
const TITLE_FIELD = `${TITLE_LINE_FIELD} py-1 text-xs ${CARD_BTN_TAP}`;

function sameValue(a: ItemQuickEditValue, b: ItemQuickEditValue): boolean {
  return (
    a.title === b.title &&
    a.date === b.date &&
    a.start === b.start &&
    a.end === b.end
  );
}

export function ItemActionPopover({
  position,
  summary,
  actions,
  onEditDetail,
  editDetailLabel,
  editDetailIcon,
  onClose,
  label,
  width = DEFAULT_WIDTH,
  autoFocus = false,
  quickEdit,
  hostsDialogs = false,
}: ItemActionPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [inlineId, setInlineId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // #2222: the in-place form's draft; null while the summary is showing.
  const [editDraft, setEditDraft] = useState<ItemQuickEditValue | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  /*
   * Read when the press or the key STARTS, not when it reaches the dismiss
   * listener. A press on a Modal's backdrop closes that Modal from <body>, and
   * the browser commits the close in the microtask before the event goes on to
   * document, so a read there finds no layer and takes this panel down with the
   * Modal it only meant to close.
   */
  const dialogOpenAtEventStart = useRef(false);
  useEffect(() => {
    if (!hostsDialogs) return;
    const note = () => {
      dialogOpenAtEventStart.current = hasOpenDialogLayer();
    };
    document.addEventListener("mousedown", note, true);
    document.addEventListener("keydown", note, true);
    return () => {
      document.removeEventListener("mousedown", note, true);
      document.removeEventListener("keydown", note, true);
    };
  }, [hostsDialogs]);
  const dismiss = useCallback(() => {
    if (hostsDialogs && dialogOpenAtEventStart.current) return;
    onClose();
  }, [hostsDialogs, onClose]);
  useFloatingDismiss(panelRef, dismiss);
  const editing = editDraft != null;

  const inlineAction =
    inlineId != null
      ? (actions?.find(
          (a) => a.id === inlineId && (a.inlineInput || a.inlineTimeRange),
        ) ?? null)
      : null;

  // Focus + select the input when entering inline mode. Keyed on the id, not
  // the action object: hosts rebuild `actions` every render (CalendarTab
  // re-renders on its 1-minute now ticker), and re-selecting the text mid-type
  // would let the next keystroke wipe the draft.
  useLayoutEffect(() => {
    if (inlineId != null) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [inlineId]);

  // Same reason as above: keyed on entering the form, not on the draft.
  useLayoutEffect(() => {
    if (editing) {
      titleRef.current?.focus();
      titleRef.current?.select();
    }
  }, [editing]);

  // #2049: once, on open. Hosts rebuild `actions` every render, so keying this
  // on them would pull focus back to the top mid-navigation. The action rows
  // are looked for first: the summary can hold buttons of its own (#2395's
  // icon picker), and landing on one of those would skip the whole list.
  //
  // #3063: the panel portals to the end of <body>, so when it unmounts the
  // focus it took falls to <body> and a keyboard user has to tab back to the
  // row they opened it from. Hand focus back to that element on close — but
  // not after a press outside, where the press decides where focus goes, and
  // not when the element has left the document in the meantime.
  useLayoutEffect(() => {
    if (!autoFocus) return;
    const panel = panelRef.current;
    const opener =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
    let pressedOutside = false;
    // Capture phase: the outside press closes the panel from a document
    // listener, and the flag has to be set before that close commits.
    const notePress = (e: MouseEvent) => {
      pressedOutside = !panel?.contains(e.target as Node);
    };
    // A press that did not close the panel (one inside a Modal the summary
    // opened, #2395) must not stop a later Escape from handing focus back.
    const noteKey = () => {
      pressedOutside = false;
    };
    document.addEventListener("mousedown", notePress, true);
    document.addEventListener("keydown", noteKey, true);
    (
      panel?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])') ??
      panel?.querySelector<HTMLElement>("button:not([disabled])")
    )?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("mousedown", notePress, true);
      document.removeEventListener("keydown", noteKey, true);
      if (!opener || pressedOutside || !opener.isConnected) return;
      // Something outside the panel already took focus (a dialog the close
      // opened): leave it there.
      const active = document.activeElement;
      if (active && active !== document.body && !panel?.contains(active)) {
        return;
      }
      opener.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open-time only
  }, []);

  // Measure the panel we just drew and re-clamp with the real number, before
  // the browser paints. Re-runs on the two things that change the height — the
  // host's `actions` and the inline-input swap — plus its own result, so a
  // measurement that shifts the panel gets checked again. Writing state only
  // on an actual change is what stops this from looping (a capped panel
  // measures its cap, which re-derives the same cap).
  useLayoutEffect(() => {
    const height = panelRef.current?.offsetHeight;
    if (height != null && height !== measuredHeight) setMeasuredHeight(height);
  }, [measuredHeight, actions, inlineAction, editing]);

  const { top, left, maxHeight } = clampToViewport(
    position,
    width,
    measuredHeight ?? (inlineAction ? EST_HEIGHT_INLINE : EST_HEIGHT),
    EDGE_GAP,
  );

  const commitInline = () => {
    if (!inlineAction?.inlineInput) return;
    const trimmed = draft.trim();
    if (trimmed) inlineAction.inlineInput.onCommit(trimmed);
    onClose();
  };

  const activate = (action: ItemAction) => {
    if (action.inlineInput || action.inlineTimeRange) {
      setDraft(action.inlineInput?.value ?? "");
      setInlineId(action.id);
      return;
    }
    action.onSelect?.();
    onClose();
  };

  const startQuickEdit = () => {
    if (quickEdit) setEditDraft({ ...quickEdit.value });
  };

  const commitQuickEdit = () => {
    if (!quickEdit || !editDraft) return;
    const next = {
      ...editDraft,
      title: editDraft.title.trim() || quickEdit.value.title,
    };
    if (!sameValue(next, quickEdit.value)) quickEdit.onCommit(next);
    onClose();
  };

  // Enter / Escape for the whole form. A field that already handled the key
  // marks it (the time combo does, to close its own list), and that press is
  // left alone so one Enter does not both pick a time and save.
  const handleQuickEditKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (isImeComposing(e) || e.defaultPrevented) return;
    if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      commitQuickEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      // Keeps the document-level Escape from closing the whole panel: this
      // press only backs out of the form.
      e.stopPropagation();
      setEditDraft(null);
    }
  };

  const quickEditForm =
    quickEdit && editDraft ? (
      <div
        data-item-quick-edit=""
        className="flex flex-col gap-1.5 px-3 py-2"
        onKeyDown={handleQuickEditKey}
      >
        <input
          ref={titleRef}
          value={editDraft.title}
          onChange={(e) =>
            setEditDraft({ ...editDraft, title: e.target.value })
          }
          aria-label={quickEdit.labels.title}
          className={TITLE_FIELD}
        />
        {editDraft.date != null && (
          <input
            type="date"
            value={editDraft.date}
            onChange={(e) => {
              // A cleared native date field reports "" — keep the old day.
              if (e.target.value)
                setEditDraft({ ...editDraft, date: e.target.value });
            }}
            aria-label={quickEdit.labels.date}
            className={FIELD}
          />
        )}
        {editDraft.start != null && editDraft.end != null ? (
          <TimeRangeField
            start={editDraft.start}
            end={editDraft.end}
            labels={{
              start: quickEdit.labels.start,
              end: quickEdit.labels.end,
            }}
            formatDuration={quickEdit.formatDuration}
            endsOnLaterDay={quickEdit.endsOnLaterDay}
            onChange={(next) =>
              setEditDraft({ ...editDraft, start: next.start, end: next.end })
            }
          />
        ) : editDraft.start != null ? (
          <input
            type="time"
            value={editDraft.start}
            onChange={(e) => {
              if (e.target.value)
                setEditDraft({ ...editDraft, start: e.target.value });
            }}
            aria-label={quickEdit.labels.start}
            className={cn(FIELD, "tabular-nums")}
          />
        ) : null}
        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setEditDraft(null)}
            className={`rounded-lumen-md px-2 py-1 text-xs text-lumen-text-secondary transition-colors hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent ${CARD_BTN_TAP}`}
          >
            {quickEdit.labels.cancel}
          </button>
          <button
            type="button"
            onClick={commitQuickEdit}
            className={`rounded-lumen-md bg-lumen-accent px-2.5 py-1 text-xs font-medium text-lumen-on-accent transition-opacity hover:opacity-90 ${CARD_BTN_TAP} ${FOCUS_RING_ON_ACCENT}`}
          >
            {quickEdit.labels.save}
          </button>
        </div>
      </div>
    ) : null;

  // #2222: an editable summary is a focusable target with a hover tint. Not a
  // <button>: the host's summary holds block content, and a double-click is
  // not a press. #2632: the how-to-edit hint is for screen readers only — no
  // visible line and no native tooltip, so the tint, the text cursor and the
  // focus ring are the only visual cues left.
  const summaryBlock =
    quickEditForm ??
    (quickEdit ? (
      <div
        data-item-quick-edit-target=""
        tabIndex={0}
        aria-describedby={hintId}
        onDoubleClick={startQuickEdit}
        onKeyDown={(e) => {
          if (isImeComposing(e)) return;
          if (e.key === "Enter") {
            e.preventDefault();
            startQuickEdit();
          }
        }}
        className="mx-1 cursor-text rounded-lumen-md px-2 py-2 text-xs text-lumen-text transition-colors hover:bg-lumen-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent"
      >
        {summary}
        <p id={hintId} className="sr-only">
          {quickEdit.labels.hint}
        </p>
      </div>
    ) : (
      <div className="px-3 py-2 text-xs text-lumen-text">{summary}</div>
    ));

  const blockRule = "border-t border-lumen-border";

  // #1664: the time pair, in the same slot the rename input uses. The field
  // commits both halves in one payload (it owns start < end), so the panel can
  // close on that single commit — and a routine occurrence raises ONE scope
  // dialog rather than one per half.
  const inlineTimeBlock = inlineAction?.inlineTimeRange ? (
    <div className={cn(blockRule, "px-2 py-2")}>
      <TimeRangeField
        start={inlineAction.inlineTimeRange.start}
        end={inlineAction.inlineTimeRange.end}
        labels={inlineAction.inlineTimeRange.labels}
        formatDuration={inlineAction.inlineTimeRange.formatDuration}
        onChange={(next) => {
          inlineAction.inlineTimeRange?.onCommit(next);
          onClose();
        }}
      />
    </div>
  ) : null;

  const inlineBlock = inlineAction?.inlineInput ? (
    <div className={cn(blockRule, "px-2 py-2")}>
      <input
        ref={inputRef}
        value={draft}
        placeholder={inlineAction.inlineInput.placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (isImeComposing(e)) return;
          if (e.key === "Enter") {
            e.preventDefault();
            // Stop the document-level Escape/close listener from also
            // reacting to this same native event.
            e.stopPropagation();
            commitInline();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
        aria-label={inlineAction.inlineInput.ariaLabel}
        className={FIELD}
      />
    </div>
  ) : null;

  const actionsBlock =
    actions && actions.length > 0 ? (
      <div className={cn(blockRule, "py-1")}>
        {actions.map((action) => (
          <ItemActionRow
            key={action.id}
            action={action}
            onActivate={activate}
          />
        ))}
      </div>
    ) : null;

  // Hidden while the inline input is up, so Enter has exactly one meaning.
  const editDetailBlock =
    onEditDetail && !inlineBlock && !inlineTimeBlock && !editing ? (
      <div data-item-panel-edit-detail="" className={cn(blockRule, "p-2")}>
        <button
          type="button"
          onClick={() => {
            onEditDetail();
            onClose();
          }}
          className={`flex w-full items-center justify-center gap-1.5 rounded-lumen-md bg-lumen-accent px-3 py-1.5 text-xs font-medium text-lumen-on-accent transition-opacity hover:opacity-90 ${CARD_BTN_TAP} ${FOCUS_RING_ON_ACCENT}`}
        >
          {editDetailIcon ? (
            <span aria-hidden className="shrink-0 [&_svg]:size-3.5">
              {editDetailIcon}
            </span>
          ) : (
            <Pencil aria-hidden className="size-3.5 shrink-0" />
          )}
          {editDetailLabel}
        </button>
      </div>
    ) : null;

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-label={label}
      className={cn(
        "fixed overflow-hidden rounded-lumen-md border border-lumen-border bg-lumen-bg py-1 shadow-lumen-lg",
        hostsDialogs ? "z-40" : "z-[60]",
      )}
      // A panel too tall for the viewport is capped and scrolls inside itself
      // rather than running off both edges. `overflowY` overrides the class's
      // `overflow-hidden` on that axis only, so the rounded corners still clip.
      style={{
        top,
        left,
        width,
        maxHeight,
        overflowY: maxHeight != null ? "auto" : undefined,
      }}
    >
      {summaryBlock}
      {inlineBlock ?? inlineTimeBlock ?? (
        <>
          {actionsBlock}
          {editDetailBlock}
        </>
      )}
    </div>,
    document.body,
  );
}
