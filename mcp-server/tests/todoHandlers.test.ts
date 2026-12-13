import { describe, it, expect, vi } from "vitest";
import { createWritableStub, type SupabaseStub } from "./supabaseStub.js";

let stub: SupabaseStub = createWritableStub({});
vi.mock("../src/supabase.js", () => ({
  getSupabase: async () => stub,
}));

const { toDbStatus, toToolStatus, rangeBound, getTodo, updateTodo } =
  await import("../src/handlers/todoHandlers.js");
const { markdownToTiptap } = await import("../src/utils/markdownToTiptap.js");

/*
 * Pure translation seams of the Supabase todo handlers (#360). The status
 * vocabularies are the risky part: the DB CHECK constraint is UPPERCASE
 * while the MCP tool schema kept its lowercase enum, and a silent mismatch
 * would make every status filter return nothing instead of failing loudly.
 */

describe("toDbStatus", () => {
  it("maps the tool vocabulary onto the DB CHECK values", () => {
    expect(toDbStatus("not_started")).toBe("NOT_STARTED");
    expect(toDbStatus("done")).toBe("DONE");
  });

  it("rejects the retired in_progress value (#873)", () => {
    // The CHECK constraint still accepts it, so nothing but this guard stops a
    // caller from writing a status no surface can display.
    expect(() => toDbStatus("in_progress")).toThrow(/Invalid status/);
  });

  it("accepts a value that is already uppercase", () => {
    expect(toDbStatus("DONE")).toBe("DONE");
  });

  it("throws on an unknown status instead of querying for it", () => {
    expect(() => toDbStatus("finished")).toThrow(/Invalid status/);
  });
});

describe("toToolStatus", () => {
  it("round-trips every DB value back to the tool vocabulary", () => {
    for (const tool of ["not_started", "done"]) {
      expect(toToolStatus(toDbStatus(tool))).toBe(tool);
    }
  });

  it("reads a legacy IN_PROGRESS row back as not_started (#873)", () => {
    expect(toToolStatus("IN_PROGRESS")).toBe("not_started");
  });

  it("passes NULL through (legacy rows have no status)", () => {
    expect(toToolStatus(null)).toBeNull();
  });
});

describe("rangeBound", () => {
  it("expands a bare date to a UTC instant", () => {
    const start = rangeBound("2026-07-26", "start");
    expect(start).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(start).not.toBe("2026-07-26");
  });

  it("ends the range at the NEXT day's start, so the whole day counts", () => {
    const start = rangeBound("2026-07-26", "start");
    const end = rangeBound("2026-07-26", "end");
    expect(new Date(end).getTime() - new Date(start).getTime()).toBe(
      24 * 60 * 60 * 1000,
    );
  });

  it("leaves a full ISO 8601 timestamp untouched", () => {
    const iso = "2026-07-26T09:30:00.000Z";
    expect(rangeBound(iso, "start")).toBe(iso);
    expect(rangeBound(iso, "end")).toBe(iso);
  });
});

/*
 * get_todo → update_todo round trip (#3043). get_todo tells the caller to
 * edit `contentText` and write it back; it used to be the words joined with
 * spaces, so the write-back flattened the body into one paragraph.
 */
describe("get_todo → update_todo", () => {
  const body = markdownToTiptap(
    [
      "## 手順",
      "- [ ] 下書き",
      "- [x] 調べもの",
      "- 箇条",
      "2. 二番目",
      "> 引用",
      "> [!TIP]",
      "> 注記",
      "```",
      "npm test",
      "```",
      "<details>",
      "<summary>メモ</summary>",
      "*斜体* と `code`",
      "</details>",
    ].join("\n"),
  );

  it("writes back the same document when contentText is passed as-is", async () => {
    stub = createWritableStub({
      items_meta: [
        {
          id: "task-1",
          role: "task",
          title: "T",
          is_deleted: false,
          deleted_at: null,
          created_at: "2026-08-01T00:00:00Z",
          updated_at: "2026-08-01T00:00:00Z",
        },
      ],
      tasks_payload: [
        {
          item_id: "task-1",
          status: "NOT_STARTED",
          content: JSON.stringify(body),
        },
      ],
    });

    const read = await getTodo({ id: "task-1" });
    expect(read).not.toHaveProperty("contentTextLossy");
    const written = await updateTodo({
      id: "task-1",
      content: read.contentText,
    });

    const write = stub
      .writes()
      .find((c) => c.table === "tasks_payload" && c.op === "update");
    expect(JSON.parse(write?.values?.content as string)).toEqual(body);
    // And the result reads back as the same Markdown.
    expect(written.contentText).toBe(read.contentText);
  });
});
