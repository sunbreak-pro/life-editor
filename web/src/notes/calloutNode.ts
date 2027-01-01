import { Node, mergeAttributes } from "@tiptap/core";
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
} from "@tiptap/pm/state";
import type { ViewMutationRecord } from "@tiptap/pm/view";
import { FOCUS_RING, isImeComposing } from "@life-editor/shared";

/*
 * callout — a box of blocks with a background colour and an emoji (#3148).
 *
 * It started as the MCP server's node (#1521). `markdownToTiptap` turns a
 * GitHub-style `> [!NOTE]` alert into one (every markdown-taking tool
 * advertises that syntax in its description), and until #3044 retired them
 * `generate_content` took a `callout` block and `format_content` had a
 * `wrap_callout` action. The web editor's schema never knew the node, so
 * `enableContentCheck: true` rejected the WHOLE document and RichTextEditor's
 * onContentError only logged it — the note opened blank and the next autosave
 * wrote that blank back over the real body. Since #3148 the editor makes them
 * too, from the "/" menu and the format bar, in the same shape.
 *
 * Registered UNCONDITIONALLY by RichTextEditor for the same reason itemLink
 * and attachment (#1404) are: a note authored through one surface has to open
 * on every other one, so the schema must know the node everywhere.
 *
 *   attrs.color     one of default / blue / green / yellow / red / purple
 *   attrs.emoji     the emoji at the top left, null for none
 *   attrs.showIcon  false on old callouts whose emoji was switched off
 *   attrs.iconName  lucide icon name the MCP writer chose (default "Lightbulb")
 *
 * All four round-trip through getJSON(). `iconName` is carried but NOT drawn:
 * the emoji took its place, and the MCP server still reads the name to choose
 * the alert kind of a callout whose colour has none.
 *
 * What changes a callout is in calloutEdits.ts. This file is the node, what it
 * draws, and Enter on an empty line of it.
 *
 * WHY A NODE VIEW. The emoji is an attribute, and on an editable surface it is
 * a button. Neither can sit inside the content hole, where ProseMirror would
 * read them as text. It is a plain DOM node view for the reason given in
 * toggleNodes.ts.
 *
 * NO COORDINATES, as in toggleNodes.ts: the button handles its own click and
 * hands the host its position in the document and itself as the anchor.
 *
 * `content: "block+"` because callouts nest real blocks: headings, lists, and
 * callouts of another colour.
 *
 * `defining: true`, like blockquote: it keeps the wrapper alive when the user
 * replaces the text inside it, instead of letting a paste lift the content out
 * of the callout.
 *
 * lumen-* only — the visual treatment lives in web/src/index.css.
 */

/** Node type name. Must match the string the MCP builder writes. */
export const CALLOUT_NODE_TYPE = "callout";

/**
 * The colours a callout can be given, in the order the picker shows them:
 * "default" for a new one, and the five `markdownToTiptap`'s ALERT_MAP writes.
 * An unknown value is kept in the JSON and simply falls back to the neutral
 * treatment in CSS, because notes written by the retired `generate_content`
 * (#3044) can hold a free-form string and must never cost the user their
 * document.
 */
export const CALLOUT_COLORS = [
  "default",
  "blue",
  "green",
  "yellow",
  "red",
  "purple",
] as const;

export type CalloutColor = (typeof CALLOUT_COLORS)[number];

/**
 * The emoji a callout shows, or null for none. `showIcon: false` is how the
 * pre-Tauri app switched the emoji off while keeping it in the document.
 */
export function calloutEmojiOf(node: ProseMirrorNode): string | null {
  const emoji: unknown = node.attrs.emoji;
  if (node.attrs.showIcon === false) return null;
  return typeof emoji === "string" && emoji.trim() !== "" ? emoji : null;
}

/** A press on a callout's emoji: which callout, and what to open beside. */
export interface CalloutPickerRequest {
  /** Where the callout starts in the document, at the time of the press. */
  pos: number;
  /** The button. A second press on the same one closes what the first opened. */
  anchor: HTMLElement;
}

export type OnOpenCalloutPicker = (request: CalloutPickerRequest) => void;

export interface CalloutNodeOptions {
  /**
   * Read at the press, like itemLinkNode's `getOnNavigate`: the extension list
   * is built once per editor, so a captured callback would freeze at that
   * render. Without one the press does nothing.
   */
  getOnOpenPicker?: () => OnOpenCalloutPicker | undefined;
  labels: {
    /** The emoji button's accessible name. */
    openPicker: string;
  };
}

interface CalloutNodeStorage {
  /** One per drawn callout: redraw the emoji for this editability. */
  redraws: Set<(editable: boolean) => void>;
}

/**
 * The caret's line, when it is empty and sits right inside a callout. A line
 * of a list or a quote in the callout is not: Enter there is theirs.
 */
function emptyLineInCallout(state: EditorState): ResolvedPos | null {
  const { selection } = state;
  const $line = selection instanceof TextSelection ? selection.$cursor : null;
  if (!$line || $line.parent.content.size > 0) return null;
  if ($line.parent.type.spec.code) return null;
  return $line.node(-1).type.name === CALLOUT_NODE_TYPE ? $line : null;
}

export const Callout = Node.create<CalloutNodeOptions, CalloutNodeStorage>({
  name: CALLOUT_NODE_TYPE,
  group: "block",
  content: "block+",
  defining: true,

  addOptions() {
    return { labels: { openPicker: "Choose the callout's emoji and colour" } };
  },

  addStorage() {
    return { redraws: new Set() };
  },

  /*
   * Name, group, content, `defining` and the parseHTML tag below are all
   * VERBATIM from the pre-Tauri implementation this replaces
   * (`frontend/src/extensions/Callout.ts`, still readable at git tag
   * `pre-tauri-removal`), down to the `data-icon` / `data-color` attribute
   * names. Notes written by that app are still in the database, so matching it
   * is not nostalgia — it is what makes those documents parse as the same node
   * rather than a differently-shaped one.
   *
   * `emoji` and `showIcon` come from there too. The MCP builder emits only
   * iconName + color, so a callout it wrote has neither, and opening one must
   * not give it an emoji: the defaults below stand for "none was chosen".
   */
  addAttributes() {
    return {
      iconName: {
        // Same default as the MCP builder, so a callout written without one
        // and a callout round-tripped through the editor agree.
        default: "Lightbulb",
        parseHTML: (el) => el.getAttribute("data-icon") ?? "Lightbulb",
        renderHTML: (attrs) => ({ "data-icon": attrs.iconName }),
      },
      color: {
        default: "default",
        parseHTML: (el) => el.getAttribute("data-color") ?? "default",
        renderHTML: (attrs) => ({ "data-color": attrs.color }),
      },
      emoji: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-emoji"),
        // Omitted entirely when unset, so a callout without one does not grow
        // an empty attribute every time it is written back.
        renderHTML: (attrs) =>
          attrs.emoji ? { "data-emoji": attrs.emoji } : {},
      },
      showIcon: {
        default: true,
        parseHTML: (el) => el.getAttribute("data-show-icon") !== "false",
        renderHTML: (attrs) => ({
          "data-show-icon": attrs.showIcon ? "true" : "false",
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "div[data-callout]" }];
  },

  /*
   * The serialised shape (clipboard and getHTML), not what the editor draws:
   * the node view below does that. The `data-callout` marker is what parseHTML
   * matches on, so a callout copied out of the editor and pasted back stays a
   * callout instead of collapsing into loose paragraphs.
   */
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, {
        "data-callout": "",
        class: "note-callout",
      }),
      0,
    ];
  },

  addNodeView() {
    const { labels, getOnOpenPicker } = this.options;
    const { redraws } = this.storage;
    return ({ node, editor, getPos }) => {
      let current = node;

      const dom = document.createElement("div");
      dom.className = "note-callout";
      dom.setAttribute("data-callout", "");
      const body = document.createElement("div");
      body.className = "note-callout__body";
      dom.append(body);

      const createButton = (): HTMLButtonElement => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = FOCUS_RING;
        button.setAttribute("data-callout-picker", "");
        button.setAttribute("aria-label", labels.openPicker);
        // Keep the caret (and an open IME candidate window) where it is.
        button.addEventListener("mousedown", (event) => event.preventDefault());
        button.addEventListener("click", (event) => {
          event.preventDefault();
          // What the host opens takes the focus, which would cut a conversion
          // in progress, so a press made during one is dropped.
          if (editor.view.composing) return;
          const pos = getPos();
          if (typeof pos !== "number") return;
          getOnOpenPicker?.()?.({ pos, anchor: button });
        });
        return button;
      };

      /*
       * The emoji: a button where the body can be edited, with a pale plus
       * while there is no emoji; plain text, or nothing, where it cannot. The
       * element is replaced only when its kind changes, because the host keeps
       * the button as the anchor of what it opened while the emoji changes.
       */
      const glyph = document.createElement("span");
      glyph.className = "note-callout__glyph";
      // `editor.options.editable` and not `editor.isEditable`: the EditorView
      // is still being constructed here (see linkCardNode.ts).
      let editable = editor.options.editable !== false;
      let kind: "button" | "text" | null = null;
      let mark: HTMLElement | null = null;
      const drawMark = () => {
        const emoji = calloutEmojiOf(current);
        const next = editable ? "button" : emoji !== null ? "text" : null;
        if (next !== kind) {
          kind = next;
          mark?.remove();
          mark = null;
          if (next !== null) {
            mark =
              next === "button"
                ? createButton()
                : document.createElement("span");
            mark.classList.add("note-callout__emoji");
            mark.setAttribute("contenteditable", "false");
            mark.append(glyph);
            dom.prepend(mark);
          }
        }
        mark?.toggleAttribute("data-empty", emoji === null);
        glyph.textContent = emoji ?? "＋";
      };
      const draw = () => {
        dom.setAttribute("data-color", String(current.attrs.color));
        dom.setAttribute("data-icon", String(current.attrs.iconName));
        drawMark();
      };
      const redraw = (next: boolean) => {
        editable = next;
        drawMark();
      };
      draw();
      redraws.add(redraw);

      return {
        dom,
        contentDOM: body,
        update: (next: ProseMirrorNode) => {
          if (next.type !== current.type) return false;
          current = next;
          draw();
          return true;
        },
        /*
         * The emoji and the attributes on `dom` are written here, never by the
         * user: ProseMirror only needs to read what changes inside the content
         * hole. Selection changes always go to ProseMirror.
         */
        ignoreMutation: (mutation: ViewMutationRecord) => {
          if (mutation.type === "selection") return false;
          return !body.contains(mutation.target);
        },
        // The button's own presses and keys are not the editor's.
        stopEvent: (event: Event) => {
          const target = event.target as Element | null;
          return typeof target?.closest === "function"
            ? target.closest("[data-callout-picker]") !== null
            : false;
        },
        destroy: () => {
          redraws.delete(redraw);
        },
      };
    };
  },

  addProseMirrorPlugins() {
    const { editor } = this;
    const { redraws } = this.storage;
    return [
      new Plugin({
        key: new PluginKey("callout"),
        /*
         * Locking an open note flips the editor's `editable` without touching
         * the document, so no node view gets an `update`. A plugin view hears
         * of every state the view is given, that one included.
         */
        view: (view) => {
          let drawnFor: boolean | null = null;
          const follow = () => {
            if (view.editable === drawnFor) return;
            drawnFor = view.editable;
            redraws.forEach((redraw) => redraw(view.editable));
          };
          follow();
          return { update: follow };
        },
        props: {
          /*
           * Enter on an empty line of a callout adds a line inside it.
           * ProseMirror's own Enter would cut the callout in two there, or
           * take the only line out and the callout with it. The last empty
           * line of several is left to ProseMirror, which lifts it out below
           * the callout: that is how one is left.
           */
          handleKeyDown: (view, event) => {
            if (event.key !== "Enter" || isImeComposing(event)) return false;
            if (event.shiftKey || event.altKey) return false;
            if (event.ctrlKey || event.metaKey) return false;
            const $line = emptyLineInCallout(view.state);
            if (!$line) return false;
            const lines = $line.node(-1).childCount;
            if (lines > 1 && $line.index(-1) === lines - 1) return false;
            return editor.commands.splitBlock();
          },
          /*
           * An Enter that belongs to an IME conversion. Returning false above
           * would hand it to ProseMirror's Enter, so it is stopped here
           * instead. Nothing is prevented: the browser still gives the key to
           * the conversion.
           */
          handleDOMEvents: {
            keydown: (view, event) =>
              event.key === "Enter" &&
              isImeComposing(event) &&
              emptyLineInCallout(view.state) !== null,
          },
        },
      }),
    ];
  },
});

/**
 * Build the callout node for RichTextEditor's extension list, with the host's
 * translated label and, where the host has one, its emoji and colour picker.
 */
export function createCalloutNode(options: CalloutNodeOptions): Node {
  return Callout.configure(options);
}
