import { useEffect, useRef } from "react";
import { PanelRight } from "lucide-react";

/*
 * Internal (NOT barrel-exported) shared body for the detail panel — reused by
 * both the Desktop push-in <RightSidebar> and the Mobile <MobileDrawer> so the
 * scrollable portal well + empty state stay in lockstep (App Shell Turn 2).
 * Pure presentation: all copy is injected already-translated (§6.4); lumen-*
 * tokens only (§5).
 *
 * No header row (#2279). The panel used to open with a 48px "Details" row,
 * which said nothing the open panel did not, and pushed every section's own
 * first row (Schedule's three tabs, for one) down by its height. The panel's
 * name now lives only where assistive tech reads it — the `aria-label` on the
 * Desktop <aside> and on the Mobile dialog — and the drawer's × floats beside
 * the drawer instead (MobileDrawer).
 *
 * The body div is the portal target: it registers itself via setPortalTarget
 * on mount and clears to null on unmount. Only one of the panel/drawer is ever
 * mounted at a time (AppShell picks by wide/narrow), so a plain null-on-cleanup
 * never clobbers a live sibling target.
 */
export interface RightSidebarContentsProps {
  /** Already-translated empty-state copy (nothing selected). */
  emptyLabel: string;
  /** 0 ⇒ show the empty state; >0 ⇒ portalled content fills the well. */
  contentCount: number;
  setPortalTarget: (el: HTMLElement | null) => void;
}

export function RightSidebarContents({
  emptyLabel,
  contentCount,
  setPortalTarget,
}: RightSidebarContentsProps) {
  const bodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setPortalTarget(bodyRef.current);
    return () => setPortalTarget(null);
  }, [setPortalTarget]);

  return (
    /* Scrollable well, 12px around its content (#2279 — the 16px the header
        row started its title at is gone with the row). The portal target div is
        always mounted so a RightSidebarPortal can attach; the empty state
        shows over it while no section has registered content.

        Only the sides are the well's own padding; the top and bottom 12px
        sit on the portal target instead (#2966). A sticky box stops at its
        scroller's padding edge, so with `p-3` here every pinned row (the
        notes drawer's create bar, the templates band, a group heading) stuck
        12px short of the edge and the list showed through that strip. The
        target only pads while it has content: the empty state is `h-full` of
        the well, and 24px more under it would make an empty panel scroll.

        #3214: the target is as tall as its content, so a section that pins a
        bar to the bottom edge had it floating under a short list instead. A
        section that marks its root `data-fill-well` gets a target that
        stretches to the well and hands it the height. It is asked for rather
        than given to all, because the flex column it takes also stops the
        margins of the other sections' blocks from collapsing and stretches
        their inline children, which would move what they draw.

        `touch-pan-y` says what this element actually does: it scrolls
        vertically and nothing else. Left at the default `auto` it advertised
        horizontal panning it cannot perform, and inside <MobileDrawer> that
        was enough for the browser to claim a finger sliding left and cancel
        the pointer stream — swipe-to-close (#792) never reached its
        threshold on a real touch (#1204). Harmless in the Desktop
        <RightSidebar>, which has no horizontal gesture either. */
    <div
      data-testid="right-sidebar-well"
      className="min-h-0 flex-1 touch-pan-y overflow-y-auto px-3"
    >
      {contentCount === 0 && (
        <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
          <PanelRight size={24} className="text-lumen-text-tertiary" />
          <span className="text-sm text-lumen-text-secondary">
            {emptyLabel}
          </span>
        </div>
      )}
      <div
        ref={bodyRef}
        data-testid="right-sidebar-portal-target"
        className={
          contentCount > 0
            ? "py-3 has-[>[data-fill-well]]:flex has-[>[data-fill-well]]:min-h-full has-[>[data-fill-well]]:flex-col"
            : undefined
        }
      />
    </div>
  );
}
