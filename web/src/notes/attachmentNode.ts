import { Node, mergeAttributes } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  ATTACHMENT_NODE_TYPE,
  isEmbeddableImage,
  formatAttachmentSize,
} from "@life-editor/shared";

/*
 * attachment — block atom node for an embedded image or an attached file
 * (#1404, web Notes editor).
 *
 *   attrs.path  object key in the private `attachments` Storage bucket
 *   attrs.name  the file's original name (the chip's label, the img's alt)
 *   attrs.mime  MIME type — decides image embed vs download chip
 *   attrs.size  bytes, for the chip's caption
 *   attrs.width the image's drawn width in CSS px, or null for "as large as
 *               the picture and the column allow" (#3171)
 *
 * THE DOCUMENT STORES A PATH, NEVER A URL. The bucket is private, so a URL
 * for one of these objects is signed and expires within the hour
 * (ATTACHMENT_URL_TTL_SECONDS). Writing one into the note would mean choosing
 * between a note whose pictures break overnight and a bucket that is public
 * forever. The path is durable, so the node resolves a fresh URL each time it
 * is drawn — which is what `addNodeView` below is for.
 *
 * REGISTERED UNCONDITIONALLY, like itemLink and for the same reason: a note
 * authored with an image has to open without a schema error on every surface,
 * including the ones that pass no resolver. Those draw the node's fallback
 * (the file name, unlinked) rather than failing to load the document.
 *
 * WHY A PLAIN NODEVIEW AND NOT ReactNodeViewRenderer: this needs one async
 * assignment to `img.src` and nothing else — no state, no hooks, no React
 * children. itemLinkNode next door is plain DOM too, so the editor keeps a
 * single idiom for its custom nodes.
 *
 * lumen-* only — the visual treatment lives in web/src/index.css.
 */

/** Resolve a signed, time-limited URL for a stored object. */
export type ResolveAttachmentUrl = (path: string) => Promise<string>;

export interface AttachmentLabels {
  /** Shown in place of the image / link when no URL could be resolved. */
  unavailable: string;
  /** Accessible name for the file chip's download link. */
  download: string;
  /** Accessible name for the file chip's delete button (#1606). */
  remove: string;
  /**
   * Accessible name for the image's keyboard resize handle (#3171). Optional
   * so a host that passes no translation still gets a named control.
   */
  resize?: string;
}

/*
 * Image width (#3171). Pure, so the arithmetic is testable where there is no
 * layout: jsdom reports 0 for every box, which is why the drag itself is
 * checked in a real browser and only these numbers are pinned in tests.
 */

/** Narrowest an image can be dragged or stepped to, in CSS px. */
export const ATTACHMENT_MIN_WIDTH = 64;
/** One arrow-key press on the resize handle; Shift takes the big step. */
export const ATTACHMENT_WIDTH_STEP = 16;
export const ATTACHMENT_WIDTH_BIG_STEP = 64;

export type AttachmentHandleSide = "left" | "right";

/**
 * The stored width, read defensively: the attribute arrives from JSON the MCP
 * server or an old client may have written, so anything that is not a
 * positive finite number means "no width" rather than a broken image.
 */
export function normalizeAttachmentWidth(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

/**
 * Clamp a candidate width between the floor and the column. `maxWidth` is the
 * body column as measured at the time; a non-positive one means nothing was
 * measured (no layout yet), and CSS `max-width: 100%` stays the ceiling.
 */
export function clampAttachmentWidth(width: number, maxWidth: number): number {
  const ceiling = maxWidth > 0 ? maxWidth : Number.POSITIVE_INFINITY;
  // A column narrower than the floor wins over the floor: the image must
  // never be wider than the body it sits in.
  return Math.round(Math.min(ceiling, Math.max(ATTACHMENT_MIN_WIDTH, width)));
}

/**
 * The width a drag ends at. The image is left-aligned, so the right handle
 * moves with the pointer and the left one mirrors it — pulling the left edge
 * outward (a negative deltaX) is still "wider".
 */
export function dragAttachmentWidth(input: {
  startWidth: number;
  deltaX: number;
  side: AttachmentHandleSide;
  maxWidth: number;
}): number {
  const delta = input.side === "right" ? input.deltaX : -input.deltaX;
  return clampAttachmentWidth(input.startWidth + delta, input.maxWidth);
}

/**
 * The width one key press on the resize handle asks for, or null when the key
 * is not one the handle answers. ArrowRight widens and ArrowLeft narrows: the
 * handle in the Tab order is the right one, so the keys move it the way a drag
 * would.
 */
export function keyboardAttachmentWidth(input: {
  currentWidth: number;
  key: string;
  shiftKey: boolean;
  maxWidth: number;
}): number | null {
  const step = input.shiftKey
    ? ATTACHMENT_WIDTH_BIG_STEP
    : ATTACHMENT_WIDTH_STEP;
  if (input.key === "ArrowRight") {
    return clampAttachmentWidth(input.currentWidth + step, input.maxWidth);
  }
  if (input.key === "ArrowLeft") {
    return clampAttachmentWidth(input.currentWidth - step, input.maxWidth);
  }
  return null;
}

export interface AttachmentNodeOptions {
  /**
   * Getter for the host resolver, read at DRAW time rather than captured at
   * mount — same contract as itemLinkNode's `getOnNavigate`, because the node
   * is built once per editor mount and a directly captured prop would freeze
   * at whatever the host passed on that first render.
   *
   * Absent (or returning undefined) leaves every node in its fallback state.
   */
  getResolveUrl?: () => ResolveAttachmentUrl | undefined;
  labels: AttachmentLabels;
}

const Attachment = Node.create<AttachmentNodeOptions>({
  // Shared, not a literal: the orphan sweep (#1438) decides what to DELETE by
  // matching this exact type name in stored documents, so the two must not be
  // able to drift apart.
  name: ATTACHMENT_NODE_TYPE,
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return {
      getResolveUrl: undefined,
      labels: {
        unavailable: "Attachment unavailable",
        download: "Download",
        remove: "Remove attachment",
        resize: "Resize image",
      },
    };
  },

  addAttributes() {
    return {
      path: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-path") ?? "",
        renderHTML: (attrs) => ({ "data-path": attrs.path }),
      },
      name: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-name") ?? "",
        renderHTML: (attrs) => ({ "data-name": attrs.name }),
      },
      mime: {
        default: "application/octet-stream",
        parseHTML: (el) =>
          el.getAttribute("data-mime") ?? "application/octet-stream",
        renderHTML: (attrs) => ({ "data-mime": attrs.mime }),
      },
      size: {
        default: 0,
        // Number(null) is 0, which is also the default, so a missing attribute
        // and an unparseable one land in the same place: no caption.
        parseHTML: (el) => Number(el.getAttribute("data-size")) || 0,
        renderHTML: (attrs) => ({ "data-size": String(attrs.size ?? 0) }),
      },
      // null by default and left off the HTML when null, so an image stored
      // before #3171 keeps the width it always had.
      width: {
        default: null,
        parseHTML: (el) =>
          normalizeAttachmentWidth(el.getAttribute("data-width")),
        renderHTML: (attrs) => {
          const width = normalizeAttachmentWidth(attrs.width);
          return width === null ? {} : { "data-width": String(width) };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: "figure[data-attachment]" }];
  },

  /*
   * The DOM shape the node serialises to (clipboard, and the fallback when no
   * node view runs). It carries the attributes and the file NAME — never a
   * URL, which would be expired by the time anything read this back.
   */
  renderHTML({ node, HTMLAttributes }) {
    return [
      "figure",
      mergeAttributes(HTMLAttributes, {
        "data-attachment": "",
        class: "note-attachment",
      }),
      ["figcaption", {}, String(node.attrs.name ?? "")],
    ];
  },

  /** Plain-text extraction (briefing, clipboard as text) keeps the name. */
  renderText({ node }) {
    return `[${node.attrs.name ?? "attachment"}]`;
  },

  addNodeView() {
    const getResolveUrl = this.options.getResolveUrl;
    const labels = this.options.labels;
    return ({ node, editor, getPos }) => {
      const path = String(node.attrs.path ?? "");
      const name = String(node.attrs.name ?? "");
      const mime = String(node.attrs.mime ?? "");
      const size = Number(node.attrs.size ?? 0);
      // The node this view currently draws. A width change arrives through
      // `update` below rather than a redraw, so this moves on with it.
      let current = node;

      const dom = document.createElement("figure");
      dom.className = "note-attachment";
      dom.setAttribute("data-attachment", "");
      dom.setAttribute("data-path", path);
      dom.setAttribute("data-name", name);
      dom.setAttribute("data-mime", mime);
      dom.setAttribute("data-size", String(size));

      const isImage = isEmbeddableImage(mime);
      if (!isImage) dom.classList.add("note-attachment--file");
      /*
       * Built up front, before any URL exists, so the node occupies its place
       * in the document from the first frame. The async step below only ever
       * fills in `src` / `href`; it never decides the shape.
       */
      const media = document.createElement(isImage ? "img" : "a");
      if (media instanceof HTMLImageElement) {
        // The file name IS the alt text. A generic "image" would be worse than
        // nothing for a screen reader, and the name is the only description
        // this node has.
        media.alt = name;
        media.className = "note-attachment__image";
        media.draggable = false;
        // max-width: 100% in index.css still caps it, so a width saved on a
        // wide screen never widens a narrower column.
        const width = normalizeAttachmentWidth(node.attrs.width);
        if (width !== null) media.style.width = `${width}px`;
      } else {
        media.className = "note-attachment__file";
        media.setAttribute("data-attachment-download", "");
        media.setAttribute("aria-label", `${labels.download}: ${name}`);
        media.rel = "noopener noreferrer";
        media.target = "_blank";
        // `download` asks the browser to save rather than navigate. It is
        // honoured only for same-origin or CORS-permitted responses; where it
        // is not, target="_blank" above keeps the click from replacing the app.
        media.setAttribute("download", name);
        const label = document.createElement("span");
        label.className = "note-attachment__name";
        label.textContent = name;
        media.appendChild(label);
        const caption = formatAttachmentSize(size);
        if (caption) {
          const meta = document.createElement("span");
          meta.className = "note-attachment__meta";
          meta.textContent = caption;
          media.appendChild(meta);
        }
      }

      /*
       * The resize handles (#3171) — images only, and only where the note can
       * be edited: a handle on a read-only surface would promise a change the
       * surface cannot make. `editor.options.editable` for the same reason as
       * the delete button below.
       *
       * The image sits in a frame that is exactly as wide as the picture, so
       * the handles, positioned against the frame, ride its edges at every
       * width. The figure itself stays the full-width block it always was.
       */
      const resizable = isImage && editor.options.editable !== false;
      const frame = resizable ? document.createElement("div") : null;
      const handles: HTMLElement[] = [];
      if (frame) {
        dom.classList.add("note-attachment--resizable");
        frame.className = "note-attachment__frame";
        frame.appendChild(media);
        for (const side of ["left", "right"] as const) {
          const handle = document.createElement("div");
          handle.className = `note-attachment__handle note-attachment__handle--${side}`;
          handle.setAttribute("data-attachment-resize", side);
          handle.draggable = false;
          if (side === "right") {
            // One handle in the Tab order per image, not two: the pair are
            // the same control, and the right one's arrow keys move the way
            // its drag does. A separator is the ARIA shape for a control
            // that sets a size and reports it as a value.
            handle.tabIndex = 0;
            handle.setAttribute("role", "separator");
            handle.setAttribute("aria-orientation", "vertical");
            handle.setAttribute("aria-valuemin", String(ATTACHMENT_MIN_WIDTH));
            const label = labels.resize ?? "Resize image";
            handle.setAttribute(
              "aria-label",
              name ? `${label}: ${name}` : label,
            );
          } else {
            handle.setAttribute("aria-hidden", "true");
          }
          handles.push(handle);
          frame.appendChild(handle);
        }
      }
      dom.appendChild(frame ?? media);

      /** The body column, the widest the image may be; 0 when unmeasured. */
      const columnWidth = (): number => dom.clientWidth;
      /*
       * The width the image is drawn at now. The measured box comes first —
       * it is what the reader sees, including a stored width the column has
       * capped — and the stored attribute stands in where there is no layout.
       */
      const drawnWidth = (): number => {
        const measured = media.getBoundingClientRect().width;
        if (measured > 0) return Math.round(measured);
        return normalizeAttachmentWidth(current.attrs.width) ?? 0;
      };
      const reportWidth = (): void => {
        const right = handles[1];
        if (!right) return;
        const width = normalizeAttachmentWidth(current.attrs.width);
        if (width === null) right.removeAttribute("aria-valuenow");
        else right.setAttribute("aria-valuenow", String(width));
        const column = columnWidth();
        if (column > 0) right.setAttribute("aria-valuemax", String(column));
      };
      reportWidth();

      /** Write the width into the document — one transaction, one undo step. */
      const commitWidth = (width: number): void => {
        const pos = typeof getPos === "function" ? getPos() : undefined;
        if (typeof pos !== "number") return;
        if (normalizeAttachmentWidth(current.attrs.width) === width) return;
        editor.view.dispatch(
          editor.state.tr.setNodeAttribute(pos, "width", width),
        );
      };

      // Set while a drag is live, so a view destroyed mid-drag (a note
      // switch) can drop its window listeners instead of leaking them.
      let endDrag: (() => void) | null = null;
      for (const handle of handles) {
        const side = handle.getAttribute(
          "data-attachment-resize",
        ) as AttachmentHandleSide;
        // A press on a handle is not the start of dragging the whole node.
        handle.addEventListener("mousedown", (event) => event.preventDefault());
        handle.addEventListener("dragstart", (event) => event.preventDefault());
        handle.addEventListener("pointerdown", (event: PointerEvent) => {
          if (event.button !== 0) return;
          event.preventDefault();
          const startX = event.clientX;
          const startWidth = drawnWidth();
          const maxWidth = columnWidth();
          let width = startWidth;
          dom.classList.add("note-attachment--resizing");
          /*
           * The move follows the pointer by writing the style only; the
           * document gets the result once, on release. A transaction per
           * pointermove would flood the undo history and the autosave with
           * every intermediate width.
           */
          const onMove = (move: PointerEvent): void => {
            width = dragAttachmentWidth({
              startWidth,
              deltaX: move.clientX - startX,
              side,
              maxWidth,
            });
            media.style.width = `${width}px`;
          };
          const view = handle.ownerDocument.defaultView ?? window;
          const finish = (commit: boolean): void => {
            endDrag = null;
            view.removeEventListener("pointermove", onMove);
            view.removeEventListener("pointerup", onUp);
            view.removeEventListener("pointercancel", onCancel);
            dom.classList.remove("note-attachment--resizing");
            if (commit && width !== startWidth) {
              commitWidth(width);
            } else {
              // Put back what the document says, not what the drag left.
              const stored = normalizeAttachmentWidth(current.attrs.width);
              media.style.width = stored === null ? "" : `${stored}px`;
            }
          };
          const onUp = (): void => finish(true);
          const onCancel = (): void => finish(false);
          endDrag = () => {
            endDrag = null;
            finish(false);
          };
          // On the window rather than the handle: a fast drag leaves the 6px
          // handle behind within a frame, and pointer capture is not
          // available on every surface this runs on.
          view.addEventListener("pointermove", onMove);
          view.addEventListener("pointerup", onUp);
          view.addEventListener("pointercancel", onCancel);
        });
        if (side === "right") {
          handle.addEventListener("keydown", (event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            const next = keyboardAttachmentWidth({
              currentWidth: drawnWidth(),
              key: event.key,
              shiftKey: event.shiftKey,
              maxWidth: columnWidth(),
            });
            if (next === null) return;
            event.preventDefault();
            commitWidth(next);
          });
        }
      }

      /*
       * The delete button (#1606) — the chip's own way out.
       *
       * Until now the only way to remove an attachment was to select the atom
       * and press Backspace, which is no affordance at all on a touch screen.
       * The button takes the node out of the DOCUMENT; the object stays in the
       * bucket, where the orphan sweep (#1438) decides its fate. That split is
       * deliberate — an undo has to be able to bring the node back, and it
       * cannot bring back a deleted file.
       *
       * ALWAYS VISIBLE, never hover-only: a finger has no hover, so a delete
       * that lived behind `:hover` would be unreachable on the surface that
       * needs it most. It is a real <button>, so Tab reaches it too.
       *
       * A SIBLING of the anchor, not a child: a button inside a link is invalid
       * HTML and nests two controls the keyboard has to tell apart. CSS parks it
       * over the anchor's right edge, which is what lets the anchor stay the
       * full-width element this issue measures.
       *
       * IMAGES DO NOT GET ONE — #1606 scopes itself to the file chip and leaves
       * the image's presentation alone.
       *
       * `editor.options.editable` rather than `editor.isEditable`: this runs
       * while the EditorView is still being constructed, and isEditable reads
       * `this.view`, which TipTap has not assigned yet — it would be false on
       * every surface, editable or not. RichTextEditor's setEditable keeps
       * options.editable in step, so the two agree everywhere else.
       */
      if (!isImage && editor.options.editable !== false) {
        dom.classList.add("note-attachment--removable");
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "note-attachment__delete";
        remove.setAttribute("data-attachment-remove", "");
        remove.setAttribute(
          "aria-label",
          name ? `${labels.remove}: ${name}` : labels.remove,
        );
        remove.addEventListener("click", (event) => {
          event.preventDefault();
          const pos = typeof getPos === "function" ? getPos() : undefined;
          if (typeof pos !== "number") return;
          // The node's own range, so the blocks around it are untouched.
          // `scrollIntoView: false` for the same reason onCreate's focus passes
          // it (RichTextEditor.tsx): the scroll runs coordsAtPos, which jsdom
          // does not implement, and the block being deleted is already on
          // screen.
          editor
            .chain()
            .focus(undefined, { scrollIntoView: false })
            .deleteRange({ from: pos, to: pos + node.nodeSize })
            .run();
        });
        dom.appendChild(remove);
      }

      /*
       * Resolving the URL is a real round trip (a signature comes from the
       * server), so it happens once per draw and the result is written
       * straight onto the element. `cancelled` covers the note switch that
       * destroys this view while the request is still out — assigning to a
       * detached element is harmless, but leaving the failure branch to run
       * would replace a node the user has already navigated away from.
       */
      let cancelled = false;
      const fail = () => {
        if (cancelled) return;
        dom.classList.add("note-attachment--unavailable");
        // The frame goes with the image: handles that resize nothing would be
        // a control with no effect.
        (frame ?? media).remove();
        const note = document.createElement("figcaption");
        note.className = "note-attachment__fallback";
        note.textContent = name
          ? `${name} — ${labels.unavailable}`
          : labels.unavailable;
        dom.appendChild(note);
      };
      const resolve = getResolveUrl?.();
      if (!resolve || !path) {
        fail();
      } else {
        void resolve(path).then(
          (url) => {
            if (cancelled) return;
            if (media instanceof HTMLImageElement) media.src = url;
            else (media as HTMLAnchorElement).href = url;
          },
          () => fail(),
        );
      }

      return {
        dom,
        destroy() {
          cancelled = true;
          endDrag?.();
        },
        /*
         * A width change (#3171) is applied in place. Without this ProseMirror
         * would redraw the node, and a redraw re-signs the URL — the picture
         * would blank out for a round trip on every resize, and the keyboard
         * handle would lose focus between two arrow presses. Any other change
         * (a different object, name or type) still redraws.
         */
        update: (next: ProseMirrorNode) => {
          if (next.type !== current.type) return false;
          for (const key of ["path", "name", "mime", "size"] as const) {
            if (next.attrs[key] !== current.attrs[key]) return false;
          }
          current = next;
          if (media instanceof HTMLImageElement) {
            const width = normalizeAttachmentWidth(next.attrs.width);
            media.style.width = width === null ? "" : `${width}px`;
          }
          reportWidth();
          return true;
        },
        /*
         * Everything inside this view is written by the code above, never by
         * the user, so no mutation of it is a document edit. Without this
         * ProseMirror would read the async `src` assignment as content having
         * changed under it and try to re-parse the node out of the DOM.
         */
        ignoreMutation: () => true,
        /*
         * Let the download link and the delete button have their own clicks.
         * The rest of the node stays ProseMirror's (click selects the atom,
         * drag moves it) — without the delete half a press on the button would
         * be read as "select this atom" and the button would never fire.
         * The resize handles (#3171) likewise: a press there would otherwise
         * start dragging the whole node, and their arrow keys would move the
         * editor's selection instead of the width.
         */
        stopEvent: (event: Event) => {
          const target = event.target as Element | null;
          return typeof target?.closest === "function"
            ? target.closest(
                "[data-attachment-download], [data-attachment-remove], [data-attachment-resize]",
              ) !== null
            : false;
        },
      };
    };
  },
});

/**
 * Build the attachment node with the host URL resolver wired in. Registered
 * unconditionally by RichTextEditor (the schema must always know the node);
 * the slash entries that CREATE these nodes are gated separately.
 */
export function createAttachmentNode(options: AttachmentNodeOptions): Node {
  return Attachment.configure(options);
}
