import type { ComponentProps } from "react";
import { TodoTreeProvider, useTranslation } from "@life-editor/shared";

/*
 * TodoTreeHost (#3227) — the shared todo provider with the app's copy for a
 * refused save, the same shape as NotesUnifiedHost.
 *
 * A todo write the network or the server refused used to say nothing: the row
 * stays on screen (the write is optimistic) and a reload took it away. The
 * provider raises the toast and counts the failing streak itself; what it
 * cannot do is translate, because shared UI takes its strings from the host
 * (§6.4). It is a component rather than a `t()` inside the section descriptor
 * because `SECTION_DESCRIPTORS[...].body` is CALLED as a plain function —
 * hooks are not allowed in there.
 *
 * Every place that mounts the tree goes through here, so none of them is left
 * without the notice.
 */
export function TodoTreeHost(
  props: Omit<ComponentProps<typeof TodoTreeProvider>, "saveFailedMessage">,
): React.JSX.Element {
  const { t } = useTranslation();
  return (
    <TodoTreeProvider
      {...props}
      saveFailedMessage={t("materials.todos.saveFailed")}
    />
  );
}
