/*
 * Materials sub-barrel (mini-plan Step 1). Pure-presentation primitives for
 * the Materials tab views (Todos / Notes / Daily). lumen-* tokens
 * only, opaque surfaces, props-injected copy — no useTranslation /
 * getDataService inside (§6.4). Sub-barrel so the feature can grow exports
 * without touching the top-level component barrel.
 */
export {
  StatusFilterChips,
  type StatusFilterChipsProps,
  type StatusFilterChip,
} from "./StatusFilterChips";
export { ExcerptListItem, type ExcerptListItemProps } from "./ExcerptListItem";
// The Daily panel's month calendar (#2588).
export {
  DailyMonthCalendar,
  type DailyMonthCalendarProps,
} from "./DailyMonthCalendar";
export {
  NoteDetailPanel,
  NOTE_STICKY_HEADER_HEIGHT_VAR,
  type NoteDetailPanelProps,
} from "./NoteDetailPanel";
// #2057 — the body was changed elsewhere while the user had unsaved typing.
export {
  NoteConflictBanner,
  type NoteConflictBannerProps,
  type NoteConflictBannerLabels,
} from "./NoteConflictBanner";
// The "registered as a template" confirmation (#1179) — name field + where
// the new template now lives.
export {
  TemplateSavedPanel,
  type TemplateSavedPanelProps,
  type TemplateSavedPanelLabels,
} from "./TemplateSavedPanel";
// The saved-templates disclosure in the Notes rightSidebar + the centre panel
// that edits one (#1180).
export {
  TemplateListPanel,
  type TemplateListPanelProps,
  type TemplateListPanelLabels,
  type TemplateListItem,
} from "./TemplateListPanel";
export {
  TemplateEditPanel,
  type TemplateEditPanelProps,
  type TemplateEditPanelLabels,
} from "./TemplateEditPanel";
// Pouring a saved template into the open note (#1181) — picker + confirm.
export {
  TemplateApplyPanel,
  type TemplateApplyPanelProps,
  type TemplateApplyPanelLabels,
  type TemplateApplyItem,
} from "./TemplateApplyPanel";
// The body-only password lock both note surfaces share (#526).
export { LockedBodyGate, type LockedBodyGateProps } from "./LockedBodyGate";
export {
  DailyEntriesPanel,
  type DailyEntriesPanelProps,
  type DailyEntriesPanelEntry,
} from "./DailyEntriesPanel";
// #2123 — the mood stars + the day's figures, shown inside the day-details
// dialog since #2627 (the evening card of #1046 went with it; the morning
// record above it left in #2228).
export {
  DailyDayFooter,
  type DailyDayFooterProps,
  type DailyDayFooterLabels,
  type DailyDayFigure,
} from "./DailyDayFooter";
export {
  DailyDetailDialog,
  type DailyDetailDialogProps,
  type DailyDetailDialogLabels,
} from "./DailyDetailDialog";
export {
  plainTextToTipTapDoc,
  dailyContentToEditorContent,
  dailyContentHasRenderedContent,
  type TipTapDoc,
} from "./dailyContent";
// #2224 — the one-line excerpt, shared by the Daily list and the Connect note
// rows (it was `dailyContentExcerpt` here).
export { clipExcerpt, contentExcerpt } from "../../utils/contentExcerpt";
// Sidebar list controls (#283) — compact sort + optional-filter header row for
// the Materials rightSidebar lists (Notes / Daily). Pure presentation.
export {
  SidebarListControls,
  type SidebarListControlsProps,
  type SidebarSortMode,
  type SidebarSortDirection,
} from "./SidebarListControls";
// The filter row on its own (#368) — for surfaces that narrow a list by name
// without offering sort (the tag master list).
export {
  SidebarFilterField,
  type SidebarFilterFieldProps,
  type SidebarFilterConfig,
} from "./SidebarFilterField";
