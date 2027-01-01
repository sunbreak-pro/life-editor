import { closeHistory } from "@tiptap/pm/history";
import {
  NodeRange,
  type Node as PMNode,
  type ResolvedPos,
} from "@tiptap/pm/model";
import {
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import { findWrapping, liftTarget } from "@tiptap/pm/transform";
import {
  CALLOUT_NODE_TYPE,
  calloutEmojiOf,
  type CalloutColor,
} from "./calloutNode";
import { TOGGLE_CONTENT_NODE_TYPE } from "./toggleNodes";

/*
 * What the "/" menu, the format bar and the emoji button do to a callout
 * (#3148).
 *
 * The two that make a callout work from the caret or the selection; the rest
 * take the callout's position. None of them takes a point on the screen, so a
 * test can reach all of it in jsdom (tableEdits.ts is split the same way).
 *
 * Each returns ONE transaction, or null when there is nothing to do: the
 * callout is gone, or the change would leave the document as it is. Each is an
 * Undo step of its own (`closeHistory`): the history plugin joins changes that
 * touch each other within half a second, and a callout made right after typing
 * would take the typing back with it.
 */

/** What a callout made in the editor starts as (decided in #3148). */
const NEW_CALLOUT = { color: "default", emoji: "💡", showIcon: true };

/** The callout at `pos`, or null when something else is there now. */
export function readCallout(doc: PMNode, pos: number): PMNode | null {
  if (pos < 0 || pos >= doc.content.size) return null;
  const node = doc.nodeAt(pos);
  return node?.type.name === CALLOUT_NODE_TYPE ? node : null;
}

/* ---- making one ---- */

/**
 * The depth of the nearest node, from `depth` outwards, whose children are
 * lines of their own: the body, a callout, or a toggle's content. A list, a
 * table or a quote is ONE such line, so a callout goes around or after the
 * whole of it and never inside.
 */
function hostDepth($pos: ResolvedPos, depth: number): number {
  for (let at = depth; at > 0; at -= 1) {
    const { name } = $pos.node(at).type;
    if (name === CALLOUT_NODE_TYPE || name === TOGGLE_CONTENT_NODE_TYPE) {
      return at;
    }
  }
  return 0;
}

/**
 * A new callout at the caret, in place of an empty line and below any other,
 * with the caret on its one empty line.
 */
export function insertCallout(state: EditorState): Transaction | null {
  const { callout, paragraph } = state.schema.nodes;
  if (!callout) return null;
  const { $from } = state.selection;
  const depth = hostDepth($from, $from.depth);
  const line = $from.parent;
  const emptyLine =
    $from.depth === depth + 1 &&
    line.isTextblock &&
    !line.type.spec.code &&
    line.content.size === 0;
  const end = $from.after(depth + 1);
  const start = emptyLine ? $from.before(depth + 1) : end;
  const tr = closeHistory(state.tr);
  tr.replaceWith(start, end, callout.create(NEW_CALLOUT, paragraph.create()));
  // Past the callout's opening and its paragraph's.
  tr.setSelection(TextSelection.create(tr.doc, start + 2));
  return tr.scrollIntoView();
}

/** Whether any text, image or other leaf lies between the two positions. */
function holdsContent(doc: PMNode, from: number, to: number): boolean {
  let found = false;
  doc.nodesBetween(from, to, (node) => {
    if (node.isLeaf) found = true;
    return !found;
  });
  return found;
}

/**
 * The lines to wrap: those the selection has something in, or the caret's.
 *
 * A selection made with Shift + Down, or by a triple click, ends at the start
 * of the line below, which shows nothing selected and is left out.
 */
function linesToWrap(state: EditorState): NodeRange | null {
  const { doc, selection } = state;
  const { $from, $to, from, to } = selection;
  const depth = hostDepth($from, $from.sharedDepth($to.pos));
  let first = $from.index(depth);
  let end = $to.indexAfter(depth);
  if (!selection.empty) {
    const selected = (index: number): boolean =>
      holdsContent(
        doc,
        Math.max(from, $from.posAtIndex(index, depth)),
        Math.min(to, $from.posAtIndex(index + 1, depth)),
      );
    while (first < end && !selected(first)) first += 1;
    while (first < end && !selected(end - 1)) end -= 1;
  }
  if (first >= end) return null;
  return new NodeRange(
    doc.resolve($from.posAtIndex(first, depth)),
    doc.resolve($from.posAtIndex(end, depth)),
    depth,
  );
}

type Wrappers = NonNullable<ReturnType<typeof findWrapping>>;

function wrappingOf(
  state: EditorState,
): { range: NodeRange; wrappers: Wrappers } | null {
  const { callout } = state.schema.nodes;
  const range = callout ? linesToWrap(state) : null;
  const wrappers = range && findWrapping(range, callout, NEW_CALLOUT);
  return wrappers ? { range, wrappers } : null;
}

/** Whether `wrapInCallout` has something to wrap. */
export function canWrapInCallout(state: EditorState): boolean {
  return wrappingOf(state) !== null;
}

/**
 * Put the selected lines in one new callout, keeping the selection. In a
 * callout the new one is nested.
 */
export function wrapInCallout(state: EditorState): Transaction | null {
  const wrapping = wrappingOf(state);
  if (!wrapping) return null;
  return closeHistory(state.tr).wrap(wrapping.range, wrapping.wrappers);
}

/* ---- the callout at a position ---- */

/** Take the callout away and leave what is in it. */
export function unwrapCallout(
  state: EditorState,
  pos: number,
): Transaction | null {
  const callout = readCallout(state.doc, pos);
  if (!callout) return null;
  const $start = state.doc.resolve(pos + 1);
  const $end = state.doc.resolve(pos + callout.nodeSize - 1);
  const range = new NodeRange($start, $end, $start.depth);
  const target = liftTarget(range);
  if (target === null) return null;
  return closeHistory(state.tr).lift(range, target);
}

/** Take the callout away with everything in it. */
export function deleteCallout(
  state: EditorState,
  pos: number,
): Transaction | null {
  const callout = readCallout(state.doc, pos);
  if (!callout) return null;
  const end = pos + callout.nodeSize;
  const $pos = state.doc.resolve(pos);
  const tr = closeHistory(state.tr);
  if ($pos.parent.canReplace($pos.index(), $pos.index() + 1)) {
    return tr.delete(pos, end);
  }
  // The only block of a body, a cell or another callout: none can be empty.
  tr.replaceWith(pos, end, state.schema.nodes.paragraph.create());
  const { from, to } = state.selection;
  if (from > pos && to < end) {
    tr.setSelection(TextSelection.create(tr.doc, pos + 1));
  }
  return tr;
}

/*
 * The two below set attributes one by one rather than through setNodeMarkup:
 * that replaces the node's opening, and a position being followed through the
 * change would read as deleted.
 */

export function setCalloutColor(
  state: EditorState,
  pos: number,
  color: CalloutColor,
): Transaction | null {
  const callout = readCallout(state.doc, pos);
  if (!callout || callout.attrs.color === color) return null;
  return closeHistory(state.tr).setNodeAttribute(pos, "color", color);
}

/** Show `emoji`, or none for null. */
export function setCalloutEmoji(
  state: EditorState,
  pos: number,
  emoji: string | null,
): Transaction | null {
  const callout = readCallout(state.doc, pos);
  if (!callout || calloutEmojiOf(callout) === emoji) return null;
  const tr = closeHistory(state.tr).setNodeAttribute(pos, "emoji", emoji);
  // An old callout with its emoji switched off would go on hiding this one.
  if (callout.attrs.showIcon === false) {
    tr.setNodeAttribute(pos, "showIcon", true);
  }
  return tr;
}
