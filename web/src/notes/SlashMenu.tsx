import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactElement,
} from "react";
import type { LucideIcon } from "lucide-react";
import type { Editor, Range } from "@tiptap/core";

/*
 * Slash-command menu (web Notes/Daily editor). The floating panel shown when the
 * user types "/" — headings 1–3 + bullet / ordered / checkbox lists. Pure
 * presentation + keyboard nav; the actual block transform lives on each item's
 * `command` (wired in slashCommand.ts). Labels are injected (i18n stays host-
 * side), lumen-* tokens only.
 *
 * The `command`/`items` props are what TipTap's Suggestion util feeds the
 * ReactRenderer: `command(item)` runs the selected item's block transform via
 * the suggestion pipeline (delete the "/query" range, then apply). The ref
 * exposes onKeyDown so the editor keymap can drive ↑/↓/Enter without stealing
 * focus from the document.
 */

export interface SlashMenuItem {
  /** Stable key + already-translated label. */
  id: string;
  title: string;
  Icon: LucideIcon;
  /** Applied by the Suggestion pipeline when the item is chosen. */
  command: (props: { editor: Editor; range: Range }) => void;
}

export interface SlashMenuHandle {
  /** Returns true when the key was consumed (↑/↓/Enter). */
  onKeyDown: (event: KeyboardEvent) => boolean;
}

interface SlashMenuProps {
  items: SlashMenuItem[];
  /** Suggestion's command — call with the picked item to run its transform. */
  command: (item: SlashMenuItem) => void;
  /** Copy shown when the query matches nothing. */
  emptyLabel: string;
  /** Cap for the list's own scroller, in px (see suggestionPopup — #471). */
  maxHeight?: number;
}

/**
 * How far a finger may drift and still count as a tap rather than a drag to
 * scroll the list. Around the distance browsers themselves allow for a tap.
 */
const TAP_SLOP_PX = 10;

export const SlashMenu = forwardRef<SlashMenuHandle, SlashMenuProps>(
  function SlashMenu(
    { items, command, emptyLabel, maxHeight },
    ref,
  ): ReactElement {
    const [selected, setSelected] = useState(0);
    const listRef = useRef<HTMLDivElement>(null);
    /** Set by ↑/↓ only — see the scroll effect below. */
    const movedByKey = useRef(false);
    /** Where the finger went down on a row; null once it drifts (a scroll). */
    const touchStart = useRef<{ x: number; y: number } | null>(null);

    // Reset the highlight whenever the filtered set changes (typing narrows it).
    useEffect(() => setSelected(0), [items]);

    /*
     * Keep the highlighted row inside the list's own scroller (#1902).
     *
     * The list caps itself (`max-h-72`, or the inline cap the placer hands it)
     * and scrolls, but moving `selected` only repaints the highlight — so ↓ held
     * down walked the selection past the bottom edge and left the user pressing
     * Enter on a row they could not see. The fix: find the row by its index
     * and ask for the nearest scroll position.
     *
     * Only for a KEY press. `onMouseEnter` also moves `selected`, and scrolling
     * under a stationary pointer slides the next row beneath it, which moves the
     * selection again — the list walks away from the cursor on its own. The ref
     * is set by the two arrow branches and cleared here, so a mouse move never
     * reaches the scroll.
     *
     * `scrollIntoView` is optional-called: jsdom does not implement it (#475),
     * and keyboard navigation must not throw in a test.
     */
    useEffect(() => {
      if (!movedByKey.current) return;
      movedByKey.current = false;
      listRef.current
        ?.querySelector<HTMLElement>(`[data-slash-index="${selected}"]`)
        ?.scrollIntoView?.({ block: "nearest" });
    }, [selected]);

    useImperativeHandle(ref, () => ({
      onKeyDown: (event) => {
        if (items.length === 0) return false;
        if (event.key === "ArrowUp") {
          movedByKey.current = true;
          setSelected((i) => (i + items.length - 1) % items.length);
          return true;
        }
        if (event.key === "ArrowDown") {
          movedByKey.current = true;
          setSelected((i) => (i + 1) % items.length);
          return true;
        }
        if (event.key === "Enter") {
          const item = items[selected];
          if (item) command(item);
          return true;
        }
        return false;
      },
    }));

    if (items.length === 0) {
      return (
        <div className="w-[13rem] max-md:w-max max-md:max-w-[calc(100vw-2rem)] rounded-lumen-md border border-lumen-border bg-lumen-bg px-3 py-2 text-sm text-lumen-text-tertiary shadow-lumen-md">
          {emptyLabel}
        </div>
      );
    }

    return (
      <div
        ref={listRef}
        role="listbox"
        // Inline cap beats the class when the placer supplies one (see
        // ItemLinkMenu — the two pickers stay one system).
        style={{ maxHeight }}
        className={[
          "max-h-72 w-[13rem] overflow-y-auto rounded-lumen-md border border-lumen-border bg-lumen-bg p-1 shadow-lumen-md",
          // #3172: the scrollbar is thin and coloured only under the
          // pointer. The rule is one named block in index.css, so the hidden
          // and the hover colour are read and changed together.
          "slash-menu-scroll",
          // #2669: on a phone the fixed 16rem (#2586) took three quarters of a
          // 390px screen for labels a third of that long. Below 768px the
          // panel is as wide as its longest label, and the rows below keep
          // each label on one line. The cap keeps a long translation inside
          // the screen. Desktop is a fixed 13rem (#3172); a longer label is
          // cut with an ellipsis by the row's truncating span.
          "max-md:w-max max-md:max-w-[calc(100vw-2rem)]",
        ].join(" ")}
      >
        {items.map((item, index) => {
          const isActive = index === selected;
          const { Icon } = item;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              data-slash-index={index}
              aria-selected={isActive}
              onMouseEnter={() => setSelected(index)}
              onMouseDown={(e) => {
                // Keep editor selection — commit on mousedown before blur.
                // A tap reaches here only when onTouchEnd below let its
                // touchend through uncancelled.
                e.preventDefault();
                command(item);
              }}
              /*
               * #3180: a tap commits on touchend, not on the mousedown the
               * browser makes up after it. Cancelling touchend drops that whole
               * made-up mouse sequence (mousedown, mouseup, click), so nothing
               * after the tap can move focus out of the body or land a click
               * on the text the closed menu uncovers. The block's focus() also
               * runs inside the touch handler, which iOS needs before it keeps
               * or reopens the keyboard for a programmatic focus.
               *
               * Not touchstart: React registers it as a passive listener, so it
               * cannot be cancelled, and committing there would pick the row a
               * drag to scroll the list started on (same reason ItemLinkMenu
               * uses mousedown, not pointerdown).
               */
              onTouchStart={(e) => {
                const touch = e.touches[0];
                touchStart.current = touch
                  ? { x: touch.clientX, y: touch.clientY }
                  : null;
              }}
              onTouchMove={(e) => {
                const start = touchStart.current;
                const touch = e.touches[0];
                if (
                  start &&
                  touch &&
                  (Math.abs(touch.clientX - start.x) > TAP_SLOP_PX ||
                    Math.abs(touch.clientY - start.y) > TAP_SLOP_PX)
                ) {
                  touchStart.current = null;
                }
              }}
              onTouchEnd={(e) => {
                const start = touchStart.current;
                touchStart.current = null;
                // An uncancellable touchend leaves the browser's mousedown in
                // place, and onMouseDown above commits instead; committing
                // here too would run the block twice.
                if (!start || !e.cancelable) return;
                e.preventDefault();
                command(item);
              }}
              onTouchCancel={() => {
                touchStart.current = null;
              }}
              className={[
                "flex w-full items-center gap-2.5 whitespace-nowrap rounded-lumen-sm px-2.5 py-1.5 text-left text-sm",
                // Touch sizing below 768px — the same 44px row as ItemLinkMenu.
                "max-md:min-h-11 max-md:px-3 max-md:text-sm",
                // #2586: the highlight is the hover fill. The pointer moves the
                // highlight (onMouseEnter above), so a second colour for "under
                // the pointer" would only ever show for a frame.
                isActive
                  ? "bg-lumen-hover text-lumen-text"
                  : "text-lumen-text-secondary hover:bg-lumen-hover",
              ].join(" ")}
            >
              <Icon
                aria-hidden
                className="h-[0.9rem] w-[0.9rem] shrink-0 text-lumen-text-secondary"
              />
              {/* #3146: the label must be an element. CSS `:only-child` skips
                  bare text, so a bare label left the icon as the row's only
                  child and the icon-only rule in tokens.css centred the row.
                  Same wrapper as ItemLinkMenu. */}
              <span className="min-w-0 flex-1 truncate">{item.title}</span>
            </button>
          );
        })}
      </div>
    );
  },
);
