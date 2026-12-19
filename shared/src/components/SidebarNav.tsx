import { useCallback, useEffect, useId, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from "react";
import {
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Settings as SettingsIcon,
  Terminal as TerminalIcon,
} from "lucide-react";
import { cn } from "./cn";
import { NavItem } from "./NavItem";
import { IconButton } from "./IconButton";
import { Button } from "./Button";
import { isImeComposing } from "../utils/imeGuard";

export interface SidebarNavSection {
  id: string;
  /** Already-translated section label (§6.4). */
  label: string;
  /** Already-sized icon node. */
  icon: ReactNode;
  /**
   * Optional live status line under the label. Wide sidebar only; the narrow
   * BottomTabBar ignores it.
   */
  sublabel?: ReactNode;
  /**
   * Optional icon-corner mark for the surfaces with no room for `sublabel`:
   * the collapsed rail here and the narrow BottomTabBar. Hidden on the
   * expanded row.
   */
  badge?: ReactNode;
}

export interface SidebarNavLabels {
  /** Brand / app name shown in the header (untranslated brand by default). */
  appName: string;
  collapse: string;
  expand: string;
  signOut: string;
  /**
   * "Launch Claude Code" footer row (#1211). Two halves: the row needs this
   * AND `onLaunchClaude` to render.
   */
  launchClaude?: string;
  /**
   * "Edit profile" (#1624). Same two-halves contract: the account row becomes
   * a button only with this AND `onOpenProfile`.
   */
  profile?: string;
  /**
   * Sign-out confirmation (#2278): the question ("Sign out?") and the button
   * that backs out of it. With both, the sign-out control opens a small
   * confirm panel whose other button reuses `signOut`; without them it signs
   * out on the first press, as before.
   */
  signOutPrompt?: string;
  cancel?: string;
  /**
   * Name of the width handle on the right edge (#2987). Two halves: the
   * handle needs this AND the `resize` prop to render.
   */
  resize?: string;
}

/**
 * What one drag step or key press asks the host to store (#2987): either the
 * sidebar closes (its stored width is left alone, so it reopens at it), or it
 * stays open at `width` px.
 */
export type SidebarResize =
  { collapsed: true } | { collapsed: false; width: number };

/** The width handle's state, owned by the host (#2987). */
export interface SidebarNavResize {
  /** Stored open width in px; null means the default (the widest). */
  width: number | null;
  /** Root font size in px — the limits below are rem-based. */
  rootFontPx: number;
  onResize: (change: SidebarResize) => void;
}

export interface SidebarNavProps {
  sections: SidebarNavSection[];
  /**
   * Utility group (Settings). Rendered below the mainline sections, pushed to
   * the bottom by a spacer + divider so it reads as secondary to the mainline
   * nav. Its rows use the same text token as the footer rows below (#1623).
   */
  utilitySections?: SidebarNavSection[];
  activeSection: string;
  onNavigate: (id: string) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /**
   * Launches Claude Code in the saved project folder (#1211). Rendered as the
   * FIRST footer row, so the action sits at the bottom of the column with the
   * other app-global entries rather than posing as a section.
   *
   * Desktop-only by construction: the host passes this only where the Electron
   * bridge exists, which is what keeps the browser from showing a button that
   * has no CLI to start.
   */
  onLaunchClaude?: () => void;
  userEmail: string;
  /**
   * Text of the account row (#1624): the display name, or the address when
   * none is set — the host resolves the fallback. Omit to show `userEmail`.
   */
  userName?: string;
  /**
   * Opens the profile editor (#1624). With `labels.profile` it turns the
   * account row into a button; the address moves to its tooltip.
   *
   * Since #2278 that button is also the way into Settings: it carries the
   * gear at its right end (the collapsed rail shows the gear alone, above
   * sign-out), and the host no longer passes a Settings utility row.
   */
  onOpenProfile?: () => void;
  /**
   * Highlights the account button (#2278) — the host passes true while the
   * screen it opens (Settings) is showing, the way the active nav row lights.
   */
  accountActive?: boolean;
  onSignOut: () => void;
  labels: SidebarNavLabels;
  /**
   * Drag / arrow-key width handle (#2987). With `labels.resize` it draws the
   * handle and the stored width; without either the nav keeps its fixed
   * `w-60` / `w-16`, as before.
   */
  resize?: SidebarNavResize;
}

/**
 * The nav's widths in rem: `w-60` expanded, `w-16` as the rail (#2544).
 *
 * AppShell needs them in numbers to tell whether the open right sidebar would
 * squeeze <main> under its floor. They are rem, not px, because the Settings
 * font-size step drives the root font size, so the px width follows it (240px
 * at 16px, 270px at the default 18px). The class names below cannot read these
 * constants (Tailwind only sees literal strings); sidebarNav.test.tsx pins the
 * two together.
 */
export const SIDEBAR_NAV_WIDTH_REM = { expanded: 15, collapsed: 4 } as const;

/** The section icons are sized in px (`size={18}`), so they do not scale. */
const NAV_ICON_PX = 18;
/*
 * rem from the nav's left edge to the start of a row's label: the nav's `p-2`,
 * the row's `px-2.5` and the icon-label `gap-2.5`. One label character is the
 * row's `text-sm`.
 */
const LABEL_START_REM = 0.5 + 0.625 + 0.625;
const LABEL_CHAR_REM = 0.875;
/*
 * The narrowest open width fits 「つながり」, the longest Japanese section
 * name (4 characters), plus about one character of room and the nav's right
 * padding (#2987). It stays fixed to these 4 characters: the longer English
 * labels truncate rather than widening the floor.
 */
const MIN_LABEL_CHARS = 4;
/* Dragging past the middle of those 4 characters closes the sidebar. */
const CLOSE_LABEL_CHARS = 2;
const KEY_STEP = 8;
const KEY_STEP_LARGE = 32;

/** The handle's limits in px at one root font size (#2987). */
export interface SidebarWidthLimits {
  /** Width of the collapsed rail. */
  rail: number;
  /** A drag that leaves less than this closes the sidebar. */
  close: number;
  /** Narrowest open width. */
  min: number;
  /** Widest open width — the default `w-60`. */
  max: number;
}

/**
 * In px rather than rem because pointer positions are px, but computed from
 * the current root on every render: the Settings font-size step changes the
 * root, and a stored px width is re-clamped against the new limits rather
 * than trusted (#2987). 137 / 81 / 270px at the default 18px root.
 */
export function sidebarWidthLimits(rootFontPx: number): SidebarWidthLimits {
  const labelStart = LABEL_START_REM * rootFontPx + NAV_ICON_PX;
  const char = LABEL_CHAR_REM * rootFontPx;
  return {
    rail: SIDEBAR_NAV_WIDTH_REM.collapsed * rootFontPx,
    close: Math.round(labelStart + CLOSE_LABEL_CHARS * char),
    min: Math.round(
      labelStart + (MIN_LABEL_CHARS + 1) * char + 0.5 * rootFontPx,
    ),
    max: SIDEBAR_NAV_WIDTH_REM.expanded * rootFontPx,
  };
}

export function clampSidebarWidth(
  width: number,
  limits: SidebarWidthLimits,
): number {
  return Math.max(limits.min, Math.min(limits.max, Math.round(width)));
}

/**
 * The open width to draw from what is stored: null (never resized, or reset
 * to the widest) and anything that is not a finite number fall back to the
 * widest, so a hand-edited key cannot break the layout.
 */
export function resolveSidebarWidth(
  stored: unknown,
  limits: SidebarWidthLimits,
): number {
  return typeof stored === "number" && Number.isFinite(stored)
    ? clampSidebarWidth(stored, limits)
    : limits.max;
}

/** Where a drag that would leave the sidebar `width` px wide ends up. */
export function sidebarDragResult(
  width: number,
  limits: SidebarWidthLimits,
): SidebarResize {
  if (width < limits.close) return { collapsed: true };
  return { collapsed: false, width: clampSidebarWidth(width, limits) };
}

/**
 * One key press on the handle, or null for a key it does not handle. Left
 * past the floor closes; Right on the closed rail opens at the floor.
 */
export function sidebarKeyResult(
  key: string,
  shiftKey: boolean,
  current: { collapsed: boolean; width: number },
  limits: SidebarWidthLimits,
): SidebarResize | null {
  const step = shiftKey ? KEY_STEP_LARGE : KEY_STEP;
  switch (key) {
    case "ArrowLeft": {
      if (current.collapsed) return null;
      const next = current.width - step;
      return next < limits.min
        ? { collapsed: true }
        : { collapsed: false, width: next };
    }
    case "ArrowRight":
      return current.collapsed
        ? { collapsed: false, width: limits.min }
        : {
            collapsed: false,
            width: Math.min(limits.max, current.width + step),
          };
    case "Home":
      return { collapsed: false, width: limits.min };
    case "End":
      return { collapsed: false, width: limits.max };
    default:
      return null;
  }
}

/*
 * Wide-layout sidebar (W5 app shell). Header (brand mark + name + collapse
 * toggle), a scrollable mainline section list, a bottom-pinned utility group
 * (separated by a divider), and a footer with the account row / sign-out.
 * The command palette had no row here since #2216 and was removed in #2719.
 * Collapsible to an icon-only rail. Pure presentation: section
 * state + labels are injected (§3.1 / §6.4), lumen-* tokens only with an
 * opaque container background (§5).
 */
export function SidebarNav({
  sections,
  utilitySections,
  activeSection,
  onNavigate,
  collapsed,
  onToggleCollapsed,
  onLaunchClaude,
  userEmail,
  userName,
  onOpenProfile,
  accountActive = false,
  onSignOut,
  labels,
  resize,
}: SidebarNavProps) {
  const hasUtility = utilitySections != null && utilitySections.length > 0;
  // Same two-halves rule as the footer rows below.
  const resizeLabel = resize ? labels.resize : undefined;
  const handle = useResizeHandle(resizeLabel ? resize : undefined, collapsed);
  const brandInitial = labels.appName.charAt(0);
  // Both halves must be present: a row with no handler does nothing, a row
  // with no label would render untranslated (§6.4 — copy is injected).
  const launchClaudeLabel = onLaunchClaude ? labels.launchClaude : undefined;
  const profileLabel = onOpenProfile ? labels.profile : undefined;
  const accountText = userName || userEmail;
  const brandMark = (
    <span
      aria-hidden="true"
      className="grid h-6 w-6 shrink-0 place-items-center rounded-lumen-md bg-lumen-accent text-xs font-bold text-lumen-on-accent"
    >
      {brandInitial}
    </span>
  );

  return (
    <aside
      className={cn(
        "relative flex h-full shrink-0 flex-col border-r border-lumen-border",
        "bg-lumen-bg-subsidebar",
        // The easing would trail the pointer, so a drag runs without it.
        !handle?.dragging && "transition-[width] duration-200",
        collapsed ? "w-16" : "w-60",
      )}
      // The class stays the widest width; only a narrower stored one is drawn
      // inline over it (#2987).
      style={
        handle && !collapsed && handle.width < handle.limits.max
          ? { width: handle.width }
          : undefined
      }
      aria-label={labels.appName}
    >
      {/*
       * Header: brand mark (+ name) + collapse toggle.
       *
       * The height is the shared --spacing-lumen-header pair, NOT a literal
       * (#1399). This row and <SectionHeader> are siblings across the top of
       * the wide layout — same starting y, both ending in a border-b — so
       * their heights have to be one number or the seam shows. At this row's
       * own `h-12` (3rem) against the header's 3.5 / 3.75rem it did: the brand
       * mark sat above the section title and the two dividers stepped 13.5px
       * apart at the default font size. Keep it equal to SectionHeader's
       * minimum; do not re-inline a value.
       */}
      <div
        className={cn(
          "flex shrink-0 items-center justify-between border-b border-lumen-border",
          "h-lumen-header md:h-lumen-header-wide",
          collapsed ? "px-1.5" : "px-2",
        )}
      >
        {collapsed ? (
          /*
           * #3000 — the rail is too narrow for the mark and the open toggle
           * side by side; at 4rem they crowded into each other. The mark alone
           * holds the slot and IS the toggle: hover or keyboard focus swaps it
           * for the open icon in place. Touch screens get no hover (Tailwind's
           * hover variants sit behind `(hover: hover)`), so they keep the mark,
           * and a tap still opens the sidebar.
           */
          <IconButton
            icon={
              <>
                <span className="group-hover:hidden group-focus-visible:hidden">
                  {brandMark}
                </span>
                <PanelLeftOpen
                  size={18}
                  aria-hidden="true"
                  className="hidden group-hover:inline-flex group-focus-visible:inline-flex"
                />
              </>
            }
            label={labels.expand}
            onClick={onToggleCollapsed}
            className="group mx-auto"
          />
        ) : (
          <>
            <div className="flex min-w-0 items-center gap-2 pl-1">
              {brandMark}
              <span className="truncate text-sm font-semibold text-lumen-text">
                {labels.appName}
              </span>
            </div>
            <IconButton
              icon={<PanelLeftClose size={18} />}
              label={labels.collapse}
              onClick={onToggleCollapsed}
            />
          </>
        )}
      </div>

      {/* Section list: mainline, then a bottom-pinned utility group */}
      <nav
        aria-label={labels.appName}
        className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2"
      >
        {sections.map((s) => (
          <NavItem
            key={s.id}
            icon={s.icon}
            label={s.label}
            sublabel={s.sublabel}
            badge={s.badge}
            active={activeSection === s.id}
            collapsed={collapsed}
            onClick={() => onNavigate(s.id)}
          />
        ))}
        {hasUtility && (
          <>
            <div className="mt-auto" />
            <div
              role="separator"
              className={cn(
                "my-2 h-px shrink-0 bg-lumen-border",
                collapsed ? "mx-auto w-10" : "mx-0.5",
              )}
            />
            {/*
             * Default tone, not `muted` (#1623). The divider and the bottom
             * pin already set this group apart; a dimmer text token on top
             * made Settings the one row a step darker than the footer rows
             * sitting right under it (the Claude row and the account row are
             * text-secondary), which read as a disabled row in dark mode.
             */}
            {utilitySections.map((s) => (
              <NavItem
                key={s.id}
                icon={s.icon}
                label={s.label}
                sublabel={s.sublabel}
                badge={s.badge}
                active={activeSection === s.id}
                collapsed={collapsed}
                onClick={() => onNavigate(s.id)}
              />
            ))}
          </>
        )}
      </nav>

      {/* Footer: launch Claude + user + sign out */}
      <div className="shrink-0 space-y-1 border-t border-lumen-border p-2">
        {launchClaudeLabel && (
          <button
            type="button"
            onClick={onLaunchClaude}
            aria-label={launchClaudeLabel}
            title={collapsed ? launchClaudeLabel : undefined}
            className={cn(
              "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-sm",
              "text-lumen-text-secondary transition-colors hover:bg-lumen-hover",
              "hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2",
              "focus-visible:ring-lumen-accent",
              collapsed && "justify-center px-0",
            )}
          >
            <span aria-hidden="true" className="shrink-0">
              <TerminalIcon size={18} />
            </span>
            {!collapsed && (
              <span className="flex-1 truncate text-left">
                {launchClaudeLabel}
              </span>
            )}
          </button>
        )}
        {collapsed ? (
          <>
            {profileLabel && (
              // The rail has no room for the name, so the gear stands in for
              // the whole account button, directly above sign-out (#2278).
              <button
                type="button"
                onClick={onOpenProfile}
                aria-label={profileLabel}
                aria-current={accountActive ? "page" : undefined}
                title={profileLabel}
                className={cn(
                  "mx-auto flex h-8 w-8 items-center justify-center rounded-md",
                  "transition-colors focus-visible:outline-none focus-visible:ring-2",
                  "focus-visible:ring-lumen-accent",
                  accountActive
                    ? "bg-lumen-accent-subtle text-lumen-accent"
                    : "text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
                )}
              >
                <SettingsIcon size={18} aria-hidden="true" />
              </button>
            )}
            <SignOutControl
              labels={labels}
              onSignOut={onSignOut}
              size="rail"
              className="mx-auto w-fit"
            />
          </>
        ) : (
          <div className="flex items-center gap-1.5">
            {profileLabel ? (
              /*
               * #1624 — the account row is the way into the profile. The
               * visible text is the name (or the address when none is set);
               * the "Edit profile" copy rides along for assistive tech so the
               * button says what pressing it does, and the address stays one
               * hover away since the name has taken its place.
               *
               * #2278 — the gear at the right end is part of the same button,
               * which replaced the Settings row: one press target, lit while
               * Settings is open.
               *
               * #3162 — the row takes the section rows' measure (h-9, text-sm,
               * px-2.5 / gap-2.5, 18px icon) so the footer no longer reads as
               * a step smaller than the nav above it.
               */
              <button
                type="button"
                onClick={onOpenProfile}
                title={userEmail}
                aria-current={accountActive ? "page" : undefined}
                className={cn(
                  "flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-md px-2.5 text-left text-sm",
                  "transition-colors focus-visible:outline-none focus-visible:ring-2",
                  "focus-visible:ring-lumen-accent",
                  accountActive
                    ? "bg-lumen-accent-subtle font-medium text-lumen-accent"
                    : "text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
                )}
              >
                <span className="min-w-0 flex-1 truncate">
                  {accountText}
                  <span className="sr-only"> {profileLabel}</span>
                </span>
                <SettingsIcon
                  size={18}
                  aria-hidden="true"
                  className="shrink-0"
                />
              </button>
            ) : (
              <span
                className="min-w-0 flex-1 truncate px-2.5 text-sm text-lumen-text-secondary"
                title={userEmail}
              >
                {accountText}
              </span>
            )}
            <SignOutControl labels={labels} onSignOut={onSignOut} size="row" />
          </div>
        )}
      </div>

      {/*
       * Width handle (#2987). The LAST child on purpose: the header row is
       * found as the aside's first child (headerHeightLockstep, the #3000
       * header tests). It sits inside the right edge rather than straddling
       * it, so nothing stacked in <main> can cover it. No overflow on the
       * aside: the sign-out confirm panel hangs out past its edge.
       */}
      {handle && resizeLabel && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={resizeLabel}
          // The rail counts as the bottom of the range, so the value stays
          // inside it while the sidebar is closed.
          aria-valuemin={handle.limits.rail}
          aria-valuemax={handle.limits.max}
          aria-valuenow={collapsed ? handle.limits.rail : handle.width}
          tabIndex={0}
          onPointerDown={handle.onPointerDown}
          onPointerMove={handle.onPointerMove}
          onPointerUp={handle.endDrag}
          onPointerCancel={handle.endDrag}
          onKeyDown={handle.onKeyDown}
          className={cn(
            "absolute inset-y-0 right-0 z-10 w-[6px] cursor-col-resize touch-none",
            "hover:bg-lumen-accent/30 focus-visible:bg-lumen-accent/30 focus-visible:outline-none",
            handle.dragging && "bg-lumen-accent/30",
          )}
        />
      )}
    </aside>
  );
}

interface ResizeHandle {
  limits: SidebarWidthLimits;
  /** The open width to draw, already clamped to `limits`. */
  width: number;
  dragging: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  endDrag: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => void;
}

/*
 * The width handle's gestures (#2987), the same shape as RightSidebar's.
 *
 * A drag measures from where it started (the width it began at plus how far
 * the pointer moved) instead of reading the aside's box, so the arithmetic
 * holds mid-transition and in jsdom, which has no layout. The host's
 * `onResize` writes localStorage, so moves are committed once per frame and
 * the last one is flushed when the gesture ends (RightSidebar #1103).
 */
function useResizeHandle(
  resize: SidebarNavResize | undefined,
  collapsed: boolean,
): ResizeHandle | null {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null);
  const pendingRef = useRef<SidebarResize | null>(null);
  const rafRef = useRef<number | null>(null);
  const onResize = resize?.onResize;

  const flush = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const queued = pendingRef.current;
    pendingRef.current = null;
    if (queued !== null) onResize?.(queued);
  }, [onResize]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  if (!resize || !onResize) return null;

  const limits = sidebarWidthLimits(resize.rootFontPx);
  const width = resolveSidebarWidth(resize.width, limits);

  const queue = (next: SidebarResize): void => {
    pendingRef.current = next;
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const queued = pendingRef.current;
      pendingRef.current = null;
      if (queued !== null) onResize(queued);
    });
  };

  return {
    limits,
    width,
    dragging,
    onPointerDown: (e) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      dragRef.current = {
        startX: e.clientX,
        startWidth: collapsed ? limits.rail : width,
      };
      setDragging(true);
    },
    onPointerMove: (e) => {
      const drag = dragRef.current;
      if (!drag) return;
      queue(
        sidebarDragResult(drag.startWidth + (e.clientX - drag.startX), limits),
      );
    },
    endDrag: (e) => {
      if (!dragRef.current) return;
      dragRef.current = null;
      setDragging(false);
      flush();
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    },
    onKeyDown: (e) => {
      // Keys step from the current width, so they stay synchronous; flushing
      // first keeps a frame queued by a drag from landing after the press.
      flush();
      const next = sidebarKeyResult(
        e.key,
        e.shiftKey,
        { collapsed, width },
        limits,
      );
      if (next === null) return;
      e.preventDefault();
      onResize(next);
    },
  };
}

/*
 * `row` sits beside the open sidebar's account row and takes the section
 * rows' 36px height (#3162); `rail` is the collapsed rail's 32px square.
 * IconButton stops at h-8 / h-10 and `cn` does not merge Tailwind classes,
 * so an h-9 override on it would leave both heights on the element.
 */
type SignOutSize = "row" | "rail";

const SIGN_OUT_SIZE_CLASSES: Record<SignOutSize, string> = {
  row: "h-9 w-9",
  rail: "h-8 w-8",
};

interface SignOutControlProps {
  labels: SidebarNavLabels;
  onSignOut: () => void;
  size: SignOutSize;
  className?: string;
}

/*
 * The sign-out button and its confirm panel (#2278). Signing out sat one
 * misclick away from the account row, so the press now opens a small panel
 * just to the RIGHT of the button ("Sign out?" + Cancel / Sign out), and only
 * the panel's own Sign out calls `onSignOut`. Cancel, Esc (IME-guarded) and a
 * pointerdown outside all close it. Not portalled: the wrapper is `relative`
 * and the panel hangs off its right edge over the content column, opaque
 * (bg-lumen-bg) like every other popover. The trigger counts as inside, so
 * pressing it again closes the panel instead of closing-then-reopening it
 * (the same wiring note as <Menu>).
 *
 * Focus goes to Cancel on open — the safe answer is the one Enter picks — and
 * back to the trigger when the panel closes from the keyboard or a button.
 * Without the two labels the button signs out at once, as it did before.
 */
function SignOutControl({
  labels,
  onSignOut,
  size,
  className,
}: SignOutControlProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const promptId = useId();
  const prompt = labels.signOutPrompt;
  const cancel = labels.cancel;
  const asks = prompt != null && cancel != null;

  const dismiss = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onPointer = (e: PointerEvent) => {
      // The panel and the trigger share the wrapper, so one check covers both.
      if (wrapperRef.current?.contains(e.target as Node)) return;
      // A click elsewhere is going somewhere — leave the focus to it.
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (isImeComposing(e)) return;
      if (e.key === "Escape") dismiss();
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, dismiss]);

  return (
    <div ref={wrapperRef} className={cn("relative", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={labels.signOut}
        title={labels.signOut}
        aria-haspopup={asks ? "dialog" : undefined}
        aria-expanded={asks ? open : undefined}
        onClick={() => (asks ? setOpen((v) => !v) : onSignOut())}
        className={cn(
          "inline-flex items-center justify-center rounded-md",
          "transition-colors focus-visible:outline-none focus-visible:ring-2",
          "focus-visible:ring-lumen-accent",
          "bg-transparent text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
          SIGN_OUT_SIZE_CLASSES[size],
        )}
      >
        <LogOut size={18} />
      </button>
      {asks && open && (
        <div
          role="dialog"
          aria-labelledby={promptId}
          className={cn(
            // The prompt grows to a paragraph when Todos wait to be sent (#2335).
            "absolute bottom-0 left-full z-50 ml-2 w-max max-w-xs",
            "rounded-lumen-md border border-lumen-border bg-lumen-bg p-3 shadow-lumen-lg",
          )}
        >
          <p id={promptId} className="text-sm font-medium text-lumen-text">
            {prompt}
          </p>
          <div className="mt-3 flex justify-end gap-1.5">
            <Button ref={cancelRef} variant="ghost" size="sm" onClick={dismiss}>
              {cancel}
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setOpen(false);
                onSignOut();
              }}
            >
              {labels.signOut}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
