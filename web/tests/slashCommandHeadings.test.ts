import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { Heading4 } from "lucide-react";
import { buildSlashItems, filterSlashItems } from "../src/notes/slashCommand";
import type { SlashMenuLabels } from "../src/notes/slashCommand";
import en from "../../shared/src/i18n/locales/en.json";
import ja from "../../shared/src/i18n/locales/ja.json";

/*
 * #3155 — the fourth heading level in the "/" menu.
 *
 * The schema took level 4 all along (StarterKit's default); what was missing
 * is the entry that makes one and the rule that draws it, so those two are
 * what this file holds.
 */

/** The labels the app passes, so a query is tried against the real words. */
function labelsOf(catalog: typeof en | typeof ja): SlashMenuLabels {
  const items = catalog.blockMenu.turnIntoItems;
  return {
    ...items,
    image: catalog.attachment.insertImage,
    file: catalog.attachment.insertFile,
    empty: catalog.blockMenu.noMatch,
  };
}

describe("the slash menu's heading 4 (#3155)", () => {
  let editor: Editor | null = null;

  afterEach(() => {
    editor?.destroy();
    editor = null;
  });

  it("follows heading 3, with its own icon and a label in both languages", () => {
    const items = buildSlashItems(labelsOf(en));
    const ids = items.map((i) => i.id);
    expect(ids.indexOf("heading4")).toBe(ids.indexOf("heading3") + 1);
    const item = items.find((i) => i.id === "heading4");
    expect(item?.title).toBe("Heading 4");
    expect(item?.Icon).toBe(Heading4);
    expect(
      buildSlashItems(labelsOf(ja)).find((i) => i.id === "heading4")?.title,
    ).toBe("見出し 4");
  });

  it("turns the typed '/h4' paragraph into a level 4 heading", () => {
    const element = document.createElement("div");
    document.body.appendChild(element);
    editor = new Editor({
      element,
      extensions: [StarterKit],
      content: "<p>/h4</p>",
    });
    buildSlashItems(labelsOf(en))
      .find((i) => i.id === "heading4")
      ?.command({ editor, range: { from: 1, to: 4 } });

    expect(editor.getJSON().content?.[0]).toMatchObject({
      type: "heading",
      attrs: { level: 4 },
    });
    expect(editor.getText()).not.toContain("/h4");
  });

  it("is the one row 'h4' finds, in either language and either case", () => {
    for (const catalog of [en, ja]) {
      const items = buildSlashItems(labelsOf(catalog));
      for (const query of ["h4", "H4"]) {
        expect(filterSlashItems(items, query).map((i) => i.id)).toEqual([
          "heading4",
        ]);
      }
    }
  });
});

describe("the heading 4 rule (#3155)", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const indexCss = readFileSync(
    resolve(here, "../src/index.css"),
    "utf8",
  ).replace(/\r\n/g, "\n");

  // Source text, because jsdom has no layout. Without the rule, Tailwind's
  // preflight leaves the heading at the body's size and weight.
  it("carries the size, weight and margins decided in the issue", () => {
    const marker = ".note-editor .ProseMirror h4 {";
    const start = indexCss.indexOf(marker);
    expect(start, `no rule matching \`${marker}\``).toBeGreaterThan(-1);
    const rule = indexCss.slice(start, indexCss.indexOf("}", start));
    expect(rule).toMatch(/font-size:\s*1rem;/);
    expect(rule).toMatch(/font-weight:\s*600;/);
    expect(rule).toMatch(/margin:\s*0\.6em 0 0\.3em;/);
  });
});
