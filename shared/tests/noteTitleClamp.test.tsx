import { afterEach, describe, it, expect, vi } from "vitest";
import type { ComponentProps } from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { NoteDetailPanel } from "../src/components";

/*
 * #2986 — on a phone, a note title that is not being edited stops at two lines
 * and cuts the rest with "…"; a press opens the whole of it in the field.
 *
 * jsdom has no layout, so whether the text really breaks after two lines is a
 * real-browser check. What is pinned here is what the browser is asked for
 * (the clamp classes), which element is shown when, and where the focus goes.
 */

const LONG =
  "A note whose title runs on well past the two lines a phone column has room for";

const LABELS = {
  titleLabel: "Note title",
  pinLabel: "Unpin note",
  unpinLabel: "Pin note",
  deleteLabel: "Delete note",
  moreActionsLabel: "More actions",
};

function renderPanel(
  props: Partial<ComponentProps<typeof NoteDetailPanel>> = {},
) {
  return render(
    <NoteDetailPanel
      noteId="note-a"
      title={LONG}
      isPinned={false}
      onTitleCommit={() => {}}
      onTogglePin={() => {}}
      onDelete={() => {}}
      titlePlaceholder="Untitled note"
      clampTitleWhenIdle
      tagsSlot={<span>design</span>}
      contentEditor={<div>editor slot</div>}
      {...LABELS}
      {...props}
    />,
  );
}

const field = () => screen.getByLabelText("Note title") as HTMLTextAreaElement;
const clamp = () => screen.queryByTestId("note-title-clamp");

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Narrow note title, clamped while idle (#2986)", () => {
  it("draws the title as two lines cut with an ellipsis", () => {
    renderPanel();
    const shown = clamp();
    expect(shown).not.toBeNull();
    expect(shown!.textContent).toBe(LONG);
    const text = shown!.querySelector("span")!;
    expect(text.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["line-clamp-2", "wrap-anywhere"]),
    );
    // The field's own type, so the header does not change height on a press.
    expect(shown!.className.split(/\s+/)).toEqual(
      expect.arrayContaining([
        "text-[1.0625rem]",
        "font-bold",
        "leading-snug",
        "py-0.5",
        "min-w-40",
        "flex-1",
        "text-lumen-text",
      ]),
    );
  });

  it("keeps the real field mounted but out of sight, and the copy hidden from assistive tech", () => {
    renderPanel();
    expect(field().tagName).toBe("TEXTAREA");
    expect(field().value).toBe(LONG);
    expect(field().className).toBe("sr-only");
    expect(clamp()!.getAttribute("aria-hidden")).toBe("true");
  });

  it("opens the whole title on a press, with the caret at the end", () => {
    renderPanel();
    fireEvent.click(clamp()!);

    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe(LONG.length);
    expect(field().selectionEnd).toBe(LONG.length);
    expect(clamp()).toBeNull();
    const classes = field().className.split(/\s+/);
    expect(classes).not.toContain("sr-only");
    expect(classes).toContain("max-h-[calc(2lh+0.25rem)]");
  });

  it("goes back to two lines when the field loses the focus, with what was typed", () => {
    const onTitleCommit = vi.fn();
    renderPanel({ onTitleCommit });
    fireEvent.click(clamp()!);
    fireEvent.change(field(), { target: { value: "Renamed" } });
    fireEvent.blur(field());

    expect(onTitleCommit).toHaveBeenCalledExactlyOnceWith("note-a", "Renamed");
    expect(clamp()!.textContent).toBe("Renamed");
    expect(field().className).toBe("sr-only");
  });

  it("enters the field when the keyboard focuses it directly", () => {
    renderPanel();
    act(() => field().focus());
    expect(clamp()).toBeNull();
    expect(field().className).not.toBe("sr-only");
  });

  it("goes back to two lines after Enter moves on into the body", () => {
    renderPanel({
      contentEditor: (
        <div contentEditable suppressContentEditableWarning data-testid="body">
          body
        </div>
      ),
    });
    fireEvent.click(clamp()!);
    // An Enter that commits an IME conversion stays in the title.
    fireEvent.keyDown(field(), { key: "Enter", isComposing: true });
    expect(document.activeElement).toBe(field());
    expect(clamp()).toBeNull();

    fireEvent.keyDown(field(), { key: "Enter" });
    expect(document.activeElement).toBe(screen.getByTestId("body"));
    expect(clamp()).not.toBeNull();
  });

  it("shows the grey placeholder for an empty title", () => {
    renderPanel({ title: "" });
    expect(clamp()!.textContent).toBe("Untitled note");
    const classes = clamp()!.className.split(/\s+/);
    expect(classes).toContain("text-lumen-text-tertiary");
    expect(classes).not.toContain("text-lumen-text");
  });

  it("starts in the field for a fresh note, with the name selected (#1842)", () => {
    const onTitleAutoFocused = vi.fn();
    renderPanel({ autoFocusTitle: true, onTitleAutoFocused });

    expect(clamp()).toBeNull();
    expect(document.activeElement).toBe(field());
    expect(field().selectionStart).toBe(0);
    expect(field().selectionEnd).toBe(LONG.length);
    expect(onTitleAutoFocused).toHaveBeenCalledOnce();
  });

  it("opens a read-only field on a press while offline, and says why (#2337)", () => {
    const onTitleCommit = vi.fn();
    renderPanel({
      autoFocusTitle: true,
      offlineReason: "Offline: changes wait",
      onTitleCommit,
    });
    // A read-only title takes no focus on its own, so it starts clamped.
    expect(clamp()).not.toBeNull();

    fireEvent.click(clamp()!);
    expect(document.activeElement).toBe(field());
    expect(field().readOnly).toBe(true);
    const reason = document.getElementById(
      field().getAttribute("aria-describedby")!,
    );
    expect(reason!.textContent).toBe("Offline: changes wait");

    fireEvent.blur(field());
    expect(clamp()).not.toBeNull();
    expect(onTitleCommit).not.toHaveBeenCalled();
  });
});

describe("Note title without the clamp (#2986)", () => {
  it("leaves the compact field as it was when the host does not ask", () => {
    renderPanel({ clampTitleWhenIdle: false });
    expect(clamp()).toBeNull();
    expect(field().className).toContain("max-h-[calc(2lh+0.25rem)]");
  });

  it("ignores the clamp on the Desktop heading", () => {
    renderPanel({ variant: "main" });
    expect(clamp()).toBeNull();
    expect(screen.getByLabelText("Note title").tagName).toBe("INPUT");
  });
});
