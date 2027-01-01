// @vitest-environment node (#1079 — this suite touches no DOM)
import { describe, expect, it } from "vitest";
import {
  filterTagEmoji,
  TAG_EMOJI_CHOICES,
  TAG_EMOJI_GROUPS,
} from "../src/components/tagEmoji";
import {
  emojiChipStyle,
  isEmojiGlyph,
  isKnownGlyph,
  TAG_ICON_CHOICES,
} from "../src/components/tagIcon";

/*
 * #3168 — the emoji a tag can wear, and the one rule that tells a stored emoji
 * from a stored icon name.
 */

describe("the emoji table", () => {
  it("offers 150 emoji in nine groups, none of them twice", () => {
    expect(TAG_EMOJI_GROUPS).toHaveLength(9);
    expect(TAG_EMOJI_CHOICES).toHaveLength(150);
    expect(new Set(TAG_EMOJI_CHOICES).size).toBe(150);
    expect(new Set(TAG_EMOJI_GROUPS.map((group) => group.id)).size).toBe(9);
  });

  it("holds nothing that would be read back as an icon name", () => {
    expect(TAG_EMOJI_CHOICES.filter((emoji) => !isEmojiGlyph(emoji))).toEqual(
      [],
    );
  });

  it("gives every emoji an English name and a Japanese word to search by", () => {
    for (const group of TAG_EMOJI_GROUPS) {
      for (const [emoji, name, words] of group.items) {
        // Lower case, because the query is folded and the name is not.
        expect(name, emoji).toMatch(/^[a-z][a-z -]*$/);
        // A double space would be an empty word, which matches every query.
        expect(words, emoji).toMatch(/^\S+( \S+)*$/);
        expect(words, emoji).toMatch(/[぀-ヿ㐀-鿿]/);
      }
    }
  });
});

describe("isEmojiGlyph", () => {
  it("says no to every curated icon name, and to no value at all", () => {
    expect(TAG_ICON_CHOICES.filter((name) => isEmojiGlyph(name))).toEqual([]);
    expect(isEmojiGlyph("NotAnIconName")).toBe(false);
    expect(isEmojiGlyph("")).toBe(false);
    expect(isEmojiGlyph(null)).toBe(false);
  });

  it("says yes to an emoji the table does not hold", () => {
    // An entry taken out of the table must still draw on the tags wearing it.
    expect(TAG_EMOJI_CHOICES).not.toContain("🦊");
    expect(isEmojiGlyph("🦊")).toBe(true);
    // One that is a single code unit, and one that starts with an ASCII digit.
    expect(isEmojiGlyph("☂")).toBe(true);
    expect(isEmojiGlyph("1️⃣")).toBe(true);
  });
});

describe("isKnownGlyph", () => {
  it("takes an emoji and a curated name, and not a retired one", () => {
    expect(isKnownGlyph("🔥")).toBe(true);
    expect(isKnownGlyph("Star")).toBe(true);
    expect(isKnownGlyph("Airplay")).toBe(false);
  });
});

describe("emojiChipStyle", () => {
  it("washes the chip only when there is an emoji and a colour", () => {
    expect(emojiChipStyle("🔥", "#336699")?.backgroundColor).toContain(
      "#336699 14%",
    );
    expect(emojiChipStyle("🔥", null)).toBeUndefined();
    expect(emojiChipStyle("Star", "#336699")).toBeUndefined();
    expect(emojiChipStyle(null, "#336699")).toBeUndefined();
  });
});

describe("filterTagEmoji", () => {
  it("returns the whole table, in order, for an empty query", () => {
    expect(filterTagEmoji("")).toEqual(TAG_EMOJI_CHOICES);
    expect(filterTagEmoji("  ")).toEqual(TAG_EMOJI_CHOICES);
  });

  it("finds by kana, by kanji, by half a word, and by the English name", () => {
    expect(filterTagEmoji("すし")).toEqual(["🍣"]);
    expect(filterTagEmoji("寿司")).toEqual(["🍣"]);
    expect(filterTagEmoji("きんと")).toContain("💪");
    expect(filterTagEmoji("sush")).toEqual(["🍣"]);
    expect(filterTagEmoji("Red Heart")).toEqual(["❤️"]);
  });

  it("ignores case on the Latin words of the Japanese column too", () => {
    expect(filterTagEmoji("pc")).toEqual(["💻"]);
  });

  it("finds the emoji itself, as the system's emoji keyboard types it", () => {
    expect(filterTagEmoji("🔥")).toEqual(["🔥"]);
  });

  it("returns nothing for a query no emoji answers", () => {
    expect(filterTagEmoji("ぬりかべ")).toEqual([]);
  });
});
