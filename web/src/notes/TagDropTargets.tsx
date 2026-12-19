import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type ReactPortal,
} from "react";
import { createPortal } from "react-dom";
import { useDndContext, useDroppable } from "@dnd-kit/core";
import { Check } from "lucide-react";
import {
  TagHeadingIcon,
  cn,
  motionAllowed,
  useWikiTagsUnifiedContext,
  type WikiTagUnified,
} from "@life-editor/shared";
import { TAG_CARDS_SCROLLER_ATTR, tagDroppableId } from "./useNoteTagDnd";
import type { TagDropLanding } from "./useTagDropLanding";
import { TreeDragGhost } from "../components/TreeDragGhost";

/*
 * The tag cards a held row of the flat default list is dropped on (#2882;
 * the every-tag panel of #2579 before it). That list has no tag headings to
 * drop on, so while one of its rows is held every live tag is offered as a
 * large card over the main area, and a drop on one adds it (useNoteTagDnd).
 * The cards used to be small chips inside the ~190px right sidebar, which
 * were hard to read and hard to hit.
 *
 * Portaled into the main area's container (NotesView) from inside the list's
 * DndContext, so useDroppable stays wired to that context: a portal keeps
 * React context. The surface is fixed over the visible part of the main
 * area's scroller, measured once when it mounts, so a long note scrolled
 * away still has the cards on screen and the list's layout never moves.
 *
 * The tags are read here, from the tags context, rather than handed down:
 * the host would otherwise compute a list that is drawn only mid-drag. The
 * tag-filter options are not that list either — they hold only the tags the
 * matched notes carry, and an empty tag is a target too.
 *
 * A tag the held note already carries is drawn, but its droppable is off: a
 * drop there would write nothing, and an accent saying "release here" over it
 * would promise a change that does not come. Removing a tag is not offered.
 */

export interface TagDropTargetsLabels {
  /** The surface's heading, which also names it. */
  title: string;
  /** The line under it, with the held note's title already in. */
  lead: string;
  /** The bottom line while a card is under the pointer. */
  release: string;
  /** The bottom line once the tag is written. */
  added: (tagName: string) => string;
  /** A card's own state line while it is under the pointer. */
  cardRelease: string;
  /** A card's state line when the note already carries its tag. */
  carried: string;
  /** A card's state line once the tag is written. */
  landed: string;
  /** Shown instead of the cards when the vault has no tag at all. */
  noTags: string;
}

/** The fixed box the surface covers, in viewport px. */
interface CoverFrame {
  top: number;
  left: number;
  width: number;
  height: number;
}

/*
 * The visible part of the main area: the nearest scroller around the host
 * (the page scroller on wide), cut to the window. Without one, the host's
 * parent — the Notes view itself.
 */
function coverFrame(host: HTMLElement): CoverFrame {
  let box: Element = host.parentElement ?? host;
  for (let el = host.parentElement; el; el = el.parentElement) {
    const { overflowY } = getComputedStyle(el);
    if (overflowY === "auto" || overflowY === "scroll") {
      box = el;
      break;
    }
  }
  const rect = box.getBoundingClientRect();
  const top = Math.max(rect.top, 0);
  const left = Math.max(rect.left, 0);
  const bottom = Math.min(rect.bottom, window.innerHeight);
  const right = Math.min(rect.right, window.innerWidth);
  return {
    top,
    left,
    width: Math.max(right - left, 0),
    height: Math.max(bottom - top, 0),
  };
}

/** The band at the cards' top and bottom edge that scrolls them (px). */
const EDGE_MAX_PX = 56;
const EDGE_STEP_PX = 12;
const EDGE_TICK_MS = 16;
/** Each card appears this much after the one before, up to the 8th. */
const STAGGER_MS = 30;
const STAGGER_CAP = 7;

export function TagDropTargets({
  host,
  noteId,
  overTagId,
  landing,
  labels,
}: {
  /** The main area's container the surface is portaled into. */
  host: HTMLElement;
  /** The note being dragged, or landing. */
  noteId: string;
  /** The tag card under the pointer, or null. */
  overTagId: string | null;
  /** The drop on its way into a card, or null while the row is still held. */
  landing: TagDropLanding | null;
  labels: TagDropTargetsLabels;
}): ReactPortal {
  const { allTags, getTagsForItem } = useWikiTagsUnifiedContext();
  const { measureDroppableContainers } = useDndContext();
  const tags = useMemo(
    () => allTags.filter((tag) => !tag.isDeleted),
    [allTags],
  );
  const carried = new Set(
    getTagsForItem(noteId)
      .filter((a) => !a.isDeleted)
      .map((a) => a.tagId),
  );
  // Measured once: the surface lies over the main area for one drag only.
  const [frame] = useState(() => coverFrame(host));
  // The cards appear one after another only while motion is allowed.
  const [stagger] = useState(motionAllowed);
  const scrollerRef = useRef<HTMLDivElement>(null);

  /*
   * Holding the row near the cards' top or bottom edge scrolls them. @dnd-kit
   * would scroll this box only while the row is over a card (it follows the
   * scrollers around the droppable under the pointer), not in the gaps or
   * over a carried card, so the box is scrolled here at one speed and
   * @dnd-kit is kept off it (tagCardsAutoScroll). Only while the row is held.
   */
  const holding = landing === null;
  useEffect(() => {
    if (!holding) return;
    let pointer: { x: number; y: number } | null = null;
    const onMove = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
    };
    const tick = setInterval(() => {
      const el = scrollerRef.current;
      if (!el || !pointer) return;
      const rect = el.getBoundingClientRect();
      if (pointer.x < rect.left || pointer.x > rect.right) return;
      const edge = Math.min(EDGE_MAX_PX, rect.height / 4);
      if (pointer.y >= rect.top && pointer.y < rect.top + edge) {
        el.scrollTop -= EDGE_STEP_PX;
      } else if (pointer.y <= rect.bottom && pointer.y > rect.bottom - edge) {
        el.scrollTop += EDGE_STEP_PX;
      }
    }, EDGE_TICK_MS);
    window.addEventListener("pointermove", onMove);
    return () => {
      clearInterval(tick);
      window.removeEventListener("pointermove", onMove);
    };
  }, [holding]);

  /*
   * After the cards scroll (the edge above, or the wheel), the card under a
   * pointer that did not move is another one. @dnd-kit does not watch this
   * box, so its rects are read again here and the hover follows.
   */
  const droppableIds = useMemo(
    () => tags.map((tag) => tagDroppableId(tag.id)),
    [tags],
  );
  const remeasure = () => measureDroppableContainers(droppableIds);

  // The bottom line answers the drop itself, so it changes as the row is let
  // go; the card's own "added" waits for the write.
  const landedTag = landing
    ? tags.find((tag) => tag.id === landing.tagId)
    : undefined;
  const status = landedTag
    ? labels.added(landedTag.name)
    : overTagId !== null && !carried.has(overTagId)
      ? labels.release
      : "";
  const flight =
    landing?.animated && landing.phase === "fly" ? landing.flight : null;

  return createPortal(
    <section
      aria-label={labels.title}
      data-testid="note-tag-drop-targets"
      style={{
        top: frame.top,
        left: frame.left,
        width: frame.width,
        height: frame.height,
      }}
      className={cn(
        // z-40: over the note, under the held row's ghost and the z-50
        // dialogs, the same step as the "Other items" flyout.
        "fixed z-40 flex flex-col gap-4 bg-lumen-bg px-10 py-8",
        // The landing is not a target any more.
        landing !== null && "pointer-events-none",
        landing?.animated && landing.phase === "fading" && "note-tag-drop-fade",
      )}
    >
      <header className="flex shrink-0 flex-col gap-1">
        <h2 className="text-lg font-bold text-lumen-text">{labels.title}</h2>
        <p className="text-sm text-lumen-text-secondary">{labels.lead}</p>
      </header>
      <div
        ref={scrollerRef}
        onScroll={remeasure}
        data-testid="note-tag-drop-cards"
        {...{ [TAG_CARDS_SCROLLER_ATTR]: "" }}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {tags.length === 0 ? (
          <p className="p-2 text-sm text-lumen-text-tertiary">{labels.noTags}</p>
        ) : (
          // The padding leaves room for a grown card and its shadow, which
          // the scroll box would otherwise clip.
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3 p-2">
            {tags.map((tag, index) => (
              <TagDropCard
                key={tag.id}
                tag={tag}
                carried={carried.has(tag.id)}
                landing={
                  landing?.tagId === tag.id ? landing.phase : undefined
                }
                bounce={landing?.animated ?? false}
                enterDelayMs={
                  stagger ? Math.min(index, STAGGER_CAP) * STAGGER_MS : null
                }
                labels={labels}
              />
            ))}
          </ul>
        )}
      </div>
      {/* A line of its own rather than text inside a card: it has to say
          the same thing whichever card the pointer is on, and stays put. */}
      <p aria-live="polite" className="min-h-5 shrink-0 text-sm text-lumen-accent">
        {status}
      </p>
      {flight && landing && (
        // The held row going into the card: from where it was let go to the
        // card's centre, shrinking away (index.css note-tag-drop-fly).
        <div
          aria-hidden
          className="note-tag-drop-fly pointer-events-none fixed z-50"
          style={
            {
              left: flight.left,
              top: flight.top,
              width: flight.width,
              "--tag-drop-dx": `${flight.dx}px`,
              "--tag-drop-dy": `${flight.dy}px`,
            } as CSSProperties
          }
        >
          <div className="rotate-[-0.8deg]">
            <TreeDragGhost title={landing.noteTitle} />
          </div>
        </div>
      )}
    </section>,
    host,
  );
}

function TagDropCard({
  tag,
  carried,
  landing,
  bounce,
  enterDelayMs,
  labels,
}: {
  tag: WikiTagUnified;
  carried: boolean;
  /** The landing's phase when this is the card the note went into. */
  landing: TagDropLanding["phase"] | undefined;
  bounce: boolean;
  /** The entrance delay, or null for no entrance at all. */
  enterDelayMs: number | null;
  labels: TagDropTargetsLabels;
}): ReactElement {
  const { setNodeRef, isOver } = useDroppable({
    id: tagDroppableId(tag.id),
    disabled: carried,
  });
  // A card stays "under the pointer" while the row flies into it.
  const landed = landing === "landed" || landing === "fading";
  const over = !landed && (isOver || landing === "fly");
  const state = landed ? "landed" : over ? "over" : carried ? "carried" : "idle";
  // A tag without a colour takes the accent, as the prototype draws it.
  const tint = tag.color ?? "var(--color-lumen-accent)";
  return (
    <li
      ref={setNodeRef}
      data-testid="note-tag-drop-target"
      data-state={state}
      aria-disabled={carried || undefined}
      style={
        enterDelayMs !== null ? { animationDelay: `${enterDelayMs}ms` } : undefined
      }
      className={cn(
        "flex min-h-32 min-w-0 flex-col gap-2 rounded-2xl border-2 p-4",
        // `scale`, not `transform`: Tailwind 4's scale-* sets that property.
        "transition-[scale,border-color,background-color,box-shadow] duration-[160ms]",
        enterDelayMs !== null && "note-tag-drop-card-in",
        state === "idle" &&
          "border-lumen-border bg-lumen-bg text-lumen-text shadow-lumen-sm",
        state === "over" &&
          "scale-[1.04] border-lumen-accent bg-lumen-accent-subtle text-lumen-text shadow-lumen-lg",
        state === "carried" &&
          "border-dashed border-lumen-border bg-lumen-bg text-lumen-text-tertiary",
        state === "landed" &&
          "border-lumen-accent bg-lumen-accent-subtle text-lumen-text shadow-lumen-lg",
        state === "landed" && bounce && "note-tag-drop-settle",
      )}
    >
      <span
        aria-hidden
        className="flex size-10 shrink-0 items-center justify-center rounded-xl [&_svg]:size-5"
        style={{
          backgroundColor: `color-mix(in srgb, ${tint} 14%, var(--color-lumen-bg))`,
        }}
      >
        <TagHeadingIcon icon={tag.icon} color={tint} size={20} />
      </span>
      <span className="line-clamp-2 text-[0.9375rem] font-bold break-words">
        {tag.name}
      </span>
      <span
        className={cn(
          "mt-auto flex min-h-4 items-center gap-1 text-xs",
          (state === "over" || state === "landed") && "text-lumen-accent",
        )}
      >
        {state === "landed" && <Check size={12} aria-hidden />}
        {state === "landed"
          ? labels.landed
          : state === "over"
            ? labels.cardRelease
            : state === "carried"
              ? labels.carried
              : ""}
      </span>
    </li>
  );
}
