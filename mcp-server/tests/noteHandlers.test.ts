import { describe, it, expect, vi } from "vitest";
import { createSupabaseStub, type SupabaseStub } from "./supabaseStub.js";

let stub: SupabaseStub = createSupabaseStub();
vi.mock("../src/supabase.js", () => ({
  getSupabase: async () => stub,
}));

const { getNote, createNote, updateNote, deleteNote } = await import(
  "../src/handlers/noteHandlers.js"
);
const { isLegacyFolder } = await import("../src/utils/items.js");
const { markdownToTiptap } = await import("../src/utils/markdownToTiptap.js");

/*
 * Legacy folder exclusion (#375). `fetchLiveNotes` drops these rows in-app
 * rather than with a PostgREST `.neq`, because a NULL note_type row is a
 * plain note and an inequality filter would drop it too — silently hiding
 * every pre-`note_type` note from list_notes / search_all. This pins the one
 * rule that whole decision rests on.
 */

describe("isLegacyFolder", () => {
  it("flags only the retired 'folder' value", () => {
    expect(isLegacyFolder("folder")).toBe(true);
  });

  it("treats a NULL note_type as a plain note (legacy rows survive)", () => {
    expect(isLegacyFolder(null)).toBe(false);
  });

  it("treats 'note' as a plain note", () => {
    expect(isLegacyFolder("note")).toBe(false);
  });
});

/*
 * The two note operations the tool set was missing (#782 ①): notes could be
 * created and edited but never trashed, and `is_pinned` existed in the
 * payload and in every result while no tool could set it.
 */

/** Answers both reads getNoteRows makes, whichever round it is in. */
const noteRows = (call: { table: string }) =>
  call.table === "items_meta"
    ? {
        id: "note-1",
        title: "N",
        is_deleted: false,
        deleted_at: null,
        created_at: "2026-08-01T00:00:00Z",
        updated_at: "2026-08-01T00:00:00Z",
      }
    : {
        item_id: "note-1",
        note_type: "note",
        content_json: null,
        is_pinned: false,
        color: null,
      };

const payloadWrite = (s: SupabaseStub) =>
  s.writes().find((c) => c.table === "notes_payload");

describe("updateNote(is_pinned)", () => {
  it("writes the pin onto notes_payload", async () => {
    stub = createSupabaseStub(noteRows);

    await updateNote({ id: "note-1", is_pinned: true });

    expect(payloadWrite(stub)?.values).toEqual({ is_pinned: true });
    expect(payloadWrite(stub)?.filters).toEqual({ item_id: "note-1" });
  });

  it("writes an unpin too — false is a value, not an omission", async () => {
    stub = createSupabaseStub(noteRows);

    await updateNote({ id: "note-1", is_pinned: false });

    expect(payloadWrite(stub)?.values).toEqual({ is_pinned: false });
  });

  it("leaves the pin alone when the argument is absent", async () => {
    stub = createSupabaseStub(noteRows);

    await updateNote({ id: "note-1", color: "#E8D5F5" });

    expect(payloadWrite(stub)?.values).toEqual({ color: "#E8D5F5" });
  });
});

describe("deleteNote", () => {
  it("soft-deletes through items_meta, leaving the payload behind", async () => {
    stub = createSupabaseStub(noteRows);

    const result = await deleteNote({ id: "note-1" });

    expect(result).toEqual({ success: true, id: "note-1", softDeleted: true });
    const writes = stub.writes();
    expect(writes).toHaveLength(1);
    expect(writes[0].table).toBe("items_meta");
    expect(writes[0].values).toMatchObject({ is_deleted: true });
    expect(writes[0].values).toHaveProperty("deleted_at");
    expect(writes[0].values).toHaveProperty("updated_at"); // §10.2 LWW bump
    expect(writes[0].filters).toEqual({ id: "note-1", role: "note" });
  });

  it("throws for an id that is not a live note, without writing", async () => {
    stub = createSupabaseStub(() => null);

    await expect(deleteNote({ id: "note-x" })).rejects.toThrow(
      "Note not found: note-x",
    );
    expect(stub.writes()).toEqual([]);
  });
});

/*
 * get_note → update_note round trip (#3043). get_note tells the caller to
 * edit `contentText` and write it back; it used to be the words joined with
 * spaces, so the write-back flattened the note into one paragraph.
 */

/** A body with every block the Markdown spells. */
const RICH_BODY = markdownToTiptap(
  [
    "# 見出し",
    "段落に **太字** がある。",
    "",
    "- 箇条 1",
    "- 箇条 2",
    "1. 番号",
    "- [ ] タスク",
    "- [x] 済み",
    "> 引用",
    "> [!NOTE]",
    "> 注記",
    "```ts",
    "const a = 1;",
    "```",
    "<details>",
    "<summary>折りたたみ</summary>",
    "- 中の箇条",
    "</details>",
  ].join("\n"),
);

/** The table web/src/notes/tableNodes.ts reads: header row, then cells. */
const cellOf = (type: string, text: string) => ({
  type,
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
const TABLE_NODE = {
  type: "table",
  content: [
    {
      type: "tableRow",
      content: [cellOf("tableHeader", "品目"), cellOf("tableHeader", "数")],
    },
    {
      type: "tableRow",
      content: [cellOf("tableCell", "牛乳"), cellOf("tableCell", "2")],
    },
  ],
};

describe("get_note → update_note", () => {
  it("writes back the same document when contentText is passed as-is", async () => {
    const rows = (call: { table: string }) =>
      call.table === "items_meta"
        ? noteRows(call)
        : { ...(noteRows(call) as object), content_json: RICH_BODY };
    stub = createSupabaseStub(rows, () => ({
      data: [{ saved: true, updated_at: "2026-08-01T00:00:01Z" }],
    }));

    const read = await getNote({ id: "note-1" });
    expect(read).not.toHaveProperty("contentTextLossy");
    if (!("contentText" in read)) throw new Error("note body missing");
    await updateNote({ id: "note-1", content: read.contentText });

    const write = stub.writes().find((c) => c.op === "rpc");
    // Node types, nesting, text and marks all survive: the stored JSON is
    // exactly what was read.
    expect(write?.values?.p_content).toEqual(RICH_BODY);
  });

  it("keeps a table a table through the write-back (#3044)", async () => {
    const withTable = {
      type: "doc",
      content: [...RICH_BODY.content, TABLE_NODE],
    };
    const rows = (call: { table: string }) =>
      call.table === "items_meta"
        ? noteRows(call)
        : { ...(noteRows(call) as object), content_json: withTable };
    stub = createSupabaseStub(rows, () => ({
      data: [{ saved: true, updated_at: "2026-08-01T00:00:01Z" }],
    }));

    const read = await getNote({ id: "note-1" });
    expect(read).not.toHaveProperty("contentTextLossy");
    if (!("contentText" in read)) throw new Error("note body missing");
    await updateNote({ id: "note-1", content: read.contentText });

    const write = stub.writes().find((c) => c.op === "rpc");
    expect(write?.values?.p_content).toEqual(withTable);
  });

  it("says so when the body holds a part Markdown cannot carry back", async () => {
    const withLink = {
      type: "doc",
      content: [
        ...RICH_BODY.content,
        {
          type: "paragraph",
          content: [
            { type: "itemLink", attrs: { targetId: "note-2", label: "設計" } },
          ],
        },
      ],
    };
    const rows = (call: { table: string }) =>
      call.table === "items_meta"
        ? noteRows(call)
        : { ...(noteRows(call) as object), content_json: withLink };
    stub = createSupabaseStub(rows);

    const read = await getNote({ id: "note-1" });

    expect(read).toMatchObject({ contentTextLossy: true });
  });
});

/*
 * Tables in Markdown (#3044): create_note used to turn `| a | b |` into
 * paragraphs of pipes, and generate_content was the only way to write one.
 */
describe("create_note with a Markdown table", () => {
  it("stores the table nodes the editor reads", async () => {
    stub = createSupabaseStub(noteRows);

    await createNote({
      title: "買い物",
      content: "| 品目 | 数 |\n| --- | --- |\n| 牛乳 | 2 |",
    });

    const write = stub
      .writes()
      .find((c) => c.table === "notes_payload" && c.op === "insert");
    expect(write?.values?.content_json).toEqual({
      type: "doc",
      content: [TABLE_NODE],
    });
  });
});
