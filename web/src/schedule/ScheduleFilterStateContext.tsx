import { useCallback, useMemo, useState, type ReactNode } from "react";
import type { ScheduleKindFilter } from "@life-editor/shared";
import {
  ScheduleFilterStateContext,
  type ScheduleFilterState,
} from "./useScheduleGridFilters";

/*
 * Holds the Schedule's three filters while the app is open (#3210): hidden
 * repeats, picked tags and the kind. The Calendar unmounts on every section
 * switch and on a look at the Timechart, and its state went with it.
 *
 * React state above the section switch is the whole mechanism, so a reload
 * starts from everything shown. Why it must is in useScheduleGridFilters'
 * header, with the rules the filters follow; this file only keeps the values.
 */

interface ScheduleFilterValues {
  repeatsHidden: boolean;
  pickedTagIds: string[];
  kind: ScheduleKindFilter;
}

interface HeldFilters extends ScheduleFilterValues {
  /** Whose filters these are: a picked tag id means nothing to anyone else. */
  userId: string;
}

function nothingFiltered(userId: string): HeldFilters {
  return { userId, repeatsHidden: false, pickedTagIds: [], kind: "all" };
}

export function ScheduleFilterStateProvider({
  userId,
  children,
}: {
  /**
   * The signed-in account. The owner is stored with the values instead of
   * keying this Provider by it, because a new key would remount the shell.
   */
  userId: string;
  children: ReactNode;
}): React.JSX.Element {
  const [held, setHeld] = useState(() => nothingFiltered(userId));

  const write = useCallback(
    <K extends keyof ScheduleFilterValues>(
      key: K,
      next: ScheduleFilterValues[K],
    ) =>
      setHeld((prev) => {
        const mine = prev.userId === userId ? prev : nothingFiltered(userId);
        // One object holds all three, so React's own bail-out on an unchanged
        // value has to be spelled out.
        return mine[key] === next ? prev : { ...mine, [key]: next };
      }),
    [userId],
  );
  // One identity each: revealOnGrid and setKind are built on these, and the
  // shell-intent and link effects list both as dependencies.
  const setRepeatsHidden = useCallback(
    (next: boolean) => write("repeatsHidden", next),
    [write],
  );
  const setPickedTagIds = useCallback(
    (next: string[]) => write("pickedTagIds", next),
    [write],
  );
  const setKind = useCallback(
    (next: ScheduleKindFilter) => write("kind", next),
    [write],
  );

  const value = useMemo<ScheduleFilterState>(() => {
    const mine = held.userId === userId ? held : nothingFiltered(userId);
    return {
      repeatsHidden: mine.repeatsHidden,
      setRepeatsHidden,
      pickedTagIds: mine.pickedTagIds,
      setPickedTagIds,
      kind: mine.kind,
      setKind,
    };
  }, [held, userId, setRepeatsHidden, setPickedTagIds, setKind]);

  return (
    <ScheduleFilterStateContext.Provider value={value}>
      {children}
    </ScheduleFilterStateContext.Provider>
  );
}
