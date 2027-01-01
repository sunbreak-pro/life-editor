import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Heading1, List } from "lucide-react";
import { SlashMenu, type SlashMenuItem } from "../src/notes/SlashMenu";
import {
  buildSlashItems,
  type SlashMenuLabels,
} from "../src/notes/slashCommand";

/*
 * #3180 — on a phone, picking a "/" row left the body unable to take typing
 * until it was tapped again.
 *
 * jsdom has no soft keyboard, and it moves no focus as the default action of a
 * mousedown or a click, so the symptom itself cannot be reproduced here. What
 * these pin is the part the fix controls: a tap commits on touchend and
 * cancels it (which is what stops the browser from making up the mousedown,
 * mouseup and click that follow a tap), a drag to scroll the list commits
 * nothing, and a touchend the browser will not let us cancel leaves the old
 * mousedown path to commit exactly once.
 *
 * The touch events are plain Events with `touches` laid on top: jsdom has no
 * Touch constructor, and React's touch handlers read only `touches`.
 */

type Point = { x: number; y: number };

function touch(
  target: Element,
  type: "touchstart" | "touchmove" | "touchend",
  at: Point,
  cancelable = true,
): Event {
  const event = new Event(type, { bubbles: true, cancelable });
  const touches = type === "touchend" ? [] : [{ clientX: at.x, clientY: at.y }];
  Object.defineProperty(event, "touches", { value: touches });
  Object.defineProperty(event, "changedTouches", {
    value: [{ clientX: at.x, clientY: at.y }],
  });
  target.dispatchEvent(event);
  return event;
}

function mouseDown(target: Element): MouseEvent {
  const event = new MouseEvent("mousedown", {
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

const item = (id: string, title: string, Icon = Heading1): SlashMenuItem => ({
  id,
  title,
  Icon,
  command: vi.fn(),
});

function renderMenu(command: (picked: SlashMenuItem) => void) {
  const items = [
    item("heading1", "Heading 1"),
    item("bulletList", "Bullets", List),
  ];
  render(<SlashMenu items={items} command={command} emptyLabel="No match" />);
  const row = (title: string): Element => {
    const option = screen.getByText(title).closest('[role="option"]');
    if (!option) throw new Error(`no row for ${title}`);
    return option;
  };
  return { items, row };
}

afterEach(() => {
  cleanup();
});

describe("SlashMenu — choosing a row by touch (#3180)", () => {
  it("commits a tap on touchend and cancels it, so no made-up mouse events follow", () => {
    const command = vi.fn();
    const { items, row } = renderMenu(command);
    const target = row("Bullets");

    touch(target, "touchstart", { x: 40, y: 60 });
    expect(command).not.toHaveBeenCalled();
    const end = touch(target, "touchend", { x: 41, y: 62 });

    expect(command).toHaveBeenCalledExactlyOnceWith(items[1]);
    expect(end.defaultPrevented).toBe(true);
  });

  it("treats a drift within the tap slop as a tap", () => {
    const command = vi.fn();
    const { items, row } = renderMenu(command);
    const target = row("Heading 1");

    touch(target, "touchstart", { x: 40, y: 60 });
    touch(target, "touchmove", { x: 48, y: 52 });
    const end = touch(target, "touchend", { x: 48, y: 52 });

    expect(command).toHaveBeenCalledExactlyOnceWith(items[0]);
    expect(end.defaultPrevented).toBe(true);
  });

  it("commits nothing when the finger dragged to scroll the list", () => {
    const command = vi.fn();
    const { row } = renderMenu(command);
    const target = row("Heading 1");

    touch(target, "touchstart", { x: 40, y: 60 });
    touch(target, "touchmove", { x: 40, y: 20 });
    const end = touch(target, "touchend", { x: 40, y: 20 });

    expect(command).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);
  });

  it("does not carry a drag over into the next tap's start", () => {
    const command = vi.fn();
    const { items, row } = renderMenu(command);
    const target = row("Bullets");

    touch(target, "touchstart", { x: 40, y: 60 });
    touch(target, "touchmove", { x: 40, y: 10 });
    touch(target, "touchend", { x: 40, y: 10 });
    touch(target, "touchstart", { x: 40, y: 60 });
    touch(target, "touchend", { x: 40, y: 60 });

    expect(command).toHaveBeenCalledExactlyOnceWith(items[1]);
  });

  it("leaves an uncancellable tap to the mousedown that follows, committing once", () => {
    const command = vi.fn();
    const { items, row } = renderMenu(command);
    const target = row("Bullets");

    touch(target, "touchstart", { x: 40, y: 60 });
    const end = touch(target, "touchend", { x: 40, y: 60 }, false);
    expect(command).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);

    const down = mouseDown(target);
    expect(command).toHaveBeenCalledExactlyOnceWith(items[1]);
    expect(down.defaultPrevented).toBe(true);
  });

  it("ignores a touchend with no touchstart on the row", () => {
    const command = vi.fn();
    const { row } = renderMenu(command);

    const end = touch(row("Heading 1"), "touchend", { x: 40, y: 60 });

    expect(command).not.toHaveBeenCalled();
    expect(end.defaultPrevented).toBe(false);
  });

  it("keeps the mouse path as it was: mousedown commits and keeps the body's focus", () => {
    const command = vi.fn();
    const { items, row } = renderMenu(command);

    const down = mouseDown(row("Heading 1"));

    expect(command).toHaveBeenCalledExactlyOnceWith(items[0]);
    expect(down.defaultPrevented).toBe(true);
  });
});

const LABELS: SlashMenuLabels = {
  heading1: "Heading 1",
  heading2: "Heading 2",
  heading3: "Heading 3",
  heading4: "Heading 4",
  bulletList: "Bullets",
  orderedList: "Numbers",
  taskList: "Todos",
  callout: "Callout",
  table: "Table",
  image: "Image",
  file: "File",
  empty: "No match",
};

describe("a tapped row transforms the block inside the touch handler (#3180)", () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  it("turns the typed '/' paragraph into a heading before touchend returns", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    editor = new Editor({
      element,
      extensions: [StarterKit],
      content: "<p>/</p>",
    });
    const live = editor;
    // What the Suggestion pipeline hands the row: the "/" it has to delete.
    const range = { from: 1, to: 2 };
    render(
      <SlashMenu
        items={buildSlashItems(LABELS)}
        command={(picked) => picked.command({ editor: live, range })}
        emptyLabel={LABELS.empty}
      />,
    );
    const target = screen.getByText("Heading 1").closest('[role="option"]');
    if (!target) throw new Error("no Heading 1 row");

    touch(target, "touchstart", { x: 10, y: 10 });
    touch(target, "touchend", { x: 10, y: 10 });

    // Synchronous on purpose: iOS keeps the keyboard for a focus() only when
    // it runs inside the touch handler, so the transform (and the focus() at
    // the head of its chain) must not be deferred.
    expect(live.getJSON().content?.[0]).toMatchObject({
      type: "heading",
      attrs: { level: 1 },
    });
    // The typed "/" went with it.
    expect(live.getText()).not.toContain("/");
  });
});
