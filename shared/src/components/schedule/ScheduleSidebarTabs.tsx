import type { ReactNode } from "react";
import { SegmentedControl, type SegmentedOption } from "../SegmentedControl";
import { cn } from "../cn";

export interface ScheduleSidebarTab {
  id: string;
  /** Already-translated tab label (§6.4). */
  label: string;
}

export interface ScheduleSidebarTabsProps {
  tabs: ScheduleSidebarTab[];
  value: string;
  onChange: (id: string) => void;
  /** Already-translated accessible name for the tab switcher (§6.4). */
  label?: string;
  /** Body of the active tab — the host switches it on `value`. */
  children: ReactNode;
  className?: string;
}

/*
 * ScheduleSidebarTabs — a thin switcher over the shell-owned
 * <SegmentedControl> plus a plain body. Since #2990 / #3007 the Schedule's side
 * column uses it for the kind tabs (すべて / 予定 / Todo) right above the day's
 * list: the tabs narrow that list and the calendar together, so the body is the
 * list they filter rather than a page of its own.
 *
 * Pure presentation: labels injected already-translated (§6.4), lumen-* tokens
 * only (§5), no DataService (§3.1). With one tab the switcher disappears
 * entirely.
 */
export function ScheduleSidebarTabs({
  tabs,
  value,
  onChange,
  label,
  children,
  className,
}: ScheduleSidebarTabsProps) {
  const single = tabs.length <= 1;
  // ScheduleSidebarTab is structurally a SegmentedOption ({ id, label }).
  const options: SegmentedOption[] = tabs;
  const activeLabel = tabs.find((t) => t.id === value)?.label;

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {!single && (
        <SegmentedControl
          options={options}
          value={value}
          onChange={onChange}
          label={label}
          /*
           * One row at the panel's 240px minimum width too (#2281): each tab
           * shrinks to an equal share, and a label that still does not fit
           * ends in "…" rather than wrapping the track.
           */
          truncateLabels
        />
      )}
      {/* aria-label (not aria-labelledby): the shell-owned SegmentedControl
          renders its tabs without ids, so the panel names itself instead. */}
      <div
        role={single ? undefined : "tabpanel"}
        aria-label={single ? undefined : activeLabel}
      >
        {children}
      </div>
    </div>
  );
}
