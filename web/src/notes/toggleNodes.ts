import { Node, mergeAttributes, type Extensions } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView, ViewMutationRecord } from "@tiptap/pm/view";
import { isImeComposing } from "@life-editor/shared";

/*
 * toggleList / toggleSummary / toggleContent — the three nodes the MCP server
 * writes for a collapsible block (#3059).
 *
 * `tiptapJsonBuilder.toggleList()` builds exactly this shape: a `toggleList`
 * (attrs.open, `true` from the builder) holding one `toggleSummary` of plain
 * text and one `toggleContent` of blocks, never empty — the builder puts an
 * empty paragraph there when it has nothing else. `markdownToTiptap` turns a
 * `<details><summary>…</summary>…</details>` block into the same thing, with
 * the inner markdown parsed as ordinary blocks (lists, tables, callouts…).
 *
 * Same failure as #1521 (callout) and #1579 (table): RichTextEditor sets
 * `enableContentCheck: true`, so ONE unknown node rejects the WHOLE document,
 * onContentError only logs it, the editor comes up empty, and the 800ms
 * autosave writes that empty document back over the real body. Registered
 * UNCONDITIONALLY by RichTextEditor for the same reason as those two: a note
 * authored through one surface has to open on every other one. Nothing in the
 * editor creates a toggle yet (no "/" item, no input rule).
 *
 * Name, content expressions, `defining` and the parse tags are VERBATIM from
 * the pre-Tauri implementation (`frontend/src/extensions/ToggleList.ts` at git
 * tag `pre-tauri-removal`), down to the `data-toggle-*` attribute names, so a
 * note that app wrote, or a toggle copied out of it, parses as the same nodes.
 *
 * THE OPEN STATE IS DOCUMENT DATA. `open` is an attribute of the node, so it
 * is saved with the note and comes back the way the reader left it; the MCP
 * builder writes it too. Flipping it is kept out of the Undo history: Ctrl+Z
 * after collapsing a section should take back the last thing TYPED, not fold
 * the section open again.
 *
 * WHY A NODE VIEW, AND NOT A REAL <details>. A native <details> toggles
 * itself when its <summary> is clicked or receives Space, which inside a
 * contenteditable means a click meant to place the caret in the summary — or
 * a space typed into it — folds the block, and the element rewrites its own
 * `open` attribute behind ProseMirror's back. So the editor draws divs and a
 * separate button, and the button changes the attribute through a
 * transaction. It is a plain DOM node view, like linkCard and the table's
 * name: a React node view would be the only one in this editor, and it
 * renders asynchronously, which the tests here would have to wait out.
 *
 * NO COORDINATES. The button handles its own click and ProseMirror is told to
 * stay out of it with `stopEvent` + `closest()`; nothing maps a screen point
 * to a document position, which jsdom (no layout) could not test (#475).
 *
 * lumen-* only — the visual treatment lives in web/src/index.css.
 */

/** Node type names. They are stored in documents, so they never change. */
export const TOGGLE_LIST_NODE_TYPE = "toggleList";
export const TOGGLE_SUMMARY_NODE_TYPE = "toggleSummary";
export const TOGGLE_CONTENT_NODE_TYPE = "toggleContent";

/**
 * Whether a toggle is open. Anything but an explicit `false` counts as open,
 * so a toggle written without the attribute shows its content, as the
 * builder's default does.
 */
export function isToggleOpen(node: ProseMirrorNode): boolean {
  return node.attrs.open !== false;
}

/** The toggleList at `pos`, or null when something else is there now. */
function toggleAt(state: EditorState, pos: number): ProseMirrorNode | null {
  const node = state.doc.nodeAt(pos);
  return node && node.type.name === TOGGLE_LIST_NODE_TYPE ? node : null;
}

/**
 * Set the toggle at `pos` open or closed.
 *
 * Closing with the caret inside the content would leave it typing into text
 * the reader cannot see, so it is moved to the end of the summary first.
 */
function setToggleOpen(
  state: EditorState,
  pos: number,
  open: boolean,
): Transaction | null {
  const node = toggleAt(state, pos);
  if (!node) return null;
  const tr = state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, open });
  tr.setMeta("addToHistory", false);
  if (!open) {
    const summaryEnd = pos + node.child(0).nodeSize;
    const end = pos + node.nodeSize;
    const { from, to } = state.selection;
    if ((from > summaryEnd && from < end) || (to > summaryEnd && to < end)) {
      tr.setSelection(TextSelection.create(tr.doc, summaryEnd));
    }
  }
  return tr;
}

/** The toggle whose summary holds the caret, with its position, or null. */
function toggleOfSummaryCaret(
  state: EditorState,
): { toggle: ProseMirrorNode; pos: number } | null {
  const { $from } = state.selection;
  if ($from.depth < 2) return null;
  if ($from.parent.type.name !== TOGGLE_SUMMARY_NODE_TYPE) return null;
  const toggle = $from.node(-1);
  if (toggle.type.name !== TOGGLE_LIST_NODE_TYPE) return null;
  return { toggle, pos: $from.before(-1) };
}

/**
 * Enter and Ctrl / Cmd + Enter in a summary.
 *
 * Plain Enter opens the toggle and moves the caret into its content. Without
 * it Enter does nothing there — a summary cannot be split, because a toggle
 * holds exactly one — and the reader is stuck on the summary line. The caret
 * moves rather than the text splitting, as in the pre-Tauri editor.
 *
 * Ctrl / Cmd + Enter folds the toggle open or closed and leaves the caret on
 * the summary (#3099). The chevron is out of the Tab order, so without this
 * no key closes an open toggle. It shadows TipTap's own Mod-Enter, a hard
 * break, in the summary only; everywhere else that binding is untouched.
 *
 * Under an IME composition the Enter belongs to the candidate window.
 * ProseMirror already skips its key handling while it knows a composition is
 * open, but WebKit sends the Enter that CONFIRMS a candidate with
 * `isComposing: false` and keyCode 229 (#737); `isImeComposing` catches both.
 */
function handleSummaryEnter(view: EditorView, event: KeyboardEvent): boolean {
  if (event.key !== "Enter" || isImeComposing(event)) return false;
  if (event.shiftKey || event.altKey) return false;
  const fold = event.ctrlKey || event.metaKey;
  const { state } = view;
  const target = toggleOfSummaryCaret(state);
  if (!target) return false;
  const { toggle, pos } = target;

  if (fold) {
    // Closing moves a selection that reaches into the content back to the
    // summary; the caret is already there, so it stays where it was.
    const tr = setToggleOpen(state, pos, !isToggleOpen(toggle));
    if (!tr) return false;
    view.dispatch(tr);
    return true;
  }

  const tr = isToggleOpen(toggle)
    ? state.tr
    : (setToggleOpen(state, pos, true) ?? state.tr);
  // Inside toggleContent, just past its opening token: `near` finds the first
  // place there that can hold a caret.
  const insideContent = pos + 1 + toggle.child(0).nodeSize + 1;
  tr.setSelection(TextSelection.near(tr.doc.resolve(insideContent)));
  view.dispatch(tr.scrollIntoView());
  return true;
}

/**
 * A pasted <details> reshaped into the editor's own serialised form: its
 * summary, then a div[data-toggle-content] holding everything after it.
 *
 * Nothing in a <details> marks where its content starts. ProseMirror's parser
 * wraps the blocks after a <summary> into toggleContent on its own, but a
 * <details> with no <summary> leaves the toggle with no summary to put first,
 * so the parse makes an empty toggle and insertContent throws on it (#3099).
 * The first <summary> CHILD is the summary, as in the browser; a nested
 * <details> keeps its own and is reshaped by this same rule when the parser
 * reaches it. Copies, so the pasted DOM is never rearranged.
 */
function detailsAsToggleDom(node: globalThis.Node): HTMLElement {
  const details = node as HTMLElement;
  const ownerDocument = details.ownerDocument;
  const shaped = ownerDocument.createElement("div");
  const content = ownerDocument.createElement("div");
  content.setAttribute("data-toggle-content", "");
  let summary: globalThis.Node | null = null;
  for (const child of Array.from(details.childNodes)) {
    if (summary === null && child.nodeName.toLowerCase() === "summary") {
      summary = child.cloneNode(true);
    } else {
      content.appendChild(child.cloneNode(true));
    }
  }
  shaped.append(summary ?? ownerDocument.createElement("summary"), content);
  return shaped;
}

export interface ToggleNodesOptions {
  labels: {
    /** The chevron's accessible name while the summary has no text. */
    untitled: string;
  };
}

const ToggleList = Node.create<ToggleNodesOptions>({
  name: TOGGLE_LIST_NODE_TYPE,
  group: "block",
  content: `${TOGGLE_SUMMARY_NODE_TYPE} ${TOGGLE_CONTENT_NODE_TYPE}`,
  defining: true,

  addOptions() {
    return { labels: { untitled: "Untitled toggle" } };
  },

  addAttributes() {
    return {
      open: {
        // The builder writes `true`; a toggle without it shows its content.
        default: true,
        // A <details> is open by the attribute's presence (pasted HTML); the
        // pre-Tauri div spelled it data-open.
        parseHTML: (el) =>
          el.tagName === "DETAILS"
            ? el.hasAttribute("open")
            : el.getAttribute("data-open") !== "false",
        renderHTML: (attrs) => ({
          "data-open": attrs.open === false ? "false" : "true",
        }),
      },
    };
  },

  parseHTML() {
    return [
      { tag: "details", contentElement: detailsAsToggleDom },
      { tag: "div[data-toggle-list]" },
    ];
  },

  /*
   * The serialised shape (clipboard and getHTML), not what the editor draws —
   * the node view below does that. The pre-Tauri div, so a copy pasted back
   * here, or into that app, stays a toggle.
   */
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-toggle-list": "" }),
      0,
    ];
  },

  addNodeView() {
    const { labels } = this.options;
    return ({ node, editor, getPos }) => {
      let current = node;

      const dom = document.createElement("div");
      dom.className = "note-toggle";
      dom.setAttribute("data-toggle-list", "");

      /*
       * The disclosure button. Its accessible name is the summary's text and
       * its state is aria-expanded — the WAI-ARIA disclosure pattern. An
       * empty summary would leave it unnamed, so that case gets a fixed label
       * (#3099). Out of the Tab order (tabIndex -1) because focusing it would
       * take the caret out of the editor; from the keyboard, Enter on the
       * summary opens the toggle and Ctrl / Cmd + Enter folds it.
       */
      const button = document.createElement("button");
      button.type = "button";
      button.className = "note-toggle__switch";
      button.setAttribute("data-toggle-list-switch", "");
      button.setAttribute("contenteditable", "false");
      button.tabIndex = -1;

      const body = document.createElement("div");
      body.className = "note-toggle__body";

      dom.append(button, body);

      const draw = (open: boolean) => {
        dom.setAttribute("data-open", open ? "true" : "false");
        button.setAttribute("aria-expanded", open ? "true" : "false");
      };
      const name = () => {
        const summary = current.child(0).textContent;
        button.setAttribute(
          "aria-label",
          summary.trim() ? summary : labels.untitled,
        );
      };
      draw(isToggleOpen(current));
      name();

      // Keep the caret (and an open IME candidate window) where it is.
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
      });
      button.addEventListener("click", (event) => {
        event.preventDefault();
        /*
         * A transaction under an IME composition cuts the candidate the user
         * is choosing (RichTextEditor's replaceContent waits for the same
         * reason), so a press made mid-composition is dropped.
         */
        if (editor.view.composing) return;
        /*
         * A read-only surface (a locked note) folds the view only. Writing
         * the attribute there would be a document change on a surface that
         * promises none, and the autosave would carry it out.
         */
        if (!editor.isEditable) {
          draw(dom.getAttribute("data-open") === "false");
          return;
        }
        const pos = typeof getPos === "function" ? getPos() : undefined;
        if (typeof pos !== "number") return;
        const tr = setToggleOpen(editor.state, pos, !isToggleOpen(current));
        if (tr) editor.view.dispatch(tr);
      });

      return {
        dom,
        contentDOM: body,
        update: (next: ProseMirrorNode) => {
          if (next.type !== current.type) return false;
          current = next;
          draw(isToggleOpen(next));
          name();
          return true;
        },
        /*
         * The button and the attributes on `dom` are written here, never by
         * the user: ProseMirror only needs to read what changes inside the
         * content hole. Selection changes always go to ProseMirror.
         */
        ignoreMutation: (mutation: ViewMutationRecord) => {
          if (mutation.type === "selection") return false;
          return !body.contains(mutation.target);
        },
        // The button's own presses are not editor clicks.
        stopEvent: (event: Event) => {
          const target = event.target as Element | null;
          return typeof target?.closest === "function"
            ? target.closest("[data-toggle-list-switch]") !== null
            : false;
        },
      };
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("toggleListEnter"),
        props: { handleKeyDown: handleSummaryEnter },
      }),
    ];
  },
});

const ToggleSummary = Node.create({
  name: TOGGLE_SUMMARY_NODE_TYPE,
  content: "inline*",
  defining: true,

  parseHTML() {
    return [{ tag: "summary" }, { tag: "div[data-toggle-summary]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-toggle-summary": "",
        class: "note-toggle__summary",
      }),
      0,
    ];
  },
});

const ToggleContent = Node.create({
  name: TOGGLE_CONTENT_NODE_TYPE,
  // Blocks, not paragraphs only: markdownToTiptap parses the inside of a
  // <details> as a whole markdown document, so lists, tables, callouts and
  // nested toggles all arrive here.
  content: "block+",
  defining: true,

  parseHTML() {
    return [{ tag: "div[data-toggle-content]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-toggle-content": "",
        class: "note-toggle__content",
      }),
      0,
    ];
  },
});

/**
 * Build the toggle nodes for RichTextEditor's extension list, with the
 * host's translated label for an unnamed chevron.
 */
export function createToggleNodes(options: ToggleNodesOptions): Extensions {
  return [ToggleList.configure(options), ToggleSummary, ToggleContent];
}
