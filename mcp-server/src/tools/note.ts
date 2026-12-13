import { defineTool, type ToolDefinition } from "./defineTool.js";
import {
  listNotes,
  getNote,
  createNote,
  updateNote,
  deleteNote,
} from "../handlers/noteHandlers.js";

/**
 * Notes tools (#895). One file per handler domain, so adding a tool
 * touches only its own domain instead of the middle of a 1,120-line array.
 */
export const NOTE_TOOLS: ToolDefinition[] = [
  defineTool({
    name: "list_notes",
    description:
      "List notes, optionally filtered by a search query. " +
      "Returns { notes, total, hasMore }: each entry carries a short contentPreview, not the whole body. " +
      "Use get_note for one note's full content, or include_content:true to get every body in the page.",
    inputSchema: {
      type: "object" as const,
      properties: {
        query: {
          type: "string",
          description: "Search query (matches title and content)",
        },
        include_content: {
          type: "boolean",
          description:
            "Return each note's full body alongside the preview (default: false). Costly — prefer get_note.",
        },
        limit: {
          type: "number",
          description:
            "Max notes to return (default: 50). The result reports total and hasMore, so nothing is dropped silently.",
        },
      },
    },
    handler: listNotes,
  }),

  defineTool({
    name: "get_note",
    description:
      "Get a single note by ID, with its full body. `content` is TipTap JSON (what the editor stores); " +
      "`contentText` is the same body as Markdown (headings, lists, tasks, quotes, `> [!NOTE]` callouts, code, `<details>`, tables) — " +
      "edit that one and write it back via update_note, which takes the same Markdown. " +
      "When the result also has `contentTextLossy: true`, the body holds something that Markdown cannot carry back " +
      "(a [[link]], an attachment, a nested list, a link, a table with merged cells or no header row, …): writing `contentText` back would lose it.",
    inputSchema: {
      type: "object" as const,
      properties: {
        id: { type: "string", description: "Note ID" },
      },
      required: ["id"],
    },
    handler: getNote,
  }),

  defineTool({
    name: "create_note",
    description: "Create a new note.",
    inputSchema: {
      type: "object" as const,
      properties: {
        title: { type: "string", description: "Note title" },
        content: {
          type: "string",
          description:
            "Markdown content (# headings, **bold**, *italic*, - lists, - [ ] tasks, > quotes, ```code```, > [!NOTE] callouts, <details> / <summary> toggles, | a | b | tables with a | --- | line under the header row).",
        },
      },
      required: ["title"],
    },
    handler: createNote,
  }),

  defineTool({
    name: "update_note",
    description:
      "Update an existing note. Only provide fields you want to change. Pass expected_updated_at (the updatedAt from your get_note) so an edit built on an old read is refused instead of overwriting newer text; on that error, call get_note again, merge your change into the latest body, and retry.",
    inputSchema: {
      type: "object" as const,
      properties: {
        id: { type: "string", description: "Note ID" },
        title: { type: "string", description: "New title" },
        content: {
          type: "string",
          description:
            "Markdown content (# headings, **bold**, *italic*, - lists, - [ ] tasks, > quotes, ```code```, > [!NOTE] callouts, <details> / <summary> toggles, | a | b | tables with a | --- | line under the header row).",
        },
        color: {
          type: "string",
          description: "Note icon color (hex, e.g. #E8D5F5)",
        },
        is_pinned: {
          type: "boolean",
          description: "Pin the note to the top of the list",
        },
        expected_updated_at: {
          type: "string",
          description:
            "The note's updatedAt as returned by get_note. If the note has changed since, nothing is written and an error is returned. Omitted: the note is still checked against the version read at the start of this call.",
        },
      },
      required: ["id"],
    },
    handler: updateNote,
  }),

  defineTool({
    name: "delete_note",
    description: "Soft-delete a note (moves to trash). Undo with restore_item.",
    inputSchema: {
      type: "object" as const,
      properties: {
        id: { type: "string", description: "Note ID" },
      },
      required: ["id"],
    },
    handler: deleteNote,
  }),
];
