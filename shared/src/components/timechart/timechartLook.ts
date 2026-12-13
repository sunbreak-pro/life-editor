import type {
  TimechartBarState,
  TimechartMarkState,
} from "./buildTimechartRows";

/*
 * How the timechart's bars and ◆ look, shared by the chart and by the legend
 * in its side panel (#3068), so the two cannot drift apart.
 *
 * One whole class string per state rather than a base plus an override: `cn`
 * is a plain join, so two border or background classes on one element would
 * be settled by Tailwind's emit order (rules/frontend.md §Gotchas).
 */

export const TIMECHART_BAR_LOOK: Readonly<
  Record<TimechartBarState, { box: string; fill: string | null }>
> = {
  now: {
    box: "border border-solid border-lumen-accent bg-lumen-accent-subtle",
    fill: "bg-lumen-accent",
  },
  future: {
    box: "border border-dashed border-lumen-border-strong bg-lumen-bg-secondary",
    fill: null,
  },
  // Striped where no progress covers it: in the light theme the warning and
  // accent colours are both a dark orange, so colour alone cannot tell a late
  // bar from a current one (#3074). The stripes are a background image, so
  // they sit with the background colour without the two competing.
  late: {
    box: "border border-solid border-lumen-warning bg-lumen-warning-subtle bg-[repeating-linear-gradient(135deg,var(--color-lumen-warning)_0_2px,transparent_2px_7px)]",
    fill: "bg-lumen-warning",
  },
  done: {
    box: "border border-solid border-lumen-border-strong bg-lumen-border-strong",
    fill: null,
  },
};

export const TIMECHART_MARK_LOOK: Readonly<Record<TimechartMarkState, string>> =
  {
    scheduled: "bg-lumen-chip-task-dot",
    late: "bg-lumen-warning",
    done: "bg-lumen-border-strong",
    undated: "bg-lumen-chip-task-dot",
  };

export const TIMECHART_BAR_STATES: readonly TimechartBarState[] = [
  "now",
  "future",
  "late",
  "done",
];
