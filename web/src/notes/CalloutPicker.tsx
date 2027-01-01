import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import type { Editor, EditorEvents } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";
import { ChevronRight, SquareDashed, Trash2 } from "lucide-react";
import {
  BottomSheet,
  CARD_BTN_TAP,
  cn,
  ColorRow,
  FOCUS_RING,
  GlyphPicker,
  ICON_TAP_NARROW,
  useEscapeLayer,
  useMediaQuery,
  WIDE_QUERY,
  type GlyphPickerLabels,
} from "@life-editor/shared";
import {
  CALLOUT_COLORS,
  calloutEmojiOf,
  type CalloutColor,
} from "./calloutNode";
import {
  deleteCallout,
  readCallout,
  setCalloutColor,
  setCalloutEmoji,
  unwrapCallout,
} from "./calloutEdits";

/*
 * The box a callout's emoji opens (#3148): its emoji, its colour, and the two
 * ways to take it away. Beside the emoji on Desktop, a sheet from the bottom on
 * a phone. It stays open after a pick, so that the colour can follow the emoji.
 *
 * The Desktop box is drawn in place, like the table grips' menu, and not in the
 * shared item popover. The template editor and the todo panel are dialogs: a
 * box outside them would be drawn under them, and their Tab trap would pull the
 * focus back out of it.
 *
 * Copy is injected (§6.4). lumen-* only.
 */

export interface CalloutPickerLabels {
  /** Name of the box, and the sheet's heading. */
  title: string;
  /** Name of the sheet's close button. */
  close: string;
  emoji: string;
  /** Opens the panel of every emoji. */
  moreEmoji: string;
  noEmoji: string;
  color: string;
  colors: Readonly<Record<CalloutColor, string>>;
  unwrap: string;
  delete: string;
  glyph: GlyphPickerLabels;
}

interface CalloutPickerProps {
  editor: Editor;
  /** Where the callout started when its emoji was pressed. */
  pos: number;
  labels: CalloutPickerLabels;
  /** Has to keep its identity: the Escape order follows who listened first. */
  onClose: () => void;
}

/** The emoji on offer without opening the panel (decided in #3148). */
const QUICK_EMOJI: readonly string[] = [
  "💡",
  "✅",
  "📌",
  "⚠️",
  "❗",
  "📝",
  "🔥",
  "⭐",
  "🎯",
  "💬",
  "📎",
  "🗓️",
  "❄️",
  "🏠",
];

/**
 * Each colour at full strength. The callout's own fill holds 12% of it, which
 * is too pale to tell six circles apart. The grey is mixed from the text colour,
 * and at full strength that would be a black or a white circle.
 */
const COLOR_PAINTS: Record<CalloutColor, string> = {
  default: "var(--color-text-tertiary)",
  blue: "var(--color-info)",
  green: "var(--color-success)",
  yellow: "var(--color-warning)",
  purple: "var(--color-lumen-callout-purple)",
  red: "var(--color-danger)",
};

/**
 * The callout that was pressed, followed through every change to the document:
 * text goes in above it, another device's version arrives, an Undo runs. Once
 * it is gone there is no position left to write to, so the number can never
 * come to mean the callout that took its place.
 */
function useFollowedCallout(editor: Editor, pos: number, onGone: () => void) {
  const at = useRef<number | null>(pos);
  const [callout, setCallout] = useState<{ node: PMNode | null }>(() => ({
    node: readCallout(editor.state.doc, pos),
  }));

  useEffect(() => {
    const follow = ({
      transaction,
      appendedTransactions,
    }: EditorEvents["transaction"]) => {
      if (at.current === null) return;
      let next: number | null = at.current;
      for (const { mapping } of [transaction, ...appendedTransactions]) {
        const moved = mapping.mapResult(next);
        next = moved.deleted ? null : moved.pos;
        if (next === null) break;
      }
      const node = next === null ? null : readCallout(editor.state.doc, next);
      at.current = node && next;
      // A new object every time: the box is placed again even when only what
      // is above the callout has changed.
      if (node) setCallout({ node });
      else onGone();
    };
    editor.on("transaction", follow);
    return () => {
      editor.off("transaction", follow);
    };
  }, [editor, onGone]);

  const change = useCallback(
    (edit: (state: EditorState, pos: number) => Transaction | null) => {
      if (at.current === null || !editor.isEditable) return;
      const tr = edit(editor.state, at.current);
      if (tr) editor.view.dispatch(tr);
    },
    [editor],
  );

  /** Looked up each time: ProseMirror may have drawn the callout afresh. */
  const findButton = useCallback((): HTMLElement | null => {
    const dom = at.current === null ? null : editor.view.nodeDOM(at.current);
    return dom instanceof HTMLElement
      ? dom.querySelector<HTMLElement>("[data-callout-picker]")
      : null;
  }, [editor]);

  return { node: callout.node, change, findButton };
}

const EDGE_GAP = 8;
const BUTTON_GAP = 4;

interface FloatingBoxProps {
  label: string;
  findButton: () => HTMLElement | null;
  /** The panel of every emoji is over the box, and owns every press. */
  covered: boolean;
  onClose: () => void;
  children: ReactNode;
}

function FloatingBox({
  label,
  findButton,
  covered,
  onClose,
  children,
}: FloatingBoxProps): ReactElement {
  const boxRef = useRef<HTMLDivElement>(null);

  const place = useCallback(() => {
    const box = boxRef.current;
    const mark = findButton()?.getBoundingClientRect();
    if (!box || !mark) return;
    const { width, height } = box.getBoundingClientRect();
    const lowest = window.innerHeight - EDGE_GAP - height;
    const below = mark.bottom + BUTTON_GAP;
    const above = mark.top - BUTTON_GAP - height;
    const top = below > lowest && above >= EDGE_GAP ? above : below;
    const rightmost = window.innerWidth - EDGE_GAP - width;
    box.style.left = `${Math.max(EDGE_GAP, Math.min(mark.left, rightmost))}px`;
    box.style.top = `${Math.max(EDGE_GAP, Math.min(top, lowest))}px`;
  }, [findButton]);

  // After every draw, which is also after every change to the document.
  useLayoutEffect(place);

  useEffect(() => {
    // Capture, because a scroll does not bubble.
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [place]);

  /*
   * A press outside closes the box, except while the panel of every emoji is
   * open: it is a dialog on <body>, so each press in it is outside, and so is
   * the one on its backdrop that closes it. `pointerdown`, because that
   * backdrop closes its dialog on the `mousedown` that comes after.
   */
  useEffect(() => {
    if (covered) return;
    const onPress = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (boxRef.current?.contains(event.target)) return;
      // The emoji's own click closes the box. Closed here, it would reopen.
      const button = findButton();
      if (button?.contains(event.target)) return;
      // The body may be in a dialog (the template editor, the todo panel), whose
      // backdrop closes it on `mousedown` and drops the draft. This press was to
      // close the box, so the `mousedown` after it is called off.
      const host = button?.closest('[role="dialog"]');
      if (host && !host.contains(event.target)) event.preventDefault();
      onClose();
    };
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, [covered, findButton, onClose]);

  useEscapeLayer({ open: true, onEscape: onClose });

  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-label={label}
      // z-40: over the note, under the panel of every emoji (z-50).
      className="fixed z-40 max-h-[calc(100dvh-1rem)] w-[16.25rem] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lumen-md border border-lumen-border bg-lumen-bg p-2.5 shadow-lumen-lg"
    >
      {children}
    </div>
  );
}

/** The fill the tag editor and the emoji panel give the glyph in use. */
const IN_USE = "bg-lumen-accent-subtle text-lumen-accent";
/*
 * The words of a row go in a <span>. Beside bare text an icon counts as the only
 * child, and tokens.css would centre the row as an icon-only button.
 */
const ROW = cn(
  "flex w-full items-center gap-1.5 whitespace-nowrap rounded-lumen-sm px-1.5 py-1 text-sm transition-colors",
  FOCUS_RING,
  CARD_BTN_TAP,
);
const QUIET =
  "text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text";
const CAPTION = "text-xs text-lumen-text-secondary";

export function CalloutPicker({
  editor,
  pos,
  labels,
  onClose,
}: CalloutPickerProps): ReactElement | null {
  const wide = useMediaQuery(WIDE_QUERY, true);
  const [allEmoji, setAllEmoji] = useState(false);
  const { node, change, findButton } = useFollowedCallout(editor, pos, onClose);

  // The box itself and not its first emoji, which would open drawn in a focus
  // ring. Before the sheet's own pass, which leaves a focus it finds inside.
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    contentRef.current?.focus({ preventScroll: true });
  }, []);

  if (!node) return null;
  const emoji = calloutEmojiOf(node);

  const pickEmoji = (next: string | null) =>
    change((state, at) => setCalloutEmoji(state, at, next));

  const content = (
    <div
      ref={contentRef}
      tabIndex={-1}
      className="flex flex-col gap-3 outline-none"
    >
      <div className="flex flex-col gap-1">
        <span aria-hidden className={CAPTION}>
          {labels.emoji}
        </span>
        <div
          role="group"
          aria-label={labels.emoji}
          className="grid w-max max-w-full grid-cols-7"
        >
          {QUICK_EMOJI.map((choice) => (
            <button
              key={choice}
              type="button"
              // An emoji is its own name, as in the panel.
              aria-label={choice}
              aria-pressed={choice === emoji}
              title={choice}
              onClick={() => pickEmoji(choice)}
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-lumen-sm text-[1.2rem] leading-none transition-colors",
                ICON_TAP_NARROW,
                FOCUS_RING,
                choice === emoji ? IN_USE : "hover:bg-lumen-hover",
              )}
            >
              {choice}
            </button>
          ))}
        </div>
        <div className="flex flex-col">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={allEmoji}
            onClick={() => setAllEmoji(true)}
            className={cn(ROW, QUIET)}
          >
            <span>{labels.moreEmoji}</span>
            <ChevronRight size={14} aria-hidden />
          </button>
          <button
            type="button"
            aria-pressed={emoji === null}
            onClick={() => pickEmoji(null)}
            className={cn(ROW, emoji === null ? IN_USE : QUIET)}
          >
            {labels.noEmoji}
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <span aria-hidden className={CAPTION}>
          {labels.color}
        </span>
        <ColorRow
          value={String(node.attrs.color)}
          label={labels.color}
          colors={CALLOUT_COLORS.map((color) => ({
            value: color,
            paint: COLOR_PAINTS[color],
            label: labels.colors[color],
          }))}
          onPick={(value) => {
            const color = CALLOUT_COLORS.find((name) => name === value);
            if (color) change((state, at) => setCalloutColor(state, at, color));
          }}
        />
      </div>

      {/* Either one takes the callout away, and with it this box. */}
      <div className="flex flex-col border-t border-lumen-border pt-2">
        <button
          type="button"
          onClick={() => change(unwrapCallout)}
          className={cn(ROW, "text-lumen-text hover:bg-lumen-hover")}
        >
          <SquareDashed size={14} aria-hidden className="shrink-0" />
          <span>{labels.unwrap}</span>
        </button>
        <button
          type="button"
          onClick={() => change(deleteCallout)}
          className={cn(ROW, "text-lumen-danger hover:bg-lumen-danger-subtle")}
        >
          <Trash2 size={14} aria-hidden className="shrink-0" />
          <span>{labels.delete}</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {wide ? (
        <FloatingBox
          label={labels.title}
          findButton={findButton}
          covered={allEmoji}
          onClose={onClose}
        >
          {content}
        </FloatingBox>
      ) : (
        <BottomSheet
          open
          onClose={onClose}
          title={labels.title}
          closeLabel={labels.close}
        >
          {content}
        </BottomSheet>
      )}
      <GlyphPicker
        open={allEmoji}
        onClose={() => setAllEmoji(false)}
        value={emoji}
        kinds="emoji"
        onPick={pickEmoji}
        labels={labels.glyph}
      />
    </>
  );
}
