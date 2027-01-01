/*
 * Tag heading icon (#311 / #364).
 *
 * Renders what a wiki_tag's `icon` holds: a lucide icon tinted with the tag
 * colour, an emoji (#3168), or the generic Tag when it has none. Every tag
 * heading (desktop list + its mobile twin) draws the identical glyph, so it
 * lives here as one component instead of being re-resolved at each call site.
 *
 * WHY createElement and not `const Icon = ...; <Icon />`: a capitalized local
 * assigned during render reads as "component created during render" to
 * react-hooks/static-components, which web's eslint enforces in CI (#364).
 * Resolving straight into createElement keeps the same output without the
 * render-time declaration.
 *
 * #1291 made this the ONE read path for a stored icon everywhere a tag's name
 * is shown — headings, the master list, the Tag hub, and now the chips. That is
 * what makes "edit the icon and every surface follows" true by construction
 * rather than by remembering to update each call site. Chips sit in smaller
 * type than a heading, hence `size`.
 */

import { createElement } from "react";
import { Tag } from "lucide-react";

import { isEmojiGlyph, resolveTagIcon } from "./tagIcon";

export interface EmojiGlyphProps {
  emoji: string;
  /** Side of the square box, as a CSS length. */
  size: string;
}

/**
 * One emoji in a square box, in the place of a line icon of that size.
 *
 * An emoji font draws wider than its font size (Segoe UI Emoji advances 1.37em),
 * so the font is 0.8 of the box and the box is fixed. Hidden from assistive tech
 * like the line icons: the tag's name is always next to it.
 */
export function EmojiGlyph({ emoji, size }: EmojiGlyphProps) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center leading-none"
      style={{
        width: size,
        height: size,
        fontSize: `calc(${size} * 0.8)`,
        fontFamily:
          '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif',
      }}
    >
      {emoji}
    </span>
  );
}

export interface TagHeadingIconProps {
  /** Stored lucide icon name or emoji, or null → the generic Tag glyph. */
  icon: string | null;
  /**
   * Tag tint; null (untagged / no colour) falls back to the secondary text
   * token. An emoji keeps its own colours.
   */
  color: string | null;
  /** Glyph size in px. Default 15 = the heading size every pre-#1291 caller drew. */
  size?: number;
}

export function TagHeadingIcon({
  icon,
  color,
  size = 15,
}: TagHeadingIconProps) {
  if (isEmojiGlyph(icon)) {
    return (
      <EmojiGlyph
        emoji={icon}
        // The floor tokens.css puts under every line icon, so a row keeps its
        // height and its columns whichever of the two a tag wears.
        size={`max(${size}px, var(--spacing-lumen-icon-min))`}
      />
    );
  }
  return createElement(resolveTagIcon(icon) ?? Tag, {
    size,
    "aria-hidden": true,
    className: "shrink-0 text-lumen-text-secondary",
    style: color ? { color } : undefined,
  });
}
