import { CalendarRange, Plus, Target } from "lucide-react";
import type { GoalKind } from "../../types/goal";
import { Button } from "../Button";
import { cn } from "../cn";
import { LoadErrorCard } from "../LoadErrorCard";
import type { TimechartCard, TimechartCards, TimechartChart } from "./timechartCharts";

/*
 * The list of timecharts the Timechart tab opens on (#3004, the prototype's
 * 「一覧から開く案」): "all" first, then a card per listed goal, and a dashed
 * card that starts a new one. Each card says the chart's days, a bar of its
 * done todos with today marked on it, and how many goals and todos it holds.
 *
 * Its four states: card skeletons while the first read is on its way, the
 * error card with its retry when nothing ever arrived, and otherwise the
 * cards — with no goal at all, that is the "all" card and the dashed one.
 *
 * Pure presentation (§6.4): the host builds the cards (`buildTimechartCards`)
 * and hands over every string.
 */

export interface TimechartChartListLabels {
  heading: string;
  description: string;
  /** 「タイムチャートを作る」, on the header button and the dashed card. */
  create: string;
  allGroup: string;
  goalsGroup: string;
  /** Under 「目標ごとのタイムチャート」 while no goal is listed. */
  goalsEmpty: string;
  /** The "all" card's badge. */
  allKind: string;
  /** A goal card's badge, by its kind. */
  kinds: Readonly<Record<GoalKind, string>>;
  /** A card's name: "Open the timechart: <title>". */
  formatOpen: (title: string) => string;
  formatRange: (start: string, end: string) => string;
  /** A card with no days at all (no goal yet). */
  noRange: string;
  formatCount: (goals: number, todos: number) => string;
  formatProgress: (done: number, total: number) => string;
  noTodos: string;
  loading: string;
  loadFailed: string;
  retry: string;
}

export interface TimechartChartListProps {
  cards: TimechartCards;
  isLoading: boolean;
  /** Nothing ever arrived; the error card replaces the cards. */
  loadFailed: boolean;
  onRetry: () => void;
  retrying?: boolean;
  onOpen: (chart: TimechartChart) => void;
  onCreate: () => void;
  narrow: boolean;
  labels: TimechartChartListLabels;
}

const SKELETON_CARDS = [0, 1, 2, 3];

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3";

export function TimechartChartList({
  cards,
  isLoading,
  loadFailed,
  onRetry,
  retrying = false,
  onOpen,
  onCreate,
  narrow,
  labels,
}: TimechartChartListProps): React.JSX.Element {
  return (
    <div
      data-timechart-list
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto pb-4",
        narrow ? "px-lumen-gutter pt-2" : "px-lumen-gutter-wide pt-3",
      )}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="text-base font-semibold text-lumen-text">
            {labels.heading}
          </h2>
          <p className="text-xs leading-relaxed text-lumen-text-secondary">
            {labels.description}
          </p>
        </div>
        <Button
          size="sm"
          variant="primary"
          onClick={onCreate}
          disabled={loadFailed}
          leadingIcon={<Plus size={14} aria-hidden />}
          className={narrow ? "min-h-11" : undefined}
        >
          {labels.create}
        </Button>
      </div>

      {loadFailed ? (
        <LoadErrorCard
          message={labels.loadFailed}
          retryLabel={labels.retry}
          onRetry={onRetry}
          retrying={retrying}
        />
      ) : isLoading ? (
        <div
          role="status"
          aria-busy="true"
          aria-label={labels.loading}
          className={GRID}
        >
          {SKELETON_CARDS.map((i) => (
            <div
              key={i}
              aria-hidden
              data-timechart-card-skeleton
              className="h-[7.5rem] animate-pulse rounded-lumen-md bg-lumen-bg-secondary"
            />
          ))}
        </div>
      ) : (
        <>
          <section aria-label={labels.allGroup}>
            <h3 className="mb-2 text-xs font-semibold text-lumen-text-tertiary">
              {labels.allGroup}
            </h3>
            <ul className={GRID}>
              <li className="flex min-w-0">
                <ChartCard
                  card={cards.all}
                  badge={labels.allKind}
                  onOpen={() => onOpen({ kind: "all" })}
                  labels={labels}
                />
              </li>
            </ul>
          </section>
          <section aria-label={labels.goalsGroup}>
            <h3 className="mb-2 text-xs font-semibold text-lumen-text-tertiary">
              {labels.goalsGroup}
            </h3>
            {cards.goals.length === 0 && (
              <p className="mb-2 text-xs text-lumen-text-secondary">
                {labels.goalsEmpty}
              </p>
            )}
            <ul className={GRID}>
              {cards.goals.map((card) => (
                <li key={card.goalId} className="flex min-w-0">
                  <ChartCard
                    card={card}
                    badge={card.kind ? labels.kinds[card.kind] : labels.allKind}
                    onOpen={() =>
                      card.goalId && onOpen({ kind: "goal", goalId: card.goalId })
                    }
                    labels={labels}
                  />
                </li>
              ))}
              <li className="flex">
                <button
                  type="button"
                  data-timechart-create-card
                  onClick={onCreate}
                  className="flex min-h-[7.5rem] w-full flex-col items-center justify-center gap-1.5 rounded-lumen-md border border-dashed border-lumen-border-strong text-sm text-lumen-text-secondary transition-colors hover:bg-lumen-hover hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent"
                >
                  <Plus aria-hidden className="size-[1.125rem]" />
                  <span>{labels.create}</span>
                </button>
              </li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

function ChartCard({
  card,
  badge,
  onOpen,
  labels,
}: {
  card: TimechartCard;
  badge: string;
  onOpen: () => void;
  labels: TimechartChartListLabels;
}): React.JSX.Element {
  const ratio = card.todoCount > 0 ? card.todoDone / card.todoCount : 0;
  const Icon = card.goalId ? Target : CalendarRange;
  return (
    <button
      type="button"
      data-timechart-card={card.goalId ?? "all"}
      aria-label={labels.formatOpen(card.title)}
      onClick={onOpen}
      className="flex min-h-[7.5rem] w-full min-w-0 flex-col gap-2 rounded-lumen-md border border-lumen-border bg-lumen-bg p-3.5 text-left transition-[border-color,box-shadow] hover:border-lumen-border-strong hover:shadow-lumen-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent"
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <Icon aria-hidden className="size-4 shrink-0 text-lumen-briefing-kohaku" />
        <span className="shrink-0 rounded-lumen-sm bg-lumen-bg-secondary px-1.5 text-xs text-lumen-text-secondary">
          {badge}
        </span>
      </span>
      <span className="line-clamp-2 text-[0.9375rem] font-semibold leading-snug text-lumen-text">
        {card.title}
      </span>
      <span className="text-xs tabular-nums text-lumen-text-secondary">
        {card.start !== null && card.end !== null
          ? labels.formatRange(card.start, card.end)
          : labels.noRange}
      </span>
      <span
        aria-hidden
        className="relative block h-2 rounded-full bg-lumen-bg-secondary"
      >
        {ratio > 0 && (
          <span
            data-card-fill
            className="absolute inset-y-0 left-0 rounded-full bg-lumen-accent"
            style={{ width: `${Math.round(ratio * 100)}%` }}
          />
        )}
        {card.todayPct !== null && (
          <span
            data-card-today
            className="absolute -inset-y-[0.1875rem] w-0 border-l-2 border-dashed border-lumen-text-secondary"
            style={{ left: `${card.todayPct}%` }}
          />
        )}
      </span>
      <span className="flex justify-between gap-2 text-xs text-lumen-text-tertiary">
        <span>{labels.formatCount(card.goalCount, card.todoCount)}</span>
        <span className="tabular-nums">
          {card.todoCount > 0
            ? labels.formatProgress(card.todoDone, card.todoCount)
            : labels.noTodos}
        </span>
      </span>
    </button>
  );
}
