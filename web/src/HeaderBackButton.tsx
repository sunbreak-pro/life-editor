import { ArrowLeft } from "lucide-react";
import { useTranslation } from "@life-editor/shared";

/*
 * HeaderBackButton (#3001) — 「← 前画面に戻る」, left of Undo/Redo in the WIDE
 * header only. The narrow row is left without it: the prototype draws it on
 * Desktop alone, and whether the phone gets one is still an open call.
 *
 * The box borrows UndoRedoButtons' outline, hover and focus ring so the three
 * read as one group. The height (h-7) and the type step are the prototype's.
 * Disabled keeps the full border and steps only the content down to tertiary,
 * as the Undo pair does since #2216, so "nothing to go back to" does not read
 * as a missing control.
 *
 * The visible text is the accessible name; the title only adds the hint.
 */
export interface HeaderBackButtonProps {
  canGoBack: boolean;
  onBack: () => void;
}

export function HeaderBackButton({
  canGoBack,
  onBack,
}: HeaderBackButtonProps): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onBack}
      disabled={!canGoBack}
      title={
        canGoBack
          ? t("common.backToPreviousScreenTitle")
          : t("common.noPreviousScreen")
      }
      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lumen-md border border-lumen-border-strong px-2 text-xs text-lumen-text-secondary transition-colors hover:bg-lumen-hover hover:text-lumen-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lumen-accent disabled:cursor-not-allowed disabled:text-lumen-text-tertiary disabled:hover:bg-transparent disabled:hover:text-lumen-text-tertiary"
    >
      <ArrowLeft aria-hidden className="size-3.5" />
      <span>{t("common.backToPreviousScreen")}</span>
    </button>
  );
}
