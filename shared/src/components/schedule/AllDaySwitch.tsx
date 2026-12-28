import { cn } from "../cn";
import { CARD_BTN_TAP, FOCUS_RING_TIGHT } from "../styleTokens";

/*
 * The "all day" switch of the edit panels (#469, editing an existing row):
 * EventEditorPane, and TodoDetailPanel since #2936, which had the round check
 * until the two panels were given the same parts. ItemCreatePanel shared it
 * from #940 until #2406 gave the creating side the round <AllDayCheck> of the
 * Claude Design proposal.
 *
 * A `role="switch"` button rather than a checkbox because it reads as one
 * state, not a form value to submit, and because it has to sit on the same
 * baseline as the date field beside it: the editor places it in a
 * `flex items-end` row with the date input taking the remaining width.
 *
 * Pure presentation: the label arrives already translated (§6.4) and the
 * checked state lives in the caller's draft.
 */
export interface AllDaySwitchProps {
  checked: boolean;
  onToggle: () => void;
  /** Already-translated label, and the switch's accessible name. */
  label: string;
}

export function AllDaySwitch({ checked, onToggle, label }: AllDaySwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={cn(
        // FIELD's own phone height, so it stays level with the date beside it
        // (#2427).
        "flex shrink-0 items-center gap-2 rounded-lumen-md border px-2.5 py-2 text-sm font-medium transition-colors",
        CARD_BTN_TAP,
        FOCUS_RING_TIGHT,
        checked
          ? "border-lumen-accent bg-lumen-accent-subtle text-lumen-accent"
          : "border-lumen-border-strong text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text",
      )}
    >
      {label}
    </button>
  );
}
