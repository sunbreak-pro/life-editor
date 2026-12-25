import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import type { Editor } from "@tiptap/react";
import {
  ToastProvider,
  i18n,
  type NoteBodySaveResult,
  type NoteBodySnapshot,
  type NoteNode,
} from "@life-editor/shared";
import { NoteBodyEditor, type NoteBodySync } from "../src/notes/NoteBodyEditor";
import type { NoteLinking } from "../src/notes/hooks/useNoteLinking";

/*
 * #3228 — a note body save the network refused used to be only logged, so the
 * text on screen looked stored until a reload took it away. Drives the real
 * TipTap editor and the real ToastProvider in jsdom, with a save that rejects
 * the way a dropped connection does.
 */

const SAVE_FAILED_JA =
  "ノートを保存できませんでした。書いた内容は画面に残っていますが、まだ保存されていません。書き足すと、もう一度保存を試みます。画面を離れる前に、内容を控えておいてください。";

const V0 = "2026-12-25T09:00:00+00:00";
const V1 = "2026-12-25T09:05:00+00:00";

const doc = (text: string) =>
  JSON.stringify({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  });

const note: NoteNode = {
  id: "note-1",
  type: "note",
  title: "メモ",
  content: doc("intro"),
  parentId: null,
  order: 0,
  isPinned: false,
  isDeleted: false,
  createdAt: "2026-12-25T00:00:00.000Z",
  updatedAt: V0,
};

const linking = {
  resolveTitle: vi.fn(),
  loadLinkTargets: undefined,
  handleResolvedLinkInserted: vi.fn(),
  handleBodySaved: vi.fn(),
  handleCreateNoteForLink: vi.fn(),
} as unknown as NoteLinking;

let previousLanguage = "en";
beforeAll(async () => {
  previousLanguage = i18n.language;
  await i18n.changeLanguage("ja");
});
afterAll(async () => {
  await i18n.changeLanguage(previousLanguage);
});

let errors: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  // logServiceError reports every refusal; the console stays quiet here.
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  errors.mockRestore();
});

/** A notes hook stand-in whose connection can be cut and restored. */
function mount(opts: { readFails?: boolean } = {}) {
  const line = { up: false };
  const server = { content: note.content, updatedAt: V0 };
  const saveNoteBody = vi.fn(
    async (_id: string, content: string): Promise<NoteBodySaveResult> => {
      if (!line.up) throw new TypeError("Failed to fetch");
      server.content = content;
      server.updatedAt = V1;
      return { status: "saved", updatedAt: V1 };
    },
  );
  const fetchNoteBodySnapshot = vi.fn(
    async (): Promise<NoteBodySnapshot | null> => {
      if (opts.readFails) throw new TypeError("Failed to fetch");
      return { ...server };
    },
  );
  const bodySync: NoteBodySync = {
    saveNoteBody,
    fetchNoteBodySnapshot,
    adoptNoteBody: vi.fn(),
    // The stamp stays at the opened version: nothing here announces news,
    // so the session only reads the server once, on open.
    serverStampOf: () => V0,
  };
  const view = render(
    <ToastProvider>
      <NoteBodyEditor note={note} linking={linking} bodySync={bodySync} />
    </ToastProvider>,
  );
  const editor = () => {
    const dom = view.container.querySelector(".tiptap") as
      (HTMLElement & { editor?: Editor }) | null;
    if (!dom?.editor) throw new Error("editor did not mount");
    return dom.editor;
  };
  /** Type at the end of the line and wait for the debounced save to settle. */
  const typeAndSave = async (text: string) => {
    const before = saveNoteBody.mock.calls.length;
    act(() => {
      editor().commands.insertContentAt(
        1 + editor().state.doc.textContent.length,
        text,
      );
    });
    await waitFor(
      () => expect(saveNoteBody.mock.calls.length).toBeGreaterThan(before),
      { timeout: 3000 },
    );
    const settle = saveNoteBody.mock.results[before].value as Promise<unknown>;
    await act(async () => {
      await settle.catch(() => {});
    });
  };
  return { line, editor, typeAndSave, saveNoteBody, fetchNoteBodySnapshot };
}

describe("the note body save notice (#3228)", () => {
  it("speaks once while saves keep being refused, and again after one lands", async () => {
    const h = mount();
    await waitFor(() => expect(h.fetchNoteBodySnapshot).toHaveBeenCalled());

    await h.typeAndSave(" one");
    expect(await screen.findAllByText(SAVE_FAILED_JA)).toHaveLength(1);

    // A connection that stays down does not stack a toast per pause.
    await h.typeAndSave(" two");
    expect(h.saveNoteBody).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText(SAVE_FAILED_JA)).toHaveLength(1);
    // The refused text is still on screen.
    expect(h.editor().state.doc.textContent).toBe("intro one two");

    // The line comes back: the next save lands and ends the streak quietly.
    h.line.up = true;
    await h.typeAndSave(" three");
    expect(h.saveNoteBody).toHaveBeenCalledTimes(3);
    expect(screen.getAllByText(SAVE_FAILED_JA)).toHaveLength(1);

    // It drops again: that refusal is news, so it speaks again.
    h.line.up = false;
    await h.typeAndSave(" four");
    expect(h.saveNoteBody).toHaveBeenCalledTimes(4);
    await waitFor(() =>
      expect(screen.getAllByText(SAVE_FAILED_JA)).toHaveLength(2),
    );
  });

  it("says nothing when only the read of the server's body fails", async () => {
    // A failed read loses nothing typed, so it is not a save failure.
    const h = mount({ readFails: true });
    await waitFor(() => expect(h.fetchNoteBodySnapshot).toHaveBeenCalled());
    h.line.up = true;

    await h.typeAndSave(" saved");

    expect(h.saveNoteBody).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(SAVE_FAILED_JA)).toBeNull();
  });
});
