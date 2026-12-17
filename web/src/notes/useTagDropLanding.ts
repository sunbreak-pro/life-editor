import { useCallback, useEffect, useRef, useState } from "react";

/*
 * The "note goes into the tag" landing after a drop on a tag card (#2882).
 *
 * The drop does not write at once. The held row first flies into the card
 * (0-180ms), the tag is written as it arrives and the card says "added"
 * (to 300ms), and the card surface fades out (to 400ms). With motion reduced
 * the write and "added" come at once and the surface simply leaves at 400ms,
 * so the result is still seen before it goes.
 *
 * The write is held in a ref rather than state so it can be carried out
 * exactly once whichever way the landing ends: its own timer, a new drag
 * picked up before the timer fires, or the list unmounting. A drop the user
 * made is never dropped by a timer that did not get to run.
 */

/** Where the landing is: flying in, "added" on the card, fading out. */
export type TagDropLandingPhase = "fly" | "landed" | "fading";

/** The held row's last rect and the move that takes it to the card centre. */
export interface TagDropFlight {
  left: number;
  top: number;
  width: number;
  height: number;
  dx: number;
  dy: number;
}

export interface TagDropLanding {
  noteId: string;
  noteTitle: string;
  tagId: string;
  phase: TagDropLandingPhase;
  /** False with motion reduced: no flight, bounce or fade. */
  animated: boolean;
  /** Null when either rect was missing (no layout, keyboard drag). */
  flight: TagDropFlight | null;
}

export type TagDropLandingStart = Omit<TagDropLanding, "phase" | "animated">;

/** The whole landing, start to gone. */
export const TAG_DROP_LANDING_MS = 400;
/** When the row reaches the card and the tag is written (45%). */
export const TAG_DROP_WRITE_MS = 180;
/** When the card's bounce ends and the surface starts to fade (75%). */
export const TAG_DROP_FADE_MS = 300;

/*
 * The rule of shared/src/utils/motion.ts `motionAllowed`, which the shared
 * package does not export: the app's data-reduce-motion on <html> first, the
 * OS setting with no attribute. Without matchMedia (jsdom) nothing moves.
 */
export function motionAllowed(): boolean {
  if (typeof document === "undefined") return false;
  const setting = document.documentElement.getAttribute("data-reduce-motion");
  if (setting === "reduce") return false;
  if (setting === "off") return true;
  if (typeof window.matchMedia !== "function") return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useTagDropLanding(
  commit: (noteId: string, tagId: string) => void,
): {
  landing: TagDropLanding | null;
  land: (start: TagDropLandingStart) => void;
  /** Writes a landing still in the air and ends it at once. */
  flush: () => void;
} {
  const [landing, setLanding] = useState<TagDropLanding | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const pending = useRef<{ noteId: string; tagId: string } | null>(null);
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  }, [commit]);

  const write = useCallback(() => {
    const move = pending.current;
    pending.current = null;
    if (move) commitRef.current(move.noteId, move.tagId);
  }, []);

  const clearTimers = useCallback(() => {
    for (const id of timers.current) clearTimeout(id);
    timers.current = [];
  }, []);

  const flush = useCallback(() => {
    clearTimers();
    write();
    setLanding(null);
  }, [clearTimers, write]);

  const land = useCallback(
    (start: TagDropLandingStart) => {
      // A landing still running is finished first, so its write is not lost.
      clearTimers();
      write();
      pending.current = { noteId: start.noteId, tagId: start.tagId };
      const at = (ms: number, step: () => void) => {
        timers.current.push(setTimeout(step, ms));
      };
      const end = () => {
        timers.current = [];
        setLanding(null);
      };
      if (motionAllowed()) {
        setLanding({ ...start, phase: "fly", animated: true });
        at(TAG_DROP_WRITE_MS, () => {
          write();
          setLanding((cur) => cur && { ...cur, phase: "landed" });
        });
        at(TAG_DROP_FADE_MS, () =>
          setLanding((cur) => cur && { ...cur, phase: "fading" }),
        );
      } else {
        write();
        setLanding({ ...start, phase: "landed", animated: false });
      }
      at(TAG_DROP_LANDING_MS, end);
    },
    [clearTimers, write],
  );

  useEffect(
    () => () => {
      clearTimers();
      write();
    },
    [clearTimers, write],
  );

  return { landing, land, flush };
}
