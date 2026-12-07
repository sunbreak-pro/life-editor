import { Modal } from "../Modal";
import { BottomSheet } from "../BottomSheet";
import {
  DailyDayFooter,
  type DailyDayFooterLabels,
  type DailyDayFooterProps,
} from "./DailyDayFooter";

/*
 * 「この日の詳細」(#2627): the Daily day's mood stars and figures, opened from
 * the 「詳細」 button on the date row instead of sitting under the body.
 *
 * Desktop is a small centred <Modal>; a phone gets a full-screen
 * <BottomSheet>, the shape the other detail surfaces take there (#874). Both
 * frames come with the dialog behaviour from useDialogA11y — Escape closes,
 * Tab stays inside, focus goes back to the 「詳細」 button on close — and both
 * name the dialog with the same title they draw as the heading. The frame is
 * picked by the host's `wide` flag rather than a media query here, so the
 * shared part keeps no viewport logic of its own (ResponsiveDetailFrame does
 * the same).
 *
 * Not ResponsiveDetailFrame itself: that frame hides its heading (#2219)
 * because an item editor opens on the item's own title. This dialog has no
 * such field, so its heading stays visible.
 *
 * Pure presentation (§6.4): every string comes in through `labels`.
 */

export interface DailyDetailDialogLabels extends DailyDayFooterLabels {
  /** The dialog's heading and accessible name —「この日の詳細」. */
  title: string;
  /** Accessible name of the close button. */
  close: string;
}

export interface DailyDetailDialogProps
  extends Omit<DailyDayFooterProps, "labels" | "className"> {
  open: boolean;
  onClose: () => void;
  /** True on Desktop widths: the centred dialog. False: the full screen. */
  wide: boolean;
  labels: DailyDetailDialogLabels;
}

export function DailyDetailDialog({
  open,
  onClose,
  wide,
  labels,
  ...body
}: DailyDetailDialogProps): React.JSX.Element {
  const content = <DailyDayFooter {...body} labels={labels} />;
  if (wide) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title={labels.title}
        closeLabel={labels.close}
        size="sm"
      >
        {content}
      </Modal>
    );
  }
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={labels.title}
      closeLabel={labels.close}
      fullScreen
    >
      {content}
    </BottomSheet>
  );
}
