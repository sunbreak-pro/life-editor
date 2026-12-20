import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, act, waitFor, fireEvent } from "@testing-library/react";
import { i18n } from "@life-editor/shared";
import { RichTextEditor } from "../src/notes/RichTextEditor";
import type { AttachmentWiring } from "../src/notes/useAttachmentUpload";
import {
  ATTACHMENT_MIN_WIDTH,
  clampAttachmentWidth,
  dragAttachmentWidth,
  keyboardAttachmentWidth,
  normalizeAttachmentWidth,
} from "../src/notes/attachmentNode";

/*
 * #3171 — an image's width, set from handles on its left and right edges.
 *
 * jsdom has no layout (CLAUDE.md §7.1): every box measures 0, so a real drag
 * cannot be measured here and is checked in a browser. What is pinned instead:
 * the arithmetic a drag and a key press run through (pure functions), the
 * stored width reaching the drawn <img>, the keyboard path end to end through
 * the real RichTextEditor, and the CSS contract for the handles.
 */

type Attrs = {
  path: string;
  name: string;
  mime: string;
  size: number;
  width?: unknown;
};

const IMAGE: Attrs = {
  path: "uid/abc.png",
  name: "shot.png",
  mime: "image/png",
  size: 2048,
};

function docWith(attrs: Attrs): string {
  return JSON.stringify({
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "before" }] },
      { type: "attachment", attrs },
    ],
  });
}

function makeWiring(): AttachmentWiring {
  return {
    attach: vi.fn(async () => null),
    resolveUrl: vi.fn(async () => "https://signed.example/abc?token=1"),
  };
}

function renderEditor(options: {
  attrs: Attrs;
  editable?: boolean;
  onUpdate?: (json: string) => void;
}) {
  return render(
    <RichTextEditor
      noteId="note-1"
      initialContent={docWith(options.attrs)}
      onUpdate={options.onUpdate ?? (() => {})}
      editable={options.editable}
      attachments={makeWiring()}
    />,
  );
}

const image = (c: HTMLElement) =>
  c.querySelector<HTMLImageElement>("img.note-attachment__image");
const handle = (c: HTMLElement, side: "left" | "right") =>
  c.querySelector<HTMLElement>(`[data-attachment-resize="${side}"]`);

/** The width the last autosave carried for the (only) attachment. */
function savedWidth(onUpdate: ReturnType<typeof vi.fn>): unknown {
  const calls = onUpdate.mock.calls;
  const saved = JSON.parse(calls[calls.length - 1][0] as string) as {
    content: { type: string; attrs?: Record<string, unknown> }[];
  };
  return saved.content.find((n) => n.type === "attachment")?.attrs?.width;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("attachment width arithmetic (#3171)", () => {
  it("reads only a positive finite number as a width", () => {
    expect(normalizeAttachmentWidth(320)).toBe(320);
    expect(normalizeAttachmentWidth("240")).toBe(240);
    expect(normalizeAttachmentWidth(200.6)).toBe(201);
    for (const bad of [null, undefined, 0, -5, "", "wide", Number.NaN, {}]) {
      expect(normalizeAttachmentWidth(bad)).toBeNull();
    }
  });

  it("keeps a width between the floor and the column", () => {
    expect(clampAttachmentWidth(10, 600)).toBe(ATTACHMENT_MIN_WIDTH);
    expect(clampAttachmentWidth(900, 600)).toBe(600);
    expect(clampAttachmentWidth(300.4, 600)).toBe(300);
    // Nothing measured: only the floor applies; CSS caps it at the column.
    expect(clampAttachmentWidth(5000, 0)).toBe(5000);
    // A column narrower than the floor still wins — never wider than the body.
    expect(clampAttachmentWidth(200, 40)).toBe(40);
  });

  it("moves the right edge with the pointer and mirrors the left edge", () => {
    const base = { startWidth: 300, maxWidth: 600 };
    expect(dragAttachmentWidth({ ...base, side: "right", deltaX: 50 })).toBe(
      350,
    );
    expect(dragAttachmentWidth({ ...base, side: "right", deltaX: -50 })).toBe(
      250,
    );
    // Pulling the left edge out to the left is wider, not narrower.
    expect(dragAttachmentWidth({ ...base, side: "left", deltaX: -50 })).toBe(
      350,
    );
    expect(dragAttachmentWidth({ ...base, side: "left", deltaX: 50 })).toBe(
      250,
    );
    expect(dragAttachmentWidth({ ...base, side: "right", deltaX: 1000 })).toBe(
      600,
    );
    expect(dragAttachmentWidth({ ...base, side: "left", deltaX: 1000 })).toBe(
      ATTACHMENT_MIN_WIDTH,
    );
  });

  it("steps with the arrow keys, further with Shift, and ignores other keys", () => {
    const base = { currentWidth: 300, maxWidth: 600, shiftKey: false };
    expect(keyboardAttachmentWidth({ ...base, key: "ArrowRight" })).toBe(316);
    expect(keyboardAttachmentWidth({ ...base, key: "ArrowLeft" })).toBe(284);
    expect(
      keyboardAttachmentWidth({ ...base, key: "ArrowRight", shiftKey: true }),
    ).toBe(364);
    expect(
      keyboardAttachmentWidth({
        ...base,
        key: "ArrowRight",
        currentWidth: 595,
      }),
    ).toBe(600);
    expect(keyboardAttachmentWidth({ ...base, key: "Enter" })).toBeNull();
    expect(keyboardAttachmentWidth({ ...base, key: "ArrowUp" })).toBeNull();
  });
});

describe("attachment width on the drawn image (#3171)", () => {
  it("draws an image that has a width at that width", async () => {
    const { container } = renderEditor({ attrs: { ...IMAGE, width: 320 } });
    await waitFor(() =>
      expect(image(container)?.getAttribute("src")).toBeTruthy(),
    );
    expect(image(container)?.style.width).toBe("320px");
    expect(handle(container, "right")?.getAttribute("aria-valuenow")).toBe(
      "320",
    );
  });

  it("leaves an image stored without a width exactly as it was drawn before", async () => {
    const { container } = renderEditor({ attrs: IMAGE });
    await waitFor(() =>
      expect(image(container)?.getAttribute("src")).toBeTruthy(),
    );
    // No inline width: the CSS rule alone (max-width: 100%, height: auto)
    // decides, as it did before #3171.
    expect(image(container)?.style.width).toBe("");
    expect(image(container)?.getAttribute("style") ?? "").not.toContain(
      "width",
    );
    expect(handle(container, "right")?.hasAttribute("aria-valuenow")).toBe(
      false,
    );
  });

  it("names the handle in the UI language, as `label: filename` (#3196)", async () => {
    const previous = i18n.language;
    await i18n.changeLanguage("ja");
    try {
      const { container } = renderEditor({ attrs: IMAGE });
      await waitFor(() => expect(image(container)).not.toBeNull());
      expect(handle(container, "right")?.getAttribute("aria-label")).toBe(
        "画像の幅を変える: shot.png",
      );
    } finally {
      await i18n.changeLanguage(previous);
    }
  });

  it("ignores a width that is not a usable number", async () => {
    const { container } = renderEditor({ attrs: { ...IMAGE, width: "wide" } });
    await waitFor(() => expect(image(container)).not.toBeNull());
    expect(image(container)?.style.width).toBe("");
  });

  it("gives an image two handles, one of them a named keyboard control", async () => {
    const { container } = renderEditor({ attrs: IMAGE });
    await waitFor(() => expect(image(container)).not.toBeNull());
    const right = handle(container, "right");
    const left = handle(container, "left");
    expect(right?.getAttribute("role")).toBe("separator");
    expect(right?.getAttribute("aria-orientation")).toBe("vertical");
    expect(right?.getAttribute("aria-label")).toBe("Resize image: shot.png");
    expect(right?.tabIndex).toBe(0);
    // The pair are one control; only one of them is a Tab stop.
    expect(left?.getAttribute("aria-hidden")).toBe("true");
    expect(left?.hasAttribute("tabindex")).toBe(false);
  });

  it("puts no handles on a file chip", async () => {
    const { container } = renderEditor({
      attrs: {
        path: "uid/def.pdf",
        name: "invoice.pdf",
        mime: "application/pdf",
        size: 1024,
      },
    });
    await waitFor(() =>
      expect(container.querySelector("a.note-attachment__file")).not.toBeNull(),
    );
    expect(container.querySelector("[data-attachment-resize]")).toBeNull();
  });

  it("puts no handles on a read-only surface", async () => {
    const { container } = renderEditor({
      attrs: { ...IMAGE, width: 200 },
      editable: false,
    });
    await waitFor(() => expect(image(container)).not.toBeNull());
    expect(container.querySelector("[data-attachment-resize]")).toBeNull();
    // The stored width still draws there.
    expect(image(container)?.style.width).toBe("200px");
  });

  it("drops the handles with the image when the URL cannot be signed", async () => {
    const { container } = render(
      <RichTextEditor
        noteId="note-1"
        initialContent={docWith(IMAGE)}
        onUpdate={() => {}}
        attachments={{
          attach: vi.fn(async () => null),
          resolveUrl: vi.fn(async () => {
            throw new Error("Object not found");
          }),
        }}
      />,
    );
    await waitFor(() =>
      expect(
        container.querySelector(".note-attachment__fallback"),
      ).not.toBeNull(),
    );
    expect(container.querySelector("[data-attachment-resize]")).toBeNull();
  });
});

describe("changing the width (#3171)", () => {
  it("widens and narrows from the keyboard and saves the width", () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const { container } = renderEditor({
      attrs: { ...IMAGE, width: 300 },
      onUpdate,
    });
    const right = handle(container, "right");
    expect(right).not.toBeNull();
    act(() => right?.focus());

    act(
      () => void fireEvent.keyDown(right as HTMLElement, { key: "ArrowRight" }),
    );
    // Applied in place: the same <img>, no redraw, focus still on the handle.
    expect(image(container)?.style.width).toBe("316px");
    expect(document.activeElement).toBe(right);
    expect(right?.getAttribute("aria-valuenow")).toBe("316");

    act(
      () =>
        void fireEvent.keyDown(right as HTMLElement, {
          key: "ArrowLeft",
          shiftKey: true,
        }),
    );
    expect(image(container)?.style.width).toBe("252px");

    act(() => void vi.advanceTimersByTime(800));
    expect(savedWidth(onUpdate)).toBe(252);
  });

  it("does not take a modified arrow (an editor or OS shortcut)", () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const { container } = renderEditor({
      attrs: { ...IMAGE, width: 300 },
      onUpdate,
    });
    const right = handle(container, "right") as HTMLElement;
    act(
      () => void fireEvent.keyDown(right, { key: "ArrowRight", ctrlKey: true }),
    );
    act(() => void vi.advanceTimersByTime(800));
    expect(image(container)?.style.width).toBe("300px");
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("commits a drag once, on release, and mirrors the left handle", () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const { container } = renderEditor({
      attrs: { ...IMAGE, width: 300 },
      onUpdate,
    });
    // jsdom has no PointerEvent; a MouseEvent of the same type carries the
    // two fields the handler reads (button, clientX). Coordinates here are
    // synthetic — the real drag is checked in a browser.
    const pointer = (target: EventTarget, type: string, clientX: number) =>
      act(() => {
        target.dispatchEvent(
          new MouseEvent(type, { clientX, button: 0, bubbles: true }),
        );
      });

    const right = handle(container, "right") as HTMLElement;
    pointer(right, "pointerdown", 100);
    pointer(window, "pointermove", 140);
    expect(image(container)?.style.width).toBe("340px");
    pointer(window, "pointermove", 160);
    act(() => void vi.advanceTimersByTime(800));
    // Nothing saved mid-drag: the document changes once, on release.
    expect(onUpdate).not.toHaveBeenCalled();
    pointer(window, "pointerup", 160);
    act(() => void vi.advanceTimersByTime(800));
    expect(savedWidth(onUpdate)).toBe(360);

    const left = handle(container, "left") as HTMLElement;
    pointer(left, "pointerdown", 100);
    pointer(window, "pointermove", 40);
    pointer(window, "pointerup", 40);
    act(() => void vi.advanceTimersByTime(800));
    expect(savedWidth(onUpdate)).toBe(420);
  });

  it("puts the stored width back when a drag is cancelled", () => {
    vi.useFakeTimers();
    const onUpdate = vi.fn();
    const { container } = renderEditor({
      attrs: { ...IMAGE, width: 300 },
      onUpdate,
    });
    const right = handle(container, "right") as HTMLElement;
    act(() => {
      right.dispatchEvent(
        new MouseEvent("pointerdown", { clientX: 0, button: 0, bubbles: true }),
      );
      window.dispatchEvent(new MouseEvent("pointermove", { clientX: 80 }));
      window.dispatchEvent(new MouseEvent("pointercancel", { clientX: 80 }));
    });
    act(() => void vi.advanceTimersByTime(800));
    expect(image(container)?.style.width).toBe("300px");
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

const here = dirname(fileURLToPath(import.meta.url));
const indexCss = readFileSync(
  resolve(here, "../src/index.css"),
  "utf8",
).replace(/\r\n/g, "\n");

/** The declarations of one selector's block, as written. */
function block(selector: string): string {
  const at = indexCss.indexOf(selector + " {");
  if (at < 0) throw new Error("no rule for " + selector);
  return indexCss.slice(at, indexCss.indexOf("}", at));
}

describe("#3171 — the handles' size and colour live in index.css", () => {
  it("draws a 6px handle at most 3rem tall, hidden until hovered", () => {
    const rule = block(".note-editor .ProseMirror .note-attachment__handle");
    expect(rule).toContain("width: 6px");
    expect(rule).toContain("height: 3rem");
    expect(rule).toContain("max-height:");
    expect(rule).toContain("cursor: ew-resize");
    expect(rule).toContain("opacity: 0");
  });

  it("keeps the frame, and so the image, inside the body column", () => {
    const frame = block(".note-editor .ProseMirror .note-attachment__frame");
    expect(frame).toContain("position: relative");
    expect(frame).toContain("max-width: 100%");
    // The pre-#3171 ceiling on the image itself is still there.
    expect(
      block(".note-editor .ProseMirror .note-attachment__image"),
    ).toContain("max-width: 100%");
  });

  it("colours the handle and the hover outline from lumen tokens", () => {
    const rules = [
      ".note-editor .ProseMirror .note-attachment__handle",
      ".note-editor .ProseMirror .note-attachment__handle:focus-visible",
    ].map(block);
    for (const rule of rules) {
      expect(rule).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
    }
    expect(rules.join("\n")).toContain("var(--color-accent)");
    const hover = indexCss.slice(
      indexCss.indexOf(
        ".note-editor .ProseMirror .note-attachment__frame:hover .note-attachment__image",
      ),
    );
    expect(hover.slice(0, hover.indexOf("}"))).toContain(
      "outline: 2px solid var(--color-accent)",
    );
  });
});
