import {
  useCallback,
  useEffect,
  useRef,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  afterSettled,
  logServiceError,
  NoteWriteBlockedError,
  useToastOptional,
  useTranslation,
  useUndoRedoOptional,
  type DailyNode,
  type DataService,
  type NoteNode,
  type ScheduleItem,
  type TagHubItem,
} from "@life-editor/shared";

/*
 * The writes behind the tag hub's row panel (#2998): rename and delete a note,
 * a daily or an event without leaving Connect.
 *
 * Connect mounts no Notes / Dailies / ScheduleItems Provider (ConnectScreen's
 * file comment), so the optimistic update and the undo command are spelled out
 * here, the way Briefing's useBriefingWrites does it. The DataService calls are
 * the ones each section's own hook makes — same soft delete, same Trash, same
 * restore — and every command goes under the domain and label that hook uses,
 * so the header's Undo names the act the same way in every section.
 *
 * Every command names its rows by id (no snapshot), so it stays true after
 * Connect unmounts. Undo and redo re-read the hub when they settle, landed or
 * not, so the rows show what the service now holds.
 */

/** The slice of the hub's reads these writes update in place. */
export interface ConnectWritableSources {
  events: ScheduleItem[];
  notes: NoteNode[];
  dailies: DailyNode[];
}

/**
 * Whether the row's panel offers "Rename". A daily has no title column (its
 * date is its name), and a repeat's rename asks which occurrences it covers,
 * which this panel does not ask.
 */
export function canRenameItem(item: TagHubItem): boolean {
  return item.role === "note" || (item.role === "event" && !item.repeats);
}

/**
 * Whether the row's panel offers "Delete". A repeat is left out: a plain
 * delete of an occurrence is put back by the generator (known-issues 017), and
 * the series' delete has the same which-occurrences question as its rename.
 */
export function canDeleteItem(item: TagHubItem): boolean {
  return (
    item.role === "note" ||
    item.role === "daily" ||
    (item.role === "event" && !item.repeats)
  );
}

/*
 * Why a note's rename or delete cannot run now (#2337) — the rule
 * useNotesUnifiedCRUD applies through `noteWriteBlock`, which the shared
 * package does not export.
 */
function notesOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function noteBlock(note: NoteNode | undefined): NoteWriteBlockedError | null {
  if (notesOffline()) return new NoteWriteBlockedError("offline");
  return note?.createdOffline === true
    ? new NoteWriteBlockedError("unsent")
    : null;
}

/** Same rule as notesUnifiedHelpers' `collectNoteSubtree`: the note and every
 *  note under it, cycle-safe. A child left live under a trashed parent would
 *  be orphaned. */
function noteSubtreeIds(all: readonly NoteNode[], id: string): string[] {
  const childrenOf = new Map<string | null, string[]>();
  for (const note of all) {
    const list = childrenOf.get(note.parentId);
    if (list) list.push(note.id);
    else childrenOf.set(note.parentId, [note.id]);
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  const walk = (nodeId: string) => {
    if (seen.has(nodeId)) return;
    seen.add(nodeId);
    for (const child of childrenOf.get(nodeId) ?? []) walk(child);
    ids.push(nodeId);
  };
  walk(id);
  return ids;
}

export interface ConnectItemWrites {
  /** `title` arrives trimmed and non-empty (the popover's inline input). */
  rename: (item: TagHubItem, title: string) => void;
  remove: (item: TagHubItem) => void;
}

export interface UseConnectItemWritesInput<S extends ConnectWritableSources> {
  dataService: DataService;
  sources: S;
  setSources: Dispatch<SetStateAction<S>>;
  /** Re-read the hub — after a failed write, and after every undo / redo. */
  reload: () => void;
}

export function useConnectItemWrites<S extends ConnectWritableSources>({
  dataService,
  sources,
  setSources,
  reload,
}: UseConnectItemWritesInput<S>): ConnectItemWrites {
  const { t } = useTranslation();
  const toast = useToastOptional();
  const undoRedo = useUndoRedoOptional();
  // Read through refs, so the callbacks are not rebuilt on every read or
  // stack change (useGoalsUndo's reason).
  const live = useRef({ sources, reload, toast, undoRedo, t });
  useEffect(() => {
    live.current = { sources, reload, toast, undoRedo, t };
  });

  const fail = useCallback((operation: string, error: unknown) => {
    const { toast: notify, t: tr, reload: reread } = live.current;
    logServiceError("Connect item menu", operation, error);
    notify?.showToast(
      "danger",
      error instanceof NoteWriteBlockedError
        ? tr(
            error.block === "offline"
              ? "materials.notes.offlineLocked"
              : "materials.notes.unsentLocked",
          )
        : tr("connect.itemMenu.writeFailed"),
    );
    // The row was already changed on screen; the read puts back what is true.
    reread();
  }, []);

  /** One command on the global stack; `needsConnection` for a note's (#2337). */
  const record = useCallback(
    (
      domain: "note" | "daily" | "scheduleItem",
      label: string,
      undo: () => Promise<unknown>,
      redo: () => Promise<unknown>,
      needsConnection = false,
    ) => {
      const run = (write: () => Promise<unknown>) => async (): Promise<void> => {
        if (needsConnection && notesOffline()) {
          throw new NoteWriteBlockedError("offline");
        }
        try {
          await write();
        } finally {
          live.current.reload();
        }
      };
      live.current.undoRedo?.push(domain, {
        label,
        undo: run(undo),
        redo: run(redo),
      });
    },
    [],
  );

  const rename = useCallback(
    (item: TagHubItem, title: string) => {
      if (!canRenameItem(item)) return;
      const { id } = item;
      if (item.role === "note") {
        const note = live.current.sources.notes.find((n) => n.id === id);
        const blocked = noteBlock(note);
        if (blocked) {
          fail("renameNote", blocked);
          return;
        }
        const before = note?.title ?? "";
        if (before === title) return;
        setSources((prev) => ({
          ...prev,
          notes: prev.notes.map((n) => (n.id === id ? { ...n, title } : n)),
        }));
        const landed = dataService.updateNoteUnified(id, { title });
        void landed.catch((error: unknown) => fail("renameNote", error));
        record(
          "note",
          "updateNote",
          async () => {
            await afterSettled(landed);
            await dataService.updateNoteUnified(id, { title: before });
          },
          () => dataService.updateNoteUnified(id, { title }),
          true,
        );
        return;
      }
      const event = live.current.sources.events.find((e) => e.id === id);
      const before = event?.title ?? "";
      if (before === title) return;
      setSources((prev) => ({
        ...prev,
        events: prev.events.map((e) => (e.id === id ? { ...e, title } : e)),
      }));
      const landed = dataService.updateScheduleItem(id, { title });
      void landed.catch((error: unknown) => fail("renameEvent", error));
      record(
        "scheduleItem",
        "updateScheduleItem",
        async () => {
          await afterSettled(landed);
          await dataService.updateScheduleItem(id, { title: before });
        },
        () => dataService.updateScheduleItem(id, { title }),
      );
    },
    [dataService, setSources, fail, record],
  );

  const remove = useCallback(
    (item: TagHubItem) => {
      if (!canDeleteItem(item)) return;
      const { id } = item;
      if (item.role === "note") {
        const all = live.current.sources.notes;
        const blocked = noteBlock(all.find((n) => n.id === id));
        if (blocked) {
          fail("deleteNote", blocked);
          return;
        }
        const ids = noteSubtreeIds(all, id);
        const gone = new Set(ids);
        setSources((prev) => ({
          ...prev,
          notes: prev.notes.filter((n) => !gone.has(n.id)),
        }));
        const trash = () =>
          Promise.all(
            ids.map((noteId) => dataService.softDeleteNoteUnified(noteId)),
          );
        const landed = trash();
        void landed.catch((error: unknown) => fail("deleteNote", error));
        record(
          "note",
          "softDeleteNote",
          async () => {
            await afterSettled(landed);
            await Promise.all(
              ids.map((noteId) => dataService.restoreNoteUnified(noteId)),
            );
          },
          trash,
          true,
        );
        return;
      }
      if (item.role === "daily") {
        setSources((prev) => ({
          ...prev,
          dailies: prev.dailies.filter((d) => d.id !== id),
        }));
        const landed = dataService.softDeleteDailyUnified(id);
        void landed.catch((error: unknown) => fail("deleteDaily", error));
        record(
          "daily",
          "deleteDaily",
          async () => {
            await afterSettled(landed);
            await dataService.restoreDailyUnified(id);
          },
          () => dataService.softDeleteDailyUnified(id),
        );
        return;
      }
      setSources((prev) => ({
        ...prev,
        events: prev.events.filter((e) => e.id !== id),
      }));
      const landed = dataService.softDeleteScheduleItem(id);
      void landed.catch((error: unknown) => fail("deleteEvent", error));
      record(
        "scheduleItem",
        "deleteScheduleItem",
        async () => {
          await afterSettled(landed);
          await dataService.restoreScheduleItem(id);
        },
        () => dataService.softDeleteScheduleItem(id),
      );
    },
    [dataService, setSources, fail, record],
  );

  return { rename, remove };
}
