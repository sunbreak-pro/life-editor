import { describe, it, expect } from "vitest";
import { markdownToTiptap } from "../src/utils/markdownToTiptap.js";
import {
  doc,
  heading,
  table,
  type TipTapNode,
} from "../src/utils/tiptapJsonBuilder.js";
import {
  roundTripsThroughMarkdown,
  tiptapToMarkdown,
} from "../src/utils/tiptapToMarkdown.js";

/*
 * GFM tables in the Markdown every body writer takes (#3044). Before this,
 * a table could only be written through generate_content; the parser turned
 * `| a | b |` into paragraphs of pipes.
 */

const bold = (text: string): TipTapNode => ({
  type: "paragraph",
  content: [{ type: "text", text, marks: [{ type: "bold" }] }],
});

describe("markdownToTiptap — GFM tables", () => {
  it("builds the table nodes the editor reads, header row first", () => {
    const parsed = markdownToTiptap(
      ["| 名前 | 数 |", "| --- | --- |", "| 牛乳 | 2 |", "| 卵 | 6 |"].join(
        "\n",
      ),
    );
    expect(parsed.content).toEqual([
      table(
        ["名前", "数"],
        [
          ["牛乳", "2"],
          ["卵", "6"],
        ],
      ),
    ]);
    const [header, body] = parsed.content[0].content!;
    expect(header.content!.map((c) => c.type)).toEqual([
      "tableHeader",
      "tableHeader",
    ]);
    expect(body.content!.map((c) => c.type)).toEqual([
      "tableCell",
      "tableCell",
    ]);
  });

  it("reads inline marks inside cells", () => {
    const parsed = markdownToTiptap("| **重要** |\n| --- |\n| **済** |");
    expect(parsed.content).toEqual([table([bold("重要")], [[bold("済")]])]);
  });

  it("takes rows without outer pipes and with alignment colons", () => {
    const parsed = markdownToTiptap("a | b\n:-- | --:\n1 | 2");
    expect(parsed.content).toEqual([table(["a", "b"], [["1", "2"]])]);
  });

  it("pads a short row and cuts a long one to the header's width", () => {
    const parsed = markdownToTiptap(
      "| a | b |\n| --- | --- |\n| 1 |\n| 1 | 2 | 3 |",
    );
    expect(parsed.content).toEqual([
      table(
        ["a", "b"],
        [
          ["1", ""],
          ["1", "2"],
        ],
      ),
    ]);
  });

  it("reads `\\|` as a pipe inside a cell", () => {
    const parsed = markdownToTiptap("| a \\| b | c |\n| --- | --- |");
    expect(parsed.content).toEqual([table(["a | b", "c"], [])]);
  });

  it("ends the table at a blank line or a line without a pipe", () => {
    const parsed = markdownToTiptap(
      "| a |\n| --- |\n| 1 |\n\n| b |\n| --- |\n| 2 |\n後",
    );
    expect(parsed.content.map((n) => n.type)).toEqual([
      "table",
      "paragraph",
      "table",
      "paragraph",
    ]);
  });

  it("reads a table inside a <details> toggle", () => {
    const parsed = markdownToTiptap(
      "<details>\n<summary>表</summary>\n| a |\n| --- |\n| 1 |\n</details>",
    );
    const body = parsed.content[0].content![1];
    expect(body.content).toEqual([table(["a"], [["1"]])]);
  });

  it("leaves pipes as text when there is no delimiter row", () => {
    const parsed = markdownToTiptap("| a | b |\n| 1 | 2 |");
    expect(parsed.content.map((n) => n.type)).toEqual([
      "paragraph",
      "paragraph",
    ]);
  });

  it("leaves pipes as text when the delimiter row has another width", () => {
    const parsed = markdownToTiptap("| a | b |\n| --- |");
    expect(parsed.content.map((n) => n.type)).toEqual([
      "paragraph",
      "paragraph",
    ]);
  });

  it("does not take a lone --- under a line with a pipe for a table", () => {
    // A thematic break needs no pipe; the delimiter row does.
    const parsed = markdownToTiptap("a | b\n---");
    expect(parsed.content.map((n) => n.type)).toEqual([
      "paragraph",
      "horizontalRule",
    ]);
  });
});

describe("markdownToTiptap — headings need a space after # (#3116)", () => {
  it("keeps a leading #2361 as paragraph text", () => {
    expect(markdownToTiptap("#2361 の一覧").content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "#2361 の一覧" }] },
    ]);
  });

  it("still reads '# 見出し' as a heading", () => {
    expect(markdownToTiptap("# 見出し").content).toEqual([
      {
        type: "heading",
        attrs: { level: 1 },
        content: [{ type: "text", text: "見出し" }],
      },
    ]);
  });

  it("keeps ###Title as paragraph text", () => {
    expect(markdownToTiptap("###Title").content[0].type).toBe("paragraph");
  });
});

describe("markdownToTiptap — four heading levels (#3155)", () => {
  it("reads one # to four as levels 1 to 4", () => {
    for (const level of [1, 2, 3, 4] as const) {
      expect(markdownToTiptap(`${"#".repeat(level)} 題`).content).toEqual([
        heading(level, "題"),
      ]);
    }
  });

  it("takes ##### and ###### down to level 4, the last the app offers", () => {
    for (const hashes of ["#####", "######"]) {
      expect(markdownToTiptap(`${hashes} 題`).content).toEqual([
        heading(4, "題"),
      ]);
    }
  });

  it("keeps #### through Markdown → TipTap → Markdown", () => {
    const body = "### 親\n#### 題\n本文";
    const stored = markdownToTiptap(body);
    expect(tiptapToMarkdown(stored)).toBe(body);
    expect(roundTripsThroughMarkdown(stored)).toBe(true);
  });

  it("still flags a stored level 5 or 6, which would come back as 4", () => {
    // The editor's schema takes six levels, so a pasted h5 can be stored.
    for (const level of [5, 6]) {
      const stored = doc({
        type: "heading",
        attrs: { level },
        content: [{ type: "text", text: "題" }],
      });
      expect(tiptapToMarkdown(stored)).toBe(`${"#".repeat(level)} 題`);
      expect(roundTripsThroughMarkdown(stored)).toBe(false);
    }
  });
});
