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
        // The builder's default (what the retired generate_content wrote)
        // has no kind of its own; the icon names it.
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

/*
 * Tables (#3044): get_note → update_note has to keep a table a table, now
 * that the parser reads GFM tables and generate_content is gone.
 */
describe("tiptapToMarkdown — tables", () => {
  const cell = (
    type: "tableHeader" | "tableCell",
    paragraphContent: TipTapNode[],
  ): TipTapNode => ({
    type,
    // What the web editor stores on every cell.
    attrs: { colspan: 1, rowspan: 1, colwidth: null },
    content: [{ type: "paragraph", content: paragraphContent }],
  });

  it("writes a table as GFM and reads the same table back", () => {
    const stored = doc(table(["名前", "数"], [["牛乳", "2"]]));
    const md = tiptapToMarkdown(stored);
    expect(md).toBe("| 名前 | 数 |\n| --- | --- |\n| 牛乳 | 2 |");
    expect(markdownToTiptap(md)).toEqual(stored);
    expect(roundTripsThroughMarkdown(stored)).toBe(true);
  });

  it("round-trips the table the editor stores, attrs and all", () => {
    const stored = doc({
      type: "table",
      attrs: { name: null },
      content: [
        {
          type: "tableRow",
          content: [
            cell("tableHeader", [{ type: "text", text: "品目" }]),
            cell("tableHeader", [{ type: "text", text: "メモ" }]),
          ],
        },
        {
          type: "tableRow",
          content: [
            cell("tableCell", [
              { type: "text", text: "A|B", marks: [{ type: "bold" }] },
            ]),
            cell("tableCell", []),
          ],
        },
      ],
    });
    const md = tiptapToMarkdown(stored);
    // The pipe inside the cell is escaped, the empty cell stays a cell.
    expect(md.split("\n")[2]).toBe("| **A\\|B** |  |");
    expect(roundTripsThroughMarkdown(stored)).toBe(true);
  });

  it("keeps the blocks around a table in place", () => {
    const body = "# 買い物\n| 品目 | 数 |\n| --- | --- |\n| 卵 | 6 |\n\n後の段落";
    const stored = markdownToTiptap(body);
    expect(stored.content.map((n) => n.type)).toEqual([
      "heading",
      "table",
      "paragraph",
      "paragraph",
    ]);
    expect(tiptapToMarkdown(stored)).toBe(body);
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

  it("flags a table without a header row, which GFM cannot spell", () => {
    const stored = doc({
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [{ type: "tableCell", content: [para(text("牛乳"))] }],
        },
      ],
    });
    expect(tiptapToMarkdown(stored)).toBe("| 牛乳 |");
    expect(roundTripsThroughMarkdown(stored)).toBe(false);
  });

  it("flags merged cells and a table name", () => {
    const merged = doc(table(["a", "b"], [["1", "2"]]));
    merged.content[0].content![1].content![0].attrs = { colspan: 2 };
    expect(roundTripsThroughMarkdown(merged)).toBe(false);

    const named = doc({
      ...table(["a"], [["1"]]),
      attrs: { name: "買い物" },
    });
    expect(roundTripsThroughMarkdown(named)).toBe(false);
  });

  it("flags a cell holding more than one paragraph", () => {
    const stored = doc(table(["a"], [["1"]]));
    stored.content[0].content![1].content![0].content!.push(para(text("2")));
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
    // "# tag" at the start of a line is a heading to the parser.
    expect(roundTripsThroughMarkdown(doc(para(text("# tag メモ"))))).toBe(
      false,
    );
  });

  it("does not flag a leading #tag, which stays a paragraph (#3116)", () => {
    expect(roundTripsThroughMarkdown(doc(para(text("#tag メモ"))))).toBe(true);
  });

  /*
   * #3148: the editor lets the user pick a callout's emoji and one of six
   * colors. Writing the Markdown back would drop the emoji, and turn a color
   * no alert kind carries into one that is.
   */
  it.each(["NOTE", "TIP", "WARNING", "IMPORTANT", "CAUTION"])(
    "does not flag a callout as `> [!%s]` made it, before or after the editor saved it",
    (kind) => {
      const stored = markdownToTiptap(`> [!${kind}]\n> 本文`);
      expect(roundTripsThroughMarkdown(stored)).toBe(true);
      // The editor writes every attribute, defaults included.
      const [node] = stored.content;
      node.attrs = { ...node.attrs, emoji: null, showIcon: true };
      expect(roundTripsThroughMarkdown(stored)).toBe(true);
    },
  );

  it("flags a callout's emoji, shown or switched off", () => {
    const withAttrs = (attrs: Record<string, unknown>): TipTapNode => ({
      type: "callout",
      attrs: { iconName: "Info", color: "blue", ...attrs },
      content: [para(text("本文"))],
    });
    for (const attrs of [
      { emoji: "💡", showIcon: true },
      { emoji: "💡", showIcon: false },
    ]) {
      expect(roundTripsThroughMarkdown(doc(withAttrs(attrs)))).toBe(false);
    }
    expect(roundTripsThroughMarkdown(doc(withAttrs({ emoji: "" })))).toBe(true);
  });

  it("flags a callout color no alert kind carries", () => {
    for (const color of ["default", "chartreuse"]) {
      const stored = doc(callout([para(text("本文"))], { color }));
      expect(roundTripsThroughMarkdown(stored)).toBe(false);
    }
    // Written without a color, it is drawn as the default one.
    const bare = doc({ type: "callout", content: [para(text("本文"))] });
    expect(roundTripsThroughMarkdown(bare)).toBe(false);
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
