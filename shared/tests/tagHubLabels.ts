import type {
  GlyphPickerLabels,
  TagHubLabels,
  TagIconPickerLabels,
} from "../src/components";

/** The panel an emoji or an icon is picked from (#3168). */
export const GLYPH_PICKER_LABELS: GlyphPickerLabels = {
  title: "Emoji and icons",
  close: "Close the glyph list",
  tabs: "Kind",
  emojiTab: "Emoji",
  iconTab: "Icons",
  searchEmoji: "Search emoji",
  searchIcon: "Search icons",
  noEmoji: "No emoji matches that.",
  noIcon: "No icon matches that.",
  count: "{count} found",
  recent: "Recently used",
  clear: "Back to the default icon",
  groups: {
    frequent: "Frequently used",
    faces: "Faces",
    people: "People",
    nature: "Nature",
    food: "Food",
    activities: "Activities",
    travel: "Travel",
    work: "Work tools",
    symbols: "Symbols",
  },
};

/** The strip in the tag editors, with that panel behind its button. */
export const TAG_ICON_LABELS: TagIconPickerLabels = {
  iconLabel: "Icon",
  defaultLabel: "Default icon",
  moreLabel: "Show more",
  picker: GLYPH_PICKER_LABELS,
};

/*
 * One TagHubLabels bag for every suite that renders the hub (#1643).
 *
 * The hub takes ~25 strings, all injected (§6.4), and a per-file literal meant
 * each new label was pasted five times and each removal chased through five
 * files. The values are deliberately PLAIN — they are what the assertions query
 * by, so they read as the English a user would see rather than as key paths.
 *
 * It replaces tagEditLabels.ts, which did the same job for the tag edit modal
 * this screen absorbed.
 */
export const TAG_HUB_LABELS: TagHubLabels = {
  tagsHeading: "Tags",
  filterPlaceholder: "Filter tags",
  filterLabel: "Filter tags by name",
  listLabel: "Tags",
  empty: "No tags or items yet.",
  filterEmpty: "No matching tag",
  tagEmpty: "Nothing is filed under this tag yet.",
  selectHint: "Pick a tag.",
  back: "Back to tags",
  unusedTagsHeading: "Unused tags",
  addPlaceholder: "Enter a tag name",
  addButton: "Add",
  duplicateName: "A tag with this name already exists.",
  createFailed: "Couldn't create the tag.",
  emptyAction: "Add a tag",
  loading: "Loading tags",
  rowMenu: "Tag actions",
  sheetClose: "Close",
  editTagMenu: "Edit tag",
  deleteTag: "Delete tag",
  editTag: "Edit this tag",
  edit: {
    nameLabel: "Name",
    iconLabel: "Icon",
    colorLabel: "Color",
    iconMore: "Show more",
    iconDefault: "Default icon",
    glyph: GLYPH_PICKER_LABELS,
    colorNone: "No color",
    colorOther: "Another color",
    deleteTag: "Delete tag",
    cancel: "Cancel",
    save: "Save",
    duplicateName: "A tag with this name already exists.",
    saveFailed: "Couldn't save the tag.",
  },
  roles: {
    task: "Todo",
    event: "Event",
    note: "Note",
    daily: "Daily",
    unknown: "Other",
  },
  // #2224
  noDate: "No date",
  allDay: "All day",
  repeats: "Repeats",
  done: "Done",
  // #2999
  goTo: {
    task: "Go to todo",
    event: "Go to event",
    note: "Go to note",
    daily: "Go to daily",
  },
  todoStatus: "Status",
  todoStatusLabels: { statusNotStarted: "Not started", statusDone: "Done" },
  select: "Select",
  selectEnd: "Done selecting",
};

/** "3 items" — the shape the real catalog interpolates. */
export const formatCount = (count: number) => `${count} items`;

/** "Unused tags (3)" — same. */
export const formatUnusedTags = (count: number) => `Unused tags (${count})`;
