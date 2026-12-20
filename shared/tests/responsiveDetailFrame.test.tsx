import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ResponsiveDetailFrame } from "../src/components";
import {
  DetailFooterCommit,
  DetailKindBand,
} from "../src/components/ResponsiveDetailFrame";

/*
 * ResponsiveDetailFrame (#889) — the width picks the frame, the caller keeps
 * the body and the close.
 *
 * Schedule's two returns each used to spell the frame out for the event editor
 * and the todo detail: an ItemDetailOverlay in the wide branch, a BottomSheet
 * in the narrow one, with the same title, the same body and the same close
 * guard copied between them. What these cases pin is the part that made the
 * copies dangerous rather than merely long — that both frames render the SAME
 * children and route their close to the SAME handler, whichever one the width
 * chose.
 */

function renderFrame(over?: { wide?: boolean; open?: boolean }) {
  const onClose = vi.fn();
  render(
    <ResponsiveDetailFrame
      wide={over?.wide ?? true}
      open={over?.open ?? true}
      title="Details"
      closeLabel="Close"
      onClose={onClose}
    >
      <p>the body</p>
    </ResponsiveDetailFrame>,
  );
  return { onClose };
}

describe("ResponsiveDetailFrame", () => {
  it("shows the same body on either width", () => {
    renderFrame({ wide: true });
    screen.getByText("the body");
    // #2219: the title names the dialog; no frame draws it as a heading.
    screen.getByRole("dialog", { name: "Details" });
  });

  it("shows the same body in the narrow frame", () => {
    renderFrame({ wide: false });
    screen.getByText("the body");
    // #2219: the title names the dialog; no frame draws it as a heading.
    screen.getByRole("dialog", { name: "Details" });
  });

  it("routes the wide frame's Escape to the caller's handler", () => {
    // The one guard the host wires (discard-changes) has to be reachable from
    // both layouts — losing it on one of them was the hazard the two literals
    // carried. Escape is one of the overlay's exits; #2219 added the corner
    // close as the other (pinned in detailKindGlyph.test.tsx).
    const wide = renderFrame({ wide: true });
    fireEvent.keyDown(document, { key: "Escape" });
    expect(wide.onClose).toHaveBeenCalledTimes(1);
  });

  it("routes the narrow frame's close to the caller's handler too", () => {
    const narrow = renderFrame({ wide: false });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(narrow.onClose).toHaveBeenCalledTimes(1);
  });

  it("renders nothing while closed, on either width", () => {
    renderFrame({ wide: true, open: false });
    expect(screen.queryByText("the body")).toBeNull();
  });

  it("renders nothing while the narrow frame is closed", () => {
    renderFrame({ wide: false, open: false });
    expect(screen.queryByText("the body")).toBeNull();
  });
});

/*
 * #3166 — the band's back button belongs to the phone's sheet alone: the
 * Desktop overlay keeps Escape and the backdrop, and a band outside any frame
 * has no screen to leave.
 */
describe("DetailKindBand — the back button (#3166)", () => {
  function renderBand(where: "sheet" | "overlay" | "bare") {
    const onBack = vi.fn();
    const band = (
      <DetailKindBand
        kind="event"
        label="Edit event"
        back={{ label: "Back", onBack }}
      />
    );
    render(
      where === "bare" ? (
        band
      ) : (
        <ResponsiveDetailFrame
          wide={where === "overlay"}
          open
          title="Details"
          closeLabel="Close"
          onClose={() => {}}
        >
          {band}
        </ResponsiveDetailFrame>
      ),
    );
    return { onBack };
  }

  it("draws it before the band in the sheet and hands the press over", () => {
    const { onBack } = renderBand("sheet");
    const back = screen.getByRole("button", { name: "Back" });
    expect(back.nextElementSibling).toBe(
      screen.getByRole("heading", { name: "Edit event" }),
    );
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it.each(["overlay", "bare"] as const)("draws none in the %s", (where) => {
    renderBand(where);
    screen.getByRole("heading", { name: "Edit event" });
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });
});

describe("DetailFooterCommit (#3166)", () => {
  it("holds its buttons as one right-hand item that does not fold on a phone", () => {
    render(
      <DetailFooterCommit>
        <button type="button">Cancel</button>
        <button type="button">Save</button>
      </DetailFooterCommit>,
    );
    const commit = screen.getByRole("button", { name: "Save" }).parentElement!;
    expect(screen.getByRole("button", { name: "Cancel" }).parentElement).toBe(
      commit,
    );
    expect(commit).toHaveClass(
      "ml-auto",
      "max-md:shrink-0",
      "max-md:whitespace-nowrap",
      "max-md:gap-2",
    );
  });
});
