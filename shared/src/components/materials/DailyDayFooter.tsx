import { useId, useState } from "react";
import { Star } from "lucide-react";
import { cn } from "../cn";
import { FOCUS_RING_TIGHT, ICON_TAP_NARROW } from "../styleTokens";

/*
 * The body of the Daily day-details dialog (#2627): the day's mood stars and
 * its figures — events, todo rate, goals moved. Until #2627 this was a card
 * drawn under the Daily body on every day (#2123, D-20261006-main-7); the
 * prototype moved it behind a 「詳細」 button on the date row, and
 * <DailyDetailDialog> is the frame around it now. The day's schedule list of
 * #1046 stays gone (#2123).
 *
 * The stars are the evening paper's: tap one to set it, tap the lit one to
 * clear (the host decides that and publishes the day). #2593: pointing at a
 * star lights every star up to it, the way a press would leave them, so the
 * result shows before the press saves it. Only a mouse or pen drives that: a
 * touch has no hover to preview, and lighting the stars on a tap would only
 * flash them. A press ends the preview, so clearing the lit star shows the
 * row go dark under the pointer instead of staying lit until it leaves.
 *
 * The figures arrive as ready-made strings, so the counting and the units
 * stay with the host. So does the save caption: the host already words it for
 * the date row, and a mood press is one of the writes it reports.
 *
 * Pure presentation (§6.4): no DataService, no useTranslation. lumen-* tokens
 * only; 朱 (lumen-briefing-shu) marks the lit stars as on the papers.
 */

export interface DailyDayFigure {
  id: string;
  label: string;
  value: string;
}

export interface DailyDayFooterLabels {
  /** Heading and group name of the star row —「気分」. */
  moodGroup: string;
  /** Accessible name of each star, index 0 =「気分 1/5」etc. */
  moodStars: string[];
  /** The line under the stars —「同じ星をもう一度押すと消えます」. */
  moodHint: string;
  /** Heading and accessible name of the figures list. */
  figuresGroup: string;
}

export interface DailyDayFooterProps {
  /** Mood 1–5, null when the day has none. */
  mood: number | null;
  /** Receives the star pressed. */
  onSelectMood: (mood: number) => void;
  /** [] while the figures load — the section is then left out. */
  figures: DailyDayFigure[];
  /**
   * The day's save caption (「保存済み」/「未保存」), already worded by the
   * host. Omitted on a day with nothing written, where there is nothing to
   * report (#1839).
   */
  status?: string;
  labels: DailyDayFooterLabels;
  className?: string;
}

const MOOD_STAR_BUTTON = `inline-flex items-center justify-center rounded-lumen-sm p-0.5 transition-colors duration-150 ${ICON_TAP_NARROW}`;

const SECTION_HEADING = "text-xs font-semibold text-lumen-text-secondary";

export function DailyDayFooter({
  mood,
  onSelectMood,
  figures,
  status,
  labels,
  className,
}: DailyDayFooterProps): React.JSX.Element {
  /** The star under the mouse, 1–5; null when none is. */
  const [hovered, setHovered] = useState<number | null>(null);
  const lit = hovered ?? mood;
  const moodHeadingId = useId();
  const moodHintId = useId();
  const figuresHeadingId = useId();

  return (
    <div
      data-testid="daily-day-details"
      className={cn("flex flex-col gap-5", className)}
    >
      <section className="flex flex-col gap-1.5">
        <h3 id={moodHeadingId} className={SECTION_HEADING}>
          {labels.moodGroup}
        </h3>
        {/* flex-wrap: five stars may not fit one line under a large root font
            size, and a second line is still reachable (#1722). */}
        <div
          role="group"
          aria-labelledby={moodHeadingId}
          aria-describedby={moodHintId}
          // On the group, not each star: crossing the 2px gap between two stars
          // must not drop the preview back to the stored mood for a frame.
          onPointerLeave={() => setHovered(null)}
          className="flex flex-wrap items-center gap-0.5 max-md:gap-0"
        >
          {[1, 2, 3, 4, 5].map((n) => {
            const filled = lit !== null && n <= lit;
            return (
              <button
                key={n}
                type="button"
                onPointerEnter={(event) => {
                  if (event.pointerType !== "touch") setHovered(n);
                }}
                onClick={() => {
                  setHovered(null);
                  onSelectMood(n);
                }}
                aria-label={labels.moodStars[n - 1]}
                aria-pressed={mood === n}
                className={cn(
                  MOOD_STAR_BUTTON,
                  FOCUS_RING_TIGHT,
                  filled ? "text-lumen-briefing-shu" : "text-lumen-text-tertiary",
                )}
              >
                <Star
                  size={15}
                  aria-hidden="true"
                  fill={filled ? "currentColor" : "none"}
                />
              </button>
            );
          })}
        </div>
        <p id={moodHintId} className="text-xs text-lumen-text-tertiary">
          {labels.moodHint}
        </p>
      </section>
      {figures.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 id={figuresHeadingId} className={SECTION_HEADING}>
            {labels.figuresGroup}
          </h3>
          <dl
            aria-labelledby={figuresHeadingId}
            className="flex flex-wrap items-baseline gap-x-5 gap-y-1"
          >
            {figures.map((f) => (
              <div key={f.id} className="flex items-baseline gap-1.5">
                <dt className="text-xs text-lumen-text-secondary">{f.label}</dt>
                <dd className="text-sm font-semibold tabular-nums text-lumen-text">
                  {f.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {status != null && (
        <p role="status" className="text-[11.5px] text-lumen-text-tertiary">
          {status}
        </p>
      )}
    </div>
  );
}
