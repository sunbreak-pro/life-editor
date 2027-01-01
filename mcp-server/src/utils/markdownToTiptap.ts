import {
  toggleList,
  callout,
  paragraph,
  table,
  type TipTapNode,
  type TipTapDoc,
} from "./tiptapJsonBuilder.js";

interface Mark {
  type: string;
  attrs?: Record<string, unknown>;
}

interface TextNode {
  type: "text";
  text: string;
  marks?: Mark[];
}

function parseInlineMarks(text: string): TipTapNode[] {
  const nodes: TipTapNode[] = [];
  // Order matters: code first (no nesting), then strikethrough, bold, italic
  const inlineRegex = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*]+\*)|(\~\~[^~]+\~\~)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = inlineRegex.exec(text)) !== null) {
    // Add plain text before this match
    if (match.index > lastIndex) {
      nodes.push({ type: "text", text: text.slice(lastIndex, match.index) });
    }

    const full = match[0];
    if (match[1]) {
      // inline code: `code`
      const inner = full.slice(1, -1);
      const node: TextNode = {
        type: "text",
        text: inner,
        marks: [{ type: "code" }],
      };
      nodes.push(node);
    } else if (match[2]) {
      // bold: **text**
      const inner = full.slice(2, -2);
      const node: TextNode = {
        type: "text",
        text: inner,
        marks: [{ type: "bold" }],
      };
      nodes.push(node);
    } else if (match[3]) {
      // italic: *text*
      const inner = full.slice(1, -1);
      const node: TextNode = {
        type: "text",
        text: inner,
        marks: [{ type: "italic" }],
      };
      nodes.push(node);
    } else if (match[4]) {
      // strikethrough: ~~text~~
      const inner = full.slice(2, -2);
      const node: TextNode = {
        type: "text",
        text: inner,
        marks: [{ type: "strike" }],
      };
      nodes.push(node);
    }

    lastIndex = match.index + full.length;
  }

  // Remaining plain text
  if (lastIndex < text.length) {
    nodes.push({ type: "text", text: text.slice(lastIndex) });
  }

  return nodes;
}

function paragraphWithInline(text: string): TipTapNode {
  if (!text) return { type: "paragraph" };
  const content = parseInlineMarks(text);
  return { type: "paragraph", content };
}

function collectListItems(
  lines: string[],
  startIndex: number,
  prefix: RegExp,
): { items: string[]; nextIndex: number } {
  const items: string[] = [];
  let i = startIndex;
  while (i < lines.length) {
    const m = lines[i].match(prefix);
    if (!m) break;
    items.push(lines[i].replace(prefix, ""));
    i++;
  }
  return { items, nextIndex: i };
}

/* GitHub-style alert type → callout config */
const ALERT_MAP: Record<string, { iconName: string; color: string }> = {
  NOTE: { iconName: "Info", color: "blue" },
  TIP: { iconName: "Lightbulb", color: "green" },
  WARNING: { iconName: "AlertTriangle", color: "yellow" },
  IMPORTANT: { iconName: "AlertCircle", color: "purple" },
  CAUTION: { iconName: "ShieldAlert", color: "red" },
};

/* GFM table delimiter row: `| --- | :-: |`, the outer pipes optional. */
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * One GFM table row → its cell texts. `\|` is a pipe inside a cell, which is
 * also how tiptapToMarkdown writes one; any other backslash is kept as typed.
 */
function splitTableRow(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let k = 0; k < row.length; k++) {
    if (row[k] === "\\" && row[k + 1] === "|") {
      cell += "|";
      k++;
    } else if (row[k] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += row[k];
    }
  }
  cells.push(cell.trim());
  return cells;
}

/**
 * A GFM table starting at `start`, or null when the lines there are not one.
 * The header and delimiter rows must have the same number of cells (GFM's own
 * rule); body rows are padded or cut to that width, and the table ends at a
 * blank line or a line without a pipe.
 */
function readTable(
  lines: string[],
  start: number,
): { node: TipTapNode; nextIndex: number } | null {
  const header = lines[start];
  const delimiter = lines[start + 1];
  if (
    delimiter === undefined ||
    !header.includes("|") ||
    !delimiter.includes("|") ||
    !TABLE_DELIMITER.test(delimiter)
  ) {
    return null;
  }
  const headers = splitTableRow(header);
  if (splitTableRow(delimiter).length !== headers.length) return null;

  const rows: string[][] = [];
  let i = start + 2;
  while (
    i < lines.length &&
    lines[i].trim() !== "" &&
    lines[i].includes("|")
  ) {
    const cells = splitTableRow(lines[i]).slice(0, headers.length);
    while (cells.length < headers.length) cells.push("");
    rows.push(cells);
    i++;
  }
  return {
    node: table(
      headers.map(paragraphWithInline),
      rows.map((row) => row.map(paragraphWithInline)),
    ),
    nextIndex: i,
  };
}

export function markdownToTiptap(text: string): TipTapDoc {
  const lines = text.split("\n");
  const content: TipTapNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const codeBlockMatch = line.match(/^```(\w*)$/);
    if (codeBlockMatch) {
      const language = codeBlockMatch[1] || undefined;
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].match(/^```$/)) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing ```
      const attrs: Record<string, unknown> = {};
      if (language) attrs.language = language;
      content.push({
        type: "codeBlock",
        attrs,
        content: codeLines.length
          ? [{ type: "text", text: codeLines.join("\n") }]
          : [],
      });
      continue;
    }

    // HTML <details>/<summary> → toggleList
    const detailsMatch = line.match(/^<details>\s*$/i);
    if (detailsMatch) {
      i++;
      let summary = "Details";
      // Look for <summary>...</summary>
      if (i < lines.length) {
        const summaryMatch = lines[i].match(/^<summary>(.*?)<\/summary>\s*$/i);
        if (summaryMatch) {
          summary = summaryMatch[1].trim() || "Details";
          i++;
        }
      }
      // Collect inner content until </details>
      const innerLines: string[] = [];
      while (i < lines.length && !lines[i].match(/^<\/details>\s*$/i)) {
        innerLines.push(lines[i]);
        i++;
      }
      i++; // skip </details>
      // Recursively parse inner content
      const innerDoc = markdownToTiptap(innerLines.join("\n"));
      content.push(toggleList(summary, ...innerDoc.content));
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(line)) {
      content.push({ type: "horizontalRule" });
      i++;
      continue;
    }

    // Headings need whitespace after the # run, as in CommonMark: a line that
    // starts "#2361" or "#tag" is plain text, not a heading (#3116).
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const rawLevel = headingMatch[1].length;
      const level = Math.min(rawLevel, 4) as 1 | 2 | 3 | 4;
      const headingContent = parseInlineMarks(headingMatch[2]);
      content.push({
        type: "heading",
        attrs: { level },
        content: headingContent,
      });
      i++;
      continue;
    }

    // Todo list: - [ ] or - [x]
    const todoMatch = line.match(/^- \[([ xX])\] /);
    if (todoMatch) {
      const todoItems: TipTapNode[] = [];
      while (i < lines.length) {
        const tm = lines[i].match(/^- \[([ xX])\] (.*)$/);
        if (!tm) break;
        todoItems.push({
          type: "taskItem",
          attrs: { checked: tm[1] !== " " },
          content: [paragraphWithInline(tm[2])],
        });
        i++;
      }
      content.push({ type: "taskList", content: todoItems });
      continue;
    }

    // Unordered list: - item
    if (/^- /.test(line)) {
      const { items, nextIndex } = collectListItems(lines, i, /^- /);
      content.push({
        type: "bulletList",
        content: items.map((item) => ({
          type: "listItem",
          content: [paragraphWithInline(item)],
        })),
      });
      i = nextIndex;
      continue;
    }

    // Ordered list: 1. item
    if (/^\d+\. /.test(line)) {
      const { items, nextIndex } = collectListItems(lines, i, /^\d+\.\s/);
      content.push({
        type: "orderedList",
        content: items.map((item) => ({
          type: "listItem",
          content: [paragraphWithInline(item)],
        })),
      });
      i = nextIndex;
      continue;
    }

    // GitHub-style alerts: > [!NOTE], > [!TIP], > [!WARNING], > [!IMPORTANT], > [!CAUTION]
    const alertMatch = line.match(
      /^>\s*\[!(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]\s*$/i,
    );
    if (alertMatch) {
      const alertType = alertMatch[1].toUpperCase();
      const config = ALERT_MAP[alertType] ?? {
        iconName: "Info",
        color: "default",
      };
      i++;
      // Collect subsequent > lines as callout body
      const bodyLines: string[] = [];
      while (i < lines.length) {
        const bm = lines[i].match(/^>\s?(.*)$/);
        if (!bm) break;
        bodyLines.push(bm[1]);
        i++;
      }
      const bodyNodes =
        bodyLines.length > 0
          ? bodyLines.map((l) => paragraphWithInline(l))
          : [paragraph()];
      content.push(callout(bodyNodes, config));
      continue;
    }

    // Blockquote: > text
    const bqMatch = line.match(/^>\s?(.*)$/);
    if (bqMatch) {
      const bqLines: string[] = [];
      while (i < lines.length) {
        const bm = lines[i].match(/^>\s?(.*)$/);
        if (!bm) break;
        bqLines.push(bm[1]);
        i++;
      }
      content.push({
        type: "blockquote",
        content: bqLines.map((l) => paragraphWithInline(l)),
      });
      continue;
    }

    // GFM table: | a | b | over | --- | --- |
    const tableBlock = readTable(lines, i);
    if (tableBlock) {
      content.push(tableBlock.node);
      i = tableBlock.nextIndex;
      continue;
    }

    // Plain paragraph (including empty lines)
    content.push(paragraphWithInline(line));
    i++;
  }

  // Ensure at least one node
  if (content.length === 0) {
    content.push({ type: "paragraph" });
  }

  return { type: "doc", content };
}
