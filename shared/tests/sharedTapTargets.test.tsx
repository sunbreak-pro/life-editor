import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  Button,
  ConfirmDialog,
  IconButton,
  Input,
  RightSidebar,
  RightSidebarToggle,
  SegmentedControl,
  MobileDrawer,
  UndoRedoButtons,
} from "../src/components";
import {
  CARD_BTN_TAP,
  ICON_TAP_NARROW,
  SEGMENT_NARROW,
  WRAP_BTN_TAP,
} from "../src/components/styleTokens";
import { RightSidebarProvider } from "../src/context";

/*
 * #1512 — the touch floor on the SHARED mobile chrome. Since #2673 an icon-only
 * control reads one 40px token; a labelled one keeps 2.75rem.
 *
 * The audit that filed the issue measured `getBoundingClientRect()` at 390px
 * width. jsdom has no layout (CLAUDE.md §7.1), so nothing here can re-measure
 * that: every assertion pins the CLASS CONTRACT that produces the size, which
 * is what the rest of the repo's sizing guards do (segmentedControl.test.tsx
 * says so in as many words, and web/tests/taskListCheckboxSize.test.ts is the
 * same shape).
 *
 * The per-section rows the issue also lists — the briefing mood stars, the
 * schedule move buttons, the settings cards, the trash actions — are NOT here.
 * They belong to their section lanes; this file covers only the parts every
 * section shares.
 *
 * Two floors, because the components divide into two kinds:
 *   `min-h-lumen-tap-touch …`        — the control renders ONLY on narrow.
 *   `max-md:min-h-lumen-tap-touch …` — one component draws both the Desktop and
 *                                      the narrow instance, so the floor has to
 *                                      be conditional or Desktop grows with it.
 * `min-*` and never `h-11`, because `cn` is a plain string join: two utilities
 * for one property are settled by Tailwind's emit order, not by call order
 * (rules/frontend.md §Gotchas, #830).
 */

function renderToggle(variant: "panel" | "hamburger") {
  return render(
    <RightSidebarProvider>
      <RightSidebarToggle
        variant={variant}
        openLabel="Open details"
        closeLabel="Hide details"
      />
      <RightSidebar
        title="Details"
        emptyLabel="Nothing selected yet"
        resizeLabel="Resize details panel"
      />
    </RightSidebarProvider>,
  );
}

describe("#1512 — shared narrow chrome meets the touch floor", () => {
  it("floors the drawer hamburger in BOTH directions", () => {
    renderToggle("hamburger");
    const btn = screen.getByRole("button", { name: "Open details" });
    expect(btn).toHaveClass("min-h-lumen-tap-touch");
    // The half the old TAP_TARGET_TALL could not buy: its `inset-x-0` held the
    // hit area to the control's own width, so the target stayed 36px wide.
    expect(btn).toHaveClass("min-w-lumen-tap-touch");
    // And the pseudo-element is gone rather than left doubling the box.
    expect(btn).not.toHaveClass("after:h-11");
  });

  it("leaves the DESKTOP panel toggle at its mouse size", () => {
    renderToggle("panel");
    const btn = screen.getByRole("button", { name: "Open details" });
    expect(btn).toHaveClass("h-7", "w-7");
    expect(btn).not.toHaveClass("min-h-lumen-tap-touch");
  });

  it("floors the mobile drawer's close button", () => {
    render(
      <RightSidebarProvider>
        <RightSidebarToggle
          variant="hamburger"
          openLabel="Open details"
          closeLabel="Hide details"
        />
        <MobileDrawer
          title="Details"
          closeLabel="Close details"
          emptyLabel="Nothing selected yet"
        />
      </RightSidebarProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Open details" }));
    // Unconditional: MobileDrawer is the only component that draws this button
    // (#1284 took the Desktop one; #2279 moved it out of the dropped header).
    const close = screen.getByRole("button", { name: "Close details" });
    expect(close).toHaveClass("min-h-lumen-tap-touch", "min-w-lumen-tap-touch");
    expect(close).not.toHaveClass("h-7");
  });

  it("floors Undo/Redo on narrow ONLY — the same pair draws the Desktop header", () => {
    render(
      <UndoRedoButtons
        canUndo
        canRedo
        onUndo={() => {}}
        onRedo={() => {}}
        undoLabel="Undo"
        redoLabel="Redo"
      />,
    );
    for (const name of ["Undo", "Redo"]) {
      const btn = screen.getByRole("button", { name });
      expect(btn).toHaveClass(...ICON_TAP_NARROW.split(" "));
      // Unprefixed, the phone's square would reach the Desktop header row too.
      expect(btn).not.toHaveClass("size-lumen-control-narrow");
      // The painted mouse-size box is unchanged.
      expect(btn).toHaveClass("size-8");
    }
  });

  it("floors the confirm dialog's buttons on narrow, not on Desktop", () => {
    render(
      <ConfirmDialog
        open
        message="Delete this note?"
        confirmLabel="Delete"
        cancelLabel="Cancel"
        danger
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    for (const name of ["Delete", "Cancel"]) {
      const btn = screen.getByRole("button", { name });
      expect(btn).toHaveClass("max-md:min-h-11");
      // The floor rides ON TOP of size="sm" rather than replacing it, so the
      // padding and type step stay exactly what Desktop has today.
      expect(btn).toHaveClass("h-7");
      expect(btn).not.toHaveClass("min-h-11");
    }
  });

  it("draws the narrow tab band at the one control height", () => {
    // Both the drawn band and what can be pressed, by the owner's decision of
    // 2026-12-28: the 2.75rem ::after this size used to hang is gone.
    render(
      <SegmentedControl
        options={[
          { id: "morning", label: "朝刊" },
          { id: "evening", label: "夕刊" },
        ]}
        value="morning"
        onChange={() => {}}
        size="sm"
        label="Edition"
      />,
    );
    const tab = screen.getByRole("tab", { name: "朝刊" });
    expect(tab).toHaveClass(...SEGMENT_NARROW.split(" "));
    expect(tab).not.toHaveClass("after:h-11");
  });

  /*
   * The in-panel size. Under `singleLineLabels` the track wraps into two rows
   * whose neighbours sit 2px apart, so a hit area taller than the gutter would
   * reach over the row above.
   */
  it.each([false, true])(
    "draws an md segment the same way (singleLineLabels=%s)",
    (singleLineLabels) => {
      render(
        <SegmentedControl
          options={[
            { id: "flow", label: "今日の流れ" },
            { id: "repeats", label: "繰り返し" },
          ]}
          value="flow"
          onChange={() => {}}
          singleLineLabels={singleLineLabels}
          label="Detail tabs"
        />,
      );
      const tab = screen.getByRole("tab", { name: "今日の流れ" });
      expect(tab).toHaveClass(...SEGMENT_NARROW.split(" "));
      // Desktop keeps the height it is drawn at.
      expect(tab).toHaveClass("py-1.5");
      expect(tab).not.toHaveClass("after:h-11");
    },
  );
});

/*
 * #3215 — the shared parts carry the phone height themselves, so a call site
 * adds none. Each keeps the size class it has on Desktop: `max-md:` is emitted
 * after it and wins on a phone only.
 */
describe("#3215 — the shared parts' phone height", () => {
  it.each([
    ["sm", "h-7"],
    ["md", "h-9"],
    ["lg", "h-11"],
  ] as const)("Button %s", (size, desktop) => {
    render(<Button size={size}>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass(
      desktop,
      ...WRAP_BTN_TAP.split(" "),
    );
  });

  it.each([
    ["sm", ["h-6", "w-6"]],
    ["md", ["h-8", "w-8"]],
    ["lg", ["h-10", "w-10"]],
  ] as const)("IconButton %s", (size, desktop) => {
    render(<IconButton size={size} icon={<i />} label="Edit" />);
    expect(screen.getByRole("button", { name: "Edit" })).toHaveClass(
      ...desktop,
      ...ICON_TAP_NARROW.split(" "),
    );
  });

  it("Input", () => {
    render(<Input aria-label="Name" />);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveClass(
      "h-9",
      ...CARD_BTN_TAP.split(" "),
    );
  });
});
