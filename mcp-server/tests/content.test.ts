import { describe, it, expect } from "vitest";
import {
  contentJsonToString,
  contentPlainText,
  contentPreview,
  contentTextFields,
  PREVIEW_LENGTH,
} from "../src/utils/content.js";

/*
 * jsonb ↔ TipTap-string normalisation (#360). The unified schema keeps note
 * and daily bodies in `content_json` (jsonb) while the MCP tools still hand
 * callers a TipTap JSON string, so these conversions sit on every read and
 * write path.
 */

const DOC = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [{ type: "text", text: "買い物メモ" }],
    },
  ],
};

describe("contentJsonToString", () => {
  it("treats an absent body as empty", () => {
    expect(contentJsonToString(null)).toBe("");
    expect(contentJsonToString(undefined)).toBe("");
  });

  it("serialises a parsed jsonb value", () => {
    expect(contentJsonToString(DOC)).toBe(JSON.stringify(DOC));
  });

  it("passes an already-stringified body through unchanged", () => {
    expect(contentJsonToString('{"type":"doc"}')).toBe('{"type":"doc"}');
  });
});

describe("contentPlainText", () => {
  it("extracts the text nodes of a TipTap document", () => {
    expect(contentPlainText(DOC)).toBe("買い物メモ");
  });

  it("returns empty for an absent body", () => {
    expect(contentPlainText(null)).toBe("");
  });

  it("falls back to the raw value when it is not TipTap JSON", () => {
    expect(contentPlainText("plain text")).toBe("plain text");
  });
});

describe("contentPreview", () => {
  it("previews a jsonb body", () => {
    expect(contentPreview(DOC)).toBe("買い物メモ");
  });

  it("previews a TipTap JSON string body (todos store one)", () => {
    expect(contentPreview(JSON.stringify(DOC))).toBe("買い物メモ");
  });

  it("caps at PREVIEW_LENGTH characters", () => {
    const long = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "x".repeat(500) }],
        },
      ],
    };
    expect(contentPreview(long)).toHaveLength(PREVIEW_LENGTH);
  });

  it("returns empty for an absent body", () => {
    expect(contentPreview(null)).toBe("");
  });
});

describe("round trip", () => {
  it("survives the jsonb → string → parse cycle a read path performs", () => {
    expect(JSON.parse(contentJsonToString(DOC))).toEqual(DOC);
  });
});

/*
 * The editable body get_note / get_todo hand out (#3043): Markdown that
 * update_note / update_todo read back into the same document.
 */
describe("contentTextFields", () => {
  const RICH = {
    type: "doc",
    content: [
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "見出し" }],
      },
      { type: "paragraph", content: [{ type: "text", text: "本文" }] },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "箇条" }] },
            ],
          },
        ],
      },
    ],
  };

  it("keeps headings, lines and lists as Markdown", () => {
    expect(contentTextFields(RICH)).toEqual({
      contentText: "# 見出し\n本文\n- 箇条",
    });
  });

  it("reads a TipTap JSON string the same as a parsed jsonb value", () => {
    expect(contentTextFields(JSON.stringify(RICH))).toEqual(
      contentTextFields(RICH),
    );
  });

  it("marks a body Markdown cannot carry back", () => {
    const withLink = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "itemLink", attrs: { targetId: "note-1", label: "設計" } },
          ],
        },
      ],
    };
    expect(contentTextFields(withLink)).toEqual({
      contentText: "[[設計]]",
      contentTextLossy: true,
    });
  });

  it("passes an absent body and legacy plain text through", () => {
    expect(contentTextFields(null)).toEqual({ contentText: "" });
    expect(contentTextFields("plain text")).toEqual({
      contentText: "plain text",
    });
  });
});
