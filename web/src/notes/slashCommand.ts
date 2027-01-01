import { Extension } from "@tiptap/core";
import Suggestion, { type SuggestionOptions } from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { ReactRenderer } from "@tiptap/react";
import {
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  List,
  ListOrdered,
  ListTodo,
  Lightbulb,
  Image,
  Paperclip,
  Table,
} from "lucide-react";
import {
  SlashMenu,
  type SlashMenuHandle,
  type SlashMenuItem,
} from "./SlashMenu";
import { createSuggestionPopup, type SuggestionPopup } from "./suggestionPopup";
import { insertCallout } from "./calloutEdits";
import { isImeComposing } from "@life-editor/shared";
import type { AttachmentKind, AttachmentWiring } from "./useAttachmentUpload";

/*
 * Slash-command extension (web Notes/Daily editor). Types "/" to open a block
 * picker: headings 1–4, bullet / ordered / checkbox (todo) lists, a callout, a
 * table, and the attach entries where the host has an uploader. Built on
 * TipTap's Suggestion util; the floating menu is a ReactRenderer positioned
 * against the caret rect (no tippy dependency). Labels are injected by the host
 * (i18n stays out of the shared editor); the transforms delete the typed
 * "/query" range first, then apply the block.
 */

export interface SlashMenuLabels {
  heading1: string;
  heading2: string;
  heading3: string;
  heading4: string;
  bulletList: string;
  orderedList: string;
  taskList: string;
  /** #3148 — a box with a background colour and an emoji. */
  callout: string;
  /** #1903 — a 3x3 table with a header row. */
  table: string;
  /** #1404 — the two attach entries. Hidden when the host wires no uploader. */
  image: string;
  file: string;
  /** Shown when the query matches nothing. */
  empty: string;
}

/**
 * Getter for the host's attach wiring, read at PICK time rather than captured
 * when the extension is built — same contract as itemLinkNode's
 * `getOnNavigate`, and for the same reason (the extension list is built once
 * per editor mount, so a captured prop would freeze at that render).
 *
 * Returning undefined hides the two attach entries entirely: a picker that
 * uploads nowhere is worse than an entry that is not offered.
 */
export type GetAttachmentWiring = () => AttachmentWiring | undefined;

/**
 * The attach entries' shared body: clear the typed "/query", open the picker,
 * and insert the node once the upload has landed.
 *
 * The insert is deliberately AFTER the await. A node inserted first would sit
 * in the document — and be saved by the 800ms debounce — pointing at a path
 * that does not exist yet, so a note closed mid-upload would keep a permanently
 * broken attachment. The editor is re-checked afterwards because the user can
 * switch notes while the file dialog is open, and `insertContent` on a
 * destroyed editor throws.
 */
function runAttach(
  editor: SlashCommandContext["editor"],
  range: SlashCommandContext["range"],
  wiring: AttachmentWiring,
  kind: AttachmentKind,
): void {
  editor.chain().focus().deleteRange(range).run();
  void wiring.attach(kind).then((ref) => {
    if (!ref || editor.isDestroyed) return;
    editor
      .chain()
      .focus()
      .insertContent({
        type: "attachment",
        attrs: {
          path: ref.path,
          name: ref.name,
          mime: ref.mimeType,
          size: ref.size,
        },
      })
      .run();
  });
}

/** What a slash item's `command` is handed. Named so `runAttach` can take it. */
type SlashCommandContext = Parameters<SlashMenuItem["command"]>[0];

/*
 * Exported for `web/tests/slashCommandAttach.test.ts` — same reason as
 * `slashRender` below: the live copy is buried inside a ProseMirror plugin's
 * `items()`, so the gating rule (#1404: no uploader, no attach entries) is
 * unreachable from outside without a full editor mount.
 */
/**
 * A menu row, plus the words that should find it (#1903).
 *
 * The menu matches a row's TITLE and its ID, which between them cover every
 * item that existed before the table: an id is the English word and a title is
 * the translated one. 「表」 is neither — it is what someone would actually
 * type in Japanese, and it appears in no label. `keywords` is the room for
 * that, and it stays on this side of the boundary: SlashMenu draws rows and
 * does not filter them.
 */
export type SlashItem = SlashMenuItem & { keywords?: readonly string[] };

/** The rows a query keeps. Title, id, then the extra words. */
export function filterSlashItems(
  items: SlashItem[],
  query: string,
): SlashItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (item) =>
      item.title.toLowerCase().includes(q) ||
      item.id.toLowerCase().includes(q) ||
      item.keywords?.some((word) => word.toLowerCase().includes(q)) === true,
  );
}

export function buildSlashItems(
  labels: SlashMenuLabels,
  getAttachment?: GetAttachmentWiring,
): SlashItem[] {
  const wiring = getAttachment?.();
  return [
    {
      id: "heading1",
      title: labels.heading1,
      Icon: Heading1,
      command: ({ editor, range }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 1 })
          .run(),
    },
    {
      id: "heading2",
      title: labels.heading2,
      Icon: Heading2,
      command: ({ editor, range }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 2 })
          .run(),
    },
    {
      id: "heading3",
      title: labels.heading3,
      Icon: Heading3,
      command: ({ editor, range }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 3 })
          .run(),
    },
    {
      id: "heading4",
      title: labels.heading4,
      Icon: Heading4,
      // Neither the id nor either language's label contains "h4".
      keywords: ["h4"],
      command: ({ editor, range }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .setNode("heading", { level: 4 })
          .run(),
    },
    {
      id: "bulletList",
      title: labels.bulletList,
      Icon: List,
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).toggleBulletList().run(),
    },
    {
      id: "orderedList",
      title: labels.orderedList,
      Icon: ListOrdered,
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).toggleOrderedList().run(),
    },
    {
      id: "taskList",
      title: labels.taskList,
      Icon: ListTodo,
      command: ({ editor, range }) =>
        editor.chain().focus().deleteRange(range).toggleTaskList().run(),
    },
    {
      id: "callout",
      title: labels.callout,
      Icon: Lightbulb,
      // The other names it went by before "callout" was chosen (#3148).
      keywords: ["callout", "囲み", "かこみ", "ソースブロック", "source"],
      command: ({ editor, range }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .command(({ state }) => insertCallout(state) !== null)
          .run(),
    },
    {
      /*
       * #1903 — the first thing in this editor that makes a table.
       *
       * insertTable comes from @tiptap/extension-table, which tableNodes.ts
       * has registered since #1579; the command has been there the whole time
       * with nothing calling it. It builds a header row plus two body rows and
       * leaves the caret in the first cell, which is the whole of what this
       * item needs.
       */
      id: "table",
      title: labels.table,
      Icon: Table,
      keywords: ["table", "テーブル", "表"],
      command: ({ editor, range }) =>
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run(),
    },
    // #1404 — only when the host wired an uploader (see GetAttachmentWiring).
    ...(wiring
      ? [
          {
            id: "image",
            title: labels.image,
            Icon: Image,
            command: ({ editor, range }: SlashCommandContext) =>
              runAttach(editor, range, wiring, "image"),
          },
          {
            id: "file",
            title: labels.file,
            Icon: Paperclip,
            command: ({ editor, range }: SlashCommandContext) =>
              runAttach(editor, range, wiring, "file"),
          },
        ]
      : []),
  ];
}

type SlashRender = SuggestionOptions<SlashMenuItem>["render"];

// Exported for `web/tests/suggestionImeGuard.test.ts` — same reason as
// itemLinkRender: the Escape branch is unreachable without a real editor.
export function slashRender(emptyLabel: string): SlashRender {
  return () => {
    let renderer: ReactRenderer<SlashMenuHandle> | null = null;
    let popup: SuggestionPopup | null = null;

    // Full teardown, idempotent: a second call finds both refs nulled and does
    // nothing. Called by Escape, by onExit, and by onStart before it opens.
    const destroy = () => {
      popup?.destroy();
      popup = null;
      renderer?.destroy();
      renderer = null;
    };

    return {
      onStart: (props) => {
        // Symmetry with the "[[" menu: a second onStart must never orphan the
        // previous popup on document.body. This menu's items() is synchronous
        // today, so the race cannot happen yet — which is exactly why it would
        // go unnoticed the day someone makes it async.
        destroy();
        renderer = new ReactRenderer(SlashMenu, {
          props: { ...props, emptyLabel },
          editor: props.editor,
        });
        // Same keyboard-aware placement as the "[[" menu (#471): this picker is
        // reachable on mobile too (Daily has been fully editable there), so it
        // had the identical "opens under the soft keyboard" problem.
        popup = createSuggestionPopup((maxHeight) =>
          renderer?.updateProps({ maxHeight }),
        );
        popup.el.appendChild(renderer.element);
        popup.position(props.clientRect);
      },
      onUpdate: (props) => {
        if (!renderer || !popup) return;
        renderer.updateProps({ ...props, emptyLabel });
        popup.position(props.clientRect);
      },
      onKeyDown: (props) => {
        // IME guard (rules/frontend.md §Gotchas) — Escape during a Japanese
        // conversion cancels the conversion, not the slash menu.
        if (props.event.key === "Escape" && !isImeComposing(props.event)) {
          destroy();
          // Also close the suggestion itself — tearing down the view leaves the
          // plugin active, so "/" would keep matching (and keep calling items())
          // until the query breaks on its own.
          const { view } = props;
          view.dispatch(
            view.state.tr.setMeta(slashCommandPluginKey, { exit: true }),
          );
          return true;
        }
        return renderer?.ref?.onKeyDown(props.event) ?? false;
      },
      onExit: destroy,
    };
  };
}

/**
 * Build the slash-command extension with host-injected (translated) labels.
 * Returns null-safe config: pass to the editor's extension list.
 */
// Own PluginKey — @tiptap/suggestion falls back to one SHARED default key, and
// ProseMirror throws (RangeError: keyed plugin twice) when this and the "[["
// suggestion are both registered on the same editor.
const slashCommandPluginKey = new PluginKey("slashCommand");

export function createSlashCommand(
  labels: SlashMenuLabels,
  getAttachment?: GetAttachmentWiring,
): Extension {
  return Extension.create({
    name: "slashCommand",
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashMenuItem>({
          pluginKey: slashCommandPluginKey,
          editor: this.editor,
          char: "/",
          startOfLine: false,
          command: ({ editor, range, props }) => {
            props.command({ editor, range });
          },
          items: ({ query }) => {
            // Rebuilt per keystroke on purpose: `getAttachment` is read here,
            // so an editor that gains its uploader after mount starts offering
            // the two entries without being rebuilt.
            const all = buildSlashItems(labels, getAttachment);
            return filterSlashItems(all, query);
          },
          render: slashRender(labels.empty),
        }),
      ];
    },
  });
}
