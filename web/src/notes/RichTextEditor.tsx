import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MutableRefObject,
} from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import type { Transaction } from "@tiptap/pm/state";
import {
  isHistoryTransaction,
  redoDepth,
  redoNoScroll,
  undoDepth,
  undoNoScroll,
} from "@tiptap/pm/history";
import StarterKit from "@tiptap/starter-kit";
import Bold from "@tiptap/extension-bold";
import Italic from "@tiptap/extension-italic";
import Strike from "@tiptap/extension-strike";
import Code from "@tiptap/extension-code";
import Blockquote from "@tiptap/extension-blockquote";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import TodoList from "@tiptap/extension-task-list";
import TodoItem from "@tiptap/extension-task-item";
import {
  EditorHistoryOrder,
  useMediaQuery,
  useTranslation,
  useUndoRedoOptional,
  WIDE_QUERY,
  type EditorHistory,
} from "@life-editor/shared";
import { createSlashCommand } from "./slashCommand";
import { TableControls } from "./TableControls";
import { TableGrips } from "./TableGrips";
import { createItemLinkNode } from "./itemLinkNode";
import { createItemLinkSuggestion } from "./itemLinkSuggestion";
import { createAttachmentNode } from "./attachmentNode";
import { createLinkCardNode } from "./linkCardNode";
import { createCalloutNode, type OnOpenCalloutPicker } from "./calloutNode";
import { CalloutPicker } from "./CalloutPicker";
import { glyphPickerLabels } from "../connect/glyphPickerLabels";
import { createTableNodes } from "./tableNodes";
import { createToggleNodes } from "./toggleNodes";
import { createIndentExtension, withoutDefaultIndent } from "./indentExtension";
import type { LoadItemLinkTargets } from "./useItemLinkTargets";
import type { AttachmentWiring } from "./useAttachmentUpload";
import { replaceDocument } from "./replaceDocument";
import { clipboardTextSerializer } from "./clipboardText";

/*
 * Lean web Notes rich-text editor (S3). A deliberately reduced
 * re-implementation of frontend/src/components/shared/RichTextEditor.tsx
 * — the marks/blocks Notes needs: headings (1-4), bullet/ordered/checkbox
 * (todo) lists, blockquote, inline code + code block, bold / italic /
 * strike, links. A "/" slash-command menu inserts the block types
 * (slashCommand.ts); checkbox lists also accept the "[] " input shortcut
 * (TodoList's built-in rule). A "[[" suggestion inserts `itemLink` atoms —
 * Notion/Obsidian-style wiki links to other items (itemLinkNode.ts +
 * itemLinkSuggestion.ts, gated on the `loadLinkTargets` prop; the node itself is
 * ALWAYS registered so stored `[[…]]` JSON round-trips on every surface).
 * Heavier extensions (color, highlight, bubble/context menus) are still NOT
 * ported — they land in a later S-step if needed (scope-creep guard). Tables
 * are in the schema (tableNodes.ts) so a table the MCP server wrote opens and
 * round-trips (#1579), and since #1903 the "/" menu inserts one as well. Its
 * rows and columns are edited from the grips beside it (TableGrips, #3165), or
 * on a phone from the bar above it (TableControls). Collapsible toggles are in the
 * schema for the same reason (toggleNodes.ts, #3059). Callouts were too, and
 * the "/" menu and the Notes format bar make them since #3148 (calloutNode.ts).
 *
 * Like the source, the StarterKit built-ins for the customised marks are
 * disabled and replaced by `*NoInputRules` variants so typing `**`, `*`,
 * `~~`, `` ` `` or `>` does NOT markdown-auto-convert (the Tauri app
 * relies on this; preserving it keeps note content byte-compatible).
 *
 * IME: TipTap/ProseMirror handles IME composition natively (no manual
 * keydown handlers here), so `isComposing` cannot be broken. Persistence
 * is debounced (800ms) and flushed on unmount / beforeunload so a
 * note switch never loses the last keystrokes.
 *
 * `onDraftChange` (#713) turns that persistence off for ONE caller — the todo
 * body, whose panel commits on a save button. Notes and Daily are outside Epic
 * #627 and keep auto-saving, so the switch is a prop rather than a change of
 * default.
 */

const BoldNoInputRules = Bold.extend({
  addInputRules() {
    return [];
  },
});
const ItalicNoInputRules = Italic.extend({
  addInputRules() {
    return [];
  },
});
const StrikeNoInputRules = Strike.extend({
  addInputRules() {
    return [];
  },
});
const CodeNoInputRules = Code.extend({
  addInputRules() {
    return [];
  },
});
const BlockquoteNoInputRules = Blockquote.extend({
  addInputRules() {
    return [];
  },
});

/*
 * The task-list checkbox reports its own state (#1523).
 *
 * TipTap builds a real <input type="checkbox"> for a task item, so assistive
 * tech already reads it as a checkbox — that much is native. What it does NOT
 * carry is the pair of attributes every OTHER todo checkbox in the app carries:
 * <TodoStatusCheckbox> is a <button role="checkbox" aria-checked>, because a
 * button has no checked state of its own. The Mobile audit compared the two by
 * reading those attributes and found the note body's box had neither, which
 * made the same todo look like two different kinds of control depending on the
 * screen it was met on.
 *
 * Stamping them on the native input is redundant for a screen reader (they say
 * exactly what the element already says) and is what makes the app's todo
 * checkboxes one family to anything that inspects them. The only real risk of
 * a duplicated state is drift, so it is written from `box.checked` at both
 * points TipTap touches that property — the change the user makes, and the
 * `update` a document change brings back — never from a copy kept here.
 */
const TodoItemWithCheckboxRole = TodoItem.extend({
  addNodeView() {
    // TaskItem's own node view, which builds the <label><input> pair. Present
    // in every version that has shipped one; the fallback below only keeps the
    // types honest.
    const buildTaskItem = this.parent?.();
    return (props) => {
      const view = buildTaskItem?.(props);
      if (!view) return { dom: document.createElement("li") };

      const box = (view.dom as HTMLElement).querySelector?.(
        'input[type="checkbox"]',
      ) as HTMLInputElement | null;
      const stamp = () => {
        if (!box) return;
        box.setAttribute("role", "checkbox");
        box.setAttribute("aria-checked", box.checked ? "true" : "false");
      };
      stamp();
      // Registered after TipTap's own change listener, so `checked` already
      // holds the value the press landed on by the time this runs.
      box?.addEventListener("change", stamp);

      const { update, destroy } = view;
      return {
        ...view,
        update: (...args: Parameters<NonNullable<typeof update>>) => {
          const handled = update ? update(...args) : true;
          stamp();
          return handled;
        },
        destroy: () => {
          box?.removeEventListener("change", stamp);
          destroy?.();
        },
      };
    };
  },
});

/**
 * How the editor's changes leave it — exactly one of the two (#713).
 *
 * `onUpdate` is the original and still the default everywhere: persist on an
 * 800ms debounce, flushed on unmount and on tab close.
 *
 * `onDraftChange` reports every change instead of persisting it. It switches
 * this editor to DRAFT mode — no debounce, no unmount / beforeunload flush,
 * `onUpdate` never called — for a host that commits from its own save button.
 * Opt-in per call rather than a change of default, because Notes and Daily are
 * deliberately outside Epic #627 and keep auto-saving. Nothing else about the
 * editor differs between the two modes.
 *
 * A union rather than two optionals: an editor wired to NEITHER would type its
 * user's work into a component that quietly throws it away, and that is a
 * mistake worth catching at build time instead of in the UI.
 */
type RichTextEditorPersistence =
  | { onUpdate: (content: string) => void; onDraftChange?: never }
  | { onUpdate?: never; onDraftChange: (content: string) => void };

interface RichTextEditorBaseProps {
  noteId: string;
  initialContent?: string;
  editable?: boolean;
  /** Empty-doc hint. Omitted → the translated note-body wording. */
  placeholder?: string;
  /**
   * A hint drawn on the empty top-level paragraph that holds the caret, in
   * place of `placeholder` (#3169). Only the Notes body passes it: Daily, the
   * template editor, Briefing and the todo body keep their empty-doc
   * placeholder. Never inside a list, a table or any other container, and
   * never on a read-only body (the Placeholder extension's
   * `showOnlyWhenEditable`). Read once per Editor instance, like
   * `placeholder`.
   */
  currentLineHint?: string;
  /**
   * Tab lowers the caret's paragraph or heading one step, Shift+Tab and
   * Backspace at the line start raise it (#3164, indentExtension.ts). Only the
   * Notes body passes it: Daily, the template editor, Briefing and the todo
   * body keep the schema and the Tab they had. Read once per Editor instance,
   * like `currentLineHint`.
   */
  indentLines?: boolean;
  /** Container chrome override (the Daily card supplies its own fill/scroll). */
  className?: string;
  /** Enable the "/" slash-command block menu (default: true). */
  slashMenu?: boolean;
  /**
   * Put the caret at the END of the document on mount (default: false).
   *
   * For a host that mounts this editor IN RESPONSE to a gesture — Briefing's
   * evening reflection swaps a preview for the editor when the user presses it
   * (#1115) — an unfocused editor is indistinguishable from the preview it
   * replaced, so the press reads as dead and the next keystroke goes nowhere.
   * Off by default: Notes, Daily and the todo detail mount the editor as part
   * of opening a screen, where stealing focus would fight the user.
   *
   * The end of the document, not the pressed position: mapping a click
   * coordinate back to a document position needs `posAtCoords`, and jsdom has
   * no layout, so that path cannot be tested here at all (#475 is what happens
   * when it rots unnoticed).
   *
   * Applied once per Editor instance, from `onCreate` below — see it for why
   * not TipTap's own `autofocus` option.
   */
  autoFocus?: boolean;
  /**
   * Loader for the "[[" link autocomplete pool (`useItemLinkTargets`). Presence
   * enables the suggestion + click navigation; `undefined` leaves both off (the
   * itemLink node is still registered so stored links round-trip). It is a
   * loader rather than an array because the pool is fetched on the first "[["
   * instead of on every sync bump (#430).
   */
  loadLinkTargets?: LoadItemLinkTargets;
  /** Navigate to a resolved link's target (section switch + item select). */
  onNavigateToItem?: (target: { id: string; role: string }) => void;
  /** A resolved link was inserted — the host upserts the item_links edge. */
  onResolvedLinkInserted?: (targetId: string) => void;
  /** Create a note for `label` from the "[[" menu; returns its id or null. */
  onCreateNoteForLink?: (label: string) => Promise<{ id: string } | null>;
  /**
   * "The document just changed" — raised on the keystroke, not on the save
   * (#1822).
   *
   * `onUpdate` is debounced by 800ms, so between a keystroke and that timer a
   * host has no way to know anything is pending: Briefing's 夕刊 caption read
   * the last EMITTED body, which is still the stored one, and answered
   *「Saved」to text that was not saved yet. This fires synchronously beside the
   * debounce and lets the host say「Unsaved」for that window.
   *
   * It reports and nothing else — it never persists, and it is silent in draft
   * mode, where every change already reaches the host through `onDraftChange`.
   */
  onDirty?: () => void;
  /**
   * Image / file embedding (#1404) — `useAttachmentUpload(dataService)`.
   *
   * Presence adds the two attach entries to the "/" menu and lets stored
   * attachment nodes resolve their signed URLs. Absence leaves both off: the
   * node stays REGISTERED either way (the schema must always know it, same as
   * itemLink) and draws its unavailable state, so a note authored with an
   * image still opens on a surface that has not wired this.
   */
  attachments?: AttachmentWiring;
  /**
   * Switch the open document to a body that came from elsewhere (#2057) — the
   * note was written by MCP or another device while it was open. Applied once
   * per `seq`, as a minimal block-level change that keeps the caret and the
   * Undo history and never reports itself as an edit (see replaceDocument).
   * Unforced, it is re-checked when it would apply: if anything was typed
   * since the host decided (`canApply` false, or keystrokes waiting on the
   * save debounce), it is NOT applied and `onSettled(false)` says so. Forced
   * (`force`), it applies and drops those keystrokes.
   */
  replaceContent?: {
    content: string;
    seq: number;
    force?: boolean;
    canApply?: () => boolean;
    onSettled?: (applied: boolean) => void;
  } | null;
  /**
   * Filled with a reader for the editor's current body — keystrokes inside
   * the debounce window included (#2057). A host settling a conflict needs
   * the text on screen, not the last body that reached `onUpdate`.
   */
  contentReaderRef?: MutableRefObject<(() => string | null) | null>;
  /**
   * Hand this editor to the host, for controls drawn OUTSIDE it (#2060 — the
   * note body's formatting bar sits in the detail's sticky header, not in this
   * component's box). Called with the editor once it exists and with null when
   * it goes away (note switch / unmount), so the host never keeps a destroyed
   * instance. Omitted everywhere but the Notes body.
   */
  onEditorChange?: (editor: Editor | null) => void;
}

export type RichTextEditorProps = RichTextEditorBaseProps &
  RichTextEditorPersistence;

function tryParseJSON(str: string): Record<string, unknown> | string {
  try {
    return JSON.parse(str);
  } catch {
    return str;
  }
}

export function RichTextEditor({
  noteId,
  initialContent,
  onUpdate,
  onDraftChange,
  editable = true,
  placeholder,
  currentLineHint,
  indentLines = false,
  className = "rounded-md border border-lumen-border bg-lumen-bg p-3",
  slashMenu = true,
  autoFocus = false,
  loadLinkTargets,
  onNavigateToItem,
  onResolvedLinkInserted,
  onCreateNoteForLink,
  onDirty,
  attachments,
  replaceContent,
  contentReaderRef,
  onEditorChange,
}: RichTextEditorProps) {
  const { t } = useTranslation();
  const debounceRef = useRef<number | null>(null);
  const onUpdateRef = useRef(onUpdate);
  const onDirtyRef = useRef(onDirty);
  const onDraftChangeRef = useRef(onDraftChange);
  const latestContentRef = useRef<string | null>(null);

  // The editor is rebuilt only on [noteId] (below), so link wiring is read
  // through refs kept fresh every render — capturing the values directly would
  // freeze the candidate pool + callbacks at mount (stale on every re-render).
  const loadLinkTargetsRef = useRef<LoadItemLinkTargets | undefined>(
    loadLinkTargets,
  );
  const onResolvedInsertedRef = useRef(onResolvedLinkInserted);
  const onCreateNoteRef = useRef(onCreateNoteForLink);
  const onNavigateRef = useRef(onNavigateToItem);
  const attachmentsRef = useRef(attachments);
  const onOpenCalloutRef = useRef<OnOpenCalloutPicker | undefined>(undefined);
  const autoFocusRef = useRef(autoFocus);
  const linkEnabled = loadLinkTargets !== undefined;

  useEffect(() => {
    onUpdateRef.current = onUpdate;
    onDirtyRef.current = onDirty;
    onDraftChangeRef.current = onDraftChange;
    autoFocusRef.current = autoFocus;
    loadLinkTargetsRef.current = loadLinkTargets;
    onResolvedInsertedRef.current = onResolvedLinkInserted;
    onCreateNoteRef.current = onCreateNoteForLink;
    onNavigateRef.current = onNavigateToItem;
    attachmentsRef.current = attachments;
  });

  // Stable getters over the refs above. Wrapping them in useCallback (rather
  // than inlining `() => ref.current` in the extension list) keeps the ref read
  // out of the render path — the extensions, built once per [noteId], call
  // these later to reach the latest closures without the pool going stale.
  const loadTargets = useCallback<LoadItemLinkTargets>(
    (options) => loadLinkTargetsRef.current?.(options) ?? Promise.resolve([]),
    [],
  );
  const getOnResolvedInserted = useCallback(
    () => onResolvedInsertedRef.current,
    [],
  );
  const getCreateNote = useCallback(() => onCreateNoteRef.current, []);
  const getOnNavigate = useCallback(() => onNavigateRef.current, []);
  const getAttachments = useCallback(() => attachmentsRef.current, []);
  const getOnOpenCallout = useCallback(() => onOpenCalloutRef.current, []);
  // Read through the same getter the slash menu uses, so a node drawn after
  // the host wired its uploader picks it up without an editor rebuild.
  const resolveAttachmentUrl = useCallback(
    () => attachmentsRef.current?.resolveUrl,
    [],
  );

  const flushPending = () => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (latestContentRef.current !== null) {
      onUpdateRef.current?.(latestContentRef.current);
      latestContentRef.current = null;
    }
  };
  // Draft mode never parks anything in latestContentRef, so both flushes above
  // are already no-ops there — the "do not write on unmount" half of #713 needs
  // no branch of its own.

  // Flush on unmount (note switch).
  useEffect(() => {
    // flushPending only touches refs (stable for the component lifetime),
    // so an empty dep array is correct here.
    return () => {
      flushPending();
    };
  }, []);

  // Flush on tab/window close.
  useEffect(() => {
    const handler = () => flushPending();
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          bold: false,
          italic: false,
          strike: false,
          code: false,
          blockquote: false,
          link: false,
          dropcursor: { color: "var(--color-accent)", width: 2 },
        }),
        BoldNoInputRules,
        ItalicNoInputRules,
        StrikeNoInputRules,
        CodeNoInputRules,
        BlockquoteNoInputRules,
        Link.configure({
          openOnClick: false,
          protocols: ["http", "https", "mailto"],
          defaultProtocol: "https",
        }),
        // The fallback is translated, not a hardcoded English string: a call
        // site that passes nothing (the Kanban todo body) used to print
        // "Write your note…" on a Japanese screen (#680).
        // #3169: the line hint relies on the extension's defaults, spelled out
        // here so a change of default cannot move it — `showOnlyCurrent` puts
        // it on the caret's block only, and `includeChildren: false` keeps it
        // out of lists, tables, callouts and toggles. Headings and code blocks
        // are top-level textblocks too, so the paragraph test is ours.
        Placeholder.configure({
          placeholder:
            currentLineHint !== undefined
              ? ({ node }) =>
                  node.type.name === "paragraph" ? currentLineHint : ""
              : (placeholder ?? t("materials.notes.bodyPlaceholder")),
          showOnlyCurrent: true,
          includeChildren: false,
        }),
        // Checkbox lists — the built-in input rule turns a leading "[] " (or
        // "[x] ") into a todo item; nested items allow indented sub-todos.
        TodoList,
        TodoItemWithCheckboxRole.configure({ nested: true }),
        // "/" slash-command block menu (headings + lists). Labels reuse the
        // turn-into catalog so the picker matches the rest of the app.
        ...(slashMenu
          ? [
              createSlashCommand(
                {
                  heading1: t("blockMenu.turnIntoItems.heading1"),
                  heading2: t("blockMenu.turnIntoItems.heading2"),
                  heading3: t("blockMenu.turnIntoItems.heading3"),
                  heading4: t("blockMenu.turnIntoItems.heading4"),
                  bulletList: t("blockMenu.turnIntoItems.bulletList"),
                  orderedList: t("blockMenu.turnIntoItems.orderedList"),
                  taskList: t("blockMenu.turnIntoItems.taskList"),
                  callout: t("blockMenu.turnIntoItems.callout"),
                  table: t("blockMenu.turnIntoItems.table"),
                  image: t("attachment.insertImage"),
                  file: t("attachment.insertFile"),
                  empty: t("blockMenu.noMatch"),
                },
                // eslint-disable-next-line react-hooks/refs
                getAttachments,
              ),
            ]
          : []),
        // itemLink atom — ALWAYS registered so stored `[[…]]` JSON round-trips
        // on every surface (schema must know the node even where the "[["
        // suggestion is off). Click navigation reads the host callback through
        // the ref getter, like the other link wiring below (#475 — a directly
        // captured prop froze at whatever the host passed on the mount render).
        // react-hooks/refs cannot see that TipTap only stores the getter and
        // calls it from a click handler; the identical getters below escape the
        // rule only because they sit behind a conditional spread.
        // eslint-disable-next-line react-hooks/refs
        createItemLinkNode({
          getOnNavigate,
        }),
        // attachment atom — registered unconditionally for the same reason as
        // itemLink above: a note authored with an image must open without a
        // schema error on a surface that wires no uploader (#1404).
        // eslint-disable-next-line react-hooks/refs
        createAttachmentNode({
          getResolveUrl: resolveAttachmentUrl,
          labels: {
            unavailable: t("attachment.unavailable"),
            download: t("attachment.download"),
            remove: t("attachment.remove"),
            resize: t("attachment.resize"),
          },
        }),
        // callout container — registered unconditionally for the same reason
        // as the two atoms above. The MCP server writes callouts too (a
        // `> [!NOTE]` line in any markdown-taking tool), and a schema without
        // the node fails the whole document, which was then autosaved away as
        // blank (#1521). Since #3148 the "/" menu and the format bar make them.
        // eslint-disable-next-line react-hooks/refs
        createCalloutNode({
          getOnOpenPicker: getOnOpenCallout,
          labels: { openPicker: t("materials.notes.callout.openPicker") },
        }),
        // linkCard atom — registered unconditionally for the same reason as
        // the nodes above (#1607): a URL pasted or typed on a line of its own
        // becomes one, which is exactly why every other surface has to know it.
        createLinkCardNode({
          labels: {
            open: t("linkCard.open"),
            remove: t("linkCard.remove"),
          },
        }),
        // table container + row / header cell / cell — registered
        // unconditionally for the same reason as callout above, and for the
        // same failure: the MCP server writes tables (`generate_content` until
        // #3044, a GFM `| a | b |` table in markdown since then), the schema
        // did not know the four nodes, so the whole document failed the check
        // and was autosaved away as blank (#1579). Since #1903 the "/" menu
        // makes one too, and the two arrive in the same shape.
        ...createTableNodes({
          labels: {
            name: t("materials.notes.tableControls.nameLabel"),
            namePlaceholder: t("materials.notes.tableControls.namePlaceholder"),
            addRow: t("materials.notes.tableGrips.addRow"),
            addColumn: t("materials.notes.tableGrips.addColumn"),
          },
        }),
        // toggle container + summary + content — registered unconditionally
        // for the same failure as callout and table above: the MCP server
        // writes toggles (a `<details>` block in markdown) and a schema that
        // did not know the three nodes autosaved the whole note away as blank
        // (#3059). Nothing in the editor creates one yet.
        ...createToggleNodes({
          labels: { untitled: t("materials.notes.toggle.untitled") },
        }),
        ...(indentLines ? [createIndentExtension()] : []),
        // "[[" wiki-link autocomplete — gated on the loadLinkTargets prop. The
        // loader + callbacks are read through refs so they never go stale.
        ...(linkEnabled
          ? [
              createItemLinkSuggestion({
                loadTargets,
                getOnResolvedInserted,
                getCreateNote,
                labels: {
                  empty: t("itemLink.empty"),
                  create: (query) => t("itemLink.createNote", { query }),
                  roleNote: t("itemLink.roleNote"),
                  roleDaily: t("itemLink.roleDaily"),
                  roleTodo: t("itemLink.roleTodo"),
                  search: t("itemLink.search"),
                },
              }),
            ]
          : []),
      ],
      editable,
      content: initialContent ? tryParseJSON(initialContent) : undefined,
      enableContentCheck: true,
      onContentError: ({ error }) => {
        console.warn(
          "[web RichTextEditor] TipTap content schema error",
          error,
          {
            noteId,
          },
        );
      },
      onUpdate: ({ editor }) => {
        const json = JSON.stringify(withoutDefaultIndent(editor.getJSON()));
        // #713: draft mode reports and stops. Read through the ref because the
        // editor is built once per [noteId] — a directly captured prop would
        // freeze at mount, which is the #475 shape.
        if (onDraftChangeRef.current) {
          onDraftChangeRef.current(json);
          return;
        }
        // Before the debounce is armed, so the host can report the pending
        // window rather than the last landed write (#1822).
        onDirtyRef.current?.();
        if (debounceRef.current) {
          clearTimeout(debounceRef.current);
        }
        latestContentRef.current = json;
        debounceRef.current = window.setTimeout(() => {
          onUpdateRef.current?.(json);
          latestContentRef.current = null;
          debounceRef.current = null;
        }, 800);
      },
      onCreate: ({ editor: created }) => {
        /*
         * #1115's focus, and NOT through TipTap's own `autofocus` option.
         *
         * `scrollIntoView: false`, because the only host that asks for focus
         * does so on a press of the very block being replaced — it is already
         * on screen, and a scroll can only move the page out from under the
         * user. It is also what makes this testable: the scroll runs
         * ProseMirror's `coordsAtPos` -> `getClientRects`, which jsdom does
         * not implement, and it throws from a setTimeout after the test has
         * already finished (rules/frontend.md §テスト環境の制約).
         *
         * `onCreate` rather than an effect, because `editor.commands` reads
         * through the ProseMirror view and the view does not exist yet at the
         * first effect that sees a non-null editor. Through the ref rather
         * than the prop, because this config is built once per [noteId].
         */
        if (autoFocusRef.current) {
          created.commands.focus("end", { scrollIntoView: false });
        }
      },
      editorProps: {
        attributes: { class: "note-editor-content outline-none" },
        // Text-only targets get the list markers too (#3147).
        clipboardTextSerializer,
      },
    },
    [noteId],
  );

  /*
   * #1690 / #2141 — offer this editor's history to the header while the body
   * is on screen.
   *
   * Ctrl+Z inside a body already goes to TipTap (useGlobalShortcuts hands
   * bare-field keystrokes to the field), but the header buttons only ever
   * drove the app stack — so the two controls reversed different things, and
   * pressing Undo while writing could move a schedule block on another
   * screen. #1690 offered the history on focus and took it back on blur; that
   * left the buttons dead the moment a phone's keyboard closed (#2141). The
   * offer now lasts from mount to unmount, and the provider decides per press:
   * a focused body is driven alone, an unfocused one competes with the app
   * stack by which step is newer (D-20261008-main-3).
   *
   * Offered again on focus so that with two bodies on screen the one touched
   * last wins. Withdrawn only if still current, for the same reason.
   *
   * The stamps that make "newer" comparable are kept here, on every
   * transaction, BEFORE the subscribers hear about it — they read the stamps.
   *
   * Optional context: a standalone mount or a test without the Provider is a
   * no-op, like every other consumer here.
   */
  const undoRedo = useUndoRedoOptional();
  const setEditorHistory = undoRedo?.setEditorHistory;
  const withdrawEditorHistory = undoRedo?.withdrawEditorHistory;
  useEffect(() => {
    if (!editor || !setEditorHistory || !withdrawEditorHistory) return;
    const order = new EditorHistoryOrder(
      undoDepth(editor.state),
      redoDepth(editor.state),
    );
    const listeners = new Set<() => void>();
    const notify = () => listeners.forEach((l) => l());
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      order.observe(
        undoDepth(editor.state),
        redoDepth(editor.state),
        isHistoryTransaction(transaction)
          ? "history"
          : transaction.docChanged &&
              transaction.getMeta("addToHistory") !== false
            ? "recorded"
            : "other",
      );
      notify();
    };
    /*
     * From a focused body, the old path: focus stays where it is. From a
     * blurred one, the NoScroll commands straight onto the view — no focus()
     * (a phone would reopen its keyboard) and no scroll to a selection the
     * user is not looking at.
     */
    const history: EditorHistory = {
      undo: () => {
        if (editor.isFocused) editor.chain().focus().undo().run();
        else undoNoScroll(editor.state, editor.view.dispatch);
      },
      redo: () => {
        if (editor.isFocused) editor.chain().focus().redo().run();
        else redoNoScroll(editor.state, editor.view.dispatch);
      },
      canUndo: () => editor.can().undo(),
      canRedo: () => editor.can().redo(),
      isFocused: () => editor.isFocused,
      undoSeq: () => order.undoSeq(),
      redoSeq: () => order.redoSeq(),
      subscribe: (onChange) => {
        listeners.add(onChange);
        return () => {
          listeners.delete(onChange);
        };
      },
    };
    const onFocus = () => {
      setEditorHistory(history);
      notify();
    };
    editor.on("transaction", onTransaction);
    editor.on("focus", onFocus);
    editor.on("blur", notify);
    setEditorHistory(history);
    return () => {
      editor.off("transaction", onTransaction);
      editor.off("focus", onFocus);
      editor.off("blur", notify);
      withdrawEditorHistory(history);
    };
  }, [editor, setEditorHistory, withdrawEditorHistory]);

  // #2057 — the host reads the live body through this when it has to decide
  // between the user's text and a version from elsewhere.
  useEffect(() => {
    if (!contentReaderRef) return;
    contentReaderRef.current = editor
      ? () =>
          editor.isDestroyed
            ? null
            : JSON.stringify(withoutDefaultIndent(editor.getJSON()))
      : null;
    return () => {
      contentReaderRef.current = null;
    };
  }, [editor, contentReaderRef]);

  /*
   * #2057 — a body from elsewhere. Held while an IME composition is open: a
   * transaction under a composition cuts the candidate the user is choosing.
   *
   * The host decided to send it when nothing was pending, but that decision
   * is only true for the moment it was made. Typing can land in between — the
   * composition that was open is the common case, since committing it IS a
   * document change — and applying anyway would replace the user's text and
   * leave the save debounce writing a body built on the old version. So an
   * unforced replacement re-checks at the moment it would apply and, if
   * anything was typed, reports back instead (`onSettled(false)`); the host
   * turns that into a conflict. A forced one (the user picked a body) applies
   * and drops the pending keystrokes, which the host has already read.
   */
  const appliedSeqRef = useRef(0);
  useEffect(() => {
    if (!editor || !replaceContent) return;
    if (replaceContent.seq === appliedSeqRef.current) return;
    appliedSeqRef.current = replaceContent.seq;
    const { content, force = false, canApply, onSettled } = replaceContent;
    // Every replacement is answered exactly once — applied, refused, or
    // dropped by the cleanup below — so the host is never left waiting.
    let settled = false;
    const settle = (applied: boolean) => {
      if (settled) return;
      settled = true;
      onSettled?.(applied);
    };
    const dom = editor.view.dom;
    let timer: number | null = null;
    const onEnd = () => {
      dom.removeEventListener("compositionend", onEnd);
      // After ProseMirror has read the composed text into the document.
      timer = window.setTimeout(apply, 0);
    };
    function apply() {
      timer = null;
      if (editor === null || editor.isDestroyed) {
        settle(false);
        return;
      }
      // An IME can open the next composition right after committing one.
      if (editor.view.composing) {
        dom.addEventListener("compositionend", onEnd);
        return;
      }
      const typedSince =
        latestContentRef.current !== null || (canApply ? !canApply() : false);
      if (!force && typedSince) {
        settle(false);
        return;
      }
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      latestContentRef.current = null;
      replaceDocument(editor, content);
      settle(true);
    }
    apply();
    return () => {
      dom.removeEventListener("compositionend", onEnd);
      if (timer !== null) window.clearTimeout(timer);
      // Replaced by a newer one (a choice in the banner) or unmounted while
      // still held: it never went in.
      settle(false);
    };
  }, [editor, replaceContent]);

  useEffect(() => {
    // `emitUpdate: false`. TipTap's setEditable fires an `update` by default,
    // and this effect runs once on mount with the SAME value useEditor was
    // already built with — so every open reported a change nobody made. Under
    // auto-save that only cost a redundant write of identical content (and the
    // `updated_at` bump the sync cursor reads from it); under #713's draft mode
    // it would light the save button up before the user had typed anything.
    // Toggling editability is not a content change either way.
    if (editor) editor.setEditable(editable, false);
  }, [editor, editable]);

  // #2060 — offer the instance to a host-drawn toolbar. Through a ref so a
  // host passing an inline callback does not re-announce on every render; the
  // cleanup takes it back before the next instance (or none) is announced.
  const onEditorChangeRef = useRef(onEditorChange);
  useEffect(() => {
    onEditorChangeRef.current = onEditorChange;
  });
  useEffect(() => {
    if (!editor) return;
    onEditorChangeRef.current?.(editor);
    return () => onEditorChangeRef.current?.(null);
  }, [editor]);

  /*
   * #3148: the box a callout's emoji opens, for one editor and while the body
   * can be edited. `id` tells two openings apart, so that going straight from
   * one callout to another starts afresh at the other's position.
   */
  const [calloutBox, setCalloutBox] = useState<{
    id: number;
    editor: Editor;
    pos: number;
    anchor: HTMLElement;
  } | null>(null);
  if (calloutBox && (calloutBox.editor !== editor || !editable)) {
    // Another note, or a locked one: this box must not come back with it.
    setCalloutBox(null);
  }
  const closeCalloutBox = useCallback(() => {
    setCalloutBox(null);
    // A frame later, so that a press which closed the box has put the focus
    // where it goes first. Only a focus left loose on the page is ours to move.
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active !== null && active !== document.body) return;
      if (!editor || editor.isDestroyed || !editor.isEditable) return;
      editor.view.focus();
    });
  }, [editor]);
  useEffect(() => {
    onOpenCalloutRef.current = ({ pos, anchor }) => {
      if (!editor) return;
      if (calloutBox?.anchor === anchor) closeCalloutBox();
      else
        setCalloutBox({ id: (calloutBox?.id ?? 0) + 1, editor, pos, anchor });
    };
  });

  // #3165: a table is edited from grips that show under the mouse, so they
  // need a pointer that can rest on a cell as well as the room beside it. A
  // phone, and a tablet however wide, keeps the bar.
  const isWide = useMediaQuery(WIDE_QUERY, true);
  const canHover = useMediaQuery("(hover: hover)", true);
  const tableGrips = isWide && canHover;

  return (
    <div
      className={`note-editor ${currentLineHint !== undefined ? "note-editor--line-hint " : ""}${tableGrips ? "note-editor--table-grips " : ""}${className}`}
    >
      {/* #1903 — draws itself only while the caret is inside a table, and
          never on a read-only surface. */}
      {!tableGrips && (
        <TableControls
          editor={editor}
          labels={{
            label: t("materials.notes.tableControls.label"),
            rowGroup: t("materials.notes.tableControls.rowGroup"),
            columnGroup: t("materials.notes.tableControls.columnGroup"),
            addRowAbove: t("materials.notes.tableControls.addRowAbove"),
            addRow: t("materials.notes.tableControls.addRow"),
            addColumnLeft: t("materials.notes.tableControls.addColumnLeft"),
            addColumn: t("materials.notes.tableControls.addColumn"),
            deleteRow: t("materials.notes.tableControls.deleteRow"),
            deleteColumn: t("materials.notes.tableControls.deleteColumn"),
            deleteTable: t("materials.notes.tableControls.deleteTable"),
            addAbove: t("materials.notes.tableControls.addAbove"),
            addBelow: t("materials.notes.tableControls.addBelow"),
            addLeft: t("materials.notes.tableControls.addLeft"),
            addRight: t("materials.notes.tableControls.addRight"),
            remove: t("materials.notes.tableControls.remove"),
            nameLabel: t("materials.notes.tableControls.nameLabel"),
            namePlaceholder: t("materials.notes.tableControls.namePlaceholder"),
          }}
        />
      )}
      <EditorContent editor={editor} />
      {/* After the body: its box is measured once the body is in the page. */}
      {tableGrips && editable && (
        <TableGrips
          editor={editor}
          labels={{
            rowGrip: t("materials.notes.tableGrips.rowGrip"),
            rowGripHint: t("materials.notes.tableGrips.rowGripHint"),
            columnGrip: t("materials.notes.tableGrips.columnGrip"),
            columnGripHint: t("materials.notes.tableGrips.columnGripHint"),
            tableGrip: t("materials.notes.tableGrips.tableGrip"),
            tableGripHint: t("materials.notes.tableGrips.tableGripHint"),
            rowMenu: t("materials.notes.tableControls.rowGroup"),
            columnMenu: t("materials.notes.tableControls.columnGroup"),
            tableMenu: t("materials.notes.tableGrips.tableMenu"),
            insertRowAbove: t("materials.notes.tableGrips.insertRowAbove"),
            insertRowBelow: t("materials.notes.tableGrips.insertRowBelow"),
            duplicateRow: t("materials.notes.tableGrips.duplicateRow"),
            clearRow: t("materials.notes.tableGrips.clearRow"),
            deleteRow: t("materials.notes.tableControls.deleteRow"),
            columnName: t("materials.notes.tableGrips.columnName"),
            sortAscending: t("materials.notes.tableGrips.sortAscending"),
            sortDescending: t("materials.notes.tableGrips.sortDescending"),
            insertColumnLeft: t("materials.notes.tableGrips.insertColumnLeft"),
            insertColumnRight: t(
              "materials.notes.tableGrips.insertColumnRight",
            ),
            duplicateColumn: t("materials.notes.tableGrips.duplicateColumn"),
            deleteColumn: t("materials.notes.tableControls.deleteColumn"),
            addRow: t("materials.notes.tableGrips.addRow"),
            addColumn: t("materials.notes.tableGrips.addColumn"),
            duplicateTable: t("materials.notes.tableGrips.duplicateTable"),
            deleteTable: t("materials.notes.tableControls.deleteTable"),
            lastRow: t("materials.notes.tableGrips.lastRow"),
            lastColumn: t("materials.notes.tableGrips.lastColumn"),
            mergedCells: t("materials.notes.tableGrips.mergedCells"),
          }}
        />
      )}
      {calloutBox && (
        <CalloutPicker
          key={calloutBox.id}
          editor={calloutBox.editor}
          pos={calloutBox.pos}
          onClose={closeCalloutBox}
          labels={{
            title: t("materials.notes.callout.title"),
            close: t("materials.notes.callout.close"),
            emoji: t("materials.notes.callout.emoji"),
            moreEmoji: t("materials.notes.callout.moreEmoji"),
            noEmoji: t("materials.notes.callout.noEmoji"),
            color: t("materials.notes.callout.color"),
            colors: {
              default: t("materials.notes.callout.colors.default"),
              blue: t("materials.notes.callout.colors.blue"),
              green: t("materials.notes.callout.colors.green"),
              yellow: t("materials.notes.callout.colors.yellow"),
              red: t("materials.notes.callout.colors.red"),
              purple: t("materials.notes.callout.colors.purple"),
            },
            unwrap: t("materials.notes.callout.unwrap"),
            delete: t("materials.notes.callout.delete"),
            // The shared panel's words are for a tag, which has icons too.
            glyph: {
              ...glyphPickerLabels(t),
              title: t("materials.notes.callout.emoji"),
              close: t("materials.notes.callout.closeEmoji"),
              clear: t("materials.notes.callout.noEmoji"),
            },
          }}
        />
      )}
    </div>
  );
}
