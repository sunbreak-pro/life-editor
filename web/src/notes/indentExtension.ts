import { Extension, type JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { isImeComposing } from "@life-editor/shared";

/*
 * Line indent for the Notes body (#3164): Tab lowers the caret's paragraph or
 * heading one step, Shift+Tab and Backspace at the start of the line raise it
 * back. Without it Tab on an ordinary line was the browser's, and moved focus
 * out of the body.
 *
 * The step is an `indent` attribute (0-6) on the block, drawn by index.css
 * from `data-indent`, one list indent per step, so a line lowered once starts
 * where a list item's text does. It is a margin there, not a padding, so the
 * caret-line hint (#3169, absolutely placed against its paragraph) moves with
 * the text.
 *
 * Lists and tables keep the Tab they had: inside a list item or a table cell
 * this lets the key through to StarterKit's sinkListItem / liftListItem and
 * the table's goToNextCell / goToPreviousCell, whichever runs first. Code
 * blocks and the toggle summary are not paragraphs or headings, so their keys
 * are untouched too.
 *
 * On a line it does own, Tab is always taken, even at the deepest step and
 * Shift+Tab at none: a press that sometimes moves focus out of the body and
 * sometimes does not is the surprise the Issue reported.
 *
 * Registered only by the Notes body (RichTextEditor's `indentLines`). Daily,
 * the template editor, Briefing and the todo body are outside #3164 and keep
 * the schema and the Tab they had.
 *
 * An IME composition is left alone, whatever the key: ProseMirror already
 * skips its key handlers while `view.composing`, and the event flag covers the
 * keydown that opens or closes one.
 */

export const INDENT_MAX = 6;

const INDENTED_TYPES = ["paragraph", "heading"];

// Where Tab already means something else: list nesting and cell movement.
const KEEPS_OWN_TAB = new Set([
  "listItem",
  "taskItem",
  "tableCell",
  "tableHeader",
]);

function clampIndent(value: unknown): number {
  const n =
    typeof value === "number" ? value : Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return 0;
  return Math.min(INDENT_MAX, Math.max(0, Math.trunc(n)));
}

function insideListOrTable(state: EditorState): boolean {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if (KEEPS_OWN_TAB.has($from.node(depth).type.name)) return true;
  }
  return false;
}

/**
 * Move every paragraph and heading the selection touches by `delta` steps.
 * Returns false when there is none, so the key goes on to whoever else wants
 * it; true when there is one, whether or not a step could move.
 */
function shiftIndent(view: EditorView, delta: 1 | -1): boolean {
  const { state } = view;
  if (insideListOrTable(state)) return false;
  const { from, to } = state.selection;
  const tr = state.tr;
  let found = false;
  state.doc.nodesBetween(from, to, (node: ProseMirrorNode, pos: number) => {
    if (KEEPS_OWN_TAB.has(node.type.name)) return false;
    if (!INDENTED_TYPES.includes(node.type.name)) return true;
    found = true;
    const current = clampIndent(node.attrs.indent);
    const next = clampIndent(current + delta);
    if (next !== current) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next });
    }
    return false;
  });
  if (!found) return false;
  if (tr.docChanged) view.dispatch(tr);
  return true;
}

/** Backspace with the caret at the very start of an indented line. */
function outdentAtLineStart(view: EditorView): boolean {
  const { state } = view;
  const { selection } = state;
  if (!selection.empty) return false;
  const { $from } = selection;
  const block = $from.parent;
  if (!INDENTED_TYPES.includes(block.type.name)) return false;
  if ($from.parentOffset !== 0) return false;
  const current = clampIndent(block.attrs.indent);
  if (current === 0) return false;
  view.dispatch(
    state.tr.setNodeMarkup($from.before(), undefined, {
      ...block.attrs,
      indent: current - 1,
    }),
  );
  return true;
}

function handleIndentKey(view: EditorView, event: KeyboardEvent): boolean {
  if (view.composing || isImeComposing(event)) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key === "Tab") return shiftIndent(view, event.shiftKey ? -1 : 1);
  if (event.key === "Backspace" && !event.shiftKey) {
    return outdentAtLineStart(view);
  }
  return false;
}

const IndentLines = Extension.create({
  name: "indentLines",

  addGlobalAttributes() {
    return [
      {
        types: INDENTED_TYPES,
        attributes: {
          indent: {
            default: 0,
            // Enter on an indented line starts the next one at the same step.
            keepOnSplit: true,
            parseHTML: (element: HTMLElement) =>
              clampIndent(element.getAttribute("data-indent")),
            renderHTML: (attributes: Record<string, unknown>) => {
              const indent = clampIndent(attributes.indent);
              return indent > 0 ? { "data-indent": String(indent) } : {};
            },
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("indentLines"),
        props: { handleKeyDown: handleIndentKey },
      }),
    ];
  },
});

/** The extension for RichTextEditor's list, when the host opts in. */
export function createIndentExtension(): Extension {
  return IndentLines;
}

/**
 * The document JSON with `indent: 0` left out, for persistence.
 *
 * ProseMirror writes every attribute into the JSON, defaults included, so
 * registering `indent` would otherwise add `"attrs":{"indent":0}` to every
 * paragraph the body saves. Bodies written before #3164, and every body the
 * MCP server writes, have no such key, and the conflict check and the block
 * merge (#2057, shared/src/utils/blockMerge.ts) compare blocks key by key: an
 * untouched paragraph would read as changed. Without the default, a body with
 * no indented line saves exactly as it did before.
 */
export function withoutDefaultIndent(node: JSONContent): JSONContent {
  let out = node;
  if (
    node.type !== undefined &&
    INDENTED_TYPES.includes(node.type) &&
    node.attrs !== undefined &&
    node.attrs.indent === 0
  ) {
    const attrs: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node.attrs)) {
      if (key !== "indent") attrs[key] = value;
    }
    out = { ...node };
    if (Object.keys(attrs).length > 0) out.attrs = attrs;
    else delete out.attrs;
  }
  if (node.content !== undefined) {
    out = { ...out, content: node.content.map(withoutDefaultIndent) };
  }
  return out;
}
