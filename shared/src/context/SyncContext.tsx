import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { SyncContext, type WebSyncContextValue } from "./SyncContextValue";
import {
  SYNC_DOMAINS,
  domainsForChange,
  uniformDomainVersions,
  type SyncDomain,
} from "./syncDomains";
import { createSyncBumpQueue } from "./syncBumpQueue";
import { createSyncResume } from "./syncResume";
import { getSupabaseClient } from "../services/supabaseClient";
import { isOwnEcho } from "../services/ownWriteLedger";
import { sendOutbox } from "../services/dataServiceFactory";
import {
  refreshOutboxCounts,
  subscribeOutboxSendRequests,
} from "../state/outbox";
import {
  reportChannelStatus,
  reportChannelStopped,
} from "../state/connectionNotice";

/** A save held while online goes out this soon, however fast the next arrives. */
const OUTBOX_SEND_REQUEST_DELAY_MS = 1000;

/**
 * Web Sync Provider — Supabase Realtime backed (S8, replaces the S1 no-op).
 *
 * Subscribes to `postgres_changes` on every owned table via ONE channel.
 * Each change debounces a counter bump (300 ms) that the domain `*API` hooks
 * keep in their load-effect deps. The delta-pull engine of the Tauri era is
 * intentionally NOT revived — refetching a whole domain is sufficient for the
 * N=1 always-online web build.
 *
 * #499 made the bump PER DOMAIN. It used to be one counter for the whole app,
 * so any change refetched every mounted domain; because Realtime echoes a
 * tab's own writes back to it, the five PATCHes behind one note edit turned
 * into four full sweeps of every table (~86 REST requests measured), one of
 * which WROTE to `timer_settings` (fetching the settings materialises the
 * row). A change now routes through `domainsForChange` and moves only the
 * counters it affects.
 *
 * The debounce collapses bursts (e.g. a multi-row DnD reorder firing many
 * UPDATEs) into a single refetch, remembering which domains the burst spanned.
 *
 * A gap in the connection is covered separately (#2329, `syncResume.ts`):
 * changes made while the socket was down never arrive as messages, so a
 * re-join, the `online` event and a return to the page after a long time
 * hidden each re-read every domain once.
 *
 * RLS: Realtime delivers only rows the JWT may read — the same owner-only
 * policies (0008) that guard PostgREST also gate Realtime. We call
 * `realtime.setAuth(token)` BEFORE subscribing so a subscription that
 * starts right after a session restore is RLS-aware (without the explicit
 * setAuth there is a window where the socket connects before the auth
 * token is attached, and RLS-filtered rows would not be delivered).
 *
 * Single-file Context (CLAUDE.md §6.3 exception: self-contained, no other
 * provider depends on it), mirroring the `ToastContext` precedent. Must be
 * mounted ONCE near the top of the tree (not per-section) — see
 * web/src/MainScreen.tsx — so the channel is not torn down and
 * reconnected on every section switch.
 */

/**
 * Every owned table whose changes should trigger a refetch. Mirrors the
 * 0008 unified schema (items_meta + 5 payloads + the wiki_tag graph) and the
 * W3 timer/audio tables (0018). Kept in sync with the
 * `supabase_realtime` publication as the migrations leave it —
 * 0017_realtime_publication.sql + 0018_timer_audio_tables.sql add,
 * 0026_drop_calendars.sql removes — a table missing from EITHER side means
 * that domain will not follow cross-tab edits. Do not drop the wiki_tag_*
 * rows. The lockstep test (syncRealtimeTables.test.ts) replays those
 * migrations in order and enforces the match, minus the tables it lists as
 * published but deliberately unsubscribed (the extension-app tables, #2720;
 * the routine-group tables and the two 0018 sound-queue tables, #2757).
 *
 * W3-B note: 0018 publishes six timer/sound tables to supabase_realtime. Four
 * are subscribed here; the two sound-queue tables are not (#2757). The four
 * consumers differ, which is why they do NOT share one domain:
 *  - `timer_settings` / `pomodoro_presets` are read by the TimerProvider,
 *    which refetches both on a `timer` bump.
 *  - `timer_sessions` is write-heavy (a row per start / pause / reset / phase
 *    end) and its only reader is Briefing (useBriefingFetch →
 *    fetchTimerSessions), so since #993 it routes to its OWN `sessions`
 *    domain. Sharing `timer` made every pomodoro transition re-run
 *    TimerProvider's settings + preset fetches — and fetching the settings
 *    MATERIALISES the row, so it was not even a free read.
 *  - `sound_settings` routes to the `audio` domain.
 */
export const REALTIME_TABLES = [
  "items_meta",
  "tasks_payload",
  "events_payload",
  "routines_payload",
  "notes_payload",
  "dailies_payload",
  // (#352 removed the RoutineGroup code but not the tables, which are still
  // published. Nothing reads or writes them, so #2757 stopped subscribing;
  // syncRealtimeTables.test.ts lists them as published but unsubscribed.)
  "wiki_tags",
  "wiki_tag_groups",
  "wiki_tag_group_assignments",
  "wiki_tag_assignments",
  "wiki_tag_connections",
  // (#1173 retired the `calendars` CODE and #1277 dropped the table itself,
  // so its subscription is gone from here.)
  // W3 timer/audio (0018)
  "timer_settings",
  "pomodoro_presets",
  "timer_sessions",
  "sound_settings",
  // (0018's two sound-queue tables are published too, but no screen ever
  // used them; #2757 removed their code and stopped subscribing.)
  // Goals (0034 / #2101)
  "goals_payload",
  "goal_todo_links",
  // Claude customization (0037 / #2118)
  "ai_rules",
  "ai_memories",
  "ai_skills",
  // (#2720 removed the extension-app screens, so `app_records`,
  // `extension_apps` and `record_views` are no longer subscribed, and #2761
  // did the same for the payload table of 0040 when it removed tagging a
  // table in a note. The tables stay in the DB and in the publication — no
  // DDL — and syncRealtimeTables.test.ts lists them as published but
  // deliberately unsubscribed.)
] as const;

const DEBOUNCE_MS = 300;

/** Hands each SyncProvider mount its own epoch (#2328). */
let lastEpoch = 0;

const ZERO_DOMAIN_VERSIONS: Readonly<Record<SyncDomain, number>> =
  Object.freeze(uniformDomainVersions(0));

export function SyncProvider({ children }: { children: ReactNode }) {
  /*
   * The counters are an EXTERNAL STORE, not Provider state (#676 (d)).
   *
   * As Provider state they made the context value a fresh object on every
   * bump, so every consumer re-rendered — including the ones whose own domain
   * had not moved. That is the very cost #499 set out to remove: a note edit
   * still woke TimerProvider, AudioProvider, CalendarProvider and each domain
   * hook, which then re-ran their memos to conclude nothing had changed.
   *
   * Now a bump mutates the ref and notifies listeners, and `useSyncDomains`
   * reads it through useSyncExternalStore with a NUMERIC snapshot (the sum of
   * the domains it asked for). React compares that number and bails out when
   * it has not moved, so an unrelated domain's change costs the consumer
   * nothing at all.
   */
  const storeRef = useRef<{
    syncVersion: number;
    domainVersions: Readonly<Record<SyncDomain, number>>;
  }>({ syncVersion: 0, domainVersions: ZERO_DOMAIN_VERSIONS });
  const listenersRef = useRef(new Set<() => void>());
  const [epoch] = useState(() => ++lastEpoch);
  /*
   * Own-write echoes that were dropped (#2290) per domain. They must not
   * refetch, so they are NOT in the store above and notify nobody — but the
   * list a section last read no longer matches what this tab wrote, so
   * `getRevision` counts them. A plain ref: nothing renders from it.
   */
  const ownWritesRef = useRef<Record<SyncDomain, number>>({
    ...ZERO_DOMAIN_VERSIONS,
  });

  const subscribe = useCallback((onStoreChange: () => void) => {
    const listeners = listenersRef.current;
    listeners.add(onStoreChange);
    return () => {
      listeners.delete(onStoreChange);
    };
  }, []);

  // Reached through a ref so the mount effect can stay deps-free (the channel
  // must be built exactly once per mount; a changing dep would reconnect on
  // every bump).
  const bumpRef = useRef((domains: readonly SyncDomain[]) => {
    const prev = storeRef.current;
    let next = prev.domainVersions;
    if (domains.length > 0) {
      const moved = { ...prev.domainVersions };
      for (const d of domains) moved[d] = moved[d] + 1;
      next = moved;
    }
    storeRef.current = {
      syncVersion: prev.syncVersion + 1,
      domainVersions: next,
    };
    // A plain notify loop: React batches whatever re-renders these schedule.
    for (const listener of listenersRef.current) listener();
  });

  useEffect(() => {
    const supabase = getSupabaseClient();
    let channel: RealtimeChannel | null = null;
    let cancelled = false;
    // Debounced accumulator (syncBumpQueue.ts — extracted so it is testable
    // without a live Realtime channel).
    const queue = createSyncBumpQueue(
      (domains) => bumpRef.current(domains),
      DEBOUNCE_MS,
    );
    const scheduleBump = (domains: readonly SyncDomain[]) =>
      queue.push(domains);

    // #2329: a resume goes through the same queue, so a re-join, `online`
    // and a return to the page arriving together become one re-read.
    // The guard covers the CLOSED that removeChannel reports after cleanup.
    // #2335: the same moments, plus every return to the page and the mount
    // itself, send what the outbox holds. No threshold on the return: an empty
    // box costs one IndexedDB read.
    const flushOutbox = () => {
      void sendOutbox((domains) => {
        if (!cancelled) scheduleBump(domains);
      }).catch((e: unknown) => console.warn("[sync] outbox", e));
    };
    const resume = createSyncResume(() => {
      if (cancelled) return;
      scheduleBump(SYNC_DOMAINS);
      flushOutbox();
    });
    const onOnline = () => resume.online();
    const onVisibility = () => {
      resume.visibilityChange(document.hidden);
      if (!document.hidden) flushOutbox();
    };
    flushOutbox();
    // #2337: a later save held while online. One send per delay, not one per
    // save, and never pushed back by the next save, so typing cannot starve it.
    let sendRequest: ReturnType<typeof setTimeout> | null = null;
    const stopSendRequests = subscribeOutboxSendRequests(() => {
      sendRequest ??= setTimeout(() => {
        sendRequest = null;
        flushOutbox();
      }, OUTBOX_SEND_REQUEST_DELAY_MS);
    });
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibility);

    const start = async () => {
      // Attach the current access token so the Realtime socket authorises
      // against owner-only RLS even right after a session restore.
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.access_token) {
          supabase.realtime.setAuth(session.access_token);
        }
      } catch {
        // No session yet → subscribe anyway; supabase-js attaches the
        // token automatically once auth resolves. setAuth is a best-effort
        // fast-path, not a correctness requirement.
      }
      // StrictMode double-invoke: the first effect run may have been torn
      // down (cancelled) before getSession resolved — bail before building
      // a channel that the cleanup would never see.
      if (cancelled) return;

      // postgres_changes echoes this tab's OWN writes too, not just other
      // tabs'. The save paths that record their rows in the own-write ledger
      // (#2290) are dropped here: the local state already holds what they
      // wrote, and the refetch only re-downloaded the list it had just
      // changed. Any other echo still refetches, collapsed by the debounce.
      const ch = supabase.channel("db-changes");
      for (const table of REALTIME_TABLES) {
        ch.on(
          "postgres_changes",
          { event: "*", schema: "public", table },
          (payload) => {
            if (isOwnEcho(table, payload.new)) {
              const own = ownWritesRef.current;
              for (const d of domainsForChange(table, payload.new, payload.old))
                own[d] += 1;
              return;
            }
            scheduleBump(domainsForChange(table, payload.new, payload.old));
          },
        );
      }
      ch.subscribe((status) => {
        resume.channelStatus(status);
        // The CLOSED that removeChannel reports after cleanup is not trouble.
        if (!cancelled) reportChannelStatus(status);
      });
      channel = ch;
    };

    void start();

    return () => {
      cancelled = true;
      stopSendRequests();
      if (sendRequest !== null) clearTimeout(sendRequest);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibility);
      queue.cancel();
      // Signing out takes this Provider down: the box stays, its counts go.
      void refreshOutboxCounts(null);
      reportChannelStopped();
      if (channel) {
        void supabase.removeChannel(channel);
        channel = null;
      }
    };
  }, []);

  /*
   * ONE value object for the Provider's whole life. Nothing here re-renders on
   * a bump, so the identity never has to change — which is what stops
   * `useContext` from waking every consumer. `syncVersion` / `domainVersions`
   * stay on the interface (stub Providers in tests supply them as plain
   * fields) and read through live getters here, so a direct read is current
   * even though it does not subscribe.
   *
   * triggerSync is unused by Realtime (the subscription is passive) but kept
   * on the interface for compatibility; a manual sync has no changed table to
   * route on, so it moves every domain — the pre-#499 behaviour.
   */
  const value: WebSyncContextValue = useMemo(
    () => ({
      get syncVersion() {
        return storeRef.current.syncVersion;
      },
      get domainVersions() {
        return storeRef.current.domainVersions;
      },
      subscribe,
      getDomainVersions: () => storeRef.current.domainVersions,
      epoch,
      getRevision: (domains: readonly SyncDomain[]) => {
        const versions = storeRef.current.domainVersions;
        const own = ownWritesRef.current;
        let total = 0;
        for (const d of domains) total += versions[d] + own[d];
        return total;
      },
      triggerSync: async () => {
        bumpRef.current(SYNC_DOMAINS);
      },
    }),
    [subscribe, epoch],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}
