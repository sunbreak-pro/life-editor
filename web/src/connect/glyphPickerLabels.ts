import type { GlyphPickerLabels } from "@life-editor/shared";
import type { TFunction } from "i18next";

/**
 * The strings of the panel an emoji or an icon is picked from (#3168). One
 * function, because every screen that edits a tag opens the same panel.
 */
export function glyphPickerLabels(t: TFunction): GlyphPickerLabels {
  return {
    title: t("glyphPicker.title"),
    close: t("glyphPicker.close"),
    tabs: t("glyphPicker.tabs"),
    emojiTab: t("glyphPicker.emojiTab"),
    iconTab: t("glyphPicker.iconTab"),
    searchEmoji: t("glyphPicker.searchEmoji"),
    searchIcon: t("glyphPicker.searchIcon"),
    noEmoji: t("glyphPicker.noEmoji"),
    noIcon: t("glyphPicker.noIcon"),
    count: t("glyphPicker.count"),
    recent: t("glyphPicker.recent"),
    clear: t("glyphPicker.clear"),
    groups: {
      frequent: t("glyphPicker.groups.frequent"),
      faces: t("glyphPicker.groups.faces"),
      people: t("glyphPicker.groups.people"),
      nature: t("glyphPicker.groups.nature"),
      food: t("glyphPicker.groups.food"),
      activities: t("glyphPicker.groups.activities"),
      travel: t("glyphPicker.groups.travel"),
      work: t("glyphPicker.groups.work"),
      symbols: t("glyphPicker.groups.symbols"),
    },
  };
}
