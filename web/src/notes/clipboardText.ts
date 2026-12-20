import {
  getTextBetween,
  getTextSerializersFromSchema,
  type Range,
  type TextSerializer,
} from "@tiptap/core";
import type { Node as PMNode, Slice } from "@tiptap/pm/model";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";

/*
 * The plain-text half of a copy from the note body (#3147).
 *
 * A copy puts two things on the clipboard: HTML and plain text. The HTML keeps
 * `<ol>` and friends, so a rich target and a paste back into the body are
 * fine. The plain text came from TipTap's own `clipboardTextSerializer`
 * (`getTextBetween`), which joins text nodes only: a list lost its numbers,
 * bullets and checkboxes, and since it adds "\n\n" on entering EVERY block,
 * the nesting list > item > paragraph turned each item break into three blank
 * lines. Notepad and other text-only targets got that.
 *
 * Only lists are rewritten. Everything else goes through the same walk TipTap
 * does, with the same "\n\n" between blocks and the same `renderText` of the
 * `[[…]]` / attachment / link-card atoms, so a copy without a list comes out
 * exactly as before. Headings, quotes and tables as text are out of scope.
 *
 * The markers are the ones mcp-server/src/utils/tiptapToMarkdown.ts writes, so
 * a body reads the same whichever way it leaves the app. Numbers are the ones
 * on screen: read off the item's index in the DOCUMENT and the list's `start`,
 * which is why this reads the state rather than the slice ProseMirror hands
 * over — a slice cut from the third item has forgotten it was the third.
 */

const BLOCK_SEPARATOR = "\n\n";

type Serializers = Record<string, TextSerializer>;

function isList(node: PMNode): boolean {
  const name = node.type.name;
  return name === "bulletList" || name === "orderedList" || name === "taskList";
}

function overlaps(pos: number, node: PMNode, range: Range): boolean {
  return pos + node.nodeSize > range.from && pos < range.to;
}

/**
 * The selected text inside `container`, whose content starts at `contentStart`
 * — TipTap's `getTextBetween` walk with lists swapped for their marker lines.
 * A block adds the separator only when it starts after `from`, as there; the
 * floor keeps a walk that starts at a block's own content from opening with a
 * separator.
 */
function textInside(
  container: PMNode,
  contentStart: number,
  range: Range,
  serializers: Serializers,
): string {
  const from = Math.max(range.from, contentStart);
  const to = Math.min(range.to, contentStart + container.content.size);
  if (to < from) return "";
  let text = "";
  container.nodesBetween(
    from - contentStart,
    to - contentStart,
    (node, pos, parent, index) => {
      const separator = node.isBlock && pos > from ? BLOCK_SEPARATOR : "";
      if (isList(node)) {
        const lines = listLines(node, pos, range, serializers);
        // A list the range only grazes adds nothing, not even the separator.
        if (lines.length > 0) text += separator + lines.join("\n");
        return false;
      }
      text += separator;
      const serializer = serializers[node.type.name];
      if (serializer) {
        if (parent) text += serializer({ node, pos, parent, index, range });
        return false;
      }
      if (node.isText) {
        text += node.text?.slice(Math.max(from, pos) - pos, to - pos) ?? "";
      }
      return true;
    },
    contentStart,
  );
  return text;
}

function markerOf(list: PMNode, item: PMNode, index: number): string {
  if (list.type.name === "orderedList") {
    const start = Number(list.attrs.start);
    return `${(Number.isFinite(start) ? start : 1) + index}. `;
  }
  if (list.type.name === "taskList") {
    return item.attrs.checked ? "- [x] " : "- [ ] ";
  }
  return "- ";
}

function listLines(
  list: PMNode,
  listPos: number,
  range: Range,
  serializers: Serializers,
): string[] {
  const lines: string[] = [];
  list.forEach((item, offset, index) => {
    const itemPos = listPos + 1 + offset;
    if (!overlaps(itemPos, item, range)) return;
    const marker = markerOf(list, item, index);
    lines.push(...itemLines(item, itemPos, marker, range, serializers));
  });
  return lines;
}

/**
 * One item: the marker and its first line, then the rest of the item indented
 * by the marker's width, as the screen lays it out.
 *
 * An item whose own line the range only touches at an edge — a drag that
 * starts at the end of a line or ends at the start of the next — gets no
 * marker line, rather than a bare "2. ". Its nested items still come out,
 * at their on-screen depth.
 */
function itemLines(
  item: PMNode,
  itemPos: number,
  marker: string,
  range: Range,
  serializers: Serializers,
): string[] {
  const pad = " ".repeat(marker.length);
  const lines: string[] = [];
  item.forEach((child, offset, index) => {
    const childPos = itemPos + 1 + offset;
    if (!overlaps(childPos, child, range)) return;
    if (index === 0 && child.isTextblock) {
      const text = textInside(child, childPos + 1, range, serializers);
      const contentEnd = childPos + child.nodeSize - 1;
      const whole = range.from <= childPos + 1 && range.to >= contentEnd;
      if (text === "" && !whole) return;
      const [first = "", ...rest] = text.split("\n");
      lines.push(first === "" ? marker.trimEnd() : marker + first);
      lines.push(...rest.map((l) => (l === "" ? "" : pad + l)));
      return;
    }
    const inner = isList(child)
      ? listLines(child, childPos, range, serializers)
      : textInside(child, childPos + 1, range, serializers).split("\n");
    lines.push(...inner.map((l) => (l === "" ? "" : pad + l)));
  });
  return lines;
}

/** The plain text a copy of the current selection puts on the clipboard. */
export function clipboardTextOf(state: EditorState): string {
  const { doc, selection, schema } = state;
  const from = Math.min(...selection.ranges.map((r) => r.$from.pos));
  const to = Math.max(...selection.ranges.map((r) => r.$to.pos));
  const serializers = getTextSerializersFromSchema(schema);
  const $from = doc.resolve(from);
  // Part of one line, list item or not: just the words. A marker there would
  // land in the middle of whatever sentence the user is pasting into.
  if ($from.parent.isTextblock && $from.sameParent(doc.resolve(to))) {
    return getTextBetween(doc, { from, to }, { textSerializers: serializers });
  }
  return textInside(doc, 0, { from, to }, serializers);
}

/**
 * `editorProps.clipboardTextSerializer`. ProseMirror asks the editor's own
 * props before any plugin, so this replaces TipTap's serializer outright.
 */
export function clipboardTextSerializer(
  _slice: Slice,
  view: EditorView,
): string {
  return clipboardTextOf(view.state);
}
