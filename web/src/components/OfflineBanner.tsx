import { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";
import {
  NoticePanel,
  getConnectionNotice,
  subscribeConnectionNotice,
  useTranslation,
} from "@life-editor/shared";

/*
 * Global connectivity band (S7). Nothing is held for later while offline
 * (#2762), so the band only says the connection is gone or unstable and
 * promises no later send.
 *
 * #3011: it waits until trouble has lasted 5 seconds (shared's
 * connectionNotice store), so a short cut draws nothing.
 *
 * <NoticePanel variant="banner"> (#1184) in `warning`, because nothing has
 * failed yet. role="status": connectivity is ambient state, not the answer to
 * something the user just did, so it must not steal focus.
 */
export function OfflineBanner(): React.JSX.Element | null {
  const { t } = useTranslation();
  const notice = useSyncExternalStore(
    subscribeConnectionNotice,
    getConnectionNotice,
  );
  if (notice === "none") return null;
  return (
    <NoticePanel
      variant="banner"
      tone="warning"
      role="status"
      icon={<WifiOff aria-hidden />}
      message={
        notice === "offline" ? t("offline.message") : t("offline.unstable")
      }
      className="font-medium"
    />
  );
}
