import { markdownToTiptap } from "./markdownToTiptap.js";
import { extractTextFromTipTap } from "./tiptapText.js";
import type { TipTapNode } from "./tiptapJsonBuilder.js";

/*
 * TipTap JSON → Markdown, the inverse of ./markdownToTiptap.ts (#3043).
 *
 * get_note / get_todo hand out `contentText` as the body to edit and write
 * back through update_note / update_todo, which parse Markdown. It used to be
 * the text nodes joined with spaces, so following that advice flattened every
 * heading, list and paragraph break into one paragraph.
 *
 * The output is written for THAT parser, not for Markdown in general: it reads
 * one block per line and keeps a blank line as an empty paragraph, so blocks
 * are joined by a single "\n" and an empty paragraph is an empty line. Adding
 * the usual blank separator line would grow the note by one empty paragraph
 * per block on every round trip.
 *
 * Whatever the parser cannot read back ([[item links]], attachments, link
 * cards, nested lists, hard breaks, link marks, tables it cannot spell, a
 * callout's emoji, …) is still rendered as
 * readable text, and `roundTripsThroughMarkdown` reports that writing it back
 * would change the document, so the caller is told instead of losing it
 * silently.
 */

/* Inverse of ALERT_MAP in markdownToTiptap.ts: a callout's color names the
 * alert kind, its icon is the fallback, NOTE the last resort. */
const ALERT_BY_COLOR: Record<string, string> = {
  blue: "NOTE",
  green: "TIP",
  yellow: "WARNING",
  purple: "IMPORTANT",
  red: "CAUTION",
};
const ALERT_BY_ICON: Record<string, string> = {
  Info: "NOTE",
  Lightbulb: "TIP",
  AlertTriangle: "WARNING",
  AlertCircle: "IMPORTANT",
  ShieldAlert: "CAUTION",
};

/* The parser's inline regex knows these four, one mark per span. */
const MARK_WRAP: Record<string, string> = {
  code: "`",
  bold: "**",
  italic: "*",
  strike: "~~",
};
/* Applied innermost first, so `code` hugs the text. */
const MARK_ORDER = ["code", "strike", "italic", "bold"];

function children(node: TipTapNode): TipTapNode[] {
  return Array.isArray(node.content) ? node.content : [];
}

function renderText(node: TipTapNode): string {
  let out = node.text ?? "";
  const types = new Set((node.marks ?? []).map((m) => m.type));
  for (const type of MARK_ORDER) {
    if (types.has(type)) out = `${MARK_WRAP[type]}${out}${MARK_WRAP[type]}`;
  }
  return out;
}

/**
 * Inline content → one string. `hardBreak` is what a line break inside the
 * block becomes: a newline where the block can span lines (a paragraph, a
 * quote line), a space where it cannot (a list item, a heading).
 */
function renderInline(nodes: TipTapNode[], hardBreak: string): string {
  return nodes
    .map((n) => {
      if (n.type === "text") return renderText(n);
      if (n.type === "hardBreak") return hardBreak;
      // Same spelling as the editor's renderText for the atom.
      if (n.type === "itemLink") return `[[${String(n.attrs?.label ?? "")}]]`;
      return extractTextFromTipTap(n);
    })
    .join("");
}

function prefixLines(lines: string[], prefix: string): string[] {
  return lines.map((l) => (l === "" ? prefix.trimEnd() : `${prefix}${l}`));
}

function indent(lines: string[]): string[] {
  return lines.map((l) => (l === "" ? "" : `  ${l}`));
}

/** One list item: the marker line, then any further blocks indented. */
function renderItem(item: TipTapNode, marker: string): string[] {
  const [first, ...rest] = children(item);
  if (first?.type === "paragraph") {
    return [
      `${marker}${renderInline(children(first), " ")}`,
      ...indent(renderBlocks(rest)),
    ];
  }
  return [marker.trimEnd(), ...indent(renderBlocks(children(item)))];
}

/*
 * A GFM table, which the parser reads back (#3044). Only a table whose first
 * row is its header and whose cells hold one paragraph each comes back the
 * same; anything else (no header row, a header column, merged cells, a list
 * in a cell) is still written as pipe rows and fails the round-trip check.
 */
function renderTable(node: TipTapNode): string[] {
  const lines: string[] = [];
  children(node).forEach((row, i) => {
    const cells = children(row).map((cell) =>
      children(cell)
        .map((b) => renderInline(children(b), " "))
        .join(" ")
        // A bare pipe would end the cell early when read back.
        .replace(/\|/g, "\\|"),
    );
    lines.push(`| ${cells.join(" | ")} |`);
    if (i === 0 && children(row).some((c) => c.type === "tableHeader")) {
      lines.push(`|${cells.map(() => " --- ").join("|")}|`);
    }
  });
  return lines;
}

function renderBlock(node: TipTapNode): string[] {
  switch (node.type) {
    case "paragraph":
      return renderInline(children(node), "\n").split("\n");
    case "heading": {
      const level = Number(node.attrs?.level) || 1;
      return [`${"#".repeat(level)} ${renderInline(children(node), " ")}`];
    }
    case "bulletList":
      return children(node).flatMap((item) => renderItem(item, "- "));
    case "orderedList": {
      const start = Number(node.attrs?.start) || 1;
      return children(node).flatMap((item, i) =>
        renderItem(item, `${start + i}. `),
      );
    }
    case "taskList":
      return children(node).flatMap((item) =>
        renderItem(item, item.attrs?.checked ? "- [x] " : "- [ ] "),
      );
    case "blockquote":
      return prefixLines(renderBlocks(children(node)), "> ");
    case "callout": {
      const color = String(node.attrs?.color ?? "");
      const icon = String(node.attrs?.iconName ?? "");
      const kind = ALERT_BY_COLOR[color] ?? ALERT_BY_ICON[icon] ?? "NOTE";
      return [
        `> [!${kind}]`,
        ...prefixLines(renderBlocks(children(node)), "> "),
      ];
    }
    case "codeBlock": {
      const language = node.attrs?.language;
      // The opening fence is read as /^```(\w*)$/: any other language
      // spelling would turn the whole block into paragraphs.
      const fence =
        typeof language === "string" && /^\w+$/.test(language)
          ? `\`\`\`${language}`
          : "```";
      const code = children(node)
        .map((n) => n.text ?? "")
        .join("");
      return [fence, ...(code === "" ? [] : code.split("\n")), "```"];
    }
    case "toggleList": {
      const summary = children(node).find((n) => n.type === "toggleSummary");
      const body = children(node).find((n) => n.type === "toggleContent");
      // The parser takes the summary as plain text, so marks are not spelled.
      const title = summary
        ? children(summary)
            .map((n) =>
              n.type === "text" ? (n.text ?? "") : extractTextFromTipTap(n),
            )
            .join("")
        : "";
      return [
        "<details>",
        `<summary>${title}</summary>`,
        ...renderBlocks(body ? children(body) : []),
        "</details>",
      ];
    }
    case "horizontalRule":
      return ["---"];
    case "table":
      return renderTable(node);
    case "linkCard":
      return [String(node.attrs?.url ?? "")];
    case "attachment":
      return [`[${String(node.attrs?.name ?? "attachment")}]`];
    default: {
      // A node this file does not know: keep its words rather than drop them.
      const text = extractTextFromTipTap(node);
      return text === "" ? [] : [text];
    }
  }
}

function renderBlocks(nodes: TipTapNode[]): string[] {
  return nodes.flatMap(renderBlock);
}

/** A TipTap document (or a single node) → the Markdown update_* reads. */
export function tiptapToMarkdown(doc: unknown): string {
  if (!doc || typeof doc !== "object") return "";
  const node = doc as TipTapNode;
  const blocks = node.type === "doc" ? children(node) : [node];
  return renderBlocks(blocks).join("\n");
}

/* ---- round-trip check ---------------------------------------------------- */

/**
 * What a write-back has to preserve: node types, nesting, text, mark types and
 * the attrs the Markdown spells out. Other attrs are left out on purpose: the
 * parser writes none of them.
 */
interface Shape {
  type: string;
  text?: string;
  marks?: string[];
  attrs?: Record<string, unknown>;
  content?: Shape[];
}

function keyAttrs(node: TipTapNode): Record<string, unknown> {
  const a = node.attrs ?? {};
  switch (node.type) {
    case "heading":
      return { level: a.level };
    case "taskItem":
      return { checked: a.checked === true };
    case "codeBlock":
      return { language: a.language || null };
    case "orderedList":
      return { start: a.start ?? 1 };
    // The user chooses both in the editor (#3148). An alert kind carries five
    // colors, so any other one comes back as one of those, and no emoji. The
    // icon name is not drawn, so a different one is no loss.
    case "callout":
      return { color: a.color ?? "default", emoji: a.emoji || null };
    // A table's name (#2011) and merged cells have no Markdown spelling, so
    // they count; column widths are layout.
    case "table": {
      const named = typeof a.name === "string" && a.name.trim() !== "";
      return { name: named ? a.name : null };
    }
    case "tableHeader":
    case "tableCell":
      return { colspan: a.colspan ?? 1, rowspan: a.rowspan ?? 1 };
    default:
      return {};
  }
}

function shapeOf(node: TipTapNode): Shape {
  if (node.type === "text") {
    return {
      type: "text",
      text: node.text ?? "",
      marks: (node.marks ?? []).map((m) => m.type).sort(),
    };
  }
  return {
    type: node.type,
    attrs: keyAttrs(node),
    content: mergeText(children(node).map(shapeOf)),
  };
}

/* The parser cuts text at mark boundaries only; the editor may store two
 * neighbouring runs with the same marks. Both are the same text. */
function mergeText(shapes: Shape[]): Shape[] {
  const out: Shape[] = [];
  for (const s of shapes) {
    if (s.type === "text" && s.text === "") continue;
    const prev = out[out.length - 1];
    if (
      s.type === "text" &&
      prev?.type === "text" &&
      JSON.stringify(prev.marks) === JSON.stringify(s.marks)
    ) {
      out[out.length - 1] = { ...prev, text: `${prev.text}${s.text}` };
      continue;
    }
    out.push(s);
  }
  return out;
}

function docShape(doc: TipTapNode): Shape {
  const shape = shapeOf(doc);
  // An empty doc reads back as one empty paragraph — the same blank page.
  if (shape.content?.length === 0) {
    shape.content = [{ type: "paragraph", attrs: {}, content: [] }];
  }
  return shape;
}

/**
 * True when handing `tiptapToMarkdown(doc)` to update_note / update_todo would
 * store a document of the same shape as `doc`.
 */
export function roundTripsThroughMarkdown(doc: unknown): boolean {
  if (!doc || typeof doc !== "object") return true;
  const node = doc as TipTapNode;
  if (node.type !== "doc") return false;
  const back = markdownToTiptap(tiptapToMarkdown(node));
  return (
    JSON.stringify(docShape(node)) ===
    JSON.stringify(docShape(back as TipTapNode))
  );
}
