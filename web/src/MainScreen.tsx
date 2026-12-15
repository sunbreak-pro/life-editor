import { useEffect, useMemo, type ReactNode } from "react";
import {
  getDataService,
  accountDisplayLabel,
  AppShell,
  PageContainer,
  HeaderTabs,
  type HeaderTab,
  SegmentedControl,
  SectionHeader,
  RightSidebarToggle,
  useMediaQuery,
  useFirstAppearance,
  useTranslation,
  useUnsavedGuardOptional,
  PinnedNotesReadAhead,
  SECTION_ICONS,
  type SectionId,
  type Session,
  WIDE_QUERY,
} from "@life-editor/shared";
import { AppProviders } from "./AppProviders";
import { connectTabBand } from "./connect/connectTabBand";
import { HeaderBackButton } from "./HeaderBackButton";
import { HeaderUndoRedo } from "./HeaderUndoRedo";
import { MobileShellActions } from "./MobileShellActions";
import { NarrowHeaderRow } from "./NarrowHeaderRow";
import { SECTION_DESCRIPTORS, type TabBandId } from "./sectionDescriptors";
import { useClaudeLauncher } from "./hooks/useClaudeLauncher";
import { prefetchLazySections } from "./lazySections";
import { useShellNavigation } from "./hooks/useShellNavigation";
import { useShellChrome } from "./hooks/useShellChrome";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { SignOutFailureNotice } from "./components/SignOutFailureNotice";
import { signOutWithNotice } from "./hooks/signOutWithNotice";

/*
 * Phase 2 S1+S2 host shell — target-IA wiring (App Shell).
 *
 * One DataService is created once and handed to <AppProviders>, which injects
 * it into every global Provider (the shared hooks never reach a module
 * singleton — CLAUDE.md §6.4). The global chain itself — its order, the two
 * headless bridges inside it — moved to
 * `AppProviders.tsx` in #676 (a); each section's own Provider nesting stays in
 * its descriptor row. Every domain reads `useSyncDomains` to know when the
 * data IT owns changed, so since #499 a note edit does not refetch the todo
 * tree or the tag graph.
 *
 * Section routing is a local `useState` switch (no React Router — the
 * Tauri app uses `App.tsx::activeSection`, CLAUDE.md §3.2). The target IA
 * (IA.md 2026-07-05) collapses the old flat sections into 5 mainline + 2
 * utility, with the document surfaces (Notes / Daily) folded under a single
 * "Materials" section addressed by an in-section tab (`materialsTab`). Todos
 * left that group in #411 for Schedule's second tab, and #1153 retired that
 * tab too: they live in the Schedule section's own rightSidebar now, which is
 * the section's state rather than the shell's. Schedule's band is back since
 * #3003, for the Calendar / Timechart pair.
 *
 * This host only wires the SHELL. Section identity/order/icons come from the
 * shared registry (SSOT — shared/src/sections.ts, derived inside
 * useShellChrome), and everything per-section the web host draws — width, tab
 * band, narrow row, body + its Provider nesting — comes from ONE row of
 * SECTION_DESCRIPTORS (#676 (b)). Adding a section is a registry edit plus a
 * descriptor row; nothing below switches on a section id.
 */

/**
 * One lifted in-section tab band, already translated (§6.4). The same object
 * feeds BOTH controls — the wide SectionHeader's HeaderTabs and the narrow
 * SegmentedControl — so the two can never drift apart.
 */
export interface TabBand {
  readonly defs: HeaderTab[];
  readonly active: string;
  readonly onSelect: (id: string) => void;
  readonly label: string;
  /**
   * Wide only: beside the tabs (HeaderTabs `trailing`). Connect's totals rode
   * here until #2224 took them off; no band uses it now.
   */
  readonly trailing?: ReactNode;
  /**
   * `false` drops the tab glyphs on the narrow row only. Schedule's pair
   * (カレンダー / タイムチャート) is 9px wider than the 234px track at 390px
   * with them, and the track then wraps into two rows (#3073).
   */
  readonly narrowIcons?: boolean;
}

/**
 * The wide header of a section with a tab band: the band stands in for the
 * title (divider={false}: the SectionHeader owns the line). Exported so
 * web/tests/connectTabs.test.tsx can render the band the shell draws.
 */
export function TabBandHeader({
  band,
  controls,
}: {
  band: TabBand;
  controls: ReactNode;
}): React.JSX.Element {
  return (
    <SectionHeader
      tabs={
        <HeaderTabs
          divider={false}
          tabs={band.defs}
          activeTab={band.active}
          onSelect={band.onSelect}
          label={band.label}
          trailing={band.trailing}
        />
      }
      controls={controls}
    />
  );
}

/**
 * The narrow (Mobile) twin of TabBandHeader: the same band drawn as the
 * segmented control in the narrow header row. Exported for the same reason —
 * web/tests/connectTabs.test.tsx renders the band the shell draws.
 *
 * `singleLineLabels` (#2489): at 390px Connect's 目標と Todo broke into
 * 「目標と」+「Todo」 beside a one-line タグ, so the two tabs stopped sharing a
 * baseline and the band grew to 53px. Every narrow band holds two short tabs
 * (Briefing / Materials / Connect), so the labels' min-content fits the track
 * with room to spare: flex-1 segments keep an equal share until a label needs
 * more, and only then does the longer one take it — the track's flex-wrap
 * never comes into play. Schedule's longer pair fits only without its glyphs,
 * so that band turns them off here (`narrowIcons`, #3073). The type and the 44px TAP_TARGET_TALL hit area are
 * the "sm" row's as before.
 */
export function NarrowTabBand({
  band,
}: {
  band: TabBand;
}): React.JSX.Element {
  return (
    <SegmentedControl
      // The section tab band is the one segmented control whose height every
      // narrow screen pays for, so it runs a step tighter than the in-panel
      // ones (#1039). The 44px touch target rides along inside "sm".
      size="sm"
      singleLineLabels
      className="flex-1"
      options={
        band.narrowIcons === false
          ? band.defs.map((def) => ({ ...def, icon: undefined }))
          : band.defs
      }
      value={band.active}
      onChange={band.onSelect}
      label={band.label}
    />
  );
}

export function MainScreen({ session }: { session: Session }) {
  const { t } = useTranslation();
  const ds = useMemo(() => getDataService(), []);
  // Navigation half (hooks split — useShellNavigation): the section switch
  // (§3.2), the lifted in-section tab states, and the pending-intent stashes
  // (new-todo flag / "[[" item-nav) the destination views consume on mount.
  /*
   * #753: a section change unmounts the whole body, so a draft inside it is
   * discarded by an act the panel never sees. Every navigation runs past the
   * shell-level guard first (App.tsx mounts the Provider ABOVE MainScreen —
   * this body sits outside every Provider MainScreen itself renders).
   */
  const unsavedGuard = useUnsavedGuardOptional();
  const nav = useShellNavigation({
    confirmLeave: unsavedGuard?.confirmDiscard,
  });
  const { section, setSection } = nav;
  // Chrome half (hooks split — useShellChrome): the registry-derived nav
  // section lists, the per-section tab-band defs, the translated shell labels,
  // and the Materials count badges the headless MaterialsCountsBridge feeds via
  // setMaterialsCounts.
  const {
    setMaterialsCounts,
    navSections,
    mobileSections,
    materialsTabDefs,
    briefingTabDefs,
    connectTabDefs,
    scheduleTabDefs,
    shellLabels,
  } = useShellChrome();
  // Claude Code launcher (#1211) — `available` is false off the desktop shell.
  const claudeLauncher = useClaudeLauncher();
  // Narrow-width switch for the in-section tab controls (HeaderTabs ↔
  // Segmented). Independent of AppShell's own wide/narrow switch (same query,
  // own read).
  const isWide = useMediaQuery(WIDE_QUERY, true);

  // The active section's descriptor — the one place per-section layout is
  // decided (#676 (b)). Width, tab band, narrow row and body all read off it.
  const descriptor = SECTION_DESCRIPTORS[section];

  /*
   * Entrance animation for a section arriving for the FIRST time (#1049).
   *
   * Per section, not per switch: the second visit to a section is a return to
   * something you have already seen, and re-playing the rise there is the
   * "切替ごとに再生されて煩わしい" the Issue rules out. So briefing → schedule
   * → briefing animates schedule alone.
   *
   * The code-split body (Notes) carries a caveat:
   * its Suspense boundary lives INSIDE the descriptor body, so on a cold
   * chunk this animates the box while the fallback is still in it. Since #1158
   * the warm-up below normally settles that chunk before the first switch,
   * so the content is what rises; the caveat still stands for a switch made
   * inside the first couple of seconds, and on a Save-Data connection where
   * the warm-up is skipped. Moving the animation past the boundary would mean
   * pushing it into every descriptor row for the one that needs it.
   */
  const sectionEntering = useFirstAppearance(section);

  /*
   * Fetch the code-split section bodies in the background (#1158). Runs after
   * the load event and then at idle, so it cannot compete with first paint.
   *
   * NO CLEANUP, on purpose. The callback touches no state and no DOM — it
   * populates the module registry, which stays useful whether or not this
   * component is still mounted — and a cleanup that cancelled it would be run
   * by StrictMode's throwaway first mount, leaving the warm-up permanently
   * unscheduled in dev. The idempotence guard lives in lazySections.ts.
   */
  useEffect(() => {
    void prefetchLazySections();
  }, []);

  // Detail-panel (rightSidebar) toggle, injected already-translated (§6.4).
  // Desktop = PanelRight at the header-tab row's right end; Mobile = a bordered
  // hamburger at the left of the segment row that opens the left drawer. The
  // toggle flips its own aria-label between the two (open ↔ close action). A
  // section can rename the pair for what its panel holds (#2390), both widths.
  const toggleKeys = descriptor.panelToggleLabelKeys?.(nav);
  const detailOpenLabel = t(toggleKeys?.open ?? "detailPanel.open");
  const detailCloseLabel = t(toggleKeys?.close ?? "detailPanel.close");

  // Standard header controls (v2 §1). Left→right: the back button (#3001),
  // app-level Undo/Redo (#304), then the rightSidebar toggle:
  // [← back][Undo][Redo][rightSidebar]. The rightSidebar
  // toggle is UNCONDITIONAL for all sections (v2 §3); the v2 §5 width tab was
  // retired 2026-07-11 (all sections wide). The header search field went with
  // the command palette (#2719) and nothing took its place. The back button is
  // wide-only: the narrow row below does not get it (#3001).
  const headerControls = (
    <>
      <HeaderBackButton canGoBack={nav.canGoBack} onBack={nav.goBack} />
      <HeaderUndoRedo />
      <RightSidebarToggle
        variant="panel"
        openLabel={detailOpenLabel}
        closeLabel={detailCloseLabel}
      />
    </>
  );

  // The four lifted tab bands, keyed by the id a descriptor names. Building
  // them all is free (they are plain objects over already-memoised defs) and
  // keeps the lookup total — a descriptor can never name a band that has no
  // state behind it.
  const tabBands: Record<TabBandId, TabBand> = {
    materials: {
      defs: materialsTabDefs,
      active: nav.materialsTab,
      onSelect: (id) => nav.setMaterialsTab(id as typeof nav.materialsTab),
      label: t("section.materials"),
    },
    briefing: {
      defs: briefingTabDefs,
      active: nav.briefingTab,
      onSelect: (id) => nav.setBriefingTab(id as typeof nav.briefingTab),
      label: t("briefing.tabsLabel"),
    },
    connect: connectTabBand({
      defs: connectTabDefs,
      active: nav.connectTab,
      onSelect: nav.setConnectTab,
      label: t("connect.tabsLabel"),
    }),
    schedule: {
      defs: scheduleTabDefs,
      active: nav.scheduleTab,
      onSelect: (id) => nav.setScheduleTab(id as typeof nav.scheduleTab),
      label: t("scheduleScreen.tabsLabel"),
      narrowIcons: false,
    },
  };
  const band = descriptor.tabBand ? tabBands[descriptor.tabBand] : undefined;

  // Standard section header row (v2 §1), mounted in AppShell's header slot —
  // ABOVE the main + detail-panel flex row (§4), so the divider spans both
  // and the controls never move when the panel opens. A section with a tab
  // band shows it as its title (divider={false}: the SectionHeader owns the
  // line); every other section shows its translated title.
  const sectionHeader = band ? (
    <TabBandHeader band={band} controls={headerControls} />
  ) : (
    <SectionHeader
      title={t(`section.${section}`, { defaultValue: section })}
      icon={SECTION_ICONS[section]}
      controls={headerControls}
    />
  );

  // NARROW layout row. The per-section chrome comes from the descriptor
  // (`narrowHeader`), so the old MOBILE_HAMBURGER_SECTIONS set and the
  // per-section switcher constants are gone: Materials/Briefing/Schedule get
  // hamburger + segmented, Settings the hamburger alone,
  // Trash neither. Schedule joined the first group in #1033 — its
  // Calendar body used to draw a SECOND hamburger inside the month heading
  // row, so the same control sat in two different places depending on which
  // section you were looking at.
  //
  // What is NOT per-section is the right end (#1035): the Undo/Redo slot rides
  // on every narrow section, Trash included, which is why the row itself
  // is now unconditional even for the sections whose own chrome is empty.
  // The pair shows only while either direction has something to run (#3093).
  const detailHamburger = (
    <RightSidebarToggle
      variant="hamburger"
      openLabel={detailOpenLabel}
      closeLabel={detailCloseLabel}
    />
  );
  // `flex-1` on every shape now, not just tabs+hamburger: the band shares the
  // row with the actions at the right end, so it has to claim the space
  // between them or they drift together.
  const narrowTabs = band ? <NarrowTabBand band={band} /> : undefined;
  const narrowRow = isWide ? undefined : (
    <NarrowHeaderRow
      shape={descriptor.narrowHeader}
      tabs={narrowTabs}
      title={t(`section.${section}`, { defaultValue: section })}
      hamburger={detailHamburger}
      /*
       * The same <HeaderUndoRedo> the wide header uses, so both widths drive
       * the one global stack (#304). It is created here but RENDERED inside
       * AppShell — which is inside the UndoRedo Provider AppProviders mounts —
       * so the context resolves even though MainScreen's own body sits outside
       * it. Same trick as `headerControls` above.
       *
       * Only this width hides the pair while there is nothing to run (#3093): the
       * phone's band is short on room, the wide header is not.
       */
      actions={<HeaderUndoRedo hideWhenEmpty />}
    />
  );

  /*
   * Shared Suspense fallback for the code-split section bodies (#676 (a)).
   * Plain text on a `lumen-*` token — no spinner, because the chunk usually
   * lands within a frame or two on a warm cache and a flashing spinner reads
   * as a glitch. `role="status"` so a screen reader announces the wait.
   */
  const sectionLoadingFallback = (
    <p className="text-lumen-text-secondary" role="status">
      {t("common.loading")}
    </p>
  );

  const detailPanelLabels = {
    title: t("detailPanel.title"),
    close: t("detailPanel.close"),
    empty: t("detailPanel.empty"),
    resize: t("detailPanel.resize"),
  };

  const sectionBody = descriptor.body({
    ds,
    nav,
    // Briefing hosts its narrow band inside its own body (at the top of the
    // paper, above the masthead — #879); every other section puts it in the
    // PageContainer header below.
    narrowTabRow: descriptor.narrowHeaderInBody ? narrowRow : undefined,
    loadingFallback: sectionLoadingFallback,
  });

  return (
    /*
     * The global Provider chain — its order and the two headless bridges —
     * lives in AppProviders (#676 (a)). What stays here is
     * the part that changes per render: the chrome above and the three
     * shell-level children below.
     *
     * The shortcut handlers are handed over rather than wired here because the
     * executor has to sit inside the ShortcutConfig Provider, which is inside
     * the chain; nav:* + new-todo route through the target-IA mapping
     * (handleNavigate / handleNewTodo → Materials + tab + create dialog), and
     * undo / redo route through the ambient UndoRedo context inside
     * GlobalShortcuts itself (#304 / PR #316).
     */
    <AppProviders
      dataService={ds}
      onMaterialsCounts={setMaterialsCounts}
      // #1727: the Undo history belongs to this account, and is dropped when
      // it changes rather than when a section unmounts.
      userId={session.user.id}
      shortcuts={{
        onNavigate: nav.handleNavigate,
        onOpenSettings: () => setSection("settings"),
        onNewTodo: nav.handleNewTodo,
      }}
    >
      {/*
       * W5 app shell — responsive single shell (wide sidebar ↔ narrow bottom
       * tabs via useMediaQuery). Section state stays here (useState switch, no
       * React Router — §3.2); the shell is pure presentation (DataService-free,
       * §3.1) and receives section list / labels / callbacks as props (§6.4).
       * detailPanelLabels mounts the Turn 2 push-in panel (Desktop) / left
       * drawer (Mobile) — valid because AppProviders wraps us in a
       * RightSidebarProvider.
       */}
      <AppShell
        sections={navSections}
        mobileSections={mobileSections}
        activeSection={section}
        onNavigate={(id) => setSection(id as SectionId)}
        /*
         * Claude Code launcher (#1211). Passed only on the desktop shell —
         * SidebarNav renders the footer row on the handler, so withholding it
         * here is what keeps the browser from showing a button with no CLI
         * behind it.
         *
         * A failure sends the user to Settings rather than raising a toast:
         * this component sits ABOVE the ToastProvider AppProviders mounts (the
         * same reason `bottomBarActions` is a callback and not a node), and
         * the far more common failure is "no folder saved yet" — for which the
         * useful answer is the field that sets one, not a message about it.
         */
        onLaunchClaude={
          claudeLauncher.available
            ? () => {
                void claudeLauncher.launch().then((error) => {
                  if (error !== null) setSection("settings");
                });
              }
            : undefined
        }
        userEmail={session.user.email ?? ""}
        /*
         * #1624 — read off the session, not held in state here: saving the
         * name fires USER_UPDATED, App stores that session, and this re-renders
         * with the new metadata. One source, so the row cannot lag the save.
         */
        userName={accountDisplayLabel(session.user)}
        onOpenProfile={nav.openProfile}
        /*
         * #2278 — the Settings row left the sidebar (no utilitySections
         * above); the account button with its gear is the way in now, so it
         * lights while Settings is open. Mobile still reaches Settings from
         * the More sheet via mobileSections.
         */
        accountActive={section === "settings"}
        onSignOut={signOutWithNotice}
        labels={shellLabels}
        detailPanelLabels={detailPanelLabels}
        header={sectionHeader}
        /*
         * Narrow-only counterpart to `header` (#472). `header` is a wide-branch
         * slot, so undo/redo would otherwise be unreachable on mobile. AppShell
         * hands these to the bottom bar's "More" sheet. A callback (not a node)
         * because the rows read UndoRedoContext, and MainScreen's own body sits
         * OUTSIDE the UndoRedo Provider that AppProviders mounts.
         */
        bottomBarActions={() => <MobileShellActions />}
      >
        {/*
         * PageContainer (Layout Standard v1 #180 / v2) owns width + gutter +
         * scroll for every section. On the WIDE layout the section chrome lives
         * in AppShell's header slot (the standard SectionHeader above), so the
         * header slot here only carries the NARROW-layout row the descriptor
         * asked for.
         */}
        <PageContainer
          // The whole section box rises in, chrome included (#1049) — a tab
          // band holding still above moving content reads as two surfaces.
          className={sectionEntering ? "lumen-section-in" : undefined}
          width={
            !isWide && descriptor.narrowWidth
              ? descriptor.narrowWidth
              : descriptor.width
          }
          header={
            descriptor.narrowHeaderInBody ? undefined : (narrowRow ?? undefined)
          }
        >
          {/*
           * #1199: the section-level catch. It sits INSIDE the shell on
           * purpose — a screen that throws during render leaves the nav
           * and header alive, so the user can walk to another
           * section instead of meeting a blank page. `resetKey` is that
           * walk: a new section id clears the error without a reload.
           */}
          <AppErrorBoundary variant="section" resetKey={section}>
            {sectionBody}
          </AppErrorBoundary>
        </PageContainer>
      </AppShell>

      {/* This component sits above the ToastProvider, so its child shows the notice. */}
      <SignOutFailureNotice />
      {/* #2334: pinned notes open offline even if the Notes tab never opened here. */}
      <PinnedNotesReadAhead dataService={ds} />
    </AppProviders>
  );
}
