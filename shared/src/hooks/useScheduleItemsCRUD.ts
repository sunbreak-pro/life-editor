import {
  useCallback,
  useMemo,
  useRef,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import type { ScheduleItem } from "../types/schedule";
import type { DataService } from "../services/DataService";
import { logServiceError } from "../utils/logError";
import type { UndoConfirmSpec } from "../utils/undoRedo/UndoRedoManager";
import { generateId } from "../utils/generateId";
import { laterEndDate } from "../utils/scheduleSpan";
import type { UndoRedoLike } from "./useTodoTreeHistory";
import { isOnDate } from "./scheduleItemsHelpers";
import {
  applyCreateReminder,
  resolveCreateReminderOffset,
} from "./scheduleCreateReminder";
import type { ScheduleItemsMirrorAccess } from "./useScheduleItemsViewMirror";

/**
 * Write surface of useScheduleItemsAPI (#675 split): create / update / the two
 * status flips / soft delete / bulk delete, each paired with the undo command
 * it pushes.
 *
 * Every write here is optimistic-then-persist, and every undo command writes
 * its rollback into BOTH the anchored day's list and the host's on-screen
 * store (`mirror`) — see useScheduleItemsViewMirror for why the second one
 * exists. Reads and the Trash list live in their own modules; what makes this
 * one a unit is that all of it has to keep those two stores agreeing.
 *
 * Issue 011 ((routine_id, date) live-row idempotency) and Issue 020 (single
 * whitelist patch on update) are enforced in the DataService layer (S4-2,
 * SupabaseScheduleItemsService). This module only calls through — it does NOT
 * re-add a duplicate guard (a second guard here would diverge from the Tauri
 * repository contract).
 */
export interface UseScheduleItemsCRUDParams {
  ds: DataService;
  push: UndoRedoLike["push"];
  /** The day the view is anchored on, at render time. */
  date: string;
  /**
   * The same date, live (#304 child-2): a command pushed on day A may run
   * after the view moved to day B, and comparing against the CAPTURED `date`
   * would splice day-A rows into day-B's list (display-only, but wrong until
   * the next refetch).
   */
  dateRef: RefObject<string>;
  setItems: Dispatch<SetStateAction<ScheduleItem[]>>;
  setDeletedItems: Dispatch<SetStateAction<ScheduleItem[]>>;
  mirror: ScheduleItemsMirrorAccess;
}

/**
 * The question an undo of this write has to pass, or undefined (#1638).
 *
 * A row generated from a routine is one face of a series, so reversing an edit
 * to it is worth spelling out before it happens. The scope is always "this":
 * every write in this module touches ONE occurrence — the series-wide writes
 * live in the repeat layer, which tags its own commands.
 */
function repeatConfirm(
  item: ScheduleItem | undefined,
): UndoConfirmSpec | undefined {
  return item?.routineId ? { kind: "repeat", scope: "this" } : undefined;
}

/**
 * The write half of an undo / redo body (#1642 P4, B-10).
 *
 * Each body paints first and writes second, like the forward writes do. When
 * the write fails, the paint is taken back and the error is re-thrown: the
 * manager reads a throw as "this did not happen" (#1668), keeps the command
 * where it was so a second press can retry, and the host raises the one
 * `undoFailed` toast. The bodies used to fire the write and return, so a lost
 * write still moved the command across and the host said "Undid: ...".
 */
async function landOrRevert<T>(
  write: Promise<T>,
  revert: () => void,
  op: string,
): Promise<T> {
  try {
    return await write;
  } catch (e) {
    logServiceError("ScheduleItems", op, e);
    revert();
    throw e;
  }
}

/**
 * The undo / redo pair of a write whose two sides are mirror images: undo
 * paints `before` and writes it, redo paints `after` and writes it, and each
 * paints the other side back if its write is lost. `op` names the pair in the
 * log ("Update" → "undoUpdate" / "redoUpdate").
 */
function reversible(
  before: () => void,
  after: () => void,
  writeBefore: () => Promise<unknown>,
  writeAfter: () => Promise<unknown>,
  op: string,
): { undo: () => Promise<void>; redo: () => Promise<void> } {
  return {
    undo: async () => {
      before();
      await landOrRevert(writeBefore(), after, `undo${op}`);
    },
    redo: async () => {
      after();
      await landOrRevert(writeAfter(), before, `redo${op}`);
    },
  };
}

/**
 * `service` with every call through it counted (#3181). This hook calls it for
 * writes alone, so counting here covers all of them, undo and redo included,
 * and one added later cannot be forgotten.
 */
function countWrites(service: DataService): {
  ds: DataService;
  writes: { started: number; open: number };
} {
  const writes = { started: 0, open: 0 };
  const ds = new Proxy(service, {
    get(target, name) {
      const method: unknown = Reflect.get(target, name);
      if (typeof method !== "function") return method;
      return (...args: unknown[]): Promise<unknown> => {
        const sent = method.apply(target, args) as Promise<unknown>;
        writes.started += 1;
        writes.open += 1;
        const settle = () => {
          writes.open -= 1;
        };
        sent.then(settle, settle);
        return sent;
      };
    },
  });
  return { ds, writes };
}

/**
 * What takes a refused edit off `row` again: each field it wrote, as it was
 * `before`. A field that holds something else by now belongs to a later edit
 * and is left out. Read by value, so a field the row lacks counts as
 * undefined, which is what an edit that takes the end date off wrote.
 */
function fieldsToPutBack(
  row: ScheduleItem,
  written: Partial<ScheduleItem>,
  before: ScheduleItem,
): Partial<ScheduleItem> {
  const back: Partial<ScheduleItem> = {};
  for (const key of Object.keys(written) as Array<keyof ScheduleItem>) {
    if (row[key] === written[key])
      (back as Record<string, unknown>)[key] = before[key];
  }
  return back;
}

/**
 * The two faces of a skipped day, for the dismiss / undismiss commands. Each
 * direction paints one and, if its write fails, paints the other back.
 * `mirror.restore` takes the snapshot because the host drops dismissed rows
 * from its range store entirely (#568), so a field patch would find nothing.
 */
function dismissPaint(
  setItems: Dispatch<SetStateAction<ScheduleItem[]>>,
  mirror: ScheduleItemsMirrorAccess,
  id: string,
  prev: ScheduleItem | undefined,
): { hide: () => void; show: () => void } {
  const paint = (isDismissed: boolean) =>
    setItems((p) =>
      p.map((i) =>
        i.id === id
          ? { ...i, isDismissed, updatedAt: new Date().toISOString() }
          : i,
      ),
    );
  return {
    hide: () => {
      paint(true);
      mirror.remove(id);
    },
    show: () => {
      paint(false);
      mirror.restore(id, prev, { isDismissed: false });
    },
  };
}

export function useScheduleItemsCRUD(params: UseScheduleItemsCRUDParams) {
  const {
    ds: service,
    push,
    date,
    dateRef,
    setItems,
    setDeletedItems,
    mirror,
  } = params;
  const { findItem } = mirror;
  const { ds, writes } = useMemo(() => countWrites(service), [service]);

  /*
   * The edits whose writes are still out, each with the rows that edits made
   * meanwhile will be undone to (#3181). Such a row was copied off the screen
   * with the unsettled value in it, which has to come out of there as well if
   * the write is refused.
   */
  const unsettledRef = useRef(new Set<{ id: string; later: ScheduleItem[] }>());

  /*
   * The anchored day as it is stored, for after a failed edit (#3181): one that
   * landed and only lost its answer is stored all the same, and the fields put
   * back are the wrong ones. The host reads its own list.
   *
   * Any other write of this hook makes the answer void. It may have been read
   * before that write and would take it off the screen; the next sync brings
   * the day instead, as it does when this read fails too. Apart from the
   * provider's `loadDate` because that one sets `error`, for which the calendar
   * gives its whole screen to a load error, and being offline is enough.
   */
  const rereadDay = useCallback(async () => {
    if (writes.open > 0) return;
    const { started } = writes;
    const target = dateRef.current;
    try {
      const list = await service.fetchScheduleItemsByDateAll(target);
      if (writes.started === started && target === dateRef.current)
        setItems(list);
    } catch (e) {
      logServiceError("ScheduleItems", "fetch", e);
    }
  }, [service, writes, dateRef, setItems]);

  // ── Create (manual item: routineId stays null — generator is S4-5) ──

  const createScheduleItem = useCallback(
    (
      itemDate: string,
      title: string,
      startTime: string,
      endTime: string,
      opts?: {
        isAllDay?: boolean;
        /** Last day, inclusive (#3181). Not after `itemDate` = one day. */
        endDate?: string;
        content?: string;
        noteId?: string;
        memo?: string;
        /**
         * Minutes before the start to notify (#1374), or null for none.
         * Defaults to the Settings pref, resolved here rather than by each
         * caller so every create path picks it up. Written ONTO the row —
         * see useReminderPrefs for why the default is not inherited at read
         * time.
         */
        reminderOffset?: number | null;
        /**
         * Called once the write has settled: the saved row, or `null` when it
         * failed (#376). The returned id is the OPTIMISTIC one — it names the
         * row that is about to exist, not one that does. A caller writing
         * something with an FK to `items_meta` (an item link) must wait for
         * this, or its insert races ahead of the row it points at.
         */
        onSaved?: (saved: ScheduleItem | null) => void;
        /**
         * A second write that rides along with this create — the creation
         * panel's note (#1642 P6, N-08). Called with the saved row once it
         * exists (so an FK to it holds), and its reversal is folded into the
         * create's ONE undo command: the first Ctrl+Z takes the note and the
         * event back together. It used to push a command of its own under
         * the same "create" label, so that press took only the note off and
         * still said the event's creation was undone. Resolve null when the
         * write did not land; the create is then recorded on its own.
         */
        alongside?: (saved: ScheduleItem) => Promise<{
          undo: () => Promise<void>;
          redo: () => Promise<void>;
        } | null>;
      },
    ): string => {
      const id = generateId("schedule");
      const now = new Date().toISOString();
      // #1374: resolved once, here, so the optimistic row and the follow-up
      // write cannot disagree. The rule itself is shared with the morning
      // paper's create (#1950) — see scheduleCreateReminder.
      const reminderOffset = resolveCreateReminderOffset(
        opts?.isAllDay ?? false,
        opts?.reminderOffset,
      );
      const endDate = laterEndDate(itemDate, opts?.endDate);
      const optimistic: ScheduleItem = {
        id,
        date: itemDate,
        title,
        startTime,
        endTime,
        ...(endDate !== undefined ? { endDate } : {}),
        completed: false,
        completedAt: null,
        routineId: null,
        templateId: null,
        memo: opts?.memo ?? null,
        noteId: opts?.noteId ?? null,
        content: opts?.content ?? null,
        isDeleted: false,
        deletedAt: null,
        isDismissed: false,
        isAllDay: opts?.isAllDay ?? false,
        reminderEnabled: reminderOffset !== null,
        reminderOffset,
        createdAt: now,
        updatedAt: now,
      };
      // Only reflect the optimistic row if it belongs to the anchored
      // date (a create for another day still persists, just off-screen).
      if (isOnDate(optimistic, date)) {
        setItems((prev) => [...prev, optimistic]);
      }
      /*
       * #1638 W4 (B-02 / B-03): the undo command is pushed HERE, once the row
       * exists, rather than beside the optimistic insert. Two faults came out
       * of the old order: a create that never landed still left an entry on
       * the stack (its "undo" soft-deleted an id the DB never had), and the
       * redo re-inserted the OPTIMISTIC row, dropping whatever the server
       * filled in (the reminder patch, the real timestamps).
       */
      const pushCreated = (
        saved: ScheduleItem,
        companion: {
          undo: () => Promise<void>;
          redo: () => Promise<void>;
        } | null,
      ) => {
        const takeOff = () => {
          setItems((prev) => prev.filter((i) => i.id !== id));
          // #568: the grid reads the host's range store, so without this the
          // row stayed on the calendar after the undo removed it from the DB.
          mirror.remove(id);
        };
        const putOn = () => {
          setItems((prev) =>
            isOnDate(saved, dateRef.current) ? [...prev, saved] : prev,
          );
          mirror.upsert(saved);
        };
        const own = reversible(
          takeOff,
          putOn,
          () => ds.softDeleteScheduleItem(id),
          () => ds.restoreScheduleItem(id),
          "Create",
        );
        push("scheduleItem", {
          label: "createScheduleItem",
          ...(companion
            ? {
                // The companion hangs off the row, so it goes first on the
                // way back and last on the way forward.
                undo: async () => {
                  await companion.undo();
                  await own.undo();
                },
                redo: async () => {
                  await own.redo();
                  await companion.redo();
                },
              }
            : own),
        });
      };

      ds.createScheduleItem(
        id,
        itemDate,
        title,
        startTime,
        endTime,
        undefined,
        undefined,
        opts?.noteId,
        opts?.isAllDay,
        opts?.content,
        opts?.memo,
        endDate,
      )
        .then((saved) => {
          // The row exists from here on, so the history entry is owed whatever
          // the reminder follow-up below does (#1638 W4). With a companion it
          // waits for that write instead, so the two share one entry (N-08).
          const alongside = opts?.alongside;
          if (!alongside) pushCreated(saved, null);
          // #1374: the reminder lands as a follow-up patch. It never rejects,
          // so a failed patch cannot hand the caller `onSaved(null)` for an
          // event that is on the calendar — the editor would stay open over
          // a row it just wrote.
          return applyCreateReminder(ds, saved, reminderOffset).then(
            (withReminder) => {
              if (isOnDate(withReminder, date)) {
                setItems((prev) =>
                  prev.map((i) => (i.id === id ? withReminder : i)),
                );
              }
              opts?.onSaved?.(withReminder);
              if (alongside) {
                void alongside(withReminder).then(
                  (companion) => pushCreated(saved, companion),
                  () => pushCreated(saved, null),
                );
              }
            },
          );
        })
        .catch((e) => {
          logServiceError("ScheduleItems", "create", e);
          // #1642 P6 (N-07): the optimistic row goes too. It used to stay in
          // this hook's list for the anchored day — a row the server never
          // took, still there until the next fetch.
          setItems((prev) => prev.filter((i) => i.id !== id));
          opts?.onSaved?.(null);
        });

      return id;
    },
    [ds, push, date, dateRef, setItems, mirror],
  );

  // ── Update (Issue 020 single-patch is enforced in DataService) ──────

  const updateScheduleItem = useCallback(
    (
      id: string,
      requested: Partial<
        Pick<
          ScheduleItem,
          | "title"
          | "startTime"
          | "endTime"
          | "completed"
          | "completedAt"
          | "memo"
          | "isAllDay"
          | "content"
          | "date"
          | "endDate"
          | "reminderOffset"
        >
      >,
      opts?: {
        skipUndo?: boolean;
        /**
         * The write did not all land (#3181). The fields are back to what they
         * were by then, on both lists; only the host can say so, and read its
         * own list again.
         */
        onFailed?: () => void;
      },
    ) => {
      // #568: reads the host's range store too — an edit on any day other than
      // the anchored one used to find nothing here and push no undo command.
      const prev = findItem(id);
      // #3181: an end date brought back to the start day is the end of a
      // one-day event, which is stored as none. The row's own day is known
      // here; the mapper only ever sees the patch.
      const startDate = requested.date ?? prev?.date;
      const updates =
        "endDate" in requested && startDate !== undefined
          ? {
              ...requested,
              endDate: laterEndDate(startDate, requested.endDate),
            }
          : requested;
      setItems((p) =>
        p.map((i) =>
          i.id === id
            ? { ...i, ...updates, updatedAt: new Date().toISOString() }
            : i,
        ),
      );
      // A copy, because a refused earlier edit still changes it. The host's
      // copy of the row can hold an end on the start day, which the table
      // refuses.
      const before = prev && {
        ...prev,
        endDate: laterEndDate(prev.date, prev.endDate),
      };
      if (before) {
        for (const earlier of unsettledRef.current)
          if (earlier.id === id) earlier.later.push(before);
      }
      const edit = { id, later: [] as ScheduleItem[] };
      unsettledRef.current.add(edit);
      ds.updateScheduleItem(id, updates)
        .catch((e) => {
          logServiceError("ScheduleItems", "update", e);
          /*
           * #3181: left on screen, a refused value is what the next edit takes
           * for the one to undo to. Put back here and not only read again, as
           * the read after a lost write is likely lost too. The title and the
           * dates are two writes, so a title saved before the dates were
           * refused goes back as well, until a read brings it.
           */
          if (before) {
            setItems((p) =>
              p.map((i) =>
                i.id === id
                  ? { ...i, ...fieldsToPutBack(i, updates, before) }
                  : i,
              ),
            );
            // The host painted the patch as it was asked for.
            mirror.patch(id, (row) => fieldsToPutBack(row, requested, before));
            for (const later of edit.later)
              Object.assign(later, fieldsToPutBack(later, updates, before));
          }
          void rereadDay();
          opts?.onFailed?.();
        })
        .finally(() => unsettledRef.current.delete(edit));

      if (before && !opts?.skipUndo) {
        // A field the row did not have comes out as a key holding undefined,
        // and the key has to stay: for `endDate` it is what makes the mapper
        // write NULL, so that undoing "give it an end date" takes it off.
        const prevValues = (): typeof updates => {
          const values: typeof updates = {};
          for (const key of Object.keys(updates) as Array<keyof typeof updates>)
            (values as Record<string, unknown>)[key] = before[key];
          return values;
        };
        const paint = (values: typeof updates) => {
          setItems((p) =>
            p.map((i) =>
              i.id === id
                ? { ...i, ...values, updatedAt: new Date().toISOString() }
                : i,
            ),
          );
          // #568: same patch into the grid's own copy, so the move/resize
          // visibly snaps back instead of waiting for a Realtime refetch.
          mirror.patch(id, values);
        };
        push("scheduleItem", {
          label: "updateScheduleItem",
          confirm: repeatConfirm(before),
          ...reversible(
            () => paint(prevValues()),
            () => paint(updates),
            () => ds.updateScheduleItem(id, prevValues()),
            () => ds.updateScheduleItem(id, updates),
            "Update",
          ),
        });
      }
    },
    [ds, push, findItem, setItems, mirror, rereadDay],
  );

  // ── Complete toggle ─────────────────────────────────────────────────

  const toggleComplete = useCallback(
    (id: string) => {
      // #568: range store included — see updateScheduleItem.
      const prev = findItem(id);
      setItems((p) =>
        p.map((i) =>
          i.id === id
            ? {
                ...i,
                completed: !i.completed,
                completedAt: !i.completed ? new Date().toISOString() : null,
                updatedAt: new Date().toISOString(),
              }
            : i,
        ),
      );
      ds.toggleScheduleItemComplete(id)
        .then((saved) =>
          setItems((p) => p.map((i) => (i.id === id ? saved : i))),
        )
        .catch((e) => logServiceError("ScheduleItems", "toggleComplete", e));

      if (prev) {
        const paintBefore = () => {
          setItems((p) => p.map((i) => (i.id === id ? prev : i)));
          // #568: restore the exact pre-toggle pair in the grid's copy —
          // patching only `completed` would leave a checkmark timestamp on a
          // row that is no longer done.
          mirror.patch(id, {
            completed: prev.completed,
            completedAt: prev.completedAt,
          });
        };
        const paintToggled = () => {
          const toggled = {
            completed: !prev.completed,
            completedAt: !prev.completed ? new Date().toISOString() : null,
          };
          setItems((p) =>
            p.map((i) => (i.id === id ? { ...i, ...toggled } : i)),
          );
          mirror.patch(id, toggled);
        };
        push("scheduleItem", {
          label: "toggleScheduleItemComplete",
          confirm: repeatConfirm(prev),
          undo: async () => {
            paintBefore();
            /*
             * #1638 W4 (B-09): SET the recorded value back rather than toggle
             * again. A second toggle assumes the row is still where this
             * command left it — flip it on another device (or through the MCP
             * tool) in between and the undo turns "done" back ON.
             */
            await landOrRevert(
              ds.updateScheduleItem(id, {
                completed: prev.completed,
                completedAt: prev.completedAt,
              }),
              paintToggled,
              "undoToggleComplete",
            );
          },
          redo: async () => {
            mirror.patch(id, {
              completed: !prev.completed,
              completedAt: !prev.completed ? new Date().toISOString() : null,
            });
            const saved = await landOrRevert(
              ds.toggleScheduleItemComplete(id),
              paintBefore,
              "redoToggleComplete",
            );
            setItems((p) => p.map((i) => (i.id === id ? saved : i)));
            // The server row is the truth for completedAt; the optimistic
            // patch above only covers the gap until it lands.
            mirror.patch(id, {
              completed: saved.completed,
              completedAt: saved.completedAt,
            });
          },
        });
      }
    },
    [ds, push, findItem, setItems, mirror],
  );

  // ── Dismiss / undismiss ─────────────────────────────────────────────

  const dismiss = useCallback(
    (id: string) => {
      // #568: the snapshot the undo needs to put the row back on the grid —
      // the host drops dismissed rows from its range store entirely, so a
      // field patch would have nothing to patch.
      const prev = findItem(id);
      setItems((p) =>
        p.map((i) =>
          i.id === id
            ? { ...i, isDismissed: true, updatedAt: new Date().toISOString() }
            : i,
        ),
      );
      ds.dismissScheduleItem(id).catch((e) =>
        logServiceError("ScheduleItems", "dismiss", e),
      );
      /*
       * #1642 P8 (K-03): no snapshot, no command. Without `prev` the undo
       * could not put the row back on the grid (the host drops dismissed rows
       * from its range store), and `repeatConfirm` could not tell a repeat's
       * occurrence from a one-off, so the undo ran without the question every
       * other write to a repeating row asks first.
       */
      if (!prev) return;
      const { hide, show } = dismissPaint(setItems, mirror, id, prev);
      push("scheduleItem", {
        label: "dismissScheduleItem",
        confirm: repeatConfirm(prev),
        ...reversible(
          show,
          hide,
          () => ds.undismissScheduleItem(id),
          () => ds.dismissScheduleItem(id),
          "Dismiss",
        ),
      });
    },
    [ds, push, findItem, setItems, mirror],
  );

  const undismiss = useCallback(
    // Resolves once the write has settled, landed or not (#1642 P8, C-03): a
    // caller that re-reads after it must wait, or the read can overtake the
    // write and bring the row back still skipped.
    (id: string): Promise<void> => {
      const prev = findItem(id);
      setItems((p) =>
        p.map((i) =>
          i.id === id
            ? { ...i, isDismissed: false, updatedAt: new Date().toISOString() }
            : i,
        ),
      );
      const settled = ds.undismissScheduleItem(id).then(
        () => undefined,
        (e: unknown) => logServiceError("ScheduleItems", "undismiss", e),
      );
      // K-03: the same rule as dismiss above.
      if (!prev) return settled;
      /*
       * #1638 (A-02): "bring the skipped day back" is the mirror image of the
       * skip beside it, and the skip has been undoable since #568. Without
       * this, the pair read as one reversible act and one final one.
       *
       * The row is put back on the grid the same way the dismiss undo does it
       * (mirror.restore with the snapshot, because the host drops dismissed
       * rows from its range store entirely).
       */
      const { hide, show } = dismissPaint(setItems, mirror, id, prev);
      push("scheduleItem", {
        label: "undismissScheduleItem",
        confirm: repeatConfirm(prev),
        ...reversible(
          hide,
          show,
          () => ds.dismissScheduleItem(id),
          () => ds.undismissScheduleItem(id),
          "Undismiss",
        ),
      });
      return settled;
    },
    [ds, push, findItem, setItems, mirror],
  );

  // ── Soft delete ─────────────────────────────────────────────────────

  const deleteScheduleItem = useCallback(
    (id: string, opts?: { skipUndo?: boolean }) => {
      // #568: range store included — a delete on any other day used to push
      // nothing at all (and Trash never learned about the row either).
      const target = findItem(id);
      if (target) {
        const deleted: ScheduleItem = {
          ...target,
          isDeleted: true,
          deletedAt: new Date().toISOString(),
        };
        setDeletedItems((d) => [deleted, ...d]);
      }
      setItems((prev) => prev.filter((i) => i.id !== id));
      ds.softDeleteScheduleItem(id).catch((e) =>
        logServiceError("ScheduleItems", "softDelete", e),
      );

      if (target && !opts?.skipUndo) {
        const putBack = () => {
          setItems((prev) =>
            isOnDate(target, dateRef.current) ? [...prev, target] : prev,
          );
          // #568: back onto the grid as well, with the delete flags cleared
          // (the snapshot was taken before the soft delete, so they are
          // already false — spelled out so a future snapshot source cannot
          // reinstate a row that renders as trashed).
          mirror.upsert({
            ...target,
            isDeleted: false,
            deletedAt: null,
          });
          setDeletedItems((prev) => prev.filter((i) => i.id !== id));
        };
        const takeAway = () => {
          setItems((prev) => prev.filter((i) => i.id !== id));
          mirror.remove(id);
          setDeletedItems((prev) => {
            const redoDeleted: ScheduleItem = {
              ...target,
              isDeleted: true,
              deletedAt: new Date().toISOString(),
            };
            return [redoDeleted, ...prev];
          });
        };
        push("scheduleItem", {
          label: "deleteScheduleItem",
          confirm: repeatConfirm(target),
          ...reversible(
            putBack,
            takeAway,
            () => ds.restoreScheduleItem(id),
            () => ds.softDeleteScheduleItem(id),
            "Delete",
          ),
        });
      }
    },
    [ds, push, findItem, dateRef, setItems, setDeletedItems, mirror],
  );

  const bulkDeleteScheduleItems = useCallback(
    async (ids: string[]): Promise<number> => {
      const idSet = new Set(ids);
      // Snapshots BEFORE the removal, so the undo can put the rows back on the
      // grid rather than only in the DB (#568's rule, applied to a batch).
      const targets = ids
        .map((id) => findItem(id))
        .filter((i): i is ScheduleItem => i != null);
      setItems((prev) => prev.filter((i) => !idSet.has(i.id)));
      let count: number;
      try {
        count = await ds.bulkDeleteScheduleItems(ids);
      } catch (e) {
        logServiceError("ScheduleItems", "bulkDelete", e);
        return 0;
      }
      /*
       * #1638 (A-10): pushed after the batch lands, and only if it did —
       * the same rule the single delete follows. One command for the whole
       * batch: it was one action, so one Ctrl+Z reverses it.
       */
      if (count > 0) {
        const putBack = (rows: ScheduleItem[]) => {
          setItems((prev) => [
            ...prev,
            ...rows.filter((t) => isOnDate(t, dateRef.current)),
          ]);
          for (const row of rows) {
            mirror.upsert({ ...row, isDeleted: false, deletedAt: null });
          }
        };
        const takeAway = (rows: ScheduleItem[]) => {
          const gone = new Set(rows.map((r) => r.id));
          setItems((prev) => prev.filter((i) => !gone.has(i.id)));
          for (const row of rows) mirror.remove(row.id);
        };
        push("scheduleItem", {
          label: "deleteScheduleItem",
          undo: async () => {
            putBack(targets);
            // One restore per row, so one lost write must not decide for the
            // rest: the rows that did come back stay, and only the ones that
            // did not are taken off the grid again before the throw.
            const results = await Promise.allSettled(
              targets.map((t) => ds.restoreScheduleItem(t.id)),
            );
            const lost = targets.filter(
              (_, i) => results[i].status === "rejected",
            );
            if (lost.length > 0) {
              const first = results.find(
                (r): r is PromiseRejectedResult => r.status === "rejected",
              );
              logServiceError("ScheduleItems", "undoBulkDelete", first?.reason);
              takeAway(lost);
              throw first?.reason;
            }
          },
          redo: async () => {
            takeAway(targets);
            await landOrRevert(
              ds.bulkDeleteScheduleItems(ids),
              () => putBack(targets),
              "redoBulkDelete",
            );
          },
        });
      }
      return count;
    },
    [ds, push, findItem, dateRef, setItems, mirror],
  );

  return {
    createScheduleItem,
    updateScheduleItem,
    toggleComplete,
    dismiss,
    undismiss,
    deleteScheduleItem,
    bulkDeleteScheduleItems,
  };
}
