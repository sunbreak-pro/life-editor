import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  FileInput,
  LayoutTemplate,
  Lock,
  LockOpen,
  MoreHorizontal,
  Pin,
  PinOff,
  Trash2,
} from "lucide-react";
import { cn } from "../cn";
import { Menu, MenuItem } from "../Menu";
import { FOCUS_RING, ICON_TAP_NARROW } from "../styleTokens";
import { isImeComposing } from "../../utils/imeGuard";

/*
 * Note detail panel (Materials mini-plan Step 3). The right-hand pane the
 * Notes tab pushes into the shared rightSidebar (Desktop only) for the
 * selected note. Pure presentation, DataService-free (§3.1): every mutation
 * is a host-injected callback (onTitleCommit / onTogglePin / onDelete), the
 * rich-text editor + tag UI arrive as ReactNode slots (TipTap / WikiTags are
 * web dependencies and must not be pulled into shared), and all
 * copy is already-translated props (§6.4 — no useTranslation here). lumen-*
 * tokens only; a surface that paints one is opaque (§5).
 *
 * The lock / password gate is the host's concern — it wraps the injected
 * `contentEditor` with its own blur-and-unlock overlay before passing it in,
 * so this panel simply renders whatever content node it receives.
 */

/*
 * #1560 — the 44px touch floor for THIS menu's rows below `md`, where the
 * audit read them at 36.
 *
 * It rides on the four call sites rather than on `MenuItem`'s own recipe
 * because that part is also the Daily view's row menu, the "[[" item picker,
 * the "/" block menu and the Pomodoro todo picker — four surfaces in three
 * other lanes, and #1512 is being closed one section at a time.
 *
 * `min-h-*` rather than a taller `py-*`: the padding is what the Desktop rows
 * are measured by, and `cn` is a plain string join, so a second `py-*` would
 * be settled by Tailwind's emit order instead of by call order (#830). A
 * min-height collides with nothing.
 */
const MENU_ITEM_TAP_FLOOR = "max-md:min-h-11";

/*
 * #2467 — the floor of the box that holds the pin and the kebab: one title
 * line, written from the title field's own classes in NoteTitleInput. "main"
 * is `text-[1.25rem] leading-tight py-0.5` (1.25rem x 1.25 + 0.25rem);
 * "sidebar" is `text-[1.0625rem] leading-snug py-0.5` (1.0625rem x 1.375 +
 * 0.25rem) — #2584 took the sizes from the prototype and the sidebar field's
 * border off. The header row aligns to the top from md up, so the actions
 * centre on the title's first line even when the tags wrap under it. Keep
 * these in step with the title classes. It is a floor, not a height: below the
 * breakpoint the kebab's hit box (#1840) is taller and wins.
 */
const ACTIONS_LINE_BOX = {
  main: "min-h-[calc(1.5625rem+0.25rem)]",
  sidebar: "min-h-[calc(1.4609375rem+0.25rem)]",
} as const;

/*
 * #2058 — the CSS custom property the panel publishes on its root while the
 * header is sticky: the header's current height in px.
 *
 * Anything else in the body that sticks to the same scroller has to stop
 * BELOW the header instead of sliding under it. The table toolbar
 * (web/src/notes/TableControls.tsx) is that case: it was `top-0`, and with a
 * sticky header above it a stuck table toolbar would sit behind the title.
 * It reads `var(--note-sticky-header-h, 0px)`, so a host without the sticky
 * header (or any other RichTextEditor host) keeps the old 0.
 */
export const NOTE_STICKY_HEADER_HEIGHT_VAR = "--note-sticky-header-h";

/*
 * Title field. Mirrors NoteTitleInput / TodoTitleInput debounce-and-flush
 * exactly: a local draft, a 300ms debounced persist, an immediate flush on
 * blur, and a final flush on unmount. The parent remounts this via
 * `key={noteId}` so a note switch re-seeds the draft cleanly. The key
 * intentionally excludes the title text: keying on it would remount
 * mid-typing (the debounced persist mutates the note's title) and steal
 * focus — single-user app, no external-rename re-seed needed.
 */
function NoteTitleInput({
  noteId,
  initialTitle,
  label,
  onCommit,
  isMain,
  autoFocus = false,
  onAutoFocused,
  readOnly = false,
  describedBy,
  onEnter,
  placeholder,
  clampWhenIdle = false,
}: {
  noteId: string;
  initialTitle: string;
  label: string;
  /** Grey text over an empty title (#2581). */
  placeholder?: string;
  onCommit: (id: string, title: string) => void;
  /** "main" surface → big borderless heading matching the Daily date title. */
  isMain: boolean;
  /** Take the focus and select the whole name on mount (#1842). */
  autoFocus?: boolean;
  /** Fired once the focus has been taken, so the host can stop asking. */
  onAutoFocused?: () => void;
  /** No renaming right now (#2337); `describedBy` is the line that says why. */
  readOnly?: boolean;
  describedBy?: string;
  /** Enter in the title (#2584): the panel moves the focus into the body. */
  onEnter?: () => void;
  /** Compact field only: show at most two lines, cut with "…", until focused (#2986). */
  clampWhenIdle?: boolean;
}) {
  const [draft, setDraft] = useState(initialTitle);
  /*
   * #2986 — a fresh note (#1842) starts in the field so the first keystroke
   * names it; a read-only one takes no focus there, so it starts clamped.
   */
  const [editing, setEditing] = useState(autoFocus && !readOnly);
  const idle = clampWhenIdle && !isMain && !editing;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const pendingRef = useRef<string | null>(null);
  const onCommitRef = useRef(onCommit);
  useEffect(() => {
    onCommitRef.current = onCommit;
  });

  const readOnlyRef = useRef(readOnly);
  useEffect(() => {
    readOnlyRef.current = readOnly;
  });

  const commitPending = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (pendingRef.current !== null) {
      onCommitRef.current(noteId, pendingRef.current);
      pendingRef.current = null;
    }
  };

  /*
   * #2337 — a title typed just before the connection dropped. A commit now would
   * be refused and leave the draft showing a name nothing holds, so it waits for
   * the field to be editable again. The effect below runs after the ref above.
   */
  const flush = () => {
    if (readOnlyRef.current) {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      return;
    }
    commitPending();
  };

  useEffect(() => {
    if (!readOnly) flush();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly]);

  useEffect(() => {
    // commitPending only touches refs (stable for this component lifetime), so
    // an empty dep array is correct — same as RichTextEditor. Going away is the
    // last chance: a refusal here reaches the host, which says so.
    return () => commitPending();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * #1760 — re-seed the draft when the title changes from OUTSIDE this field.
   * The draft used to be seeded once per mount, so an undo of a rename rolled
   * the name back in the DB and in the sidebar while this input still showed
   * the name that had just been undone.
   *
   * Guarded on `pendingRef` rather than on a remount: a `key` that included
   * the title would steal focus mid-typing (see the note above this
   * component). While a local edit is waiting for its 300ms debounce the ref
   * holds it and the prop is still the pre-edit title, so re-seeding there
   * would delete what the user is typing. The ref is back to null the moment
   * the edit flushes — which is the state an undo arrives in, since the
   * rename has to have committed for there to be anything to undo.
   */
  useEffect(() => {
    if (pendingRef.current === null) setDraft(initialTitle);
  }, [initialTitle]);

  /*
   * #1842 — a note that has just been created opens with its name selected,
   * so the first keystroke replaces the placeholder title instead of appending to it.
   *
   * Mount only, and the empty dependency list is load-bearing twice over.
   * Re-running it on a later render would select the text under someone who
   * is typing, and the next keystroke would delete what they had written
   * (ItemActionPopover carries the same warning). And it must be a passive
   * effect, not a layout one: on narrow widths the create also closes the
   * drawer, whose own cleanup hands the focus back to the button that opened
   * it — a layout effect would run first and lose.
   *
   * #2337: a read-only field takes no focus, and still reports back. The host
   * would otherwise keep asking, and the title would grab the focus when the note
   * is reopened later, online, by someone who came to read it.
   */
  useEffect(() => {
    if (!autoFocus) return;
    if (!readOnly) {
      const field = inputRef.current ?? areaRef.current;
      field?.focus();
      field?.select();
    }
    onAutoFocused?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * #2291 — the compact field ("sidebar", which is what narrow renders) is a
   * textarea that grows to two lines. As a one-line input at 254px a long
   * title was cut off with no way to read the rest. A title is still one
   * line of text: Enter does not add a break (an Enter that commits an IME
   * conversion is left alone), and a pasted break becomes a space. Past two
   * lines the field scrolls inside its own box. Since #2584 that Enter moves
   * the focus into the body, as it does in the prototype.
   *
   * The height follows the text: reset to `auto` so the field can shrink,
   * then set from scrollHeight plus the border, which scrollHeight leaves
   * out (border-box sizing). The max-height in the class caps it.
   */
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    // Hidden behind the clamped text (#2986): an inline height would beat the
    // 1px box and hang a tall, invisible field under the header.
    if (idle) {
      el.style.height = "";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [draft, idle]);

  /*
   * #2986 — a press on the clamped title opens the whole of it with the caret at
   * the end, as the prototype does. The field is already mounted, so the focus
   * lands inside the tap itself, which is what lets iOS raise the keyboard.
   */
  const startEditing = () => {
    const el = areaRef.current;
    if (!el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
  };

  const onChange = (value: string) => {
    setDraft(value);
    pendingRef.current = value;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(flush, 300);
  };

  if (!isMain) {
    /*
     * #2986 — on a phone the scrolling field above cut a long title mid-line
     * with no sign that more followed. Until it is focused, the title is drawn
     * as text clamped to two lines with "…", in the field's own type and
     * padding so the header keeps its height.
     *
     * The textarea stays mounted behind it (visually hidden, still focusable)
     * rather than being swapped in on the press: the keyboard and a screen
     * reader reach the one real field, with its name, value, read-only state
     * and reason, and nothing has to be mounted before the focus can move. So
     * the clamped copy is for the eye and the finger only.
     */
    return (
      <>
        {idle && (
          <div
            data-testid="note-title-clamp"
            aria-hidden
            onClick={startEditing}
            className={cn(
              // The same flex item the field is: #2227's floor beside the tags.
              "block min-w-40 flex-1 cursor-text px-0 py-0.5 text-left",
              "text-[1.0625rem] font-bold leading-snug",
              draft ? "text-lumen-text" : "text-lumen-text-tertiary",
            )}
          >
            <span className="line-clamp-2 wrap-anywhere">
              {draft || placeholder || " "}
            </span>
          </div>
        )}
        <textarea
          ref={areaRef}
          rows={1}
          value={draft}
          onChange={(e) => onChange(e.target.value.replace(/[\r\n]+/g, " "))}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || isImeComposing(e)) return;
            e.preventDefault();
            flush();
            onEnter?.();
          }}
          onFocus={() => setEditing(true)}
          onBlur={() => {
            flush();
            setEditing(false);
          }}
          aria-label={label}
          placeholder={placeholder}
          readOnly={readOnly}
          aria-describedby={describedBy}
          className={
            idle
              ? "sr-only"
              : cn(
                  // #2227: the tags share this row, so the title keeps a floor
                  // of its own and the tags wrap under it once both no longer
                  // fit.
                  "min-w-40 flex-1 text-lumen-text",
                  "block resize-none overflow-y-auto leading-snug",
                  "max-h-[calc(2lh+0.25rem)]",
                  // #2584: a heading like the Desktop one, at the prototype's
                  // 1.0625rem — no border, no field background. The
                  // `--field-font-size` opts out of the mobile field floor for
                  // the reason given on the input below.
                  "border-none bg-transparent px-0 py-0.5 text-[1.0625rem] [--field-font-size:1.0625rem] font-bold placeholder:text-lumen-text-tertiary",
                  FOCUS_RING,
                )
          }
        />
      </>
    );
  }

  return (
    <input
      ref={inputRef}
      value={draft}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || isImeComposing(e)) return;
        e.preventDefault();
        flush();
        onEnter?.();
      }}
      onBlur={flush}
      aria-label={label}
      placeholder={placeholder}
      readOnly={readOnly}
      aria-describedby={describedBy}
      className={cn(
        // #2227: the tags share this row, so the title keeps a floor of its
        // own and the tags wrap under it once both no longer fit.
        "min-w-40 flex-1 text-lumen-text",
        // "main" → borderless bold heading. 1.25rem since #2584 (the
        // prototype's size, and the size the Daily date title moves to in
        // #2591); it was 28px. The compact "sidebar" field is the textarea
        // above.
        //
        // `[--field-font-size:1.25rem]` opts this one field out of the mobile
        // font floor (#1134 / styles/tokens.css). That floor exists to lift
        // fields ABOVE iOS's 16px auto-zoom trigger, and it resolves to the
        // parent's size when a field has no override — which would quietly
        // flatten this heading to body size on a phone. 1.25rem is already over
        // the trigger, so the override only has to repeat the size beside it.
        "border-none bg-transparent px-0 py-0.5 text-[1.25rem] [--field-font-size:1.25rem] font-bold leading-tight tracking-tight placeholder:text-lumen-text-tertiary",
        FOCUS_RING,
      )}
    />
  );
}

export interface NoteDetailPanelProps {
  /** Selected note id — also keys the internal title field for remount. */
  noteId: string;
  /** Current title (seed for the debounced draft). */
  title: string;
  /** Pin state — drives the pin toggle's aria-pressed + accent fill. */
  isPinned: boolean;
  /** Persist a title edit (host injects the DataService write — §3.1). */
  onTitleCommit: (id: string, title: string) => void;
  /** Toggle the note's pin (host injects the mutation). */
  onTogglePin: (id: string) => void;
  /** Soft-delete the note (host injects the mutation). */
  onDelete: (id: string) => void;
  /**
   * Set while offline or while this note waits to be sent, already translated
   * (#2337): the title is read-only, pin and delete are off, and this line under
   * the title says why.
   */
  offlineReason?: string;
  /** Already-translated aria-label for the title input (§6.4). */
  titleLabel: string;
  /**
   * Already-translated grey text the title field shows while the title is
   * empty (#2581): a new note is stored untitled, so there is no word to
   * delete before naming it.
   */
  titlePlaceholder?: string;
  /** Open with the title focused and selected (#1842 — a fresh note). */
  autoFocusTitle?: boolean;
  /** Fired once that focus has been taken. */
  onTitleAutoFocused?: () => void;
  /** Already-translated aria-label for the pin toggle when pinned. */
  pinLabel: string;
  /** Already-translated aria-label for the pin toggle when unpinned. */
  unpinLabel: string;
  /** Already-translated aria-label for the delete button. */
  deleteLabel: string;
  /** Already-translated aria-label for the kebab (more-actions) trigger. */
  moreActionsLabel: string;
  /**
   * Register THIS note as a template (#1179). Paired with
   * `registerTemplateLabel` — the item is drawn only when both are given, like
   * every other optional row here, so a host cannot ship a menu entry with no
   * name for it.
   *
   * It replaced the entry that opened an empty template workshop (#1047). The
   * template someone wants is nearly always the note already in front of them,
   * and re-typing it into a second surface was the whole cost of the old
   * route; the confirmation panel is where the name gets adjusted afterwards.
   *
   * It lives in the kebab rather than beside the "+" that makes notes because
   * registering is something done TO the open note, not another kind of note
   * to create.
   */
  onRegisterTemplate?: () => void;
  /** Already-translated label for the register-as-template menu entry. */
  registerTemplateLabel?: string;
  /**
   * Pour a saved template into THIS note (#1181) — the other direction from
   * the entry above, and the one that was missing. Paired with
   * `applyTemplateLabel` on the same all-or-nothing rule as every optional row
   * here.
   *
   * It opens a picker + confirm rather than acting on the press: applying
   * replaces the note's body.
   */
  onApplyTemplate?: () => void;
  /** Already-translated label for the apply-a-template menu entry. */
  applyTemplateLabel?: string;
  /**
   * Put a password on THIS note (#1843). Paired with `setPasswordLabel` on the
   * same all-or-nothing rule as the rows above. The host passes it only while
   * the note has no password, and `onRemovePassword` only while it has one, so
   * the menu never offers both.
   *
   * It opens the host's password dialog rather than acting on the press: the
   * dialog is where the "the body leaves the screen, and a forgotten password
   * cannot be recovered" warning is read before anything is written.
   */
  onSetPassword?: () => void;
  /** Already-translated label for the set-password menu entry. */
  setPasswordLabel?: string;
  /** Take the password off THIS note (#1843). Asks for the current one. */
  onRemovePassword?: () => void;
  /** Already-translated label for the remove-password menu entry. */
  removePasswordLabel?: string;
  /** Host-injected tag UI (e.g. the WikiTags TagPicker). Omitted → no tag row. */
  tagsSlot?: ReactNode;
  /**
   * Host-injected item-link UI, shown in the SAME row as `tagsSlot` and to its
   * right (#884). Tags and links are both "what this note is attached to", so
   * they read as one row rather than one header field and one sidebar panel.
   */
  linksSlot?: ReactNode;
  /** Host-injected rich-text editor (host wires key={noteId} for remount). */
  contentEditor?: ReactNode;
  /**
   * Surface treatment. Neither variant draws a card: both are written straight
   * onto the page (#2661 for "main", #2583 for "sidebar"). "main" is the
   * Desktop editor, with the page-level title and a taller content floor.
   * "sidebar" (default) is the compact sizing the phone column has room for.
   */
  variant?: "sidebar" | "main";
  /**
   * "sidebar" only: while the title is not being edited, draw it as at most two
   * lines cut with "…"; a press opens the whole of it (#2986). Opt-in, because
   * the panel does not know the screen width — the Notes host asks for it on
   * narrow. Ignored by "main".
   */
  clampTitleWhenIdle?: boolean;
  /**
   * Keep the header — title row, tag / link row and the rule under them —
   * pinned to the top of whatever scrolls this panel while the body scrolls
   * under it (#2058). Opt-in and independent of `variant`: the Notes host
   * asks for it at both widths (narrow renders the "sidebar" variant), while
   * any host that leaves it off gets the header exactly as before.
   */
  stickyHeader?: boolean;
  className?: string;
}

/*
 * #2058 — the sticky header's own box, per variant.
 *
 * The negative side margins + matching padding stretch the header's opaque
 * background past the text on both sides, so a stuck header covers the body
 * edge to edge instead of leaving a strip of scrolled text visible beside it.
 * Neither variant has a card (#2661, #2583), so each stretches across the
 * page gutter it sits in: "main" across PageContainer's Desktop gutter,
 * "sidebar" across the phone column's, which NotesView pads with the narrow
 * gutter token. Gutter tokens rather than rem steps, because a rem step could
 * outgrow the fixed-px gutter under a large root font size and give the page a
 * sideways scroll.
 *
 * The top padding gives a stuck title a few px of breathing room from the
 * scroller's edge, and it stays at rest too: with no card padding above, a
 * negative margin would pull the header up against the "+ Note" row.
 *
 * The background is the page's opaque token (§5 — no transparency), so at
 * rest the header is indistinguishable from the ground under it, and z-20
 * sits above the body's own sticky table toolbar (z-10).
 */
const STICKY_HEADER_BOX = {
  main: "sticky top-0 z-20 -mx-lumen-gutter-wide bg-lumen-bg px-lumen-gutter-wide pt-2",
  sidebar:
    "sticky top-0 z-20 -mx-lumen-gutter bg-lumen-bg px-lumen-gutter pt-1",
} as const;

/** The nearest ancestor that scrolls vertically; null → the viewport. */
function scrollParentOf(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") return node;
  }
  return null;
}

export function NoteDetailPanel({
  noteId,
  title,
  isPinned,
  onTitleCommit,
  onTogglePin,
  onDelete,
  offlineReason,
  titleLabel,
  titlePlaceholder,
  autoFocusTitle = false,
  onTitleAutoFocused,
  pinLabel,
  unpinLabel,
  deleteLabel,
  moreActionsLabel,
  onRegisterTemplate,
  registerTemplateLabel,
  onApplyTemplate,
  applyTemplateLabel,
  onSetPassword,
  setPasswordLabel,
  onRemovePassword,
  removePasswordLabel,
  tagsSlot,
  linksSlot,
  contentEditor,
  variant = "sidebar",
  clampTitleWhenIdle = false,
  stickyHeader = false,
  className,
}: NoteDetailPanelProps) {
  const isMain = variant === "main";
  const hasTagRow = tagsSlot != null || linksSlot != null;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const offlineReasonId = useId();
  const offline = offlineReason !== undefined;

  /*
   * #2584 — Enter in the title goes on into the body. The editor arrives as a
   * slot, so the panel looks for its editable root inside the wrapper rather
   * than asking the host for a handle; a locked note's overlay has none, and
   * then the Enter only commits the title.
   */
  const contentRef = useRef<HTMLDivElement>(null);
  const focusBody = () => {
    const body = contentRef.current?.querySelector<HTMLElement>(
      '[contenteditable="true"]',
    );
    body?.focus();
  };

  /*
   * #2058 — publish the sticky header's height for the body's own sticky
   * parts (see NOTE_STICKY_HEADER_HEIGHT_VAR). Measured, not computed: the
   * header's height depends on how many lines the tag / link row wraps to.
   * Absent ResizeObserver (jsdom) the variable simply stays unset and the
   * readers fall back to 0.
   */
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState<number | null>(null);
  useEffect(() => {
    if (!stickyHeader) return;
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => setHeaderHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [stickyHeader]);

  /*
   * #2291 — whether the header is stuck right now, so it can show where it
   * ends: at rest it is the panel's own colour with a 1.13:1 rule under it, and
   * once the body slides beneath it the two read as one surface. A 1px
   * sentinel at the panel's top is watched against whatever scrolls the panel;
   * once it has gone past that box's top edge, the header is pinned. Absent
   * IntersectionObserver (jsdom) the header simply never reports stuck.
   */
  const sentinelRef = useRef<HTMLSpanElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (!stickyHeader) return;
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const root = scrollParentOf(el);
    const observer = new IntersectionObserver(
      ([entry]) => {
        const top = entry.rootBounds?.top ?? 0;
        setStuck(!entry.isIntersecting && entry.boundingClientRect.top < top);
      },
      { root },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [stickyHeader]);

  const rootStyle =
    stickyHeader && headerHeight != null
      ? ({
          [NOTE_STICKY_HEADER_HEIGHT_VAR]: `${headerHeight}px`,
        } as CSSProperties)
      : undefined;

  return (
    <div
      className={cn(
        "flex flex-col",
        // The stuck-header sentinel below is positioned against the panel.
        stickyHeader && "relative",
        // No card at either width (#2661, #2583): the text lines up with the
        // page gutter.
        isMain ? "gap-4" : "gap-3",
        className,
      )}
      style={rootStyle}
    >
      {stickyHeader && (
        <span
          ref={sentinelRef}
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px"
        />
      )}
      {/* Header — the title and tag row and the rule under it, as one block so
          it can stick (#2058). Its gap repeats the panel's, so with
          `stickyHeader` off the rows sit exactly where they did before the
          block existed. */}
      <div
        ref={headerRef}
        data-testid="note-detail-header"
        data-stuck={stuck ? "" : undefined}
        className={cn(
          "flex flex-col",
          isMain ? "gap-4" : "gap-3",
          stickyHeader && STICKY_HEADER_BOX[variant],
          // #2291: stuck, the header casts a shadow onto the body under it.
          stuck && "shadow-lumen-sm",
        )}
      >
        {/* Title row — title input, then the tags and item links (#884) on the
          same line (#2227: one row, so the stuck header takes less of the
          screen), then a single kebab (26px) that opens the actions menu (pin /
          delete) right-anchored just beneath it. Collapsing the per-action
          icons behind one affordance declutters the header (#284). The title
          and the tags wrap inside their own box, so many tags drop under the
          title while the kebab stays at the row's end.

          #2467: below the breakpoint the tag row always takes a line of its
          own, and centring the pin and kebab on that two-line box left them
          floating between the title and the tags. There the title row's box
          dissolves (`contents`), so the title, pin and kebab become items of
          THIS row's first line and the tag row (`order-last`, full width)
          wraps to the second. `items-center` then centres each line on its
          own, which puts the pin and kebab beside the title.

          At md and above the tags share the title's line while they fit
          (#2227), so the title row keeps its box there — but a narrow Desktop
          pane wraps the tags under the title just the same, and centring the
          actions on that two-line box floated them as on a phone. So this row
          aligns to the top from md up, and the actions sit in a box at least
          one title line tall (see ACTIONS_LINE_BOX), centred inside it. With
          one line the box and the title row are the same height, so the
          unwrapped header draws as before; with two the actions stay on the
          first line, beside the title. */}
        <div
          data-testid="note-detail-header-row"
          className="flex items-center gap-1.5 max-md:flex-wrap md:items-start"
        >
          <div
            data-testid="note-detail-title-row"
            className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 max-md:contents"
          >
            <NoteTitleInput
              key={noteId}
              noteId={noteId}
              initialTitle={title}
              label={titleLabel}
              placeholder={titlePlaceholder}
              onCommit={onTitleCommit}
              isMain={isMain}
              autoFocus={autoFocusTitle}
              onAutoFocused={onTitleAutoFocused}
              readOnly={offline}
              describedBy={offline ? offlineReasonId : undefined}
              onEnter={focusBody}
              clampWhenIdle={clampTitleWhenIdle}
            />
            {hasTagRow && (
              // #2291: below the breakpoint the tag / link row sits under the
              // title, and the tag picker scrolls its chips sideways instead of
              // wrapping them (TagPicker `singleRow`), which keeps the stuck
              // header from growing a line per tag.
              // #2474: the row itself still wraps, so the tags and the links
              // each take a line of their own when one line cannot hold both.
              // Kept on one line, the two strips squeezed each other until the
              // tag's X slid under the "+" and only one link chip showed.
              // `relative` (#2391): the link picker hangs from this row below
              // the breakpoint, so it spans the phone instead of its "+".
              // `order-last` (#2467): after the pin and kebab, so it is the
              // line under the title rather than the one beside it.
              <div
                data-testid="note-detail-tag-row"
                className="flex flex-wrap items-center gap-1.5 max-md:relative max-md:order-last max-md:w-full max-md:min-w-0"
              >
                {tagsSlot}
                {linksSlot}
              </div>
            )}
          </div>
          {/* Pin toggle (#2595, replacing the #885 marker) — immediately left of
            the kebab, shown for every note so the state reads at a glance AND
            one press flips it. The kebab keeps its own pin row: the menu is
            where the other note actions are looked for. Same place at both
            widths, because both host this panel. */}
          <div
            data-testid="note-detail-actions"
            className={cn(
              // Two icon-only touch boxes side by side: each is already a
              // finger wide below md, so the gap closes (ICON_TAP_NARROW).
              "flex shrink-0 items-center gap-1.5 max-md:gap-0",
              ACTIONS_LINE_BOX[variant],
            )}
          >
            <button
              type="button"
              onClick={() => onTogglePin(noteId)}
              disabled={offline}
              aria-pressed={isPinned}
              aria-label={isPinned ? pinLabel : unpinLabel}
              className={cn(
                "grid h-[26px] w-[26px] shrink-0 place-items-center rounded-lumen-md border",
                // Transparent border when unpinned keeps the box size fixed;
                // cn() cannot merge, so the colours are switched (#2920).
                isPinned
                  ? "border-lumen-accent bg-lumen-accent-subtle text-lumen-accent"
                  : "border-transparent text-lumen-text-tertiary hover:bg-lumen-hover hover:text-lumen-text",
                "disabled:cursor-not-allowed disabled:opacity-50",
                ICON_TAP_NARROW,
                FOCUS_RING,
              )}
            >
              <Pin
                size={14}
                aria-hidden
                className={cn("shrink-0", isPinned && "fill-current")}
              />
            </button>
            <div className="relative shrink-0">
              <button
                ref={menuTriggerRef}
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={moreActionsLabel}
                className={cn(
                  "grid h-[26px] w-[26px] shrink-0 place-items-center rounded-lumen-md text-lumen-text-secondary",
                  "hover:bg-lumen-hover hover:text-lumen-text",
                  // #1840: 26px draws at 32 with the icon-only floor, which is a
                  // mouse target. The drawn box stays as it is and the HIT box
                  // grows, so the header does not change shape on Desktop.
                  ICON_TAP_NARROW,
                  FOCUS_RING,
                )}
              >
                <MoreHorizontal size={16} aria-hidden />
              </button>
              <Menu
                open={menuOpen}
                onClose={() => setMenuOpen(false)}
                anchorRef={menuTriggerRef}
                align="end"
                label={moreActionsLabel}
              >
                <MenuItem
                  className={MENU_ITEM_TAP_FLOOR}
                  icon={
                    isPinned ? (
                      <PinOff size={14} aria-hidden />
                    ) : (
                      <Pin size={14} aria-hidden />
                    )
                  }
                  disabled={offline}
                  onSelect={() => {
                    onTogglePin(noteId);
                    setMenuOpen(false);
                  }}
                >
                  {isPinned ? pinLabel : unpinLabel}
                </MenuItem>
                {/* #1179 — above the delete, below the pin: it files a COPY of
                this note somewhere else rather than changing or destroying it,
                so it does not belong next to the destructive row. */}
                {onRegisterTemplate && registerTemplateLabel && (
                  <MenuItem
                    className={MENU_ITEM_TAP_FLOOR}
                    icon={<LayoutTemplate size={14} aria-hidden />}
                    onSelect={() => {
                      onRegisterTemplate();
                      setMenuOpen(false);
                    }}
                  >
                    {registerTemplateLabel}
                  </MenuItem>
                )}
                {/* #1181 — directly under the entry that files a template, because
                the two are the same subject read in opposite directions. It
                stays above the delete: applying is destructive to the BODY,
                not to the note, and grouping it with the row that removes the
                note would overstate it. */}
                {onApplyTemplate && applyTemplateLabel && (
                  <MenuItem
                    className={MENU_ITEM_TAP_FLOOR}
                    icon={<FileInput size={14} aria-hidden />}
                    onSelect={() => {
                      onApplyTemplate();
                      setMenuOpen(false);
                    }}
                  >
                    {applyTemplateLabel}
                  </MenuItem>
                )}
                {/* #1843 — the lock sits just above the delete: it changes who can
                read the body, which is heavier than the template rows and
                lighter than removing the note. Only one of the pair is ever
                passed, so the row reads as the one thing that can be done. */}
                {onSetPassword && setPasswordLabel && (
                  <MenuItem
                    className={MENU_ITEM_TAP_FLOOR}
                    icon={<Lock size={14} aria-hidden />}
                    onSelect={() => {
                      onSetPassword();
                      setMenuOpen(false);
                    }}
                  >
                    {setPasswordLabel}
                  </MenuItem>
                )}
                {onRemovePassword && removePasswordLabel && (
                  <MenuItem
                    className={MENU_ITEM_TAP_FLOOR}
                    icon={<LockOpen size={14} aria-hidden />}
                    onSelect={() => {
                      onRemovePassword();
                      setMenuOpen(false);
                    }}
                  >
                    {removePasswordLabel}
                  </MenuItem>
                )}
                {/* #2584 — the line that sets the one row that removes the note
                    apart from the rows that change it. */}
                <div
                  role="separator"
                  data-testid="note-menu-separator"
                  className="my-1 h-px bg-lumen-border"
                />
                <MenuItem
                  className={MENU_ITEM_TAP_FLOOR}
                  icon={<Trash2 size={14} aria-hidden />}
                  variant="danger"
                  disabled={offline}
                  onSelect={() => {
                    onDelete(noteId);
                    setMenuOpen(false);
                  }}
                >
                  {deleteLabel}
                </MenuItem>
              </Menu>
            </div>
          </div>
        </div>

        {offline && (
          <p
            id={offlineReasonId}
            className="m-0 text-xs text-lumen-text-secondary"
          >
            {offlineReason}
          </p>
        )}

        {/* One full-width rule between the header and the body (#2033), the
          same at both widths — it replaced the "内容" caption the mobile sheet
          used to show while Desktop had no break at all. Drawn only when the
          row carries tags or links: without them, the rule would hang under
          the bare title. Inside the header block, so a stuck header ends on this
          line and the body visibly slides under it (#2058). */}
        {contentEditor != null && hasTagRow && (
          <hr
            data-testid="note-detail-divider"
            className={cn(
              "m-0 border-0 border-t",
              // #2291: the stronger line while the body slides under it.
              stuck ? "border-lumen-border-strong" : "border-lumen-border",
            )}
          />
        )}
      </div>

      {/* Content — injected editor + a min-height floor via the wrapper. */}
      {contentEditor != null && (
        <div
          ref={contentRef}
          className={cn(
            "flex flex-col",
            isMain
              ? "[&_.note-editor]:min-h-[420px]"
              : "[&_.note-editor]:min-h-[220px]",
          )}
        >
          {contentEditor}
        </div>
      )}
    </div>
  );
}
