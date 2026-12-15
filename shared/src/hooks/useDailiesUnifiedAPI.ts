import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import type { DailyNode } from "../types/daily";
import type { DataService } from "../services/DataService";
import { logServiceError } from "../utils/logError";
import { todayDateKey } from "../utils/dateKey";
import { afterSettled } from "../utils/undoRedo/pendingWrite";
import { createNoopUndoRedo, type UndoRedoLike } from "./useTodoTreeHistory";
import { useSyncDomains } from "./useSyncDomains";
import { useDomainLoad } from "./useDomainLoad";
import {
  fillDailyBodies,
  mergeDailySummaries,
  rowsWithoutHead,
} from "./dailyListMerge";
import { subscribeDailyMerges, type DailyMerge } from "../state/dailyMerges";
import {
  getDailySelection,
  setDailySelection,
  clearDailySelection,
} from "../state/materialsSelectionStore";

/**
 * Options the host injects. The shared hook takes the DataService and a
 * host UndoRedo Context by injection so it is host-agnostic (CLAUDE.md
 * §6.4). `undoRedo` defaults to a no-op (web — real UndoRedo lands in S6,
 * same as the todos domain). `useSyncContext` is read directly because it
 * is itself a shared Context (S1) the Provider order guarantees.
 */
/** Pause before a failed body read of the open day is tried again (#2325). */
const BODY_RETRY_MS = 3000;

export interface UseDailiesUnifiedAPIOptions {
  dataService: DataService;
  undoRedo?: UndoRedoLike;
}

/**
 * DU-G G4: behaviour-preserving port of the former legacy Daily hook, with the
 * DataService call sites rewritten to the Unified (items_meta +
 * dailies_payload) method names. The legacy Daily Bridge class
 * that mapped legacy → Unified names (and constructed the `daily-${date}`
 * id) has been retired; this hook now calls `*Unified` DataService methods
 * directly. The date→id mapping (`daily-${date}`) and the
 * fetch-then-soft-delete / fetch-flip-write logic that lived in the Bridge
 * are inlined here verbatim.
 *
 * Optimistic local mutation + fire-and-forget persistence + undo/redo
 * commands. Must sit inside a Sync Provider (reads `useSyncContext`) —
 * CLAUDE.md §6.2 order places Daily after Sync.
 */
export function useDailiesUnifiedAPI(options: UseDailiesUnifiedAPIOptions) {
  const ds = options.dataService;
  const { push } = options.undoRedo ?? createNoopUndoRedo();
  const syncVersion = useSyncDomains("dailies");
  // The error card's "Retry" (#2582): a bump re-runs the load below. It rides
  // on `version`, not `anchor`, because the anchor is part of the snapshot
  // key and a retry must refill the same "dailies" snapshot the mount replays.
  const [reloadTick, setReloadTick] = useState(0);
  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  const [dailies, setDailies] = useState<DailyNode[]>([]);
  const [deletedDailies, setDeletedDailies] = useState<DailyNode[]>([]);
  const [selectedDate, setSelectedDateState] = useState<string>(
    // #282: seed from the module-level store so a Materials tab/section switch
    // returns to the date the user was on. Falls back to today when the store
    // is empty (fresh session). Day-start-hour aware: before the configured
    // rollover hour this is still "yesterday" (#218), so a 2 AM entry lands on
    // the right daily.
    () => getDailySelection() ?? todayDateKey(),
  );
  // #282: write-through wrapper. Every PUBLIC setSelectedDate call is
  // user-driven, so persist it to the store. The today-default initializer
  // above deliberately does NOT write (an untouched default must not pin the
  // store to today and mask a later restore). Picking TODAY clears the store
  // instead of pinning today's concrete date — a pinned date would reopen
  // yesterday after midnight in a long-lived session, while an empty store
  // already means "today" on restore.
  const setSelectedDate = useCallback((date: string): void => {
    setSelectedDateState(date);
    if (date === todayDateKey()) clearDailySelection();
    else setDailySelection(date);
  }, []);
  const dailiesRef = useRef(dailies);
  const deletedDailiesRef = useRef(deletedDailies);
  const selectedDateRef = useRef(selectedDate);
  useEffect(() => {
    selectedDateRef.current = selectedDate;
  }, [selectedDate]);
  /*
   * #2325 — bodies. The list holds light rows (`bodyLoaded: false`); the open
   * day's body is fetched here. `staleDatesRef` names an open day whose row
   * moved while its body stayed on screen (see mergeDailySummaries), and
   * `writeGenRef` counts local writes per date, so a body read that a local
   * write overtook is dropped instead of putting the older text back.
   */
  const staleDatesRef = useRef(new Set<string>());
  const writeGenRef = useRef(new Map<string, number>());
  const hydratingRef = useRef(new Set<string>());
  /** Light rows whose whole body was fetched for the excerpt, by updatedAt. */
  const bodyFetchedAtRef = useRef(new Map<string, string>());
  // A body read that failed is tried again after a pause rather than leaving
  // the day behind its skeleton until something else moves (#2325).
  const [bodyRetry, setBodyRetry] = useState(0);
  const bodyRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (bodyRetryTimerRef.current !== null)
        clearTimeout(bodyRetryTimerRef.current);
    },
    [],
  );
  useEffect(() => {
    dailiesRef.current = dailies;
  }, [dailies]);
  useEffect(() => {
    deletedDailiesRef.current = deletedDailies;
  }, [deletedDailies]);

  /*
   * #3084 — the days whose newest write the server refused, each with the row
   * the server is known to hold for it (null: no row at all).
   *
   * The list itself keeps the refused text: it is the editor's only copy, and
   * the editor is mounted from it again whenever the day is reopened. Putting
   * the server's row back into the list instead would hand the editor an empty
   * or older body to remount with. So the list stays as written, and
   * `storedDailies` lays these rows over it for what the list SAYS about a
   * day (whether it has an entry, its first line).
   *
   * `serverRowsRef` follows the server's row of every day with a write still
   * out or refused, so the refusal knows what to fall back to. A later write
   * that landed, and a list read, move it forward: neither is ever replaced by
   * the row from before them. Its days are also the ones a list read must not
   * take the text from (`unsavedDates`): while a write is out, the list holds
   * text the server may never get.
   */
  const [refused, setRefused] = useState<ReadonlyMap<string, DailyNode | null>>(
    () => new Map(),
  );
  const refusedRef = useRef(refused);
  const serverRowsRef = useRef(new Map<string, DailyNode | null>());
  const updateRefused = useCallback(
    (change: (next: Map<string, DailyNode | null>) => void): void => {
      const next = new Map(refusedRef.current);
      change(next);
      refusedRef.current = next;
      setRefused(next);
    },
    [],
  );

  /** Days whose text in the list the server may not hold (see above). */
  const unsavedDates = (): Set<string> =>
    new Set([...serverRowsRef.current.keys(), ...refusedRef.current.keys()]);

  /*
   * A write of `date` has started; `before` is the row before it. Only the
   * newest write of a day says whether the day is stored (the same rule as the
   * screen's save notice): writes of one day run side by side and each carries
   * the whole day. The row before the first write still out is what the
   * server holds, until a write lands.
   */
  const trackWrite = useCallback(
    (date: string, write: Promise<DailyNode>, before: DailyNode | null) => {
      // A body read for this date that is still out is now older (#2325).
      const gen = (writeGenRef.current.get(date) ?? 0) + 1;
      writeGenRef.current.set(date, gen);
      if (!serverRowsRef.current.has(date)) {
        serverRowsRef.current.set(date, before);
      }
      void write.then(
        (saved) => {
          if (writeGenRef.current.get(date) === gen) {
            serverRowsRef.current.delete(date);
            if (refusedRef.current.has(date)) {
              updateRefused((next) => next.delete(date));
            }
            return;
          }
          // An older write landed: the server holds its text now. Nothing to
          // move once the day was forgotten (`forgetUnsaved`).
          if (!serverRowsRef.current.has(date)) return;
          serverRowsRef.current.set(date, saved);
          if (refusedRef.current.has(date)) {
            updateRefused((next) => next.set(date, saved));
          }
        },
        () => {
          if (writeGenRef.current.get(date) !== gen) return;
          const known = serverRowsRef.current.get(date) ?? null;
          updateRefused((next) => next.set(date, known));
        },
      );
    },
    [updateRefused],
  );

  /*
   * The day left the list (deleted, its create undone) or came back as the
   * server's row (restored from the trash): no text of this client's is at
   * stake for it any more. The writes still out stop being its newest, so
   * their answers cannot put the forgotten state back.
   */
  const forgetUnsaved = useCallback(
    (date: string): void => {
      writeGenRef.current.set(date, (writeGenRef.current.get(date) ?? 0) + 1);
      serverRowsRef.current.delete(date);
      if (refusedRef.current.has(date)) {
        updateRefused((next) => next.delete(date));
      }
    },
    [updateRefused],
  );

  // #2325: the list without the bodies. Only the rows whose head cannot be
  // read (a legacy plain-text body) fetch theirs, for the excerpt.
  // A row whose body was already fetched at this `updatedAt` is not
  // fetched again — the merge keeps the body this list already holds.
  const withExcerptBodies = async (
    service: DataService,
    rows: DailyNode[],
  ): Promise<DailyNode[]> => {
    const fetchedAt = bodyFetchedAtRef.current;
    const stampOf = new Map(rows.map((r) => [r.id, r.updatedAt]));
    const missing = rowsWithoutHead(rows).filter(
      (id) => fetchedAt.get(id) !== stampOf.get(id),
    );
    if (missing.length === 0) return rows;
    const bodies = await service.fetchDailyBodiesUnified(missing);
    for (const id of missing) fetchedAt.set(id, stampOf.get(id) ?? "");
    return fillDailyBodies(rows, bodies);
  };

  /*
   * Load on mount and on every dailies bump, through the shared load effect
   * (#672 / #891). The hand-written effect this replaces logged a failure and
   * then said nothing: it had no loading flag and no error state at all, so a
   * failed read was indistinguishable from "you have no dailies yet" — an
   * empty list, silently, for the rest of the session.
   *
   * `isLoading` / `error` are therefore NEW on this hook's surface rather than
   * a rename of something that was already there. #296's un-latch (an error
   * clears on the next successful read) matters here because the Daily UI's
   * error card (#2582) reads `error` and its "Retry" calls `reload`.
   *
   * `refetchReportsLoading: false` for the same reason as todos and notes:
   * Realtime echoes this tab's own writes back, so a bump-driven re-read must
   * not read as "no data yet" — every keystroke-driven save bumps the counter.
   */
  const { isLoading, error } = useDomainLoad({
    domain: "Daily",
    snapshotKey: "dailies",
    skipWhenFresh: ["dailies"],
    dataService: ds,
    version: syncVersion + reloadTick,
    load: async (service) =>
      withExcerptBodies(service, await service.listDailySummariesUnified()),
    // #2333: a row kept from the snapshot still has the body it was given.
    delta: {
      readCursor: (service) => service.readItemChangeCursor(),
      read: async (service, cursor, base) => {
        const read = await service.fetchDailyChanges(cursor, base);
        if (read === null) return null;
        return { ...read, data: await withExcerptBodies(service, read.data) };
      },
    },
    apply: (rows) => {
      // #3084: what the server holds now, for the days a write is out or was
      // refused for.
      if (serverRowsRef.current.size > 0 || refusedRef.current.size > 0) {
        const byDate = new Map(rows.map((r) => [r.date, r]));
        for (const date of serverRowsRef.current.keys()) {
          serverRowsRef.current.set(date, byDate.get(date) ?? null);
        }
        if (refusedRef.current.size > 0) {
          updateRefused((next) => {
            for (const date of next.keys()) {
              next.set(date, byDate.get(date) ?? null);
            }
          });
        }
      }
      setDailies((prev) => {
        // Read when the update runs, not when the read landed: a write may
        // have started or settled in between. Only refs are read and the stale
        // set is only added to, so running twice (StrictMode) is harmless.
        const unsaved = unsavedDates();
        const merged = mergeDailySummaries(prev, rows, selectedDateRef.current);
        // A day with a write still out is read again as before (#2289); the
        // body read below leaves its text alone while the write is out. A
        // refused day is not: there is nothing to learn from the server's
        // body that the editor could take.
        for (const date of merged.stale) {
          if (!refusedRef.current.has(date)) staleDatesRef.current.add(date);
        }
        return keepUnsavedRows(prev, merged.list, unsaved);
      });
    },
    fallbackMessage: "Failed to load dailies",
    refetchReportsLoading: false,
  });

  /*
   * #2325 — fetch the open day's body when its row is light, or when the row
   * moved while the body stayed on screen. The editor waits for it
   * (DailyView draws a skeleton while `bodyLoaded` is false), so nothing can
   * save a day over a body this client never had.
   */
  useEffect(() => {
    const date = selectedDate;
    const row = dailies.find((d) => d.date === date);
    if (!row) return;
    if (row.bodyLoaded !== false && !staleDatesRef.current.has(date)) return;
    if (hydratingRef.current.has(date)) return;
    hydratingRef.current.add(date);
    staleDatesRef.current.delete(date);
    const gen = writeGenRef.current.get(date) ?? 0;
    void ds
      .getDailyByDateUnified(date)
      .then((full) => {
        if ((writeGenRef.current.get(date) ?? 0) !== gen) return;
        setDailies((prev) =>
          prev.map((d) => {
            if (d.date !== date) return d;
            // A text the server may not have (#3084: a write still out, or
            // refused): the server's body would take it from the editor. A
            // light row holds no text.
            const unsaved =
              serverRowsRef.current.has(date) || refusedRef.current.has(date);
            if (unsaved && d.bodyLoaded !== false) {
              return d;
            }
            // No row on the server any more (deleted elsewhere): there is no
            // body to protect, so the day opens empty like a day never
            // written, and a save creates it again.
            if (!full) return { ...d, content: "", bodyLoaded: true };
            return { ...full, bodyLoaded: true };
          }),
        );
      })
      .catch((e) => {
        logServiceError("Daily", "loadBody", e);
        if (bodyRetryTimerRef.current !== null)
          clearTimeout(bodyRetryTimerRef.current);
        bodyRetryTimerRef.current = setTimeout(() => {
          bodyRetryTimerRef.current = null;
          setBodyRetry((n) => n + 1);
        }, BODY_RETRY_MS);
      })
      .finally(() => {
        hydratingRef.current.delete(date);
      });
  }, [ds, selectedDate, dailies, bodyRetry]);

  /*
   * #2336 — a send merged this day with what the server held. The merged body
   * is the day now, so it is taken at once, and a body read already out is
   * older than it. `lastMerge` tells the editor to start from it.
   */
  const [lastMerge, setLastMerge] = useState<DailyMerge | null>(null);
  useEffect(
    () =>
      subscribeDailyMerges((merge) => {
        const { date, body, updatedAt } = merge;
        writeGenRef.current.set(date, (writeGenRef.current.get(date) ?? 0) + 1);
        staleDatesRef.current.delete(date);
        // The merged body is on the server: nothing of the day is unsaved.
        serverRowsRef.current.delete(date);
        if (refusedRef.current.has(date)) {
          updateRefused((next) => next.delete(date));
        }
        setDailies((prev) =>
          prev.map((d) =>
            d.date === date
              ? { ...d, content: body, updatedAt, bodyLoaded: true }
              : d,
          ),
        );
        setLastMerge(merge);
      }),
    [updateRefused],
  );

  // Soft-delete by date. The retired Bridge resolved date → existing row →
  // softDeleteDailyUnified(id); a missing row is a silent no-op. Inlined
  // verbatim so the date-keyed surface stays identical.
  const softDeleteDailyByDate = useCallback(
    async (date: string): Promise<void> => {
      const existing = await ds.getDailyByDateUnified(date);
      if (!existing) return;
      await ds.softDeleteDailyUnified(existing.id);
    },
    [ds],
  );

  /*
   * #2309 — the writes that wait for a day's first create.
   *
   * The id is `daily-<date>`, so a day can be created exactly once. The
   * service's upsert reads the row and creates it when absent, and on a slow
   * network the editor's next debounced save reads "absent" too, before the
   * first create has landed: both inserted, and the second hit duplicate key
   * (409). The optimistic node below cannot stop that — it is local, the
   * server row is not there yet.
   *
   * So while a create is in flight for a date, every later write for that
   * date queues behind it, in call order: by the time each one runs the row
   * exists and its upsert becomes an update. The entry is dropped when the
   * last queued write settles, and writes for a day that already exists keep
   * running side by side as before — holding all of them in line would make
   * a slow network fall further behind with every keystroke.
   */
  const createGateRef = useRef(new Map<string, Promise<DailyNode>>());

  const writeDaily = useCallback(
    (date: string, content: string, creates: boolean): Promise<DailyNode> => {
      const gates = createGateRef.current;
      const ahead = gates.get(date);
      // `ownEcho`: the optimistic update in upsertDaily already holds the
      // body, so its Realtime echo need not refetch the whole list (#2290).
      const upsert = () =>
        ds.upsertDailyByDateUnified(date, content, { ownEcho: true });
      if (!ahead && !creates) return upsert();
      const write = ahead ? afterSettled(ahead).then(upsert) : upsert();
      gates.set(date, write);
      void afterSettled(write).then(() => {
        if (gates.get(date) === write) gates.delete(date);
      });
      return write;
    },
    [ds],
  );

  /**
   * Optimistic write. The local state update is synchronous; the returned
   * promise resolves with the PERSISTED node once the row actually exists
   * (or null if the write failed — it is already logged). A node with `queued`
   * went into the send-later box instead (#2336), so the row is not proven yet.
   *
   * Callers may keep ignoring the promise (fire-and-forget is still the
   * default shape). It exists for work that must not run before the row is
   * in `items_meta`: a brand-new day's `[[ ]]` edge FK-references it, and the
   * optimistic node above appears well before the write lands, so local
   * presence is not proof of persistence (#371).
   */
  const upsertDaily = useCallback(
    (
      date: string,
      content: string,
      opts?: { skipUndo?: boolean },
    ): Promise<DailyNode | null> => {
      const existing = dailiesRef.current.find((m) => m.date === date);
      const now = new Date().toISOString();
      // Started before the push so the undo closure can hold it (#1682): a
      // delete fired while this upsert is in flight would be re-created by it
      // a moment later, leaving the day back with the undo already spent.
      const write = writeDaily(date, content, !existing);
      trackWrite(date, write, existing ?? null);
      // Take the server's stamp once the save lands, while the row still
      // holds the text it wrote (#2325). The list's re-read then finds the
      // day unmoved, instead of counting this client's own save as a change
      // and fetching the open day's body again.
      void write.then(
        (saved) =>
          setDailies((prev) =>
            prev.map((m) =>
              m.date === date && m.content === content
                ? { ...m, updatedAt: saved.updatedAt }
                : m,
            ),
          ),
        () => {},
      );

      if (existing) {
        setDailies((prev) =>
          prev.map((m) =>
            m.date === date
              ? {
                  ...m,
                  content,
                  updatedAt: now,
                  // The written text IS the whole body now.
                  ...(m.bodyLoaded === false ? { bodyLoaded: true } : {}),
                }
              : m,
          ),
        );
      } else {
        const newDaily: DailyNode = {
          id: `daily-${date}`,
          date,
          content,
          createdAt: now,
          updatedAt: now,
        };
        setDailies((prev) => [newDaily, ...prev]);
        if (!opts?.skipUndo) {
          push("daily", {
            label: "createDaily",
            undo: async () => {
              setDailies((p) => p.filter((m) => m.date !== date));
              forgetUnsaved(date);
              await afterSettled(write);
              await softDeleteDailyByDate(date);
            },
            redo: () => {
              setDailies((p) => [newDaily, ...p]);
              // Tracked like any save (#3084): a refused redo must not read
              // as stored, and one that lands shows the day again.
              const again = writeDaily(date, content, true);
              trackWrite(date, again, null);
              return again.then(() => {});
            },
          });
        }
      }

      return write.catch((e) => {
        logServiceError("Daily", "sync", e);
        return null;
      });
    },
    [push, softDeleteDailyByDate, writeDaily, trackWrite, forgetUnsaved],
  );

  const deleteDaily = useCallback(
    (date: string, opts?: { skipUndo?: boolean }) => {
      const target = dailiesRef.current.find((m) => m.date === date);
      setDailies((prev) => prev.filter((m) => m.date !== date));
      // #3084: a refused day being deleted. Kept for the undo below.
      const refusedAs = refusedRef.current.has(date)
        ? { stored: refusedRef.current.get(date) ?? null }
        : null;
      forgetUnsaved(date);
      const landed = softDeleteDailyByDate(date);
      void landed.catch((e) => logServiceError("Daily", "delete", e));

      if (target) {
        const deleted: DailyNode = {
          ...target,
          isDeleted: true,
          deletedAt: new Date().toISOString(),
        };
        setDeletedDailies((d) => [deleted, ...d]);

        if (!opts?.skipUndo) {
          push("daily", {
            label: "deleteDaily",
            // #1682: the restore waits for the delete it reverses, and its
            // own failure reaches the manager instead of console.warn.
            undo: async () => {
              setDailies((p) => [target, ...p]);
              /*
               * The day comes back as it was on screen, refused text and all:
               * that text is the reader's only copy, so it is not traded for
               * the server's row. It is still not stored, so the day is
               * refused again, over the row the restore brings back (none,
               * for a day the server never had).
               */
              if (refusedAs !== null) {
                serverRowsRef.current.set(date, refusedAs.stored);
                updateRefused((next) => next.set(date, refusedAs.stored));
              }
              setDeletedDailies((d) => d.filter((m) => m.date !== date));
              await afterSettled(landed);
              await ds.restoreDailyUnified(`daily-${date}`);
            },
            redo: () => {
              setDailies((p) => p.filter((m) => m.date !== date));
              forgetUnsaved(date);
              setDeletedDailies((d) => [deleted, ...d]);
              return softDeleteDailyByDate(date).then(() => {});
            },
          });
        }
      }
    },
    [ds, push, softDeleteDailyByDate, forgetUnsaved, updateRefused],
  );

  const loadDeletedDailies = useCallback(async () => {
    try {
      const data = await ds.fetchDeletedDailiesUnified();
      setDeletedDailies(data);
    } catch (e) {
      logServiceError("Daily", "fetchDeleted", e);
    }
  }, [ds]);

  const restoreDaily = useCallback(
    (date: string) => {
      const target = deletedDailiesRef.current.find((m) => m.date === date);
      forgetUnsaved(date);
      if (target) {
        const restored: DailyNode = {
          ...target,
          isDeleted: false,
          deletedAt: null,
        };
        setDailies((m) => [restored, ...m]);
      }
      setDeletedDailies((prev) => prev.filter((m) => m.date !== date));
      ds.restoreDailyUnified(`daily-${date}`).catch((e) =>
        logServiceError("Daily", "restore", e),
      );
    },
    [ds, forgetUnsaved],
  );

  const permanentDeleteDaily = useCallback(
    (date: string) => {
      setDeletedDailies((prev) => prev.filter((m) => m.date !== date));
      ds.permanentDeleteDailyUnified(`daily-${date}`).catch((e) =>
        logServiceError("Daily", "permanentDelete", e),
      );
    },
    [ds],
  );

  // Pin toggle. The retired Bridge had no atomic Unified toggle — it
  // resolved date → existing row, threw if absent, then wrote the flipped
  // isPinned via updateDailyUnified. N=1 single-user app so the read+write
  // race is not a concern. Inlined verbatim.
  const toggleDailyPinByDate = useCallback(
    async (date: string): Promise<DailyNode> => {
      const existing = await ds.getDailyByDateUnified(date);
      if (!existing) {
        throw new Error(`toggleDailyPin: no daily for date "${date}"`);
      }
      return ds.updateDailyUnified(existing.id, {
        isPinned: !existing.isPinned,
      });
    },
    [ds],
  );

  const togglePin = useCallback(
    (date: string) => {
      const daily = dailiesRef.current.find((m) => m.date === date);
      if (!daily) return;

      const newPinned = !daily.isPinned;

      setDailies((prev) =>
        prev.map((m) => (m.date === date ? { ...m, isPinned: newPinned } : m)),
      );
      const landed = toggleDailyPinByDate(date);
      void landed.catch((e) => logServiceError("Daily", "pin", e));

      push("daily", {
        label: "togglePin",
        /*
         * #1682 — this one MUST wait, not just report.
         *
         * The write is a toggle, not an assignment: it reads the stored flag
         * and flips it. Two of them racing land on the same value, so an undo
         * fired before the first flip settled would leave the pin exactly
         * where the user did not want it.
         */
        undo: async () => {
          setDailies((p) =>
            p.map((m) =>
              m.date === date ? { ...m, isPinned: !newPinned } : m,
            ),
          );
          await afterSettled(landed);
          await toggleDailyPinByDate(date);
        },
        redo: () => {
          setDailies((p) =>
            p.map((m) => (m.date === date ? { ...m, isPinned: newPinned } : m)),
          );
          return toggleDailyPinByDate(date).then(() => {});
        },
      });
    },
    [push, toggleDailyPinByDate],
  );

  const selectedDaily = useMemo(
    () => dailies.find((m) => m.date === selectedDate),
    [dailies, selectedDate],
  );

  /**
   * The list as the server holds it (#3084), for what the screen says about a
   * day: whether it has an entry, and its first line. `dailies` keeps the text
   * a refused save wrote, because that is what the editor opens; read the
   * bodies from there, never from here.
   */
  const storedDailies = useMemo(
    () => overlayStoredRows(dailies, refused),
    [dailies, refused],
  );

  const getDailyForDate = useCallback((date: string): DailyNode | undefined => {
    return dailiesRef.current.find((m) => m.date === date);
  }, []);

  return useMemo(
    () => ({
      dailies,
      storedDailies,
      isLoading,
      error,
      reload,
      deletedDailies,
      selectedDate,
      setSelectedDate,
      selectedDaily,
      lastMerge,
      upsertDaily,
      deleteDaily,
      togglePin,
      loadDeletedDailies,
      restoreDaily,
      permanentDeleteDaily,
      getDailyForDate,
    }),
    [
      dailies,
      storedDailies,
      isLoading,
      error,
      reload,
      deletedDailies,
      selectedDate,
      setSelectedDate,
      selectedDaily,
      lastMerge,
      upsertDaily,
      deleteDaily,
      togglePin,
      loadDeletedDailies,
      restoreDaily,
      permanentDeleteDaily,
      getDailyForDate,
    ],
  );
}

/**
 * #3084 — a list read laid over a list that holds text the server may not
 * have: a day with a write still out or refused (`unsaved`) keeps the text
 * this client wrote, on whatever else the read says of the row. The read
 * cannot be newer than a text the server never got, and dropping it would take
 * the only copy from the editor.
 *
 * A light row is never kept: it has no text, and calling it loaded would open
 * the day on "" and let the next save write that over the stored body.
 */
export function keepUnsavedRows(
  prev: readonly DailyNode[],
  list: DailyNode[],
  unsaved: ReadonlySet<string>,
): DailyNode[] {
  if (unsaved.size === 0) return list;
  const local = new Map(
    prev
      .filter((row) => unsaved.has(row.date) && row.bodyLoaded !== false)
      .map((row) => [row.date, row]),
  );
  if (local.size === 0) return list;
  const kept = list.map((row) => {
    const mine = local.get(row.date);
    if (!mine) return row;
    local.delete(row.date);
    return { ...row, content: mine.content, bodyLoaded: true };
  });
  // Days the server has no row for: still the reader's text.
  return [...local.values(), ...kept];
}

/** The rows of `list` as the server holds them (see `storedDailies`). */
function overlayStoredRows(
  list: DailyNode[],
  refused: ReadonlyMap<string, DailyNode | null>,
): DailyNode[] {
  if (refused.size === 0) return list;
  const out: DailyNode[] = [];
  for (const row of list) {
    if (!refused.has(row.date)) {
      out.push(row);
      continue;
    }
    const stored = refused.get(row.date);
    // No row on the server: the day has no entry yet.
    if (!stored) continue;
    // Only the body is taken from the server's row. The pin is written apart
    // from it, so the list's own value is the one to show.
    out.push({
      ...row,
      content: stored.content,
      bodyLoaded: stored.bodyLoaded,
      headContent: stored.headContent,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
    });
  }
  return out;
}
