import type { ReactElement } from "react";
import { Palette } from "lucide-react";
import { useTranslation } from "@life-editor/shared";

/*
 * The tag colour in a detail surface (#551, #2219, #2407, #3013).
 *
 * The color belongs to the TAG, not the item — an item shows color only
 * through its tags (migration 0030). With the Schedule drawing items in their
 * tag's colour, an item wearing two coloured tags needs to say which one
 * speaks for it (#1580), and that choice is the ONLY thing the item stores
 * (`wiki_tag_assignments.is_display_color`).
 *
 * #2219 took the per-tag colour picker out of the item's panel: changing a
 * tag's colour there repainted every item wearing that tag, from a panel that
 * reads as editing one item. The tag's own colour is edited on the Connect
 * screen's tag editor alone, and this button is the way there.
 *
 * #3013 moved the choice itself onto the tag chips (TagPicker's
 * `colorChoice`), so what is left here is that button, drawn as an icon. Its
 * name is spoken and shown as the tooltip.
 */
export function TagColorEditButton({
  tagId,
  onOpenTag,
}: {
  /** The tag that colours the item — the one the button opens. */
  tagId: string;
  /** Open this tag on Connect's tag screen. */
  onOpenTag: (tagId: string) => void;
}): ReactElement {
  const { t } = useTranslation();
  const label = t("itemActions.displayColorEditTag");
  return (
    <button
      type="button"
      data-tag-color-edit=""
      onClick={() => onOpenTag(tagId)}
      aria-label={label}
      title={label}
      // 1.75rem wide; the 44px touch floor below the breakpoint.
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-lumen-text-secondary hover:bg-lumen-hover hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent max-md:size-11"
    >
      <Palette size={16} aria-hidden />
    </button>
  );
}
