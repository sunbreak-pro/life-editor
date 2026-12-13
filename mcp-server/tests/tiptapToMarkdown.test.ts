import { describe, it, expect } from "vitest";
import { markdownToTiptap } from "../src/utils/markdownToTiptap.js";
import {
  roundTripsThroughMarkdown,
  tiptapToMarkdown,
} from "../src/utils/tiptapToMarkdown.js";
import {
  callout,
  doc,
  table,
  type TipTapNode,
} from "../src/utils/tiptapJsonBuilder.js";

/*
 * TipTap → Markdown, the inverse of markdownToTiptap (#3043). get_note /
 * get_todo tell the caller to edit `contentText` and write it back, so the
 * property that matters is the round trip: Markdown → TipTap → Markdown gives
 * the same text, and TipTap → Markdown → TipTap gives the same document.
 */

/** Every block the parser reads, in one body. */
const RICH = [
  "# 週の計画",
  "前置きの段落に **太字** と *斜体* と ~~取り消し~~ と `code` がある。",
  "",
  "## やること",
  "- 牛乳を買う",
  "- 本を返す",
  "1. 朝",
  "2. 夜",
  "- [ ] 未完了のタスク",
  "- [x] 済んだタスク",
  "> 引用の 1 行目",
  "> 引用の 2 行目",
  "> [!WARNING]",
  "> 注記の本文",
  "```ts",
  "const a = 1;",
  "",
  "const b = 2;",
  "```",
  "<details>",
  "<summary>折りたたみ</summary>",
  "中の段落",
  "- 中の箇条",
  "</details>",
  "---",
  "### 終わり",
].join("\n");

describe("tiptapToMarkdown", () => {
  it("gives back the Markdown the parser read, line for line", () => {
    expect(tiptapToMarkdown(markdownToTiptap(RICH))).toBe(RICH);
  });

  it("keeps the document's shape through Markdown and back", () => {
    const stored = markdownToTiptap(RICH);
    const back = markdownToTiptap(tiptapToMarkdown(stored));
    expect(back).toEqual(stored);
    expect(roundTripsThroughMarkdown(stored)).toBe(true);
  });

  it("keeps empty paragraphs as empty lines, without adding any", () => {
    const body = "上\n\n\n下\n";
    const stored = markdownToTiptap(body);
    expect(tiptapToMarkdown(stored)).toBe(body);
    expect(markdownToTiptap(tiptapToMarkdown(stored))).toEqual(stored);
  });

  it("renders an empty document as an empty string", () => {
    expect(tiptapToMarkdown({ type: "doc", content: [] })).toBe("");
    expect(tiptapToMarkdown(null)).toBe("");
    expect(roundTripsThroughMarkdown({ type: "doc", content: [] })).toBe(true);
  });

  it("names each callout color's alert kind, NOTE when none fits", () => {
    const md = tiptapToMarkdown(
      doc(
        callout(
          [{ type: "paragraph", content: [{ type: "text", text: "a" }] }],
          {
            color: "red",
          },
        ),
        // The builder's default (what generate_content writes) has no kind
        // of its own; the icon names it.
        callout([
          { type: "paragraph", content: [{ type: "text", text: "b" }] },
        ]),
        callout([{ type: "paragraph" }], { iconName: "X", color: "default" }),
      ),
    );
    expect(md).toBe(
      ["> [!CAUTION]", "> a", "> [!TIP]", "> b", "> [!NOTE]", ">"].join("\n"),
    );
  });

  it("drops a code language the fence cannot spell, keeping the block", () => {
    const stored = doc({
      type: "codeBlock",
      attrs: { language: "c++" },
      content: [{ type: "text", text: "int x;" }],
    });
    expect(tiptapToMarkdown(stored)).toBe("```\nint x;\n```");
    expect(roundTripsThroughMarkdown(stored)).toBe(false);
  });

  it("accepts what the editor stores: extra attrs and split text runs", () => {
    const stored: TipTapNode = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2, textAlign: null },
          content: [{ type: "text", text: "見出し" }],
        },
        {
          type: "paragraph",
          attrs: { textAlign: null },
          content: [
            { type: "text", text: "前" },
            { type: "text", text: "後" },
          ],
        },
        {
          type: "orderedList",
          attrs: { start: 1, type: null },
          content: [
            {
              type: "listItem",
              content: [
                { type: "paragraph", content: [{ type: "text", text: "一" }] },
              ],
            },
          ],
        },
        {
          type: "codeBlock",
          attrs: { language: null },
          content: [{ type: "text", text: "x" }],
        },
      ],
    };
    expect(tiptapToMarkdown(stored)).toBe(
      "## 見出し\n前後\n1. 一\n```\nx\n```",
    );
    expect(roundTripsThroughMarkdown(stored)).toBe(true);
  });
});

describe("roundTripsThroughMarkdown — what Markdown cannot carry back", () => {
  const para = (...content: TipTapNode[]): TipTapNode => ({
    type: "paragraph",
    content,
  });
  const text = (t: string, marks?: string[]): TipTapNode => ({
    type: "text",
    text: t,
    ...(marks ? { marks: marks.map((type) => ({ type })) } : {}),
  });

  it("flags a table, rendered as pipe rows", () => {
    const stored = doc(table(["名前", "数"], [["牛乳", "2"]]));
    expect(tiptapToMarkdown(stored)).toBe(
      "| 名前 | 数 |\n| --- | --- |\n| 牛乳 | 2 |",
    );
    expect(roundTripsThroughMarkdown(stored)).toBe(false);
  });

  it("flags an item link, rendered as [[label]]", () => {
    const stored = doc(
      para(text("参照 "), {
        type: "itemLink",
        attrs: { targetId: "note-1", label: "設計" },
      }),
    );
    expect(tiptapToMarkdown(stored)).toBe("参照 [[設計]]");
    expect(roundTripsThroughMarkdown(stored)).toBe(false);
  });

  it("flags a nested list, rendered indented", () => {
    const stored = doc({
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            para(text("親")),
            {
              type: "bulletList",
              content: [{ type: "listItem", content: [para(text("子"))] }],
            },
          ],
        },
      ],
    });
    expect(tiptapToMarkdown(stored)).toBe("- 親\n  - 子");
    expect(roundTripsThroughMarkdown(stored)).toBe(false);
  });

  it("flags a hard break and a link mark", () => {
    expect(
      roundTripsThroughMarkdown(
        doc(para(text("一"), { type: "hardBreak" }, text("二"))),
      ),
    ).toBe(false);
    expect(roundTripsThroughMarkdown(doc(para(text("site", ["link"]))))).toBe(
      false,
    );
  });

  it("flags text the parser would read as Markdown", () => {
    // "#tag" at the start of a line is a heading to the parser.
    expect(roundTripsThroughMarkdown(doc(para(text("#tag メモ"))))).toBe(false);
  });

  it("flags two lists in a row, which the parser would merge", () => {
    const stored = markdownToTiptap("- a");
    const twice = doc(stored.content[0], stored.content[0]);
    expect(roundTripsThroughMarkdown(twice)).toBe(false);
  });

  it("flags a body that is not a TipTap document", () => {
    expect(roundTripsThroughMarkdown({ type: "paragraph" })).toBe(false);
  });
});
