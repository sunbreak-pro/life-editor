import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { isMacDesktopShell } from "../utils/platform";
import { WIDE_QUERY } from "../constants/breakpoints";
import { useSoftKeyboard } from "../hooks/useSoftKeyboard";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useRightSidebarOptional } from "../hooks/useRightSidebarContext";
import { cn } from "./cn";
import {
  SidebarNav,
  SIDEBAR_NAV_WIDTH_REM,
  sidebarWidthLimits,
  type SidebarNavSection,
  type SidebarResize,
} from "./SidebarNav";
import { BottomTabBar } from "./BottomTabBar";
import { RightSidebar, rightSidebarWidthFor } from "./RightSidebar";
import { MobileDrawer } from "./MobileDrawer";

/** Already-translated copy for the target-IA detail panel (App Shell Turn 2). */
export interface DetailPanelLabels {
  /** Panel title ("詳細" / "Details"). */
  title: string;
  /**
   * aria-label for the close (X) button. NARROW LAYOUT ONLY since #1284 — the
   * wide branch's <RightSidebar> dropped its in-panel × (the header's own
   * <RightSidebarToggle> is the single close affordance there), so only
   * <MobileDrawer> still draws a button carrying this name.
   */
  close: string;
  /** Empty-state copy shown while nothing is registered. */
  empty: string;
  /** aria-label for the wide panel's resize handle. */
  resize: string;
}

/** The shell's section shape IS the nav's — aliased so callers can name it
 *  after the shell rather than reaching for the nav's type (#421: an empty
 *  extending interface is just its supertype). */
export type AppShellSection = SidebarNavSection;

export interface AppShellLabels {
  appName: string;
  collapse: string;
  expand: string;
  signOut: string;
  more: string;
  moreTitle: string;
  /** Name for the narrow "More" sheet's close button (#525). */
  moreClose: string;
  /**
   * "Launch Claude Code" sidebar footer row (#1211) — wide layout only, and
   * only on the desktop shell. There is no narrow counterpart on purpose: the
   * launcher starts a CLI on the machine, which the browser does not have.
   */
  launchClaude?: string;
  /**
   * "Edit profile" (#1624) — names the sidebar's account row once it opens
   * the profile. Wide layout only, like the rest of the sidebar footer.
   */
  profile?: string;
  /**
   * Sign-out confirm panel (#2278) — the question and its back-out button.
   * Wide layout only; see SidebarNavLabels for the two-halves contract.
   */
  signOutPrompt?: string;
  cancel?: string;
  /**
   * Name of the sidebar's width handle (#2987). Wide layout only; without it
   * the sidebar keeps its fixed width.
   */
  resize?: string;
  /**
   * Accessible label for the action group in the narrow "More" sheet (#472) —
   * narrow layout only.
   */
  bottomBarActionsTitle?: string;
}

export interface AppShellProps {
  sections: AppShellSection[];
  /**
   * Utility group (Settings / Trash). Forwarded to the wide sidebar as its
   * bottom-pinned muted group. On the narrow layout these fold into the
   * bottom bar's "More" overflow via `mobileSections` (default appends them
   * after the mainline sections).
   */
  utilitySections?: AppShellSection[];
  /**
   * Explicit ordering for the narrow bottom bar (fixed tabs first, the rest
   * overflow into "More"). Defaults to `[...sections, ...utilitySections]`
   * so hosts that don't care get the natural order; hosts that want a
   * different Mobile priority (e.g. surface Work before Connect) pass it.
   */
  mobileSections?: AppShellSection[];
  activeSection: string;
  onNavigate: (id: string) => void;
  /**
   * Launches Claude Code (#1211). Forwarded to the wide sidebar's footer. The
   * narrow branch ignores it — see `labels.launchClaude` for why it has no
   * mobile entry.
   */
  onLaunchClaude?: () => void;
  userEmail: string;
  /**
   * What the sidebar's account row shows (#1624): the display name, or the
   * address when none is set. Omit to show `userEmail`.
   */
  userName?: string;
  /** Opens the profile editor from the account row (#1624). Wide only. */
  onOpenProfile?: () => void;
  /**
   * Lights the account button (#2278) while the screen it opens (Settings)
   * is showing. Wide only.
   */
  accountActive?: boolean;
  onSignOut: () => void;
  labels: AppShellLabels;
  /** Section body, rendered into the main content area. */
  children: ReactNode;
  /** min-width for the wide (sidebar) layout. Default Tailwind `md`. */
  wideQuery?: string;
  /** How many sections show as fixed tabs on the narrow bottom bar. */
  maxBottomTabs?: number;
  /**
   * When set, the target-IA detail panel is mounted (App Shell Turn 2): a
   * push-in <RightSidebar> as a flex sibling of <main> on the wide layout, and
   * a left <MobileDrawer> on the narrow layout. Both read open/width/portal
   * state from a RightSidebarContext, so the HOST MUST wrap this AppShell in a
   * <RightSidebarProvider> when passing these labels. Omit for the legacy
   * (no-panel) shell — the panel is then simply not mounted.
   */
  detailPanelLabels?: DetailPanelLabels;
  /**
   * Standard section header row (Layout Standard v2 §1/§4 — a
   * <SectionHeader>). Rendered ABOVE the main + detail-panel flex row, so
   * its full-width divider spans main AND panel, the panel opens BELOW the
   * line, and the header's right-end controls never move when the panel
   * opens/closes. WIDE LAYOUT ONLY — the narrow layout keeps its in-body
   * rows untouched (v2 non-goal: mobile layout unchanged).
   */
  header?: ReactNode;
  /**
   * NARROW LAYOUT ONLY — app-global actions listed at the top of the bottom
   * bar's "More" sheet (#472). Because `header` is wide-only, controls that
   * act on the current screen no matter which section is open (undo/redo, the
   * command palette) have no other slot that every narrow section shares. The
   * wide branch ignores this prop, which is what keeps Desktop unchanged.
   *
   * Built from <BottomTabActionRow>; see that prop's contract on BottomTabBar
   * (return a component, not inline hook calls).
   */
  bottomBarActions?: (closeSheet: () => void) => ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = "life-editor.shell.sidebar-collapsed";
/** The sidebar's dragged width in px; null is the default, widest one (#2987). */
const SIDEBAR_WIDTH_KEY = "life-editor.shell.sidebar-width";

/** The narrowest <main> the open right sidebar may leave (#2544). */
export const MAIN_MIN_WIDTH_PX = 320;

/** What the browser falls back to when nothing sets the root font size. */
const FALLBACK_ROOT_FONT_PX = 16;

export interface ShellWidths {
  /** Window width in px. */
  windowWidth: number;
  /** Root font size in px — what one rem of the nav's width is. */
  rootFontPx: number;
  /** The right sidebar's stored width (clamped here, as the panel does). */
  rightSidebarWidth: number;
}

/**
 * #2544 — whether the nav has to fold to its rail so that the open right
 * sidebar leaves <main> at least MAIN_MIN_WIDTH_PX.
 *
 * Asked with the nav EXPANDED, whatever it shows now: folding it widens the
 * row, so asking with the rail would flip the answer back and the nav would
 * flicker. On a 768px window at the default 18px root, the expanded nav
 * (270px) and the panel's floor (240px) leave <main> 258px, so it folds; at
 * 1280px <main> keeps 520px and nothing changes.
 */
export function shouldAutoCollapseNav({
  windowWidth,
  rootFontPx,
  rightSidebarWidth,
}: ShellWidths): boolean {
  const row = windowWidth - SIDEBAR_NAV_WIDTH_REM.expanded * rootFontPx;
  return row - rightSidebarWidthFor(rightSidebarWidth, row) < MAIN_MIN_WIDTH_PX;
}

function readRootFontPx(): number {
  const px = parseFloat(
    window.getComputedStyle(document.documentElement).fontSize,
  );
  return Number.isFinite(px) && px > 0 ? px : FALLBACK_ROOT_FONT_PX;
}

// One string so useSyncExternalStore compares a primitive: a fresh object per
// read would count as a change on every render.
function readViewportSnapshot(): string {
  return `${window.innerWidth}|${readRootFontPx()}`;
}

function subscribeViewport(onChange: () => void): () => void {
  window.addEventListener("resize", onChange);
  // The Settings font-size step writes the root font size inline
  // (ThemeContext), which fires no resize, so watch the attribute instead.
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["style"],
  });
  return () => {
    window.removeEventListener("resize", onChange);
    observer.disconnect();
  };
}

function useViewportWidths(): { windowWidth: number; rootFontPx: number } {
  const snapshot = useSyncExternalStore(
    subscribeViewport,
    readViewportSnapshot,
  );
  const [windowWidth, rootFontPx] = snapshot.split("|").map(Number);
  return { windowWidth, rootFontPx };
}

/*
 * Responsive single app shell (W5). One component switches between the
 * wide sidebar layout (≥ md) and the narrow bottom-tab layout (< md) via
 * useMediaQuery (which falls back to wide under jsdom). Pure presentation:
 * DataService-free (§3.1), section routing stays a useState switch owned
 * by the host (§3.2 — no React Router), all labels/state injected as props
 * (§6.4). The host slots the active section body into `children`.
 *
 * Scope (Layout Standard v1 #180 / v2): the shell only owns the STRUCTURE
 * — the wide↔narrow switch, the nav chrome, the v2 `header` slot, and the
 * detail-panel siblings. Content width, page gutter, and body scrolling are
 * NOT the shell's job: <main> is a bare overflow-hidden flex child, and the
 * host wraps `children` in a <PageContainer> that owns max-w / gutter /
 * self-scroll. That keeps canvas-style sections full-bleed and document
 * sections centered without the shell branching on content shape.
 *
 * Sidebar-collapsed is a shell-display concern (not section state), so the
 * shell persists it locally via useLocalStorage rather than lifting it.
 */
export function AppShell({
  sections,
  utilitySections,
  mobileSections,
  activeSection,
  onNavigate,
  onLaunchClaude,
  userEmail,
  userName,
  onOpenProfile,
  accountActive,
  onSignOut,
  labels,
  children,
  wideQuery = WIDE_QUERY,
  maxBottomTabs = 4,
  detailPanelLabels,
  header,
  bottomBarActions,
}: AppShellProps) {
  const isWide = useMediaQuery(wideQuery, true);
  // #608: on a phone the bottom bar is the first thing the soft keyboard
  // fights with — it either rides up on top of the keyboard or sits behind it,
  // depending on what the UA does to the viewport. Neither is usable, and the
  // bar is navigation the user is not reaching for mid-sentence anyway, so it
  // stands down while typing. Only measured on the narrow layout (the wide one
  // has no bottom bar and Desktop has no soft keyboard to watch).
  const keyboardOpen = useSoftKeyboard(!isWide);
  const [collapsed, setCollapsed] = useLocalStorage<boolean>(
    SIDEBAR_COLLAPSED_KEY,
    false,
  );
  // Null without a RightSidebarProvider, which only a host that passes
  // `detailPanelLabels` has to mount.
  const rightSidebar = useRightSidebarOptional();
  const [navWidth, setNavWidth] = useLocalStorage<number | null>(
    SIDEBAR_WIDTH_KEY,
    null,
  );
  const viewport = useViewportWidths();
  const panelOpen = detailPanelLabels != null && rightSidebar?.isOpen === true;
  /*
   * #2544 — the auto fold is display state only. `collapsed` stays what the
   * user chose and SIDEBAR_COLLAPSED_KEY is written only by the toggle and
   * the width handle, so closing the panel or widening the window brings the
   * user's nav back.
   */
  const navSqueezed =
    isWide &&
    panelOpen &&
    shouldAutoCollapseNav({
      ...viewport,
      rightSidebarWidth: rightSidebar.width,
    });
  const autoCollapsed = navSqueezed && !collapsed;
  /*
   * #2987 — the handle writes the same collapsed key as the toggle, and keeps
   * the stored width when it closes the nav, so the nav reopens at it. The
   * widest width is stored as null: the nav then keeps its `w-60` class and
   * follows the font-size setting instead of pinning that px value.
   */
  const resizeNav = (change: SidebarResize): void => {
    if (change.collapsed) {
      setCollapsed(true);
      return;
    }
    setCollapsed(false);
    const { max } = sidebarWidthLimits(viewport.rootFontPx);
    setNavWidth(change.width >= max ? null : change.width);
  };
  /*
   * Expanding the nav while it is folded for the panel closes the panel
   * instead: an expanded nav next to the open panel is the squeeze this fold
   * exists to prevent. Writing `!collapsed` here would store "collapsed" for a
   * user who never chose it. The close is the guarded one (#753), so a draft
   * in the panel still asks first, and the nav stays folded if the user keeps
   * it.
   */
  const toggleNav = (): void => {
    if (autoCollapsed) {
      rightSidebar.requestClose();
      return;
    }
    setCollapsed((v) => !v);
  };

  // Narrow bottom bar list: explicit `mobileSections` wins; otherwise the
  // mainline sections followed by the utility group (Settings / Trash).
  const bottomSections = mobileSections ?? [
    ...sections,
    ...(utilitySections ?? []),
  ];

  if (isWide) {
    // v2 §4 structure: the section header row sits in the content COLUMN,
    // above the main + detail-panel flex ROW — the header's divider spans
    // both, and the panel pushes only the area below the line.
    const body = (
      <>
        <SidebarNav
          sections={sections}
          utilitySections={utilitySections}
          activeSection={activeSection}
          onNavigate={onNavigate}
          collapsed={collapsed || autoCollapsed}
          onToggleCollapsed={toggleNav}
          onLaunchClaude={onLaunchClaude}
          userEmail={userEmail}
          userName={userName}
          onOpenProfile={onOpenProfile}
          accountActive={accountActive}
          onSignOut={onSignOut}
          labels={labels}
          /*
           * No handle while the open panel holds the nav to its rail: opening
           * it there would put the nav straight back into the squeeze the
           * fold prevents, and the handle would vanish under the pointer.
           */
          resize={
            navSqueezed
              ? undefined
              : {
                  width: navWidth,
                  rootFontPx: viewport.rootFontPx,
                  onResize: resizeNav,
                }
          }
        />
        <div className="flex min-w-0 flex-1 flex-col">
          {header}
          <div className="flex min-h-0 flex-1 overflow-hidden">
            <main className="min-w-0 flex-1 overflow-hidden">{children}</main>
            {detailPanelLabels && (
              <RightSidebar
                title={detailPanelLabels.title}
                emptyLabel={detailPanelLabels.empty}
                resizeLabel={detailPanelLabels.resize}
              />
            )}
          </div>
        </div>
      </>
    );

    /*
     * macOS shell only (#1590): a drag band across the top of the window.
     *
     * The shell hides the title bar (`titleBarStyle: "hiddenInset"`) but macOS
     * keeps drawing the traffic lights, so without this they land on top of the
     * sidebar's brand header — and since a frameless window has no chrome left
     * to grab, there is nowhere to drag the window by either. One empty strip
     * answers both: the buttons get their own 28px of room above the two header
     * rows, and the strip is the drag handle.
     *
     * Empty on purpose. `-webkit-app-region: drag` swallows clicks on
     * everything inside it — every button in there would need `no-drag` back,
     * and one that was missed reads as a dead control — so the band holds no
     * children and the existing header rows keep every click they had. The
     * shell's own y offset centers the buttons in it (see main/index.ts).
     *
     * Non-mac hosts (browser, Windows / Linux shells) render the
     * same tree as before: `body` is a fragment, so the wrapper below is the
     * only difference and it does not exist for them.
     *
     * Both roots are `h-full`, not `h-screen` (#2622): the host stacks the
     * offline / new-version banners above the shell inside a frame of the
     * screen's height (web/src/App.tsx), so the shell takes what is left. A
     * 100vh shell under a banner pushed the page a banner's height past the
     * bottom of the screen.
     */
    if (!isMacDesktopShell()) {
      return (
        <div className="flex h-full overflow-hidden bg-lumen-bg text-lumen-text">
          {body}
        </div>
      );
    }

    return (
      <div className="flex h-full flex-col overflow-hidden bg-lumen-bg text-lumen-text">
        <div
          data-mac-titlebar="drag"
          aria-hidden="true"
          className="h-lumen-titlebar-mac shrink-0 bg-lumen-bg-subsidebar [-webkit-app-region:drag]"
        />
        <div className="flex min-h-0 flex-1 overflow-hidden">{body}</div>
      </div>
    );
  }

  // Pull-to-refresh suppression lives on html/body (web/src/index.css, #631)
  // — overscroll-behavior on this non-scrolling div never fired.
  //
  // Safe areas (#791). `viewport-fit=cover` (web/index.html) plus the PWA's
  // `black-translucent` status-bar style means the web view spans the WHOLE
  // screen — on an iPhone the top of this div is under the clock, not under
  // the notch. Whatever renders first therefore has to clear the status bar
  // itself, and only the left/right insets were here: the narrow header row
  // was painting straight into the status bar (reported from the home-screen
  // PWA). `pt-` closes that, matching MobileDrawer / AuthScreen.
  //
  // The `pt-` reads --app-top-inset (shared/src/styles/tokens.css), not the
  // bare inset: in the upright iOS home-screen app it adds a strip that keeps
  // the header row out of the frosted fade iOS 26.1+ draws below the status
  // bar, which the inset itself reports as 0.
  //
  // The BOTTOM inset is deliberately NOT here — <BottomTabBar> owns the
  // home-indicator strip (its own `pb-`), so the strip is reserved exactly
  // once. Reserving it on both would stack two paddings for one strip.
  //
  // box-sizing is border-box (Tailwind preflight), so these paddings come out
  // of the shell's box rather than adding to it: <main> shrinks, the shell
  // still ends exactly at the bottom of the screen.
  //
  // The screen's height is --app-shell-height (shared/src/styles/tokens.css),
  // not a literal `100svh`: in the iOS home-screen app the small viewport
  // comes out one status bar short of the screen, and the token adds that
  // strip back (#1037). The host's `body { min-height }` reads the same
  // token, the pairing #631 relies on (pinned by
  // web/tests/shellHeightLockstep.test.ts).
  //
  // `max-h-full` (#2622): the host's frame (web/src/App.tsx) is the same
  // token tall and stacks the offline / new-version banners above this
  // shell, so the cap makes the shell take only what the banners leave and
  // the bottom tab bar stays on screen while one is showing. With no banner
  // the cap equals the token and nothing moves.
  return (
    <div className="flex h-[var(--app-shell-height)] max-h-full flex-col bg-lumen-bg text-lumen-text pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[var(--app-top-inset)]">
      <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
      {/*
       * The bar stands down while typing (#608) by going INVISIBLE, not by
       * unmounting (#874). Unmounting gave its height back to <main>, so every
       * soft keyboard re-flowed the whole screen upward — and with a sheet open
       * over it, the user watched the page heave behind the panel they were
       * typing into. `invisible` is visibility:hidden, which keeps the box in
       * the layout while taking the bar out of the tab order and the
       * accessibility tree, so the stand-down still holds and nothing moves.
       *
       * This costs nothing in room: `interactive-widget` is left at its default
       * (web/index.html), so the layout viewport does not shrink for the
       * keyboard — the reserved strip is under it either way.
       */}
      <div className={cn("shrink-0", keyboardOpen && "invisible")}>
        <BottomTabBar
          sections={bottomSections}
          activeSection={activeSection}
          onNavigate={onNavigate}
          maxVisible={maxBottomTabs}
          labels={{
            more: labels.more,
            moreTitle: labels.moreTitle,
            moreClose: labels.moreClose,
            actionsTitle: labels.bottomBarActionsTitle,
          }}
          actions={bottomBarActions}
        />
      </div>
      {detailPanelLabels && (
        <MobileDrawer
          title={detailPanelLabels.title}
          closeLabel={detailPanelLabels.close}
          emptyLabel={detailPanelLabels.empty}
        />
      )}
    </div>
  );
}
