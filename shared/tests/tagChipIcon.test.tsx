import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { TagHeadingIcon, TagPill } from "../src/components";

/*
 * #1291 — a tag's icon follows its name everywhere the name is shown.
 *
 * The chip used to draw a colour DOT, which said nothing for the tags that
 * never got a colour and nothing at all about the icon picked in the tag
 * editor. Every tag surface now resolves through the one <TagHeadingIcon>
 * path, so "edit the icon and the chips follow" holds by construction rather
 * than by each call site remembering to read `wiki_tags.icon` for itself.
 *
 * lucide stamps its component name onto the rendered <svg> (`lucide-star`,
 * `lucide-tag`), which is what lets these assert WHICH glyph came out without
 * a snapshot.
 */

/** The lucide glyph names a subtree rendered, e.g. ["star"]. */
function glyphNames(root: HTMLElement): string[] {
  return [...root.querySelectorAll("svg")]
    .map((svg) => /lucide-([a-z0-9-]+)/.exec(svg.getAttribute("class") ?? ""))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => match[1]);
}

describe("TagPill — the chip carries the tag's own icon (#1291)", () => {
  it("draws the stored icon", () => {
    const { container } = render(
      <TagPill name="work" color={null} icon="Star" />,
    );

    expect(glyphNames(container)).toEqual(["star"]);
  });

  it("falls back to the generic tag glyph when none is set", () => {
    const { container } = render(
      <TagPill name="work" color={null} icon={null} />,
    );

    // Not "no glyph": a chip without an icon still reads as a tag, which is
    // the same fallback the editor's master list has always drawn.
    expect(glyphNames(container)).toEqual(["tag"]);
  });

  it("tints the glyph with the tag colour", () => {
    const { container } = render(
      <TagPill name="work" color="#336699" icon="Star" />,
    );

    // Colour is user data, so it arrives as an inline style (the Kanban rule),
    // not as a token class.
    expect(container.querySelector("svg")).toHaveStyle({ color: "#336699" });
  });

  it("keeps the glyph decorative and the remove X the only control", () => {
    const onRemove = vi.fn();
    render(
      <TagPill
        name="work"
        color={null}
        icon="Star"
        onRemove={onRemove}
        removeLabel="Remove work"
      />,
    );

    expect(screen.getByRole("button", { name: "Remove work" })).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("is a round pill on the neutral face, its colour on the glyph (#2391)", () => {
    const { container } = render(
      <TagPill name="work" color="#336699" icon="Star" />,
    );

    const pill = container.firstElementChild as HTMLElement;
    expect(pill.className).toContain("rounded-lumen-full");
    expect(pill.className).toContain("bg-lumen-bg-secondary");
    // The link chips beside it are the squares in a kind's colour; the pill's
    // own face stays out of that language.
    expect(pill.style.backgroundColor).toBe("");
    expect(pill.style.borderColor).toBe("");
    expect(container.querySelector("svg")).toHaveStyle({ color: "#336699" });
  });

  it("shows the colour of an emoji tag on the chip's face (#3168)", () => {
    const { container } = render(
      <TagPill name="work" color="#336699" icon="🔥" />,
    );

    const pill = container.firstElementChild as HTMLElement;
    // An emoji cannot be tinted, so the face is the one place left. The class
    // stays under it, for an engine without `color-mix`.
    expect(pill.style.backgroundColor).toBe(
      "color-mix(in srgb, #336699 14%, var(--color-lumen-bg-secondary))",
    );
    expect(pill).toHaveClass("bg-lumen-bg-secondary");
    expect(pill.style.borderColor).toBe("");
    expect(pill).toHaveTextContent("🔥work");
  });

  it("leaves an emoji tag with no colour on the neutral face", () => {
    const { container } = render(
      <TagPill name="work" color={null} icon="🔥" />,
    );

    expect(container.firstElementChild).not.toHaveAttribute("style");
  });

  it("keeps the wash off a chip that already draws its colour (#3013)", () => {
    const { container, rerender } = render(
      <TagPill name="work" color="#336699" icon="🔥" swatch />,
    );
    const pill = () => container.firstElementChild as HTMLElement;
    expect(pill().style.backgroundColor).toBe("");

    rerender(
      <TagPill
        name="work"
        color="#336699"
        icon="🔥"
        choice={{ checked: true, label: "work", onChoose: vi.fn() }}
      />,
    );
    expect(pill().style.backgroundColor).toBe("");
    expect(pill().style.borderColor).not.toBe("");
    expect(pill()).not.toHaveTextContent("🔥");
  });

  it("still reads as one tag: no leftover colour dot beside the glyph", () => {
    const { container } = render(
      <TagPill name="work" color="#336699" icon="Star" />,
    );

    // The dot and the tinted glyph said the same thing twice.
    expect(container.querySelectorAll(".rounded-full")).toHaveLength(0);
  });
});

describe("TagHeadingIcon — what a tag's `icon` may hold (#3168)", () => {
  it("draws an emoji as text, in the box of a line icon of that size", () => {
    const { container } = render(
      <TagHeadingIcon icon="👨‍👩‍👧" color="#336699" size={12} />,
    );

    const box = container.firstElementChild as HTMLElement;
    expect(box).toHaveTextContent("👨‍👩‍👧");
    expect(container.querySelector("svg")).toBeNull();
    // tokens.css lifts a line icon to this floor; the box has to follow, or a
    // row's columns would move with the kind of glyph a tag wears.
    const side = "max(12px, var(--spacing-lumen-icon-min))";
    expect(box.style.width).toBe(side);
    expect(box.style.height).toBe(side);
    expect(box).toHaveClass("shrink-0", "leading-none");
    expect(box.style.fontFamily).toContain("Apple Color Emoji");
    expect(box.style.fontFamily).toContain("Segoe UI Emoji");
    // An emoji keeps its own colours, and the tag's name is always next to it.
    expect(box.style.color).toBe("");
    expect(box).toHaveAttribute("aria-hidden", "true");
  });

  it("draws a name as its line icon, as before", () => {
    const { container } = render(
      <TagHeadingIcon icon="Star" color="#336699" />,
    );

    expect(glyphNames(container)).toEqual(["star"]);
    expect(container.querySelector("svg")).toHaveStyle({ color: "#336699" });
  });

  it("draws the default for an ASCII value nobody curated", () => {
    const { container } = render(<TagHeadingIcon icon="Airplay" color={null} />);

    expect(glyphNames(container)).toEqual(["tag"]);
    expect(container).not.toHaveTextContent("Airplay");
  });
});
