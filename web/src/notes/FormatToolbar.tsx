import {
  Fragment,
  useCallback,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import type { Editor } from "@tiptap/core";
import { BubbleMenu, type BubbleMenuProps } from "@tiptap/react/menus";
import { NodeSelection } from "@tiptap/pm/state";
import {
  Bold,
  Heading1,
  Heading2,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  Minus,
  Strikethrough,
} from "lucide-react";
import { cn, FOCUS_RING, ICON_TAP_NARROW } from "@life-editor/shared";
import { canWrapInCallout, wrapInCallout } from "./calloutEdits";
import { CALLOUT_NODE_TYPE } from "./calloutNode";
import { FORMAT_BUBBLE_OPTIONS } from "./formatBubbleOptions";
import { hasItemLinkPicker } from "./itemLinkSuggestion";

/*
 * The note body's formatting buttons (#2060): H1, H2, bold, italic,
 * strikethrough and a divider — the "など" in the Issue was settled as "these
 * six first"; quotes and tables stay with the "/" menu. #2288 added a
 * seventh that is not a format: link the selected text to an item (a note, a
 * Daily, a Todo). It opens the "[[" extension's picker, so it is drawn only
 * over a body that has one, and it is off unless the selection is text inside
 * one paragraph.
 *
 * #3170 added the three lists after strikethrough, in their own group: bullet,
 * numbered and Todo. Each turns every line the selection touches into that
 * list, and the same button on that list turns the lines back into
 * paragraphs. A list button is drawn only when the editor has the list.
 *
 * #3148 added "wrap in a callout", which puts the selected lines in one box.
 * It is not a toggle: pressed inside a callout, it nests another.
 *
 * #2227: they no longer sit in the note header. `FormatBubbleMenu` below
 * floats them over the text the user has selected, and hides them again when
 * the selection collapses. The buttons stay their own component so the press
 * rules are pinned once. Both take the editor as a prop: it is built inside
 * RichTextEditor once per note and handed up through `onEditorChange`.
 *
 * Pressing a button must not take the focus or the selection away from the
 * body. Same guard as TableControls and the header Undo / Redo: the work runs
 * on mousedown with the default stopped, so the press never blurs the
 * document. A keyboard press (Enter / Space on a focused button) sends a click
 * with `detail` 0 and no mousedown, and runs from there; `focus()` puts the
 * caret back where the editor's state still has it.
 *
 * IME: a press while a conversion is open is ignored. Changing the document
 * under an uncommitted composition is what breaks Japanese input, and a press
 * that does nothing is recoverable where a mangled conversion is not.
 *
 * Toggles, not setters: H1 on an H1 line turns it back into a paragraph, bold
 * on bold text takes the bold off, and with no selection the mark is stored
 * for the next characters typed (TipTap's own toggle behaviour). Each toggle
 * reports `aria-pressed` from the editor's state; the divider and the callout
 * only add, so they carry no pressed state.
 *
 * Copy is injected (§6.4). lumen-* only.
 */

export interface FormatToolbarLabels {
  /** Accessible name for the bar itself. */
  label: string;
  heading1: string;
  heading2: string;
  bold: string;
  italic: string;
  strike: string;
  /** The list buttons (#3170). */
  bulletList: string;
  orderedList: string;
  taskList: string;
  /** Put the selected lines in a callout (#3148). */
  callout: string;
  horizontalRule: string;
  /** Turn the selected text into a link to an item (#2288). */
  itemLink: string;
}

export interface FormatToolbarProps {
  /** The body's editor, or null while there is none (locked / loading). */
  editor: Editor | null;
  /**
   * Off for a body that cannot be edited right now — password-locked or
   * read-only. The editor's own editable flag is checked as well.
   */
  disabled?: boolean;
  labels: FormatToolbarLabels;
}

type Chain = ReturnType<Editor["chain"]>;

interface FormatAction {
  key: string;
  label: (labels: FormatToolbarLabels) => string;
  icon: ReactNode;
  apply: (chain: Chain) => Chain;
  /** Whether the format is on at the selection. Absent → not a toggle. */
  isActive?: (editor: Editor) => boolean;
  /** Whether the button exists for this editor at all. Absent → always. */
  isOffered?: (editor: Editor) => boolean;
  /** Whether it can run on the selection now. Absent → whenever editable. */
  canRun?: (editor: Editor) => boolean;
  /**
   * Which cluster the button belongs to (#2586): block formats, inline marks,
   * lists (#3170), then inserts. A vertical rule is drawn where the cluster
   * changes, so the bar reads as groups rather than a row of look-alike
   * squares.
   */
  group: 0 | 1 | 2 | 3;
}

type ListType = "bulletList" | "orderedList" | "taskList";
const LIST_TYPES: readonly string[] = ["bulletList", "orderedList", "taskList"];

/*
 * The list the caret's line sits in, innermost first: that is the list
 * TipTap's toggleList acts on, so it is the one whose button shows pressed.
 * `isActive` would also report every list the line is nested inside, and
 * pressing that outer type converts the inner list instead of undoing it.
 */
function innermostList(editor: Editor): string | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const name = $from.node(depth).type.name;
    if (LIST_TYPES.includes(name)) return name;
  }
  return null;
}

/** Whether the body registers the node at all. */
function hasNode(editor: Editor, name: string): boolean {
  return editor.extensionManager.extensions.some(
    (extension) => extension.name === name,
  );
}

function listAction(
  type: ListType,
  icon: ReactNode,
  apply: (chain: Chain) => Chain,
): FormatAction {
  return {
    key: type,
    group: 2,
    label: (l) => l[type],
    icon,
    apply,
    // `isActive` first: off any list, the walk up the selection is skipped.
    isActive: (editor) =>
      editor.isActive(type) && innermostList(editor) === type,
    // The task list is not in StarterKit; a body without it gets no button.
    isOffered: (editor) => hasNode(editor, type),
  };
}

/*
 * #2288: a little smaller than the first cut (16 / 28px). Below the
 * breakpoint the box is the square every icon button is there (#3215), so
 * only the icon in it shrank.
 */
const ICON_SIZE = 14;

const ACTIONS: readonly FormatAction[] = [
  {
    key: "heading1",
    group: 0,
    label: (l) => l.heading1,
    icon: <Heading1 size={ICON_SIZE} />,
    apply: (chain) => chain.toggleHeading({ level: 1 }),
    isActive: (editor) => editor.isActive("heading", { level: 1 }),
  },
  {
    key: "heading2",
    group: 0,
    label: (l) => l.heading2,
    icon: <Heading2 size={ICON_SIZE} />,
    apply: (chain) => chain.toggleHeading({ level: 2 }),
    isActive: (editor) => editor.isActive("heading", { level: 2 }),
  },
  {
    key: "bold",
    group: 1,
    label: (l) => l.bold,
    icon: <Bold size={ICON_SIZE} />,
    apply: (chain) => chain.toggleBold(),
    isActive: (editor) => editor.isActive("bold"),
  },
  {
    key: "italic",
    group: 1,
    label: (l) => l.italic,
    icon: <Italic size={ICON_SIZE} />,
    apply: (chain) => chain.toggleItalic(),
    isActive: (editor) => editor.isActive("italic"),
  },
  {
    key: "strike",
    group: 1,
    label: (l) => l.strike,
    icon: <Strikethrough size={ICON_SIZE} />,
    apply: (chain) => chain.toggleStrike(),
    isActive: (editor) => editor.isActive("strike"),
  },
  listAction("bulletList", <List size={ICON_SIZE} />, (chain) =>
    chain.toggleBulletList(),
  ),
  listAction("orderedList", <ListOrdered size={ICON_SIZE} />, (chain) =>
    chain.toggleOrderedList(),
  ),
  listAction("taskList", <ListTodo size={ICON_SIZE} />, (chain) =>
    chain.toggleTaskList(),
  ),
  {
    key: "callout",
    group: 3,
    label: (l) => l.callout,
    icon: <Lightbulb size={ICON_SIZE} />,
    apply: (chain) =>
      chain.command(({ state }) => wrapInCallout(state) !== null),
    isOffered: (editor) => hasNode(editor, CALLOUT_NODE_TYPE),
    canRun: (editor) =>
      hasNode(editor, CALLOUT_NODE_TYPE) && canWrapInCallout(editor.state),
  },
  {
    key: "horizontalRule",
    group: 3,
    label: (l) => l.horizontalRule,
    icon: <Minus size={ICON_SIZE} />,
    apply: (chain) => chain.setHorizontalRule(),
  },
  {
    key: "itemLink",
    group: 3,
    label: (l) => l.itemLink,
    icon: <Link2 size={ICON_SIZE} />,
    apply: (chain) => chain.openItemLinkPicker(),
    isOffered: hasItemLinkPicker,
    canRun: (editor) =>
      hasItemLinkPicker(editor) && editor.can().openItemLinkPicker(),
  },
];

/**
 * The pressed state of every toggle, packed into one number (bit i = ACTIONS[i]
 * active), plus whether the editor is editable in the bit above them, and
 * above that one bit per action that cannot run on the selection right now.
 *
 * `useSyncExternalStore` for the same reason TableControls uses it: `useEditor`
 * does not re-render anything on a plain selection move, so the state has to
 * be subscribed to. One primitive rather than an object so the snapshot is
 * stable by value and cannot loop.
 */
const EDITABLE_BIT = 1 << ACTIONS.length;
const blockedBit = (i: number): number => 1 << (ACTIONS.length + 1 + i);

function readState(editor: Editor): number {
  let bits = editor.isEditable ? EDITABLE_BIT : 0;
  ACTIONS.forEach((action, i) => {
    if (action.isActive?.(editor)) bits |= 1 << i;
    if (action.canRun !== undefined && !action.canRun(editor)) {
      bits |= blockedBit(i);
    }
  });
  return bits;
}

function useFormatState(editor: Editor | null): number {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (!editor) return () => {};
      editor.on("transaction", onChange);
      return () => {
        editor.off("transaction", onChange);
      };
    },
    [editor],
  );
  const snapshot = useCallback(
    () => (editor && !editor.isDestroyed ? readState(editor) : 0),
    [editor],
  );
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

export function FormatToolbar({
  editor,
  disabled = false,
  labels,
}: FormatToolbarProps): ReactElement {
  const state = useFormatState(editor);
  const off = disabled || !editor || (state & EDITABLE_BIT) === 0;

  const run = (action: FormatAction) => {
    if (off || !editor || editor.view.composing) return;
    // `scrollIntoView: false`: the press is made while looking at the
    // selection, and ProseMirror's scroll does not know about the sticky
    // header (#2058) — it could park the caret's line underneath it.
    action.apply(editor.chain().focus(null, { scrollIntoView: false })).run();
  };

  // `i` stays the index into ACTIONS: the state bits are packed by it.
  const drawn = ACTIONS.flatMap((action, i) =>
    editor && action.isOffered && !action.isOffered(editor)
      ? []
      : [{ action, i, name: action.label(labels) }],
  );

  return (
    <div
      role="toolbar"
      aria-label={labels.label}
      data-format-toolbar=""
      // #2308: below the breakpoint the squares sit edge to edge; with the
      // gaps the bar ran past a 390px screen. `flex-wrap` takes what does not
      // fit one row (every button offered, a larger Settings font step) onto a
      // second one instead of off the side.
      className="flex items-center gap-1 max-md:flex-wrap max-md:gap-0"
    >
      {drawn.map(({ action, i, name }, at) => {
        const blocked = off || (state & blockedBit(i)) !== 0;
        const pressed =
          action.isActive !== undefined ? (state & (1 << i)) !== 0 : undefined;
        // Against the last button drawn, so a group with none drawn does not
        // leave two rules side by side.
        const startsGroup =
          at > 0 && drawn[at - 1].action.group !== action.group;
        return (
          <Fragment key={action.key}>
            {startsGroup && (
              <span
                role="separator"
                aria-orientation="vertical"
                // Below the breakpoint the bar has no gaps (#2308), so the
                // rule brings its own.
                className="h-4 w-px shrink-0 bg-lumen-border max-md:mx-1 max-md:h-6"
              />
            )}
            <button
              type="button"
              data-format-action={action.key}
              aria-label={name}
              title={name}
              aria-pressed={pressed}
              disabled={blocked}
              onMouseDown={(event) => {
                // Keep the focus (and the selection with it) in the body.
                event.preventDefault();
                if (!blocked) run(action);
              }}
              onClick={(event) => {
                // A keyboard press: no mousedown came first.
                if (event.detail === 0 && !blocked) run(action);
              }}
              className={cn(
                "inline-grid h-6 w-6 place-items-center rounded-lumen-sm transition-colors",
                ICON_TAP_NARROW,
                pressed
                  ? "bg-lumen-accent-subtle text-lumen-accent"
                  : "text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
                "disabled:cursor-not-allowed disabled:opacity-40",
                FOCUS_RING,
              )}
            >
              <span aria-hidden className="inline-flex">
                {action.icon}
              </span>
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}

/*
 * #2227 — the format buttons floating over the selected text, in place of the
 * bar that used to sit in the note header.
 *
 * TipTap's BubbleMenu (Floating UI underneath) places it. It shows while the
 * selection holds characters, the body has the focus (or the bar does) and
 * the body can be edited, and it hides as soon as the selection collapses.
 * Not for a table's cell selection — the table has its own bar
 * (TableControls) — nor for a selected node such as an image or a divider:
 * neither has text to format.
 *
 * Placement: above the selection at every width, below it when there is no
 * room (#2288; the options and their reasons are in formatBubbleOptions.ts).
 * Both sides are measured with getBoundingClientRect — the selection's range
 * and the bar's offset parent — so a pinch-zoomed page still puts the bar at
 * the selection.
 *
 * The presses go through FormatToolbar, so the focus and IME rules above
 * hold here unchanged.
 */

export type FormatBubbleMenuProps = FormatToolbarProps;

type ShouldShow = NonNullable<BubbleMenuProps["shouldShow"]>;

export function FormatBubbleMenu({
  editor,
  disabled = false,
  labels,
}: FormatBubbleMenuProps): ReactElement | null {
  const shouldShow = useCallback<ShouldShow>(
    ({ editor: current, element, view, state, from, to }) => {
      if (disabled || !current.isEditable) return false;
      const { selection, doc } = state;
      if (selection.empty || selection instanceof NodeSelection) return false;
      // prosemirror-tables' CellSelection, without importing the extension.
      if ("$anchorCell" in selection) return false;
      if (doc.textBetween(from, to).length === 0) return false;
      return view.hasFocus() || element.contains(document.activeElement);
    },
    [disabled],
  );
  // BubbleMenu warns when it has no editor; there is nothing to float over.
  if (!editor) return null;
  return (
    <BubbleMenu
      editor={editor}
      shouldShow={shouldShow}
      options={FORMAT_BUBBLE_OPTIONS}
      data-format-bubble=""
      // #2308: never wider than the screen less the 8px `shift` keeps on
      // either side (formatBubbleOptions.ts), so the body never scrolls
      // sideways under it. `w-max` is the width the plugin sets only after
      // its first placement: without it the first selection is measured
      // narrower (the narrow bar wraps), `shift` keeps that narrower box in,
      // and the bar then widens past the right edge.
      className="z-30 w-max rounded-lumen-md border border-lumen-border bg-lumen-bg p-1 shadow-lumen-lg max-md:max-w-[calc(100vw-16px)]"
    >
      <FormatToolbar editor={editor} disabled={disabled} labels={labels} />
    </BubbleMenu>
  );
}
